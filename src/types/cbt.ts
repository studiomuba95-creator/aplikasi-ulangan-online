export type UserRole = 'ADMIN' | 'GURU' | 'SISWA';

export type AdminExamStatus = 'TERJADWAL' | 'AKTIF' | 'SELESAI';
export type StudentExamStatus = 'BELUM_DIMULAI' | 'SIAP_DIKERJAKAN' | 'SELESAI';
export type PackageStatus = 'DRAFT' | 'READY';
export type QuestionType = 'PG' | 'ESAI';
export type OptionKey = 'A' | 'B' | 'C' | 'D' | 'E';

export type ExamSessionStatus = 'BERLANGSUNG' | 'TERKUNCI' | 'SELESAI';
export type ViolationType =
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'EXIT_FULLSCREEN'
  | 'SHORTCUT_BLOCKED';

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
  academicYear: string;
  createdAt: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  createdAt: string;
}

export type IndonesianTimezone = 'WIB' | 'WITA' | 'WIT';

export interface UserAccount {
  id: string;
  role: UserRole;
  identityNumber: string;
  email: string;
  fullName: string;
  classId: string | null;
  isActive: boolean;
  isDemo?: boolean;
  visiblePassword?: string;
  createdAt: string;
}

export interface QuestionPackage {
  id: string;
  title: string;
  subjectId: string;
  teacherId: string | null;
  questionCount: number;
  status: PackageStatus;
  isTemporary: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface QuestionItem {
  id: string;
  packageId: string;
  orderIndex: number;
  type: QuestionType;
  weight: number;
  prompt: string;
  imageDataUrl?: string | null;
  options?: Record<OptionKey, string>;
  correctOption?: OptionKey;
  essayKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentSafeQuestion {
  id: string;
  orderIndex: number;
  type: QuestionType;
  weight: number;
  prompt: string;
  imageDataUrl?: string | null;
  options?: Record<OptionKey, string>;
}

export interface ExamSchedule {
  id: string;
  title: string;
  subjectId: string;
  packageId: string;
  packageTitle: string;
  classIds: string[];
  startAt: string;
  endAt: string;
  durationMinutes: number;
  minSubmitMinutes: number;
  requireCamera: boolean;
  randomizeQuestionsAndOptions: boolean;
  showScoreToStudent: boolean;
  token?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAnswerItem {
  questionId: string;
  type: QuestionType;
  selectedOption?: OptionKey | null;
  essayAnswer?: string;
  manualScore?: number | null;
}

export interface ViolationLogItem {
  timestamp: string;
  type: ViolationType;
  description: string;
}

export interface ExamSession {
  id: string;
  examScheduleId: string;
  packageId: string;
  studentId: string;
  classId: string;
  startedAt: string;
  deadlineAt: string;
  minSubmitAt: string;
  status: ExamSessionStatus;
  violationCount: number;
  maxViolations: number;
  violationLogs: ViolationLogItem[];
  cameraActive: boolean;
  lastSnapshotDataUrl: string | null;
  lastSnapshotAt: string | null;
  questionOrder: string[];
  optionOrders: Record<string, OptionKey[]>;
  draftAnswers: StudentAnswerItem[];
  flaggedQuestionIds: string[];
  submittedAt: string | null;
  updatedAt: string;
}

export interface StudentExamResult {
  id: string;
  examScheduleId: string;
  packageId: string;
  studentId: string;
  classId: string;
  submittedAt: string;
  durationTakenMinutes: number;
  isSimulated?: boolean;
  answers: StudentAnswerItem[];
}

export interface ComputedResultSummary {
  pgCorrectCount: number;
  pgTotalCount: number;
  pgEarnedPoints: number;
  pgMaxPoints: number;
  essayGradedCount: number;
  essayTotalCount: number;
  essayEarnedPoints: number;
  essayMaxPoints: number;
  totalEarnedPoints: number;
  totalMaxPoints: number;
  finalScore: number;
  gradingStatus: 'DINILAI' | 'MENUNGGU_KOREKSI';
}

export interface ActiveExamWorkspacePayload {
  exam: ExamSchedule;
  subject: Subject | null;
  session: ExamSession;
  questions: StudentSafeQuestion[];
  serverTime: string;
}

export interface SubmitExamResponse {
  session: ExamSession;
  result: StudentExamResult;
  showScoreToStudent: boolean;
  summary: ComputedResultSummary | null;
}

export interface DemoAccountSummary {
  id: string;
  role: UserRole;
  fullName: string;
  identityNumber: string;
  email: string;
  className: string | null;
  demoPasswordHint: string;
}

export interface BootstrapPayload {
  user: UserAccount;
  classes: SchoolClass[];
  subjects: Subject[];
  users: UserAccount[];
  packages: QuestionPackage[];
  questions: QuestionItem[];
  exams: ExamSchedule[];
  results: StudentExamResult[];
  examSessions: ExamSession[];
  studentScoreSummaries?: Record<string, ComputedResultSummary>;
  serverTime: string;
}
