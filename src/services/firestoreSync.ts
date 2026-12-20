import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ExamSchedule,
  ExamSession,
  QuestionItem,
  QuestionPackage,
  SchoolClass,
  StudentExamResult,
  Subject,
  UserAccount,
} from '../types/cbt';

export interface FirebaseSnapshotPayload {
  classes: SchoolClass[];
  subjects: Subject[];
  users: UserAccount[];
  packages: QuestionPackage[];
  questions: QuestionItem[];
  exams: ExamSchedule[];
  results: StudentExamResult[];
  examSessions: ExamSession[];
}

const QUERY_LIMIT = 500;
const MAX_BATCH_OPS = 320;

interface PendingOp {
  type: 'set' | 'delete';
  ref: DocumentReference;
  data?: Record<string, unknown>;
}

async function commitBatches(ops: PendingOp[], contextPath: string): Promise<void> {
  if (ops.length === 0) return;
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set' && op.data) {
        batch.set(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, contextPath);
    }
  }
}

function clampString(value: unknown, maxLen: number): string {
  const str = typeof value === 'string' ? value : String(value ?? '');
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function clampOptionalString(value: unknown, maxLen: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  const str = String(value);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

export async function ensureFirebaseAdminRecord(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return;
  const path = `admins/${user.uid}`;
  try {
    await setDoc(doc(db, 'admins', user.uid), {
      uid: user.uid,
      email: clampString(user.email, 160),
      syncedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function getExistingDocIds(collectionPath: string): Promise<Map<string, { createdAt?: string; ownerUid?: string }>> {
  const map = new Map<string, { createdAt?: string; ownerUid?: string }>();
  try {
    const snap = await getDocs(query(collection(db, collectionPath), limit(QUERY_LIMIT)));
    snap.forEach((d) => {
      const data = d.data();
      map.set(d.id, {
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
        ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : undefined,
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }
  return map;
}

export async function pushDatabaseToFirestore(payload: FirebaseSnapshotPayload): Promise<{
  syncedAt: string;
  counts: Record<string, number>;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    throw new Error('Silakan masuk dengan akun Google Admin terverifikasi terlebih dahulu.');
  }
  const ownerUid = currentUser.uid;
  await ensureFirebaseAdminRecord();

  const [
    existingClasses,
    existingSubjects,
    existingUsers,
    existingCredentials,
    existingPackages,
    existingExams,
    existingSessions,
    existingResults,
  ] = await Promise.all([
    getExistingDocIds('classes'),
    getExistingDocIds('subjects'),
    getExistingDocIds('users'),
    getExistingDocIds('user_credentials'),
    getExistingDocIds('packages'),
    getExistingDocIds('exams'),
    getExistingDocIds('exam_sessions'),
    getExistingDocIds('results'),
  ]);

  const ops: PendingOp[] = [];

  // 1. Classes
  const classIds = new Set<string>();
  for (const cls of payload.classes) {
    classIds.add(cls.id);
    const prev = existingClasses.get(cls.id);
    ops.push({
      type: 'set',
      ref: doc(db, 'classes', cls.id),
      data: {
        id: cls.id,
        name: clampString(cls.name, 80),
        gradeLevel: clampString(cls.gradeLevel, 20),
        academicYear: clampString(cls.academicYear || '2026/2027', 30),
        createdAt: prev?.createdAt ?? cls.createdAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }
  existingClasses.forEach((_v, id) => {
    if (!classIds.has(id)) ops.push({ type: 'delete', ref: doc(db, 'classes', id) });
  });

  // 2. Subjects
  const subjectIds = new Set<string>();
  for (const sub of payload.subjects) {
    subjectIds.add(sub.id);
    const prev = existingSubjects.get(sub.id);
    ops.push({
      type: 'set',
      ref: doc(db, 'subjects', sub.id),
      data: {
        id: sub.id,
        code: clampString(sub.code, 30),
        name: clampString(sub.name, 120),
        createdAt: prev?.createdAt ?? sub.createdAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }
  existingSubjects.forEach((_v, id) => {
    if (!subjectIds.has(id)) ops.push({ type: 'delete', ref: doc(db, 'subjects', id) });
  });

  // 3. Users & Isolated User Credentials (GURU & SISWA only)
  const userIds = new Set<string>();
  const credIds = new Set<string>();
  for (const usr of payload.users) {
    userIds.add(usr.id);
    const prev = existingUsers.get(usr.id);
    ops.push({
      type: 'set',
      ref: doc(db, 'users', usr.id),
      data: {
        id: usr.id,
        role: usr.role,
        identityNumber: clampString(usr.identityNumber, 64),
        email: clampString(usr.email ?? '', 160),
        fullName: clampString(usr.fullName, 150),
        classId: usr.role === 'SISWA' ? clampOptionalString(usr.classId, 128) : null,
        isActive: Boolean(usr.isActive),
        isDemo: Boolean(usr.isDemo),
        createdAt: prev?.createdAt ?? usr.createdAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });

    if ((usr.role === 'GURU' || usr.role === 'SISWA') && usr.visiblePassword) {
      credIds.add(usr.id);
      const prevCred = existingCredentials.get(usr.id);
      ops.push({
        type: 'set',
        ref: doc(db, 'user_credentials', usr.id),
        data: {
          userId: usr.id,
          role: usr.role,
          visiblePassword: clampString(usr.visiblePassword, 128),
          ownerUid: prevCred?.ownerUid ?? ownerUid,
          syncedAt: serverTimestamp(),
        },
      });
    }
  }
  existingUsers.forEach((_v, id) => {
    if (!userIds.has(id)) ops.push({ type: 'delete', ref: doc(db, 'users', id) });
  });
  existingCredentials.forEach((_v, id) => {
    if (!credIds.has(id)) ops.push({ type: 'delete', ref: doc(db, 'user_credentials', id) });
  });

  // 4. Packages & Questions Subcollection
  const packageIds = new Set<string>();
  const questionsByPkg = new Map<string, QuestionItem[]>();
  for (const q of payload.questions) {
    const list = questionsByPkg.get(q.packageId) ?? [];
    list.push(q);
    questionsByPkg.set(q.packageId, list);
  }

  for (const pkg of payload.packages) {
    packageIds.add(pkg.id);
    const prev = existingPackages.get(pkg.id);
    ops.push({
      type: 'set',
      ref: doc(db, 'packages', pkg.id),
      data: {
        id: pkg.id,
        title: clampString(pkg.title, 200),
        subjectId: pkg.subjectId,
        teacherId: clampOptionalString(pkg.teacherId, 128),
        questionCount: Number(pkg.questionCount) || 0,
        status: pkg.status,
        isTemporary: Boolean(pkg.isTemporary),
        createdAt: prev?.createdAt ?? pkg.createdAt,
        updatedAt: pkg.updatedAt ?? pkg.createdAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }

  // Commit parents/top-level before or together with questions (Master Gate allows existsAfter in same batch,
  // but splitting ensures large question sets never cross chunk boundaries away from parent package creation)
  await commitBatches(ops, 'packages/master');

  const questionOps: PendingOp[] = [];
  for (const pkg of payload.packages) {
    const qPath = `packages/${pkg.id}/questions`;
    const existingQs = await getExistingDocIds(qPath);
    const pkgQuestions = questionsByPkg.get(pkg.id) ?? [];
    const currentQIds = new Set<string>();
    for (const q of pkgQuestions) {
      currentQIds.add(q.id);
      const prevQ = existingQs.get(q.id);
      questionOps.push({
        type: 'set',
        ref: doc(db, 'packages', pkg.id, 'questions', q.id),
        data: {
          id: q.id,
          packageId: pkg.id,
          orderIndex: Number(q.orderIndex) || 1,
          type: q.type,
          weight: Number(q.weight) || 1,
          prompt: clampString(q.prompt, 10000),
          imageDataUrl: clampOptionalString(q.imageDataUrl, 350000),
          options: q.options ?? null,
          correctOption: q.correctOption ?? null,
          essayKey: clampOptionalString(q.essayKey, 5000),
          createdAt: prevQ?.createdAt ?? q.createdAt,
          updatedAt: q.updatedAt ?? q.createdAt,
          ownerUid: prevQ?.ownerUid ?? ownerUid,
          syncedAt: serverTimestamp(),
        },
      });
    }
    existingQs.forEach((_v, qId) => {
      if (!currentQIds.has(qId)) {
        questionOps.push({ type: 'delete', ref: doc(db, 'packages', pkg.id, 'questions', qId) });
      }
    });
  }
  existingPackages.forEach((_v, pkgId) => {
    if (!packageIds.has(pkgId)) {
      questionOps.push({ type: 'delete', ref: doc(db, 'packages', pkgId) });
    }
  });

  // 5. Exams, Exam Sessions, Results
  const tailOps: PendingOp[] = [...questionOps];

  const examIds = new Set<string>();
  for (const ex of payload.exams) {
    examIds.add(ex.id);
    const prev = existingExams.get(ex.id);
    tailOps.push({
      type: 'set',
      ref: doc(db, 'exams', ex.id),
      data: {
        id: ex.id,
        title: clampString(ex.title, 200),
        subjectId: ex.subjectId,
        packageId: ex.packageId,
        packageTitle: clampString(ex.packageTitle, 200),
        classIds: Array.isArray(ex.classIds) ? ex.classIds.slice(0, 100) : [],
        startAt: ex.startAt,
        endAt: ex.endAt,
        durationMinutes: Number(ex.durationMinutes) || 60,
        minSubmitMinutes: Number(ex.minSubmitMinutes) || 0,
        requireCamera: Boolean(ex.requireCamera),
        randomizeQuestionsAndOptions: Boolean(ex.randomizeQuestionsAndOptions),
        showScoreToStudent: Boolean(ex.showScoreToStudent),
        token: clampOptionalString(ex.token, 12),
        createdBy: clampString(ex.createdBy || 'usr_admin_demo', 128),
        createdAt: prev?.createdAt ?? ex.createdAt,
        updatedAt: ex.updatedAt ?? ex.createdAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }
  existingExams.forEach((_v, id) => {
    if (!examIds.has(id)) tailOps.push({ type: 'delete', ref: doc(db, 'exams', id) });
  });

  const sessionIds = new Set<string>();
  for (const s of payload.examSessions) {
    sessionIds.add(s.id);
    const prev = existingSessions.get(s.id);
    tailOps.push({
      type: 'set',
      ref: doc(db, 'exam_sessions', s.id),
      data: {
        id: s.id,
        examScheduleId: s.examScheduleId,
        packageId: s.packageId,
        studentId: s.studentId,
        classId: s.classId,
        startedAt: s.startedAt,
        deadlineAt: s.deadlineAt,
        minSubmitAt: s.minSubmitAt,
        status: s.status,
        violationCount: Number(s.violationCount) || 0,
        maxViolations: Number(s.maxViolations) || 3,
        violationLogs: Array.isArray(s.violationLogs) ? s.violationLogs.slice(0, 50) : [],
        cameraActive: Boolean(s.cameraActive),
        lastSnapshotDataUrl: clampOptionalString(s.lastSnapshotDataUrl, 250000),
        lastSnapshotAt: clampOptionalString(s.lastSnapshotAt, 64),
        questionOrder: Array.isArray(s.questionOrder) ? s.questionOrder.slice(0, 200) : [],
        optionOrders: s.optionOrders ?? {},
        draftAnswers: Array.isArray(s.draftAnswers) ? s.draftAnswers.slice(0, 200) : [],
        flaggedQuestionIds: Array.isArray(s.flaggedQuestionIds) ? s.flaggedQuestionIds.slice(0, 200) : [],
        submittedAt: clampOptionalString(s.submittedAt, 64),
        updatedAt: s.updatedAt ?? s.startedAt,
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }
  existingSessions.forEach((_v, id) => {
    if (!sessionIds.has(id)) tailOps.push({ type: 'delete', ref: doc(db, 'exam_sessions', id) });
  });

  const resultIds = new Set<string>();
  for (const r of payload.results) {
    resultIds.add(r.id);
    const prev = existingResults.get(r.id);
    tailOps.push({
      type: 'set',
      ref: doc(db, 'results', r.id),
      data: {
        id: r.id,
        examScheduleId: r.examScheduleId,
        packageId: r.packageId,
        studentId: r.studentId,
        classId: r.classId,
        submittedAt: r.submittedAt,
        durationTakenMinutes: Number(r.durationTakenMinutes) || 0,
        isSimulated: Boolean(r.isSimulated),
        answers: Array.isArray(r.answers) ? r.answers.slice(0, 200) : [],
        ownerUid: prev?.ownerUid ?? ownerUid,
        syncedAt: serverTimestamp(),
      },
    });
  }
  existingResults.forEach((_v, id) => {
    if (!resultIds.has(id)) tailOps.push({ type: 'delete', ref: doc(db, 'results', id) });
  });

  await commitBatches(tailOps, 'exams_sessions_results');

  return {
    syncedAt: new Date().toISOString(),
    counts: {
      classes: payload.classes.length,
      subjects: payload.subjects.length,
      users: payload.users.length,
      packages: payload.packages.length,
      questions: payload.questions.length,
      exams: payload.exams.length,
      results: payload.results.length,
    },
  };
}

export async function pullDatabaseFromFirestore(): Promise<FirebaseSnapshotPayload | null> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    throw new Error('Silakan masuk dengan akun Google Admin terverifikasi terlebih dahulu.');
  }

  const readCol = async <T>(path: string): Promise<T[]> => {
    try {
      const snap = await getDocs(query(collection(db, path), limit(QUERY_LIMIT)));
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  };

  const [classes, subjects, rawUsers, credentials, packages, exams, examSessions, results] =
    await Promise.all([
      readCol<SchoolClass>('classes'),
      readCol<Subject>('subjects'),
      readCol<UserAccount>('users'),
      readCol<{ userId: string; visiblePassword: string }>('user_credentials'),
      readCol<QuestionPackage>('packages'),
      readCol<ExamSchedule>('exams'),
      readCol<ExamSession>('exam_sessions'),
      readCol<StudentExamResult>('results'),
    ]);

  if (classes.length === 0 && rawUsers.length === 0 && packages.length === 0) {
    return null;
  }

  const credMap = new Map(credentials.map((c) => [c.userId, c.visiblePassword]));
  const users: UserAccount[] = rawUsers.map((u) => ({
    id: u.id,
    role: u.role,
    identityNumber: u.identityNumber,
    email: u.email ?? '',
    fullName: u.fullName,
    classId: u.classId ?? null,
    isActive: Boolean(u.isActive),
    isDemo: Boolean(u.isDemo),
    createdAt: u.createdAt,
    visiblePassword:
      u.role === 'GURU' || u.role === 'SISWA' ? credMap.get(u.id) : undefined,
  }));

  const questionGroups = await Promise.all(
    packages.map((pkg) => readCol<QuestionItem>(`packages/${pkg.id}/questions`)),
  );
  const questions = questionGroups.flat();

  return {
    classes,
    subjects,
    users,
    packages,
    questions,
    exams,
    examSessions,
    results,
  };
}
