import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type {
  ActiveExamWorkspacePayload,
  BootstrapPayload,
  ComputedResultSummary,
  ExamSchedule,
  ExamSession,
  OptionKey,
  PackageStatus,
  QuestionItem,
  QuestionPackage,
  QuestionType,
  SchoolClass,
  StudentAnswerItem,
  StudentExamResult,
  StudentSafeQuestion,
  Subject,
  UserAccount,
  UserRole,
  ViolationType,
} from './src/types/cbt.ts';

interface StoredUser extends UserAccount {
  passwordHash: string;
  encryptedPassword?: string;
  demoPasswordHint?: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
}

interface CbtDatabase {
  classes: SchoolClass[];
  subjects: Subject[];
  users: StoredUser[];
  packages: QuestionPackage[];
  questions: QuestionItem[];
  exams: ExamSchedule[];
  results: StudentExamResult[];
  examSessions: ExamSession[];
  sessions: SessionRecord[];
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY,
);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BUNDLED_DATA_CANDIDATES = [
  path.resolve(__dirname, 'data', 'cbt-store.json'),
  path.resolve(__dirname, '..', 'data', 'cbt-store.json'),
  path.resolve(process.cwd(), 'data', 'cbt-store.json'),
];
const DATA_DIR = IS_SERVERLESS ? path.resolve('/tmp', 'cendekia-cbt') : path.resolve(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'cbt-store.json');
const KEY_FILE = path.join(DATA_DIR, '.cred-key');

function ensureWritableDataDir(): boolean {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

function getCredentialKey(): Buffer {
  const envKey = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (envKey && envKey.trim().length > 0) {
    return crypto.createHash('sha256').update(envKey.trim()).digest();
  }
  if (!IS_SERVERLESS && ensureWritableDataDir()) {
    try {
      if (fs.existsSync(KEY_FILE)) {
        const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(hex)) {
          return Buffer.from(hex, 'hex');
        }
      }
      const fresh = crypto.randomBytes(32);
      fs.writeFileSync(KEY_FILE, fresh.toString('hex'), { encoding: 'utf8', mode: 0o600 });
      return fresh;
    } catch {
      // Jatuh ke kunci memori bila filesystem bersifat read-only.
    }
  }
  return crypto.randomBytes(32);
}

function getSessionSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return crypto.createHash('sha256').update(envSecret.trim()).digest();
  }
  return crypto.randomBytes(32);
}

const CREDENTIAL_AES_KEY = getCredentialKey();
const SESSION_SIGNING_KEY = getSessionSecret();
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const revokedSessionTokens = new Set<string>();

function encryptVisiblePassword(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CREDENTIAL_AES_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptVisiblePassword(payload?: string): string | undefined {
  if (!payload) return undefined;
  const parts = payload.split(':');
  if (parts.length !== 3) return undefined;
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', CREDENTIAL_AES_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generateExamToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (let i = 0; i < 6; i += 1) {
    token += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return token;
}

function toPublicUser(user: StoredUser, includeVisiblePassword = false): UserAccount {
  const result: UserAccount = {
    id: user.id,
    role: user.role,
    identityNumber: user.identityNumber,
    email: user.email ?? '',
    fullName: user.fullName,
    classId: user.classId,
    isActive: user.isActive,
    isDemo: user.isDemo,
    createdAt: user.createdAt,
  };
  if (includeVisiblePassword && (user.role === 'GURU' || user.role === 'SISWA')) {
    result.visiblePassword = decryptVisiblePassword(user.encryptedPassword) ?? user.demoPasswordHint;
  }
  return result;
}

function buildInitialQuestions(createdIso: string): QuestionItem[] {
  return [
    // Matematika Wajib (pkg_mat_uts) - 4 PG + 1 Esai
    {
      id: 'q_mat_1',
      packageId: 'pkg_mat_uts',
      orderIndex: 1,
      type: 'PG',
      weight: 10,
      prompt: 'Nilai dari sin 30° + cos 60° adalah ...',
      options: {
        A: '0',
        B: '0,5',
        C: '1',
        D: '1,5',
        E: '2',
      },
      correctOption: 'C',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_mat_2',
      packageId: 'pkg_mat_uts',
      orderIndex: 2,
      type: 'PG',
      weight: 10,
      prompt: 'Himpunan penyelesaian dari persamaan 2x + 6 = 14 adalah ...',
      options: {
        A: '{2}',
        B: '{3}',
        C: '{4}',
        D: '{5}',
        E: '{6}',
      },
      correctOption: 'C',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_mat_3',
      packageId: 'pkg_mat_uts',
      orderIndex: 3,
      type: 'PG',
      weight: 10,
      prompt: 'Jika tan α = 3/4 dan α berada di kuadran I, maka nilai cos α adalah ...',
      options: {
        A: '3/5',
        B: '4/5',
        C: '5/4',
        D: '4/3',
        E: '5/3',
      },
      correctOption: 'B',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_mat_4',
      packageId: 'pkg_mat_uts',
      orderIndex: 4,
      type: 'PG',
      weight: 10,
      prompt: 'Gradien garis yang melalui titik (2, 3) dan (4, 9) adalah ...',
      options: {
        A: '2',
        B: '3',
        C: '4',
        D: '5',
        E: '6',
      },
      correctOption: 'B',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_mat_5',
      packageId: 'pkg_mat_uts',
      orderIndex: 5,
      type: 'ESAI',
      weight: 20,
      prompt:
        'Sebuah tangga sepanjang 6 meter disandarkan pada dinding dengan sudut elevasi 60° terhadap lantai. Tentukan tinggi ujung tangga pada dinding beserta langkah penyelesaiannya!',
      essayKey:
        'Gunakan sin 60° = tinggi / panjang tangga. Tinggi = 6 × (1/2 √3) = 3√3 meter (≈ 5,2 meter).',
      createdAt: createdIso,
      updatedAt: createdIso,
    },

    // Komputer & Jaringan Dasar (pkg_kjd_praktik) - 3 PG + 1 Esai
    {
      id: 'q_kjd_1',
      packageId: 'pkg_kjd_praktik',
      orderIndex: 1,
      type: 'PG',
      weight: 10,
      prompt: 'Topologi jaringan yang menggunakan satu perangkat pusat (switch/hub) untuk menghubungkan semua node disebut topologi ...',
      options: {
        A: 'Bus',
        B: 'Ring',
        C: 'Star',
        D: 'Mesh',
        E: 'Tree',
      },
      correctOption: 'C',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_kjd_2',
      packageId: 'pkg_kjd_praktik',
      orderIndex: 2,
      type: 'PG',
      weight: 10,
      prompt: 'Subnet mask default untuk IPv4 kelas C (/24) adalah ...',
      options: {
        A: '255.0.0.0',
        B: '255.255.0.0',
        C: '255.255.255.0',
        D: '255.255.255.128',
        E: '255.255.255.252',
      },
      correctOption: 'C',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_kjd_3',
      packageId: 'pkg_kjd_praktik',
      orderIndex: 3,
      type: 'PG',
      weight: 10,
      prompt: 'Perangkat jaringan yang bekerja pada Layer 3 model OSI untuk meneruskan paket antar jaringan berbeda adalah ...',
      options: {
        A: 'Repeater',
        B: 'Hub',
        C: 'Switch Unmanaged',
        D: 'Router',
        E: 'Access Point',
      },
      correctOption: 'D',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_kjd_4',
      packageId: 'pkg_kjd_praktik',
      orderIndex: 4,
      type: 'ESAI',
      weight: 20,
      prompt:
        'Jelaskan perbedaan utama antara kabel UTP tipe Straight-Through dan Cross-Over beserta contoh penggunaannya!',
      essayKey:
        'Straight-Through menghubungkan perangkat berbeda (PC ke Switch); Cross-Over menghubungkan perangkat sejenis (Switch ke Switch atau PC ke PC) bila tanpa Auto-MDIX.',
      createdAt: createdIso,
      updatedAt: createdIso,
    },

    // Fisika Dasar (pkg_fis_kinematika) - 3 PG + 1 Esai
    {
      id: 'q_fis_1',
      packageId: 'pkg_fis_kinematika',
      orderIndex: 1,
      type: 'PG',
      weight: 10,
      prompt: 'Satuan Internasional (SI) untuk besaran percepatan adalah ...',
      options: {
        A: 'm/s',
        B: 'm/s²',
        C: 'km/jam',
        D: 'N/m',
        E: 'kg·m/s',
      },
      correctOption: 'B',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_fis_2',
      packageId: 'pkg_fis_kinematika',
      orderIndex: 2,
      type: 'PG',
      weight: 10,
      prompt: 'Sebuah mobil bergerak lurus beraturan dengan kecepatan 20 m/s selama 15 detik. Jarak tempuh mobil adalah ...',
      options: {
        A: '150 m',
        B: '200 m',
        C: '250 m',
        D: '300 m',
        E: '350 m',
      },
      correctOption: 'D',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_fis_3',
      packageId: 'pkg_fis_kinematika',
      orderIndex: 3,
      type: 'PG',
      weight: 10,
      prompt: 'Hukum I Newton dikenal juga sebagai hukum ...',
      options: {
        A: 'Aksi-Reaksi',
        B: 'Kelembaman (Inersia)',
        C: 'Gravitasi Universal',
        D: 'Kekekalan Energi',
        E: 'Momentum Sudut',
      },
      correctOption: 'B',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_fis_4',
      packageId: 'pkg_fis_kinematika',
      orderIndex: 4,
      type: 'ESAI',
      weight: 20,
      prompt: 'Sebuah benda bermassa 4 kg didorong dengan gaya 24 N pada lantai licin. Hitunglah percepatan benda tersebut!',
      essayKey: 'Hukum II Newton: a = F / m = 24 N / 4 kg = 6 m/s².',
      createdAt: createdIso,
      updatedAt: createdIso,
    },

    // Bahasa Indonesia (pkg_bin_uh1) - 2 PG
    {
      id: 'q_bin_1',
      packageId: 'pkg_bin_uh1',
      orderIndex: 1,
      type: 'PG',
      weight: 5,
      prompt: 'Struktur utama teks eksposisi secara berurutan terdiri atas ...',
      options: {
        A: 'Orientasi – Komplikasi – Resolusi',
        B: 'Tesis – Argumentasi – Penegasan Ulang',
        C: 'Pernyataan Umum – Deretan Penjelas – Interpretasi',
        D: 'Abstraksi – Krisis – Reaksi – Koda',
        E: 'Identifikasi – Deskripsi Bagian – Simpulan',
      },
      correctOption: 'B',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
    {
      id: 'q_bin_2',
      packageId: 'pkg_bin_uh1',
      orderIndex: 2,
      type: 'PG',
      weight: 5,
      prompt: 'Kalimat yang menggunakan kata baku sesuai EYD V adalah ...',
      options: {
        A: 'Ia membeli obat di apotik dekat rumah.',
        B: 'Analisa data dilakukan secara bertahap.',
        C: 'Praktek laboratorium berjalan dengan tertib.',
        D: 'Jadwal ujian telah ditetapkan sesuai prosedur.',
        E: 'Aktifitas belajar dimulai pukul tujuh pagi.',
      },
      correctOption: 'D',
      createdAt: createdIso,
      updatedAt: createdIso,
    },
  ];
}

function buildInitialResults(nowMs: number): StudentExamResult[] {
  const isoAgo = (minutes: number) => new Date(nowMs - minutes * 60_000).toISOString();
  return [
    {
      id: 'res_mat_budi',
      examScheduleId: 'exm_mat_aktif',
      packageId: 'pkg_mat_uts',
      studentId: 'usr_siswa_demo',
      classId: 'cls_x_ipa_1',
      submittedAt: isoAgo(12),
      durationTakenMinutes: 48,
      isSimulated: true,
      answers: [
        { questionId: 'q_mat_1', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_mat_2', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_mat_3', type: 'PG', selectedOption: 'B' },
        { questionId: 'q_mat_4', type: 'PG', selectedOption: 'A' },
        {
          questionId: 'q_mat_5',
          type: 'ESAI',
          essayAnswer:
            'Diketahui panjang tangga = 6 m dan sudut 60 derajat. Tinggi dinding = 6 × sin 60° = 6 × 0,5√3 = 3√3 meter.',
          manualScore: 18,
        },
      ],
    },
    {
      id: 'res_mat_rizky',
      examScheduleId: 'exm_mat_aktif',
      packageId: 'pkg_mat_uts',
      studentId: 'usr_siswa_3',
      classId: 'cls_x_ipa_2',
      submittedAt: isoAgo(5),
      durationTakenMinutes: 54,
      isSimulated: true,
      answers: [
        { questionId: 'q_mat_1', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_mat_2', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_mat_3', type: 'PG', selectedOption: 'A' },
        { questionId: 'q_mat_4', type: 'PG', selectedOption: 'B' },
        {
          questionId: 'q_mat_5',
          type: 'ESAI',
          essayAnswer:
            'Sin 60° = depan / miring, maka tinggi = 6 × 1/2 √3 = 3√3 m.',
          manualScore: null, // Menunggu koreksi guru untuk demo
        },
      ],
    },
    {
      id: 'res_kjd_nadia',
      examScheduleId: 'exm_kjd_aktif',
      packageId: 'pkg_kjd_praktik',
      studentId: 'usr_siswa_2',
      classId: 'cls_xi_tkj_2',
      submittedAt: isoAgo(8),
      durationTakenMinutes: 39,
      isSimulated: true,
      answers: [
        { questionId: 'q_kjd_1', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_kjd_2', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_kjd_3', type: 'PG', selectedOption: 'D' },
        {
          questionId: 'q_kjd_4',
          type: 'ESAI',
          essayAnswer:
            'Kabel straight dipakai untuk perangkat berbeda seperti PC ke switch, sedangkan cross-over untuk perangkat sejenis misalnya switch ke switch.',
          manualScore: null, // Menunggu koreksi guru untuk demo
        },
      ],
    },
    {
      id: 'res_fis_budi',
      examScheduleId: 'exm_fis_selesai',
      packageId: 'pkg_fis_kinematika',
      studentId: 'usr_siswa_demo',
      classId: 'cls_x_ipa_1',
      submittedAt: isoAgo(46 * 60 + 5),
      durationTakenMinutes: 38,
      isSimulated: true,
      answers: [
        { questionId: 'q_fis_1', type: 'PG', selectedOption: 'B' },
        { questionId: 'q_fis_2', type: 'PG', selectedOption: 'D' },
        { questionId: 'q_fis_3', type: 'PG', selectedOption: 'B' },
        {
          questionId: 'q_fis_4',
          type: 'ESAI',
          essayAnswer: 'a = F / m = 24 / 4 = 6 m/s².',
          manualScore: 20,
        },
      ],
    },
    {
      id: 'res_fis_rizky',
      examScheduleId: 'exm_fis_selesai',
      packageId: 'pkg_fis_kinematika',
      studentId: 'usr_siswa_3',
      classId: 'cls_x_ipa_2',
      submittedAt: isoAgo(46 * 60 + 10),
      durationTakenMinutes: 41,
      isSimulated: true,
      answers: [
        { questionId: 'q_fis_1', type: 'PG', selectedOption: 'B' },
        { questionId: 'q_fis_2', type: 'PG', selectedOption: 'C' },
        { questionId: 'q_fis_3', type: 'PG', selectedOption: 'B' },
        {
          questionId: 'q_fis_4',
          type: 'ESAI',
          essayAnswer: 'Percepatan = 24 dibagi 4 sama dengan 6.',
          manualScore: 17,
        },
      ],
    },
  ];
}

function syncPackageCounts(database: CbtDatabase): void {
  const countMap = new Map<string, number>();
  for (const q of database.questions) {
    countMap.set(q.packageId, (countMap.get(q.packageId) ?? 0) + 1);
  }
  for (const pkg of database.packages) {
    pkg.questionCount = countMap.get(pkg.id) ?? 0;
    if (!pkg.status) {
      pkg.status = 'READY';
    }
  }
}

function buildInitialDatabase(): CbtDatabase {
  const now = Date.now();
  const iso = (offsetMinutes: number) => new Date(now + offsetMinutes * 60_000).toISOString();
  const created = new Date(now - 7 * 24 * 60 * 60_000).toISOString();

  const classes: SchoolClass[] = [
    { id: 'cls_x_ipa_1', name: 'X-IPA-1', gradeLevel: 'X', academicYear: '2026/2027', createdAt: created },
    { id: 'cls_x_ipa_2', name: 'X-IPA-2', gradeLevel: 'X', academicYear: '2026/2027', createdAt: created },
    { id: 'cls_xi_tkj_2', name: 'XI-TKJ-2', gradeLevel: 'XI', academicYear: '2026/2027', createdAt: created },
    { id: 'cls_xii_ips_1', name: 'XII-IPS-1', gradeLevel: 'XII', academicYear: '2026/2027', createdAt: created },
  ];

  const subjects: Subject[] = [
    { id: 'sub_mat', code: 'MAT-10', name: 'Matematika Wajib', createdAt: created },
    { id: 'sub_bin', code: 'BIN-10', name: 'Bahasa Indonesia', createdAt: created },
    { id: 'sub_kjd', code: 'KJD-11', name: 'Komputer & Jaringan Dasar', createdAt: created },
    { id: 'sub_fis', code: 'FIS-10', name: 'Fisika Dasar', createdAt: created },
  ];

  const users: StoredUser[] = [
    {
      id: 'usr_admin_demo',
      role: 'ADMIN',
      identityNumber: '12345',
      email: 'admin@cendekia.sch.id',
      fullName: 'Drs. Hendra Wijaya',
      classId: null,
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'admin:123',
      passwordHash: hashPassword('admin:123'),
      createdAt: created,
    },
    {
      id: 'usr_admin_demo_2',
      role: 'ADMIN',
      identityNumber: '99999',
      email: 'admin.demo@cendekia.sch.id',
      fullName: 'Administrator Demo',
      classId: null,
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'admin2026',
      passwordHash: hashPassword('admin2026'),
      createdAt: created,
    },
    {
      id: 'usr_guru_demo',
      role: 'GURU',
      identityNumber: '1985041201',
      email: 'siti.rahma@cendekia.sch.id',
      fullName: 'Siti Rahmawati, S.Pd.',
      classId: null,
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'guru123',
      passwordHash: hashPassword('guru123'),
      encryptedPassword: encryptVisiblePassword('guru123'),
      createdAt: created,
    },
    {
      id: 'usr_guru_2',
      role: 'GURU',
      identityNumber: '1989110302',
      email: 'agus.pratama@cendekia.sch.id',
      fullName: 'Agus Pratama, M.Kom.',
      classId: null,
      isActive: true,
      isDemo: false,
      passwordHash: hashPassword('guru123'),
      encryptedPassword: encryptVisiblePassword('guru123'),
      createdAt: created,
    },
    {
      id: 'usr_siswa_demo',
      role: 'SISWA',
      identityNumber: '20261001',
      email: 'budi.santoso@siswa.cendekia.sch.id',
      fullName: 'Budi Santoso',
      classId: 'cls_x_ipa_1',
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'siswa123',
      passwordHash: hashPassword('siswa123'),
      encryptedPassword: encryptVisiblePassword('siswa123'),
      createdAt: created,
    },
    {
      id: 'usr_siswa_2',
      role: 'SISWA',
      identityNumber: '20261108',
      email: 'nadia.putri@siswa.cendekia.sch.id',
      fullName: 'Nadia Putri',
      classId: 'cls_xi_tkj_2',
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'siswa123',
      passwordHash: hashPassword('siswa123'),
      encryptedPassword: encryptVisiblePassword('siswa123'),
      createdAt: created,
    },
    {
      id: 'usr_siswa_3',
      role: 'SISWA',
      identityNumber: '20261002',
      email: 'rizky.maulana@siswa.cendekia.sch.id',
      fullName: 'Rizky Maulana',
      classId: 'cls_x_ipa_2',
      isActive: true,
      isDemo: false,
      passwordHash: hashPassword('siswa123'),
      encryptedPassword: encryptVisiblePassword('siswa123'),
      createdAt: created,
    },
  ];

  const packages: QuestionPackage[] = [
    {
      id: 'pkg_mat_uts',
      title: 'Paket A — Trigonometri & Persamaan Linear',
      subjectId: 'sub_mat',
      teacherId: 'usr_guru_demo',
      questionCount: 5,
      status: 'READY',
      isTemporary: false,
      createdAt: created,
    },
    {
      id: 'pkg_bin_uh1',
      title: 'Paket B — Teks Eksposisi & Kebahasaan',
      subjectId: 'sub_bin',
      teacherId: 'usr_guru_demo',
      questionCount: 2,
      status: 'DRAFT',
      isTemporary: false,
      createdAt: created,
    },
    {
      id: 'pkg_kjd_praktik',
      title: 'Paket Uji Coba — Topologi & Subnetting IPv4',
      subjectId: 'sub_kjd',
      teacherId: 'usr_guru_2',
      questionCount: 4,
      status: 'READY',
      isTemporary: false,
      createdAt: created,
    },
    {
      id: 'pkg_fis_kinematika',
      title: 'Paket A — Gerak Lurus & Dinamika Partikel',
      subjectId: 'sub_fis',
      teacherId: 'usr_guru_demo',
      questionCount: 4,
      status: 'READY',
      isTemporary: false,
      createdAt: created,
    },
  ];

  const exams: ExamSchedule[] = [
    {
      id: 'exm_mat_aktif',
      title: 'Ulangan Harian 1: Matematika Wajib',
      subjectId: 'sub_mat',
      packageId: 'pkg_mat_uts',
      packageTitle: 'Paket A — Trigonometri & Persamaan Linear',
      classIds: ['cls_x_ipa_1', 'cls_x_ipa_2'],
      startAt: iso(-30),
      endAt: iso(150),
      durationMinutes: 90,
      minSubmitMinutes: 30,
      requireCamera: true,
      randomizeQuestionsAndOptions: true,
      showScoreToStudent: true,
      token: 'MAT9K4',
      createdBy: 'usr_admin_demo',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'exm_kjd_aktif',
      title: 'Evaluasi Tengah Semester: Jaringan Dasar',
      subjectId: 'sub_kjd',
      packageId: 'pkg_kjd_praktik',
      packageTitle: 'Paket Uji Coba — Topologi & Subnetting IPv4',
      classIds: ['cls_xi_tkj_2'],
      startAt: iso(-20),
      endAt: iso(160),
      durationMinutes: 60,
      minSubmitMinutes: 20,
      requireCamera: false,
      randomizeQuestionsAndOptions: true,
      showScoreToStudent: true,
      token: 'TKJ4R8',
      createdBy: 'usr_admin_demo',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'exm_bin_terjadwal',
      title: 'Penilaian Harian Bahasa Indonesia',
      subjectId: 'sub_bin',
      packageId: 'pkg_bin_uh1',
      packageTitle: 'Paket B — Teks Eksposisi & Kebahasaan',
      classIds: ['cls_x_ipa_1', 'cls_xi_tkj_2'],
      startAt: iso(24 * 60),
      endAt: iso(24 * 60 + 120),
      durationMinutes: 60,
      minSubmitMinutes: 15,
      requireCamera: false,
      randomizeQuestionsAndOptions: false,
      showScoreToStudent: true,
      token: 'BIN7M2',
      createdBy: 'usr_admin_demo',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'exm_fis_selesai',
      title: 'Kuis Diagnostik Fisika Dasar',
      subjectId: 'sub_fis',
      packageId: 'pkg_fis_kinematika',
      packageTitle: 'Paket A — Gerak Lurus & Dinamika Partikel',
      classIds: ['cls_x_ipa_1', 'cls_x_ipa_2'],
      startAt: iso(-48 * 60),
      endAt: iso(-46 * 60),
      durationMinutes: 45,
      minSubmitMinutes: 15,
      requireCamera: false,
      randomizeQuestionsAndOptions: true,
      showScoreToStudent: false,
      token: 'FIS3P9',
      createdBy: 'usr_admin_demo',
      createdAt: created,
      updatedAt: created,
    },
  ];

  const questions = buildInitialQuestions(created);
  const results = buildInitialResults(now);

  const database: CbtDatabase = {
    classes,
    subjects,
    users,
    packages,
    questions,
    exams,
    results,
    examSessions: [],
    sessions: [],
  };
  syncPackageCounts(database);
  return database;
}

function readInitialStoreFile(): string | null {
  try {
    if (fs.existsSync(DB_FILE)) {
      return fs.readFileSync(DB_FILE, 'utf8');
    }
  } catch {
    // Lanjut cek file seed bawaan.
  }
  for (const candidate of BUNDLED_DATA_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    } catch {
      // Abaikan kandidat yang tidak dapat dibaca.
    }
  }
  return null;
}

function writeDatabaseFile(database: CbtDatabase): void {
  if (!ensureWritableDataDir()) return;
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(database, null, 2), 'utf8');
  } catch {
    // Pada environment read-only, pertahankan state di memori agar API tetap merespons.
  }
}

function loadDatabase(): CbtDatabase {
  const raw = readInitialStoreFile();
  if (!raw) {
    const initial = buildInitialDatabase();
    writeDatabaseFile(initial);
    return initial;
  }
  let parsed: Partial<CbtDatabase>;
  try {
    parsed = JSON.parse(raw) as Partial<CbtDatabase>;
  } catch {
    const initial = buildInitialDatabase();
    writeDatabaseFile(initial);
    return initial;
  }
  const nowMs = Date.now();
  const created = new Date(nowMs - 7 * 24 * 60 * 60_000).toISOString();

  let mutated = false;
  const database: CbtDatabase = {
    classes: parsed.classes ?? [],
    subjects: parsed.subjects ?? [],
    users: (parsed.users ?? []).map((u) => {
      if (u.id === 'usr_admin_demo' && u.identityNumber === 'ADM-001') {
        mutated = true;
        return {
          ...u,
          identityNumber: '12345',
          passwordHash: hashPassword('admin:123'),
          demoPasswordHint: 'admin:123',
        };
      }
      if ((u.role === 'GURU' || u.role === 'SISWA') && !decryptVisiblePassword(u.encryptedPassword)) {
        const seedHint =
          u.demoPasswordHint ||
          (u.id.startsWith('usr_guru_') ? 'guru123' : u.id.startsWith('usr_siswa_') ? 'siswa123' : '');
        if (seedHint && verifyPassword(seedHint, u.passwordHash)) {
          mutated = true;
          return { ...u, encryptedPassword: encryptVisiblePassword(seedHint) };
        }
      }
      return u;
    }),
    packages: (parsed.packages ?? []).map((p) => {
      if (!p.status) {
        mutated = true;
        return { ...p, status: 'READY' as PackageStatus };
      }
      return p;
    }),
    questions: parsed.questions ?? [],
    exams: parsed.exams ?? [],
    results: parsed.results ?? [],
    examSessions: parsed.examSessions ?? [],
    sessions: parsed.sessions ?? [],
  };

  if (database.users.length === 0) {
    const initial = buildInitialDatabase();
    writeDatabaseFile(initial);
    return initial;
  }
  if (!database.users.some((u) => u.role === 'ADMIN' && u.isActive)) {
    const seedUsers = buildInitialDatabase().users;
    const seedAdmin = seedUsers.find((u) => u.id === 'usr_admin_demo');
    if (seedAdmin) {
      database.users.unshift(seedAdmin);
      mutated = true;
    }
  }
  if (
    !database.users.some(
      (u) => u.id === 'usr_admin_demo_2' || u.identityNumber.toLowerCase() === '99999',
    )
  ) {
    database.users.push({
      id: 'usr_admin_demo_2',
      role: 'ADMIN',
      identityNumber: '99999',
      email: 'admin.demo@cendekia.sch.id',
      fullName: 'Administrator Demo',
      classId: null,
      isActive: true,
      isDemo: true,
      demoPasswordHint: 'admin2026',
      passwordHash: hashPassword('admin2026'),
      createdAt: created,
    });
    mutated = true;
  }
  if (database.questions.length === 0) {
    database.questions = buildInitialQuestions(created);
    mutated = true;
  }
  if (database.results.length === 0) {
    database.results = buildInitialResults(nowMs);
    mutated = true;
  }
  syncPackageCounts(database);
  if (mutated) {
    writeDatabaseFile(database);
  }
  return database;
}

let db: CbtDatabase = loadDatabase();

function persistDatabase(): void {
  syncPackageCounts(db);
  writeDatabaseFile(db);
}

interface AuthedRequest extends express.Request {
  authUser?: StoredUser;
  authToken?: string;
}

function signSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
      jti: crypto.randomBytes(12).toString('hex'),
    }),
    'utf8',
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return `v1.${payload}.${signature}`;
}

function verifySignedSessionToken(token: string): string | null {
  if (revokedSessionTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!decoded.uid || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    return decoded.uid;
  } catch {
    return null;
  }
}

function authenticate(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (revokedSessionTokens.has(token)) {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const session = db.sessions.find((item) => item.token === token);
  const resolvedUserId = session?.userId ?? verifySignedSessionToken(token);
  if (!resolvedUserId) {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const user = db.users.find((item) => item.id === resolvedUserId && item.isActive);
  if (!user) {
    res.status(401).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
    return;
  }
  req.authUser = user;
  req.authToken = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Administrator.' });
    return;
  }
  next();
}

function requireTeacherOrAdmin(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction,
): void {
  if (!req.authUser || (req.authUser.role !== 'GURU' && req.authUser.role !== 'ADMIN')) {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Guru atau Administrator.' });
    return;
  }
  next();
}

function createSessionForUser(userId: string): string {
  const token = signSessionToken(userId);
  db.sessions.push({
    token,
    userId,
    createdAt: new Date().toISOString(),
  });
  if (db.sessions.length > 100) {
    db.sessions = db.sessions.slice(-100);
  }
  persistDatabase();
  return token;
}

function buildBootstrapForUser(user: StoredUser): BootstrapPayload {
  const serverTime = new Date().toISOString();
  if (user.role === 'ADMIN') {
    return {
      user: toPublicUser(user),
      classes: db.classes,
      subjects: db.subjects,
      users: db.users.map((u) => toPublicUser(u, true)),
      packages: db.packages,
      questions: db.questions,
      exams: db.exams,
      results: db.results,
      examSessions: db.examSessions,
      serverTime,
    };
  }

  if (user.role === 'GURU') {
    const studentUsers = db.users.filter((u) => u.role === 'SISWA').map((u) => toPublicUser(u, false));
    return {
      user: toPublicUser(user),
      classes: db.classes,
      subjects: db.subjects,
      users: studentUsers,
      packages: db.packages,
      questions: db.questions,
      exams: db.exams.map((exam) => ({
        ...exam,
        token: undefined,
      })),
      results: db.results,
      examSessions: db.examSessions,
      serverTime,
    };
  }

  const studentClass = db.classes.filter((cls) => cls.id === user.classId);
  const studentExams = db.exams
    .filter((exam) => Boolean(user.classId) && exam.classIds.includes(user.classId as string))
    .map((exam) => ({
      ...exam,
      token: undefined,
    }));
  const mySessions = db.examSessions.filter((s) => s.studentId === user.id);
  const myResults = db.results.filter((r) => r.studentId === user.id && !r.isSimulated);
  const studentScoreSummaries: Record<string, ComputedResultSummary> = {};
  for (const resItem of myResults) {
    const exam = studentExams.find((e) => e.id === resItem.examScheduleId);
    if (exam?.showScoreToStudent) {
      const pkgQuestions = db.questions.filter((q) => q.packageId === exam.packageId);
      studentScoreSummaries[resItem.examScheduleId] = computeServerResultSummary(
        resItem,
        pkgQuestions,
      );
    }
  }

  return {
    user: toPublicUser(user),
    classes: studentClass,
    subjects: db.subjects,
    users: [],
    packages: [],
    questions: [],
    exams: studentExams,
    results: myResults,
    examSessions: mySessions,
    studentScoreSummaries,
    serverTime,
  };
}

function shuffleItems<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function computeServerResultSummary(
  result: StudentExamResult,
  packageQuestions: QuestionItem[],
): ComputedResultSummary {
  const answerMap = new Map(result.answers.map((a) => [a.questionId, a]));

  let pgCorrectCount = 0;
  let pgTotalCount = 0;
  let pgEarnedPoints = 0;
  let pgMaxPoints = 0;

  let essayGradedCount = 0;
  let essayTotalCount = 0;
  let essayEarnedPoints = 0;
  let essayMaxPoints = 0;

  for (const q of packageQuestions) {
    const ans = answerMap.get(q.id);
    if (q.type === 'PG') {
      pgTotalCount += 1;
      pgMaxPoints += q.weight;
      if (ans?.selectedOption && q.correctOption && ans.selectedOption === q.correctOption) {
        pgCorrectCount += 1;
        pgEarnedPoints += q.weight;
      }
    } else {
      essayTotalCount += 1;
      essayMaxPoints += q.weight;
      if (typeof ans?.manualScore === 'number' && !Number.isNaN(ans.manualScore)) {
        essayGradedCount += 1;
        essayEarnedPoints += Math.max(0, Math.min(q.weight, ans.manualScore));
      }
    }
  }

  const totalEarnedPoints = Math.round((pgEarnedPoints + essayEarnedPoints) * 100) / 100;
  const totalMaxPoints = Math.round((pgMaxPoints + essayMaxPoints) * 100) / 100;
  const finalScore =
    totalMaxPoints > 0 ? Math.round((totalEarnedPoints / totalMaxPoints) * 1000) / 10 : 0;

  const gradingStatus =
    essayTotalCount > 0 && essayGradedCount < essayTotalCount ? 'MENUNGGU_KOREKSI' : 'DINILAI';

  return {
    pgCorrectCount,
    pgTotalCount,
    pgEarnedPoints,
    pgMaxPoints,
    essayGradedCount,
    essayTotalCount,
    essayEarnedPoints,
    essayMaxPoints,
    totalEarnedPoints,
    totalMaxPoints,
    finalScore,
    gradingStatus,
  };
}

function finalizeExamSession(
  session: ExamSession,
  exam: ExamSchedule,
  submittedAnswers: StudentAnswerItem[],
  nowMs: number,
): { session: ExamSession; result: StudentExamResult; summary: ComputedResultSummary } {
  const nowIso = new Date(nowMs).toISOString();
  const pkgQuestions = db.questions
    .filter((q) => q.packageId === exam.packageId)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const ansMap = new Map(submittedAnswers.map((a) => [a.questionId, a]));
  const normalizedAnswers: StudentAnswerItem[] = pkgQuestions.map((q) => {
    const ans = ansMap.get(q.id);
    if (q.type === 'PG') {
      return {
        questionId: q.id,
        type: 'PG',
        selectedOption: ans?.selectedOption ?? null,
      };
    }
    return {
      questionId: q.id,
      type: 'ESAI',
      essayAnswer: ans?.essayAnswer ?? '',
      manualScore: null,
    };
  });

  session.draftAnswers = normalizedAnswers;
  session.status = 'SELESAI';
  session.submittedAt = nowIso;
  session.updatedAt = nowIso;

  const startMs = Date.parse(session.startedAt);
  const durationTakenMinutes = Math.max(1, Math.round((nowMs - startMs) / 60_000));

  // Hapus hasil simulasi atau hasil lama untuk (studentId, examScheduleId) yang sama
  db.results = db.results.filter(
    (r) => !(r.studentId === session.studentId && r.examScheduleId === session.examScheduleId),
  );

  const result: StudentExamResult = {
    id: generateId('res'),
    examScheduleId: session.examScheduleId,
    packageId: session.packageId,
    studentId: session.studentId,
    classId: session.classId,
    submittedAt: nowIso,
    durationTakenMinutes,
    isSimulated: false,
    answers: normalizedAnswers,
  };

  db.results.unshift(result);
  persistDatabase();

  const summary = computeServerResultSummary(result, pkgQuestions);
  return { session, result, summary };
}

function buildWorkspacePayload(exam: ExamSchedule, session: ExamSession): ActiveExamWorkspacePayload {
  const pkgQuestionMap = new Map(
    db.questions.filter((q) => q.packageId === exam.packageId).map((q) => [q.id, q]),
  );

  const orderedQuestions: StudentSafeQuestion[] = session.questionOrder
    .map((qId, idx) => {
      const q = pkgQuestionMap.get(qId);
      if (!q) return null;
      const safe: StudentSafeQuestion = {
        id: q.id,
        orderIndex: idx + 1,
        type: q.type,
        weight: q.weight,
        prompt: q.prompt,
        imageDataUrl: q.imageDataUrl ?? null,
        options: q.options,
      };
      return safe;
    })
    .filter((item): item is StudentSafeQuestion => item !== null);

  const subject = db.subjects.find((s) => s.id === exam.subjectId) ?? null;

  return {
    exam: { ...exam, token: undefined },
    subject,
    session,
    questions: orderedQuestions,
    serverTime: new Date().toISOString(),
  };
}

function sanitizeQuestionInput(
  raw: Record<string, unknown>,
): { valid: true; data: Omit<QuestionItem, 'id' | 'packageId' | 'orderIndex' | 'createdAt' | 'updatedAt'> } | { valid: false; error: string } {
  const type = String(raw?.type ?? '').toUpperCase() as QuestionType;
  if (type !== 'PG' && type !== 'ESAI') {
    return { valid: false, error: 'Tipe soal harus PG atau ESAI.' };
  }
  const weightNum = Number(raw?.weight ?? (type === 'PG' ? 2 : 10));
  if (!Number.isFinite(weightNum) || weightNum <= 0) {
    return { valid: false, error: 'Bobot soal harus berupa angka lebih besar dari 0.' };
  }
  const prompt = String(raw?.prompt ?? '').trim();
  if (!prompt) {
    return { valid: false, error: 'Teks pertanyaan soal wajib diisi.' };
  }
  const imageDataUrl =
    typeof raw?.imageDataUrl === 'string' && raw.imageDataUrl.startsWith('data:image/')
      ? raw.imageDataUrl
      : null;

  if (type === 'PG') {
    const rawOptions = (raw?.options ?? {}) as Record<string, unknown>;
    const keys: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];
    const options = {} as Record<OptionKey, string>;
    for (const key of keys) {
      const val = String(rawOptions[key] ?? '').trim();
      if (!val) {
        return { valid: false, error: `Opsi ${key} pada soal Pilihan Ganda wajib diisi.` };
      }
      options[key] = val;
    }
    const correctOption = String(raw?.correctOption ?? '').trim().toUpperCase() as OptionKey;
    if (!keys.includes(correctOption)) {
      return { valid: false, error: 'Kunci jawaban Pilihan Ganda harus A, B, C, D, atau E.' };
    }
    return {
      valid: true,
      data: {
        type,
        weight: Math.round(weightNum * 100) / 100,
        prompt,
        imageDataUrl,
        options,
        correctOption,
      },
    };
  }

  const essayKey = String(raw?.essayKey ?? '').trim();
  if (!essayKey) {
    return { valid: false, error: 'Kunci / poin utama jawaban esai wajib diisi.' };
  }
  return {
    valid: true,
    data: {
      type,
      weight: Math.round(weightNum * 100) / 100,
      prompt,
      imageDataUrl,
      essayKey,
    },
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    const rawReq = req as express.Request & { _body?: boolean };
    if (
      rawReq.body &&
      typeof rawReq.body === 'object' &&
      !Buffer.isBuffer(rawReq.body) &&
      Object.keys(rawReq.body).length > 0 &&
      !rawReq._body
    ) {
      rawReq._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, runtime: IS_SERVERLESS ? 'serverless' : 'node' });
  });

  app.post('/api/auth/login', (req, res) => {
    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Nomor induk/email dan kata sandi wajib diisi.' });
      return;
    }

    const user = db.users.find(
      (u) =>
        u.isActive &&
        (u.identityNumber.toLowerCase() === identifier ||
          (Boolean(u.email?.trim()) && u.email.trim().toLowerCase() === identifier)),
    );

    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Nomor induk/email atau kata sandi tidak sesuai.' });
      return;
    }

    const sessionToken = createSessionForUser(user.id);
    res.json({
      sessionToken,
      bootstrap: buildBootstrapForUser(user),
    });
  });

  app.post('/api/auth/logout', authenticate, (req: AuthedRequest, res) => {
    if (req.authToken) {
      revokedSessionTokens.add(req.authToken);
    }
    db.sessions = db.sessions.filter((s) => s.token !== req.authToken);
    persistDatabase();
    res.json({ ok: true });
  });

  app.get('/api/bootstrap', authenticate, (req: AuthedRequest, res) => {
    res.json(buildBootstrapForUser(req.authUser as StoredUser));
  });

  // --- ADMIN: KELOLA KELAS ---
  app.post('/api/admin/classes', authenticate, requireAdmin, (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const gradeLevel = String(req.body?.gradeLevel ?? '').trim();
    const academicYear = String(req.body?.academicYear ?? '').trim() || '2026/2027';

    if (!name || !gradeLevel) {
      res.status(400).json({ error: 'Nama kelas dan tingkat kelas wajib diisi.' });
      return;
    }
    const duplicate = db.classes.some((c) => c.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      res.status(409).json({ error: `Kelas "${name}" sudah terdaftar.` });
      return;
    }

    const created: SchoolClass = {
      id: generateId('cls'),
      name,
      gradeLevel,
      academicYear,
      createdAt: new Date().toISOString(),
    };
    db.classes.push(created);
    persistDatabase();
    res.status(201).json({ item: created });
  });

  app.put('/api/admin/classes/:id', authenticate, requireAdmin, (req, res) => {
    const target = db.classes.find((c) => c.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    const gradeLevel = String(req.body?.gradeLevel ?? '').trim();
    const academicYear = String(req.body?.academicYear ?? '').trim() || target.academicYear;

    if (!name || !gradeLevel) {
      res.status(400).json({ error: 'Nama kelas dan tingkat kelas wajib diisi.' });
      return;
    }
    const duplicate = db.classes.some(
      (c) => c.id !== target.id && c.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({ error: `Kelas "${name}" sudah digunakan.` });
      return;
    }

    target.name = name;
    target.gradeLevel = gradeLevel;
    target.academicYear = academicYear;
    persistDatabase();
    res.json({ item: target });
  });

  app.delete('/api/admin/classes/:id', authenticate, requireAdmin, (req, res) => {
    const idx = db.classes.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }
    const assignedStudents = db.users.filter(
      (u) => u.role === 'SISWA' && u.classId === req.params.id,
    );
    if (assignedStudents.length > 0) {
      res.status(400).json({
        error: `Kelas masih memiliki ${assignedStudents.length} siswa terdaftar. Pindahkan atau ubah kelas siswa terlebih dahulu.`,
      });
      return;
    }

    db.classes.splice(idx, 1);
    db.exams.forEach((exam) => {
      exam.classIds = exam.classIds.filter((cid) => cid !== req.params.id);
    });
    persistDatabase();
    res.json({ ok: true });
  });

  // --- ADMIN: KELOLA MATA PELAJARAN ---
  app.post('/api/admin/subjects', authenticate, requireAdmin, (req, res) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const name = String(req.body?.name ?? '').trim();

    if (!code || !name) {
      res.status(400).json({ error: 'Kode dan nama mata pelajaran wajib diisi.' });
      return;
    }
    const duplicate = db.subjects.some(
      (s) => s.code.toLowerCase() === code.toLowerCase() || s.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({ error: 'Kode atau nama mata pelajaran sudah terdaftar.' });
      return;
    }

    const created: Subject = {
      id: generateId('sub'),
      code,
      name,
      createdAt: new Date().toISOString(),
    };
    db.subjects.push(created);
    persistDatabase();
    res.status(201).json({ item: created });
  });

  app.put('/api/admin/subjects/:id', authenticate, requireAdmin, (req, res) => {
    const target = db.subjects.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
      return;
    }
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const name = String(req.body?.name ?? '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'Kode dan nama mata pelajaran wajib diisi.' });
      return;
    }
    const duplicate = db.subjects.some(
      (s) =>
        s.id !== target.id &&
        (s.code.toLowerCase() === code.toLowerCase() || s.name.toLowerCase() === name.toLowerCase()),
    );
    if (duplicate) {
      res.status(409).json({ error: 'Kode atau nama mata pelajaran sudah digunakan.' });
      return;
    }

    target.code = code;
    target.name = name;
    persistDatabase();
    res.json({ item: target });
  });

  app.delete('/api/admin/subjects/:id', authenticate, requireAdmin, (req, res) => {
    const idx = db.subjects.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
      return;
    }
    const usedInExams = db.exams.some((e) => e.subjectId === req.params.id);
    if (usedInExams) {
      res.status(400).json({
        error: 'Mata pelajaran sedang digunakan pada jadwal ujian. Hapus jadwal terkait terlebih dahulu.',
      });
      return;
    }
    db.subjects.splice(idx, 1);
    const removedPkgIds = new Set(
      db.packages.filter((p) => p.subjectId === req.params.id).map((p) => p.id),
    );
    db.packages = db.packages.filter((p) => p.subjectId !== req.params.id);
    db.questions = db.questions.filter((q) => !removedPkgIds.has(q.packageId));
    persistDatabase();
    res.json({ ok: true });
  });

  // --- ADMIN: KELOLA AKUN PENGGUNA ---
  app.post('/api/admin/users', authenticate, requireAdmin, (req, res) => {
    const role = String(req.body?.role ?? '') as UserRole;
    const identityNumber = String(req.body?.identityNumber ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '').trim();
    const rawClassId = req.body?.classId ? String(req.body.classId).trim() : null;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true;

    if (!['ADMIN', 'GURU', 'SISWA'].includes(role)) {
      res.status(400).json({ error: 'Peran pengguna tidak valid.' });
      return;
    }
    if (!identityNumber || !fullName || password.length < 6) {
      res.status(400).json({
        error: 'Nama lengkap, nomor induk (NIS/NIP), dan kata sandi (minimal 6 karakter) wajib diisi.',
      });
      return;
    }

    let classId: string | null = null;
    if (role === 'SISWA') {
      if (!rawClassId || !db.classes.some((c) => c.id === rawClassId)) {
        res.status(400).json({ error: 'Akun Siswa wajib terhubung ke salah satu Kelas yang valid.' });
        return;
      }
      classId = rawClassId;
    }

    const duplicate = db.users.some(
      (u) =>
        u.identityNumber.toLowerCase() === identityNumber.toLowerCase() ||
        (email !== '' && u.email.trim().toLowerCase() === email),
    );
    if (duplicate) {
      res.status(409).json({
        error: email
          ? 'Nomor induk atau email sudah terdaftar pada akun lain.'
          : 'Nomor induk (NIS/NIP) sudah terdaftar pada akun lain.',
      });
      return;
    }

    const created: StoredUser = {
      id: generateId('usr'),
      role,
      identityNumber,
      email,
      fullName,
      classId,
      isActive,
      isDemo: false,
      passwordHash: hashPassword(password),
      encryptedPassword: role === 'ADMIN' ? undefined : encryptVisiblePassword(password),
      createdAt: new Date().toISOString(),
    };
    db.users.push(created);
    persistDatabase();
    res.status(201).json({ item: toPublicUser(created, true) });
  });

  app.post('/api/admin/users/bulk', authenticate, requireAdmin, (req, res) => {
    const rawUsers = Array.isArray(req.body?.users) ? req.body.users : [];
    if (rawUsers.length === 0) {
      res.status(400).json({ error: 'Tidak ada data akun yang dikirim untuk diimpor.' });
      return;
    }
    if (rawUsers.length > 500) {
      res.status(400).json({ error: 'Maksimal 500 akun dapat diimpor sekaligus.' });
      return;
    }

    const normalizeClassKey = (val: string) => val.toLowerCase().replace(/[\s_-]+/g, '');
    const classById = new Map(db.classes.map((c) => [c.id, c.id]));
    const classByName = new Map(db.classes.map((c) => [normalizeClassKey(c.name), c.id]));

    const existingIdentities = new Set(db.users.map((u) => u.identityNumber.toLowerCase()));
    const existingEmails = new Set(
      db.users.map((u) => u.email.trim().toLowerCase()).filter((e) => e !== ''),
    );

    const prepared: StoredUser[] = [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < rawUsers.length; i += 1) {
      const row = rawUsers[i] as Record<string, unknown>;
      const rowLabel = `Baris ${i + 1}`;
      const role = String(row?.role ?? '').trim().toUpperCase() as UserRole;
      const identityNumber = String(row?.identityNumber ?? '').trim();
      const fullName = String(row?.fullName ?? '').trim();
      const email = String(row?.email ?? '').trim().toLowerCase();
      const password = String(row?.password ?? '').trim();
      const rawClassId = row?.classId ? String(row.classId).trim() : '';
      const rawClassName = row?.className ? String(row.className).trim() : '';
      const isActive = row?.isActive !== undefined ? Boolean(row.isActive) : true;

      if (role !== 'SISWA' && role !== 'GURU') {
        res.status(400).json({ error: `${rowLabel}: Peran harus SISWA atau GURU.` });
        return;
      }
      if (!identityNumber || !fullName || password.length < 6) {
        res.status(400).json({
          error: `${rowLabel}: Nomor induk, nama lengkap, dan kata sandi (min. 6 karakter) wajib diisi.`,
        });
        return;
      }
      if (existingIdentities.has(identityNumber.toLowerCase())) {
        res.status(409).json({
          error: `${rowLabel}: Nomor induk "${identityNumber}" sudah terdaftar atau duplikat.`,
        });
        return;
      }
      if (email && existingEmails.has(email)) {
        res.status(409).json({
          error: `${rowLabel}: Email "${email}" sudah terdaftar atau duplikat.`,
        });
        return;
      }

      let resolvedClassId: string | null = null;
      if (role === 'SISWA') {
        if (rawClassId && classById.has(rawClassId)) {
          resolvedClassId = rawClassId;
        } else if (rawClassName) {
          resolvedClassId = classByName.get(normalizeClassKey(rawClassName)) ?? null;
        }
        if (!resolvedClassId) {
          res.status(400).json({
            error: `${rowLabel}: Kelas "${rawClassName || '-'}" tidak ditemukan pada daftar kelas.`,
          });
          return;
        }
      }

      existingIdentities.add(identityNumber.toLowerCase());
      if (email) existingEmails.add(email);

      prepared.push({
        id: generateId('usr'),
        role,
        identityNumber,
        email,
        fullName,
        classId: resolvedClassId,
        isActive,
        isDemo: false,
        passwordHash: hashPassword(password),
        encryptedPassword: encryptVisiblePassword(password),
        createdAt: nowIso,
      });
    }

    db.users.push(...prepared);
    persistDatabase();
    res.status(201).json({
      items: prepared.map((u) => toPublicUser(u, true)),
      count: prepared.length,
    });
  });

  app.put('/api/admin/users/:id', authenticate, requireAdmin, (req, res) => {
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }

    const role = String(req.body?.role ?? target.role) as UserRole;
    const identityNumber = String(req.body?.identityNumber ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '').trim();
    const rawClassId = req.body?.classId ? String(req.body.classId).trim() : null;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : target.isActive;

    if (!['ADMIN', 'GURU', 'SISWA'].includes(role)) {
      res.status(400).json({ error: 'Peran pengguna tidak valid.' });
      return;
    }
    if (!identityNumber || !fullName) {
      res.status(400).json({ error: 'Nama lengkap dan nomor induk (NIS/NIP) wajib diisi.' });
      return;
    }
    if (password && password.length < 6) {
      res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }

    let classId: string | null = null;
    if (role === 'SISWA') {
      if (!rawClassId || !db.classes.some((c) => c.id === rawClassId)) {
        res.status(400).json({ error: 'Akun Siswa wajib terhubung ke salah satu Kelas yang valid.' });
        return;
      }
      classId = rawClassId;
    }

    const duplicate = db.users.some(
      (u) =>
        u.id !== target.id &&
        (u.identityNumber.toLowerCase() === identityNumber.toLowerCase() ||
          (email !== '' && u.email.trim().toLowerCase() === email)),
    );
    if (duplicate) {
      res.status(409).json({
        error: email
          ? 'Nomor induk atau email sudah digunakan akun lain.'
          : 'Nomor induk (NIS/NIP) sudah digunakan akun lain.',
      });
      return;
    }

    target.role = role;
    target.identityNumber = identityNumber;
    target.email = email;
    target.fullName = fullName;
    target.classId = classId;
    target.isActive = isActive;
    if (password) {
      target.passwordHash = hashPassword(password);
      target.encryptedPassword = role === 'ADMIN' ? undefined : encryptVisiblePassword(password);
      if (role === 'ADMIN') {
        delete target.demoPasswordHint;
      } else if (target.demoPasswordHint !== undefined) {
        target.demoPasswordHint = password;
      }
    } else if (role === 'ADMIN') {
      target.encryptedPassword = undefined;
    }

    persistDatabase();
    res.json({ item: toPublicUser(target, true) });
  });

  app.put('/api/admin/settings/password', authenticate, requireAdmin, (req: AuthedRequest, res) => {
    const adminUser = req.authUser as StoredUser;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
      return;
    }
    if (!verifyPassword(currentPassword, adminUser.passwordHash)) {
      res.status(401).json({ error: 'Kata sandi Admin saat ini tidak sesuai.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'Kata sandi baru harus terdiri dari 6 sampai 128 karakter.' });
      return;
    }

    adminUser.passwordHash = hashPassword(newPassword);
    delete adminUser.demoPasswordHint;
    db.sessions = db.sessions.filter((s) => s.userId !== adminUser.id || s.token === req.authToken);
    persistDatabase();
    res.json({ ok: true, message: 'Kata sandi Admin berhasil diperbarui.' });
  });

  app.delete('/api/admin/users/:id', authenticate, requireAdmin, (req: AuthedRequest, res) => {
    if (req.authUser?.id === req.params.id) {
      res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang aktif digunakan.' });
      return;
    }
    const idx = db.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    db.users.splice(idx, 1);
    db.sessions = db.sessions.filter((s) => s.userId !== req.params.id);
    persistDatabase();
    res.json({ ok: true });
  });

  // --- GURU & ADMIN: BANK SOAL (PAKET SOAL & BUTIR SOAL) ---
  app.post('/api/packages', authenticate, requireTeacherOrAdmin, (req: AuthedRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    const subjectId = String(req.body?.subjectId ?? '').trim();
    const status = (req.body?.status === 'READY' ? 'READY' : 'DRAFT') as PackageStatus;
    const isTemporary = Boolean(req.body?.isTemporary);

    if (!title || !db.subjects.some((s) => s.id === subjectId)) {
      res.status(400).json({ error: 'Judul paket soal dan mata pelajaran wajib diisi.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const created: QuestionPackage = {
      id: generateId('pkg'),
      title,
      subjectId,
      teacherId: req.authUser?.id ?? null,
      questionCount: 0,
      status,
      isTemporary,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.packages.unshift(created);
    persistDatabase();
    res.status(201).json({ item: created });
  });

  app.put('/api/packages/:id', authenticate, requireTeacherOrAdmin, (req, res) => {
    const target = db.packages.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Paket soal tidak ditemukan.' });
      return;
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : target.title;
    const subjectId =
      req.body?.subjectId !== undefined ? String(req.body.subjectId).trim() : target.subjectId;
    const status =
      req.body?.status === 'READY' || req.body?.status === 'DRAFT'
        ? (req.body.status as PackageStatus)
        : target.status;

    if (!title || !db.subjects.some((s) => s.id === subjectId)) {
      res.status(400).json({ error: 'Judul paket soal dan mata pelajaran harus valid.' });
      return;
    }

    if (status === 'READY') {
      const count = db.questions.filter((q) => q.packageId === target.id).length;
      if (count === 0) {
        res.status(400).json({
          error: 'Paket soal minimal harus memiliki 1 soal sebelum ditandai "Siap Dijadwalkan".',
        });
        return;
      }
    }

    target.title = title;
    target.subjectId = subjectId;
    target.status = status;
    target.updatedAt = new Date().toISOString();

    // Sinkronkan nama paket pada jadwal ujian terkait jika berubah
    db.exams.forEach((ex) => {
      if (ex.packageId === target.id) {
        ex.packageTitle = target.title;
      }
    });

    persistDatabase();
    res.json({ item: target });
  });

  app.delete('/api/packages/:id', authenticate, requireTeacherOrAdmin, (req, res) => {
    const idx = db.packages.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Paket soal tidak ditemukan.' });
      return;
    }
    const usedInExam = db.exams.some((e) => e.packageId === req.params.id);
    if (usedInExam) {
      res.status(400).json({
        error: 'Paket soal sedang dipakai oleh Jadwal Ujian. Hapus atau ubah jadwal terlebih dahulu.',
      });
      return;
    }
    db.packages.splice(idx, 1);
    db.questions = db.questions.filter((q) => q.packageId !== req.params.id);
    persistDatabase();
    res.json({ ok: true });
  });

  app.post('/api/packages/:id/questions', authenticate, requireTeacherOrAdmin, (req, res) => {
    const pkg = db.packages.find((p) => p.id === req.params.id);
    if (!pkg) {
      res.status(404).json({ error: 'Paket soal tidak ditemukan.' });
      return;
    }
    const sanitized = sanitizeQuestionInput(req.body ?? {});
    if (!sanitized.valid) {
      res.status(400).json({ error: sanitized.error });
      return;
    }

    const existingCount = db.questions.filter((q) => q.packageId === pkg.id).length;
    const nowIso = new Date().toISOString();
    const created: QuestionItem = {
      id: generateId('q'),
      packageId: pkg.id,
      orderIndex: existingCount + 1,
      ...sanitized.data,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.questions.push(created);
    persistDatabase();
    res.status(201).json({ item: created });
  });

  app.post('/api/packages/:id/questions/bulk', authenticate, requireTeacherOrAdmin, (req, res) => {
    const pkg = db.packages.find((p) => p.id === req.params.id);
    if (!pkg) {
      res.status(404).json({ error: 'Paket soal tidak ditemukan.' });
      return;
    }
    const rawList = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (rawList.length === 0) {
      res.status(400).json({ error: 'Tidak ada soal yang dikirim untuk diimpor.' });
      return;
    }

    const validatedItems: Array<Omit<QuestionItem, 'id' | 'packageId' | 'orderIndex' | 'createdAt' | 'updatedAt'>> = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const sanitized = sanitizeQuestionInput(rawList[i] as Record<string, unknown>);
      if (!sanitized.valid) {
        res.status(400).json({
          error: `Soal ke-${i + 1} belum valid: ${sanitized.error}`,
        });
        return;
      }
      validatedItems.push(sanitized.data);
    }

    const existingCount = db.questions.filter((q) => q.packageId === pkg.id).length;
    const nowIso = new Date().toISOString();
    const inserted: QuestionItem[] = validatedItems.map((data, idx) => ({
      id: generateId('q'),
      packageId: pkg.id,
      orderIndex: existingCount + idx + 1,
      ...data,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    db.questions.push(...inserted);
    persistDatabase();
    res.status(201).json({ items: inserted, count: inserted.length });
  });

  app.put('/api/questions/:id', authenticate, requireTeacherOrAdmin, (req, res) => {
    const target = db.questions.find((q) => q.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
      return;
    }
    const sanitized = sanitizeQuestionInput(req.body ?? {});
    if (!sanitized.valid) {
      res.status(400).json({ error: sanitized.error });
      return;
    }

    target.type = sanitized.data.type;
    target.weight = sanitized.data.weight;
    target.prompt = sanitized.data.prompt;
    target.imageDataUrl = sanitized.data.imageDataUrl ?? null;
    target.options = sanitized.data.options;
    target.correctOption = sanitized.data.correctOption;
    target.essayKey = sanitized.data.essayKey;
    target.updatedAt = new Date().toISOString();

    persistDatabase();
    res.json({ item: target });
  });

  app.delete('/api/questions/:id', authenticate, requireTeacherOrAdmin, (req, res) => {
    const idx = db.questions.findIndex((q) => q.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
      return;
    }
    const packageId = db.questions[idx].packageId;
    db.questions.splice(idx, 1);

    // Rapikan urutan soal di paket terkait
    let seq = 1;
    db.questions.forEach((q) => {
      if (q.packageId === packageId) {
        q.orderIndex = seq;
        seq += 1;
      }
    });

    persistDatabase();
    res.json({ ok: true });
  });

  // --- GURU & ADMIN: PENILAIAN ESAI ---
  app.put('/api/results/:id/essay-scores', authenticate, requireTeacherOrAdmin, (req, res) => {
    const target = db.results.find((r) => r.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Data hasil ujian siswa tidak ditemukan.' });
      return;
    }

    const scores = (req.body?.scores ?? {}) as Record<string, number | null>;
    const pkgQuestions = new Map(
      db.questions.filter((q) => q.packageId === target.packageId).map((q) => [q.id, q]),
    );

    for (const [questionId, rawScore] of Object.entries(scores)) {
      const q = pkgQuestions.get(questionId);
      if (!q || q.type !== 'ESAI') continue;

      if (rawScore !== null && rawScore !== undefined) {
        const num = Number(rawScore);
        if (!Number.isFinite(num) || num < 0 || num > q.weight) {
          res.status(400).json({
            error: `Skor esai harus berada di antara 0 hingga bobot maksimal soal (${q.weight}).`,
          });
          return;
        }
      }

      const existingAns = target.answers.find((a) => a.questionId === questionId);
      if (existingAns) {
        existingAns.manualScore =
          rawScore === null || rawScore === undefined ? null : Math.round(Number(rawScore) * 100) / 100;
      } else {
        target.answers.push({
          questionId,
          type: 'ESAI',
          essayAnswer: '',
          manualScore:
            rawScore === null || rawScore === undefined ? null : Math.round(Number(rawScore) * 100) / 100,
        });
      }
    }

    persistDatabase();
    res.json({ item: target });
  });

  // --- ADMIN: PAKET SOAL CEPAT (TAHAP 1 KOMPATIBILITAS) ---
  app.post('/api/admin/packages', authenticate, requireAdmin, (req, res) => {
    const title = String(req.body?.title ?? '').trim();
    const subjectId = String(req.body?.subjectId ?? '').trim();
    const isTemporary = req.body?.isTemporary !== undefined ? Boolean(req.body.isTemporary) : true;

    if (!title || !db.subjects.some((s) => s.id === subjectId)) {
      res.status(400).json({ error: 'Nama paket soal dan mata pelajaran wajib diisi.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const created: QuestionPackage = {
      id: generateId('pkg'),
      title,
      subjectId,
      teacherId: null,
      questionCount: 0,
      status: 'READY',
      isTemporary,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.packages.push(created);
    persistDatabase();
    res.status(201).json({ item: created });
  });

  // --- ADMIN: JADWAL UJIAN ---
  app.post('/api/admin/exams', authenticate, requireAdmin, (req: AuthedRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    const subjectId = String(req.body?.subjectId ?? '').trim();
    let packageId = String(req.body?.packageId ?? '').trim();
    const temporaryPackageTitle = String(req.body?.temporaryPackageTitle ?? '').trim();
    const classIds: string[] = Array.isArray(req.body?.classIds)
      ? req.body.classIds.map(String).filter((cid: string) => db.classes.some((c) => c.id === cid))
      : [];
    const startAt = String(req.body?.startAt ?? '').trim();
    const endAt = String(req.body?.endAt ?? '').trim();
    const durationMinutes = Number(req.body?.durationMinutes);
    const minSubmitMinutes = Number(req.body?.minSubmitMinutes ?? 0);
    const requireCamera = Boolean(req.body?.requireCamera);
    const randomizeQuestionsAndOptions = Boolean(req.body?.randomizeQuestionsAndOptions);
    const showScoreToStudent = Boolean(req.body?.showScoreToStudent);
    const rawToken = String(req.body?.token ?? '').trim().toUpperCase();

    if (!title) {
      res.status(400).json({ error: 'Judul ujian wajib diisi.' });
      return;
    }
    if (!db.subjects.some((s) => s.id === subjectId)) {
      res.status(400).json({ error: 'Mata pelajaran wajib dipilih.' });
      return;
    }
    if (classIds.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 kelas peserta ujian.' });
      return;
    }

    const startMs = new Date(startAt).getTime();
    const endMs = new Date(endAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ error: 'Tanggal & jam selesai harus lebih besar dari tanggal & jam mulai.' });
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 5) {
      res.status(400).json({ error: 'Total durasi ujian minimal 5 menit.' });
      return;
    }
    if (!Number.isFinite(minSubmitMinutes) || minSubmitMinutes < 0 || minSubmitMinutes > durationMinutes) {
      res.status(400).json({
        error: 'Batas minimal menit kirim harus antara 0 hingga total durasi ujian.',
      });
      return;
    }

    let pkg = db.packages.find((p) => p.id === packageId);
    if (!pkg) {
      if (!temporaryPackageTitle) {
        res.status(400).json({
          error: 'Pilih paket soal yang tersedia atau isi nama paket soal sementara.',
        });
        return;
      }
      const pkgNow = new Date().toISOString();
      pkg = {
        id: generateId('pkg'),
        title: temporaryPackageTitle,
        subjectId,
        teacherId: null,
        questionCount: 0,
        status: 'READY',
        isTemporary: true,
        createdAt: pkgNow,
        updatedAt: pkgNow,
      };
      db.packages.push(pkg);
      packageId = pkg.id;
    }

    const token = /^[A-Z0-9]{6}$/.test(rawToken) ? rawToken : generateExamToken();
    const nowIso = new Date().toISOString();

    const created: ExamSchedule = {
      id: generateId('exm'),
      title,
      subjectId,
      packageId: pkg.id,
      packageTitle: pkg.title,
      classIds,
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      durationMinutes: Math.round(durationMinutes),
      minSubmitMinutes: Math.round(minSubmitMinutes),
      requireCamera,
      randomizeQuestionsAndOptions,
      showScoreToStudent,
      token,
      createdBy: req.authUser?.id ?? 'usr_admin_demo',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.exams.unshift(created);
    persistDatabase();
    res.status(201).json({ item: created, createdPackage: pkg });
  });

  app.put('/api/admin/exams/:id', authenticate, requireAdmin, (req, res) => {
    const target = db.exams.find((e) => e.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
      return;
    }

    const title = String(req.body?.title ?? '').trim();
    const subjectId = String(req.body?.subjectId ?? '').trim();
    const packageId = String(req.body?.packageId ?? '').trim();
    const temporaryPackageTitle = String(req.body?.temporaryPackageTitle ?? '').trim();
    const classIds: string[] = Array.isArray(req.body?.classIds)
      ? req.body.classIds.map(String).filter((cid: string) => db.classes.some((c) => c.id === cid))
      : [];
    const startAt = String(req.body?.startAt ?? '').trim();
    const endAt = String(req.body?.endAt ?? '').trim();
    const durationMinutes = Number(req.body?.durationMinutes);
    const minSubmitMinutes = Number(req.body?.minSubmitMinutes ?? 0);
    const requireCamera = Boolean(req.body?.requireCamera);
    const randomizeQuestionsAndOptions = Boolean(req.body?.randomizeQuestionsAndOptions);
    const showScoreToStudent = Boolean(req.body?.showScoreToStudent);
    const rawToken = String(req.body?.token ?? '').trim().toUpperCase();

    if (!title || !db.subjects.some((s) => s.id === subjectId) || classIds.length === 0) {
      res.status(400).json({ error: 'Judul ujian, mata pelajaran, dan minimal 1 kelas wajib diisi.' });
      return;
    }

    const startMs = new Date(startAt).getTime();
    const endMs = new Date(endAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ error: 'Tanggal & jam selesai harus lebih besar dari tanggal & jam mulai.' });
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 5) {
      res.status(400).json({ error: 'Total durasi ujian minimal 5 menit.' });
      return;
    }
    if (!Number.isFinite(minSubmitMinutes) || minSubmitMinutes < 0 || minSubmitMinutes > durationMinutes) {
      res.status(400).json({
        error: 'Batas minimal menit kirim harus antara 0 hingga total durasi ujian.',
      });
      return;
    }

    let pkg = db.packages.find((p) => p.id === packageId);
    if (!pkg) {
      if (!temporaryPackageTitle) {
        res.status(400).json({ error: 'Pilih paket soal atau isi nama paket soal sementara.' });
        return;
      }
      const pkgNow = new Date().toISOString();
      pkg = {
        id: generateId('pkg'),
        title: temporaryPackageTitle,
        subjectId,
        teacherId: null,
        questionCount: 0,
        status: 'READY',
        isTemporary: true,
        createdAt: pkgNow,
        updatedAt: pkgNow,
      };
      db.packages.push(pkg);
    }

    target.title = title;
    target.subjectId = subjectId;
    target.packageId = pkg.id;
    target.packageTitle = pkg.title;
    target.classIds = classIds;
    target.startAt = new Date(startMs).toISOString();
    target.endAt = new Date(endMs).toISOString();
    target.durationMinutes = Math.round(durationMinutes);
    target.minSubmitMinutes = Math.round(minSubmitMinutes);
    target.requireCamera = requireCamera;
    target.randomizeQuestionsAndOptions = randomizeQuestionsAndOptions;
    target.showScoreToStudent = showScoreToStudent;
    if (/^[A-Z0-9]{6}$/.test(rawToken)) {
      target.token = rawToken;
    }
    target.updatedAt = new Date().toISOString();

    persistDatabase();
    res.json({ item: target });
  });

  app.post('/api/admin/exams/:id/regenerate-token', authenticate, requireAdmin, (req, res) => {
    const target = db.exams.find((e) => e.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
      return;
    }
    target.token = generateExamToken();
    target.updatedAt = new Date().toISOString();
    persistDatabase();
    res.json({ item: target });
  });

  app.delete('/api/admin/exams/:id', authenticate, requireAdmin, (req, res) => {
    const idx = db.exams.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
      return;
    }
    db.exams.splice(idx, 1);
    persistDatabase();
    res.json({ ok: true });
  });

  // --- SISWA: GERBANG MASUK UJIAN, KAMERA, SESI, AUTO-SAVE, PELANGGARAN & SUBMIT ---
  app.post('/api/student/exams/:id/enter', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    if (user.role !== 'SISWA') {
      res.status(403).json({ error: 'Hanya akun Siswa yang dapat masuk sesi ujian.' });
      return;
    }
    const exam = db.exams.find((e) => e.id === req.params.id);
    if (!exam) {
      res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
      return;
    }
    if (!user.classId || !exam.classIds.includes(user.classId)) {
      res.status(403).json({ error: 'Jadwal ujian ini tidak ditujukan untuk kelas Anda.' });
      return;
    }

    const nowMs = Date.now();
    const startMs = new Date(exam.startAt).getTime();
    const endMs = new Date(exam.endAt).getTime();

    if (nowMs < startMs) {
      res.status(400).json({ error: 'Ujian belum dimulai. Silakan tunggu hingga jadwal aktif.' });
      return;
    }

    let existingSession = db.examSessions.find(
      (s) => s.examScheduleId === exam.id && s.studentId === user.id,
    );

    if (existingSession?.status === 'SELESAI') {
      res.status(400).json({ error: 'Anda sudah menyelesaikan dan mengirimkan ujian ini.' });
      return;
    }

    if (!existingSession && nowMs > endMs) {
      res.status(400).json({ error: 'Waktu pelaksanaan ujian ini sudah berakhir.' });
      return;
    }

    const submittedToken = String(req.body?.token ?? '').trim().toUpperCase();
    if (!submittedToken || submittedToken.length !== 6) {
      res.status(400).json({ error: 'Masukkan 6 karakter token ujian dengan benar.' });
      return;
    }
    if (submittedToken !== exam.token) {
      res.status(400).json({
        error: 'Token ujian tidak sesuai. Periksa kembali token yang diberikan pengawas/admin.',
      });
      return;
    }

    const cameraVerified = Boolean(req.body?.cameraVerified);
    const initialSnapshotDataUrl =
      typeof req.body?.initialSnapshotDataUrl === 'string' &&
      req.body.initialSnapshotDataUrl.startsWith('data:image/')
        ? req.body.initialSnapshotDataUrl
        : null;

    if (exam.requireCamera && !cameraVerified) {
      res.status(400).json({
        error: 'Ujian ini mewajibkan kamera aktif. Aktifkan izin kamera terlebih dahulu sebelum memulai ujian.',
      });
      return;
    }

    const pkgQuestions = db.questions
      .filter((q) => q.packageId === exam.packageId)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    if (pkgQuestions.length === 0) {
      res.status(400).json({
        error: 'Paket soal pada jadwal ujian ini belum memiliki butir soal. Hubungi Admin atau Guru.',
      });
      return;
    }

    const nowIso = new Date(nowMs).toISOString();

    if (!existingSession) {
      const orderedIds = exam.randomizeQuestionsAndOptions
        ? shuffleItems(pkgQuestions.map((q) => q.id))
        : pkgQuestions.map((q) => q.id);

      const optionOrders: Record<string, OptionKey[]> = {};
      const baseKeys: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];
      for (const q of pkgQuestions) {
        if (q.type === 'PG') {
          optionOrders[q.id] = exam.randomizeQuestionsAndOptions
            ? shuffleItems(baseKeys)
            : [...baseKeys];
        }
      }

      const deadlineMs = Math.min(nowMs + exam.durationMinutes * 60_000, endMs);
      const minSubmitMs = Math.min(nowMs + exam.minSubmitMinutes * 60_000, deadlineMs);

      existingSession = {
        id: generateId('ses'),
        examScheduleId: exam.id,
        packageId: exam.packageId,
        studentId: user.id,
        classId: user.classId,
        startedAt: nowIso,
        deadlineAt: new Date(deadlineMs).toISOString(),
        minSubmitAt: new Date(minSubmitMs).toISOString(),
        status: 'BERLANGSUNG',
        violationCount: 0,
        maxViolations: 3,
        violationLogs: [],
        cameraActive: exam.requireCamera ? cameraVerified : false,
        lastSnapshotDataUrl: initialSnapshotDataUrl,
        lastSnapshotAt: initialSnapshotDataUrl ? nowIso : null,
        questionOrder: orderedIds,
        optionOrders,
        draftAnswers: [],
        flaggedQuestionIds: [],
        submittedAt: null,
        updatedAt: nowIso,
      };
      db.examSessions.unshift(existingSession);
      persistDatabase();
    } else {
      // Lanjutkan sesi jika belum habis waktunya
      if (nowMs >= Date.parse(existingSession.deadlineAt)) {
        finalizeExamSession(existingSession, exam, existingSession.draftAnswers, nowMs);
        res.status(400).json({
          error: 'Batas waktu sesi ujian Anda sudah habis dan jawaban tersimpan telah dikirim otomatis.',
        });
        return;
      }
      if (exam.requireCamera) {
        existingSession.cameraActive = cameraVerified;
        if (initialSnapshotDataUrl) {
          existingSession.lastSnapshotDataUrl = initialSnapshotDataUrl;
          existingSession.lastSnapshotAt = nowIso;
        }
        existingSession.updatedAt = nowIso;
        persistDatabase();
      }
    }

    res.json(buildWorkspacePayload(exam, existingSession));
  });

  app.get('/api/student/sessions/:id/status', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    const session = db.examSessions.find((s) => s.id === req.params.id && s.studentId === user.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    res.json({ session, serverTime: new Date().toISOString() });
  });

  app.put('/api/student/sessions/:id/answers', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    const session = db.examSessions.find((s) => s.id === req.params.id && s.studentId === user.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    if (session.status !== 'BERLANGSUNG') {
      res.status(409).json({ error: 'Sesi ujian tidak sedang berlangsung atau sedang terkunci.' });
      return;
    }

    const nowMs = Date.now();
    const expired = nowMs >= Date.parse(session.deadlineAt);
    const draftAnswers = Array.isArray(req.body?.draftAnswers)
      ? (req.body.draftAnswers as StudentAnswerItem[])
      : session.draftAnswers;
    const flaggedQuestionIds = Array.isArray(req.body?.flaggedQuestionIds)
      ? req.body.flaggedQuestionIds.map(String)
      : session.flaggedQuestionIds;

    session.draftAnswers = draftAnswers;
    session.flaggedQuestionIds = flaggedQuestionIds;
    session.updatedAt = new Date(nowMs).toISOString();
    persistDatabase();

    res.json({ session, serverTime: new Date(nowMs).toISOString(), expired });
  });

  app.post('/api/student/sessions/:id/violation', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    const session = db.examSessions.find((s) => s.id === req.params.id && s.studentId === user.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    if (session.status !== 'BERLANGSUNG') {
      res.json({ session, serverTime: new Date().toISOString() });
      return;
    }

    const type = String(req.body?.type ?? 'TAB_SWITCH') as ViolationType;
    const description = String(req.body?.description ?? 'Terdeteksi meninggalkan area ujian.');
    const nowIso = new Date().toISOString();

    session.violationCount += 1;
    session.violationLogs.push({
      timestamp: nowIso,
      type,
      description,
    });
    if (session.violationCount >= session.maxViolations) {
      session.status = 'TERKUNCI';
    }
    session.updatedAt = nowIso;
    persistDatabase();

    res.json({ session, serverTime: nowIso });
  });

  app.post('/api/student/sessions/:id/snapshot', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    const session = db.examSessions.find((s) => s.id === req.params.id && s.studentId === user.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (req.body?.cameraActive !== undefined) {
      session.cameraActive = Boolean(req.body.cameraActive);
    }
    if (
      typeof req.body?.snapshotDataUrl === 'string' &&
      req.body.snapshotDataUrl.startsWith('data:image/')
    ) {
      session.lastSnapshotDataUrl = req.body.snapshotDataUrl;
      session.lastSnapshotAt = nowIso;
    }
    session.updatedAt = nowIso;
    persistDatabase();

    res.json({ session, serverTime: nowIso });
  });

  app.post('/api/student/sessions/:id/submit', authenticate, (req: AuthedRequest, res) => {
    const user = req.authUser as StoredUser;
    const session = db.examSessions.find((s) => s.id === req.params.id && s.studentId === user.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    const exam = db.exams.find((e) => e.id === session.examScheduleId);
    if (!exam) {
      res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
      return;
    }

    const nowMs = Date.now();
    const minSubmitMs = Date.parse(session.minSubmitAt);
    const deadlineMs = Date.parse(session.deadlineAt);
    const draftAnswers = Array.isArray(req.body?.draftAnswers)
      ? (req.body.draftAnswers as StudentAnswerItem[])
      : session.draftAnswers;

    if (session.status === 'SELESAI') {
      const existingResult = db.results.find(
        (r) => r.studentId === session.studentId && r.examScheduleId === session.examScheduleId,
      );
      const pkgQuestions = db.questions.filter((q) => q.packageId === exam.packageId);
      const summary = existingResult
        ? computeServerResultSummary(existingResult, pkgQuestions)
        : null;
      res.json({
        session,
        result: existingResult,
        showScoreToStudent: exam.showScoreToStudent,
        summary: exam.showScoreToStudent ? summary : null,
      });
      return;
    }

    // Validasi kunci waktu minimal pengiriman di sisi backend
    if (nowMs < minSubmitMs && nowMs < deadlineMs) {
      const remainingSeconds = Math.ceil((minSubmitMs - nowMs) / 1000);
      const mins = Math.floor(remainingSeconds / 60);
      const secs = remainingSeconds % 60;
      res.status(400).json({
        error: `Pengiriman ditolak: belum melewati batas minimal ${exam.minSubmitMinutes} menit. Tunggu ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} lagi.`,
      });
      return;
    }

    if (session.status === 'TERKUNCI' && nowMs < deadlineMs) {
      res.status(403).json({
        error: 'Sesi ujian sedang terkunci akibat pelanggaran. Minta Admin atau Guru membuka kunci terlebih dahulu.',
      });
      return;
    }

    const finalized = finalizeExamSession(session, exam, draftAnswers, nowMs);
    res.json({
      session: finalized.session,
      result: finalized.result,
      showScoreToStudent: exam.showScoreToStudent,
      summary: exam.showScoreToStudent ? finalized.summary : null,
    });
  });

  // --- ADMIN & GURU: BUKA KUNCI SESI TERKUNCI ---
  app.post('/api/sessions/:id/unlock', authenticate, requireTeacherOrAdmin, (req, res) => {
    const session = db.examSessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
      return;
    }
    if (session.status === 'SELESAI') {
      res.status(400).json({ error: 'Sesi ujian ini sudah selesai dan dikirim oleh siswa.' });
      return;
    }

    const nowIso = new Date().toISOString();
    session.status = 'BERLANGSUNG';
    session.violationCount = 0;
    session.violationLogs.push({
      timestamp: nowIso,
      type: 'TAB_SWITCH',
      description: 'Kunci sesi dibuka kembali oleh Admin/Guru.',
    });
    session.updatedAt = nowIso;
    persistDatabase();
    res.json({ item: session });
  });

  // --- ADMIN: HIDRASI / RESTORE SNAPSHOT DARI FIREBASE FIRESTORE ---
  app.post('/api/admin/firebase/hydrate', authenticate, requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const existingUsersById = new Map(db.users.map((u) => [u.id, u]));

    if (Array.isArray(body.classes) && body.classes.length > 0) {
      db.classes = body.classes;
    }
    if (Array.isArray(body.subjects) && body.subjects.length > 0) {
      db.subjects = body.subjects;
    }
    if (Array.isArray(body.users) && body.users.length > 0) {
      db.users = (body.users as UserAccount[]).map((u) => {
        const prev = existingUsersById.get(u.id);
        const rawPwd =
          u.visiblePassword ||
          (prev ? decryptVisiblePassword(prev.encryptedPassword) : undefined) ||
          prev?.demoPasswordHint ||
          (u.role === 'ADMIN' ? 'admin123' : u.role === 'GURU' ? 'guru123' : 'siswa123');
        const passwordHash = prev?.passwordHash ?? hashPassword(rawPwd);
        return {
          id: u.id,
          role: u.role,
          identityNumber: u.identityNumber,
          email: u.email ?? '',
          fullName: u.fullName,
          classId: u.classId ?? null,
          isActive: Boolean(u.isActive),
          isDemo: Boolean(u.isDemo),
          demoPasswordHint: prev?.demoPasswordHint,
          passwordHash,
          encryptedPassword:
            u.role === 'ADMIN'
              ? undefined
              : u.visiblePassword
                ? encryptVisiblePassword(u.visiblePassword)
                : prev?.encryptedPassword ?? encryptVisiblePassword(rawPwd),
          createdAt: u.createdAt,
        };
      });
    }
    if (Array.isArray(body.packages)) {
      db.packages = body.packages;
    }
    if (Array.isArray(body.questions)) {
      db.questions = body.questions;
    }
    if (Array.isArray(body.exams)) {
      db.exams = body.exams;
    }
    if (Array.isArray(body.results)) {
      db.results = body.results;
    }
    if (Array.isArray(body.examSessions)) {
      db.examSessions = body.examSessions;
    }

    persistDatabase();
    res.json({ bootstrap: buildBootstrapForUser(req.authUser as StoredUser) });
  });

  return app;
}
