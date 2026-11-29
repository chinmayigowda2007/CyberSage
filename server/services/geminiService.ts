import { GoogleGenAI } from '@google/genai';
import { FindingRecord, ScanRecord } from '../../shared/types.js';

export interface AiExplanationResult {
  available: boolean;
  explanation?: string;
  reason?: string;
}

function redactPossibleSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '********REDACTED')
    .replace(/sk-[a-zA-Z0-9_-]{12,}/g, '********REDACTED')
    .replace(/ghp_[A-Za-z0-9]{16,}/g, '********REDACTED')
    .replace(/-----BEGIN[^-]+PRIVATE KEY-----[\s\S]*?-----END[^-]+PRIVATE KEY-----/g, '********REDACTED')
    .replace(/(password|secret|token|api_?key)\s*[:=]\s*['"`][^'"`\n]+['"`]/gi, '$1 = ********REDACTED');
}

export async function generateSanitizedAiExplanation(payload: {
  mode: 'finding' | 'executive_summary';
  finding?: Partial<FindingRecord>;
  scan?: Partial<ScanRecord>;
}): Promise<AiExplanationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      available: false,
      reason: 'GEMINI_API_KEY is not configured on the server. Deterministic scanner results and reports remain fully operational.',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let prompt = '';
    if (payload.mode === 'finding' && payload.finding) {
      const f = payload.finding;
      prompt = [
        'Explain the following sanitized security finding to a beginner developer.',
        'Do NOT invent new vulnerabilities, CVEs, or CVSS scores. Focus strictly on:',
        '1. Why this issue matters in plain language',
        '2. Potential real-world impact',
        '3. Safer coding practices and verification tips',
        '',
        `Rule ID: ${redactPossibleSecrets(String(f.ruleId || ''))}`,
        `Title: ${redactPossibleSecrets(String(f.name || ''))}`,
        `Severity: ${String(f.severity || '')}`,
        `Category: ${String(f.category || '')}`,
        `File Path: ${String(f.filePath || '')} (Line ${Number(f.lineNumber || 0)})`,
        `Confidence: ${String(f.confidence || '')}`,
        `Evidence (sanitized): ${redactPossibleSecrets(String(f.evidence || 'N/A'))}`,
        `Recommended Remediation: ${redactPossibleSecrets(String(f.remediation || ''))}`,
      ].join('\n');
    } else if (payload.mode === 'executive_summary' && payload.scan) {
      const s = payload.scan;
      prompt = [
        'Write a concise, clear, beginner-friendly executive summary for this completed cybersecurity scan.',
        'Do NOT invent vulnerabilities or numerical scores beyond the exact counts provided.',
        '',
        `Project: ${redactPossibleSecrets(String(s.projectName || 'Project'))}`,
        `Scan Type: ${String(s.sourceType || 'live').toUpperCase()} SCAN`,
        `Overall Risk: ${String(s.overallRisk || 'Minimal')}`,
        `Findings: Total ${Number(s.totalFindings || 0)} (Critical: ${Number(s.criticalCount || 0)}, High: ${Number(s.highCount || 0)}, Medium: ${Number(s.mediumCount || 0)}, Low: ${Number(s.lowCount || 0)})`,
        `Deterministic Summary: ${redactPossibleSecrets(String(s.summary || ''))}`,
      ].join('\n');
    } else {
      return {
        available: false,
        reason: 'Invalid explanation request payload.',
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are CyberSage AI Assistant. Provide clear, accurate, concise security explanations in plain language (max 250 words). Never fabricate vulnerabilities, CVEs, or secrets.',
      },
    });

    const text = response.text?.trim();
    if (!text) {
      return {
        available: false,
        reason: 'Gemini returned an empty response.',
      };
    }

    return {
      available: true,
      explanation: text,
    };
  } catch (err) {
    return {
      available: false,
      reason: `Gemini explanation is currently unavailable (${err instanceof Error ? err.message : 'service error'}). Deterministic scanner findings are unaffected.`,
    };
  }
}
