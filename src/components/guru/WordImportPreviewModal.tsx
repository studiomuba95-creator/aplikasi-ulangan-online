import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import type { QuestionPayload } from '../../services/api';
import type { OptionKey, QuestionType } from '../../types/cbt';
import type { ParsedDocxQuestion } from '../../utils/docxTemplate';
import { validateParsedQuestion } from '../../utils/docxTemplate';
import { Modal } from '../common/Modal';

interface WordImportPreviewModalProps {
  open: boolean;
  fileName: string;
  initialQuestions: ParsedDocxQuestion[];
  packageTitle: string;
  onClose: () => void;
  onConfirmImport: (questions: QuestionPayload[]) => Promise<void>;
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

export function WordImportPreviewModal({
  open,
  fileName,
  initialQuestions,
  packageTitle,
  onClose,
  onConfirmImport,
}: WordImportPreviewModalProps) {
  const [items, setItems] = useState<ParsedDocxQuestion[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setItems(initialQuestions);
      setSubmitError(null);
      setSubmitting(false);
    }
  }, [open, initialQuestions]);

  function updateItem(tempId: string, patch: Partial<Omit<ParsedDocxQuestion, 'issues' | 'isValid'>>) {
    setItems((prev) =>
      prev.map((q) => {
        if (q.tempId !== tempId) return q;
        const merged = { ...q, ...patch };
        const validation = validateParsedQuestion(merged);
        return { ...merged, ...validation };
      }),
    );
  }

  function removeItem(tempId: string) {
    setItems((prev) => prev.filter((q) => q.tempId !== tempId));
  }

  const validCount = items.filter((q) => q.isValid).length;
  const invalidCount = items.length - validCount;

  async function handleSaveValid() {
    if (items.length === 0) {
      setSubmitError('Tidak ada soal tersisa untuk disimpan.');
      return;
    }
    if (invalidCount > 0) {
      setSubmitError(
        `Masih ada ${invalidCount} soal yang perlu diperbaiki atau dihapus sebelum masuk ke Bank Soal.`,
      );
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const payloads: QuestionPayload[] = items.map((q) => ({
        type: q.type,
        weight: q.weight,
        prompt: q.prompt.trim(),
        imageDataUrl: q.imageDataUrl,
        ...(q.type === 'PG'
          ? {
              options: q.options,
              correctOption: q.correctOption as OptionKey,
            }
          : {
              essayKey: q.essayKey.trim(),
            }),
      }));
      await onConfirmImport(payloads);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal menyimpan soal dari Word.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pratinjau & Validasi Impor Soal Word (.docx)"
      subtitle={`Berkas: ${fileName} · Target Paket: ${packageTitle}`}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-5">
        {/* Ringkasan Validasi */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="font-bold text-[#102A56] tabular-nums">
              Total Terbaca: {items.length} soal
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#16A34A] tabular-nums">
              <CheckCircle2 className="h-4 w-4" />
              <span>{validCount} Soal Valid</span>
            </span>
            {invalidCount > 0 && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 tabular-nums">
                <AlertTriangle className="h-4 w-4" />
                <span>{invalidCount} Perlu Diperbaiki</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B]">
            Perbaiki soal yang bertanda peringatan langsung di bawah sebelum menyimpan.
          </p>
        </div>

        {submitError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
            {submitError}
          </div>
        )}

        {/* Daftar Soal Hasil Ekstrak */}
        <div className="space-y-4">
          {items.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-center text-sm text-[#64748B]">
              Semua soal dihapus dari daftar pratinjau.
            </div>
          ) : (
            items.map((q, index) => (
              <div
                key={q.tempId}
                className={`rounded-xl border p-4 ${
                  q.isValid ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#102A56]">
                      Soal #{index + 1} ({q.sourceLabel})
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    {q.isValid ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-[#16A34A]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Valid</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Belum Lengkap</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={q.type}
                      onChange={(e) =>
                        updateItem(q.tempId, { type: e.target.value as QuestionType })
                      }
                      aria-label={`Tipe soal ${index + 1}`}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#172B4D]"
                    >
                      <option value="PG">Pilihan Ganda</option>
                      <option value="ESAI">Esai</option>
                    </select>
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-[#64748B]">Bobot:</span>
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={q.weight}
                        onChange={(e) => updateItem(q.tempId, { weight: Number(e.target.value) })}
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-[#172B4D] tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(q.tempId)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-[#DC2626] hover:bg-red-50"
                      title="Hapus soal ini dari impor"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>

                {/* Peringatan Validasi */}
                {!q.isValid && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <p className="font-semibold">Perhatian:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {q.issues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Pertanyaan & Gambar */}
                <div className="mt-3 space-y-2.5">
                  <textarea
                    rows={2}
                    value={q.prompt}
                    onChange={(e) => updateItem(q.tempId, { prompt: e.target.value })}
                    placeholder="Isi teks pertanyaan..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
                  />

                  {q.imageDataUrl && (
                    <div className="inline-block rounded-xl border border-slate-200 bg-[#F4F7FC] p-2">
                      <img
                        src={q.imageDataUrl}
                        alt={`Gambar soal ${index + 1}`}
                        className="max-h-36 rounded-lg object-contain"
                      />
                    </div>
                  )}

                  {q.type === 'PG' ? (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {OPTION_KEYS.map((key) => (
                          <div key={key} className="flex items-center gap-2">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                                q.correctOption === key
                                  ? 'border-[#16A34A] bg-[#16A34A] text-white'
                                  : 'border-slate-300 bg-[#F4F7FC] text-[#172B4D]'
                              }`}
                            >
                              {key}
                            </span>
                            <input
                              type="text"
                              value={q.options[key]}
                              onChange={(e) =>
                                updateItem(q.tempId, {
                                  options: { ...q.options, [key]: e.target.value },
                                })
                              }
                              placeholder={`Opsi ${key} (wajib diisi)`}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-[#172B4D] focus:outline-none ${
                                q.options[key].trim()
                                  ? 'border-slate-300 bg-white'
                                  : 'border-amber-400 bg-amber-50'
                              }`}
                            />
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <span className="text-xs font-medium text-[#172B4D]">Kunci Jawaban:</span>
                        <select
                          value={q.correctOption}
                          onChange={(e) =>
                            updateItem(q.tempId, { correctOption: e.target.value as OptionKey | '' })
                          }
                          className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-bold ${
                            q.correctOption
                              ? 'border-slate-300 bg-white text-[#102A56]'
                              : 'border-amber-400 bg-amber-50 text-amber-900'
                          }`}
                        >
                          <option value="">-- Pilih Kunci --</option>
                          {OPTION_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[#172B4D]">
                        Kunci / Poin Utama Jawaban Esai
                      </label>
                      <input
                        type="text"
                        value={q.essayKey}
                        onChange={(e) => updateItem(q.tempId, { essayKey: e.target.value })}
                        placeholder="Isi poin kunci jawaban esai..."
                        className={`w-full rounded-lg border px-3 py-1.5 text-xs text-[#172B4D] focus:outline-none ${
                          q.essayKey.trim()
                            ? 'border-slate-300 bg-white'
                            : 'border-amber-400 bg-amber-50'
                        }`}
                      />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={submitting || items.length === 0 || invalidCount > 0}
            onClick={() => void handleSaveValid()}
            className="min-h-10 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {submitting
              ? 'Menyimpan...'
              : `Simpan ${validCount} Soal ke Bank Soal`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
