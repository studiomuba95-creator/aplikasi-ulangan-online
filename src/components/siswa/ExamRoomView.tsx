import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  Maximize2,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type {
  ActiveExamWorkspacePayload,
  ExamSession,
  OptionKey,
  StudentAnswerItem,
  SubmitExamResponse,
  UserAccount,
  ViolationType,
} from '../../types/cbt';
import { BrandLogo } from '../common/BrandLogo';
import { Modal } from '../common/Modal';

interface ExamRoomViewProps {
  student: UserAccount;
  initialWorkspace: ActiveExamWorkspacePayload;
  onExitToDashboard: () => Promise<void>;
}

const DISPLAY_LABELS: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ExamRoomView({
  student,
  initialWorkspace,
  onExitToDashboard,
}: ExamRoomViewProps) {
  const { exam, subject, questions } = initialWorkspace;

  const [session, setSession] = useState<ExamSession>(initialWorkspace.session);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(
    () => Date.parse(initialWorkspace.serverTime) - Date.now(),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.parse(initialWorkspace.serverTime));

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<StudentAnswerItem[]>(
    () => initialWorkspace.session.draftAnswers ?? [],
  );
  const [flaggedIds, setFlaggedIds] = useState<string[]>(
    () => initialWorkspace.session.flaggedQuestionIds ?? [],
  );

  const [saveState, setSaveState] = useState<'IDLE' | 'SAVING' | 'SAVED' | 'ERROR'>('SAVED');
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);
  const [violationModalMsg, setViolationModalMsg] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<SubmitExamResponse | null>(null);

  // Fullscreen & Camera Monitoring
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    () => typeof document !== 'undefined' && document.fullscreenElement !== null,
  );
  const wasFullscreenRef = useRef<boolean>(
    typeof document !== 'undefined' && document.fullscreenElement !== null,
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(!exam.requireCamera);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<string | null>(
    initialWorkspace.session.lastSnapshotAt,
  );

  // Refs for stable event listeners & intervals
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const flaggedRef = useRef(flaggedIds);
  flaggedRef.current = flaggedIds;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const submittedRef = useRef(Boolean(submittedResult));
  submittedRef.current = Boolean(submittedResult);
  const lastViolationAtRef = useRef<number>(0);
  const autoSaveTimerRef = useRef<number | null>(null);

  const getServerNowMs = useCallback(() => Date.now() + serverOffsetMs, [serverOffsetMs]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const exitFullscreenSafely = useCallback(() => {
    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const requestFullscreenNow = useCallback(() => {
    if (document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => {
        setShortcutNotice('Browser memblokir layar penuh otomatis. Klik tombol Layar Penuh di atas.');
      });
    }
  }, []);

  // Save draft answers immediately
  const flushSaveAnswers = useCallback(
    async (nextAnswers: StudentAnswerItem[], nextFlagged: string[]) => {
      if (sessionRef.current.status !== 'BERLANGSUNG' || submittedRef.current) return;
      setSaveState('SAVING');
      try {
        const res = await cbtApi.saveStudentAnswers(sessionRef.current.id, {
          draftAnswers: nextAnswers,
          flaggedQuestionIds: nextFlagged,
        });
        setServerOffsetMs(Date.parse(res.serverTime) - Date.now());
        setSaveState('SAVED');
      } catch {
        setSaveState('ERROR');
      }
    },
    [],
  );

  const scheduleDebouncedSave = useCallback(
    (nextAnswers: StudentAnswerItem[], nextFlagged: string[]) => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      setSaveState('SAVING');
      autoSaveTimerRef.current = window.setTimeout(() => {
        void flushSaveAnswers(nextAnswers, nextFlagged);
      }, 600);
    },
    [flushSaveAnswers],
  );

  // Submit handler (manual or auto-submit on deadline)
  const executeSubmit = useCallback(
    async (isAutoSubmit: boolean) => {
      if (submittingRef.current || submittedRef.current) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        if (autoSaveTimerRef.current) {
          window.clearTimeout(autoSaveTimerRef.current);
        }
        const res = await cbtApi.submitStudentExam(sessionRef.current.id, {
          draftAnswers: answersRef.current,
          isAutoSubmit,
        });
        setSession(res.session);
        setSubmittedResult(res);
        setConfirmSubmitOpen(false);
        stopCamera();
        exitFullscreenSafely();
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Gagal mengirim jawaban ujian.');
      } finally {
        setSubmitting(false);
      }
    },
    [stopCamera, exitFullscreenSafely],
  );

  // Server-synced 1-second timer + auto-submit when deadline reached
  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentServerMs = getServerNowMs();
      setNowMs(currentServerMs);

      const deadlineMs = Date.parse(sessionRef.current.deadlineAt);
      if (
        currentServerMs >= deadlineMs &&
        !submittedRef.current &&
        !submittingRef.current
      ) {
        void executeSubmit(true);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [getServerNowMs, executeSubmit]);

  // Report violation helper (debounced to avoid double counting blur + visibilitychange)
  const triggerViolation = useCallback(async (type: ViolationType, description: string) => {
    if (sessionRef.current.status !== 'BERLANGSUNG' || submittedRef.current) return;
    const now = Date.now();
    if (now - lastViolationAtRef.current < 800) return;
    lastViolationAtRef.current = now;

    try {
      const res = await cbtApi.reportStudentViolation(sessionRef.current.id, {
        type,
        description,
      });
      setSession(res.session);
      setServerOffsetMs(Date.parse(res.serverTime) - Date.now());
      if (res.session.status === 'TERKUNCI') {
        setViolationModalMsg(null);
      } else {
        setViolationModalMsg(
          `${description} Pelanggaran tercatat (${res.session.violationCount} dari ${res.session.maxViolations}). Pada pelanggaran ke-${res.session.maxViolations}, sesi ujian akan dikunci otomatis.`,
        );
      }
    } catch {
      // Ignore network hiccup during violation report
    }
  }, []);

  // Lockdown Listeners: visibilitychange, window.blur, fullscreenchange, keyboard shortcuts
  useEffect(() => {
    if (submittedResult) return;

    const handleVisibility = () => {
      if (document.hidden) {
        void triggerViolation('TAB_SWITCH', 'Terdeteksi berpindah tab atau meminimalkan browser.');
      }
    };

    const handleBlur = () => {
      void triggerViolation('WINDOW_BLUR', 'Jendela ujian kehilangan fokus atau membuka aplikasi lain.');
    };

    const handleFullscreenChange = () => {
      const active = document.fullscreenElement !== null;
      setIsFullscreen(active);
      if (wasFullscreenRef.current && !active && sessionRef.current.status === 'BERLANGSUNG') {
        void triggerViolation('EXIT_FULLSCREEN', 'Keluar dari mode layar penuh saat ujian berlangsung.');
      }
      wasFullscreenRef.current = active;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const blockedCombo =
        e.key === 'F12' ||
        (ctrlOrMeta && ['c', 'v', 'x', 'u', 's', 'p'].includes(key)) ||
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key));

      if (blockedCombo) {
        e.preventDefault();
        e.stopPropagation();
        setShortcutNotice('Pintasan keyboard salin, tempel, cetak, atau inspeksi dinonaktifkan selama ujian.');
        window.setTimeout(() => setShortcutNotice(null), 3000);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [submittedResult, triggerViolation]);

  // Active Camera + Periodic Snapshot (every 12 seconds)
  const startExamCamera = useCallback(async () => {
    if (!exam.requireCamera) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      void cbtApi.sendStudentSnapshot(sessionRef.current.id, { cameraActive: false }).catch(() => {});
      return;
    }

    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          setCameraActive(false);
          void cbtApi
            .sendStudentSnapshot(sessionRef.current.id, { cameraActive: false })
            .catch(() => {});
        };
      }

      setCameraActive(true);
      void cbtApi.sendStudentSnapshot(sessionRef.current.id, { cameraActive: true }).catch(() => {});
    } catch {
      setCameraActive(false);
      void cbtApi.sendStudentSnapshot(sessionRef.current.id, { cameraActive: false }).catch(() => {});
    }
  }, [exam.requireCamera, stopCamera]);

  useEffect(() => {
    if (!exam.requireCamera || submittedResult) return;

    void startExamCamera();

    const snapshotInterval = window.setInterval(() => {
      if (submittedRef.current) return;
      const stream = streamRef.current;
      const track = stream?.getVideoTracks()[0];
      const video = videoRef.current;
      const isLive = Boolean(stream?.active && track && track.readyState === 'live' && video && video.readyState >= 2);

      if (!isLive || !video) {
        setCameraActive(false);
        void cbtApi
          .sendStudentSnapshot(sessionRef.current.id, { cameraActive: false })
          .then((res) => {
            setSession((prev) => ({
              ...prev,
              status: res.session.status,
              violationCount: res.session.violationCount,
            }));
          })
          .catch(() => {});
        return;
      }

      setCameraActive(true);
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.65);

      void cbtApi
        .sendStudentSnapshot(sessionRef.current.id, {
          cameraActive: true,
          snapshotDataUrl: dataUrl,
        })
        .then((res) => {
          setLastSnapshotAt(res.session.lastSnapshotAt);
          setSession((prev) => ({
            ...prev,
            status: res.session.status,
            violationCount: res.session.violationCount,
          }));
        })
        .catch(() => {});
    }, 12_000);

    return () => {
      window.clearInterval(snapshotInterval);
      stopCamera();
    };
  }, [exam.requireCamera, submittedResult, startExamCamera, stopCamera]);

  // Poll session unlock status automatically while locked
  useEffect(() => {
    if (session.status !== 'TERKUNCI' || submittedResult) return;
    const poll = window.setInterval(() => {
      void cbtApi
        .getStudentSessionStatus(session.id)
        .then((res) => {
          setSession(res.session);
          setServerOffsetMs(Date.parse(res.serverTime) - Date.now());
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(poll);
  }, [session.status, session.id, submittedResult]);

  // Cleanup auto-save timer on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  const answerMap = useMemo(() => new Map(answers.map((a) => [a.questionId, a])), [answers]);

  const currentQuestion = questions[currentIndex];

  const mainRemainingMs = Math.max(0, Date.parse(session.deadlineAt) - nowMs);
  const minSubmitRemainingMs = Math.max(0, Date.parse(session.minSubmitAt) - nowMs);
  const canSubmitNow = minSubmitRemainingMs === 0 || mainRemainingMs === 0;

  const answeredCount = useMemo(() => {
    return questions.filter((q) => {
      const a = answerMap.get(q.id);
      if (q.type === 'PG') return Boolean(a?.selectedOption);
      return Boolean(a?.essayAnswer?.trim());
    }).length;
  }, [questions, answerMap]);

  function handleSelectPgOption(questionId: string, originalOptionKey: OptionKey) {
    if (session.status !== 'BERLANGSUNG') return;
    const existing = answers.filter((a) => a.questionId !== questionId);
    const nextAnswers: StudentAnswerItem[] = [
      ...existing,
      { questionId, type: 'PG', selectedOption: originalOptionKey },
    ];
    setAnswers(nextAnswers);
    void flushSaveAnswers(nextAnswers, flaggedIds);
  }

  function handleChangeEssay(questionId: string, text: string) {
    if (session.status !== 'BERLANGSUNG') return;
    const existing = answers.filter((a) => a.questionId !== questionId);
    const nextAnswers: StudentAnswerItem[] = [
      ...existing,
      { questionId, type: 'ESAI', essayAnswer: text },
    ];
    setAnswers(nextAnswers);
    scheduleDebouncedSave(nextAnswers, flaggedIds);
  }

  function handleToggleFlag(questionId: string) {
    if (session.status !== 'BERLANGSUNG') return;
    const nextFlagged = flaggedIds.includes(questionId)
      ? flaggedIds.filter((id) => id !== questionId)
      : [...flaggedIds, questionId];
    setFlaggedIds(nextFlagged);
    void flushSaveAnswers(answers, nextFlagged);
  }

  async function handleCheckUnlockManually() {
    try {
      const res = await cbtApi.getStudentSessionStatus(session.id);
      setSession(res.session);
      setServerOffsetMs(Date.parse(res.serverTime) - Date.now());
    } catch {
      // Ignore
    }
  }

  // POST-SUBMIT COMPLETION SCREEN
  if (submittedResult) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FC] px-4 py-10">
        <div className="cbt-card cbt-animate-in w-full max-w-xl p-8">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#16A34A]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#102A56]">Jawaban Ujian Berhasil Dikirim</h1>
              <p className="mt-1 text-sm text-[#64748B]">
                {exam.title} · {subject?.name ?? ''}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-2 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 text-sm text-[#172B4D]">
            <p>
              <span className="text-[#64748B]">Peserta:</span>{' '}
              <span className="font-semibold text-[#102A56]">{student.fullName}</span> (NIS{' '}
              <span className="font-mono">{student.identityNumber}</span>)
            </p>
            <p className="tabular-nums">
              <span className="text-[#64748B]">Terjawab:</span>{' '}
              <span className="font-semibold text-[#102A56]">
                {answeredCount} dari {questions.length} soal
              </span>
            </p>
          </div>

          {submittedResult.showScoreToStudent && submittedResult.summary ? (
            <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 p-5">
              <p className="text-xs font-bold text-[#102A56]">Hasil Penilaian Otomatis</p>
              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-[#64748B]">Nilai Sementara / Akhir</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#2563EB] tabular-nums">
                    {submittedResult.summary.finalScore}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#64748B]">Pilihan Ganda Benar</p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#102A56] tabular-nums">
                    {submittedResult.summary.pgCorrectCount} /{' '}
                    {submittedResult.summary.pgTotalCount}
                  </p>
                </div>
                {submittedResult.summary.essayTotalCount > 0 && (
                  <div className="col-span-2 sm:col-span-1">
                    <p className="text-xs text-[#64748B]">Status Esai</p>
                    <p className="mt-1 text-xs font-semibold text-amber-700">
                      Menunggu koreksi Guru
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 text-xs text-[#64748B]">
              Nilai tidak ditampilkan langsung sesuai kebijakan jadwal ujian ini. Hubungi Guru mata
              pelajaran untuk informasi nilai akhir.
            </div>
          )}

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={() => void onExitToDashboard()}
              className="min-h-11 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Kembali ke Dashboard Siswa
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="flex min-h-screen flex-col overflow-x-hidden bg-[#F4F7FC] text-[#172B4D] select-none"
    >
      {/* Top Proctored Exam Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-[#102A56] px-4 py-3 text-white shadow-sm sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden sm:block">
              <BrandLogo variant="dark" compact />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white sm:text-base">{exam.title}</p>
              <p className="truncate text-xs text-slate-300">
                <span>{subject?.name ?? '-'}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span>{student.fullName}</span>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`font-mono ${
                    saveState === 'ERROR'
                      ? 'text-red-300'
                      : saveState === 'SAVING'
                        ? 'text-[#38BDF8]'
                        : 'text-emerald-300'
                  }`}
                >
                  {saveState === 'SAVING'
                    ? 'Menyimpan...'
                    : saveState === 'ERROR'
                      ? 'Gagal simpan otomatis'
                      : 'Tersimpan otomatis'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
            {!isFullscreen && (
              <button
                type="button"
                onClick={requestFullscreenNow}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-300/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 whitespace-nowrap"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Layar Penuh</span>
              </button>
            )}

            <div
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums ${
                session.violationCount > 0
                  ? 'border-red-400/60 bg-[#DC2626] text-white'
                  : 'border-white/15 bg-white/10 text-slate-100'
              }`}
            >
              Pelanggaran:{' '}
              <span className="font-mono">
                {session.violationCount}/{session.maxViolations}
              </span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${
                mainRemainingMs <= 5 * 60_000
                  ? 'border-red-400/60 bg-[#DC2626] text-white'
                  : 'border-white/20 bg-white text-[#102A56]'
              }`}
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span>{formatCountdown(mainRemainingMs)}</span>
            </div>

            <button
              type="button"
              disabled={!canSubmitNow || session.status !== 'BERLANGSUNG' || submitting}
              onClick={() => {
                setSubmitError(null);
                setConfirmSubmitOpen(true);
              }}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                canSubmitNow && session.status === 'BERLANGSUNG'
                  ? 'bg-[#16A34A] text-white hover:bg-emerald-700'
                  : 'cursor-not-allowed border border-white/15 bg-white/10 text-slate-300'
              }`}
            >
              {canSubmitNow ? <Send className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              <span className="tabular-nums">
                {canSubmitNow
                  ? 'Kirim Ujian'
                  : `Terbuka dalam ${formatCountdown(minSubmitRemainingMs)}`}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Shortcut / Camera Alerts */}
      {shortcutNotice && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">
          {shortcutNotice}
        </div>
      )}

      {exam.requireCamera && !cameraActive && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 font-semibold">
              <CameraOff className="h-4 w-4 shrink-0" />
              <span>
                Kamera pengawas terputus atau mati. Aktifkan kembali kamera Anda segera selama ujian.
              </span>
            </span>
            <button
              type="button"
              onClick={() => void startExamCamera()}
              className="rounded-xl bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
            >
              Aktifkan Ulang Kamera
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Column Exam Canvas */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
        {/* Question Workspace */}
        <section className="cbt-card flex flex-col justify-between p-5 sm:p-7 lg:col-span-8">
          {currentQuestion ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-sm font-bold text-[#102A56] tabular-nums">
                    Soal {currentQuestion.orderIndex} dari {questions.length}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-[#2563EB]">
                    {currentQuestion.type === 'PG' ? 'Pilihan Ganda' : 'Esai'}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    Bobot {currentQuestion.weight}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleFlag(currentQuestion.id)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    flaggedIds.includes(currentQuestion.id)
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-white text-[#64748B] hover:bg-[#F4F7FC]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>
                    {flaggedIds.includes(currentQuestion.id) ? 'Ditandai Ragu-Ragu' : 'Tandai Ragu-Ragu'}
                  </span>
                </button>
              </div>

              <div className="space-y-5">
                <p className="whitespace-pre-line text-base leading-relaxed text-[#172B4D] sm:text-[17px]">
                  {currentQuestion.prompt}
                </p>

                {currentQuestion.imageDataUrl && (
                  <div className="inline-block rounded-xl border border-slate-200 bg-[#F4F7FC] p-2">
                    <img
                      src={currentQuestion.imageDataUrl}
                      alt={`Ilustrasi soal ${currentQuestion.orderIndex}`}
                      className="max-h-72 rounded-lg object-contain"
                    />
                  </div>
                )}

                {currentQuestion.type === 'PG' && currentQuestion.options ? (
                  <div className="space-y-3 pt-2">
                    {(session.optionOrders[currentQuestion.id] ?? DISPLAY_LABELS).map(
                      (origKey, optIdx) => {
                        const displayLetter = DISPLAY_LABELS[optIdx] ?? origKey;
                        const currentAnswer = answerMap.get(currentQuestion.id);
                        const selected = currentAnswer?.selectedOption === origKey;
                        return (
                          <button
                            key={origKey}
                            type="button"
                            onClick={() => handleSelectPgOption(currentQuestion.id, origKey)}
                            className={`flex min-h-12 w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-150 ${
                              selected
                                ? 'border-[#2563EB] bg-blue-50/70 text-[#102A56] ring-1 ring-[#2563EB]/30'
                                : 'border-slate-200 bg-white text-[#172B4D] hover:border-slate-300 hover:bg-[#F4F7FC]/60'
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                                selected
                                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                  : 'border-slate-300 bg-[#F4F7FC] text-[#172B4D]'
                              }`}
                            >
                              {displayLetter}
                            </span>
                            <span className="pt-0.5 text-sm leading-relaxed">
                              {currentQuestion.options?.[origKey]}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 pt-2">
                    <label
                      htmlFor={`essay-ans-${currentQuestion.id}`}
                      className="block text-xs font-semibold text-[#172B4D]"
                    >
                      Jawaban Esai Anda (tersimpan otomatis saat mengetik):
                    </label>
                    <textarea
                      id={`essay-ans-${currentQuestion.id}`}
                      rows={6}
                      value={answerMap.get(currentQuestion.id)?.essayAnswer ?? ''}
                      onChange={(e) => handleChangeEssay(currentQuestion.id, e.target.value)}
                      onBlur={() => void flushSaveAnswers(answers, flaggedIds)}
                      placeholder="Tuliskan jawaban esai Anda dengan jelas di sini..."
                      className="w-full select-text rounded-xl border border-slate-300 bg-white p-4 text-sm leading-relaxed text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#64748B]">Tidak ada butir soal dalam ujian ini.</p>
          )}

          {/* Previous / Next Controls */}
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#F4F7FC] disabled:opacity-40 whitespace-nowrap"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Soal Sebelumnya</span>
            </button>

            <button
              type="button"
              disabled={currentIndex >= questions.length - 1}
              onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap"
            >
              <span>Soal Berikutnya</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* Right Sidebar: Camera Preview & Question Number Grid */}
        <aside className="space-y-6 lg:col-span-4">
          {exam.requireCamera && (
            <div className="cbt-card space-y-3 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#102A56]">Kamera Pengawas</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${
                    cameraActive ? 'bg-emerald-50 text-[#16A34A]' : 'bg-red-50 text-[#DC2626]'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{cameraActive ? 'Kamera Aktif' : 'Terputus'}</span>
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-40 w-full object-cover"
                />
              </div>
              <p className="text-xs text-[#64748B] tabular-nums">
                {lastSnapshotAt
                  ? `Snapshot terakhir: ${new Date(lastSnapshotAt).toLocaleTimeString('id-ID')}`
                  : 'Pengambilan snapshot berkala aktif'}
              </p>
            </div>
          )}

          <div className="cbt-card space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#102A56]">Navigasi Nomor Soal</h2>
              <span className="font-mono text-xs font-semibold text-[#64748B] tabular-nums">
                {answeredCount}/{questions.length} terjawab
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const ans = answerMap.get(q.id);
                const isAnswered =
                  q.type === 'PG' ? Boolean(ans?.selectedOption) : Boolean(ans?.essayAnswer?.trim());
                const isFlagged = flaggedIds.includes(q.id);
                const isCurrent = idx === currentIndex;

                let cellClass = 'border-slate-200 bg-white text-[#172B4D] hover:bg-[#F4F7FC]';
                if (isFlagged) {
                  cellClass = 'border-amber-400 bg-amber-50 text-amber-900 font-bold';
                } else if (isAnswered) {
                  cellClass = 'border-[#2563EB] bg-[#2563EB] text-white font-bold';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`flex h-10 items-center justify-center rounded-xl border font-mono text-xs tabular-nums transition-all ${cellClass} ${
                      isCurrent ? 'ring-2 ring-[#102A56] ring-offset-1' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-[#2563EB] bg-[#2563EB]" />
                <span>Terjawab</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-amber-400 bg-amber-50" />
                <span>Ragu-ragu</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-slate-300 bg-white" />
                <span>Belum dijawab</span>
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* Locked Session Full Blocking Overlay */}
      {session.status === 'TERKUNCI' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#102A56]/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="cbt-card w-full max-w-md border-red-200 p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-[#DC2626]">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[#102A56]">Sesi Ujian Anda Terkunci</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
              Sistem mendeteksi {session.violationCount} kali pelanggaran meninggalkan area ujian.
              Anda tidak dapat melanjutkan pengerjaan hingga Admin atau Guru membuka kembali kunci
              sesi Anda.
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => void handleCheckUnlockManually()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Periksa Status Pembukaan Kunci</span>
              </button>
              <p className="text-xs text-[#64748B]">
                Status diperiksa otomatis setiap beberapa detik.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Violation Warning Modal (Violations 1 & 2) */}
      <Modal
        open={violationModalMsg !== null && session.status === 'BERLANGSUNG'}
        onClose={() => setViolationModalMsg(null)}
        title="Peringatan Pelanggaran Ujian"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
            <p className="leading-relaxed">{violationModalMsg}</p>
          </div>
          <div className="flex justify-end gap-2">
            {!isFullscreen && (
              <button
                type="button"
                onClick={() => {
                  requestFullscreenNow();
                  setViolationModalMsg(null);
                }}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC]"
              >
                Aktifkan Layar Penuh
              </button>
            )}
            <button
              type="button"
              onClick={() => setViolationModalMsg(null)}
              className="min-h-10 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Saya Mengerti, Lanjutkan
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Submit Modal */}
      <Modal
        open={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        title="Konfirmasi Pengiriman Ujian"
        subtitle="Pastikan Anda telah memeriksa kembali seluruh jawaban sebelum mengirim."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {submitError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
              {submitError}
            </div>
          )}

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 text-sm text-[#172B4D] tabular-nums">
            <p>
              Soal terjawab: <strong>{answeredCount}</strong> dari{' '}
              <strong>{questions.length}</strong>
            </p>
            <p>
              Ditandai ragu-ragu: <strong>{flaggedIds.length}</strong> soal
            </p>
            <p>
              Belum dijawab: <strong>{questions.length - answeredCount}</strong> soal
            </p>
          </div>

          {questions.length - answeredCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>Masih terdapat soal yang belum dijawab. Jawaban yang dikirim tidak dapat diubah kembali.</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
            >
              Periksa Lagi
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void executeSubmit(false)}
              className="min-h-10 rounded-xl bg-[#16A34A] px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Mengirim...' : 'Ya, Kirim Ujian Sekarang'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
