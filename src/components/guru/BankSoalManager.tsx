import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileUp,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type { QuestionPayload } from '../../services/api';
import type { OptionKey, QuestionItem, QuestionPackage, Subject } from '../../types/cbt';
import { downloadWordTemplate, parseWordDocxFile } from '../../utils/docxTemplate';
import type { ParsedDocxQuestion } from '../../utils/docxTemplate';
import { ConfirmDeleteModal, Modal } from '../common/Modal';
import { useToast } from '../common/ToastProvider';
import { QuestionEditorModal } from './QuestionEditorModal';
import { WordImportPreviewModal } from './WordImportPreviewModal';

interface BankSoalManagerProps {
  packages: QuestionPackage[];
  questions: QuestionItem[];
  subjects: Subject[];
  openCreateSignal?: number;
  onRefresh: () => Promise<void>;
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

export function BankSoalManager({
  packages,
  questions,
  subjects,
  openCreateSignal = 0,
  onRefresh,
}: BankSoalManagerProps) {
  const { showToast } = useToast();
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);

  // Create/Edit Package Modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<QuestionPackage | null>(null);
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgSubjectId, setPkgSubjectId] = useState(subjects[0]?.id ?? '');
  const [pkgSubmitting, setPkgSubmitting] = useState(false);
  const [pkgError, setPkgError] = useState<string | null>(null);

  // Delete Package
  const [deletePkgTarget, setDeletePkgTarget] = useState<QuestionPackage | null>(null);
  const [deletePkgLoading, setDeletePkgLoading] = useState(false);
  const [deletePkgError, setDeletePkgError] = useState<string | null>(null);

  // Manual Question Modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionItem | null>(null);

  // Delete Question
  const [deleteQTarget, setDeleteQTarget] = useState<QuestionItem | null>(null);
  const [deleteQLoading, setDeleteQLoading] = useState(false);
  const [deleteQError, setDeleteQError] = useState<string | null>(null);

  // Word Import
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreviewOpen, setImportPreviewOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [parsedQuestions, setParsedQuestions] = useState<ParsedDocxQuestion[]>([]);
  const [togglingStatusId, setTogglingStatusId] = useState<string | null>(null);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const selectedPackage = useMemo(
    () => packages.find((p) => p.id === selectedPackageId) ?? null,
    [packages, selectedPackageId],
  );

  const packageQuestions = useMemo(() => {
    if (!selectedPackageId) return [];
    return questions
      .filter((q) => q.packageId === selectedPackageId)
      .sort((a, b) => a.orderIndex - b.orderIndex);
  }, [questions, selectedPackageId]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter((p) => {
      if (subjectFilter !== 'ALL' && p.subjectId !== subjectFilter) return false;
      if (!q) return true;
      const subj = subjectMap.get(p.subjectId)?.name.toLowerCase() ?? '';
      return p.title.toLowerCase().includes(q) || subj.includes(q);
    });
  }, [packages, subjectFilter, search, subjectMap]);

  function openCreatePkg() {
    setSelectedPackageId(null);
    setEditingPkg(null);
    setPkgTitle('');
    setPkgSubjectId(subjects[0]?.id ?? '');
    setPkgError(null);
    setPkgModalOpen(true);
  }

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreatePkg();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateSignal]);

  function openEditPkg(pkg: QuestionPackage) {
    setEditingPkg(pkg);
    setPkgTitle(pkg.title);
    setPkgSubjectId(pkg.subjectId);
    setPkgError(null);
    setPkgModalOpen(true);
  }

  async function handleSavePkg(e: FormEvent) {
    e.preventDefault();
    setPkgError(null);
    setPkgSubmitting(true);
    try {
      if (editingPkg) {
        await cbtApi.updateQuestionPackage(editingPkg.id, {
          title: pkgTitle,
          subjectId: pkgSubjectId,
        });
        await onRefresh();
        showToast({
          tone: 'success',
          title: 'Paket Soal Diperbarui',
          description: `Perubahan pada "${pkgTitle}" berhasil disimpan.`,
        });
      } else {
        const res = await cbtApi.createQuestionPackage({
          title: pkgTitle,
          subjectId: pkgSubjectId,
          status: 'DRAFT',
        });
        await onRefresh();
        setSelectedPackageId(res.item.id);
        showToast({
          tone: 'success',
          title: 'Paket Soal Dibuat',
          description: 'Silakan tambah soal manual atau impor dari berkas Word (.docx).',
        });
      }
      setPkgModalOpen(false);
    } catch (err) {
      setPkgError(err instanceof Error ? err.message : 'Gagal menyimpan paket soal.');
    } finally {
      setPkgSubmitting(false);
    }
  }

  async function handleDeletePkg() {
    if (!deletePkgTarget) return;
    setDeletePkgError(null);
    setDeletePkgLoading(true);
    try {
      const removedTitle = deletePkgTarget.title;
      await cbtApi.deleteQuestionPackage(deletePkgTarget.id);
      if (selectedPackageId === deletePkgTarget.id) {
        setSelectedPackageId(null);
      }
      await onRefresh();
      setDeletePkgTarget(null);
      showToast({
        tone: 'info',
        title: 'Paket Soal Dihapus',
        description: `Paket "${removedTitle}" berhasil dihapus.`,
      });
    } catch (err) {
      setDeletePkgError(err instanceof Error ? err.message : 'Gagal menghapus paket soal.');
    } finally {
      setDeletePkgLoading(false);
    }
  }

  async function handleToggleStatus(pkg: QuestionPackage) {
    setActionError(null);
    setTogglingStatusId(pkg.id);
    const nextStatus = pkg.status === 'READY' ? 'DRAFT' : 'READY';
    try {
      await cbtApi.updateQuestionPackage(pkg.id, { status: nextStatus });
      await onRefresh();
      showToast({
        tone: 'success',
        title: nextStatus === 'READY' ? 'Paket Siap Dijadwalkan' : 'Status Dikembalikan ke Draf',
        description:
          nextStatus === 'READY'
            ? `"${pkg.title}" kini dapat dipilih Admin saat membuat Jadwal Ujian.`
            : `"${pkg.title}" ditandai sebagai draf.`,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal mengubah status paket soal.');
    } finally {
      setTogglingStatusId(null);
    }
  }

  async function handleSaveQuestion(payload: QuestionPayload) {
    if (!selectedPackage) return;
    if (editingQuestion) {
      await cbtApi.updateQuestion(editingQuestion.id, payload);
      await onRefresh();
      showToast({
        tone: 'success',
        title: 'Butir Soal Diperbarui',
      });
    } else {
      await cbtApi.createQuestion(selectedPackage.id, payload);
      await onRefresh();
      showToast({
        tone: 'success',
        title: 'Soal Ditambahkan',
      });
    }
  }

  async function handleDeleteQuestion() {
    if (!deleteQTarget) return;
    setDeleteQError(null);
    setDeleteQLoading(true);
    try {
      await cbtApi.deleteQuestion(deleteQTarget.id);
      await onRefresh();
      setDeleteQTarget(null);
      showToast({
        tone: 'info',
        title: 'Soal Dihapus',
      });
    } catch (err) {
      setDeleteQError(err instanceof Error ? err.message : 'Gagal menghapus soal.');
    } finally {
      setDeleteQLoading(false);
    }
  }

  async function handleDownloadTemplate() {
    await downloadWordTemplate();
    showToast({
      tone: 'success',
      title: 'Template Word Diunduh',
      description: 'Buka berkas .docx dan isi butir soal sesuai format tag.',
    });
  }

  async function handleWordFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActionError(null);

    if (!file.name.toLowerCase().endsWith('.docx')) {
      setActionError('Gunakan file Microsoft Word berformat .docx sesuai template.');
      return;
    }

    try {
      const parsed = await parseWordDocxFile(file);
      setImportFileName(file.name);
      setParsedQuestions(parsed);
      setImportPreviewOpen(true);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca berkas .docx. Pastikan format sesuai template.',
      );
    }
  }

  async function handleConfirmWordImport(items: QuestionPayload[]) {
    if (!selectedPackage) return;
    await cbtApi.bulkImportQuestions(selectedPackage.id, items);
    await onRefresh();
    showToast({
      tone: 'success',
      title: 'Impor Word Berhasil',
      description: `${items.length} butir soal berhasil ditambahkan ke paket.`,
    });
  }

  // DETAIL VIEW FOR SELECTED QUESTION PACKAGE
  if (selectedPackage) {
    const subject = subjectMap.get(selectedPackage.subjectId);
    const totalWeight = packageQuestions.reduce((acc, q) => acc + q.weight, 0);
    const pgCount = packageQuestions.filter((q) => q.type === 'PG').length;
    const essayCount = packageQuestions.filter((q) => q.type === 'ESAI').length;

    return (
      <div className="space-y-6">
        <div className="cbt-card flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setSelectedPackageId(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kembali ke Daftar Paket Soal</span>
            </button>

            <h2 className="text-lg font-bold text-[#102A56]">{selectedPackage.title}</h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
              <span>{subject ? `${subject.code} · ${subject.name}` : 'Mata Pelajaran'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {packageQuestions.length} soal ({pgCount} PG, {essayCount} Esai)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Total Bobot: {totalWeight}</span>
              <span aria-hidden="true">·</span>
              {selectedPackage.status === 'READY' ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-[#16A34A]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Siap Dijadwalkan</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Draf (Belum Siap Dijadwalkan)</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={togglingStatusId === selectedPackage.id}
              onClick={() => void handleToggleStatus(selectedPackage)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedPackage.status === 'READY'
                  ? 'border border-slate-200 bg-white text-[#172B4D] hover:bg-[#F4F7FC]'
                  : 'bg-[#16A34A] text-white hover:bg-emerald-700'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {selectedPackage.status === 'READY'
                  ? 'Kembalikan ke Draf'
                  : 'Tandai Siap Dijadwalkan'}
              </span>
            </button>
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#DC2626]"
          >
            {actionError}
          </div>
        )}

        {/* Toolbar Soal: Manual + Template Word + Upload Word */}
        <div className="cbt-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-[#102A56]">Kelola Butir Soal</p>
            <p className="text-xs text-[#64748B]">
              Tambahkan soal satu per satu secara manual atau impor massal dari file Word (.docx).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-[#F4F7FC] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh Template Word (.docx)</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".docx"
              onChange={(e) => void handleWordFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-blue-100 whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Upload File Word (.docx)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setQModalOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Soal Manual</span>
            </button>
          </div>
        </div>

        {/* Daftar Butir Soal */}
        {packageQuestions.length === 0 ? (
          <div className="cbt-card px-6 py-12 text-center">
            <p className="text-sm font-bold text-[#102A56]">
              Belum ada butir soal dalam paket ini
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Klik &quot;Tambah Soal Manual&quot; atau unggah file Word (.docx) sesuai template untuk
              mengisi soal.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {packageQuestions.map((q) => (
              <article key={q.id} className="cbt-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#102A56] tabular-nums">
                      Soal #{q.orderIndex}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-[#2563EB]">
                      {q.type === 'PG' ? 'Pilihan Ganda' : 'Esai'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[#64748B] tabular-nums">
                      Bobot: {q.weight}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingQuestion(q);
                        setQModalOpen(true);
                      }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteQError(null);
                        setDeleteQTarget(q);
                      }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:border-red-200 hover:bg-red-50 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-3">
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[#172B4D]">
                    {q.prompt}
                  </p>

                  {q.imageDataUrl && (
                    <div className="inline-block rounded-xl border border-slate-200 bg-[#F4F7FC] p-2">
                      <img
                        src={q.imageDataUrl}
                        alt={`Gambar soal ${q.orderIndex}`}
                        className="max-h-56 rounded-lg object-contain"
                      />
                    </div>
                  )}

                  {q.type === 'PG' && q.options ? (
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                      {OPTION_KEYS.map((key) => {
                        const isKey = q.correctOption === key;
                        return (
                          <div
                            key={key}
                            className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                              isKey
                                ? 'border-emerald-300 bg-emerald-50/70 font-semibold text-emerald-950'
                                : 'border-slate-200 bg-[#F4F7FC]/60 text-[#172B4D]'
                            }`}
                          >
                            <span className="font-mono font-bold">{key}.</span>
                            <span className="flex-1">{q.options?.[key]}</span>
                            {isKey && (
                              <span className="shrink-0 font-semibold text-[#16A34A]">
                                (Kunci)
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-[#F4F7FC] px-3.5 py-2.5 text-xs text-[#172B4D]">
                      <span className="font-semibold text-[#102A56]">Kunci / Poin Utama: </span>
                      <span>{q.essayKey}</span>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <QuestionEditorModal
          open={qModalOpen}
          onClose={() => setQModalOpen(false)}
          editingQuestion={editingQuestion}
          onSave={handleSaveQuestion}
        />

        <WordImportPreviewModal
          open={importPreviewOpen}
          fileName={importFileName}
          initialQuestions={parsedQuestions}
          packageTitle={selectedPackage.title}
          onClose={() => setImportPreviewOpen(false)}
          onConfirmImport={handleConfirmWordImport}
        />

        <ConfirmDeleteModal
          open={deleteQTarget !== null}
          onClose={() => setDeleteQTarget(null)}
          onConfirm={handleDeleteQuestion}
          loading={deleteQLoading}
          error={deleteQError}
          title="Hapus Butir Soal"
          description={`Hapus Soal #${deleteQTarget?.orderIndex ?? ''} dari paket ini? Nomor urut soal lainnya akan disesuaikan otomatis.`}
        />
      </div>
    );
  }

  // PACKAGE LIST VIEW
  return (
    <div className="space-y-5">
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#DC2626]"
        >
          {actionError}
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul paket soal..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter mata pelajaran"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="ALL">Semua Mata Pelajaran</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadTemplate()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-[#172B4D] transition-colors hover:bg-[#F4F7FC] whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Unduh Template Word (.docx)</span>
          </button>

          <button
            type="button"
            onClick={openCreatePkg}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Buat Paket Soal</span>
          </button>
        </div>
      </div>

      <div className="cbt-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                <th className="px-5 py-3.5">Judul Paket Soal</th>
                <th className="px-5 py-3.5">Mata Pelajaran</th>
                <th className="px-5 py-3.5 text-right">Jumlah Soal</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPackages.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-sm text-[#64748B]">
                    Belum ada paket soal. Klik &quot;Buat Paket Soal&quot; untuk mulai menyusun soal.
                  </td>
                </tr>
              ) : (
                filteredPackages.map((pkg) => {
                  const subj = subjectMap.get(pkg.subjectId);
                  return (
                    <tr key={pkg.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => setSelectedPackageId(pkg.id)}
                          className="text-left font-semibold text-[#2563EB] hover:underline"
                        >
                          {pkg.title}
                        </button>
                        {pkg.isTemporary && (
                          <p className="text-xs text-[#64748B]">Paket uji coba Tahap 1</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-[#172B4D]">
                        {subj ? `${subj.code} · ${subj.name}` : '-'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-[#172B4D] tabular-nums">
                        {pkg.questionCount} soal
                      </td>
                      <td className="px-5 py-3.5">
                        {pkg.status === 'READY' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Siap Dijadwalkan</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>Draf</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedPackageId(pkg.id)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-blue-100 whitespace-nowrap"
                          >
                            <span>Kelola Soal</span>
                          </button>
                          <button
                            type="button"
                            disabled={togglingStatusId === pkg.id}
                            onClick={() => void handleToggleStatus(pkg)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#172B4D] transition-colors hover:bg-[#F4F7FC] whitespace-nowrap"
                          >
                            <span>
                              {pkg.status === 'READY' ? 'Set Draf' : 'Siap Dijadwalkan'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditPkg(pkg)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-[#172B4D] hover:bg-[#F4F7FC]"
                            aria-label="Edit paket soal"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeletePkgError(null);
                              setDeletePkgTarget(pkg);
                            }}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-[#DC2626] hover:border-red-200 hover:bg-red-50"
                            aria-label="Hapus paket soal"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

      {/* Modal Buat / Edit Paket Soal */}
      <Modal
        open={pkgModalOpen}
        onClose={() => setPkgModalOpen(false)}
        title={editingPkg ? 'Edit Paket Soal' : 'Buat Paket Soal Baru'}
        subtitle="Setelah paket dibuat, Anda dapat mengisi soal manual atau mengimpor dari Word (.docx)."
      >
        <form onSubmit={handleSavePkg} className="space-y-4">
          {pkgError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
              {pkgError}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="pkg-subject" className="block text-sm font-medium text-[#172B4D]">
              Mata Pelajaran
            </label>
            <select
              id="pkg-subject"
              required
              value={pkgSubjectId}
              onChange={(e) => setPkgSubjectId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pkg-title" className="block text-sm font-medium text-[#172B4D]">
              Judul Paket Soal
            </label>
            <input
              id="pkg-title"
              type="text"
              required
              value={pkgTitle}
              onChange={(e) => setPkgTitle(e.target.value)}
              placeholder="Contoh: Paket A — Penilaian Tengah Semester Genap"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setPkgModalOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pkgSubmitting}
              className="min-h-10 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              {pkgSubmitting
                ? 'Menyimpan...'
                : editingPkg
                  ? 'Simpan Perubahan'
                  : 'Buat & Kelola Soal'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={deletePkgTarget !== null}
        onClose={() => setDeletePkgTarget(null)}
        onConfirm={handleDeletePkg}
        loading={deletePkgLoading}
        error={deletePkgError}
        title="Hapus Paket Soal"
        description={`Apakah Anda yakin ingin menghapus paket soal "${deletePkgTarget?.title ?? ''}" beserta seluruh butir soal di dalamnya?`}
      />
    </div>
  );
}
