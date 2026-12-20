import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  Calendar,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Play,
  School,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type {
  ActiveExamWorkspacePayload,
  BootstrapPayload,
  ExamSchedule,
  ExamSession,
  StudentExamStatus,
} from '../../types/cbt';
import { formatDateId, formatDateTimeId, formatTimeId, getStudentExamStatus } from '../../utils/cbt';
import { AppShell } from '../common/AppShell';
import type { NavItem, ShellNotification } from '../common/AppShell';
import { ModernBarChart } from '../common/Charts';
import type { BarChartDatum } from '../common/Charts';
import { ExamRoomView } from './ExamRoomView';
import { ExamTokenModal } from './ExamTokenModal';

type SiswaTab = 'dashboard' | 'exams' | 'history' | 'scores' | 'profile';

interface SiswaDashboardProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

export function SiswaDashboard({ data, onRefresh, onLogout }: SiswaDashboardProps) {
  const [activeTab, setActiveTab] = useState<SiswaTab>('dashboard');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentExamStatus>('ALL');
  const [selectedExam, setSelectedExam] = useState<ExamSchedule | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<ActiveExamWorkspacePayload | null>(null);

  const studentClass = data.classes.find((c) => c.id === data.user.classId) ?? null;
  const subjectMap = useMemo(() => new Map(data.subjects.map((s) => [s.id, s])), [data.subjects]);
  const sessionByExamId = useMemo(
    () => new Map(data.examSessions.map((s) => [s.examScheduleId, s])),
    [data.examSessions],
  );
  const resultByExamId = useMemo(
    () => new Map(data.results.map((r) => [r.examScheduleId, r])),
    [data.results],
  );

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'exams', label: 'Ujian Saya', icon: <BookOpenCheck className="h-4 w-4" /> },
    { id: 'history', label: 'Riwayat Ujian', icon: <History className="h-4 w-4" /> },
    { id: 'scores', label: 'Hasil & Nilai', icon: <Award className="h-4 w-4" /> },
    { id: 'profile', label: 'Profil', icon: <UserIcon className="h-4 w-4" /> },
  ];

  const nowMs = Date.now();
  const categorized = useMemo(() => {
    return data.exams.map((exam) => {
      const session = sessionByExamId.get(exam.id);
      const result = resultByExamId.get(exam.id);
      const baseStatus = getStudentExamStatus(exam, nowMs);
      const effectiveStatus: StudentExamStatus =
        session?.status === 'SELESAI' || Boolean(result) ? 'SELESAI' : baseStatus;
      return {
        exam,
        session,
        result,
        status: effectiveStatus,
      };
    });
  }, [data.exams, sessionByExamId, resultByExamId, nowMs]);

  const readyCount = categorized.filter((item) => item.status === 'SIAP_DIKERJAKAN').length;
  const upcomingCount = categorized.filter((item) => item.status === 'BELUM_DIMULAI').length;
  const completedList = categorized.filter((item) => item.status === 'SELESAI');
  const completedCount = completedList.length;

  const filteredList = useMemo(() => {
    if (statusFilter === 'ALL') return categorized;
    return categorized.filter((item) => item.status === statusFilter);
  }, [categorized, statusFilter]);

  const filterTabs: Array<{ id: 'ALL' | StudentExamStatus; label: string }> = [
    { id: 'ALL', label: `Semua (${categorized.length})` },
    { id: 'SIAP_DIKERJAKAN', label: `Siap Dikerjakan (${readyCount})` },
    { id: 'BELUM_DIMULAI', label: `Belum Dimulai (${upcomingCount})` },
    { id: 'SELESAI', label: `Selesai (${completedCount})` },
  ];

  // Pick top priority featured exam for Hero Card
  const featuredItem = useMemo(() => {
    const locked = categorized.find((c) => c.session?.status === 'TERKUNCI');
    if (locked) return locked;
    const inProgress = categorized.find((c) => c.session?.status === 'BERLANGSUNG');
    if (inProgress) return inProgress;
    const ready = categorized.find((c) => c.status === 'SIAP_DIKERJAKAN');
    if (ready) return ready;
    const upcoming = categorized
      .filter((c) => c.status === 'BELUM_DIMULAI')
      .sort((a, b) => Date.parse(a.exam.startAt) - Date.parse(b.exam.startAt))[0];
    if (upcoming) return upcoming;
    return categorized[0] ?? null;
  }, [categorized]);

  const nextScheduleList = useMemo(() => {
    return categorized
      .filter((c) => c.exam.id !== featuredItem?.exam.id && c.status !== 'SELESAI')
      .sort((a, b) => Date.parse(a.exam.startAt) - Date.parse(b.exam.startAt))
      .slice(0, 4);
  }, [categorized, featuredItem]);

  // Visible published student scores
  const visibleScoreItems = useMemo(() => {
    return completedList
      .map((item) => {
        const summary = data.studentScoreSummaries?.[item.exam.id];
        if (!item.exam.showScoreToStudent || !summary) return null;
        const subject = subjectMap.get(item.exam.subjectId);
        return {
          ...item,
          subject,
          summary,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [completedList, data.studentScoreSummaries, subjectMap]);

  const averageScore = useMemo(() => {
    if (visibleScoreItems.length === 0) return null;
    const sum = visibleScoreItems.reduce((acc, item) => acc + item.summary.finalScore, 0);
    return Math.round((sum / visibleScoreItems.length) * 10) / 10;
  }, [visibleScoreItems]);

  const scoreChartData: BarChartDatum[] = useMemo(() => {
    return visibleScoreItems.slice(0, 6).map((item, idx) => ({
      label: item.subject?.code ?? item.exam.title.slice(0, 8),
      subLabel: item.exam.title,
      value: item.summary.finalScore,
      accent: idx % 2 === 0 ? 'royal' : 'sky',
    }));
  }, [visibleScoreItems]);

  const notifications: ShellNotification[] = useMemo(() => {
    const list: ShellNotification[] = [];
    const locked = categorized.filter((c) => c.session?.status === 'TERKUNCI');
    if (locked.length > 0) {
      list.push({
        id: 'stu_locked',
        tone: 'danger',
        title: 'Sesi Ujian Terkunci',
        detail: `${locked[0].exam.title} terkunci. Hubungi Guru atau Admin untuk membuka kunci.`,
        targetNavId: 'exams',
      });
    }
    if (readyCount > 0) {
      list.push({
        id: 'stu_ready',
        tone: 'success',
        title: `${readyCount} Ujian Siap Dikerjakan`,
        detail: 'Siapkan token ujian dari pengawas dan periksa kamera bila diwajibkan.',
        targetNavId: 'exams',
      });
    }
    if (upcomingCount > 0) {
      list.push({
        id: 'stu_upcoming',
        tone: 'info',
        title: `${upcomingCount} Ujian Terjadwal Berikutnya`,
        detail: 'Pantau waktu mulai ujian agar tidak terlambat masuk ruang soal.',
        targetNavId: 'exams',
      });
    }
    return list;
  }, [categorized, readyCount, upcomingCount]);

  // Fullscreen proctored exam workspace takes over when active
  if (activeWorkspace) {
    return (
      <ExamRoomView
        student={data.user}
        initialWorkspace={activeWorkspace}
        onExitToDashboard={async () => {
          setActiveWorkspace(null);
          await onRefresh();
        }}
      />
    );
  }

  function renderStudentStatus(status: StudentExamStatus, session?: ExamSession) {
    if (session?.status === 'SELESAI' || status === 'SELESAI') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{session?.status === 'SELESAI' ? 'Sudah Dikirim' : 'Selesai'}</span>
        </span>
      );
    }
    if (session?.status === 'TERKUNCI') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-[#DC2626] whitespace-nowrap">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>Sesi Terkunci</span>
        </span>
      );
    }
    if (session?.status === 'BERLANGSUNG') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#2563EB] whitespace-nowrap">
          <Play className="h-3.5 w-3.5 shrink-0" />
          <span>Sedang Dikerjakan</span>
        </span>
      );
    }

    switch (status) {
      case 'SIAP_DIKERJAKAN':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Siap Dikerjakan</span>
          </span>
        );
      case 'BELUM_DIMULAI':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Segera Dimulai</span>
          </span>
        );
    }
  }

  const firstName = data.user.fullName.trim().split(/\s+/)[0] || data.user.fullName;
  const selectedExistingSession = selectedExam ? sessionByExamId.get(selectedExam.id) : undefined;

  const headerMeta: Record<SiswaTab, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Dashboard Siswa',
      subtitle: 'Semangat belajar dan raih prestasi terbaik!',
    },
    exams: {
      title: 'Daftar Ujian Saya',
      subtitle: `Jadwal ujian resmi untuk kelas ${studentClass?.name ?? 'Anda'}.`,
    },
    history: {
      title: 'Riwayat Pengerjaan Ujian',
      subtitle: 'Catatan ujian yang telah selesai Anda kerjakan dan kirim.',
    },
    scores: {
      title: 'Hasil & Nilai Ujian',
      subtitle: 'Rekap nilai ujian yang telah dipublikasikan sesuai kebijakan ujian.',
    },
    profile: {
      title: 'Profil Peserta Didik',
      subtitle: 'Informasi identitas siswa, kelas terdaftar, dan pengaturan keluar.',
    },
  };

  function renderExamActionButton(exam: ExamSchedule, status: StudentExamStatus, session?: ExamSession) {
    const isSubmitted = session?.status === 'SELESAI';
    const isLocked = session?.status === 'TERKUNCI';
    const isInProgress = session?.status === 'BERLANGSUNG';
    const canOpenGate = !isSubmitted && (status === 'SIAP_DIKERJAKAN' || isInProgress || isLocked);

    if (isSubmitted) {
      return (
        <button
          type="button"
          disabled
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-[#16A34A] cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Ujian Telah Dikirim</span>
        </button>
      );
    }

    if (canOpenGate) {
      return (
        <button
          type="button"
          onClick={() => setSelectedExam(exam)}
          className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 ${
            isLocked ? 'bg-[#DC2626] hover:bg-red-700' : 'bg-[#2563EB] hover:bg-blue-700'
          }`}
        >
          {isLocked ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              <span>Cek Kunci Sesi</span>
            </>
          ) : isInProgress ? (
            <>
              <Play className="h-3.5 w-3.5" />
              <span>Lanjutkan Ujian</span>
            </>
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5" />
              <span>Masuk Ujian</span>
            </>
          )}
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-medium text-slate-400 cursor-not-allowed whitespace-nowrap shrink-0"
      >
        <span>{status === 'BELUM_DIMULAI' ? 'Menunggu Jadwal' : 'Ujian Berakhir'}</span>
      </button>
    );
  }

  return (
    <AppShell
      user={data.user}
      classNameLabel={studentClass?.name ?? 'Tanpa Kelas'}
      navItems={navItems}
      activeNavId={activeTab}
      onSelectNav={(id) => setActiveTab(id as SiswaTab)}
      greetingTitle={`Halo, ${firstName}!`}
      pageTitle={headerMeta[activeTab].title}
      pageSubtitle={headerMeta[activeTab].subtitle}
      notifications={notifications}
      profileNavId="profile"
      onLogout={onLogout}
    >
      {/* OVERVIEW DASHBOARD TAB */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* Student Compact Status Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="cbt-card p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Siap Dikerjakan</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-[#102A56] tabular-nums">
                    {readyCount}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-[#16A34A]">
                  <Play className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-2 text-xs text-[#64748B]">Siapkan token ujian dari pengawas</p>
            </div>

            <div className="cbt-card p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Belum Dimulai</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-[#102A56] tabular-nums">
                    {upcomingCount}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-[#F59E0B]">
                  <Clock className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-2 text-xs text-[#64748B]">Menunggu waktu jadwal dibuka</p>
            </div>

            <div className="cbt-card p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Kelas Terdaftar</p>
                  <p className="mt-1.5 text-2xl font-bold text-[#102A56]">
                    {studentClass?.name ?? '-'}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                  <School className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-2 font-mono text-xs text-[#64748B] tabular-nums">
                NIS {data.user.identityNumber}
              </p>
            </div>
          </div>

          {/* Hero Featured Exam Card */}
          {featuredItem ? (
            <section className="cbt-card overflow-hidden p-6 sm:p-7">
              <div className="flex flex-col gap-6 md:flex-row md:items-center">
                {/* Clean Subject Illustration Tile */}
                <div className="flex h-28 w-full shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#EFF6FF] to-[#DBEAFE] text-[#2563EB] md:h-40 md:w-44">
                  <div className="relative flex flex-col items-center gap-2">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-sm">
                      <ClipboardList className="h-7 w-7 text-[#102A56]" />
                    </div>
                    <span className="font-mono text-xs font-bold tracking-wider text-[#2563EB]">
                      {subjectMap.get(featuredItem.exam.subjectId)?.code ?? 'CBT'}
                    </span>
                  </div>
                </div>

                {/* Exam Metadata & CTA */}
                <div className="flex min-w-0 flex-1 flex-col justify-between space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#2563EB]">
                        {subjectMap.get(featuredItem.exam.subjectId)?.name ?? 'Mata Pelajaran'}
                      </p>
                      <h2 className="mt-1 text-xl font-bold tracking-tight text-[#102A56] sm:text-2xl">
                        {featuredItem.exam.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {featuredItem.exam.packageTitle}
                      </p>
                    </div>
                    {renderStudentStatus(featuredItem.status, featuredItem.session)}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 border-y border-slate-100 py-3.5 text-xs text-[#172B4D] sm:grid-cols-3 tabular-nums">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 shrink-0 text-[#2563EB]" />
                      <span>
                        {formatDateId(featuredItem.exam.startAt)},{' '}
                        {formatTimeId(featuredItem.exam.startAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 shrink-0 text-[#2563EB]" />
                      <span>Durasi: {featuredItem.exam.durationMinutes} Menit</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Camera className="h-4 w-4 shrink-0 text-[#2563EB]" />
                      <span>
                        {featuredItem.exam.requireCamera ? 'Wajib Kamera & Token' : 'Wajib Token 6 Karakter'}
                      </span>
                    </div>
                  </div>

                  {featuredItem.session?.status === 'TERKUNCI' && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#DC2626]">
                      Sesi Anda terkunci ({featuredItem.session.violationCount}/
                      {featuredItem.session.maxViolations} pelanggaran). Hubungi pengawas untuk
                      membuka kunci sesi.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[#64748B] tabular-nums">
                      Minimal kirim: <strong>{featuredItem.exam.minSubmitMinutes} menit</strong> ·
                      Batas akhir {formatDateTimeId(featuredItem.exam.endAt)}
                    </span>
                    {renderExamActionButton(
                      featuredItem.exam,
                      featuredItem.status,
                      featuredItem.session,
                    )}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section className="cbt-card p-10 text-center">
              <CalendarClock className="mx-auto h-9 w-9 text-[#64748B]" />
              <p className="mt-3 text-base font-bold text-[#102A56]">
                Belum ada jadwal ujian untuk kelas Anda
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Jadwal ujian untuk kelas {studentClass?.name ?? 'Anda'} akan muncul otomatis setelah
                diterbitkan oleh Admin.
              </p>
            </section>
          )}

          {/* Next Exam Schedules + Score Summary Chart */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="cbt-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-[#2563EB]" />
                    <h2 className="text-base font-bold text-[#102A56]">Jadwal Ujian Berikutnya</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('exams')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                  >
                    <span>Lihat Semua</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-4 divide-y divide-slate-100">
                  {nextScheduleList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#64748B]">
                      Tidak ada jadwal ujian tambahan setelah ujian utama di atas.
                    </p>
                  ) : (
                    nextScheduleList.map(({ exam, session, status }) => {
                      const subj = subjectMap.get(exam.subjectId);
                      return (
                        <div
                          key={exam.id}
                          className="flex items-center justify-between gap-3 py-3.5"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F4F7FC] text-[#2563EB]">
                              <BookOpen className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#172B4D]">
                                {subj?.name ?? exam.title}
                              </p>
                              <p className="truncate text-xs text-[#64748B] tabular-nums">
                                {exam.title} · {formatDateId(exam.startAt)} ({formatTimeId(exam.startAt)})
                              </p>
                            </div>
                          </div>
                          {renderStudentStatus(status, session)}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </section>

            <section className="cbt-card p-5 sm:p-6 lg:col-span-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#2563EB]" />
                  <h2 className="text-base font-bold text-[#102A56]">Ringkasan Hasil Ujian</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('scores')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                >
                  <span>Detail Nilai</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
                <div className="rounded-2xl border border-slate-100 bg-[#F4F7FC] p-4 sm:col-span-4">
                  <p className="text-xs font-semibold text-[#64748B]">Nilai Rata-rata</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {averageScore !== null ? averageScore : '-'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                    {visibleScoreItems.length} ujian dipublikasikan
                  </p>
                </div>

                <div className="sm:col-span-8">
                  <ModernBarChart
                    data={scoreChartData}
                    maxValue={100}
                    height={148}
                    emptyText="Nilai akan muncul setelah ujian selesai dan diizinkan tampil."
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* UJIAN SAYA TAB */}
      {activeTab === 'exams' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#64748B] hover:text-[#172B4D]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredList.length === 0 ? (
            <div className="cbt-card px-6 py-12 text-center">
              <CalendarClock className="mx-auto h-8 w-8 text-[#64748B]" />
              <p className="mt-3 text-sm font-bold text-[#102A56]">
                Belum ada jadwal ujian pada kategori ini
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Jadwal ujian untuk kelas {studentClass?.name ?? 'Anda'} akan muncul otomatis setelah
                diterbitkan oleh Admin.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredList.map(({ exam, session, status }) => {
                const subject = subjectMap.get(exam.subjectId);
                const isSubmitted = session?.status === 'SELESAI';
                const isLocked = session?.status === 'TERKUNCI';
                const result = resultByExamId.get(exam.id);
                const scoreSummary = data.studentScoreSummaries?.[exam.id];

                return (
                  <article key={exam.id} className="cbt-card flex flex-col justify-between p-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-xs font-semibold text-[#2563EB]">
                          <span>{subject?.name ?? 'Mata Pelajaran'}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono">{subject?.code ?? '-'}</span>
                        </p>
                        {renderStudentStatus(status, session)}
                      </div>

                      <div>
                        <h2 className="text-base font-bold text-[#102A56]">{exam.title}</h2>
                        <p className="mt-0.5 text-xs text-[#64748B]">{exam.packageTitle}</p>
                      </div>

                      <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs text-[#64748B] tabular-nums">
                        <p>
                          <span>Waktu Mulai:</span>{' '}
                          <span className="font-semibold text-[#172B4D]">
                            {formatDateTimeId(exam.startAt)}
                          </span>
                        </p>
                        <p>
                          <span>Batas Akhir:</span>{' '}
                          <span className="font-semibold text-[#172B4D]">
                            {formatDateTimeId(exam.endAt)}
                          </span>
                        </p>
                        <p>
                          <span>Durasi:</span>{' '}
                          <span className="font-semibold text-[#172B4D]">
                            {exam.durationMinutes} menit
                          </span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span>Min. kirim:</span>{' '}
                          <span className="font-semibold text-[#172B4D]">
                            {exam.minSubmitMinutes} menit
                          </span>
                        </p>
                      </div>

                      {isSubmitted && exam.showScoreToStudent && result && scoreSummary && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 tabular-nums">
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              Nilai {scoreSummary.gradingStatus === 'MENUNGGU_KOREKSI' ? 'Sementara' : 'Akhir'}:
                            </span>
                            <span className="font-mono text-sm font-bold">{scoreSummary.finalScore}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-emerald-800">
                            PG Benar: {scoreSummary.pgCorrectCount}/{scoreSummary.pgTotalCount}
                            {scoreSummary.essayTotalCount > 0 &&
                              ` · Esai ${scoreSummary.essayGradedCount}/${scoreSummary.essayTotalCount} dikoreksi`}
                          </p>
                        </div>
                      )}

                      {isLocked && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#DC2626]">
                          Sesi Anda terkunci ({session.violationCount}/{session.maxViolations} pelanggaran).
                          Hubungi Admin atau Guru untuk membuka kunci, lalu lanjutkan ujian.
                        </div>
                      )}
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                      <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                        <Camera className="h-3.5 w-3.5 shrink-0" />
                        <span>{exam.requireCamera ? 'Wajib Kamera' : 'Tanpa Kamera'}</span>
                      </div>
                      {renderExamActionButton(exam, status, session)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* RIWAYAT UJIAN TAB */}
      {activeTab === 'history' && (
        <div className="cbt-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
            <h2 className="text-base font-bold text-[#102A56]">Riwayat Pengerjaan Ujian</h2>
            <p className="text-xs text-[#64748B]">
              Daftar ujian yang telah Anda kirim atau melewati batas waktu pelaksanaan
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                  <th className="px-5 py-3">Ujian &amp; Mata Pelajaran</th>
                  <th className="px-5 py-3">Waktu Pengiriman</th>
                  <th className="px-5 py-3">Durasi Pengerjaan</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-sm text-[#64748B]">
                      Belum ada riwayat ujian selesai.
                    </td>
                  </tr>
                ) : (
                  completedList.map(({ exam, session, result }) => {
                    const subj = subjectMap.get(exam.subjectId);
                    return (
                      <tr key={exam.id} className="hover:bg-[#F4F7FC]/60">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-[#172B4D]">{exam.title}</p>
                          <p className="text-xs text-[#64748B]">{subj?.name ?? '-'}</p>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[#64748B] tabular-nums">
                          {result?.submittedAt
                            ? formatDateTimeId(result.submittedAt)
                            : session?.submittedAt
                              ? formatDateTimeId(session.submittedAt)
                              : formatDateTimeId(exam.endAt)}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-[#172B4D] tabular-nums">
                          {result ? `${result.durationTakenMinutes} menit` : '-'}
                        </td>
                        <td className="px-5 py-3.5">
                          {session?.status === 'SELESAI' || result ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A]">
                              <Check className="h-3.5 w-3.5" />
                              <span>Terkirim</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#64748B]">
                              <span>Berakhir</span>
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
        </div>
      )}

      {/* HASIL & NILAI TAB */}
      {activeTab === 'scores' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="cbt-card p-5">
              <p className="text-xs font-semibold text-[#64748B]">Ujian Selesai</p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                {completedCount}
              </p>
            </div>
            <div className="cbt-card p-5">
              <p className="text-xs font-semibold text-[#64748B]">Nilai Dipublikasikan</p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#2563EB] tabular-nums">
                {visibleScoreItems.length}
              </p>
            </div>
            <div className="cbt-card p-5">
              <p className="text-xs font-semibold text-[#64748B]">Rata-rata Nilai</p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#16A34A] tabular-nums">
                {averageScore !== null ? averageScore : '-'}
              </p>
            </div>
          </div>

          {completedList.length === 0 ? (
            <div className="cbt-card px-6 py-12 text-center">
              <Award className="mx-auto h-8 w-8 text-[#64748B]" />
              <p className="mt-3 text-sm font-bold text-[#102A56]">Belum ada hasil ujian</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Setelah Anda menyelesaikan ujian, hasil penilaian akan tercantum di halaman ini.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {completedList.map(({ exam, result }) => {
                const subj = subjectMap.get(exam.subjectId);
                const summary = data.studentScoreSummaries?.[exam.id];
                const canShow = Boolean(exam.showScoreToStudent && result && summary);

                return (
                  <article key={exam.id} className="cbt-card p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <p className="text-xs font-semibold text-[#2563EB]">
                          {subj?.name ?? 'Mata Pelajaran'}
                        </p>
                        <h3 className="mt-0.5 text-base font-bold text-[#102A56]">{exam.title}</h3>
                      </div>
                      {canShow && summary ? (
                        <div className="rounded-xl bg-[#EFF6FF] px-3 py-1.5 text-right">
                          <p className="text-[10px] font-semibold text-[#64748B]">Nilai</p>
                          <p className="font-mono text-xl font-bold text-[#102A56] tabular-nums">
                            {summary.finalScore}
                          </p>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-[#64748B]">
                          <Lock className="h-3 w-3" />
                          <span>Disembunyikan</span>
                        </span>
                      )}
                    </div>

                    {canShow && summary ? (
                      <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                        <div className="rounded-xl bg-[#F4F7FC] p-3">
                          <p className="text-[#64748B]">Pilihan Ganda Benar</p>
                          <p className="mt-1 font-mono text-sm font-bold text-[#172B4D]">
                            {summary.pgCorrectCount} / {summary.pgTotalCount}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#F4F7FC] p-3">
                          <p className="text-[#64748B]">Status Penilaian</p>
                          <p
                            className={`mt-1 font-semibold ${
                              summary.gradingStatus === 'DINILAI'
                                ? 'text-[#16A34A]'
                                : 'text-amber-700'
                            }`}
                          >
                            {summary.gradingStatus === 'DINILAI'
                              ? 'Nilai Final'
                              : `Menunggu Esai (${summary.essayGradedCount}/${summary.essayTotalCount})`}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-slate-200 bg-[#F4F7FC] px-3.5 py-3 text-xs text-[#64748B]">
                        {result
                          ? 'Nilai tidak ditampilkan langsung sesuai pengaturan jadwal ujian ini.'
                          : 'Anda belum mengirim jawaban pada jadwal ujian ini.'}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PROFIL SISWA TAB */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="cbt-card p-6 lg:col-span-7 space-y-5">
            <div className="flex items-center gap-4 border-b border-slate-100 pb-5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#102A56] font-mono text-lg font-bold text-white">
                {data.user.fullName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase()}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-[#102A56]">{data.user.fullName}</h2>
                <p className="text-xs font-medium text-[#2563EB]">
                  Peserta Didik · {studentClass?.name ?? 'Belum Terhubung Kelas'}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-[#64748B]">NIS (Nomor Induk Siswa)</span>
                <span className="font-mono font-semibold text-[#172B4D] tabular-nums">
                  {data.user.identityNumber}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Mail className="h-4 w-4" />
                  <span>Email</span>
                </span>
                <span className="font-medium text-[#172B4D]">{data.user.email || '-'}</span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <School className="h-4 w-4" />
                  <span>Kelas &amp; Tahun Ajaran</span>
                </span>
                <span className="font-semibold text-[#102A56]">
                  {studentClass ? `${studentClass.name} (${studentClass.academicYear})` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Status Kepesertaan</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Aktif</span>
                </span>
              </div>
            </div>
          </section>

          <section className="cbt-card flex flex-col justify-between p-6 lg:col-span-5">
            <div className="space-y-3">
              <h3 className="text-base font-bold text-[#102A56]">Panduan Singkat Ujian CBT</h3>
              <ul className="space-y-2 text-xs leading-relaxed text-[#64748B]">
                <li>• Pastikan token 6 karakter siap sebelum menekan Masuk Ujian.</li>
                <li>• Izinkan akses kamera dan layar penuh bila diwajibkan jadwal.</li>
                <li>• Hindari berpindah tab atau menutup layar penuh selama ujian berlangsung.</li>
                <li>• Jawaban tersimpan otomatis setiap Anda memilih opsi atau mengetik esai.</li>
              </ul>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-red-100 whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span>Keluar dari Akun Siswa</span>
            </button>
          </section>
        </div>
      )}

      <ExamTokenModal
        exam={selectedExam}
        subject={selectedExam ? subjectMap.get(selectedExam.subjectId) : undefined}
        hasExistingSession={Boolean(
          selectedExistingSession && selectedExistingSession.status !== 'SELESAI',
        )}
        onClose={() => setSelectedExam(null)}
        onEnterExam={(workspace) => {
          setSelectedExam(null);
          setActiveWorkspace(workspace);
        }}
      />
    </AppShell>
  );
}
