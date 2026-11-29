# CyberSage Firestore Security Specification

## 1. Data Invariants
1. Every private document resides under `/users/{uid}/...` and is strictly isolated to the authenticated owner (`request.auth.uid == uid`).
2. Every document written to a user's subcollection must carry `uid == request.auth.uid` and a valid document ID matching `^[a-zA-Z0-9_\-]+$` (length <= 128).
3. Sub-resources under `/users/{uid}/scans/{scanId}` (`findings`, `agentRuns`) verify that the parent scan document exists (via `exists(...)` or atomic batch `existsAfter(...)`) and belongs to `uid`.
4. All string fields enforce explicit maximum lengths to prevent oversized resource exhaustion payloads.
5. `sampleLibrary` records require `isSynthetic == true` so synthetic educational records are strictly typed and cannot masquerade as live scanner findings.
6. Immutable ownership fields (`uid`, `scanId`, `createdAt`) cannot be reassigned on update.
7. Default-deny catch-all rule rejects any path not explicitly matched.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/scans/scan-1`.
2. Cross-user read: Bob reading `/users/alice/profile/main`.
3. Cross-user write: Bob creating `/users/alice/scans/scan-1` with `uid: "bob"`.
4. Identity spoofing: Bob creating `/users/bob/scans/scan-1` with `uid: "alice"`.
5. Shadow field injection: Alice creating `/users/alice/scans/scan-1` with extra key `isAdmin: true`.
6. Path ID poisoning: Alice creating `/users/alice/scans/invalid$id/../etc` or >128 chars.
7. Orphaned finding: Alice creating `/users/alice/scans/nonexistent/findings/f1` without parent scan.
8. Sample data falsification: Alice creating `/users/alice/sampleLibrary/rec1` with `isSynthetic: false`.
9. Oversized field injection: Alice creating a finding with `explanation` > 3000 characters.
10. Invalid severity enum: Alice creating a finding with `severity: "SuperCritical"`.
11. Immutable field mutation: Alice updating `uid` or `scanId` on an existing scan.
12. Unlisted collection write: Alice writing to `/admins/alice` or `/globalScans/1`.
