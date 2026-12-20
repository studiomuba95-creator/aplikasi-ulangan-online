import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { QuestionPayload } from '../../services/api';
import type { OptionKey, QuestionItem, QuestionType } from '../../types/cbt';
import { Modal } from '../common/Modal';

interface QuestionEditorModalProps {
  open: boolean;
  onClose: () => void;
  editingQuestion: QuestionItem | null;
  onSave: (payload: QuestionPayload) => Promise<void>;
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

export function QuestionEditorModal({
  open,
  onClose,
  editingQuestion,
  onSave,
}: QuestionEditorModalProps) {
  const [type, setType] = useState<QuestionType>('PG');
  const [weight, setWeight] = useState<number>(2);
  const [prompt, setPrompt] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [options, setOptions] = useState<Record<OptionKey, string>>({
    A: '',
    B: '',
    C: '',
    D: '',
    E: '',
  });
  const [correctOption, setCorrectOption] = useState<OptionKey>('A');
  const [essayKey, setEssayKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingQuestion) {
      setType(editingQuestion.type);
      setWeight(editingQuestion.weight);
      setPrompt(editingQuestion.prompt);
      setImageDataUrl(editingQuestion.imageDataUrl ?? null);
      setOptions(
        editingQuestion.options ?? {
          A: '',
          B: '',
          C: '',
          D: '',
          E: '',
        },
      );
      setCorrectOption(editingQuestion.correctOption ?? 'A');
      setEssayKey(editingQuestion.essayKey ?? '');
    } else {
      setType('PG');
      setWeight(2);
      setPrompt('');
      setImageDataUrl(null);
      setOptions({ A: '', B: '', C: '', D: '', E: '' });
      setCorrectOption('A');
      setEssayKey('');
    }
  }, [open, editingQuestion]);

  function handleTypeChange(nextType: QuestionType) {
    setType(nextType);
    if (!editingQuestion) {
      setWeight(nextType === 'PG' ? 2 : 10);
    }
  }

  function handleImageSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Ukuran gambar maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!prompt.trim()) {
      setError('Teks pertanyaan wajib diisi.');
      return;
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      setError('Bobot soal harus lebih besar dari 0.');
      return;
    }
    if (type === 'PG') {
      const missing = OPTION_KEYS.filter((k) => !options[k].trim());
      if (missing.length > 0) {
        setError(`Opsi ${missing.join(', ')} wajib diisi untuk soal Pilihan Ganda.`);
        return;
      }
    } else if (!essayKey.trim()) {
      setError('Poin utama kunci jawaban esai wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave({
        type,
        weight,
        prompt: prompt.trim(),
        imageDataUrl,
        ...(type === 'PG' ? { options, correctOption } : { essayKey: essayKey.trim() }),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan butir soal.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingQuestion ? 'Edit Butir Soal' : 'Tambah Soal Manual'}
      subtitle="Dukung soal Pilihan Ganda (A–E) maupun Esai dengan bobot dan kunci jawaban."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#172B4D]">Tipe Soal</label>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
              <button
                type="button"
                onClick={() => handleTypeChange('PG')}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  type === 'PG' ? 'bg-white text-[#102A56] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Pilihan Ganda (A–E)
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('ESAI')}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  type === 'ESAI' ? 'bg-white text-[#102A56] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Soal Esai
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="q-weight" className="block text-sm font-medium text-[#172B4D]">
              Bobot Poin Soal
            </label>
            <input
              id="q-weight"
              type="number"
              min={0.5}
              step={0.5}
              required
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm text-[#172B4D] tabular-nums focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="q-prompt" className="block text-sm font-medium text-[#172B4D]">
            Pertanyaan
          </label>
          <textarea
            id="q-prompt"
            rows={4}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Tuliskan teks pertanyaan soal di sini..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
          />
        </div>

        {/* Gambar Pendukung Opsional */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#172B4D]">Gambar Soal (Opsional)</span>
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#172B4D] hover:bg-[#F4F7FC]">
              <ImagePlus className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>{imageDataUrl ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                className="hidden"
              />
            </label>
          </div>
          {imageDataUrl && (
            <div className="relative inline-block overflow-hidden rounded-xl border border-slate-200 bg-[#F4F7FC] p-2">
              <img
                src={imageDataUrl}
                alt="Lampiran gambar soal"
                className="max-h-48 rounded-lg object-contain"
              />
              <button
                type="button"
                onClick={() => setImageDataUrl(null)}
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#DC2626] hover:underline"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus gambar</span>
              </button>
            </div>
          )}
        </div>

        {type === 'PG' ? (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#102A56]">Pilihan Jawaban (A–E)</span>
              <div className="flex items-center gap-2">
                <label htmlFor="q-correct" className="text-xs font-medium text-[#172B4D]">
                  Kunci Jawaban:
                </label>
                <select
                  id="q-correct"
                  value={correctOption}
                  onChange={(e) => setCorrectOption(e.target.value as OptionKey)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-bold text-[#102A56]"
                >
                  {OPTION_KEYS.map((k) => (
                    <option key={k} value={k}>
                      Opsi {k}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              {OPTION_KEYS.map((key) => (
                <div key={key} className="flex items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                      correctOption === key
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-slate-300 bg-white text-[#172B4D]'
                    }`}
                  >
                    {key}
                  </span>
                  <input
                    type="text"
                    required
                    value={options[key]}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        [key]: e.target.value,
                      }))
                    }
                    placeholder={`Isi teks pilihan ${key}...`}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-[#F4F7FC] p-4">
            <label htmlFor="q-essay-key" className="block text-sm font-medium text-[#172B4D]">
              Kunci / Poin Utama Jawaban Esai
            </label>
            <textarea
              id="q-essay-key"
              rows={3}
              required
              value={essayKey}
              onChange={(e) => setEssayKey(e.target.value)}
              placeholder="Tuliskan poin-poin jawaban benar sebagai acuan koreksi..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#172B4D] hover:bg-[#F4F7FC] whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-10 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            {submitting ? 'Menyimpan...' : editingQuestion ? 'Simpan Perubahan' : 'Tambahkan Soal'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
