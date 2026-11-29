# CyberSage

**Find risks. Understand threats. Build safer code.**

CyberSage is an AI-assisted multi-agent cybersecurity platform built for the Build2036 hackathon (*Applied AI & Agentic Intelligence*). It analyzes source code archives, masks leaked secrets, checks dependencies against the live public OSV vulnerability database (`https://api.osv.dev/`), prioritizes risks deterministically, and verifies security fixes against updated ZIP uploads.

---

## Architecture Overview

CyberSage runs as a **single Node.js + Express web service** serving both the compiled React/Vite frontend and the backend API on the same origin:

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons, Firebase Web SDK
- **Backend**: Node.js, Express, TypeScript, `yauzl`, `jszip`, `multer`, `helmet`, `express-rate-limit`
- **Database & Auth**: Firebase Authentication & Cloud Firestore (`users/{uid}/...`)
- **Dependency Intelligence**: Live OSV batch API (`https://api.osv.dev/v1/querybatch`)
- **Optional AI Explanations**: Server-side Gemini API (`@google/genai`, user-consent gated)

### Five Specialized Agents
1. **Code Analysis Agent (`server/agents/codeAnalysisAgent.ts`)**: Deterministic static rules for SQL concatenation, command execution, `eval()`, XSS/`innerHTML`, insecure TLS, weak cryptography, path traversal, unsafe deserialization, open redirects, and debug exposure.
2. **Data Protection Agent (`server/agents/dataProtectionAgent.ts`)**: Pattern-based detection of hardcoded passwords, API keys, access tokens, private key headers, cloud credentials, and database URIs with immediate `********REDACTED` masking.
3. **Dependency Analysis Agent (`server/agents/dependencyAnalysisAgent.ts`)**: Extracts packages from `package.json`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `requirements.txt`, `Pipfile.lock`, `poetry.lock`, and `pyproject.toml` and queries OSV without installing packages.
4. **Risk Analysis Agent (`server/agents/riskAnalysisAgent.ts`)**: Deduplicates findings across Agents 1–3 and assigns deterministic Critical/High/Medium/Low severities.
5. **Fix & Verification Agent (`server/agents/fixVerificationAgent.ts`)**: Provides safer code examples and verifies fixes by re-running detection rules on an updated ZIP archive.

---

## Local Development & Verification

```bash
npm install
npm run typecheck
npm run test
npm run build
npm run dev
```

---

## Deploying to Render (Free Plan) via GitHub

1. **Create a Firebase Project** (Spark free plan is sufficient):
   - Enable **Authentication** (Email/Password and/or Google Sign-In).
   - Create a **Cloud Firestore** database and deploy the rules from `firestore.rules`.
   - Generate a **Service Account JSON** key under *Project Settings → Service Accounts* (for `FIREBASE_SERVICE_ACCOUNT_JSON`).
   - Copy your Web App SDK config values (`VITE_FIREBASE_*`).
2. **Push to GitHub**:
   - Export or push this repository to GitHub (never commit `.env` or service account files).
3. **Create a Render Web Service**:
   - Sign in at [render.com](https://render.com) and click **New + → Web Service**.
   - Connect your GitHub repository and select the **Free** instance plan.
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start`
4. **Configure Environment Variables on Render**:
   - `NODE_ENV=production`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (paste your full Firebase service-account JSON as a secret)
   - `FIREBASE_DATABASE_ID` (`(default)` or your named database ID)
   - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_DATABASE_ID`
   - Optional: `GEMINI_API_KEY` (for server-side AI explanations)
5. **Authorize Render Domain in Firebase**:
   - Deploy and verify `https://<your-service>.onrender.com/api/health`.
   - In Firebase Console → *Authentication → Settings → Authorized domains*, add `<your-service>.onrender.com`.

> **Note on Render Free Plan**: Free web services sleep after inactivity and use an ephemeral filesystem. CyberSage processes all ZIP archives strictly in memory and stores persistent records in Cloud Firestore, so no uploaded files or persistent state depend on local disk.
