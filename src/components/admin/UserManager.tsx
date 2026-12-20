import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { cbtApi } from '../../services/api';
import type { SchoolClass, UserAccount, UserRole } from '../../types/cbt';
import { getRoleLabel } from '../../utils/cbt';
import {
  downloadUserTemplateXlsx,
  parseUserSpreadsheetFile,
  validateBulkUserRows,
  type ParsedBulkUserRow,
} from '../../utils/userImport';
import { ConfirmDeleteModal, Modal } from '../common/Modal';
import { useToast } from '../common/ToastProvider';

interface UserManagerProps {
  users: UserAccount[];
  classes: SchoolClass[];
  currentUserId: string;
  onRefresh: () => Promise<void>;
}

export function UserManager({ users, classes, currentUserId, onRefresh }: UserManagerProps) {
  const { showToast } = useToast();
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [search, setSearch] = useState('');

  // Track which user rows have password revealed
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedPwdId, setCopiedPwdId] = useState<string | null>(null);

  // Create / Edit single user modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserAccount | null>(null);
  const [role, setRole] = useState<UserRole>('SISWA');
  const [fullName, setFullName] = useState('');
  const [identityNumber, setIdentityNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [classId, setClassId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Bulk import Excel/CSV state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkRows, setBulkRows] = useState<ParsedBulkUserRow[]>([]);
  const [bulkParsing, setBulkParsing] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      const clsName = u.classId ? (classMap.get(u.classId) ?? '').toLowerCase() : '';
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.identityNumber.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        clsName.includes(q)
      );
    });
  }, [users, roleFilter, search, classMap]);

  function toggleRevealPassword(userId: string) {
    setRevealedIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  }

  async function handleCopyPassword(user: UserAccount) {
    if (!user.visiblePassword) return;
    try {
      await navigator.clipboard.writeText(user.visiblePassword);
      setCopiedPwdId(user.id);
      showToast({
        tone: 'success',
        title: 'Kata Sandi Disalin',
        description: `Kata sandi untuk ${user.fullName} berhasil disalin.`,
      });
      window.setTimeout(() => {
        setCopiedPwdId((prev) => (prev === user.id ? null : prev));
      }, 1800);
    } catch {
      showToast({ tone: 'error', title: 'Gagal menyalin kata sandi' });
    }
  }

  function openCreate() {
    setEditing(null);
    setRole('SISWA');
    setFullName('');
    setIdentityNumber('');
    setEmail('');
    setPassword('');
    setShowModalPassword(false);
    setClassId(classes[0]?.id ?? '');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(u: UserAccount) {
    setEditing(u);
    setRole(u.role);
    setFullName(u.fullName);
    setIdentityNumber(u.identityNumber);
    setEmail(u.email ?? '');
    setPassword('');
    setShowModalPassword(false);
    setClassId(u.classId ?? classes[0]?.id ?? '');
    setIsActive(u.isActive);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (role === 'SISWA' && !classId) {
      setFormError('Akun dengan peran Siswa wajib dihubungkan ke salah satu Kelas.');
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        await cbtApi.updateUser(editing.id, {
          role,
          identityNumber,
          email: email.trim(),
          fullName,
          password: password.trim() ? password : undefined,
          classId: role === 'SISWA' ? classId : null,
          isActive,
        });
        showToast({
          tone: 'success',
          title: 'Akun Diperbarui',
          description: `Akun ${fullName} berhasil disimpan.`,
        });
      } else {
        await cbtApi.createUser({
          role,
          identityNumber,
          email: email.trim(),
          fullName,
          password,
          classId: role === 'SISWA' ? classId : null,
          isActive,
        });
        showToast({
          tone: 'success',
          title: 'Akun Dibuat',
          description: `Akun ${fullName} berhasil ditambahkan.`,
        });
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan akun pengguna.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteLoading(true);
    try {
      await cbtApi.deleteUser(deleteTarget.id);
      await onRefresh();
      showToast({
        tone: 'success',
        title: 'Akun Dihapus',
        description: `Akun ${deleteTarget.fullName} telah dihapus.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus akun pengguna.');
    } finally {
      setDeleteLoading(false);
    }
  }

  function handleDownloadTemplate() {
    downloadUserTemplateXlsx(classes);
    showToast({
      tone: 'success',
      title: 'Template Diunduh',
      description: 'Silakan isi daftar Siswa/Guru di Excel lalu unggah kembali.',
    });
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBulkError(null);
    setBulkParsing(true);
    try {
      const parsed = await parseUserSpreadsheetFile(file, users, classes);
      setBulkRows(parsed);
      setBulkModalOpen(true);
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'Gagal Membaca File',
        description: err instanceof Error ? err.message : 'Pastikan format file .xlsx atau .csv valid.',
      });
    } finally {
      setBulkParsing(false);
    }
  }

  function updateBulkRow(tempId: string, patch: Partial<ParsedBulkUserRow>) {
    setBulkRows((prev) => {
      const updated = prev.map((r) => {
        if (r.tempId !== tempId) return r;
        const next = { ...r, ...patch };
        if (patch.role === 'GURU') {
          next.classId = null;
          next.classInput = '';
        } else if (patch.role === 'SISWA' && !next.classId && classes[0]) {
          next.classId = classes[0].id;
        }
        return next;
      });
      return validateBulkUserRows(updated, users, classes);
    });
  }

  function removeBulkRow(tempId: string) {
    setBulkRows((prev) => validateBulkUserRows(prev.filter((r) => r.tempId !== tempId), users, classes));
  }

  const validBulkRows = useMemo(() => bulkRows.filter((r) => r.errors.length === 0), [bulkRows]);
  const invalidBulkCount = bulkRows.length - validBulkRows.length;

  async function handleBulkImportSubmit() {
    setBulkError(null);
    if (validBulkRows.length === 0) {
      setBulkError('Tidak ada baris valid untuk diimpor. Perbaiki baris yang bermasalah terlebih dahulu.');
      return;
    }

    setBulkSubmitting(true);
    try {
      const payload = validBulkRows.map((r) => ({
        role: r.role,
        identityNumber: r.identityNumber,
        fullName: r.fullName,
        classId: r.role === 'SISWA' ? r.classId : null,
        className: r.classInput,
        password: r.password,
        email: r.email,
        isActive: r.isActive,
      }));
      const res = await cbtApi.bulkCreateUsers(payload);
      await onRefresh();
      setBulkModalOpen(false);
      setBulkRows([]);
      showToast({
        tone: 'success',
        title: `${res.count} Akun Berhasil Diimpor`,
        description: 'Seluruh akun Siswa dan Guru baru kini aktif dan siap digunakan.',
      });
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Gagal mengimpor akun massal.');
    } finally {
      setBulkSubmitting(false);
    }
  }

  const filterTabs: Array<{ id: 'ALL' | UserRole; label: string }> = [
    { id: 'ALL', label: `Semua (${users.length})` },
    { id: 'ADMIN', label: `Admin (${users.filter((u) => u.role === 'ADMIN').length})` },
    { id: 'GURU', label: `Guru (${users.filter((u) => u.role === 'GURU').length})` },
    { id: 'SISWA', label: `Siswa (${users.filter((u) => u.role === 'SISWA').length})` },
  ];

  function renderPasswordCell(u: UserAccount) {
    if (u.role === 'ADMIN') {
      return (
        <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-[#64748B]">
          Terproteksi
        </span>
      );
    }

    const visiblePwd = u.visiblePassword;
    if (!visiblePwd) {
      return (
        <span className="text-xs italic text-[#64748B]">Edit untuk setel ulang</span>
      );
    }

    const revealed = Boolean(revealedIds[u.id]);
    const copied = copiedPwdId === u.id;

    return (
      <div className="inline-flex items-center gap-1.5">
        <span className="min-w-[84px] rounded-lg border border-slate-200 bg-[#F4F7FC] px-2.5 py-1 font-mono text-xs font-semibold text-[#102A56]">
          {revealed ? visiblePwd : '••••••••'}
        </span>
        <button
          type="button"
          onClick={() => toggleRevealPassword(u.id)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#64748B] transition-colors hover:bg-slate-50 hover:text-[#102A56]"
          title={revealed ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
          aria-label={revealed ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
        >
          {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void handleCopyPassword(u)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#64748B] transition-colors hover:bg-slate-50 hover:text-[#2563EB]"
          title="Salin kata sandi"
          aria-label="Salin kata sandi"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Hidden spreadsheet input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => void handleFileSelected(e)}
        className="hidden"
      />

      {/* Toolbar: Filters + Search + Action Buttons */}
      <div className="cbt-card space-y-3 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-[#F4F7FC] p-1">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  roleFilter === tab.id
                    ? 'bg-white text-[#102A56] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full xl:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIS/NIP, kelas..."
              className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3">
          <p className="text-xs text-[#64748B]">
            Email tidak wajib diisi. Admin dapat melihat kata sandi Guru &amp; Siswa serta membuat banyak akun sekaligus melalui Excel.
          </p>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex min-h-10 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-[#2563EB]" />
              <span>Unduh Template (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={bulkParsing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#16A34A] transition-colors hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              <span>{bulkParsing ? 'Membaca File...' : 'Upload Akun Massal'}</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-10 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-[#2563EB]/20 transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Akun</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Card List (< md) */}
      <div className="space-y-3 md:hidden">
        {filteredUsers.length === 0 ? (
          <div className="cbt-card px-5 py-10 text-center text-sm text-[#64748B]">
            Tidak ada akun pengguna yang sesuai dengan filter saat ini.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const className = u.classId ? classMap.get(u.classId) : null;
            const isSelf = u.id === currentUserId;
            return (
              <div key={u.id} className="cbt-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#102A56]">{u.fullName}</p>
                    <p className="mt-0.5 font-mono text-xs text-[#64748B]">
                      {u.role === 'SISWA' ? 'NIS' : 'NIP/Kode'}: {u.identityNumber}
                    </p>
                    {u.email ? (
                      <p className="mt-0.5 truncate text-xs text-[#64748B]">{u.email}</p>
                    ) : null}
                  </div>
                  {u.isActive ? (
                    <span className="inline-flex shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#16A34A]">
                      Aktif
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#64748B]">
                      Nonaktif
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-lg bg-blue-50 px-2.5 py-1 font-semibold text-[#2563EB]">
                    {getRoleLabel(u.role)}
                  </span>
                  {u.role === 'SISWA' && (
                    <span className="rounded-lg bg-[#F4F7FC] px-2.5 py-1 font-semibold text-[#102A56]">
                      Kelas: {className ?? 'Belum ada kelas'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#64748B]">Sandi:</span>
                    {renderPasswordCell(u)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(u);
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50 disabled:opacity-40"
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
                <th className="px-5 py-3.5">Nama Lengkap</th>
                <th className="px-5 py-3.5">Nomor Induk</th>
                <th className="px-5 py-3.5">Peran &amp; Kelas</th>
                <th className="px-5 py-3.5">Kata Sandi</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm text-[#64748B]">
                    Tidak ada akun pengguna yang sesuai dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const className = u.classId ? classMap.get(u.classId) : null;
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="transition-colors hover:bg-[#F4F7FC]/60">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#172B4D]">{u.fullName}</p>
                        {u.email ? (
                          <p className="text-xs text-[#64748B]">{u.email}</p>
                        ) : (
                          <p className="text-xs text-slate-400">Tanpa email</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-medium text-[#172B4D] tabular-nums">
                        {u.identityNumber}
                      </td>
                      <td className="px-5 py-3.5 text-sm text-[#172B4D]">
                        <span>{getRoleLabel(u.role)}</span>
                        {u.role === 'SISWA' && (
                          <>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-semibold text-[#102A56]">
                              {className ?? 'Belum ada kelas'}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="px-5 py-3.5">{renderPasswordCell(u)}</td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        {u.isActive ? (
                          <span className="inline-flex rounded-lg bg-emerald-50 px-2.5 py-1 text-[#16A34A]">
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-[#64748B]">
                            Nonaktif
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(u);
                            }}
                            title={
                              isSelf
                                ? 'Akun yang sedang login tidak dapat dihapus'
                                : 'Hapus akun pengguna'
                            }
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#DC2626] transition-colors hover:border-red-200 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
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

      {/* Add / Edit Single User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Akun Pengguna' : 'Tambah Akun Pengguna'}
        subtitle="Email tidak wajib diisi. Akun Siswa wajib dihubungkan ke kelas."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="user-role" className="block text-sm font-medium text-slate-800">
                Peran Pengguna
              </label>
              <select
                id="user-role"
                value={role}
                onChange={(e) => {
                  const nextRole = e.target.value as UserRole;
                  setRole(nextRole);
                  if (nextRole === 'SISWA' && !classId && classes[0]) {
                    setClassId(classes[0].id);
                  }
                }}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="SISWA">Siswa</option>
                <option value="GURU">Guru</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="user-identity" className="block text-sm font-medium text-slate-800">
                {role === 'SISWA' ? 'Nomor Induk Siswa (NIS)' : 'Nomor Induk (NIP / Kode)'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="user-identity"
                type="text"
                required
                value={identityNumber}
                onChange={(e) => setIdentityNumber(e.target.value)}
                placeholder={role === 'SISWA' ? 'Contoh: 20261015' : 'Contoh: 1988010103'}
                className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {role === 'SISWA' && (
            <div className="space-y-1.5">
              <label htmlFor="user-class" className="block text-sm font-medium text-slate-800">
                Kelas Siswa <span className="text-red-600">*</span>
              </label>
              {classes.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                  Belum ada data kelas. Tambahkan kelas terlebih dahulu di menu Kelola Kelas.
                </div>
              ) : (
                <select
                  id="user-class"
                  required
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                >
                  <option value="" disabled>
                    -- Pilih Kelas --
                  </option>
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} (Kelas {cls.gradeLevel} · {cls.academicYear})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="user-fullname" className="block text-sm font-medium text-slate-800">
              Nama Lengkap <span className="text-red-600">*</span>
            </label>
            <input
              id="user-fullname"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Ahmad Fauzi"
              className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="user-email" className="block text-sm font-medium text-slate-800">
              Email <span className="text-xs font-normal text-slate-500">(Opsional — tidak wajib)</span>
            </label>
            <input
              id="user-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Kosongkan jika tidak menggunakan email"
              className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="user-password" className="block text-sm font-medium text-slate-800">
              {editing ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi'}{' '}
              {!editing && <span className="text-red-600">*</span>}
            </label>
            <div className="relative">
              <input
                id="user-password"
                type={showModalPassword ? 'text' : 'password'}
                required={!editing}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  editing
                    ? editing.visiblePassword
                      ? `Saat ini: ${editing.visiblePassword} (isi untuk ubah)`
                      : 'Kosongkan jika tidak ingin mengubah kata sandi'
                    : 'Minimal 6 karakter'
                }
                className="min-h-10 w-full rounded-lg border border-slate-300 px-3.5 py-2 pr-10 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              <button
                type="button"
                onClick={() => setShowModalPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-slate-900"
                aria-label={showModalPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
              >
                {showModalPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-800">Status Akun Aktif</p>
              <p className="text-xs text-slate-500">
                Akun nonaktif tidak dapat masuk ke aplikasi ujian.
              </p>
            </div>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              aria-label="Aktifkan akun pengguna"
              className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-700"
            />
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
              disabled={submitting || (role === 'SISWA' && classes.length === 0)}
              className="min-h-10 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Buat Akun'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk User Import Preview & Validation Modal */}
      <Modal
        open={bulkModalOpen}
        onClose={() => !bulkSubmitting && setBulkModalOpen(false)}
        title="Pratinjau & Validasi Impor Akun Massal"
        subtitle="Periksa daftar akun Siswa dan Guru sebelum disimpan. Anda dapat mengedit langsung jika ada baris yang perlu disesuaikan."
        maxWidthClass="max-w-5xl"
      >
        <div className="space-y-4">
          {bulkError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-[#DC2626]">
              {bulkError}
            </div>
          )}

          {/* Summary Bar */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-[#F4F7FC] p-3">
              <FileSpreadsheet className="h-5 w-5 text-[#2563EB]" />
              <div>
                <p className="text-xs text-[#64748B]">Total Baris</p>
                <p className="font-mono text-lg font-bold text-[#102A56]">{bulkRows.length}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <CheckCircle2 className="h-5 w-5 text-[#16A34A]" />
              <div>
                <p className="text-xs text-emerald-800">Siap Diimpor</p>
                <p className="font-mono text-lg font-bold text-[#16A34A]">{validBulkRows.length}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <div>
                <p className="text-xs text-amber-800">Perlu Perbaikan</p>
                <p className="font-mono text-lg font-bold text-amber-700">{invalidBulkCount}</p>
              </div>
            </div>
          </div>

          <div className="max-h-[52vh] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-[#F4F7FC] font-semibold text-[#64748B]">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Peran</th>
                  <th className="px-3 py-2.5">NIS / NIP</th>
                  <th className="px-3 py-2.5">Nama Lengkap</th>
                  <th className="px-3 py-2.5">Kelas (Siswa)</th>
                  <th className="px-3 py-2.5">Kata Sandi</th>
                  <th className="px-3 py-2.5">Email (Opsional)</th>
                  <th className="px-3 py-2.5">Validasi</th>
                  <th className="px-3 py-2.5 text-right">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {bulkRows.map((row, idx) => {
                  const hasErr = row.errors.length > 0;
                  return (
                    <tr key={row.tempId} className={hasErr ? 'bg-red-50/40' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-2 font-mono text-[#64748B]">{idx + 1}</td>
                      <td className="px-3 py-2">
                        <select
                          value={row.role}
                          onChange={(e) =>
                            updateBulkRow(row.tempId, {
                              role: e.target.value as 'SISWA' | 'GURU',
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-[#102A56]"
                        >
                          <option value="SISWA">SISWA</option>
                          <option value="GURU">GURU</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={row.identityNumber}
                          onChange={(e) =>
                            updateBulkRow(row.tempId, { identityNumber: e.target.value })
                          }
                          className="w-28 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={row.fullName}
                          onChange={(e) => updateBulkRow(row.tempId, { fullName: e.target.value })}
                          className="w-40 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        {row.role === 'SISWA' ? (
                          <select
                            value={row.classId ?? ''}
                            onChange={(e) =>
                              updateBulkRow(row.tempId, {
                                classId: e.target.value || null,
                                classInput: classes.find((c) => c.id === e.target.value)?.name ?? '',
                              })
                            }
                            className="w-32 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">
                              {row.classInput ? `-- ${row.classInput} (?) --` : '-- Pilih Kelas --'}
                            </option>
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={row.password}
                          onChange={(e) => updateBulkRow(row.tempId, { password: e.target.value })}
                          className="w-24 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={row.email}
                          placeholder="Opsional"
                          onChange={(e) => updateBulkRow(row.tempId, { email: e.target.value })}
                          className="w-36 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        {hasErr ? (
                          <span className="text-[11px] font-medium text-[#DC2626]">
                            {row.errors.join(' ')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Valid</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => removeBulkRow(row.tempId)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-[#DC2626] hover:bg-red-50"
                          title="Hapus baris"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#64748B]">
              {invalidBulkCount > 0
                ? 'Hanya baris berstatus Valid yang akan diimpor, atau perbaiki baris bermasalah di atas.'
                : 'Seluruh baris telah valid dan siap disimpan ke database.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={() => setBulkModalOpen(false)}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={bulkSubmitting || validBulkRows.length === 0}
                onClick={() => void handleBulkImportSubmit()}
                className="min-h-10 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {bulkSubmitting
                  ? 'Mengimpor Akun...'
                  : `Impor ${validBulkRows.length} Akun Valid`}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleteLoading}
        error={deleteError}
        title="Hapus Akun Pengguna"
        description={`Apakah Anda yakin ingin menghapus akun "${deleteTarget?.fullName ?? ''}" (${deleteTarget?.identityNumber ?? ''})? Tindakan ini tidak dapat dibatalkan.`}
      />
    </div>
  );
}
