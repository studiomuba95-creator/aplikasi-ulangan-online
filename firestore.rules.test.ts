/**
 * Security Rule Verification Matrix for CendekiaCBT (Phase 0 TDD)
 * Validates that the 12 adversarial "Dirty Dozen" payloads are blocked by firestore.rules.
 */
export interface AdversarialPayloadCase {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  mitigatingRule: string;
}

export const DIRTY_DOZEN_CASES: AdversarialPayloadCase[] = [
  {
    id: 'DD-01-unauthenticated-write',
    collection: 'classes/cls_rogue',
    operation: 'create',
    auth: null,
    payload: { id: 'cls_rogue', name: 'X-TEST' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'isVerifiedUser() gate requires request.auth != null',
  },
  {
    id: 'DD-02-unverified-email-spoof',
    collection: 'classes/cls_spoof',
    operation: 'create',
    auth: { uid: 'attacker_1', email: 'studiomuba95@gmail.com', email_verified: false },
    payload: { id: 'cls_spoof', name: 'Spoof' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'request.auth.token.email_verified == true enforced in isVerifiedUser()',
  },
  {
    id: 'DD-03-shadow-field-injection',
    collection: 'users/usr_shadow',
    operation: 'create',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { id: 'usr_shadow', role: 'SISWA', isSuperAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidUser() enforces keys().hasOnly([...])',
  },
  {
    id: 'DD-04-pii-blanket-read',
    collection: 'users',
    operation: 'list',
    auth: { uid: 'non_admin_uid', email: 'siswa@school.id', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'users list restricted to isAdmin()',
  },
  {
    id: 'DD-05-credential-leak-attempt',
    collection: 'user_credentials/usr_stu_1',
    operation: 'get',
    auth: { uid: 'non_admin_uid', email: 'guru@school.id', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'user_credentials read/write strictly requires isAdmin()',
  },
  {
    id: 'DD-06-self-privilege-escalation',
    collection: 'admins/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@school.id', email_verified: true },
    payload: { uid: 'attacker_uid', email: 'attacker@school.id' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'admins write requires isAdmin()',
  },
  {
    id: 'DD-07-orphan-question-write',
    collection: 'packages/missing_pkg/questions/q_orphan',
    operation: 'create',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { id: 'q_orphan', packageId: 'missing_pkg' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'exists/existsAfter Master Gate checks parent package existence',
  },
  {
    id: 'DD-08-oversized-id-poisoning',
    collection: `classes/${'a'.repeat(200)}`,
    operation: 'create',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { id: 'a'.repeat(200) },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidId() checks id.size() <= 128 and regex ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 'DD-09-timestamp-forgery',
    collection: 'subjects/sub_fake_time',
    operation: 'create',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { id: 'sub_fake_time', syncedAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'incoming().syncedAt == request.time enforced in allow create/update',
  },
  {
    id: 'DD-10-immutable-owner-hijack',
    collection: 'packages/pkg_1',
    operation: 'update',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { ownerUid: 'other_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'incoming().ownerUid == existing().ownerUid enforced on update',
  },
  {
    id: 'DD-11-array-value-poisoning',
    collection: 'exams/ex_poison',
    operation: 'create',
    auth: { uid: 'admin_uid', email: 'studiomuba95@gmail.com', email_verified: true },
    payload: { id: 'ex_poison', classIds: [12345] },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'isValidExam() validates classIds is list, size <= 100, and classIds[0] is string',
  },
  {
    id: 'DD-12-terminal-session-bypass',
    collection: 'exam_sessions/sess_finished',
    operation: 'update',
    auth: { uid: 'non_admin_uid', email: 'siswa@school.id', email_verified: true },
    payload: { status: 'BERLANGSUNG' },
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingRule: 'Terminal state locking prevents non-admin updates when existing().status != BERLANGSUNG',
  },
];
