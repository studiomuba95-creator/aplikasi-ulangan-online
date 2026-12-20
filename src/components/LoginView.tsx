import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { cbtApi } from '../services/api';
import type { BootstrapPayload } from '../types/cbt';
import { BrandLogo } from './common/BrandLogo';

interface LoginViewProps {
  onAuthenticated: (sessionToken: string, bootstrap: BootstrapPayload) => void;
}

const LOGIN_HERO_IMAGE = '/src/assets/images/login_cbt_editorial_1797412950481.jpg';

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
  const [imageError, setImageError] = useState(false);

  function validateInputs(): boolean {
    const nextErrors: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) {
      nextErrors.identifier = 'Masukkan Nomor Induk (NIS/NIP) atau email jika terdaftar.';
    }
    if (!password) {
      nextErrors.password = 'Kata sandi wajib diisi.';
    } else if (password.length < 4) {
      nextErrors.password = 'Kata sandi minimal 4 karakter.';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleStandardLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validateInputs()) return;

    setLoading(true);
    try {
      const res = await cbtApi.login(identifier.trim(), password);
      onAuthenticated(res.sessionToken, res.bootstrap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F7FC] lg:grid lg:grid-cols-12 lg:items-stretch">
      {/* Kolom Kiri Desktop: Identitas Institusi & Keunggulan Platform */}
      <aside className="relative hidden overflow-hidden bg-[#102A56] lg:col-span-6 lg:flex lg:flex-col lg:justify-between xl:col-span-7">
        {!imageError ? (
          <img
            src={LOGIN_HERO_IMAGE}
            alt="Suasana ruang ujian berbasis komputer CendekiaCBT"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B1F44]/95 via-[#102A56]/90 to-[#1D4ED8]/80" />

        <div className="relative z-10 px-10 pt-10 xl:px-14 xl:pt-12">
          <BrandLogo variant="dark" />
        </div>

        <div className="relative z-10 space-y-8 px-10 py-8 text-white xl:px-14">
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-wider text-[#38BDF8]">
              Platform Evaluasi Akademik Sekolah
            </p>
            <h2 className="max-w-xl text-3xl font-bold leading-tight tracking-tight text-balance xl:text-[2.65rem]">
              Ujian Sekolah Digital yang Tertib, Terukur, dan Tepercaya
            </h2>
            <p className="max-w-lg text-sm leading-relaxed text-slate-200 xl:text-base">
              Kelola jadwal ujian, bank soal Word, pengawasan kamera peserta, serta rekap nilai
              otomatis dalam satu sistem terpadu untuk Administrator, Guru, dan Siswa.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 border-t border-white/15 pt-7 sm:grid-cols-3">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#38BDF8]">01. Ruang Ujian Terkunci</p>
              <p className="text-xs leading-relaxed text-slate-200">
                Token unik per jadwal, kamera pengawas aktif, dan deteksi perpindahan tab otomatis.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#38BDF8]">02. Koreksi &amp; Rekap Cepat</p>
              <p className="text-xs leading-relaxed text-slate-200">
                Impor soal dari Word, hitung nilai Pilihan Ganda otomatis, dan unduh CSV atau PDF.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#38BDF8]">03. Akses HP &amp; Komputer</p>
              <p className="text-xs leading-relaxed text-slate-200">
                Antarmuka responsif dan ringan digunakan dari komputer lab sekolah maupun ponsel.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 border-t border-white/10 px-10 py-5 text-xs text-slate-300 xl:px-14">
          CendekiaCBT · Portal Ujian Online Berbasis Komputer
        </div>
      </aside>

      {/* Kolom Kanan (Desktop) / Tampilan Utama Mobile */}
      <main className="flex min-h-screen flex-col justify-between px-4 py-6 sm:px-8 sm:py-10 lg:col-span-6 lg:justify-center lg:px-12 xl:col-span-5 xl:px-16">
        {/* Header Mobile Ringkas */}
        <div className="mx-auto w-full max-w-md lg:hidden">
          <div className="relative overflow-hidden rounded-2xl bg-[#102A56] px-5 py-5 text-white shadow-sm">
            {!imageError ? (
              <img
                src={LOGIN_HERO_IMAGE}
                alt="Ilustrasi portal ujian CendekiaCBT"
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="absolute inset-0 h-full w-full object-cover opacity-20"
              />
            ) : null}
            <div className="relative z-10 space-y-3">
              <BrandLogo variant="dark" />
              <div className="space-y-1 pt-1">
                <h2 className="text-lg font-bold leading-snug text-balance">
                  Portal Ujian Online Sekolah
                </h2>
                <p className="text-xs text-slate-200">
                  Administrator · Guru Pengajar · Peserta Ujian
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Kartu Login Utama */}
        <div className="mx-auto my-auto w-full max-w-md py-6 lg:py-0">
          <div className="cbt-card cbt-animate-in space-y-6 p-6 sm:p-8">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-[#102A56]">
                Masuk ke Akun Anda
              </h1>
              <p className="text-sm leading-relaxed text-[#64748B]">
                Gunakan Nomor Induk (NIS/NIP) atau email terdaftar untuk mengakses ruang ujian dan
                manajemen akademik.
              </p>
            </div>

            <form noValidate onSubmit={handleStandardLogin} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-[#DC2626]"
                >
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="identifier" className="block text-sm font-semibold text-[#172B4D]">
                  Nomor Induk (NIS / NIP) atau Email
                </label>
                <div className="relative">
                  <User
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (fieldErrors.identifier) {
                        setFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                      }
                    }}
                    placeholder="Contoh: 12345 atau 20261001"
                    className={`min-h-12 w-full rounded-xl border bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      fieldErrors.identifier
                        ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                        : 'border-slate-200 focus:border-[#2563EB] focus:ring-[#2563EB]/15'
                    }`}
                  />
                </div>
                {fieldErrors.identifier && (
                  <p className="text-xs font-medium text-[#DC2626]">{fieldErrors.identifier}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="block text-sm font-semibold text-[#172B4D]">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    placeholder="Masukkan kata sandi"
                    className={`min-h-12 w-full rounded-xl border bg-white py-2.5 pl-10 pr-12 text-sm text-[#172B4D] placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      fieldErrors.password
                        ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                        : 'border-slate-200 focus:border-[#2563EB] focus:ring-[#2563EB]/15'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-[#64748B] transition-colors hover:text-[#172B4D]"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-xs font-medium text-[#DC2626]">{fieldErrors.password}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-[#2563EB]/25 transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:opacity-60 whitespace-nowrap"
              >
                {loading ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                ) : null}
                <span>{loading ? 'Memverifikasi Akun...' : 'Masuk ke Dashboard'}</span>
                {!loading && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            <div className="flex items-start gap-2.5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-[#64748B]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
              <p>
                Akses portal disesuaikan otomatis berdasarkan peran akun Anda. Hubungi Administrator
                sekolah apabila membutuhkan pemulihan kata sandi.
              </p>
            </div>
          </div>
        </div>

        {/* Footer Mobile & Desktop Ringkas */}
        <footer className="mx-auto w-full max-w-md pt-2 text-center text-xs text-[#64748B] lg:pt-6">
          <span>CendekiaCBT</span>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <span>Ujian Online Terpadu</span>
        </footer>
      </main>
    </div>
  );
}
