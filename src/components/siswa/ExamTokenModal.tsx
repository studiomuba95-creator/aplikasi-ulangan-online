import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Shuffle,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type { ActiveExamWorkspacePayload, ExamSchedule, Subject } from '../../types/cbt';
import { Modal } from '../common/Modal';

interface ExamTokenModalProps {
  exam: ExamSchedule | null;
  subject?: Subject;
  hasExistingSession?: boolean;
  onClose: () => void;
  onEnterExam: (workspace: ActiveExamWorkspacePayload) => void;
}

export function ExamTokenModal({
  exam,
  subject,
  hasExistingSession = false,
  onClose,
  onEnterExam,
}: ExamTokenModalProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Camera gate state (required if exam.requireCamera === true)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraState, setCameraState] = useState<'IDLE' | 'REQUESTING' | 'READY' | 'DENIED'>('IDLE');
  const [cameraError, setCameraError] = useState<string | null>(null);

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  useEffect(() => {
    setTokenInput('');
    setError(null);
    setLoading(false);
    setCameraError(null);
    setCameraState('IDLE');
    stopCameraStream();

    if (exam?.requireCamera) {
      void requestCameraPreview();
    }

    return () => {
      stopCameraStream();
    };
  }, [exam]);

  useEffect(() => {
    if (cameraState === 'READY' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraState]);

  async function requestCameraPreview() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('DENIED');
      setCameraError(
        'Browser atau perangkat ini tidak mendukung akses kamera. Gunakan browser modern (Chrome/Edge/Firefox) dengan kamera aktif.',
      );
      return;
    }

    stopCameraStream();
    setCameraState('REQUESTING');
    setCameraError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraState('READY');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      setCameraState('DENIED');
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError(
          'Izin kamera ditolak. Klik ikon gembok/kamera di bilah alamat browser, ubah izin Kamera menjadi "Izinkan", lalu klik "Coba Aktifkan Kamera".',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError(
          'Perangkat kamera tidak ditemukan. Pastikan webcam terpasang dan tidak sedang dipakai aplikasi lain.',
        );
      } else {
        setCameraError(
          'Gagal mengakses kamera. Periksa izin kamera browser dan sambungan perangkat kamera Anda.',
        );
      }
    }
  }

  function captureInitialSnapshot(): string | null {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.65);
  }

  if (!exam) return null;

  const cameraBlocked = exam.requireCamera && cameraState !== 'READY';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!exam) return;
    if (exam.requireCamera && cameraState !== 'READY') {
      setError('Aktifkan izin kamera dan pastikan pratinjau kamera tampil sebelum memulai ujian.');
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const initialSnapshotDataUrl = exam.requireCamera ? captureInitialSnapshot() : null;
      const workspace = await cbtApi.enterStudentExam(exam.id, {
        token: tokenInput,
        cameraVerified: exam.requireCamera ? cameraState === 'READY' : false,
        initialSnapshotDataUrl,
      });

      // Stop preview stream so ExamRoomView can acquire clean active camera stream
      stopCameraStream();

      // Request fullscreen directly inside user submit gesture
      if (document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {
          // Non-fatal if browser/iframe disallows programmatic fullscreen
        });
      }

      onEnterExam(workspace);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke ruang ujian.');
    } finally {
      setLoading(false);
    }
  }

  function handleCloseModal() {
    stopCameraStream();
    onClose();
  }

  return (
    <Modal
      open={exam !== null}
      onClose={handleCloseModal}
      title={hasExistingSession ? 'Lanjutkan Sesi Ujian' : 'Gerbang Masuk Ruang Ujian'}
      subtitle="Lengkapi validasi token dan pemeriksaan perangkat sebelum lembar soal dibuka."
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        {/* Ringkasan Ujian */}
        <div className="space-y-2 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4">
          <p className="text-xs font-semibold text-[#2563EB]">
            {subject ? `${subject.code} · ${subject.name}` : 'Ujian Terjadwal'}
          </p>
          <h3 className="text-base font-bold text-[#102A56]">{exam.title}</h3>
          <div className="grid grid-cols-1 gap-2 pt-2 text-xs text-[#172B4D] sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
              <span className="tabular-nums">
                Durasi: <strong>{exam.durationMinutes} menit</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
              <span className="tabular-nums">
                Minimal kirim: <strong>{exam.minSubmitMinutes} menit</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Camera className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
              <span>
                Kamera: <strong>{exam.requireCamera ? 'Wajib Aktif' : 'Tidak Wajib'}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Shuffle className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
              <span>
                Urutan: <strong>{exam.randomizeQuestionsAndOptions ? 'Diacak' : 'Berurutan'}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Camera Gate Section */}
        {exam.requireCamera && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-[#2563EB]" />
                <span className="text-sm font-bold text-[#102A56]">
                  Verifikasi Kamera Wajib
                </span>
              </div>
              {cameraState === 'READY' ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-[#16A34A]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Kamera Aktif</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{cameraState === 'REQUESTING' ? 'Meminta Izin...' : 'Kamera Belum Aktif'}</span>
                </span>
              )}
            </div>

            {cameraState === 'READY' ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-48 w-full object-cover"
                />
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <p className="leading-relaxed">
                  {cameraError ||
                    'Ujian ini mewajibkan pengawasan kamera selama pengerjaan berlangsung.'}
                </p>
                <button
                  type="button"
                  disabled={cameraState === 'REQUESTING'}
                  onClick={() => void requestCameraPreview()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${cameraState === 'REQUESTING' ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {cameraState === 'REQUESTING' ? 'Mengaktifkan...' : 'Coba Aktifkan Kamera'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tata Tertib Singkat */}
        <div className="rounded-xl border border-slate-200 bg-[#F4F7FC] px-4 py-3 text-xs leading-relaxed text-[#64748B]">
          <p className="font-semibold text-[#102A56]">Ketentuan Pengawasan Ujian:</p>
          <p className="mt-1">
            Ujian berjalan dalam mode layar penuh. Berpindah tab, membuka jendela lain, atau keluar
            layar penuh tercatat sebagai pelanggaran (maksimal 3 kali sebelum sesi terkunci
            otomatis).
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]"
            >
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="student-exam-token" className="block text-sm font-medium text-[#172B4D]">
              Token Ujian (6 Karakter)
            </label>
            <input
              id="student-exam-token"
              type="text"
              required
              autoFocus
              maxLength={6}
              value={tokenInput}
              onChange={(e) =>
                setTokenInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
              }
              placeholder="Contoh: MAT9K4"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-xl font-bold uppercase tracking-[0.35em] text-[#102A56] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleCloseModal}
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || tokenInput.length !== 6 || cameraBlocked}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <KeyRound className="h-4 w-4" />
              <span>
                {loading
                  ? 'Mempersiapkan Ruang Ujian...'
                  : hasExistingSession
                    ? 'Lanjutkan Ujian'
                    : 'Mulai Kerjakan Ujian'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
