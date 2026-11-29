# CyberSage

**Find risks. Understand threats. Build safer code.**

CyberSage is an AI-assisted, multi-agent cybersecurity platform that scans source-code ZIP archives, identifies risky code patterns and exposed credentials, checks dependencies against the public OSV vulnerability database, prioritizes findings, and suggests fixes that can be verified by scanning an updated archive.

**Live application:** https://cybersage-admz.onrender.com  
**Source code:** https://github.com/chinmayigowda2007/CyberSage

> **Availability note:** The application is hosted on Render's free web-service plan. The service may sleep after inactivity, so the first request after a quiet period can take 50 seconds or longer. Gemini explanations are an optional enhancement; temporary Gemini outages do not disable deterministic scanning or its findings.

---

## What CyberSage does

1. Upload a source-code ZIP archive.
2. Validate the archive before inspecting its contents. The scanner rejects unsafe paths, symbolic links, encrypted archives, nested archives, executable/compiled binaries, oversized entries, excessive compression ratios, and archives outside configured size/count limits.
3. Run Agents 1–3 concurrently.
4. Consolidate and prioritize results with Agent 4.
5. Generate remediation guidance and support re-scan verification with Agent 5.
6. Review findings and export a security report.

The scanner processes uploaded archives in memory. It does not execute the uploaded source code or install project dependencies.

## The five agents

| Agent | Responsibility |
|---|---|
| **1. Code Analysis** | Uses deterministic static rules to identify potentially unsafe code and configuration patterns, such as SQL concatenation, command execution, unsafe `eval()`, XSS indicators, insecure TLS, weak cryptography, path traversal and unsafe deserialization. |
| **2. Data Protection** | Detects likely hardcoded passwords, API keys, access tokens, private-key material and cloud/database credentials. Detected secret values are masked in findings. |
| **3. Dependency Analysis** | Extracts dependencies from supported package manifests and lockfiles and checks known vulnerability information using the OSV API. It does not install dependencies. |
| **4. Risk Analysis** | Consolidates and deduplicates findings, assigns deterministic severity levels, and calculates the overall risk summary. |
| **5. Fix & Verification** | Provides safer coding guidance and checks whether findings remain when an updated ZIP archive is scanned. It does not automatically edit source files. |

**Important:** Static analysis can produce false positives and cannot prove that a project is vulnerability-free. Findings should be reviewed by a developer and validated in the context of the application.

## Technology

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express, TypeScript
- **Authentication:** Firebase Authentication
- **Persistence:** Cloud Firestore
- **Dependency intelligence:** OSV public API
- **Optional AI explanations:** Gemini API, called from the server
- **Hosting:** Render

## Security design notes

- Protected API routes verify Firebase ID tokens on the server.
- Firestore client rules scope user data beneath `users/{uid}` and deny access by default outside explicitly permitted paths.
- Firebase Admin credentials and the Gemini API key belong in server-side environment variables, never in frontend code or committed files.
- ZIP scanning uses in-memory processing with configured compressed-size, entry-count, per-file, total-uncompressed-size and compression-ratio limits.
- Uploaded code is inspected as data. It is not executed.
- Gemini explanations are optional and should be treated as explanatory assistance, not as the source of truth for scanner findings.

Please report security issues privately to the repository maintainer rather than publishing secrets or exploit details in an issue.

## Run locally

Requirements: a recent Node.js release supported by the dependencies and npm.

```bash
git clone https://github.com/chinmayigowda2007/CyberSage.git
cd CyberSage
npm install
```

Create a local `.env` file using `.env.example` as a reference. Fill in your own Firebase configuration. Keep real credentials private and never commit `.env`.

Useful commands:

```bash
npm run typecheck
npm test
npm run build
npm run dev
```

## Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Set to `production` on the hosted service. |
| `PORT` | HTTP port. Render supplies this automatically. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Private Firebase Admin service-account JSON, stored only as a server secret. |
| `FIREBASE_DATABASE_ID` | Firestore database ID. Use `(default)` for the default database. |
| `VITE_FIREBASE_API_KEY` | Firebase Web SDK configuration. This is public client configuration, not an authorization boundary. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Authentication domain. |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase storage bucket configuration. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Firebase Web App ID. |
| `VITE_FIREBASE_DATABASE_ID` | Client Firestore database ID, normally `(default)`. |
| `GEMINI_API_KEY` | Optional server-side key for AI explanations. Never use a `VITE_` prefix. |

Do not paste real values into documentation, screenshots, chat messages, or Git commits.

## Deploy on Render

The repository includes a `render.yaml` blueprint. The currently working Render service was deployed with:

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`
- **Health check:** `/api/health`

The build command is intentionally documented as `npm install` for the current deployment because the checked-in lockfile needs to be regenerated and verified before switching back to `npm ci`.

After deployment, add the Render hostname to Firebase Authentication's **Authorized domains** list.

## Hackathon demo walkthrough

Use the built-in **Demo Mode / Sample Library** for a safe, repeatable demonstration. A suggested three-minute flow:

1. **0:00–0:25 | The problem:** Explain that security issues can hide in source code, configuration files and dependencies.
2. **0:25–0:50 | Upload:** Start a built-in demo scan or upload a deliberately vulnerable training project. Do not use real production code or real credentials.
3. **0:50–1:35 | Agent Monitoring:** Show Agents 1–3 inspecting the archive, then Agent 4 prioritizing results and Agent 5 preparing remediation guidance.
4. **1:35–2:20 | Findings:** Open representative findings, show file paths, evidence, severity and recommended fixes. Emphasize that detected secrets are masked.
5. **2:20–2:45 | Verification:** Explain how an updated ZIP can be scanned again to check whether a finding remains.
6. **2:45–3:00 | Resilience:** Show that deterministic findings and reports remain available even if the optional Gemini explanation service is temporarily unavailable.

### Demo safety

Only use synthetic training examples and fake credentials. Never upload real API keys, private keys, customer data or production secrets during a public demonstration. Do not execute intentionally vulnerable code.

## Screenshots

Add current screenshots of the live Dashboard, Agent Monitoring and Vulnerability Findings pages here before presenting the repository publicly. Capture them from the deployed application and ensure that email addresses, user IDs, tokens, project secrets and other private data are not visible.

## License

Add a license file before describing this repository as open source. Until then, all rights are reserved by the repository owner.
