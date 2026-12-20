import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FilePlus2,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Plus,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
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
import { BankSoalManager } from './BankSoalManager';

type GuruTab =
  | 'overview'
  | 'schedule'
  | 'bank-soal'
  | 'proctoring'
  | 'results'
  | 'scores'
  | 'profile';

interface GuruDashboardProps {
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

export function GuruDashboard({ data, onRefresh, onLogout }: GuruDashboardProps) {
  const [activeTab, setActiveTab] = useState<GuruTab>('overview');
  const [openCreatePkgSignal, setOpenCreatePkgSignal] = useState(0);

  const lockedSessionsCount = data.examSessions.filter((s) => s.status === 'TERKUNCI').length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'schedule', label: 'Jadwal Mengajar', icon: <CalendarClock className="h-4 w-4" /> },
    { id: 'bank-soal', label: 'Bank Soal', icon: <FolderKanban className="h-4 w-4" /> },
    {
      id: 'proctoring',
      label: 'Pengawasan Sesi',
      icon: <Eye className="h-4 w-4" />,
      badgeCount: lockedSessionsCount,
    },
    { id: 'results', label: 'Hasil Ujian', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'scores', label: 'Rekap Nilai', icon: <Award className="h-4 w-4" /> },
    { id: 'profile', label: 'Profil', icon: <UserIcon className="h-4 w-4" /> },
  ];

  const subjectMap = useMemo(() => new Map(data.subjects.map((s) => [s.id, s])), [data.subjects]);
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

  const nowMs = Date.now();
  const readyPackagesCount = data.packages.filter((p) => p.status === 'READY').length;

  const myPackages = useMemo(() => {
    const own = data.packages.filter((p) => p.teacherId === data.user.id);
    return own.length > 0 ? own : data.packages;
  }, [data.packages, data.user.id]);

  const myPackageIds = useMemo(() => new Set(myPackages.map((p) => p.id)), [myPackages]);

  const myExams = useMemo(() => {
    const linked = data.exams.filter((e) => myPackageIds.has(e.packageId));
    return linked.length > 0 ? linked : data.exams;
  }, [data.exams, myPackageIds]);

  const taughtClassIds = useMemo(() => {
    const ids = new Set<string>();
    for (const ex of myExams) {
      for (const cid of ex.classIds) {
        ids.add(cid);
      }
    }
    return ids;
  }, [myExams]);

  const participantStudentCount = useMemo(() => {
    const ids = new Set<string>();
    for (const r of data.results) ids.add(r.studentId);
    for (const s of data.examSessions) ids.add(s.studentId);
    if (ids.size > 0) return ids.size;
    return data.users.filter((u) => u.role === 'SISWA').length;
  }, [data.results, data.examSessions, data.users]);

  const pendingEssayCount = useMemo(() => {
    let count = 0;
    for (const res of data.results) {
      const pkgQ = questionsByPackage.get(res.packageId) ?? [];
      const summary = computeStudentResultSummary(res, pkgQ);
      if (summary.gradingStatus === 'MENUNGGU_KOREKSI') count += 1;
    }
    return count;
  }, [data.results, questionsByPackage]);

  // Real student performance bar chart by subject from actual DB results
  const subjectPerformanceChart: BarChartDatum[] = useMemo(() => {
    const grouped = new Map<string, { sum: number; count: number; name: string; code: string }>();

    for (const res of data.results) {
      const ex = examMap.get(res.examScheduleId);
      if (!ex) continue;
      const subj = subjectMap.get(ex.subjectId);
      const pkgQ = questionsByPackage.get(res.packageId) ?? [];
      const summary = computeStudentResultSummary(res, pkgQ);

      const current = grouped.get(ex.subjectId) ?? {
        sum: 0,
        count: 0,
        name: subj?.name ?? 'Mapel',
        code: subj?.code ?? 'MP',
      };
      current.sum += summary.finalScore;
      current.count += 1;
      grouped.set(ex.subjectId, current);
    }

    return Array.from(grouped.values()).map((entry, idx) => ({
      label: entry.name.length > 12 ? entry.code : entry.name,
      subLabel: `${entry.name} (${entry.count} peserta)`,
      value: Math.round((entry.sum / entry.count) * 10) / 10,
      accent: idx % 2 === 0 ? 'royal' : 'sky',
    }));
  }, [data.results, examMap, subjectMap, questionsByPackage]);

  // Real recent activities from submissions, locked sessions, and packages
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
      events.push({
        id: `ses_${ses.id}`,
        time: ses.updatedAt,
        title:
          ses.status === 'TERKUNCI'
            ? `Sesi terkunci: ${stu?.fullName ?? 'Siswa'}`
            : ses.status === 'SELESAI'
              ? `${stu?.fullName ?? 'Siswa'} menyelesaikan ujian`
              : `${stu?.fullName ?? 'Siswa'} sedang mengerjakan`,
        detail: ex?.title ?? 'Ujian Terjadwal',
        tone:
          ses.status === 'TERKUNCI'
            ? 'danger'
            : ses.status === 'SELESAI'
              ? 'success'
              : 'royal',
      });
    });

    data.results.forEach((res) => {
      const stu = userMap.get(res.studentId);
      const ex = examMap.get(res.examScheduleId);
      events.push({
        id: `res_${res.id}`,
        time: res.submittedAt,
        title: `Jawaban masuk: ${stu?.fullName ?? 'Siswa'}`,
        detail: ex?.title ?? 'Hasil Ujian',
        tone: 'success',
      });
    });

    myPackages.forEach((pkg) => {
      events.push({
        id: `pkg_${pkg.id}`,
        time: pkg.updatedAt || pkg.createdAt,
        title: `Paket soal: ${pkg.title}`,
        detail: `${pkg.questionCount} soal · ${pkg.status === 'READY' ? 'Siap Dijadwalkan' : 'Draf'}`,
        tone: pkg.status === 'READY' ? 'royal' : 'warning',
      });
    });

    return events.sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 6);
  }, [data.examSessions, data.results, myPackages, userMap, examMap]);

  const notifications: ShellNotification[] = useMemo(() => {
    const list: ShellNotification[] = [];
    if (lockedSessionsCount > 0) {
      list.push({
        id: 'guru_locked',
        tone: 'danger',
        title: `${lockedSessionsCount} Sesi Siswa Terkunci`,
        detail: 'Tinjau pelanggaran dan buka kunci sesi siswa pada menu Pengawasan Sesi.',
        targetNavId: 'proctoring',
      });
    }
    if (pendingEssayCount > 0) {
      list.push({
        id: 'guru_essay',
        tone: 'warning',
        title: `${pendingEssayCount} Jawaban Menunggu Koreksi Esai`,
        detail: 'Buka Hasil Ujian untuk memberi skor esai dan memperbarui nilai akhir.',
        targetNavId: 'results',
      });
    }
    const activeCount = data.exams.filter((e) => getAdminExamStatus(e, nowMs) === 'AKTIF').length;
    if (activeCount > 0) {
      list.push({
        id: 'guru_active',
        tone: 'success',
        title: `${activeCount} Ujian Sedang Berlangsung`,
        detail: 'Lihat jadwal pelaksanaan ujian pada menu Jadwal Mengajar.',
        targetNavId: 'schedule',
      });
    }
    return list;
  }, [lockedSessionsCount, pendingEssayCount, data.exams, nowMs]);

  const headerMeta: Record<GuruTab, { title: string; subtitle: string }> = {
    overview: {
      title: 'Dashboard Guru Pengajar',
      subtitle: 'Kelola Bank Soal, pantau pelaksanaan ujian, dan koreksi nilai peserta didik.',
    },
    schedule: {
      title: 'Jadwal Mengajar & Pelaksanaan Ujian',
      subtitle: 'Daftar jadwal ujian sekolah yang ditetapkan Administrator beserta status pelaksanaannya.',
    },
    'bank-soal': {
      title: 'Bank Soal & Impor Word (.docx)',
      subtitle: 'Susun paket soal PG/Esai, unggah berkas Word, dan tandai Siap Dijadwalkan.',
    },
    proctoring: {
      title: 'Pengawasan Sesi Ujian',
      subtitle: 'Pantau kamera peserta, log pelanggaran, dan buka kunci sesi siswa yang terkunci.',
    },
    results: {
      title: 'Hasil Ujian & Koreksi Esai',
      subtitle: 'Periksa rincian jawaban siswa, beri skor soal Esai, dan simpan penilaian akhir.',
    },
    scores: {
      title: 'Rekap & Unduh Nilai Siswa',
      subtitle: 'Analisis rekapan nilai per jadwal atau kelas serta ekspor ke CSV atau PDF.',
    },
    profile: {
      title: 'Profil Guru Pengajar',
      subtitle: 'Informasi akun pengajar, ringkasan paket soal, dan akses keluar sistem.',
    },
  };

  function handleQuickCreatePackage() {
    setActiveTab('bank-soal');
    setOpenCreatePkgSignal((prev) => prev + 1);
  }

  return (
    <AppShell
      user={data.user}
      navItems={navItems}
      activeNavId={activeTab}
      onSelectNav={(id) => setActiveTab(id as GuruTab)}
      greetingTitle={`Selamat datang, ${data.user.fullName}`}
      pageTitle={headerMeta[activeTab].title}
      pageSubtitle={headerMeta[activeTab].subtitle}
      notifications={notifications}
      profileNavId="profile"
      headerAction={
        <button
          type="button"
          onClick={handleQuickCreatePackage}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Buat Paket Soal</span>
        </button>
      }
      onLogout={onLogout}
    >
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* 4 Main Guru KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Kelas Diampu</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {taughtClassIds.size || data.classes.length}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                  <GraduationCap className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                Dari {data.classes.length} rombongan belajar terdaftar
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Ujian &amp; Paket Soal</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {myExams.length}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#16A34A]">
                  <FilePlus2 className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                {readyPackagesCount}/{data.packages.length} paket siap · {data.questions.length} soal
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Peserta</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {participantStudentCount}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0284C7]">
                  <Users className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B] tabular-nums">
                {data.results.length} hasil tercatat · {data.examSessions.length} sesi
              </p>
            </div>

            <div className="cbt-card p-5 transition-transform duration-150 hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">Perlu Dinilai</p>
                  <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
                    {pendingEssayCount}
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-[#F59E0B]">
                  <ClipboardCheck className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[#64748B]">
                {pendingEssayCount > 0
                  ? 'Jawaban esai menunggu skor guru'
                  : 'Semua jawaban telah dinilai'}
              </p>
            </div>
          </div>

          {/* Ujian Saya Table + Quick Action */}
          <section className="cbt-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h2 className="text-base font-bold text-[#102A56]">Ujian Saya</h2>
                <p className="text-xs text-[#64748B]">
                  Jadwal ujian menggunakan paket soal Anda (penjadwalan dikelola terpusat oleh Admin)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('bank-soal')}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
                >
                  <FolderKanban className="h-3.5 w-3.5 text-[#2563EB]" />
                  <span>Kelola Bank Soal</span>
                </button>
                <button
                  type="button"
                  onClick={handleQuickCreatePackage}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Buat Paket Baru</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                    <th className="px-5 py-3">Mata Pelajaran &amp; Judul</th>
                    <th className="px-5 py-3">Kelas</th>
                    <th className="px-5 py-3">Jadwal</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myExams.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-10 text-center text-sm text-[#64748B]">
                        Belum ada jadwal ujian diterbitkan oleh Admin.
                      </td>
                    </tr>
                  ) : (
                    myExams.map((exam) => {
                      const status = getAdminExamStatus(exam, nowMs);
                      const subj = subjectMap.get(exam.subjectId);
                      const cls = exam.classIds
                        .map((cid) => classMap.get(cid))
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <tr key={exam.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-[#172B4D]">
                              {subj?.name ?? 'Mata Pelajaran'} — {exam.title}
                            </p>
                            <p className="mt-0.5 text-xs text-[#64748B]">{exam.packageTitle}</p>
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
                          <td className="px-5 py-3.5 text-xs font-semibold">
                            {status === 'AKTIF' && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[#16A34A] whitespace-nowrap">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Aktif</span>
                              </span>
                            )}
                            {status === 'TERJADWAL' && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-700 whitespace-nowrap">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Terjadwal</span>
                              </span>
                            )}
                            {status === 'SELESAI' && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[#64748B] whitespace-nowrap">
                                <span>Selesai</span>
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setActiveTab('results')}
                              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#2563EB] hover:bg-blue-50 whitespace-nowrap"
                            >
                              <span>Lihat Hasil</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Student Performance Chart + Recent Activity */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="cbt-card p-5 sm:p-6 lg:col-span-7">
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
                    <BarChart3 className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#102A56]">Kinerja Siswa</h2>
                    <p className="text-xs text-[#64748B]">
                      Rata-rata nilai siswa per mata pelajaran dari hasil ujian tersimpan
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('scores')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                >
                  <span>Lihat Detail</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <ModernBarChart
                data={subjectPerformanceChart}
                maxValue={100}
                emptyText="Belum ada nilai siswa tercatat untuk dianalisis."
              />
            </section>

            <section className="cbt-card p-5 sm:p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#2563EB]" />
                  <h2 className="text-base font-bold text-[#102A56]">Aktivitas Terbaru</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('proctoring')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                >
                  Pengawasan
                </button>
              </div>

              <div className="mt-4 divide-y divide-slate-100">
                {recentActivities.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B]">
                    Belum ada aktivitas ujian atau bank soal tercatat.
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
            </section>
          </div>
        </div>
      )}

      {activeTab === 'schedule' && (
        <div className="space-y-4">
          <div className="cbt-card overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h2 className="text-base font-bold text-[#102A56]">
                  Daftar Jadwal Ujian Sekolah
                </h2>
                <p className="text-xs text-[#64748B]">
                  Jadwal, kelas peserta, dan token ujian diatur terpusat oleh Administrator.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('bank-soal')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-blue-50 whitespace-nowrap self-start sm:self-auto"
              >
                <FolderKanban className="h-3.5 w-3.5" />
                <span>Siapkan Paket di Bank Soal</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                    <th className="px-5 py-3">Judul Ujian &amp; Paket</th>
                    <th className="px-5 py-3">Mata Pelajaran</th>
                    <th className="px-5 py-3">Kelas</th>
                    <th className="px-5 py-3">Waktu Pelaksanaan</th>
                    <th className="px-5 py-3">Durasi</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.exams.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#64748B]">
                        Belum ada jadwal ujian yang diterbitkan oleh Admin.
                      </td>
                    </tr>
                  ) : (
                    data.exams.map((exam) => {
                      const status = getAdminExamStatus(exam, nowMs);
                      const subj = subjectMap.get(exam.subjectId);
                      const cls = exam.classIds
                        .map((cid) => classMap.get(cid))
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <tr key={exam.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-[#172B4D]">{exam.title}</p>
                            <p className="mt-0.5 text-xs text-[#64748B]">{exam.packageTitle}</p>
                          </td>
                          <td className="px-5 py-3.5 text-[#172B4D]">{subj?.name ?? '-'}</td>
                          <td className="px-5 py-3.5 text-xs font-medium text-[#172B4D]">
                            {cls || '-'}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-[#64748B] tabular-nums">
                            {formatDateTimeId(exam.startAt)} – {formatDateTimeId(exam.endAt)}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-[#172B4D] tabular-nums">
                            {exam.durationMinutes} mnt
                          </td>
                          <td className="px-5 py-3.5 text-xs font-semibold">
                            {status === 'AKTIF' && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[#16A34A] whitespace-nowrap">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Aktif</span>
                              </span>
                            )}
                            {status === 'TERJADWAL' && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-700 whitespace-nowrap">
                                <Clock className="h-3.5 w-3.5" />
                                <span>Terjadwal</span>
                              </span>
                            )}
                            {status === 'SELESAI' && (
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
          </div>
        </div>
      )}

      {activeTab === 'bank-soal' && (
        <BankSoalManager
          packages={data.packages}
          questions={data.questions}
          subjects={data.subjects}
          openCreateSignal={openCreatePkgSignal}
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

      {(activeTab === 'results' || activeTab === 'scores') && (
        <ScoreReportView
          exams={data.exams}
          classes={data.classes}
          subjects={data.subjects}
          users={data.users}
          questions={data.questions}
          results={data.results}
          allowEssayGrading={true}
          onRefresh={onRefresh}
        />
      )}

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
                <p className="text-xs font-medium text-[#2563EB]">Guru Pengajar · CendekiaCBT</p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-[#64748B]">NIP / Nomor Induk</span>
                <span className="font-mono font-semibold text-[#172B4D] tabular-nums">
                  {data.user.identityNumber}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Mail className="h-4 w-4" />
                  <span>Email Sekolah</span>
                </span>
                <span className="font-medium text-[#172B4D]">{data.user.email || '-'}</span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <BookOpen className="h-4 w-4" />
                  <span>Paket Soal Dikelola</span>
                </span>
                <span className="font-mono font-bold text-[#102A56] tabular-nums">
                  {myPackages.length} paket ({readyPackagesCount} siap dijadwalkan)
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Status Akun</span>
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
              <h3 className="text-base font-bold text-[#102A56]">Hak Akses &amp; Sesi</h3>
              <p className="text-xs leading-relaxed text-[#64748B]">
                Akun Guru Pengajar memiliki wewenang untuk menyusun Bank Soal, mengimpor file Word
                (.docx), memantau sesi siswa yang terkunci, serta mengoreksi nilai esai dan
                mengunduh rekap nilai.
              </p>
              <div className="rounded-xl border border-slate-200 bg-[#F4F7FC] p-3.5 text-xs text-[#64748B]">
                <p className="inline-flex items-center gap-1.5 font-semibold text-[#172B4D]">
                  <Lock className="h-3.5 w-3.5 text-[#2563EB]" />
                  <span>Kebijakan Penjadwalan</span>
                </p>
                <p className="mt-1">
                  Penjadwalan tanggal, kelas peserta, dan token ujian dikelola terpusat oleh
                  Administrator sekolah.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-red-100 whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span>Keluar dari Akun Guru</span>
            </button>
          </section>
        </div>
      )}
    </AppShell>
  );
}
