import JSZip from 'jszip';
import { DemoType } from '../../shared/types.js';

export interface DemoMetadata {
  type: DemoType;
  filename: string;
  projectName: string;
  title: string;
  description: string;
  expectedOutcome: string;
}

export const DEMO_PROJECTS: Record<DemoType, DemoMetadata> = {
  'secure-starter': {
    type: 'secure-starter',
    filename: 'secure-starter.zip',
    projectName: 'Secure Starter API',
    title: 'Secure Starter Project',
    description: 'Small clean Express + TypeScript toy service using parameterized SQL, env secrets, and escaped rendering.',
    expectedOutcome: 'Zero confirmed vulnerabilities from CyberSage rules.',
  },
  'vulnerable-demo': {
    type: 'vulnerable-demo',
    filename: 'vulnerable-demo.zip',
    projectName: 'Vulnerable Demo Service',
    title: 'Vulnerable Demo Project',
    description: 'Intentionally vulnerable toy app containing SQL concatenation, shell exec, eval(), innerHTML, and a synthetic fake key.',
    expectedOutcome: 'Detects SQL injection, command injection, dynamic execution, XSS, and masked hardcoded secret.',
  },
  'dependency-demo': {
    type: 'dependency-demo',
    filename: 'dependency-demo.zip',
    projectName: 'Dependency Audit Demo',
    title: 'Dependency Demo Project',
    description: 'Contains package.json, package-lock.json, and requirements.txt with older pinned packages for live OSV lookup.',
    expectedOutcome: 'Verifies public vulnerability advisories via live https://api.osv.dev/ queries.',
  },
};

export function isValidDemoType(val: string): val is DemoType {
  return val === 'secure-starter' || val === 'vulnerable-demo' || val === 'dependency-demo';
}

export async function generateDemoZipBuffer(type: DemoType): Promise<Buffer> {
  const zip = new JSZip();

  if (type === 'secure-starter') {
    zip.file(
      'package.json',
      JSON.stringify(
        {
          name: 'cybersage-secure-starter',
          version: '1.0.0',
          private: true,
          dependencies: {},
        },
        null,
        2
      )
    );
    zip.file(
      '.env.example',
      'DATABASE_URL="MY_DATABASE_URL"\nSERVICE_API_KEY="MY_SERVICE_API_KEY"\n'
    );
    zip.file(
      'src/server.ts',
      `import crypto from 'crypto';

export interface UserQueryRow {
  id: string;
  displayName: string;
}

export async function findUserSafely(
  db: { query: (sql: string, params: unknown[]) => Promise<UserQueryRow[]> },
  userId: string
): Promise<UserQueryRow | null> {
  const rows = await db.query('SELECT id, display_name FROM users WHERE id = $1', [userId]);
  return rows[0] || null;
}

export function createCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
`
    );
    zip.file(
      'src/renderGreeting.ts',
      `export function renderSafeGreeting(target: HTMLElement, username: string): void {
  target.textContent = \`Welcome back, \${username}\`;
}
`
    );
  } else if (type === 'vulnerable-demo') {
    zip.file(
      'package.json',
      JSON.stringify(
        {
          name: 'cybersage-vulnerable-demo',
          version: '1.0.0',
          private: true,
        },
        null,
        2
      )
    );
    zip.file(
      'src/config.ts',
      `// Synthetic demo placeholder key for scanner testing only
export const DEMO_CONFIG = {
  apiKey: "sk-demo-synthetic-key-00000000000000",
  debug: true,
};
`
    );
    zip.file(
      'src/routes.ts',
      `import { exec } from 'child_process';

export function searchOrders(db: any, req: any) {
  const sql = "SELECT * FROM orders WHERE customer = '" + req.query.customer + "'";
  return db.query(sql);
}

export function runDiagnostics(req: any, cb: any) {
  exec('ping -c 1 ' + req.query.host, cb);
}

export function evaluateFormula(req: any) {
  return eval(req.body.formula);
}
`
    );
    zip.file(
      'src/ui.ts',
      `export function renderNotice(el: HTMLElement, req: { query: { msg: string } }) {
  el.innerHTML = req.query.msg;
}
`
    );
  } else {
    // dependency-demo
    zip.file(
      'package.json',
      JSON.stringify(
        {
          name: 'cybersage-dependency-demo',
          version: '1.0.0',
          private: true,
          dependencies: {
            lodash: '4.17.15',
            minimist: '1.2.5',
            axios: '^0.21.1',
          },
        },
        null,
        2
      )
    );
    zip.file(
      'package-lock.json',
      JSON.stringify(
        {
          name: 'cybersage-dependency-demo',
          version: '1.0.0',
          lockfileVersion: 3,
          packages: {
            '': {
              name: 'cybersage-dependency-demo',
              version: '1.0.0',
              dependencies: {
                lodash: '4.17.15',
                minimist: '1.2.5',
              },
            },
            'node_modules/lodash': {
              version: '4.17.15',
            },
            'node_modules/minimist': {
              version: '1.2.5',
            },
          },
        },
        null,
        2
      )
    );
    zip.file(
      'requirements.txt',
      `urllib3==1.26.4\nJinja2==2.11.3\n`
    );
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
