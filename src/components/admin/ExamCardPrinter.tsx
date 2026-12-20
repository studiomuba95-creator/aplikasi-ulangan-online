import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileText,
  IdCard,
  Printer,
  RotateCcw,
  Search,
  Square,
  Users,
} from 'lucide-react';
import type { ExamSchedule, SchoolClass, UserAccount } from '../../types/cbt';
import { formatDateTimeId } from '../../utils/cbt';
import {
  generateExamCardsPdf,
  type ExamCardConfig,
  type PrintableStudentCard,
} from '../../utils/examCardPdf';
import { useToast } from '../common/ToastProvider';

interface ExamCardPrinterProps {
  classes: SchoolClass[];
  users: UserAccount[];
  exams: ExamSchedule[];
}

const STORAGE_KEY = 'cendekia_cbt_exam_card_config_v1';

const DEFAULT_CONFIG: ExamCardConfig = {
  schoolName: 'SMA NEGERI 1 CENDEKIA',
  cardTitle: 'KARTU PESERTA UJIAN BERBASIS KOMPUTER',
  examName: 'Ujian Akhir Semester Gasal',
  academicYear: 'Tahun Ajaran 2026/2027',
  scheduleText: 'Senin, 21 Desember 2026 · 07:30 - 09:30 WIB',
  locationText: 'Lab Komputer 1',
  sessionText: 'Sesi 1',
  selectedExamId: '',
  showPassword: true,
  showToken: false,
  showPhotoBox: true,
  showSignature: true,
  signerCityDate: 'Jakarta, 18 Desember 2026',
  signerTitle: 'Ketua Panitia Ujian',
  signerName: 'Drs. Hendra Wijaya',
  signerNip: '197504122000121001',
  notes: 'Hadir 15 menit sebelum ujian dimulai. Bawa kartu ini dan patuhi tata tertib ruang ujian.',
};

function loadSavedConfig(): ExamCardConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<ExamCardConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function ExamCardPrinter({ classes, users, exams }: ExamCardPrinterProps) {
  const { showToast } = useToast();
  const [config, setConfig] = useState<ExamCardConfig>(loadSavedConfig);
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Abaikan jika penyimpanan lokal penuh
    }
  }, [config]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);
  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);

  const students = useMemo(() => {
    return users
      .filter((u) => u.role === 'SISWA' && u.isActive)
      .sort((a, b) => {
        const clsA = (a.classId ? classMap.get(a.classId) : '') ?? '';
        const clsB = (b.classId ? classMap.get(b.classId) : '') ?? '';
        if (clsA !== clsB) return clsA.localeCompare(clsB);
        return a.fullName.localeCompare(b.fullName);
      });
  }, [users, classMap]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (classFilter !== 'ALL' && s.classId !== classFilter) return false;
      if (!q) return true;
      const clsName = (s.classId ? classMap.get(s.classId) : '')?.toLowerCase() ?? '';
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.identityNumber.toLowerCase().includes(q) ||
        clsName.includes(q)
      );
    });
  }, [students, classFilter, search, classMap]);

  // Sinkronkan pilihan saat filter berubah: jika belum memilih secara spesifik, kosong berarti cetak semua yang terfilter
  const selectedSet = useMemo(() => new Set(selectedStudentIds), [selectedStudentIds]);

  const studentsToPrint: PrintableStudentCard[] = useMemo(() => {
    const baseList =
      selectedStudentIds.length > 0
        ? filteredStudents.filter((s) => selectedSet.has(s.id))
        : filteredStudents;

    const chosenExam = config.selectedExamId ? examMap.get(config.selectedExamId) : undefined;

    return baseList.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      identityNumber: s.identityNumber,
      className: (s.classId ? classMap.get(s.classId) : null) ?? 'Belum Diatur',
      passwordText: s.visiblePassword || 'Lihat Admin',
      tokenText: chosenExam?.token,
    }));
  }, [filteredStudents, selectedStudentIds.length, selectedSet, classMap, config.selectedExamId, examMap]);

  function handleApplyExamSchedule(examId: string) {
    if (!examId) {
      setConfig((prev) => ({ ...prev, selectedExamId: '' }));
      return;
    }
    const exam = examMap.get(examId);
    if (!exam) return;
    setConfig((prev) => ({
      ...prev,
      selectedExamId: examId,
      examName: exam.title,
      scheduleText: `${formatDateTimeId(exam.startAt)} - ${formatDateTimeId(exam.endAt)}`,
      showToken: Boolean(exam.token),
    }));
  }

  function toggleStudent(id: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function selectAllFiltered() {
    setSelectedStudentIds(filteredStudents.map((s) => s.id));
  }

  function clearSelection() {
    setSelectedStudentIds([]);
  }

  function handleResetDefaults() {
    setConfig(DEFAULT_CONFIG);
    showToast({
      tone: 'info',
      title: 'Pengaturan Kartu Direset',
      description: 'Isian format kartu peserta dikembalikan ke bawaan.',
    });
  }

  function handleDownloadPdf() {
    if (studentsToPrint.length === 0) {
      showToast({
        tone: 'error',
        title: 'Tidak Ada Peserta Dipilih',
        description: 'Pastikan ada minimal 1 siswa yang sesuai filter.',
      });
      return;
    }

    setGeneratingPdf(true);
    try {
      const clsSuffix =
        classFilter === 'ALL' ? 'Semua_Kelas' : (classMap.get(classFilter) ?? 'Kelas');
      generateExamCardsPdf(studentsToPrint, config, clsSuffix);
      showToast({
        tone: 'success',
        title: 'PDF Kartu Peserta Diunduh',
        description: `${studentsToPrint.length} kartu peserta ujian siap dicetak (format A4).`,
      });
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Gagal Membuat PDF',
        description: err instanceof Error ? err.message : 'Terjadi kesalahan saat menyusun PDF.',
      });
    } finally {
      setGeneratingPdf(false);
    }
  }

  function handleBrowserPrint() {
    if (studentsToPrint.length === 0) {
      showToast({
        tone: 'error',
        title: 'Tidak Ada Peserta Dipilih',
        description: 'Pastikan ada minimal 1 siswa yang sesuai filter.',
      });
      return;
    }
    window.print();
  }

  const previewCard: PrintableStudentCard = studentsToPrint[0] ?? {
    id: 'preview',
    fullName: 'Budi Santoso',
    identityNumber: '20261001',
    className: classes[0]?.name ?? 'X-IPA-1',
    passwordText: 'siswa123',
    tokenText: config.selectedExamId ? (examMap.get(config.selectedExamId)?.token ?? 'ABC123') : 'ABC123',
  };

  return (
    <div className="space-y-6">
      {/* Header Aksi Utama (Disembunyikan saat print) */}
      <div className="cbt-card flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#102A56] text-white">
            <IdCard className="h-5 w-5 text-[#38BDF8]" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#102A56]">
              Pengaturan &amp; Cetak Kartu Peserta Ujian (PDF)
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Atur nama ujian, tanggal, lokasi ruang, kata sandi peserta, serta tanda tangan panitia
              lalu unduh sebagai file PDF A4 (6 kartu per halaman).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Format</span>
          </button>
          <button
            type="button"
            onClick={handleBrowserPrint}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>Cetak Langsung</span>
          </button>
          <button
            type="button"
            disabled={generatingPdf || studentsToPrint.length === 0}
            onClick={handleDownloadPdf}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-[#2563EB]/20 hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>
              {generatingPdf ? 'Menyusun PDF...' : `Unduh PDF (${studentsToPrint.length} Kartu)`}
            </span>
          </button>
        </div>
      </div>

      {/* Form Pengaturan Kartu & Pratinjau Real-Time (Disembunyikan saat print) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 print:hidden">
        {/* Kolom Kiri: Pengaturan Detail Kartu */}
        <section className="cbt-card p-5 sm:p-6 xl:col-span-7 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-[#102A56]">
              1. Pengaturan Informasi Kartu Ujian
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Perubahan langsung terlihat pada pratinjau kartu di sebelah kanan dan otomatis
              tersimpan.
            </p>
          </div>

          {/* Ambil Cepat dari Jadwal Ujian */}
          <div className="rounded-xl border border-slate-200 bg-[#F4F7FC]/75 p-3.5 space-y-1.5">
            <label
              htmlFor="card-exam-preset"
              className="block text-xs font-semibold text-[#102A56]"
            >
              Isi Otomatis Tanggal &amp; Judul dari Jadwal Ujian (Opsional)
            </label>
            <select
              id="card-exam-preset"
              value={config.selectedExamId}
              onChange={(e) => handleApplyExamSchedule(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            >
              <option value="">-- Atur Tanggal &amp; Judul Ujian Secara Manual --</option>
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({formatDateTimeId(ex.startAt)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="card-school" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Nama Sekolah / Instansi
              </label>
              <input
                id="card-school"
                type="text"
                value={config.schoolName}
                onChange={(e) => setConfig((prev) => ({ ...prev, schoolName: e.target.value }))}
                placeholder="Contoh: SMA NEGERI 1 CENDEKIA"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="card-title" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Judul Kartu Peserta
              </label>
              <input
                id="card-title"
                type="text"
                value={config.cardTitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, cardTitle: e.target.value }))}
                placeholder="Contoh: KARTU PESERTA UJIAN ONLINE"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="card-exam-name" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Nama Kegiatan / Ujian
              </label>
              <input
                id="card-exam-name"
                type="text"
                value={config.examName}
                onChange={(e) => setConfig((prev) => ({ ...prev, examName: e.target.value }))}
                placeholder="Contoh: Penilaian Akhir Semester"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="card-year" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Tahun Ajaran / Semester
              </label>
              <input
                id="card-year"
                type="text"
                value={config.academicYear}
                onChange={(e) => setConfig((prev) => ({ ...prev, academicYear: e.target.value }))}
                placeholder="Contoh: Tahun Ajaran 2026/2027"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="card-schedule" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Tanggal &amp; Jam Pelaksanaan
              </label>
              <input
                id="card-schedule"
                type="text"
                value={config.scheduleText}
                onChange={(e) => setConfig((prev) => ({ ...prev, scheduleText: e.target.value }))}
                placeholder="Contoh: 21 - 26 Desember 2026 · 07:30 - 09:30 WIB"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="card-location" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Lokasi / Ruang Ujian
              </label>
              <input
                id="card-location"
                type="text"
                value={config.locationText}
                onChange={(e) => setConfig((prev) => ({ ...prev, locationText: e.target.value }))}
                placeholder="Contoh: Lab Komputer 1 / Ruang 03"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="card-session" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                Sesi / Gelombang (Opsional)
              </label>
              <input
                id="card-session"
                type="text"
                value={config.sessionText}
                onChange={(e) => setConfig((prev) => ({ ...prev, sessionText: e.target.value }))}
                placeholder="Contoh: Sesi 1 (Pagi)"
                className="min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>
          </div>

          {/* Opsi Elemen yang Dicetak */}
          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-[#172B4D]">Elemen yang Ditampilkan di Kartu</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-[#172B4D] hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={config.showPassword}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showPassword: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Tampilkan Kata Sandi Siswa</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-[#172B4D] hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={config.showPhotoBox}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showPhotoBox: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Kotak Pas Foto 3×4</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-[#172B4D] hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={config.showSignature}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showSignature: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Kolom Tanda Tangan Panitia</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-[#172B4D] hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={config.showToken}
                  onChange={(e) => setConfig((prev) => ({ ...prev, showToken: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Token Ujian (jika pilih jadwal)</span>
              </label>
            </div>
          </div>

          {config.showSignature && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-[#F4F7FC]/60 p-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="card-city-date" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                  Tempat &amp; Tanggal Pengesahan
                </label>
                <input
                  id="card-city-date"
                  type="text"
                  value={config.signerCityDate}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, signerCityDate: e.target.value }))
                  }
                  placeholder="Contoh: Jakarta, 18 Desember 2026"
                  className="min-h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#172B4D]"
                />
              </div>
              <div>
                <label htmlFor="card-signer-title" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                  Jabatan Penanda Tangan
                </label>
                <input
                  id="card-signer-title"
                  type="text"
                  value={config.signerTitle}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, signerTitle: e.target.value }))
                  }
                  placeholder="Ketua Panitia / Kepala Sekolah"
                  className="min-h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#172B4D]"
                />
              </div>
              <div>
                <label htmlFor="card-signer-name" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                  Nama Penanda Tangan
                </label>
                <input
                  id="card-signer-name"
                  type="text"
                  value={config.signerName}
                  onChange={(e) => setConfig((prev) => ({ ...prev, signerName: e.target.value }))}
                  className="min-h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#172B4D]"
                />
              </div>
              <div>
                <label htmlFor="card-signer-nip" className="mb-1 block text-xs font-semibold text-[#172B4D]">
                  NIP (Opsional)
                </label>
                <input
                  id="card-signer-nip"
                  type="text"
                  value={config.signerNip}
                  onChange={(e) => setConfig((prev) => ({ ...prev, signerNip: e.target.value }))}
                  className="min-h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-[#172B4D]"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="card-notes" className="mb-1 block text-xs font-semibold text-[#172B4D]">
              Catatan / Tata Tertib Singkat di Kartu
            </label>
            <textarea
              id="card-notes"
              rows={2}
              value={config.notes}
              onChange={(e) => setConfig((prev) => ({ ...prev, notes: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
        </section>

        {/* Kolom Kanan: Pratinjau Kartu + Pilih Peserta */}
        <div className="space-y-6 xl:col-span-5">
          {/* Live Pratinjau 1 Kartu */}
          <section className="cbt-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#102A56]">2. Pratinjau Kartu Peserta</h3>
                <p className="text-xs text-[#64748B]">
                  Contoh tampilan kartu yang akan dicetak ke PDF
                </p>
              </div>
              <FileText className="h-5 w-5 text-[#2563EB]" />
            </div>

            <div className="overflow-hidden rounded-xl border-2 border-[#102A56] bg-white shadow-xs">
              <div className="bg-[#102A56] px-4 py-2.5 text-center text-white">
                <p className="truncate text-xs font-bold tracking-wide uppercase">
                  {config.schoolName || 'SEKOLAH CENDEKIA CBT'}
                </p>
                <p className="truncate text-[11px] font-bold text-[#38BDF8] uppercase">
                  {config.cardTitle || 'KARTU PESERTA UJIAN'}
                </p>
                <p className="truncate text-[10px] text-slate-200">
                  {[config.examName, config.academicYear].filter(Boolean).join(' · ')}
                </p>
              </div>

              <div className="p-3.5 space-y-3">
                <div className="flex items-start gap-3">
                  {config.showPhotoBox && (
                    <div className="flex h-24 w-18 shrink-0 flex-col items-center justify-center rounded border border-dashed border-slate-400 bg-slate-50 text-center text-[10px] font-semibold text-slate-500">
                      <span>PAS FOTO</span>
                      <span>3 × 4</span>
                    </div>
                  )}

                  <dl className="min-w-0 flex-1 space-y-1 text-xs">
                    <div className="flex gap-1.5">
                      <dt className="w-20 shrink-0 text-[#64748B]">Nama</dt>
                      <dd className="min-w-0 font-bold text-[#102A56] break-words">
                        : {previewCard.fullName}
                      </dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="w-20 shrink-0 text-[#64748B]">No. Induk</dt>
                      <dd className="font-mono font-bold text-[#172B4D] tabular-nums">
                        : {previewCard.identityNumber}
                      </dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="w-20 shrink-0 text-[#64748B]">Kelas</dt>
                      <dd className="font-semibold text-[#172B4D]">: {previewCard.className}</dd>
                    </div>
                    {config.showPassword && (
                      <div className="flex gap-1.5">
                        <dt className="w-20 shrink-0 text-[#64748B]">Kata Sandi</dt>
                        <dd className="font-mono font-bold text-[#2563EB]">
                          : {previewCard.passwordText}
                        </dd>
                      </div>
                    )}
                    {config.scheduleText.trim() && (
                      <div className="flex gap-1.5">
                        <dt className="w-20 shrink-0 text-[#64748B]">Tanggal/Jam</dt>
                        <dd className="min-w-0 text-[#172B4D] break-words">
                          : {config.scheduleText}
                        </dd>
                      </div>
                    )}
                    {(config.locationText.trim() || config.sessionText.trim()) && (
                      <div className="flex gap-1.5">
                        <dt className="w-20 shrink-0 text-[#64748B]">Lokasi/Ruang</dt>
                        <dd className="min-w-0 text-[#172B4D] break-words">
                          :{' '}
                          {[config.locationText.trim(), config.sessionText.trim()]
                            .filter(Boolean)
                            .join(' · ')}
                        </dd>
                      </div>
                    )}
                    {config.showToken && previewCard.tokenText && (
                      <div className="flex gap-1.5">
                        <dt className="w-20 shrink-0 text-[#64748B]">Token Ujian</dt>
                        <dd className="font-mono font-bold text-[#102A56]">
                          : {previewCard.tokenText}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>

                <div className="flex items-end justify-between gap-3 border-t border-slate-200 pt-2.5 text-[10px]">
                  <div className="min-w-0 flex-1 text-[#64748B]">
                    {config.notes.trim() && (
                      <>
                        <p className="font-bold text-[#102A56]">Catatan:</p>
                        <p className="leading-snug">{config.notes}</p>
                      </>
                    )}
                  </div>
                  {config.showSignature && (
                    <div className="shrink-0 text-right">
                      {config.signerCityDate && (
                        <p className="text-[#64748B]">{config.signerCityDate}</p>
                      )}
                      <p className="text-[#64748B]">{config.signerTitle || 'Panitia Ujian'}</p>
                      <div className="h-5" />
                      <p className="font-bold text-[#102A56]">
                        {config.signerName || 'Administrator'}
                      </p>
                      {config.signerNip && (
                        <p className="font-mono text-[9px] text-[#64748B]">
                          NIP. {config.signerNip}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Pilih Kelas & Peserta */}
          <section className="cbt-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#102A56]">3. Filter &amp; Pilih Siswa</h3>
                <p className="text-xs text-[#64748B]">
                  {selectedStudentIds.length > 0
                    ? `${selectedStudentIds.length} siswa dipilih untuk dicetak.`
                    : `Semua ${filteredStudents.length} siswa aktif yang cocok filter akan dicetak.`}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-mono text-xs font-semibold text-[#2563EB] tabular-nums">
                <Users className="h-3.5 w-3.5" />
                <span>{studentsToPrint.length}</span>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                aria-label="Filter kelas peserta"
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setSelectedStudentIds([]);
                }}
                className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#172B4D]"
              >
                <option value="ALL">Semua Kelas ({students.length} siswa)</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({students.filter((s) => s.classId === cls.id).length} siswa)
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama / NIS..."
                  className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-8 pr-3 text-xs text-[#172B4D]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#102A56] hover:bg-slate-50"
              >
                <CheckSquare className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>Tandai Semua ({filteredStudents.length})</span>
              </button>
              {selectedStudentIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#64748B] hover:bg-slate-50"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Cetak Semua Filter</span>
                </button>
              )}
            </div>

            <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
              {filteredStudents.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#64748B]">
                  Tidak ada siswa aktif yang cocok dengan filter.
                </div>
              ) : (
                filteredStudents.map((stu) => {
                  const checked = selectedSet.has(stu.id);
                  const clsName = (stu.classId ? classMap.get(stu.classId) : null) ?? '-';
                  return (
                    <label
                      key={stu.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50 ${
                        checked ? 'bg-blue-50/50' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStudent(stu.id)}
                          className="h-4 w-4 shrink-0 rounded border-slate-300 text-[#2563EB]"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#172B4D]">{stu.fullName}</p>
                          <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            {stu.identityNumber} · {clsName}
                          </p>
                        </div>
                      </div>
                      {config.showPassword && (
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#2563EB]">
                          {stu.visiblePassword || '-'}
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Area Cetak Browser (@media print only) */}
      <div className="hidden print:block">
        <div className="grid grid-cols-2 gap-4">
          {studentsToPrint.map((card) => (
            <div
              key={card.id}
              className="break-inside-avoid overflow-hidden rounded-lg border-2 border-[#102A56] bg-white"
            >
              <div className="bg-[#102A56] px-3 py-2 text-center text-white">
                <p className="text-[10px] font-bold uppercase">{config.schoolName}</p>
                <p className="text-[9px] font-bold text-[#38BDF8] uppercase">{config.cardTitle}</p>
                <p className="text-[8px] text-slate-200">
                  {[config.examName, config.academicYear].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="p-3 space-y-2 text-[10px]">
                <div className="flex items-start gap-2.5">
                  {config.showPhotoBox && (
                    <div className="flex h-20 w-15 shrink-0 flex-col items-center justify-center border border-dashed border-slate-400 text-[8px] text-slate-500">
                      <span>FOTO</span>
                      <span>3 × 4</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p>
                      <span className="text-slate-500">Nama:</span>{' '}
                      <strong className="text-[#102A56]">{card.fullName}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">No. Induk:</span>{' '}
                      <strong className="font-mono">{card.identityNumber}</strong>
                    </p>
                    <p>
                      <span className="text-slate-500">Kelas:</span>{' '}
                      <strong>{card.className}</strong>
                    </p>
                    {config.showPassword && (
                      <p>
                        <span className="text-slate-500">Kata Sandi:</span>{' '}
                        <strong className="font-mono">{card.passwordText}</strong>
                      </p>
                    )}
                    {config.scheduleText && (
                      <p>
                        <span className="text-slate-500">Tanggal:</span> {config.scheduleText}
                      </p>
                    )}
                    {(config.locationText || config.sessionText) && (
                      <p>
                        <span className="text-slate-500">Lokasi:</span>{' '}
                        {[config.locationText, config.sessionText].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {config.showToken && card.tokenText && (
                      <p>
                        <span className="text-slate-500">Token:</span>{' '}
                        <strong className="font-mono">{card.tokenText}</strong>
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-end justify-between gap-2 border-t border-slate-200 pt-1.5 text-[8px]">
                  <p className="flex-1 text-slate-500">{config.notes}</p>
                  {config.showSignature && (
                    <div className="shrink-0 text-right">
                      <p>{config.signerCityDate}</p>
                      <p>{config.signerTitle}</p>
                      <div className="h-4" />
                      <p className="font-bold text-[#102A56]">{config.signerName}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
