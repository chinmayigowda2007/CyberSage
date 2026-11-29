import React from 'react';
import { BrandLogo } from '../components/BrandLogo';

const AGENTS_OVERVIEW = [
  {
    name: '01. Code Analysis Agent',
    role: 'Performs deterministic static inspection for SQL concatenation, shell command execution, eval(), DOM XSS, insecure TLS, weak hashing, path traversal, unsafe deserialization, open redirects, and debug exposure.',
  },
  {
    name: '02. Data Protection Agent',
    role: 'Detects hardcoded passwords, API keys, access tokens, private key markers, cloud credentials, and database URIs, immediately masking sensitive literals as ********REDACTED.',
  },
  {
    name: '03. Dependency Analysis Agent',
    role: 'Parses npm and Python manifests and lockfiles without installing packages, querying the public OSV API (https://api.osv.dev/) and distinguishing confirmed advisories, unresolved ranges, and unavailable lookups.',
  },
  {
    name: '04. Risk Analysis Agent',
    role: 'Deduplicates findings across Agents 1-3, preserves original evidence, evaluates impact and confidence indicators under a documented rubric, and assigns Critical, High, Medium, or Low severity.',
  },
  {
    name: '05. Fix & Verification Agent',
    role: 'Provides understandable remediation guidance and safer code examples without altering user files, and verifies fixes by re-running detection rules against an updated ZIP archive.',
  },
];

export function AboutPage() {
  return (
    <div className="space-y-8 max-w-4xl">
      <section className="p-6 sm:p-8 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <BrandLogo size="lg" showTagline />
        <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
          CyberSage is an AI-assisted multi-agent cybersecurity platform built for the Build2036 hackathon under the theme Applied AI & Agentic Intelligence.
        </p>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-2">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            The Problem
          </h3>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
            Developers—especially students, solo builders, and small teams—often lack the time and specialized cybersecurity training to spot injection patterns, accidentally committed secrets, and vulnerable transitive dependencies before shipping software.
          </p>
        </section>

        <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-2">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            The CyberSage Solution
          </h3>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
            CyberSage coordinates five specialized agents in one transparent pipeline: static code inspection, secret redaction, live OSV dependency verification, deterministic risk prioritization, and evidence-backed fix verification—augmented by optional, consent-gated Gemini explanations.
          </p>
        </section>
      </div>

      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#FFFFFF] dark:bg-[#171B23] space-y-4">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Five Specialized Agents
        </h3>
        <div className="divide-y divide-[#E2E8F0] dark:divide-[#333B49]">
          {AGENTS_OVERVIEW.map((a) => (
            <div key={a.name} className="py-3.5 space-y-1">
              <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">{a.name}</div>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">{a.role}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="p-6 rounded-xl border border-[#E2E8F0] dark:border-[#333B49] bg-[#F8FAFC] dark:bg-[#171B23] space-y-2">
        <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Honest Security Disclaimer
        </h3>
        <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
          CyberSage performs deterministic static pattern checks, secret masking, and public OSV dependency lookups strictly in memory. Uploaded archives are never executed or written to server disk. While CyberSage helps developers find common risks and verify code changes, automated pattern scanning cannot guarantee complete security or replace full manual security review and dynamic penetration testing.
        </p>
      </section>
    </div>
  );
}
