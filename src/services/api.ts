import type {
  ActiveExamWorkspacePayload,
  BootstrapPayload,
  ExamSchedule,
  ExamSession,
  OptionKey,
  PackageStatus,
  QuestionItem,
  QuestionPackage,
  QuestionType,
  SchoolClass,
  StudentAnswerItem,
  StudentExamResult,
  Subject,
  SubmitExamResponse,
  UserAccount,
  UserRole,
  ViolationType,
} from '../types/cbt';

const SESSION_KEY = 'cendekia_cbt_session_token';

export function getStoredSessionToken(): string | null {
  return localStorage.getItem(SESSION_KEY);
}

export function setStoredSessionToken(token: string | null): void {
  if (token) {
    localStorage.setItem(SESSION_KEY, token);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await response.json().catch(() => ({})) : {}) as { error?: string } & T;
  if (!response.ok) {
    if (response.status === 401) {
      setStoredSessionToken(null);
    }
    if (!isJson) {
      throw new Error(
        response.status === 404
          ? 'Layanan API server tidak ditemukan (404). Pastikan backend API sudah aktif di hosting.'
          : `Layanan server sedang bermasalah (HTTP ${response.status}). Silakan coba lagi beberapa saat.`,
      );
    }
    throw new Error(data.error || 'Terjadi kesalahan saat berkomunikasi dengan server.');
  }
  if (!isJson) {
    throw new Error('Respons server tidak valid. Pastikan routing /api mengarah ke backend aplikasi.');
  }
  return data;
}

export interface QuestionPayload {
  type: QuestionType;
  weight: number;
  prompt: string;
  imageDataUrl?: string | null;
  options?: Record<OptionKey, string>;
  correctOption?: OptionKey;
  essayKey?: string;
}

export const cbtApi = {
  login(identifier: string, password: string): Promise<{ sessionToken: string; bootstrap: BootstrapPayload }> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return request('/api/auth/logout', { method: 'POST' });
  },

  bootstrap(): Promise<BootstrapPayload> {
    return request('/api/bootstrap');
  },

  // Classes
  createClass(payload: { name: string; gradeLevel: string; academicYear: string }): Promise<{ item: SchoolClass }> {
    return request('/api/admin/classes', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateClass(
    id: string,
    payload: { name: string; gradeLevel: string; academicYear: string },
  ): Promise<{ item: SchoolClass }> {
    return request(`/api/admin/classes/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteClass(id: string): Promise<{ ok: boolean }> {
    return request(`/api/admin/classes/${id}`, { method: 'DELETE' });
  },

  // Subjects
  createSubject(payload: { code: string; name: string }): Promise<{ item: Subject }> {
    return request('/api/admin/subjects', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateSubject(id: string, payload: { code: string; name: string }): Promise<{ item: Subject }> {
    return request(`/api/admin/subjects/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteSubject(id: string): Promise<{ ok: boolean }> {
    return request(`/api/admin/subjects/${id}`, { method: 'DELETE' });
  },

  // Users
  createUser(payload: {
    role: UserRole;
    identityNumber: string;
    email?: string;
    fullName: string;
    password: string;
    classId: string | null;
    isActive: boolean;
  }): Promise<{ item: UserAccount }> {
    return request('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
  },

  bulkCreateUsers(
    users: Array<{
      role: 'GURU' | 'SISWA';
      identityNumber: string;
      fullName: string;
      classId?: string | null;
      className?: string;
      password: string;
      email?: string;
      isActive?: boolean;
    }>,
  ): Promise<{ items: UserAccount[]; count: number }> {
    return request('/api/admin/users/bulk', { method: 'POST', body: JSON.stringify({ users }) });
  },

  hydrateFromFirebase(snapshot: {
    classes: SchoolClass[];
    subjects: Subject[];
    users: UserAccount[];
    packages: QuestionPackage[];
    questions: QuestionItem[];
    exams: ExamSchedule[];
    results: StudentExamResult[];
    examSessions: ExamSession[];
  }): Promise<{ bootstrap: BootstrapPayload }> {
    return request('/api/admin/firebase/hydrate', {
      method: 'POST',
      body: JSON.stringify(snapshot),
    });
  },

  updateUser(
    id: string,
    payload: {
      role: UserRole;
      identityNumber: string;
      email?: string;
      fullName: string;
      password?: string;
      classId: string | null;
      isActive: boolean;
    },
  ): Promise<{ item: UserAccount }> {
    return request(`/api/admin/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteUser(id: string): Promise<{ ok: boolean }> {
    return request(`/api/admin/users/${id}`, { method: 'DELETE' });
  },

  changeAdminPassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean; message: string }> {
    return request('/api/admin/settings/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  // Question Packages (Guru & Admin)
  createQuestionPackage(payload: {
    title: string;
    subjectId: string;
    status?: PackageStatus;
    isTemporary?: boolean;
  }): Promise<{ item: QuestionPackage }> {
    return request('/api/packages', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateQuestionPackage(
    id: string,
    payload: {
      title?: string;
      subjectId?: string;
      status?: PackageStatus;
    },
  ): Promise<{ item: QuestionPackage }> {
    return request(`/api/packages/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteQuestionPackage(id: string): Promise<{ ok: boolean }> {
    return request(`/api/packages/${id}`, { method: 'DELETE' });
  },

  // Questions (Guru & Admin)
  createQuestion(packageId: string, payload: QuestionPayload): Promise<{ item: QuestionItem }> {
    return request(`/api/packages/${packageId}/questions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  bulkImportQuestions(
    packageId: string,
    questions: QuestionPayload[],
  ): Promise<{ items: QuestionItem[]; count: number }> {
    return request(`/api/packages/${packageId}/questions/bulk`, {
      method: 'POST',
      body: JSON.stringify({ questions }),
    });
  },

  updateQuestion(questionId: string, payload: QuestionPayload): Promise<{ item: QuestionItem }> {
    return request(`/api/questions/${questionId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteQuestion(questionId: string): Promise<{ ok: boolean }> {
    return request(`/api/questions/${questionId}`, { method: 'DELETE' });
  },

  // Essay Grading (Guru & Admin)
  updateEssayScores(
    resultId: string,
    scores: Record<string, number | null>,
  ): Promise<{ item: StudentExamResult }> {
    return request(`/api/results/${resultId}/essay-scores`, {
      method: 'PUT',
      body: JSON.stringify({ scores }),
    });
  },

  // Admin temporary package
  createPackage(payload: {
    title: string;
    subjectId: string;
    questionCount?: number;
    isTemporary?: boolean;
  }): Promise<{ item: QuestionPackage }> {
    return request('/api/admin/packages', { method: 'POST', body: JSON.stringify(payload) });
  },

  // Exam Schedules
  createExam(payload: {
    title: string;
    subjectId: string;
    packageId: string;
    temporaryPackageTitle?: string;
    classIds: string[];
    startAt: string;
    endAt: string;
    durationMinutes: number;
    minSubmitMinutes: number;
    requireCamera: boolean;
    randomizeQuestionsAndOptions: boolean;
    showScoreToStudent: boolean;
    token: string;
  }): Promise<{ item: ExamSchedule; createdPackage?: QuestionPackage }> {
    return request('/api/admin/exams', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateExam(
    id: string,
    payload: {
      title: string;
      subjectId: string;
      packageId: string;
      temporaryPackageTitle?: string;
      classIds: string[];
      startAt: string;
      endAt: string;
      durationMinutes: number;
      minSubmitMinutes: number;
      requireCamera: boolean;
      randomizeQuestionsAndOptions: boolean;
      showScoreToStudent: boolean;
      token: string;
    },
  ): Promise<{ item: ExamSchedule }> {
    return request(`/api/admin/exams/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  regenerateExamToken(id: string): Promise<{ item: ExamSchedule }> {
    return request(`/api/admin/exams/${id}/regenerate-token`, { method: 'POST' });
  },

  deleteExam(id: string): Promise<{ ok: boolean }> {
    return request(`/api/admin/exams/${id}`, { method: 'DELETE' });
  },

  // Stage 3: Student Exam Entry, Auto-Save, Violations, Snapshots, Submit
  enterStudentExam(
    examId: string,
    payload: {
      token: string;
      cameraVerified: boolean;
      initialSnapshotDataUrl?: string | null;
    },
  ): Promise<ActiveExamWorkspacePayload> {
    return request(`/api/student/exams/${examId}/enter`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getStudentSessionStatus(sessionId: string): Promise<{ session: ExamSession; serverTime: string }> {
    return request(`/api/student/sessions/${sessionId}/status`);
  },

  saveStudentAnswers(
    sessionId: string,
    payload: {
      draftAnswers: StudentAnswerItem[];
      flaggedQuestionIds: string[];
    },
  ): Promise<{ session: ExamSession; serverTime: string; expired: boolean }> {
    return request(`/api/student/sessions/${sessionId}/answers`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  reportStudentViolation(
    sessionId: string,
    payload: { type: ViolationType; description: string },
  ): Promise<{ session: ExamSession; serverTime: string }> {
    return request(`/api/student/sessions/${sessionId}/violation`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendStudentSnapshot(
    sessionId: string,
    payload: { cameraActive: boolean; snapshotDataUrl?: string | null },
  ): Promise<{ session: ExamSession; serverTime: string }> {
    return request(`/api/student/sessions/${sessionId}/snapshot`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitStudentExam(
    sessionId: string,
    payload: {
      draftAnswers: StudentAnswerItem[];
      isAutoSubmit?: boolean;
    },
  ): Promise<SubmitExamResponse> {
    return request(`/api/student/sessions/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Stage 3: Admin & Guru Session Monitoring & Unlock
  unlockExamSession(sessionId: string): Promise<{ item: ExamSession }> {
    return request(`/api/sessions/${sessionId}/unlock`, { method: 'POST' });
  },
};
