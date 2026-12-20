import type {
  AdminExamStatus,
  ComputedResultSummary,
  ExamSchedule,
  IndonesianTimezone,
  QuestionItem,
  StudentExamResult,
  StudentExamStatus,
  UserRole,
} from '../types/cbt';

export const INDONESIAN_TIMEZONE_CONFIG: Record<
  IndonesianTimezone,
  { id: IndonesianTimezone; label: string; shortLabel: string; offsetMinutes: number; iana: string }
> = {
  WIB: { id: 'WIB', label: 'WIB (UTC+7)', shortLabel: 'WIB', offsetMinutes: 7 * 60, iana: 'Asia/Jakarta' },
  WITA: { id: 'WITA', label: 'WITA (UTC+8)', shortLabel: 'WITA', offsetMinutes: 8 * 60, iana: 'Asia/Makassar' },
  WIT: { id: 'WIT', label: 'WIT (UTC+9)', shortLabel: 'WIT', offsetMinutes: 9 * 60, iana: 'Asia/Jayapura' },
};

const TZ_STORAGE_KEY = 'cendekia_cbt_id_timezone';

export function getStoredIndonesianTimezone(): IndonesianTimezone {
  try {
    const saved = localStorage.getItem(TZ_STORAGE_KEY);
    if (saved === 'WIB' || saved === 'WITA' || saved === 'WIT') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'WIB';
}

export function setStoredIndonesianTimezone(tz: IndonesianTimezone): void {
  try {
    localStorage.setItem(TZ_STORAGE_KEY, tz);
  } catch {
    // ignore
  }
}

export function isoToIdDateAndTime(
  isoString: string,
  tz: IndonesianTimezone = getStoredIndonesianTimezone(),
): { date: string; hour: string; minute: string } {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) {
    return { date: '', hour: '08', minute: '00' };
  }
  const offsetMs = INDONESIAN_TIMEZONE_CONFIG[tz].offsetMinutes * 60_000;
  const shifted = new Date(ms + offsetMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
  };
}

export function idDateAndTimeToIso(
  dateStr: string,
  hourStr: string,
  minuteStr: string,
  tz: IndonesianTimezone = getStoredIndonesianTimezone(),
): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const hh = Number(hourStr);
  const mm = Number(minuteStr);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return '';
  const offsetMs = INDONESIAN_TIMEZONE_CONFIG[tz].offsetMinutes * 60_000;
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) - offsetMs;
  return new Date(utcMs).toISOString();
}

export function getAdminExamStatus(
  exam: Pick<ExamSchedule, 'startAt' | 'endAt'>,
  nowMs = Date.now(),
): AdminExamStatus {
  const start = new Date(exam.startAt).getTime();
  const end = new Date(exam.endAt).getTime();
  if (nowMs < start) return 'TERJADWAL';
  if (nowMs > end) return 'SELESAI';
  return 'AKTIF';
}

export function getStudentExamStatus(
  exam: Pick<ExamSchedule, 'startAt' | 'endAt'>,
  nowMs = Date.now(),
): StudentExamStatus {
  const start = new Date(exam.startAt).getTime();
  const end = new Date(exam.endAt).getTime();
  if (nowMs < start) return 'BELUM_DIMULAI';
  if (nowMs > end) return 'SELESAI';
  return 'SIAP_DIKERJAKAN';
}

export function formatDateTimeId(
  isoString: string,
  tz: IndonesianTimezone = getStoredIndonesianTimezone(),
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  const cfg = INDONESIAN_TIMEZONE_CONFIG[tz];
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: cfg.iana,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} ${cfg.shortLabel}`;
}

export function formatTimeId(
  isoString: string,
  tz: IndonesianTimezone = getStoredIndonesianTimezone(),
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  const cfg = INDONESIAN_TIMEZONE_CONFIG[tz];
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: cfg.iana,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} ${cfg.shortLabel}`;
}

export function formatDateId(
  isoString: string,
  tz: IndonesianTimezone = getStoredIndonesianTimezone(),
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  const cfg = INDONESIAN_TIMEZONE_CONFIG[tz];
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: cfg.iana,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function toLocalDateTimeInputValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'Administrator';
    case 'GURU':
      return 'Guru Pengajar';
    case 'SISWA':
      return 'Siswa';
  }
}

export function generateRandomTokenClient(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function computeStudentResultSummary(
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

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];

  // UTF-8 BOM so Microsoft Excel renders Indonesian characters properly
  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
