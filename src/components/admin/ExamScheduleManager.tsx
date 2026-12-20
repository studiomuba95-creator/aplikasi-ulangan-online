import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type {
  AdminExamStatus,
  ExamSchedule,
  IndonesianTimezone,
  QuestionPackage,
  SchoolClass,
  Subject,
} from '../../types/cbt';
import {
  INDONESIAN_TIMEZONE_CONFIG,
  formatDateTimeId,
  generateRandomTokenClient,
  getAdminExamStatus,
  getStoredIndonesianTimezone,
  idDateAndTimeToIso,
  isoToIdDateAndTime,
  setStoredIndonesianTimezone,
} from '../../utils/cbt';
import { ConfirmDeleteModal, Modal } from '../common/Modal';
import { useToast } from '../common/ToastProvider';

interface ExamScheduleManagerProps {
  exams: ExamSchedule[];
  subjects: Subject[];
  classes: SchoolClass[];
  packages: QuestionPackage[];
  onRefresh: () => Promise<void>;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export function ExamScheduleManager({
  exams,
  subjects,
  classes,
  packages,
  onRefresh,
}: ExamScheduleManagerProps) {
  const { showToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<'ALL' | AdminExamStatus>('ALL');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<IndonesianTimezone>(() => getStoredIndonesianTimezone());

  // Modal & Form State
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamSchedule | null>(null);
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [packageMode, setPackageMode] = useState<'EXISTING' | 'TEMPORARY'>('EXISTING');
  const [packageId, setPackageId] = useState('');
  const [temporaryPackageTitle, setTemporaryPackageTitle] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);

  // Indonesian Date & 24h Time Parts
  const [startDate, setStartDate] = useState('');
  const [startHour, setStartHour] = useState('08');
  const [startMinute, setStartMinute] = useState('00');
  const [endDate, setEndDate] = useState('');
  const [endHour, setEndHour] = useState('10');
  const [endMinute, setEndMinute] = useState('00');

  const [durationMinutes, setDurationMinutes] = useState(90);
  const [minSubmitMinutes, setMinSubmitMinutes] = useState(30);
  const [requireCamera, setRequireCamera] = useState(false);
  const [randomizeQuestionsAndOptions, setRandomizeQuestionsAndOptions] = useState(true);
  const [showScoreToStudent, setShowScoreToStudent] = useState(true);
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ExamSchedule | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const packagesForSubject = useMemo(
    () =>
      packages.filter(
        (p) =>
          (!subjectId || p.subjectId === subjectId) &&
          (p.status === 'READY' || (editing !== null && p.id === editing.packageId)),
      ),
    [packages, subjectId, editing],
  );

  const filteredExams = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return exams.filter((ex) => {
      const st = getAdminExamStatus(ex, nowMs);
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      const subjName = subjectMap.get(ex.subjectId)?.name.toLowerCase() ?? '';
      const clsNames = ex.classIds.map((cid) => classMap.get(cid) ?? '').join(' ').toLowerCase();
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.packageTitle.toLowerCase().includes(q) ||
        subjName.includes(q) ||
        clsNames.includes(q) ||
        (ex.token ?? '').toLowerCase().includes(q)
      );
    });
  }, [exams, statusFilter, search, subjectMap, classMap]);

  function handleChangeTimezone(nextTz: IndonesianTimezone) {
    // Convert currently entered start/end times smoothly to the newly picked Indonesian zone
    const currentStartIso = idDateAndTimeToIso(startDate, startHour, startMinute, timezone);
    const currentEndIso = idDateAndTimeToIso(endDate, endHour, endMinute, timezone);
    setTimezone(nextTz);
    setStoredIndonesianTimezone(nextTz);
    if (currentStartIso) {
      const s = isoToIdDateAndTime(currentStartIso, nextTz);
      setStartDate(s.date);
      setStartHour(s.hour);
      setStartMinute(s.minute);
    }
    if (currentEndIso) {
      const e = isoToIdDateAndTime(currentEndIso, nextTz);
      setEndDate(e.date);
      setEndHour(e.hour);
      setEndMinute(e.minute);
    }
  }

  function applyStartAndDuration(startIso: string, durMinutes: number, tz = timezone) {
    const s = isoToIdDateAndTime(startIso, tz);
    const endIso = new Date(Date.parse(startIso) + durMinutes * 60_000).toISOString();
    const e = isoToIdDateAndTime(endIso, tz);
    setStartDate(s.date);
    setStartHour(s.hour);
    setStartMinute(s.minute);
    setEndDate(e.date);
    setEndHour(e.hour);
    setEndMinute(e.minute);
  }

  function handleQuickStartNow() {
    const startIso = new Date().toISOString();
    applyStartAndDuration(startIso, durationMinutes + 15);
  }

  function handleQuickTomorrowMorning() {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const tParts = isoToIdDateAndTime(tomorrow, timezone);
    const startIso = idDateAndTimeToIso(tParts.date, '07', '30', timezone);
    applyStartAndDuration(startIso, durationMinutes);
  }

  function handleSyncEndFromDuration(customDur?: number) {
    const dur = customDur ?? durationMinutes;
    const startIso = idDateAndTimeToIso(startDate, startHour, startMinute, timezone);
    if (!startIso) return;
    const endIso = new Date(Date.parse(startIso) + dur * 60_000).toISOString();
    const e = isoToIdDateAndTime(endIso, timezone);
    setEndDate(e.date);
    setEndHour(e.hour);
    setEndMinute(e.minute);
  }

  function applyQuickStartClock(hh: string, mm: string) {
    setStartHour(hh);
    setStartMinute(mm);
    if (startDate) {
      const startIso = idDateAndTimeToIso(startDate, hh, mm, timezone);
      if (startIso) {
        const endIso = new Date(Date.parse(startIso) + durationMinutes * 60_000).toISOString();
        const e = isoToIdDateAndTime(endIso, timezone);
        setEndDate(e.date);
        setEndHour(e.hour);
        setEndMinute(e.minute);
      }
    }
  }

  function openCreate() {
    const defaultSubjectId = subjects[0]?.id ?? '';
    const matchingPackages = packages.filter(
      (p) => p.subjectId === defaultSubjectId && p.status === 'READY',
    );
    const now = Date.now();
    const startIso = new Date(now + 10 * 60_000).toISOString();
    const defaultDuration = 90;

    setEditing(null);
    setTitle('');
    setSubjectId(defaultSubjectId);
    if (matchingPackages.length > 0) {
      setPackageMode('EXISTING');
      setPackageId(matchingPackages[0].id);
    } else {
      setPackageMode('TEMPORARY');
      setPackageId('');
    }
    setTemporaryPackageTitle('');
    setSelectedClassIds(classes[0] ? [classes[0].id] : []);
    setDurationMinutes(defaultDuration);
    setMinSubmitMinutes(30);
    applyStartAndDuration(startIso, defaultDuration + 30);
    setRequireCamera(false);
    setRandomizeQuestionsAndOptions(true);
    setShowScoreToStudent(true);
    setToken(generateRandomTokenClient(6));
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(exam: ExamSchedule) {
    setEditing(exam);
    setTitle(exam.title);
    setSubjectId(exam.subjectId);
    setPackageMode('EXISTING');
    setPackageId(exam.packageId);
    setTemporaryPackageTitle('');
    setSelectedClassIds(exam.classIds);
    const s = isoToIdDateAndTime(exam.startAt, timezone);
    const e = isoToIdDateAndTime(exam.endAt, timezone);
    setStartDate(s.date);
    setStartHour(s.hour);
    setStartMinute(s.minute);
    setEndDate(e.date);
    setEndHour(e.hour);
    setEndMinute(e.minute);
    setDurationMinutes(exam.durationMinutes);
    setMinSubmitMinutes(exam.minSubmitMinutes);
    setRequireCamera(exam.requireCamera);
    setRandomizeQuestionsAndOptions(exam.randomizeQuestionsAndOptions);
    setShowScoreToStudent(exam.showScoreToStudent);
    setToken(exam.token ?? generateRandomTokenClient(6));
    setFormError(null);
    setModalOpen(true);
  }

  function handleSubjectChange(nextSubjectId: string) {
    setSubjectId(nextSubjectId);
    const matching = packages.filter(
      (p) => p.subjectId === nextSubjectId && p.status === 'READY',
    );
    if (matching.length > 0) {
      setPackageId(matching[0].id);
    } else {
      setPackageId('');
      setPackageMode('TEMPORARY');
    }
  }

  function toggleClassSelection(cid: string) {
    setSelectedClassIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid],
    );
  }

  async function handleCopyToken(examId: string, examToken?: string) {
    if (!examToken) return;
    try {
      await navigator.clipboard.writeText(examToken);
      setCopiedId(examId);
      showToast({
        tone: 'success',
        title: 'Token Ujian Disalin',
        description: `Token ${examToken} siap dibagikan ke siswa.`,
      });
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === examId ? null : prev));
      }, 2000);
    } catch {
      showToast({ tone: 'error', title: 'Gagal menyalin token' });
    }
  }

  async function handleRegenerateToken(examId: string) {
    setRegeneratingId(examId);
    try {
      const res = await cbtApi.regenerateExamToken(examId);
      await onRefresh();
      showToast({
        tone: 'info',
        title: 'Token Diperbarui',
        description: `Token baru: ${res.item.token ?? ''}`,
      });
    } finally {
      setRegeneratingId(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (selectedClassIds.length === 0) {
      setFormError('Pilih minimal 1 kelas peserta ujian.');
      return;
    }
    if (packageMode === 'EXISTING' && !packageId) {
      setFormError('Pilih paket soal atau beralih ke mode buat paket sementara.');
      return;
    }
    if (packageMode === 'TEMPORARY' && !temporaryPackageTitle.trim()) {
      setFormError('Masukkan nama paket soal sementara untuk uji coba.');
      return;
    }
    if (!startDate || !endDate) {
      setFormError('Tanggal mulai dan selesai ujian wajib diisi.');
      return;
    }

    const startIso = idDateAndTimeToIso(startDate, startHour, startMinute, timezone);
    const endIso = idDateAndTimeToIso(endDate, endHour, endMinute, timezone);
    if (!startIso || !endIso) {
      setFormError('Format tanggal atau jam pelaksanaan tidak valid.');
      return;
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      setFormError('Waktu selesai ujian harus lebih akhir dari waktu mulai.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title,
        subjectId,
        packageId: packageMode === 'EXISTING' ? packageId : '',
        temporaryPackageTitle: packageMode === 'TEMPORARY' ? temporaryPackageTitle.trim() : undefined,
        classIds: selectedClassIds,
        startAt: startIso,
        endAt: endIso,
        durationMinutes,
        minSubmitMinutes,
        requireCamera,
        randomizeQuestionsAndOptions,
        showScoreToStudent,
        token: token.trim().toUpperCase(),
      };

      if (editing) {
        await cbtApi.updateExam(editing.id, payload);
        showToast({ tone: 'success', title: 'Jadwal Ujian Diperbarui', description: title });
      } else {
        await cbtApi.createExam(payload);
        showToast({ tone: 'success', title: 'Jadwal Ujian Diterbitkan', description: title });
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      await cbtApi.deleteExam(deleteTarget.id);
      await onRefresh();
      showToast({ tone: 'success', title: 'Jadwal Dihapus', description: deleteTarget.title });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus jadwal ujian.');
    } finally {
      setDeleteLoading(false);
    }
  }

  function renderStatusLabel(status: AdminExamStatus) {
    switch (status) {
      case 'AKTIF':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Aktif</span>
          </span>
        );
      case 'TERJADWAL':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Terjadwal</span>
          </span>
        );
      case 'SELESAI':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#64748B] whitespace-nowrap">
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>Selesai</span>
          </span>
        );
    }
  }

  const nowMs = Date.now();
  const counts = {
    ALL: exams.length,
    AKTIF: exams.filter((e) => getAdminExamStatus(e, nowMs) === 'AKTIF').length,
    TERJADWAL: exams.filter((e) => getAdminExamStatus(e, nowMs) === 'TERJADWAL').length,
    SELESAI: exams.filter((e) => getAdminExamStatus(e, nowMs) === 'SELESAI').length,
  };

  const tabs: Array<{ id: 'ALL' | AdminExamStatus; label: string }> = [
    { id: 'ALL', label: `Semua (${counts.ALL})` },
    { id: 'AKTIF', label: `Aktif (${counts.AKTIF})` },
    { id: 'TERJADWAL', label: `Terjadwal (${counts.TERJADWAL})` },
    { id: 'SELESAI', label: `Selesai (${counts.SELESAI})` },
  ];

  const previewStartIso = idDateAndTimeToIso(startDate, startHour, startMinute, timezone);
  const previewEndIso = idDateAndTimeToIso(endDate, endHour, endMinute, timezone);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="cbt-card space-y-3 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-[#102A56] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari judul, mapel, kelas, token..."
                className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-[#2563EB]/20 transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Buat Jadwal Ujian</span>
            </button>
          </div>
        </div>

        {/* Display Timezone Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
          <div className="flex items-center gap-2 text-[#64748B]">
            <Globe className="h-4 w-4 text-[#2563EB]" />
            <span>Zona Waktu Indonesia Aktif:</span>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
            {(['WIB', 'WITA', 'WIT'] as IndonesianTimezone[]).map((tzOption) => (
              <button
                key={tzOption}
                type="button"
                onClick={() => handleChangeTimezone(tzOption)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  timezone === tzOption
                    ? 'bg-white text-[#102A56] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                {INDONESIAN_TIMEZONE_CONFIG[tzOption].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="space-y-3 md:hidden">
        {filteredExams.length === 0 ? (
          <div className="cbt-card px-5 py-10 text-center text-sm text-slate-500">
            {search || statusFilter !== 'ALL'
              ? 'Tidak ada jadwal ujian yang sesuai dengan filter.'
              : 'Belum ada jadwal ujian. Klik "Buat Jadwal Ujian" untuk menjadwalkan ujian pertama.'}
          </div>
        ) : (
          filteredExams.map((exam) => {
            const status = getAdminExamStatus(exam, nowMs);
            const subj = subjectMap.get(exam.subjectId);
            const classNames = exam.classIds
              .map((cid) => classMap.get(cid))
              .filter(Boolean)
              .join(', ');
            const isCopied = copiedId === exam.id;

            return (
              <div key={exam.id} className="cbt-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[#102A56]">{exam.title}</p>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      {subj?.name ?? 'Mata Pelajaran'} · {exam.packageTitle}
                    </p>
                  </div>
                  {renderStatusLabel(status)}
                </div>

                <div className="space-y-1 rounded-xl bg-[#F4F7FC] p-3 text-xs text-[#172B4D]">
                  <p>
                    <span className="font-semibold text-[#64748B]">Kelas:</span> {classNames || '-'}
                  </p>
                  <p className="tabular-nums">
                    <span className="font-semibold text-[#64748B]">Mulai:</span>{' '}
                    {formatDateTimeId(exam.startAt, timezone)}
                  </p>
                  <p className="tabular-nums">
                    <span className="font-semibold text-[#64748B]">Selesai:</span>{' '}
                    {formatDateTimeId(exam.endAt, timezone)}
                  </p>
                  <p className="text-[#64748B]">
                    Durasi {exam.durationMinutes} mnt · Min. kirim {exam.minSubmitMinutes} mnt ·{' '}
                    {exam.requireCamera ? 'Wajib Kamera' : 'Tanpa Kamera'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-[#102A56]">
                      {exam.token ?? '------'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyToken(exam.id, exam.token)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{isCopied ? 'Tersalin' : 'Salin'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={regeneratingId === exam.id}
                      onClick={() => void handleRegenerateToken(exam.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500"
                      aria-label="Generate ulang token"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${regeneratingId === exam.id ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(exam)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(exam);
                      }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="cbt-card hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                <th className="px-5 py-3.5">Ujian &amp; Paket Soal</th>
                <th className="px-5 py-3.5">Kelas Peserta</th>
                <th className="px-5 py-3.5">Waktu Pelaksanaan ({timezone})</th>
                <th className="px-5 py-3.5">Pengaturan</th>
                <th className="px-5 py-3.5">Token Ujian</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExams.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                    {search || statusFilter !== 'ALL'
                      ? 'Tidak ada jadwal ujian yang sesuai dengan filter.'
                      : 'Belum ada jadwal ujian. Klik "Buat Jadwal Ujian" untuk menjadwalkan ujian pertama.'}
                  </td>
                </tr>
              ) : (
                filteredExams.map((exam) => {
                  const status = getAdminExamStatus(exam, nowMs);
                  const subj = subjectMap.get(exam.subjectId);
                  const classNames = exam.classIds
                    .map((cid) => classMap.get(cid))
                    .filter(Boolean)
                    .join(', ');
                  const isCopied = copiedId === exam.id;

                  return (
                    <tr key={exam.id} className="align-top hover:bg-slate-50/75">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{exam.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          <span>{subj?.name ?? 'Mata Pelajaran'}</span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span>{exam.packageTitle}</span>
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-slate-800">
                        {classNames || '-'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                        <p className="font-medium text-slate-800">
                          Mulai: {formatDateTimeId(exam.startAt, timezone)}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          Selesai: {formatDateTimeId(exam.endAt, timezone)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                        <p className="font-medium text-slate-800">
                          {exam.durationMinutes} mnt (min. kirim {exam.minSubmitMinutes} mnt)
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {exam.requireCamera ? 'Wajib Kamera' : 'Tanpa Kamera'}
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          {exam.randomizeQuestionsAndOptions ? 'Acak Soal' : 'Urut'}
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          {exam.showScoreToStudent ? 'Nilai Tampil' : 'Nilai Tersembunyi'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs font-bold tracking-wider text-slate-900 tabular-nums">
                            {exam.token ?? '------'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyToken(exam.id, exam.token)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                            title="Salin Token Ujian"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Salin</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={regeneratingId === exam.id}
                            onClick={() => void handleRegenerateToken(exam.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                            title="Generate Ulang Token"
                            aria-label="Generate ulang token"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                regeneratingId === exam.id ? 'animate-spin' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">{renderStatusLabel(status)}</td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(exam)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(exam);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Exam Schedule Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Jadwal Ujian' : 'Buat Jadwal Ujian Baru'}
        subtitle="Gunakan pengaturan jam waktu Indonesia (24 jam) yang praktis untuk mengatur waktu mulai dan selesai ujian."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="exam-title" className="block text-sm font-medium text-slate-800">
                Judul Ujian
              </label>
              <input
                id="exam-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Penilaian Tengah Semester Ganjil Matematika"
                className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-subject" className="block text-sm font-medium text-slate-800">
                Mata Pelajaran
              </label>
              <select
                id="exam-subject"
                required
                value={subjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-token" className="block text-sm font-medium text-slate-800">
                Token Ujian (6 Karakter)
              </label>
              <div className="flex gap-2">
                <input
                  id="exam-token"
                  type="text"
                  required
                  maxLength={6}
                  value={token}
                  onChange={(e) => setToken(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm font-bold uppercase tracking-widest text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
                <button
                  type="button"
                  onClick={() => setToken(generateRandomTokenClient(6))}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Acak</span>
                </button>
              </div>
            </div>
          </div>

          {/* Paket Soal */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm font-medium text-slate-800">Nama Paket Soal</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setPackageMode('EXISTING')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    packageMode === 'EXISTING'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pilih Paket Tersedia
                </button>
                <button
                  type="button"
                  onClick={() => setPackageMode('TEMPORARY')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    packageMode === 'TEMPORARY'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Buat Paket Sementara
                </button>
              </div>
            </div>

            {packageMode === 'EXISTING' ? (
              packagesForSubject.length > 0 ? (
                <div className="space-y-1.5">
                  <select
                    value={packageId}
                    onChange={(e) => setPackageId(e.target.value)}
                    className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  >
                    {packagesForSubject.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.title} ({pkg.questionCount} soal ·{' '}
                        {pkg.status === 'READY' ? 'Siap Dijadwalkan' : 'Draf'})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-xs text-amber-700">
                  Belum ada paket soal berstatus &quot;Siap Dijadwalkan&quot; untuk mata pelajaran ini.
                  Gunakan tab &quot;Buat Paket Sementara&quot; atau tandai paket di Bank Soal Guru.
                </p>
              )
            ) : (
              <div className="space-y-1">
                <input
                  type="text"
                  value={temporaryPackageTitle}
                  onChange={(e) => setTemporaryPackageTitle(e.target.value)}
                  placeholder="Contoh: Paket Uji Coba — Bab 1 Aljabar"
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            )}
          </div>

          {/* Kelas Peserta */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-800">
                Kelas Peserta ({selectedClassIds.length} dipilih)
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedClassIds(classes.map((c) => c.id))}
                  className="font-medium text-blue-800 hover:underline"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedClassIds([])}
                  className="font-medium text-slate-500 hover:underline"
                >
                  Kosongkan
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {classes.map((cls) => {
                const checked = selectedClassIds.includes(cls.id);
                return (
                  <label
                    key={cls.id}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${
                      checked
                        ? 'border-[#2563EB] bg-blue-50/70 text-[#102A56]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleClassSelection(cls.id)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span className="truncate font-medium">{cls.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Simplified Indonesian Timezone Date & 24h Time Picker */}
          <div className="space-y-4 rounded-xl border border-blue-100 bg-[#F4F7FC]/80 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#2563EB]" />
                <span className="text-sm font-bold text-[#102A56]">
                  Pengaturan Waktu Indonesia (Format 24 Jam)
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start sm:self-auto">
                {(['WIB', 'WITA', 'WIT'] as IndonesianTimezone[]).map((tzOption) => (
                  <button
                    key={tzOption}
                    type="button"
                    onClick={() => handleChangeTimezone(tzOption)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      timezone === tzOption
                        ? 'bg-[#102A56] text-white'
                        : 'text-[#64748B] hover:text-[#172B4D]'
                    }`}
                  >
                    {tzOption}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Scheduling Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleQuickStartNow}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-blue-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Mulai Sekarang</span>
              </button>
              <button
                type="button"
                onClick={handleQuickTomorrowMorning}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Besok 07:30</span>
              </button>
              <button
                type="button"
                onClick={() => handleSyncEndFromDuration()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
              >
                <span>Sesuaikan Selesai (+{durationMinutes} mnt)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Mulai */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
                <p className="text-xs font-bold text-[#102A56]">Waktu Mulai ({timezone})</p>
                <div className="space-y-2">
                  <div>
                    <label htmlFor="exam-start-date" className="block text-[11px] font-medium text-[#64748B]">
                      Tanggal Mulai
                    </label>
                    <input
                      id="exam-start-date"
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="exam-start-hour" className="block text-[11px] font-medium text-[#64748B]">
                        Jam (00–23)
                      </label>
                      <select
                        id="exam-start-hour"
                        value={startHour}
                        onChange={(e) => setStartHour(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900"
                      >
                        {HOUR_OPTIONS.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="exam-start-min" className="block text-[11px] font-medium text-[#64748B]">
                        Menit (00–59)
                      </label>
                      <select
                        id="exam-start-min"
                        value={startMinute}
                        onChange={(e) => setStartMinute(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900"
                      >
                        {MINUTE_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {[
                      ['07', '30'],
                      ['08', '00'],
                      ['09', '30'],
                      ['13', '00'],
                    ].map(([hh, mm]) => (
                      <button
                        key={`${hh}:${mm}`}
                        type="button"
                        onClick={() => applyQuickStartClock(hh, mm)}
                        className="rounded-md border border-slate-200 bg-[#F4F7FC] px-2 py-1 font-mono text-[11px] font-semibold text-[#102A56] hover:bg-blue-50"
                      >
                        {hh}:{mm}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Selesai */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
                <p className="text-xs font-bold text-[#102A56]">Waktu Selesai ({timezone})</p>
                <div className="space-y-2">
                  <div>
                    <label htmlFor="exam-end-date" className="block text-[11px] font-medium text-[#64748B]">
                      Tanggal Selesai
                    </label>
                    <input
                      id="exam-end-date"
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="exam-end-hour" className="block text-[11px] font-medium text-[#64748B]">
                        Jam (00–23)
                      </label>
                      <select
                        id="exam-end-hour"
                        value={endHour}
                        onChange={(e) => setEndHour(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900"
                      >
                        {HOUR_OPTIONS.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="exam-end-min" className="block text-[11px] font-medium text-[#64748B]">
                        Menit (00–59)
                      </label>
                      <select
                        id="exam-end-min"
                        value={endMinute}
                        onChange={(e) => setEndMinute(e.target.value)}
                        className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900"
                      >
                        {MINUTE_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {[60, 90, 120, 180].map((win) => (
                      <button
                        key={win}
                        type="button"
                        onClick={() => handleSyncEndFromDuration(win)}
                        className="rounded-md border border-slate-200 bg-[#F4F7FC] px-2 py-1 text-[11px] font-semibold text-[#102A56] hover:bg-blue-50"
                      >
                        +{win} mnt
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {previewStartIso && previewEndIso && (
              <div className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs text-[#102A56]">
                <span className="font-semibold text-[#2563EB]">Ringkasan Jadwal:</span>{' '}
                {formatDateTimeId(previewStartIso, timezone)} s.d.{' '}
                {formatDateTimeId(previewEndIso, timezone)}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="exam-duration" className="block text-sm font-medium text-slate-800">
                  Total Durasi Pengerjaan (menit)
                </label>
                <input
                  id="exam-duration"
                  type="number"
                  min={5}
                  max={360}
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[45, 60, 90, 120].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDurationMinutes(d)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        durationMinutes === d
                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                          : 'border-slate-200 bg-white text-[#64748B] hover:text-[#102A56]'
                      }`}
                    >
                      {d} menit
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exam-min-submit" className="block text-sm font-medium text-slate-800">
                  Batas Minimal Sebelum Kirim (menit)
                </label>
                <input
                  id="exam-min-submit"
                  type="number"
                  min={0}
                  max={durationMinutes}
                  required
                  value={minSubmitMinutes}
                  onChange={(e) => setMinSubmitMinutes(Number(e.target.value))}
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            </div>
          </div>

          {/* Kebijakan Ya/Tidak */}
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <Camera className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-sm font-medium text-slate-800">Wajib Kamera (Proctoring)</p>
                  <p className="text-xs text-slate-500">
                    Siswa wajib mengaktifkan izin kamera perangkat selama sesi ujian berlangsung.
                  </p>
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setRequireCamera(true)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    requireCamera ? 'bg-[#2563EB] text-white' : 'text-slate-600'
                  }`}
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setRequireCamera(false)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    !requireCamera ? 'bg-slate-800 text-white' : 'text-slate-600'
                  }`}
                >
                  Tidak
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-sm font-medium text-slate-800">Acak Soal &amp; Opsi</p>
                  <p className="text-xs text-slate-500">
                    Urutan nomor soal dan pilihan jawaban diacak berbeda untuk tiap siswa.
                  </p>
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setRandomizeQuestionsAndOptions(true)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    randomizeQuestionsAndOptions ? 'bg-[#2563EB] text-white' : 'text-slate-600'
                  }`}
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setRandomizeQuestionsAndOptions(false)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    !randomizeQuestionsAndOptions ? 'bg-slate-800 text-white' : 'text-slate-600'
                  }`}
                >
                  Tidak
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <div>
                  <p className="text-sm font-medium text-slate-800">Tampilkan Nilai ke Siswa</p>
                  <p className="text-xs text-slate-500">
                    Nilai langsung muncul setelah siswa mengirimkan jawaban ujian.
                  </p>
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setShowScoreToStudent(true)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    showScoreToStudent ? 'bg-[#2563EB] text-white' : 'text-slate-600'
                  }`}
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setShowScoreToStudent(false)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${
                    !showScoreToStudent ? 'bg-slate-800 text-white' : 'text-slate-600'
                  }`}
                >
                  Tidak
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-10 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Jadwal' : 'Terbitkan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleteLoading}
        error={deleteError}
        title="Hapus Jadwal Ujian"
        description={`Apakah Anda yakin ingin menghapus jadwal ujian "${deleteTarget?.title ?? ''}"? Siswa tidak akan lagi melihat jadwal ini di dashboard mereka.`}
      />
    </div>
  );
}
