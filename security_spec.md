# Security Specification — CendekiaCBT Firestore Rules

## 1. Data Invariants
1. **Default-Deny Safety Net**: Every unspecified path under `/databases/{database}/documents` is rejected.
2. **Verified Identity Gate**: All writes and authenticated reads require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Bootstrapped & Trusted Admin RBAC**: Admin access is granted exclusively to verified bootstrapped admin (`studiomuba95@gmail.com` with `email_verified == true`) or UIDs registered in `/admins/{uid}`.
4. **PII & Password Isolation**:
   - `/users/{userId}` contains PII (`email`, `identityNumber`, `fullName`); reads/lists are restricted to `isAdmin()` or the exact owner (`request.auth.uid == userId`).
   - `/user_credentials/{userId}` stores Admin-viewable passwords strictly for `SISWA` and `GURU` accounts; reads, lists, and writes are strictly restricted to `isAdmin()` only.
5. **Master Gate & Atomicity on Questions**: Every question under `/packages/{packageId}/questions/{questionId}` requires its parent `/packages/{packageId}` document to exist (`exists` or `existsAfter` for atomic batches).
6. **Immutability & Server Timestamp Integrity**: `id`, `createdAt`, and `ownerUid` cannot be forged or reassigned after creation, and `syncedAt == request.time` is enforced on every write.
7. **Strict Keys & Volumetric Guards**: Every collection validates `hasAll` and `hasOnly` on creation, `affectedKeys().hasOnly(...)` on update, bounded strings/arrays, and valid ID regex `^[a-zA-Z0-9_\-]+$`.
8. **Secure List Queries**: Every `allow list` rule enforces `isAdmin()` or explicit document ownership checks (`resource.data.ownerUid == request.auth.uid`) directly in the rule.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Request with `auth == null` reading `/users/usr_1` or writing `/classes/cls_1`. -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Auth token with `email == 'studiomuba95@gmail.com'` and `email_verified == false`. -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on User**: Creating `/users/usr_x` with extra ghost field `{ "isSuperAdmin": true }`. -> `PERMISSION_DENIED`.
4. **Cross-User PII Blanket Read**: Non-admin authenticated user executing `getDoc(/users/usr_other)` or `getDocs(collection(db, 'users'))`. -> `PERMISSION_DENIED`.
5. **Credential Leak Attempt**: Teacher or Student attempting `getDoc(/user_credentials/usr_student1)` or listing `user_credentials`. -> `PERMISSION_DENIED`.
6. **Self-Privilege Escalation**: Non-admin attempting to write `/admins/{uid}` or update their own `/users/{uid}` role to `'ADMIN'`. -> `PERMISSION_DENIED`.
7. **Orphan Question Injection**: Creating `/packages/nonexistent_pkg/questions/q_1` without parent package document. -> `PERMISSION_DENIED`.
8. **Resource Poisoning / Oversized ID**: Creating `/classes/${'a'.repeat(500)}` or injecting `..` / `/` in document ID. -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating/updating a document with `syncedAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`. -> `PERMISSION_DENIED`.
10. **Owner Hijacking on Update**: Updating `ownerUid` or `createdAt` on an existing document. -> `PERMISSION_DENIED`.
11. **Value Poisoning on Array**: Writing `classIds: [12345]` (number instead of string) or `> 100` classIds in `/exams/{examId}`. -> `PERMISSION_DENIED`.
12. **Terminal State Bypass on Exam Session**: Non-admin attempting to edit `draftAnswers` or `status` of `/exam_sessions/{sessionId}` after `status == 'SELESAI'` or `'TERKUNCI'`. -> `PERMISSION_DENIED`.
