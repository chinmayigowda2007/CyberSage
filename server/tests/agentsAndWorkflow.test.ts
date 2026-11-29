import fs from 'fs';
import path from 'path';
import http from 'http';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SampleRecord } from '../../shared/types.js';
import { runCodeAnalysisAgent } from '../agents/codeAnalysisAgent.js';
import { runDataProtectionAgent } from '../agents/dataProtectionAgent.js';
import { runDependencyAnalysisAgent } from '../agents/dependencyAnalysisAgent.js';
import { verifyFindingsAgainstUpdatedArchive } from '../agents/fixVerificationAgent.js';
import { runRiskAnalysisAgent } from '../agents/riskAnalysisAgent.js';
import { createApiApp } from '../app.js';
import { runMultiAgentScan } from '../orchestrator/scanOrchestrator.js';
import { generateDemoZipBuffer } from '../services/demoProjectsService.js';
import { buildHtmlReport } from '../services/reportService.js';

describe('CyberSage 100-Record Sample Dataset', () => {
  it('contains exactly 100 unique synthetic records with required category counts', () => {
    const filePath = path.resolve(process.cwd(), 'server/data/cybersage-samples.json');
    const records = JSON.parse(fs.readFileSync(filePath, 'utf8')) as SampleRecord[];

    expect(records).toHaveLength(100);
    const ids = new Set(records.map((r) => r.recordId));
    expect(ids.size).toBe(100);
    expect(records.every((r) => r.isSynthetic === true)).toBe(true);

    const countByCat = (cat: string) => records.filter((r) => r.category === cat).length;
    expect(countByCat('A: Code Analysis')).toBe(25);
    expect(countByCat('B: Data Protection')).toBe(25);
    expect(countByCat('C: Dependency')).toBe(20);
    expect(countByCat('D: Risk Analysis')).toBe(15);
    expect(countByCat('E: Remediation')).toBe(15);
  });
});

describe('Five Specialized Agents & Multi-Agent Orchestrator', () => {
  it('Code Analysis Agent detects SQLi, command injection, eval, innerHTML, and weak crypto', async () => {
    const res = await runCodeAnalysisAgent([
      {
        path: 'src/vuln.ts',
        sizeBytes: 300,
        content: [
          'const q = "SELECT * FROM users WHERE name = \'" + req.query.name + "\'";',
          'exec("ls " + req.query.dir);',
          'const x = eval(req.body.expr);',
          'el.innerHTML = req.query.msg;',
          'const h = crypto.createHash("md5").update(pw).digest("hex");',
        ].join('\n'),
      },
    ]);

    expect(res.status).toBe('Completed');
    const ruleIds = new Set(res.findings.map((f) => f.ruleId));
    expect(ruleIds.has('CS-CODE-001')).toBe(true);
    expect(ruleIds.has('CS-CODE-002')).toBe(true);
    expect(ruleIds.has('CS-CODE-003')).toBe(true);
    expect(ruleIds.has('CS-CODE-005')).toBe(true);
    expect(ruleIds.has('CS-CODE-007')).toBe(true);
  });

  it('Data Protection Agent masks detected secrets immediately', async () => {
    const fakeSecret = 'sk-test-super-secret-value-987654321';
    const res = await runDataProtectionAgent([
      {
        path: 'src/secrets.ts',
        sizeBytes: 120,
        content: `const API_KEY = "${fakeSecret}";\n`,
      },
    ]);

    expect(res.status).toBe('Completed');
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].maskedEvidence).toContain('********REDACTED');
    expect(JSON.stringify(res)).not.toContain(fakeSecret);
  });

  it('Dependency Analysis Agent handles OSV advisories, unresolved versions, and unavailable lookups honestly', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('querybatch')) {
        return new Response(
          JSON.stringify({
            results: [{ vulns: [{ id: 'GHSA-test-1234' }] }, { vulns: [] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          id: 'GHSA-test-1234',
          summary: 'Test upstream advisory',
          database_specific: { severity: 'HIGH' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await runDependencyAnalysisAgent(
      [
        {
          path: 'package.json',
          sizeBytes: 150,
          content: JSON.stringify({
            dependencies: { lodash: '4.17.15', zod: '3.24.2', axios: '^1.0.0' },
          }),
        },
      ],
      mockFetch
    );

    expect(res.status).toBe('Completed');
    expect(res.osvReachable).toBe(true);
    expect(res.checks.find((c) => c.packageName === 'lodash')?.status).toBe('VULNERABLE');
    expect(res.checks.find((c) => c.packageName === 'zod')?.status).toBe('NO MATCHING ADVISORY RETURNED');
    expect(res.checks.find((c) => c.packageName === 'axios')?.status).toBe('VERSION UNRESOLVED');

    // Unavailable lookup must never be marked safe
    const failingFetch: typeof fetch = async () => {
      throw new Error('Network unreachable');
    };
    const failedRes = await runDependencyAnalysisAgent(
      [
        {
          path: 'requirements.txt',
          sizeBytes: 50,
          content: 'urllib3==1.26.4\n',
        },
      ],
      failingFetch
    );
    expect(failedRes.status).toBe('Failed');
    expect(failedRes.osvReachable).toBe(false);
    expect(failedRes.checks[0].status).toBe('LOOKUP UNAVAILABLE');
  });

  it('Risk Analysis Agent deduplicates findings and computes deterministic overall risk without CVSS fabrication', async () => {
    const codeOut = await runCodeAnalysisAgent([
      {
        path: 'src/a.ts',
        sizeBytes: 100,
        content: 'const q = "SELECT * FROM t WHERE id = " + req.query.id;\n',
      },
    ]);
    const dataOut = await runDataProtectionAgent([]);
    const depOut = await runDependencyAnalysisAgent([], async () => new Response(JSON.stringify({ results: [] }), { status: 200 }));

    const risk = await runRiskAnalysisAgent('scan-test', 'uid-1', codeOut, dataOut, depOut);
    expect(risk.status).toBe('Completed');
    expect(risk.overallRisk).toBe('Critical');
    expect(risk.counts.critical).toBe(1);
  });

  it('Fix & Verification Agent returns Resolved, Unresolved, and Not verified accurately', async () => {
    const codeOut = await runCodeAnalysisAgent([
      {
        path: 'src/app.ts',
        sizeBytes: 100,
        content: 'const a = eval(req.body.x);\nconst b = "SELECT * FROM u WHERE id = " + req.query.id;\n',
      },
    ]);
    const dataOut = await runDataProtectionAgent([]);
    const depOut = await runDependencyAnalysisAgent([], async () => new Response(JSON.stringify({ results: [] }), { status: 200 }));
    const risk = await runRiskAnalysisAgent('scan-v', 'uid-1', codeOut, dataOut, depOut);

    // Fix eval on line 1, keep SQL concatenation
    const verified = await verifyFindingsAgainstUpdatedArchive(risk.prioritizedFindings, [
      {
        path: 'src/app.ts',
        sizeBytes: 80,
        content: 'const a = JSON.parse(req.body.x);\nconst b = "SELECT * FROM u WHERE id = " + req.query.id;\n',
      },
    ]);

    const evalCheck = verified.find((v) => v.ruleId === 'CS-CODE-003');
    const sqlCheck = verified.find((v) => v.ruleId === 'CS-CODE-001');
    expect(evalCheck?.newStatus).toBe('Resolved');
    expect(sqlCheck?.newStatus).toBe('Unresolved');

    // Missing file returns Not verified
    const missingCheck = await verifyFindingsAgainstUpdatedArchive(risk.prioritizedFindings, []);
    expect(missingCheck.every((v) => v.newStatus === 'Not verified')).toBe(true);
  });

  it('Demo workflows: secure-starter finds 0 issues and vulnerable-demo detects expected patterns', async () => {
    const secureBuf = await generateDemoZipBuffer('secure-starter');
    const secureBundle = await runMultiAgentScan({
      uid: 'guest-demo',
      projectName: 'Secure Starter',
      zipBuffer: secureBuf,
      sourceType: 'demo',
      demoType: 'secure-starter',
      fetchImpl: async () => new Response(JSON.stringify({ results: [{}] }), { status: 200 }),
    });
    expect(secureBundle.scan.totalFindings).toBe(0);
    expect(secureBundle.scan.overallRisk).toBe('Minimal');
    expect(secureBundle.agentRuns).toHaveLength(5);

    const vulnBuf = await generateDemoZipBuffer('vulnerable-demo');
    const vulnBundle = await runMultiAgentScan({
      uid: 'guest-demo',
      projectName: 'Vulnerable Demo',
      zipBuffer: vulnBuf,
      sourceType: 'demo',
      demoType: 'vulnerable-demo',
      fetchImpl: async () => new Response(JSON.stringify({ results: [] }), { status: 200 }),
    });
    expect(vulnBundle.scan.totalFindings).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(vulnBundle)).not.toContain('sk-demo-synthetic-key-00000000000000');

    const depBuf = await generateDemoZipBuffer('dependency-demo');
    const depBundle = await runMultiAgentScan({
      uid: 'guest-demo',
      projectName: 'Dependency Demo',
      zipBuffer: depBuf,
      sourceType: 'demo',
      demoType: 'dependency-demo',
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('querybatch')) {
          return new Response(
            JSON.stringify({
              results: [
                { vulns: [{ id: 'GHSA-jf85-cpcp-j695' }] },
                { vulns: [] },
                { vulns: [] },
                { vulns: [] },
                { vulns: [] },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            id: 'GHSA-jf85-cpcp-j695',
            summary: 'Prototype Pollution in lodash',
            database_specific: { severity: 'HIGH' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });
    expect(depBundle.agentRuns).toHaveLength(5);
    expect(depBundle.agentRuns[2].status).toBe('Completed');
    expect(depBundle.dependencyChecks?.length).toBeGreaterThan(0);
    expect(depBundle.scan.totalFindings).toBeGreaterThanOrEqual(1);
  });

  it('Normal user-uploaded ZIP scans cleanly through all 5 agents and returns structured bundle', async () => {
    const zip = new JSZip();
    zip.file(
      'app/server.ts',
      [
        'import express from "express";',
        'const app = express();',
        'app.get("/search", (req, res) => {',
        '  const sql = "SELECT * FROM items WHERE name = \'" + req.query.q + "\'";',
        '  res.json({ sql });',
        '});',
      ].join('\n')
    );
    zip.file('package.json', JSON.stringify({ name: 'user-app', dependencies: { express: '4.21.2' } }));
    const userZipBuffer = await zip.generateAsync({ type: 'nodebuffer' });

    const bundle = await runMultiAgentScan({
      uid: 'user-test-uid',
      projectName: 'User Uploaded App',
      zipBuffer: userZipBuffer,
      sourceType: 'live',
      fetchImpl: async () => new Response(JSON.stringify({ results: [{}] }), { status: 200 }),
    });

    expect(bundle.scan.sourceType).toBe('live');
    expect(bundle.scan.status).toBe('completed');
    expect(bundle.scan.fileCount).toBe(2);
    expect(bundle.agentRuns.every((a) => a.status === 'Completed')).toBe(true);
    expect(bundle.findings.some((f) => f.ruleId === 'CS-CODE-001')).toBe(true);
    expect(bundle.report.scanId).toBe(bundle.scan.scanId);
  });

  it('HTML report escapes special characters safely', () => {
    const html = buildHtmlReport(
      {
        scanId: 'scan-1',
        uid: 'u1',
        projectName: '<script>alert(1)</script>',
        timestamp: new Date().toISOString(),
        sourceType: 'demo',
        status: 'completed',
        totalFindings: 0,
        criticalCount: 0,
        highCount: 0,
        mediumCount: 0,
        lowCount: 0,
        overallRisk: 'Minimal',
      },
      [],
      []
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('Express API Security & Endpoints', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createApiApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('GET /api/health returns service status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('cybersage');
  });

  it('GET /api/samples returns all 100 sample records', async () => {
    const res = await fetch(`${baseUrl}/api/samples`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { total: number; records: SampleRecord[] };
    expect(body.total).toBe(100);
    expect(body.records).toHaveLength(100);
  });

  it('Protected routes reject unauthenticated requests with 401', async () => {
    const scanPost = await fetch(`${baseUrl}/api/scans`, { method: 'POST' });
    expect(scanPost.status).toBe(401);

    const scanGet = await fetch(`${baseUrl}/api/scans`);
    expect(scanGet.status).toBe(401);

    const importPost = await fetch(`${baseUrl}/api/samples/import`, { method: 'POST' });
    expect(importPost.status).toBe(401);
  });

  it('GET /api/demos/secure-starter/download serves a valid ZIP archive', async () => {
    const res = await fetch(`${baseUrl}/api/demos/secure-starter/download`);
    expect(res.status).toBe(200);
    const arrBuf = await res.arrayBuffer();
    const zip = await JSZip.loadAsync(arrBuf);
    expect(Object.keys(zip.files).length).toBeGreaterThan(0);
  });

  it('POST /api/demos/:type/scan runs all 3 demo ZIPs end-to-end via HTTP API', async () => {
    for (const demoType of ['secure-starter', 'vulnerable-demo', 'dependency-demo'] as const) {
      const res = await fetch(`${baseUrl}/api/demos/${demoType}/scan`, { method: 'POST' });
      expect(res.status).toBe(200);
      const bundle = (await res.json()) as {
        scan: { scanId: string; status: string; totalFindings: number };
        agentRuns: Array<{ status: string }>;
        report: { reportId: string };
      };
      expect(bundle.scan.scanId).toMatch(/^scan-/);
      expect(bundle.agentRuns).toHaveLength(5);
      expect(bundle.report.reportId).toBe(`rep-${bundle.scan.scanId}`);
      if (demoType === 'secure-starter') {
        expect(bundle.scan.totalFindings).toBe(0);
      } else if (demoType === 'vulnerable-demo') {
        expect(bundle.scan.totalFindings).toBeGreaterThanOrEqual(4);
      }
    }
  });
});
