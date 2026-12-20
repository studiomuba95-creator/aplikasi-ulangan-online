import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  CheckSquare,
  Eye,
  LayoutGrid,
  List,
  Lock,
  Maximize2,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Unlock,
  Users,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type {
  ExamSchedule,
  ExamSession,
  ExamSessionStatus,
  SchoolClass,
  Subject,
  UserAccount,
  ViolationType,
} from '../../types/cbt';
import { formatDateTimeId, formatTimeId } from '../../utils/cbt';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';

interface SessionMonitorViewProps {
  exams: ExamSchedule[];
  classes: SchoolClass[];
  subjects: Subject[];
  users: UserAccount[];
  sessions: ExamSession[];
  onRefresh: () => Promise<void>;
}

function getViolationTypeLabel(type: ViolationType): string {
  switch (type) {
    case 'TAB_SWITCH':
      return 'Pindah Tab / Minimize';
    case 'WINDOW_BLUR':
      return 'Keluar Fokus Jendela';
    case 'EXIT_FULLSCREEN':
      return 'Keluar Layar Penuh';
    case 'SHORTCUT_BLOCKED':
      return 'Pintasan Dilarang';
  }
}

export function SessionMonitorView({
  exams,
  classes,
  subjects,
  users,
  sessions,
  onRefresh,
}: SessionMonitorViewProps) {
  const { showToast } = useToast();
  const [viewMode, setViewMode] = useState<'CAMERA_GRID' | 'TABLE'>('CAMERA_GRID');
  const [gridColumns, setGridColumns] = useState<2 | 3 | 4>(3);
  const [examFilter, setExamFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExamSessionStatus>('ALL');
  const [onlyCameraRequired, setOnlyCameraRequired] = useState(false);

  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [onlySelectedView, setOnlySelectedView] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  const [snapshotPreviewSession, setSnapshotPreviewSession] = useState<ExamSession | null>(null);
  const [logModalSession, setLogModalSession] = useState<ExamSession | null>(null);

  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  // Auto-refresh setiap 5 detik agar cuplikan kamera multi-siswa terus terbarui
  useEffect(() => {
    const timer = window.setInterval(() => {
      void onRefresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [onRefresh]);

  // Hapus ID sesi terpilih yang sudah tidak ada di daftar sesi terbaru
  useEffect(() => {
    const existingSet = new Set(sessions.map((s) => s.id));
    setSelectedSessionIds((prev) => {
      const next = prev.filter((id) => existingSet.has(id));
      if (next.length === 0 && onlySelectedView) {
        setOnlySelectedView(false);
      }
      return next.length === prev.length ? prev : next;
    });
  }, [sessions, onlySelectedView]);

  const selectedSet = useMemo(() => new Set(selectedSessionIds), [selectedSessionIds]);

  const filteredSessions = useMemo(() => {
    return sessions
      .filter((s) => {
        if (examFilter !== 'ALL' && s.examScheduleId !== examFilter) return false;
        if (classFilter !== 'ALL' && s.classId !== classFilter) return false;
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        if (onlyCameraRequired) {
          const exam = examMap.get(s.examScheduleId);
          if (!exam?.requireCamera) return false;
        }
        if (onlySelectedView && selectedSet.size > 0 && !selectedSet.has(s.id)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [
    sessions,
    examFilter,
    classFilter,
    statusFilter,
    onlyCameraRequired,
    onlySelectedView,
    selectedSet,
    examMap,
  ]);

  const activeCount = sessions.filter((s) => s.status === 'BERLANGSUNG').length;
  const lockedCount = sessions.filter((s) => s.status === 'TERKUNCI').length;
  const cameraActiveCount = sessions.filter((s) => {
    const exam = examMap.get(s.examScheduleId);
    return exam?.requireCamera && s.status !== 'SELESAI' && s.cameraActive;
  }).length;
  const cameraDisconnectedCount = sessions.filter((s) => {
    const exam = examMap.get(s.examScheduleId);
    return exam?.requireCamera && s.status !== 'SELESAI' && !s.cameraActive;
  }).length;
  const completedCount = sessions.filter((s) => s.status === 'SELESAI').length;

  function toggleSelectSession(sessionId: string) {
    setSelectedSessionIds((prev) => {
      if (prev.includes(sessionId)) {
        const next = prev.filter((id) => id !== sessionId);
        if (next.length === 0) setOnlySelectedView(false);
        return next;
      }
      return [...prev, sessionId];
    });
  }

  function selectAllActiveCameras() {
    const cameraIds = sessions
      .filter((s) => {
        const exam = examMap.get(s.examScheduleId);
        return exam?.requireCamera && s.status !== 'SELESAI';
      })
      .map((s) => s.id);
    if (cameraIds.length === 0) {
      showToast({
        tone: 'info',
        title: 'Belum Ada Sesi Kamera Aktif',
        description: 'Sesi siswa yang memakai kamera wajib akan otomatis muncul di sini.',
      });
      return;
    }
    setSelectedSessionIds(cameraIds);
    setOnlySelectedView(true);
    setViewMode('CAMERA_GRID');
  }

  function clearSelectedSessions() {
    setSelectedSessionIds([]);
    setOnlySelectedView(false);
  }

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUnlock(sessionItem: ExamSession) {
    setUnlockingId(sessionItem.id);
    try {
      await cbtApi.unlockExamSession(sessionItem.id);
      await onRefresh();
      const student = userMap.get(sessionItem.studentId);
      showToast({
        tone: 'success',
        title: 'Kunci Sesi Dibuka',
        description: `${student?.fullName ?? 'Siswa'} dapat melanjutkan ujian kembali.`,
      });
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Gagal Membuka Kunci',
        description: err instanceof Error ? err.message : 'Terjadi kesalahan pada server.',
      });
    } finally {
      setUnlockingId(null);
    }
  }

  const statusTabs: Array<{ id: 'ALL' | ExamSessionStatus; label: string }> = [
    { id: 'ALL', label: `Semua (${sessions.length})` },
    { id: 'BERLANGSUNG', label: `Berlangsung (${activeCount})` },
    { id: 'TERKUNCI', label: `Terkunci (${lockedCount})` },
    { id: 'SELESAI', label: `Selesai (${completedCount})` },
  ];

  function renderSessionStatus(status: ExamSessionStatus) {
    switch (status) {
      case 'BERLANGSUNG':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#2563EB] whitespace-nowrap">
            <Play className="h-3.5 w-3.5 shrink-0" />
            <span>Berlangsung</span>
          </span>
        );
      case 'TERKUNCI':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-[#DC2626] whitespace-nowrap">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Terkunci</span>
          </span>
        );
      case 'SELESAI':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Selesai</span>
          </span>
        );
    }
  }

  const gridClass =
    gridColumns === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : gridColumns === 4
        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  const previewStudent = snapshotPreviewSession
    ? userMap.get(snapshotPreviewSession.studentId)
    : undefined;
  const previewExam = snapshotPreviewSession
    ? examMap.get(snapshotPreviewSession.examScheduleId)
    : undefined;
  const logStudent = logModalSession ? userMap.get(logModalSession.studentId) : undefined;
  const logExam = logModalSession ? examMap.get(logModalSession.examScheduleId) : undefined;

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="cbt-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748B]">Kamera Aktif Live</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[#16A34A] tabular-nums">
            {cameraActiveCount}
          </p>
          <p className="mt-1.5 text-[11px] sm:text-xs text-[#64748B]">
            Sedang berlangsung: {activeCount} sesi
          </p>
        </div>

        <div className="cbt-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748B]">Sesi Terkunci</p>
          <p
            className={`mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums ${
              lockedCount > 0 ? 'text-[#DC2626]' : 'text-[#102A56]'
            }`}
          >
            {lockedCount}
          </p>
          <p className="mt-1.5 text-[11px] sm:text-xs text-[#64748B]">
            Melebihi batas 3x pelanggaran
          </p>
        </div>

        <div className="cbt-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748B]">Kamera Terputus</p>
          <p
            className={`mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums ${
              cameraDisconnectedCount > 0 ? 'text-[#F59E0B]' : 'text-[#102A56]'
            }`}
          >
            {cameraDisconnectedCount}
          </p>
          <p className="mt-1.5 text-[11px] sm:text-xs text-[#64748B]">
            Sesi wajib kamera yang mati/putus
          </p>
        </div>

        <div className="cbt-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#64748B]">Sudah Dikirim</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-[#102A56] tabular-nums">
            {completedCount}
          </p>
          <p className="mt-1.5 text-[11px] sm:text-xs text-[#64748B]">
            Jawaban masuk ke rekapan nilai
          </p>
        </div>
      </div>

      {/* Filter, View Mode & Multi-Camera Controls */}
      <div className="cbt-card flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {/* Switch Mode Grid Kamera vs Tabel */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
              <button
                type="button"
                onClick={() => setViewMode('CAMERA_GRID')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'CAMERA_GRID'
                    ? 'bg-[#102A56] text-white shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Pantau Kamera</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'TABLE'
                    ? 'bg-[#102A56] text-white shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Daftar Tabel</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
              {statusTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-[#102A56] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172B4D]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'CAMERA_GRID' && (
              <div className="hidden lg:inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
                {([2, 3, 4] as const).map((cols) => (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => setGridColumns(cols)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      gridColumns === cols
                        ? 'bg-white text-[#102A56] shadow-xs'
                        : 'text-[#64748B] hover:text-[#172B4D]'
                    }`}
                  >
                    {cols} Kolom
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Memuat...' : 'Segarkan (Auto 5 dtk)'}</span>
            </button>
          </div>
        </div>

        {/* Filter Jadwal, Kelas & Pilihan Multi-Siswa */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="monitor-exam-filter"
              className="mb-1 block text-xs font-semibold text-[#64748B]"
            >
              Filter Jadwal Ujian
            </label>
            <select
              id="monitor-exam-filter"
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            >
              <option value="ALL">Semua Jadwal Ujian</option>
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>
                  {exam.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="monitor-class-filter"
              className="mb-1 block text-xs font-semibold text-[#64748B]"
            >
              Filter Kelas
            </label>
            <select
              id="monitor-class-filter"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            >
              <option value="ALL">Semua Kelas</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({cls.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-[#F4F7FC]/70 px-3 py-2 text-xs font-semibold text-[#172B4D] hover:bg-slate-100/70">
              <input
                type="checkbox"
                checked={onlyCameraRequired}
                onChange={(e) => setOnlyCameraRequired(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>Hanya ujian wajib kamera</span>
            </label>
          </div>
        </div>

        {/* Multi-Student Camera Selection Bar */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-[#F4F7FC]/80 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-[#172B4D]">
            <Users className="h-4 w-4 shrink-0 text-[#2563EB]" />
            <span>
              {selectedSessionIds.length > 0 ? (
                <>
                  <strong>{selectedSessionIds.length} siswa</strong> ditandai untuk pantauan khusus.
                </>
              ) : (
                'Centang beberapa siswa pada kartu atau tabel untuk memantau kamera secara terfokus.'
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedSessionIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOnlySelectedView((prev) => !prev);
                    setViewMode('CAMERA_GRID');
                  }}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    onlySelectedView
                      ? 'bg-[#2563EB] text-white'
                      : 'border border-blue-200 bg-white text-[#2563EB] hover:bg-blue-50'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>
                    {onlySelectedView
                      ? `Tampilkan Semua Sesi`
                      : `Fokus Terpilih (${selectedSessionIds.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={clearSelectedSessions}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#64748B] hover:bg-slate-50 whitespace-nowrap"
                >
                  <span>Bersihkan</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={selectAllActiveCameras}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-[#102A56] hover:bg-slate-50 whitespace-nowrap"
            >
              <CheckSquare className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>Pilih Semua Berkameranya Aktif</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mode 1: Multi-Student Camera Grid */}
      {viewMode === 'CAMERA_GRID' && (
        <div>
          {filteredSessions.length === 0 ? (
            <div className="cbt-card px-5 py-14 text-center">
              <Camera className="mx-auto h-9 w-9 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-[#102A56]">
                Belum ada sesi ujian yang tampil pada monitor kamera
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#64748B]">
                Begitu siswa masuk ke ujian (terutama ujian wajib kamera), tangkapan kamera tiap
                siswa akan tampil secara berkala di grid ini agar dapat dipantau bersamaan.
              </p>
            </div>
          ) : (
            <div className={`grid gap-4 ${gridClass}`}>
              {filteredSessions.map((item) => {
                const student = userMap.get(item.studentId);
                const cls = classMap.get(item.classId);
                const exam = examMap.get(item.examScheduleId);
                const requireCamera = Boolean(exam?.requireCamera);
                const isLocked = item.status === 'TERKUNCI';
                const isCompleted = item.status === 'SELESAI';
                const isSelected = selectedSet.has(item.id);

                return (
                  <article
                    key={item.id}
                    className={`cbt-card overflow-hidden flex flex-col border transition-all ${
                      isLocked
                        ? 'border-red-300 ring-2 ring-red-100'
                        : isSelected
                          ? 'border-[#2563EB] ring-2 ring-[#2563EB]/20'
                          : 'border-slate-200/80'
                    }`}
                  >
                    {/* Viewport Kamera Siswa */}
                    <div className="relative aspect-video w-full overflow-hidden bg-slate-950">
                      {item.lastSnapshotDataUrl ? (
                        <img
                          src={item.lastSnapshotDataUrl}
                          alt={`Kamera ${student?.fullName ?? 'Siswa'}`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center px-4 text-center text-slate-400">
                          {requireCamera ? (
                            item.cameraActive && !isCompleted ? (
                              <>
                                <Camera className="h-7 w-7 text-[#38BDF8] animate-pulse" />
                                <p className="mt-2 text-xs font-medium text-slate-300">
                                  Kamera terhubung, menunggu cuplikan...
                                </p>
                              </>
                            ) : (
                              <>
                                <CameraOff className="h-7 w-7 text-amber-400" />
                                <p className="mt-2 text-xs font-medium text-slate-300">
                                  {isCompleted ? 'Ujian selesai' : 'Kamera belum aktif / terputus'}
                                </p>
                              </>
                            )
                          ) : (
                            <>
                              <Eye className="h-7 w-7 text-slate-500" />
                              <p className="mt-2 text-xs text-slate-400">
                                Jadwal ujian tanpa kamera wajib
                              </p>
                            </>
                          )}
                        </div>
                      )}

                      {/* Status Badge Overlay */}
                      <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                        {isLocked ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-2 py-0.5 text-[11px] font-semibold text-white shadow-xs">
                            <Lock className="h-3 w-3" />
                            <span>Terkunci</span>
                          </span>
                        ) : isCompleted ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800/85 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                            <span>Selesai</span>
                          </span>
                        ) : requireCamera && item.cameraActive ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping" />
                            <span>Live</span>
                          </span>
                        ) : requireCamera ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-600/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                            <CameraOff className="h-3 w-3" />
                            <span>Putus</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800/80 px-2 py-0.5 text-[11px] font-semibold text-slate-200 backdrop-blur-xs">
                            <span>Berlangsung</span>
                          </span>
                        )}
                      </div>

                      {/* Pin/Select Multi-Siswa Button */}
                      <button
                        type="button"
                        onClick={() => toggleSelectSession(item.id)}
                        className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold shadow-xs transition-colors ${
                          isSelected
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-900/75 text-white hover:bg-slate-900'
                        }`}
                        title={isSelected ? 'Lepas dari pantauan terfokus' : 'Pilih untuk dipantau bersama'}
                      >
                        {isSelected ? (
                          <CheckSquare className="h-3.5 w-3.5" />
                        ) : (
                          <Square className="h-3.5 w-3.5" />
                        )}
                        <span>{isSelected ? 'Dipantau' : 'Pilih'}</span>
                      </button>

                      {/* Timestamp & Zoom */}
                      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2 pt-5 text-[11px] text-white">
                        <span className="font-mono tabular-nums">
                          {item.lastSnapshotAt
                            ? `Update ${formatTimeId(item.lastSnapshotAt)}`
                            : `Mulai ${formatTimeId(item.startedAt)}`}
                        </span>
                        {item.lastSnapshotDataUrl && (
                          <button
                            type="button"
                            onClick={() => setSnapshotPreviewSession(item)}
                            className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 font-semibold text-white hover:bg-white/25"
                          >
                            <Maximize2 className="h-3 w-3" />
                            <span>Perbesar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Metadata Siswa & Aksi Pengawas */}
                    <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-[#102A56]">
                              {student?.fullName ?? 'Siswa'}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-[#64748B] tabular-nums">
                              NIS {student?.identityNumber ?? '-'} · {cls?.name ?? '-'}
                            </p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                              item.violationCount > 0
                                ? 'bg-red-50 text-[#DC2626]'
                                : 'bg-slate-100 text-[#64748B]'
                            }`}
                          >
                            {item.violationCount > 0 && <AlertTriangle className="h-3 w-3" />}
                            <span>
                              {item.violationCount}/{item.maxViolations}
                            </span>
                          </span>
                        </div>
                        <p className="mt-1.5 truncate text-xs font-medium text-[#172B4D]">
                          {exam?.title ?? '-'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        {item.violationLogs.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setLogModalSession(item)}
                            className="text-xs font-semibold text-[#2563EB] hover:underline"
                          >
                            Log Pelanggaran ({item.violationLogs.length})
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#64748B]">Tanpa pelanggaran</span>
                        )}

                        {isLocked && (
                          <button
                            type="button"
                            disabled={unlockingId === item.id}
                            onClick={() => void handleUnlock(item)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                          >
                            <Unlock className="h-3 w-3" />
                            <span>{unlockingId === item.id ? 'Membuka...' : 'Buka Kunci'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Tabel & Kartu Mobile */}
      {viewMode === 'TABLE' && (
        <div className="cbt-card overflow-hidden">
          {/* Kartu Mobile */}
          <div className="divide-y divide-slate-100 md:hidden">
            {filteredSessions.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <Eye className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  Belum ada sesi ujian yang sesuai filter
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Sesi siswa akan tampil secara real-time begitu siswa memvalidasi token dan memulai ujian.
                </p>
              </div>
            ) : (
              filteredSessions.map((item) => {
                const student = userMap.get(item.studentId);
                const cls = classMap.get(item.classId);
                const exam = examMap.get(item.examScheduleId);
                const requireCamera = Boolean(exam?.requireCamera);
                const isLocked = item.status === 'TERKUNCI';
                const isSelected = selectedSet.has(item.id);

                return (
                  <div key={item.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectSession(item.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                        />
                        <div>
                          <p className="text-sm font-bold text-[#102A56]">
                            {student?.fullName ?? 'Siswa'}
                          </p>
                          <p className="font-mono text-xs text-[#64748B] tabular-nums">
                            NIS {student?.identityNumber ?? '-'} · {cls?.name ?? '-'}
                          </p>
                        </div>
                      </label>
                      {renderSessionStatus(item.status)}
                    </div>

                    <p className="text-xs font-medium text-[#172B4D]">{exam?.title ?? '-'}</p>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#64748B]">
                        {requireCamera
                          ? item.cameraActive
                            ? 'Kamera Aktif'
                            : 'Kamera Terputus'
                          : 'Tanpa Kamera'}
                      </span>
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
                        Pelanggaran {item.violationCount}/{item.maxViolations}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.lastSnapshotDataUrl && (
                        <button
                          type="button"
                          onClick={() => setSnapshotPreviewSession(item)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-[#172B4D]"
                        >
                          <Camera className="h-3.5 w-3.5 text-[#2563EB]" />
                          <span>Lihat Kamera</span>
                        </button>
                      )}
                      {item.violationLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setLogModalSession(item)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-[#2563EB]"
                        >
                          <span>Log ({item.violationLogs.length})</span>
                        </button>
                      )}
                      {isLocked && (
                        <button
                          type="button"
                          disabled={unlockingId === item.id}
                          onClick={() => void handleUnlock(item)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1 text-xs font-semibold text-white"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          <span>{unlockingId === item.id ? 'Membuka...' : 'Buka Kunci'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Tabel Desktop */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                  <th className="w-10 px-4 py-3.5 text-center">Pantau</th>
                  <th className="px-5 py-3.5">Siswa &amp; Kelas</th>
                  <th className="px-5 py-3.5">Jadwal Ujian</th>
                  <th className="px-5 py-3.5">Status Sesi</th>
                  <th className="px-5 py-3.5">Kamera &amp; Snapshot</th>
                  <th className="px-5 py-3.5">Pelanggaran</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-12 text-center">
                      <Eye className="mx-auto h-8 w-8 text-slate-400" />
                      <p className="mt-3 text-sm font-semibold text-slate-900">
                        Belum ada sesi ujian yang sesuai filter
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Sesi siswa akan tampil secara real-time begitu siswa memvalidasi token dan
                        memulai ujian.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((item) => {
                    const student = userMap.get(item.studentId);
                    const cls = classMap.get(item.classId);
                    const exam = examMap.get(item.examScheduleId);
                    const subj = exam ? subjectMap.get(exam.subjectId) : undefined;
                    const requireCamera = Boolean(exam?.requireCamera);
                    const isLocked = item.status === 'TERKUNCI';
                    const isCompleted = item.status === 'SELESAI';
                    const isSelected = selectedSet.has(item.id);

                    return (
                      <tr
                        key={item.id}
                        className={`align-top hover:bg-slate-50/75 ${isSelected ? 'bg-blue-50/40' : ''}`}
                      >
                        <td className="px-4 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectSession(item.id)}
                            aria-label={`Pilih ${student?.fullName ?? 'Siswa'} untuk pantauan kamera`}
                            className="mt-1 h-4 w-4 cursor-pointer rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                          />
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {student?.fullName ?? 'Siswa'}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                            NIS {student?.identityNumber ?? '-'} · {cls?.name ?? '-'}
                          </p>
                        </td>

                        <td className="px-5 py-3.5">
                          <p className="font-medium text-slate-900">{exam?.title ?? '-'}</p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {subj?.name ?? '-'} · Mulai {formatTimeId(item.startedAt)}
                          </p>
                        </td>

                        <td className="px-5 py-3.5">
                          <div className="space-y-1">
                            {renderSessionStatus(item.status)}
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {isCompleted && item.submittedAt
                                ? `Dikirim ${formatTimeId(item.submittedAt)}`
                                : `Batas ${formatTimeId(item.deadlineAt)}`}
                            </p>
                          </div>
                        </td>

                        <td className="px-5 py-3.5">
                          {!requireCamera ? (
                            <span className="text-xs text-slate-500">Tidak Wajib</span>
                          ) : (
                            <div className="flex items-start gap-3">
                              {item.lastSnapshotDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => setSnapshotPreviewSession(item)}
                                  className="group relative h-11 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-950"
                                  title="Klik untuk memperbesar snapshot kamera"
                                >
                                  <img
                                    src={item.lastSnapshotDataUrl}
                                    alt={`Snapshot ${student?.fullName ?? 'Siswa'}`}
                                    className="h-full w-full object-cover transition-opacity group-hover:opacity-85"
                                  />
                                </button>
                              )}
                              <div className="space-y-0.5 text-xs">
                                {isCompleted ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                                    <Camera className="h-3.5 w-3.5 shrink-0" />
                                    <span>Kamera Selesai</span>
                                  </span>
                                ) : item.cameraActive ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                    <Camera className="h-3.5 w-3.5 shrink-0" />
                                    <span>Kamera Aktif</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                                    <CameraOff className="h-3.5 w-3.5 shrink-0" />
                                    <span>Kamera Terputus</span>
                                  </span>
                                )}
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  {item.lastSnapshotAt
                                    ? `Snapshot ${formatTimeId(item.lastSnapshotAt)}`
                                    : 'Belum ada snapshot'}
                                </p>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-3.5">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                                item.violationCount > 0 ? 'text-red-700' : 'text-slate-700'
                              }`}
                            >
                              {item.violationCount > 0 && (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>
                                {item.violationCount}/{item.maxViolations}
                              </span>
                            </span>
                            {item.violationLogs.length > 0 && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => setLogModalSession(item)}
                                  className="text-xs font-medium text-blue-800 hover:underline whitespace-nowrap"
                                >
                                  Lihat Log ({item.violationLogs.length})
                                </button>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="px-5 py-3.5 text-right">
                          {isLocked ? (
                            <button
                              type="button"
                              disabled={unlockingId === item.id}
                              onClick={() => void handleUnlock(item)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              <span>
                                {unlockingId === item.id ? 'Membuka...' : 'Buka Kunci Sesi'}
                              </span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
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

      {/* Snapshot Enlarge Modal */}
      <Modal
        open={snapshotPreviewSession !== null}
        onClose={() => setSnapshotPreviewSession(null)}
        title="Cuplikan Kamera Pengawas"
        subtitle={
          previewStudent && previewExam
            ? `${previewStudent.fullName} (NIS ${previewStudent.identityNumber}) · ${previewExam.title}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {snapshotPreviewSession?.lastSnapshotDataUrl && (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
              <img
                src={snapshotPreviewSession.lastSnapshotDataUrl}
                alt="Cuplikan kamera siswa"
                className="w-full object-contain"
              />
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Diambil pada:{' '}
              {snapshotPreviewSession.lastSnapshotAt
                ? formatDateTimeId(snapshotPreviewSession.lastSnapshotAt)
                : '-'}
            </p>
          </div>
        )}
      </Modal>

      {/* Violation Log Modal */}
      <Modal
        open={logModalSession !== null}
        onClose={() => setLogModalSession(null)}
        title="Catatan Pelanggaran & Aktivitas Sesi"
        subtitle={
          logStudent && logExam
            ? `${logStudent.fullName} (NIS ${logStudent.identityNumber}) · ${logExam.title}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {logModalSession && (
          <div className="space-y-3">
            {logModalSession.violationLogs.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada catatan pelanggaran.</p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {logModalSession.violationLogs.map((log, idx) => (
                  <div key={`${log.timestamp}-${idx}`} className="flex items-start gap-3 p-3.5 text-xs">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {getViolationTypeLabel(log.type)}
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDateTimeId(log.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{log.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
