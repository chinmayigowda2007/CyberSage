# CyberSage Security Architecture & Controls

## 1. Untrusted Archive Inspection
- All uploaded `.zip` files are buffered in memory (`multer.memoryStorage()`) and parsed with `yauzl.fromBuffer`.
- Archives are **never** extracted to the filesystem, and uploaded code/dependencies are **never** executed (`npm install`, `pip install`, shell scripts, or build hooks are strictly prohibited).
- Strict limits enforced before reading entry streams:
  - Compressed archive limit: `10 MB`
  - Maximum entry count: `300`
  - Maximum individual uncompressed file: `1 MB`
  - Maximum total uncompressed content: `30 MB`
  - Maximum compression ratio: `100:1`
- Rejects malformed ZIPs, encrypted archives, UNIX symbolic links, absolute paths, Windows drive/UNC paths, `..` path traversal, null-byte filenames, duplicate paths, nested archives, and compiled binaries.

## 2. Secret Protection & Redaction
- Agent 2 (Data Protection Agent) masks detected secrets immediately (`KEY_NAME = ********REDACTED`).
- Complete secrets and complete uploaded source files are never logged, persisted to Firestore, sent to Gemini, or included in downloadable reports.
- `GEMINI_API_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` are strictly server-side environment secrets and are never exposed in client bundles.

## 3. Authentication & Firestore Security Rules
- Protected backend endpoints verify Firebase ID tokens via `firebase-admin/auth` (`verifyIdToken`) and never trust client-submitted UIDs.
- Firestore rules (`firestore.rules`) use default-deny (`allow read, write: if false;`) and isolate all user documents strictly under `/users/{uid}/...` with schema validation, string size limits, and immutable ownership checks.

## 4. API & HTTP Protections
- Helmet security headers enabled.
- Rate limiting applied to `/api/*` and scan execution endpoints.
- Per-user concurrent scan limiter (max 2 active scans per UID).
- Escaped HTML output in downloadable reports (`escapeHtml`).
- Global error handler sanitizes error responses without exposing stack traces.
