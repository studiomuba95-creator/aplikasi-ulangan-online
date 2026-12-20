import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { cbtApi } from '../../services/api';
import type { SchoolClass, UserAccount } from '../../types/cbt';
import { ConfirmDeleteModal, Modal } from '../common/Modal';
import { useToast } from '../common/ToastProvider';

interface ClassManagerProps {
  classes: SchoolClass[];
  users: UserAccount[];
  onRefresh: () => Promise<void>;
}

export function ClassManager({ classes, users, onRefresh }: ClassManagerProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('X');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SchoolClass | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const studentCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    users.forEach((u) => {
      if (u.role === 'SISWA' && u.classId) {
        map.set(u.classId, (map.get(u.classId) ?? 0) + 1);
      }
    });
    return map;
  }, [users]);

  const filteredClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.gradeLevel.toLowerCase().includes(q) ||
        c.academicYear.toLowerCase().includes(q),
    );
  }, [classes, search]);

  function openCreate() {
    setEditing(null);
    setName('');
    setGradeLevel('X');
    setAcademicYear('2026/2027');
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(cls: SchoolClass) {
    setEditing(cls);
    setName(cls.name);
    setGradeLevel(cls.gradeLevel);
    setAcademicYear(cls.academicYear);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (editing) {
        await cbtApi.updateClass(editing.id, { name, gradeLevel, academicYear });
        showToast({ tone: 'success', title: 'Kelas Diperbarui', description: `Kelas ${name} berhasil disimpan.` });
      } else {
        await cbtApi.createClass({ name, gradeLevel, academicYear });
        showToast({ tone: 'success', title: 'Kelas Ditambahkan', description: `Kelas ${name} berhasil dibuat.` });
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data kelas.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      await cbtApi.deleteClass(deleteTarget.id);
      await onRefresh();
      showToast({ tone: 'success', title: 'Kelas Dihapus', description: `Kelas ${deleteTarget.name} telah dihapus.` });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus kelas.');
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
            placeholder="Cari nama kelas atau tingkat..."
            className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-[#2563EB]/20 transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Kelas</span>
        </button>
      </div>

      <div className="cbt-card overflow-hidden">
        {/* Tampilan Kartu Mobile */}
        <div className="divide-y divide-slate-100 md:hidden">
          {filteredClasses.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[#64748B]">
              {search
                ? 'Tidak ada kelas yang sesuai dengan kata kunci pencarian.'
                : 'Belum ada data kelas. Klik "Tambah Kelas" untuk memulai.'}
            </div>
          ) : (
            filteredClasses.map((cls) => {
              const count = studentCountByClass.get(cls.id) ?? 0;
              return (
                <div key={cls.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#102A56]">{cls.name}</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Kelas {cls.gradeLevel} · TA {cls.academicYear}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-mono text-xs font-semibold text-[#2563EB] tabular-nums">
                      <Users className="h-3.5 w-3.5" />
                      <span>{count}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(cls)}
                      className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(cls);
                      }}
                      className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:border-red-200 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Tampilan Tabel Desktop */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                <th className="px-5 py-3.5">Nama Kelas</th>
                <th className="px-5 py-3.5">Tingkat</th>
                <th className="px-5 py-3.5">Tahun Ajaran</th>
                <th className="px-5 py-3.5 text-right">Siswa Terdaftar</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredClasses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-sm text-[#64748B]">
                    {search
                      ? 'Tidak ada kelas yang sesuai dengan kata kunci pencarian.'
                      : 'Belum ada data kelas. Klik "Tambah Kelas" untuk memulai.'}
                  </td>
                </tr>
              ) : (
                filteredClasses.map((cls) => {
                  const count = studentCountByClass.get(cls.id) ?? 0;
                  return (
                    <tr key={cls.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                      <td className="px-5 py-3.5 font-semibold text-[#172B4D]">{cls.name}</td>
                      <td className="px-5 py-3.5 text-[#64748B]">Kelas {cls.gradeLevel}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-[#64748B] tabular-nums">
                        {cls.academicYear}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-[#172B4D] tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-[#2563EB]" />
                          <span className="font-semibold">{count}</span>
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(cls)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(cls);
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
        title={editing ? 'Edit Data Kelas' : 'Tambah Kelas Baru'}
        subtitle="Kelola daftar rombongan belajar yang dapat dipilih oleh siswa dan jadwal ujian."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="class-name" className="block text-sm font-medium text-slate-800">
              Nama Kelas
            </label>
            <input
              id="class-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: VI-A, VIII-B, X-IPA-1, atau XI-TKJ-2"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="class-grade" className="block text-sm font-medium text-slate-800">
                Tingkat (I – XII)
              </label>
              <select
                id="class-grade"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <optgroup label="SD / MI (Kelas I – VI)">
                  <option value="I">Kelas I</option>
                  <option value="II">Kelas II</option>
                  <option value="III">Kelas III</option>
                  <option value="IV">Kelas IV</option>
                  <option value="V">Kelas V</option>
                  <option value="VI">Kelas VI</option>
                </optgroup>
                <optgroup label="SMP / MTs (Kelas VII – IX)">
                  <option value="VII">Kelas VII</option>
                  <option value="VIII">Kelas VIII</option>
                  <option value="IX">Kelas IX</option>
                </optgroup>
                <optgroup label="SMA / SMK / MA (Kelas X – XII)">
                  <option value="X">Kelas X</option>
                  <option value="XI">Kelas XI</option>
                  <option value="XII">Kelas XII</option>
                </optgroup>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="class-year" className="block text-sm font-medium text-slate-800">
                Tahun Ajaran
              </label>
              <input
                id="class-year"
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026/2027"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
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
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Kelas'}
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
        title="Hapus Data Kelas"
        description={`Apakah Anda yakin ingin menghapus kelas "${deleteTarget?.name ?? ''}"? Kelas yang masih memiliki siswa terdaftar tidak dapat dihapus sebelum siswa dipindahkan.`}
      />
    </div>
  );
}
