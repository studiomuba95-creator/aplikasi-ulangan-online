import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { cbtApi } from '../../services/api';
import type { ExamSchedule, QuestionPackage, Subject } from '../../types/cbt';
import { ConfirmDeleteModal, Modal } from '../common/Modal';
import { useToast } from '../common/ToastProvider';

interface SubjectManagerProps {
  subjects: Subject[];
  packages: QuestionPackage[];
  exams: ExamSchedule[];
  onRefresh: () => Promise<void>;
}

export function SubjectManager({ subjects, packages, exams, onRefresh }: SubjectManagerProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [subjects, search]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setName('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(subject: Subject) {
    setEditing(subject);
    setCode(subject.code);
    setName(subject.name);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (editing) {
        await cbtApi.updateSubject(editing.id, { code, name });
        showToast({ tone: 'success', title: 'Mapel Diperbarui', description: `${code} — ${name} berhasil disimpan.` });
      } else {
        await cbtApi.createSubject({ code, name });
        showToast({ tone: 'success', title: 'Mapel Ditambahkan', description: `${code} — ${name} berhasil dibuat.` });
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan mata pelajaran.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      await cbtApi.deleteSubject(deleteTarget.id);
      await onRefresh();
      showToast({ tone: 'success', title: 'Mapel Dihapus', description: `${deleteTarget.name} telah dihapus.` });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus mata pelajaran.');
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="cbt-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode atau nama mapel..."
            className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-[#2563EB]/20 transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Mata Pelajaran</span>
        </button>
      </div>

      <div className="cbt-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                <th className="px-5 py-3.5">Kode</th>
                <th className="px-5 py-3.5">Nama Mata Pelajaran</th>
                <th className="px-5 py-3.5 text-right">Paket Soal</th>
                <th className="px-5 py-3.5 text-right">Jadwal Ujian</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubjects.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-sm text-[#64748B]">
                    {search
                      ? 'Tidak ada mata pelajaran yang sesuai dengan pencarian.'
                      : 'Belum ada mata pelajaran terdaftar.'}
                  </td>
                </tr>
              ) : (
                filteredSubjects.map((subject) => {
                  const pkgCount = packages.filter((p) => p.subjectId === subject.id).length;
                  const examCount = exams.filter((e) => e.subjectId === subject.id).length;
                  return (
                    <tr key={subject.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-[#102A56] tabular-nums">
                        {subject.code}
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-[#172B4D]">{subject.name}</td>
                      <td className="px-5 py-3.5 text-right font-mono text-[#64748B] tabular-nums">
                        {pkgCount}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-[#64748B] tabular-nums">
                        {examCount}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(subject)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(subject);
                            }}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#DC2626] transition-colors hover:border-red-200 hover:bg-red-50 whitespace-nowrap"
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
        subtitle="Kode dan nama mata pelajaran akan digunakan pada Bank Soal dan Jadwal Ujian."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="subject-code" className="block text-sm font-medium text-slate-800">
              Kode Mata Pelajaran
            </label>
            <input
              id="subject-code"
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Contoh: MAT-10 atau KJD-11"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="subject-name" className="block text-sm font-medium text-slate-800">
              Nama Mata Pelajaran
            </label>
            <input
              id="subject-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Matematika Wajib"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Mapel'}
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
        title="Hapus Mata Pelajaran"
        description={`Hapus mata pelajaran "${deleteTarget?.name ?? ''}"? Mata pelajaran yang masih terhubung dengan jadwal ujian tidak dapat dihapus.`}
      />
    </div>
  );
}
