import * as XLSX from 'xlsx';
import type { SchoolClass, UserAccount } from '../types/cbt';

export interface ParsedBulkUserRow {
  tempId: string;
  rowNumber: number;
  role: 'SISWA' | 'GURU';
  identityNumber: string;
  fullName: string;
  classInput: string;
  classId: string | null;
  password: string;
  email: string;
  isActive: boolean;
  errors: string[];
}

export function normalizeClassLookup(val: string): string {
  return val.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function validateBulkUserRows(
  rows: ParsedBulkUserRow[],
  existingUsers: UserAccount[],
  classes: SchoolClass[],
): ParsedBulkUserRow[] {
  const existingIdentities = new Set(existingUsers.map((u) => u.identityNumber.trim().toLowerCase()));
  const existingEmails = new Set(
    existingUsers.map((u) => u.email.trim().toLowerCase()).filter((e) => e !== ''),
  );
  const classById = new Map(classes.map((c) => [c.id, c]));
  const classByNorm = new Map(classes.map((c) => [normalizeClassLookup(c.name), c]));

  const seenIdentities = new Map<string, number>();
  const seenEmails = new Map<string, number>();

  // First pass to count duplicates inside sheet
  rows.forEach((r) => {
    const idKey = r.identityNumber.trim().toLowerCase();
    if (idKey) seenIdentities.set(idKey, (seenIdentities.get(idKey) ?? 0) + 1);
    const emKey = r.email.trim().toLowerCase();
    if (emKey) seenEmails.set(emKey, (seenEmails.get(emKey) ?? 0) + 1);
  });

  return rows.map((row) => {
    const errors: string[] = [];
    const identity = row.identityNumber.trim();
    const fullName = row.fullName.trim();
    const password = row.password.trim();
    const email = row.email.trim().toLowerCase();

    if (row.role !== 'SISWA' && row.role !== 'GURU') {
      errors.push('Peran harus SISWA atau GURU.');
    }
    if (!identity) {
      errors.push('Nomor Induk (NIS/NIP) wajib diisi.');
    } else {
      const idKey = identity.toLowerCase();
      if (existingIdentities.has(idKey)) {
        errors.push(`Nomor Induk "${identity}" sudah terdaftar.`);
      } else if ((seenIdentities.get(idKey) ?? 0) > 1) {
        errors.push(`Nomor Induk "${identity}" duplikat di file.`);
      }
    }

    if (!fullName) {
      errors.push('Nama lengkap wajib diisi.');
    }

    if (password.length < 6) {
      errors.push('Kata sandi minimal 6 karakter.');
    }

    let resolvedClassId = row.classId && classById.has(row.classId) ? row.classId : null;
    if (row.role === 'SISWA') {
      if (!resolvedClassId && row.classInput.trim()) {
        const matched = classByNorm.get(normalizeClassLookup(row.classInput));
        if (matched) resolvedClassId = matched.id;
      }
      if (!resolvedClassId) {
        errors.push(
          row.classInput.trim()
            ? `Kelas "${row.classInput.trim()}" tidak cocok dengan daftar kelas.`
            : 'Siswa wajib memiliki kelas.',
        );
      }
    } else {
      resolvedClassId = null;
    }

    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push('Format email tidak valid.');
      } else if (existingEmails.has(email)) {
        errors.push(`Email "${email}" sudah terdaftar.`);
      } else if ((seenEmails.get(email) ?? 0) > 1) {
        errors.push(`Email "${email}" duplikat di file.`);
      }
    }

    return {
      ...row,
      identityNumber: identity,
      fullName,
      password,
      email,
      classId: resolvedClassId,
      errors,
    };
  });
}

export function downloadUserTemplateXlsx(classes: SchoolClass[]): void {
  const sampleClass1 = classes[0]?.name ?? 'X-IPA-1';
  const sampleClass2 = classes[1]?.name ?? sampleClass1;

  const templateRows = [
    {
      'Peran (SISWA/GURU)': 'SISWA',
      'Nomor Induk (NIS/NIP)': '20262001',
      'Nama Lengkap': 'Aisyah Rahma Putri',
      'Kelas (Wajib untuk SISWA)': sampleClass1,
      'Kata Sandi': 'siswa2026',
      'Status (AKTIF/NONAKTIF)': 'AKTIF',
      'Email (Opsional)': '',
    },
    {
      'Peran (SISWA/GURU)': 'SISWA',
      'Nomor Induk (NIS/NIP)': '20262002',
      'Nama Lengkap': 'Muhammad Fajar Pratama',
      'Kelas (Wajib untuk SISWA)': sampleClass2,
      'Kata Sandi': 'siswa2026',
      'Status (AKTIF/NONAKTIF)': 'AKTIF',
      'Email (Opsional)': '',
    },
    {
      'Peran (SISWA/GURU)': 'GURU',
      'Nomor Induk (NIS/NIP)': '1991031504',
      'Nama Lengkap': 'Dewi Lestari, S.Pd.',
      'Kelas (Wajib untuk SISWA)': '',
      'Kata Sandi': 'guru2026',
      'Status (AKTIF/NONAKTIF)': 'AKTIF',
      'Email (Opsional)': '',
    },
  ];

  const wsMain = XLSX.utils.json_to_sheet(templateRows);
  wsMain['!cols'] = [
    { wch: 20 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 16 },
    { wch: 22 },
    { wch: 26 },
  ];

  const infoRows = [
    { Kolom: 'Peran (SISWA/GURU)', Aturan: 'Isi SISWA atau GURU (wajib).' },
    { Kolom: 'Nomor Induk (NIS/NIP)', Aturan: 'NIS untuk siswa atau NIP/Kode untuk guru. Harus unik (wajib).' },
    { Kolom: 'Nama Lengkap', Aturan: 'Nama lengkap pengguna (wajib).' },
    {
      Kolom: 'Kelas (Wajib untuk SISWA)',
      Aturan: `Wajib diisi jika Peran = SISWA. Kelas tersedia: ${classes.map((c) => c.name).join(', ') || '-'}`,
    },
    { Kolom: 'Kata Sandi', Aturan: 'Minimal 6 karakter (wajib).' },
    { Kolom: 'Status (AKTIF/NONAKTIF)', Aturan: 'Opsional, default AKTIF.' },
    { Kolom: 'Email (Opsional)', Aturan: 'Boleh dikosongkan. Tidak wajib saat pendaftaran.' },
  ];

  const wsInfo = XLSX.utils.json_to_sheet(infoRows);
  wsInfo['!cols'] = [{ wch: 26 }, { wch: 70 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsMain, 'Template_Akun');
  XLSX.utils.book_append_sheet(wb, wsInfo, 'Panduan_&_Daftar_Kelas');
  XLSX.writeFile(wb, 'Template_Impor_Akun_CendekiaCBT.xlsx');
}

function pickField(record: Record<string, unknown>, candidates: string[]): string {
  const entries = Object.entries(record);
  for (const [rawKey, rawVal] of entries) {
    const cleanKey = rawKey.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (candidates.some((cand) => cleanKey.includes(cand))) {
      return String(rawVal ?? '').trim();
    }
  }
  return '';
}

export async function parseUserSpreadsheetFile(
  file: File,
  existingUsers: UserAccount[],
  classes: SchoolClass[],
): Promise<ParsedBulkUserRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File spreadsheet kosong atau tidak memiliki lembar kerja.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawObjects.length === 0) {
    throw new Error('Tidak ditemukan baris data di dalam file. Pastikan header sesuai template.');
  }

  const parsed: ParsedBulkUserRow[] = rawObjects.map((obj, idx) => {
    const rawRole = pickField(obj, ['peran', 'role']).toUpperCase();
    const role: 'SISWA' | 'GURU' = rawRole === 'GURU' ? 'GURU' : 'SISWA';
    const identityNumber = pickField(obj, ['nomorinduk', 'nisnip', 'nis', 'nip', 'identity']);
    const fullName = pickField(obj, ['namalengkap', 'nama', 'fullname']);
    const classInput = pickField(obj, ['kelas', 'class']);
    const password = pickField(obj, ['katasandi', 'password', 'sandi']);
    const statusText = pickField(obj, ['status']).toUpperCase();
    const email = pickField(obj, ['email']);
    const isActive = statusText === 'NONAKTIF' || statusText === 'TIDAK AKTIF' || statusText === 'FALSE' ? false : true;

    return {
      tempId: `bulk_${Date.now()}_${idx}`,
      rowNumber: idx + 2,
      role: rawRole && rawRole !== 'SISWA' && rawRole !== 'GURU' ? ('SISWA' as const) : role,
      identityNumber,
      fullName,
      classInput,
      classId: null,
      password,
      email,
      isActive,
      errors:
        rawRole && rawRole !== 'SISWA' && rawRole !== 'GURU'
          ? [`Peran "${rawRole}" diubah ke SISWA; periksa sebelum impor.`]
          : [],
    };
  });

  return validateBulkUserRows(parsed, existingUsers, classes);
}
