import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  GraduationCap,
  IdCard,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  RefreshCw,
  School,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  auth,
  onAuthStateChanged,
  signInFirebaseWithGoogle,
  signOutFirebase,
  type FirebaseUser,
} from '../../firebase';
import { cbtApi } from '../../services/api';
import { pullDatabaseFromFirestore, pushDatabaseToFirestore } from '../../services/firestoreSync';
import type { BootstrapPayload, QuestionItem } from '../../types/cbt';
import {
  computeStudentResultSummary,
  formatDateId,
  formatDateTimeId,
  formatTimeId,
  getAdminExamStatus,
} from '../../utils/cbt';
import { AppShell } from '../common/AppShell';
import type { NavItem, ShellNotification } from '../common/AppShell';
import { ModernBarChart } from '../common/Charts';
import type { BarChartDatum } from '../common/Charts';
import { ScoreReportView } from '../common/ScoreReportView';
import { SessionMonitorView } from '../common/SessionMonitorView';
import { useToast } from '../common/ToastProvider';
import { ClassManager } from './ClassManager';
import { ExamCardPrinter } from './ExamCardPrinter';
import { ExamScheduleManager } from './ExamScheduleManager';
import { SubjectManager } from './SubjectManager';
import { UserManager } from './UserManager';

type AdminTab =
  | 'overview'
  | 'schedules'
  | 'proctoring'
  | 'scores'
  | 'classes'
  | 'subjects'
  | 'users'
  | 'cards'
  | 'settings';

interface AdminDashboardProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

export function AdminDashboard({ data, onRefresh, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [settingsSubTab, setSettingsSubTab] = useState<'general' | 'cards'>('general');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'WEEKLY' | 'BY_EXAM'>('WEEKLY');
  const { showToast } = useToast();

  // Real Admin display/proctoring preferences persisted in browser localStorage
  const [compactTables, setCompactTables] = useState<boolean>(() => {
    return localStorage.getItem('cbt_pref_compact_tables') === '1';
  });
  const [soundAlerts, setSoundAlerts] = useState<boolean>(() => {
    return localStorage.getItem('cbt_pref_alerts') !== '0';
  });

  // Firebase Cloud Firestore connection & sync state
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [firebaseBusy, setFirebaseBusy] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    return localStorage.getItem('cbt_firebase_last_sync');
  });
  const skipNextAutoSyncRef = useRef(true);

  // Admin Password Change state in Settings
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
    });
    return unsub;
  }, []);

  // Debounced auto-sync to Firebase Firestore whenever Admin data changes while connected
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void pushDatabaseToFirestore({
        classes: data.classes,
        subjects: data.subjects,
        users: data.users,
        packages: data.packages,
        questions: data.questions,
        exams: data.exams,
        results: data.results,
        examSessions: data.examSessions,
      })
        .then((res) => {
          setLastSyncedAt(res.syncedAt);
          localStorage.setItem('cbt_firebase_last_sync', res.syncedAt);
        })
        .catch(() => {
          // Silent background retry via manual sync button if permission/network error
        });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    firebaseUser,
    data.classes,
    data.subjects,
    data.users,
    data.packages,
    data.questions,
    data.exams,
    data.results,
    data.examSessions,
  ]);

  async function handleConnectFirebase() {
    setFirebaseBusy(true);
    try {
      const user = await signInFirebaseWithGoogle();
      setFirebaseUser(user);
      const existingSnapshot = await pullDatabaseFromFirestore();
      if (existingSnapshot) {
        skipNextAutoSyncRef.current = true;
        await cbtApi.hydrateFromFirebase(existingSnapshot);
        await onRefresh();
        showToast({
          tone: 'success',
          title: 'Terhubung & Data Dipulihkan dari Firebase',
          description: `Database tersinkron dari akun ${user.email ?? 'Google Admin'}.`,
        });
      } else {
        const res = await pushDatabaseToFirestore({
          classes: data.classes,
          subjects: data.subjects,
          users: data.users,
          packages: data.packages,
          questions: data.questions,
          exams: data.exams,
          results: data.results,
          examSessions: data.examSessions,
        });
        setLastSyncedAt(res.syncedAt);
        localStorage.setItem('cbt_firebase_last_sync', res.syncedAt);
        showToast({
          tone: 'success',
          title: 'Firebase Firestore Aktif',
          description: 'Seluruh data awal berhasil dicadangkan ke database Firebase.',
        });
      }
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Gagal Menghubungkan Firebase',
        description: err instanceof Error ? err.message : 'Pastikan login menggunakan akun Google Admin.',
      });
    } finally {
      setFirebaseBusy(false);
    }
  }

  async function handlePushToFirebase() {
    setFirebaseBusy(true);
    try {
      const res = await pushDatabaseToFirestore({
        classes: data.classes,
        subjects: data.subjects,
        users: data.users,
        packages: data.packages,
        questions: data.questions,
        exams: data.exams,
        results: data.results,
        examSessions: data.examSessions,
      });
      setLastSyncedAt(res.syncedAt);
      localStorage.setItem('cbt_firebase_last_sync', res.syncedAt);
      showToast({
        tone: 'success',
        title: 'Tersimpan ke Firebase Firestore',
        description: `${res.counts.users} akun, ${res.counts.exams} jadwal, dan ${res.counts.questions} soal disinkronkan.`,
      });
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Sinkronisasi Gagal',
        description: err instanceof Error ? err.message : 'Tidak dapat menulis ke Firebase Firestore.',
      });
    } finally {
      setFirebaseBusy(false);
    }
  }

  async function handlePullFromFirebase() {
    setFirebaseBusy(true);
    try {
      const snapshot = await pullDatabaseFromFirestore();
      if (!snapshot) {
        showToast({
          tone: 'info',
          title: 'Database Firebase Masih Kosong',
          description: 'Gunakan tombol "Simpan ke Firebase" untuk mengunggah data saat ini.',
        });
        return;
      }
      skipNextAutoSyncRef.current = true;
      await cbtApi.hydrateFromFirebase(snapshot);
      await onRefresh();
      showToast({
        tone: 'success',
        title: 'Data Dipulihkan dari Firebase',
        description: `${snapshot.users.length} akun dan ${snapshot.exams.length} jadwal ujian dimuat.`,
      });
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Gagal Memuat dari Firebase',
        description: err instanceof Error ? err.message : 'Periksa akses Google Admin Anda.',
      });
    } finally {
      setFirebaseBusy(false);
    }
  }

  async function handleDisconnectFirebase() {
    await signOutFirebase();
    setFirebaseUser(null);
    showToast({
      tone: 'info',
      title: 'Koneksi Firebase Diputus',
      description: 'Anda dapat menghubungkan kembali kapan saja.',
    });
  }

  async function handleChangeAdminPassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);

    const trimmedNew = newPassword.trim();
    const trimmedConfirm = confirmPassword.trim();

    if (!currentPassword) {
      setPasswordError('Masukkan kata sandi Admin saat ini.');
      return;
    }
    if (trimmedNew.length < 6) {
      setPasswordError('Kata sandi baru minimal harus 6 karakter.');
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setPasswordError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setPasswordBusy(true);
    try {
      await cbtApi.changeAdminPassword({
        currentPassword,
        newPassword: trimmedNew,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      showToast({
        tone: 'success',
        title: 'Kata Sandi Admin Diperbarui',
        description: 'Gunakan kata sandi baru tersebut pada login Admin berikutnya.',
      });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi Admin.');
    } finally {
      setPasswordBusy(false);
    }
  }

  const nowMs = Date.now();
  const lockedSessionsCount = data.examSessions.filter((s) => s.status === 'TERKUNCI').length;
  const activeSessionsCount = data.examSessions.filter((s) => s.status === 'BERLANGSUNG').length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Ringkasan', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'schedules', label: 'Jadwal Ujian', icon: <CalendarClock className="h-4 w-4" /> },
    {
      id: 'proctoring',
      label: 'Pengawasan Sesi',
      icon: <Eye className="h-4 w-4" />,
      badgeCount: lockedSessionsCount,
    },
    { id: 'scores', label: 'Rekapan Nilai', icon: <Award className="h-4 w-4" /> },
    { id: 'classes', label: 'Kelola Kelas', icon: <School className="h-4 w-4" /> },
    { id: 'subjects', label: 'Mata Pelajaran', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'users', label: 'Akun Pengguna', icon: <Users className="h-4 w-4" /> },
    { id: 'cards', label: 'Kartu Peserta', icon: <IdCard className="h-4 w-4" /> },
    { id: 'settings', label: 'Pengaturan', icon: <Settings className="h-4 w-4" /> },
  ];

  const subjectMap = useMemo(() => new Map(data.subjects.map((s) => [s.id, s.name])), [data.subjects]);
  const classMap = useMemo(() => new Map(data.classes.map((c) => [c.id, c.name])), [data.classes]);
  const userMap = useMemo(() => new Map(data.users.map((u) => [u.id, u])), [data.users]);
  const examMap = useMemo(() => new Map(data.exams.map((e) => [e.id, e])), [data.exams]);

  const questionsByPackage = useMemo(() => {
    const map = new Map<string, QuestionItem[]>();
    for (const q of data.questions) {
      const arr = map.get(q.packageId) ?? [];
      arr.push(q);
      map.set(q.packageId, arr);
    }
    return map;
  }, [data.questions]);

  const activeExams = data.exams.filter((e) => getAdminExamStatus(e, nowMs) === 'AKTIF');
  const scheduledExams = data.exams.filter((e) => getAdminExamStatus(e, nowMs) === 'TERJADWAL');
  const completedExams = data.exams.filter((e) => getAdminExamStatus(e, nowMs) === 'SELESAI');
  const studentCount = data.users.filter((u) => u.role === 'SISWA').length;
  const teacherCount = data.users.filter((u) => u.role === 'GURU').length;
  const readyPackagesCount = data.packages.filter((p) => p.status === 'READY').length;

  // Real average score across all stored results
  const scoreMetrics = useMemo(() => {
    if (data.results.length === 0) {
      return { average: 0, pendingEssay: 0 };
    }
    let totalScore = 0;
    let pendingEssay = 0;
    for (const res of data.results) {
      const pkgQuestions = questionsByPackage.get(res.packageId) ?? [];
      const summary = computeStudentResultSummary(res, pkgQuestions);
      totalScore += summary.finalScore;
      if (summary.gradingStatus === 'MENUNGGU_KOREKSI') pendingEssay += 1;
    }
    return {
      average: Math.round((totalScore / data.results.length) * 10) / 10,
      pendingEssay,
    };
  }, [data.results, questionsByPackage]);

  // Real chart data computed from database timestamps and exam submissions
  const activityChartData: BarChartDatum[] = useMemo(() => {
    if (chartMode === 'BY_EXAM') {
      return data.exams.slice(0, 7).map((ex, idx) => {
        const resultCount = data.results.filter((r) => r.examScheduleId === ex.id).length;
        const sessionCount = data.examSessions.filter((s) => s.examScheduleId === ex.id).length;
        const shortName = ex.title.length > 14 ? `${ex.title.slice(0, 12)}…` : ex.title;
        return {
          label: shortName,
          subLabel: `${ex.title} (${resultCount} hasil, ${sessionCount} sesi aktif)`,
          value: resultCount + sessionCount,
          accent: idx % 2 === 0 ? 'royal' : 'sky',
        };
      });
    }

    // 7-day rolling window from real results & active sessions
    const days: BarChartDatum[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(nowMs - offset * 24 * 60 * 60_000);
      const dayKey = d.toISOString().slice(0, 10);
      const weekdayShort = new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(d);
      const fullDate = new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
      }).format(d);

      const resHits = data.results.filter((r) => r.submittedAt.slice(0, 10) === dayKey).length;
      const sesHits = data.examSessions.filter((s) => s.startedAt.slice(0, 10) === dayKey).length;

      days.push({
        label: weekdayShort,
        subLabel: `${fullDate} (${resHits} selesai, ${sesHits} sesi)`,
        value: resHits + sesHits,
        accent: offset === 0 ? 'navy' : offset % 2 === 0 ? 'royal' : 'sky',
      });
    }
    return days;
  }, [chartMode, data.exams, data.results, data.examSessions, nowMs]);

  // Real recent activities compiled chronologically from DB entities
  const recentActivities = useMemo(() => {
    const events: Array<{
      id: string;
      time: string;
      title: string;
      detail: string;
      tone: 'royal' | 'success' | 'warning' | 'danger';
    }> = [];

    data.examSessions.forEach((ses) => {
      const stu = userMap.get(ses.studentId);
      const ex = examMap.get(ses.examScheduleId);
      if (ses.status === 'TERKUNCI') {
        events.push({
          id: `ses_lock_${ses.id}`,
          time: ses.updatedAt,
          title: `Sesi terkunci: ${stu?.fullName ?? 'Siswa'}`,
          detail: `${ex?.title ?? 'Ujian'} (${ses.violationCount} pelanggaran)`,
          tone: 'danger',
        });
      } else {
        events.push({
          id: `ses_${ses.id}`,
          time: ses.updatedAt,
          title:
            ses.status === 'SELESAI'
              ? `${stu?.fullName ?? 'Siswa'} mengirim ujian`
              : `${stu?.fullName ?? 'Siswa'} mengerjakan ujian`,
          detail: ex?.title ?? 'Jadwal Ujian',
          tone: ses.status === 'SELESAI' ? 'success' : 'royal',
        });
      }
    });

    data.results.forEach((res) => {
      const stu = userMap.get(res.studentId);
      const ex = examMap.get(res.examScheduleId);
      events.push({
        id: `res_${res.id}`,
        time: res.submittedAt,
        title: `Hasil tercatat: ${stu?.fullName ?? 'Siswa'}`,
        detail: `${ex?.title ?? 'Ujian'}${res.isSimulated ? ' (Data simulasi)' : ''}`,
        tone: 'success',
      });
    });

    data.exams.forEach((ex) => {
      events.push({
        id: `ex_${ex.id}`,
        time: ex.updatedAt || ex.createdAt,
        title: `Jadwal: ${ex.title}`,
        detail: `${subjectMap.get(ex.subjectId) ?? '-'} · Token ${ex.token ?? '-'}`,
        tone: 'warning',
      });
    });

    return events
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, 6);
  }, [data.examSessions, data.results, data.exams, userMap, examMap, subjectMap]);

  // Real system notifications for header bell
  const notifications: ShellNotification[] = useMemo(() => {
    const list: ShellNotification[] = [];
    if (lockedSessionsCount > 0) {
      list.push({
        id: 'notif_locked',
        tone: 'danger',
        title: `${lockedSessionsCount} Sesi Ujian Terkunci`,
        detail: 'Siswa mencapai batas pelanggaran. Buka tab Pengawasan Sesi untuk meninjau.',
        targetNavId: 'proctoring',
      });
    }
    const camOff = data.examSessions.filter((s) => {
      const ex = examMap.get(s.examScheduleId);
      return ex?.requireCamera && s.status !== 'SELESAI' && !s.cameraActive;
    }).length;
    if (camOff > 0) {
      list.push({
        id: 'notif_cam',
        tone: 'warning',
        title: `${camOff} Kamera Peserta Terputus`,
        detail: 'Periksa koneksi kamera peserta pada sesi wajib kamera.',
        targetNavId: 'proctoring',
      });
    }
    if (scoreMetrics.pendingEssay > 0) {
      list.push({
        id: 'notif_essay',
        tone: 'info',
        title: `${scoreMetrics.pendingEssay} Hasil Menunggu Koreksi Esai`,
        detail: 'Guru mapel dapat menginput skor esai melalui menu Nilai.',
        targetNavId: 'scores',
      });
    }
    if (activeExams.length > 0) {
      list.push({
        id: 'notif_active_exams',
        tone: 'success',
        title: `${activeExams.length} Jadwal Ujian Sedang Aktif`,
        detail: 'Pantau pelaksanaan ujian atau salin token dari Jadwal Ujian.',
        targetNavId: 'schedules',
      });
    }
    return list;
  }, [lockedSessionsCount, data.examSessions, examMap, scoreMetrics.pendingEssay, activeExams.length]);

  const headerMeta: Record<AdminTab, { title: string; subtitle: string }> = {
    overview: {
      title: 'Ringkasan Administrator',
      subtitle: 'Pantau statistik sekolah, jadwal ujian aktif, dan aktivitas peserta secara terpadu.',
    },
    schedules: {
      title: 'Manajemen Jadwal Ujian',
      subtitle: 'Atur jadwal ujian, paket soal siap jadwal, kelas peserta, dan token akses.',
    },
    proctoring: {
      title: 'Pengawasan Sesi Ujian',
      subtitle: 'Pantau status kamera siswa, catatan pelanggaran, dan buka kunci sesi yang terkunci.',
    },
    scores: {
      title: 'Rekapan Nilai Seluruh Siswa',
      subtitle: 'Lihat rekapan nilai per jadwal ujian atau kelas dan unduh laporan CSV atau PDF.',
    },
    classes: {
      title: 'Master Data Kelas',
      subtitle: 'Tambah, ubah, atau hapus data rombongan belajar sekolah.',
    },
    subjects: {
      title: 'Master Data Mata Pelajaran',
      subtitle: 'Kelola daftar mata pelajaran yang diujikan pada sistem CBT.',
    },
    users: {
      title: 'Manajemen Akun Pengguna',
      subtitle: 'Kelola akun Admin, Guru, dan Siswa beserta penempatan kelas siswa.',
    },
    cards: {
      title: 'Pengaturan & Cetak Kartu Peserta (PDF)',
      subtitle: 'Atur tanggal, lokasi, nama, kata sandi peserta, serta unduh kartu ujian dalam format PDF.',
    },
    settings: {
      title: 'Pengaturan Sistem, Kartu Peserta & Keamanan',
      subtitle: 'Kelola kebijakan pengawasan, kata sandi Admin, cadangan Firebase, dan cetak kartu peserta PDF.',
    },
  };

  async function handleCopyToken(examId: string, token?: string) {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedId(examId);
      showToast({
        tone: 'success',
        title: 'Token Ujian Disalin',
        description: `Kode token ${token} siap dibagikan kepada peserta ujian.`,
      });
      window.setTimeout(() => setCopiedId((prev) => (prev === examId ? null : prev)), 2000);
    } catch {
      showToast({
        tone: 'error',
        title: 'Gagal Menyalin Token',
        description: 'Salin kode token secara manual dari kolom tabel.',
      });
    }
  }

  return (
    <AppShell
      user={data.user}
      navItems={navItems}
      activeNavId={activeTab}
      onSelectNav={(id) => setActiveTab(id as AdminTab)}
      greetingTitle="Selamat datang, Administrator"
      pageTitle={headerMeta[activeTab].title}
      pageSubtitle={headerMeta[activeTab].subtitle}
      notifications={notifications}
      profileNavId="settings"
      onLogout={onLogout}
    >
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* 4 Main KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Total Siswa</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {studentCount}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                  <GraduationCap className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                Tersebar di {data.classes.length} kelas aktif
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Total Guru</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {teacherCount}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#16A34A]">
                  <UserCheck className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                {data.subjects.length} mata pelajaran · {data.packages.length} paket soal
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Ujian Aktif</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {activeExams.length}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0284C7]">
                  <CalendarClock className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                {scheduledExams.length} terjadwal · {activeSessionsCount} peserta live
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Rata-rata Nilai</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {scoreMetrics.average}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#F59E0B]">
                  <Award className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                Dari {data.results.length} hasil ujian tersimpan
              </p>
            </div>
          </div>

          {/* Analytics Chart + Summary Stats */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="cbt-card p-5 sm:p-6 lg:col-span-8">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                    <BarChart3 className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#102A56]">Aktivitas Ujian</h2>
                    <p className="text-xs text-[#64748B]">
                      Jumlah pengerjaan dan hasil terkumpul dari database nyata
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setChartMode('WEEKLY')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      chartMode === 'WEEKLY'
                        ? 'bg-white text-[#102A56] shadow-xs'
                        : 'text-[#64748B] hover:text-[#172B4D]'
                    }`}
                  >
                    7 Hari Terakhir
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('BY_EXAM')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      chartMode === 'BY_EXAM'
                        ? 'bg-white text-[#102A56] shadow-xs'
                        : 'text-[#64748B] hover:text-[#172B4D]'
                    }`}
                  >
                    Per Jadwal Ujian
                  </button>
                </div>
              </div>

              <ModernBarChart
                data={activityChartData}
                emptyText="Belum ada data pengerjaan atau hasil ujian pada periode ini."
              />
            </section>

            <section className="cbt-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-4">
              <div>
                <h2 className="text-base font-bold text-[#102A56]">Ringkasan Statistik</h2>
                <p className="mt-0.5 text-xs text-[#64748B]">Kondisi kesiapan ujian sekolah</p>

                <div className="mt-5 divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-[#64748B]">Paket Soal Siap Jadwal</span>
                    <span className="font-mono font-bold text-[#102A56] tabular-nums">
                      {readyPackagesCount}/{data.packages.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-[#64748B]">Total Butir Soal</span>
                    <span className="font-mono font-bold text-[#102A56] tabular-nums">
                      {data.questions.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-[#64748B]">Jadwal Ujian Selesai</span>
                    <span className="font-mono font-bold text-[#102A56] tabular-nums">
                      {completedExams.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-[#64748B]">Sesi Terkunci (Pelanggaran)</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        lockedSessionsCount > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                      }`}
                    >
                      {lockedSessionsCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-[#64748B]">Menunggu Koreksi Esai</span>
                    <span className="font-mono font-bold text-[#F59E0B] tabular-nums">
                      {scoreMetrics.pendingEssay}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('schedules')}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                >
                  <span>Kelola Jadwal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('proctoring')}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-[#F4F7FC] whitespace-nowrap"
                >
                  <span>Awasi Sesi</span>
                </button>
              </div>
            </section>
          </div>

          {/* Latest Exam Schedules + Recent Activity Feed */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="cbt-card overflow-hidden lg:col-span-8">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-base font-bold text-[#102A56]">Jadwal Ujian Terbaru</h2>
                  <p className="text-xs text-[#64748B]">
                    Status pelaksanaan ujian dan token akses peserta
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('schedules')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap shrink-0"
                >
                  <span>Lihat Semua</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                      <th className="px-5 py-3">Ujian &amp; Mapel</th>
                      <th className="px-5 py-3">Kelas</th>
                      <th className="px-5 py-3">Jadwal</th>
                      <th className="px-5 py-3">Token</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.exams.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-10 text-center text-sm text-[#64748B]">
                          Belum ada jadwal ujian dibuat.
                        </td>
                      </tr>
                    ) : (
                      data.exams.slice(0, 5).map((exam) => {
                        const st = getAdminExamStatus(exam, nowMs);
                        const cls = exam.classIds
                          .map((cid) => classMap.get(cid))
                          .filter(Boolean)
                          .join(', ');
                        const copied = copiedId === exam.id;
                        return (
                          <tr key={exam.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-[#172B4D]">{exam.title}</p>
                              <p className="mt-0.5 text-xs text-[#64748B]">
                                {subjectMap.get(exam.subjectId) ?? '-'} · {exam.durationMinutes} menit
                              </p>
                            </td>
                            <td className="px-5 py-3.5 text-xs font-medium text-[#172B4D]">
                              {cls || '-'}
                            </td>
                            <td className="px-5 py-3.5 text-xs text-[#64748B] tabular-nums">
                              <p className="font-medium text-[#172B4D]">{formatDateId(exam.startAt)}</p>
                              <p>
                                {formatTimeId(exam.startAt)}–{formatTimeId(exam.endAt)}
                              </p>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="inline-flex items-center gap-1.5">
                                <span className="rounded-lg border border-slate-200 bg-[#F4F7FC] px-2 py-1 font-mono text-xs font-bold tracking-wider text-[#102A56]">
                                  {exam.token}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyToken(exam.id, exam.token)}
                                  className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-[#172B4D] hover:bg-slate-50 whitespace-nowrap"
                                >
                                  {copied ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#16A34A]" />
                                      <span className="text-[#16A34A]">Disalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Salin</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </td>
                            <td className="px-5 py-3.5 text-xs font-semibold">
                              {st === 'AKTIF' && (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[#16A34A] whitespace-nowrap">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Aktif</span>
                                </span>
                              )}
                              {st === 'TERJADWAL' && (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-700 whitespace-nowrap">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>Terjadwal</span>
                                </span>
                              )}
                              {st === 'SELESAI' && (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[#64748B] whitespace-nowrap">
                                  <span>Selesai</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Recent Activity Feed */}
            <section className="cbt-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#2563EB]" />
                    <h2 className="text-base font-bold text-[#102A56]">Aktivitas Terbaru</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('scores')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                  >
                    Rekap
                  </button>
                </div>

                <div className="mt-4 divide-y divide-slate-100">
                  {recentActivities.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#64748B]">
                      Belum ada aktivitas ujian tercatat.
                    </p>
                  ) : (
                    recentActivities.map((ev) => (
                      <div key={ev.id} className="flex items-start gap-3 py-3 text-xs">
                        <span
                          className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                            ev.tone === 'danger'
                              ? 'bg-[#DC2626]'
                              : ev.tone === 'warning'
                                ? 'bg-[#F59E0B]'
                                : ev.tone === 'success'
                                  ? 'bg-[#16A34A]'
                                  : 'bg-[#2563EB]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[#172B4D]">{ev.title}</p>
                          <p className="mt-0.5 truncate text-[#64748B]">{ev.detail}</p>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-[#64748B] tabular-nums">
                          {formatTimeId(ev.time)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'schedules' && (
        <ExamScheduleManager
          exams={data.exams}
          subjects={data.subjects}
          classes={data.classes}
          packages={data.packages}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'proctoring' && (
        <SessionMonitorView
          exams={data.exams}
          classes={data.classes}
          subjects={data.subjects}
          users={data.users}
          sessions={data.examSessions}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'scores' && (
        <ScoreReportView
          exams={data.exams}
          classes={data.classes}
          subjects={data.subjects}
          users={data.users}
          questions={data.questions}
          results={data.results}
          allowEssayGrading={false}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'classes' && (
        <ClassManager classes={data.classes} users={data.users} onRefresh={onRefresh} />
      )}

      {activeTab === 'subjects' && (
        <SubjectManager
          subjects={data.subjects}
          packages={data.packages}
          exams={data.exams}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'users' && (
        <UserManager
          users={data.users}
          classes={data.classes}
          currentUserId={data.user.id}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'cards' && (
        <ExamCardPrinter classes={data.classes} users={data.users} exams={data.exams} />
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6">
          {/* Sub-tab Pengaturan (Umum & Sandi Admin vs Cetak Kartu Peserta PDF) */}
          <div className="cbt-card flex flex-wrap items-center gap-1.5 p-1.5 sm:inline-flex print:hidden">
            <button
              type="button"
              onClick={() => setSettingsSubTab('general')}
              className={`inline-flex min-h-9 items-center gap-2 rounded-xl px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                settingsSubTab === 'general'
                  ? 'bg-[#102A56] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B4D]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Kebijakan &amp; Kata Sandi Admin</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsSubTab('cards')}
              className={`inline-flex min-h-9 items-center gap-2 rounded-xl px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                settingsSubTab === 'cards'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B4D]'
              }`}
            >
              <IdCard className="h-3.5 w-3.5" />
              <span>Cetak Kartu Peserta (PDF)</span>
            </button>
          </div>

          {settingsSubTab === 'cards' ? (
            <ExamCardPrinter classes={data.classes} users={data.users} exams={data.exams} />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="cbt-card p-6 lg:col-span-7 space-y-5">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#102A56]">
                      Kebijakan Pengawasan &amp; Keamanan Ujian
                    </h2>
                <p className="text-xs text-[#64748B]">
                  Parameter inti pengawasan ruang ujian siswa yang aktif pada server CendekiaCBT
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="font-semibold text-[#172B4D]">Batas Maksimal Pelanggaran Sesi</p>
                  <p className="text-xs text-[#64748B]">
                    Sesi siswa otomatis terkunci dan menunggu pembukaan kunci oleh Admin/Guru
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-[#102A56] tabular-nums">
                  3 kali
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="font-semibold text-[#172B4D]">Interval Cuplikan Kamera Wajib</p>
                  <p className="text-xs text-[#64748B]">
                    Kamera siswa mengirim snapshot berkala selama ujian wajib kamera berlangsung
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-[#102A56] tabular-nums">
                  12 detik
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="font-semibold text-[#172B4D]">Validasi Waktu Kirim Minimal</p>
                  <p className="text-xs text-[#64748B]">
                    Dicegah pada tombol antarmuka serta validasi langsung di server backend
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-semibold text-xs text-[#16A34A]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Aktif</span>
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="font-semibold text-[#172B4D]">Autentikasi Token Ujian</p>
                  <p className="text-xs text-[#64748B]">
                    Kode acak 6 karakter unik per jadwal ujian untuk masuk ke ruang soal
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-[#2563EB]">6 Karakter</span>
              </div>
            </div>

            <form
              onSubmit={handleChangeAdminPassword}
              className="mt-2 space-y-4 rounded-xl border border-slate-200 bg-[#F4F7FC]/70 p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#102A56] text-white">
                  <KeyRound className="h-4 w-4 text-[#38BDF8]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#102A56]">Ubah Kata Sandi Admin</h3>
                  <p className="text-xs text-[#64748B]">
                    Perbarui kata sandi akun Administrator yang sedang aktif ({data.user.identityNumber})
                  </p>
                </div>
              </div>

              {passwordError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
                  {passwordError}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="admin-current-password"
                    className="mb-1 block text-xs font-semibold text-[#172B4D]"
                  >
                    Kata Sandi Saat Ini
                  </label>
                  <div className="relative">
                    <input
                      id="admin-current-password"
                      type={showCurrentPassword ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Masukkan kata sandi saat ini"
                      autoComplete="current-password"
                      className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 pr-10 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                      aria-label={showCurrentPassword ? 'Sembunyikan sandi saat ini' : 'Tampilkan sandi saat ini'}
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="admin-new-password"
                      className="mb-1 block text-xs font-semibold text-[#172B4D]"
                    >
                      Kata Sandi Baru
                    </label>
                    <div className="relative">
                      <input
                        id="admin-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        autoComplete="new-password"
                        className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 pr-10 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                        aria-label={showNewPassword ? 'Sembunyikan sandi baru' : 'Tampilkan sandi baru'}
                      >
                        {showNewPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-confirm-password"
                      className="mb-1 block text-xs font-semibold text-[#172B4D]"
                    >
                      Konfirmasi Kata Sandi Baru
                    </label>
                    <input
                      id="admin-confirm-password"
                      type={showNewPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi baru"
                      autoComplete="new-password"
                      className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-[#64748B]">
                  Sandi disimpan terenkripsi dan sesi perangkat lain akan otomatis keluar.
                </p>
                <button
                  type="submit"
                  disabled={passwordBusy}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#102A56] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-950 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#38BDF8]" />
                  <span>{passwordBusy ? 'Menyimpan...' : 'Simpan Kata Sandi Admin'}</span>
                </button>
              </div>
            </form>
          </section>

          <section className="cbt-card p-6 lg:col-span-5 space-y-5">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-base font-bold text-[#102A56]">Preferensi Tampilan Admin</h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Disimpan pada perangkat Anda tanpa mengubah konfigurasi server
              </p>
            </div>

            <div className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 transition-colors hover:bg-[#F4F7FC]/60">
                <div>
                  <p className="text-sm font-semibold text-[#172B4D]">Notifikasi Umpan Balik</p>
                  <p className="text-xs text-[#64748B]">
                    Tampilkan notifikasi toast saat menyimpan data atau menyalin token
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={soundAlerts}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSoundAlerts(next);
                    localStorage.setItem('cbt_pref_alerts', next ? '1' : '0');
                    showToast({
                      tone: 'info',
                      title: 'Preferensi Disimpan',
                      description: next
                        ? 'Notifikasi umpan balik diaktifkan.'
                        : 'Preferensi notifikasi diperbarui.',
                    });
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 transition-colors hover:bg-[#F4F7FC]/60">
                <div>
                  <p className="text-sm font-semibold text-[#172B4D]">Mode Ringkas Pengawasan</p>
                  <p className="text-xs text-[#64748B]">
                    Prioritaskan tampilan ringkas untuk layar berukuran 1024px–1366px
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={compactTables}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setCompactTables(next);
                    localStorage.setItem('cbt_pref_compact_tables', next ? '1' : '0');
                    showToast({
                      tone: 'success',
                      title: 'Preferensi Tampilan Disimpan',
                    });
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 text-xs text-[#64748B] space-y-3">
              <div>
                <p className="font-semibold text-[#172B4D]">Cadangan Cloud Firebase Firestore (Opsional)</p>
                <p className="mt-0.5">
                  {firebaseUser
                    ? lastSyncedAt
                      ? `Terhubung sebagai ${firebaseUser.email ?? firebaseUser.uid} · Sinkron terakhir: ${formatDateTimeId(lastSyncedAt)}`
                      : `Terhubung sebagai ${firebaseUser.email ?? firebaseUser.uid}`
                    : 'Aplikasi berjalan otomatis dengan database server bawaan. Hubungkan akun Google Admin bila ingin menyinkronkan cadangan ke Firebase.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {firebaseUser ? (
                  <>
                    <button
                      type="button"
                      disabled={firebaseBusy}
                      onClick={() => void handlePushToFirebase()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${firebaseBusy ? 'animate-spin' : ''}`} />
                      <span>Sinkronkan Sekarang</span>
                    </button>
                    <button
                      type="button"
                      disabled={firebaseBusy}
                      onClick={() => void handlePullFromFirebase()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Muat dari Firebase</span>
                    </button>
                    <button
                      type="button"
                      disabled={firebaseBusy}
                      onClick={() => void handleDisconnectFirebase()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Putus Koneksi</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={firebaseBusy}
                    onClick={() => void handleConnectFirebase()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#102A56] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-950 disabled:opacity-60"
                  >
                    <Cloud className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>{firebaseBusy ? 'Menghubungkan...' : 'Hubungkan Firebase (Google)'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 text-xs text-[#64748B]">
              <p className="font-semibold text-[#172B4D]">Informasi Akun Administrator</p>
              <p className="mt-1">
                Nama: <span className="font-semibold text-[#172B4D]">{data.user.fullName}</span>
              </p>
              <p className="mt-0.5 font-mono">
                NIP/Kode: {data.user.identityNumber}
                {data.user.email ? ` · ${data.user.email}` : ''}
              </p>
              <p className="mt-0.5">
                Waktu Server: {formatDateTimeId(data.serverTime)}
              </p>
            </div>
          </section>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
