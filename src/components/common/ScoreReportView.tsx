import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Clock, Download, FileCheck2, Printer, Search } from 'lucide-react';
import { cbtApi } from '../../services/api';
import type {
  ComputedResultSummary,
  ExamSchedule,
  QuestionItem,
  SchoolClass,
  StudentExamResult,
  Subject,
  UserAccount,
} from '../../types/cbt';
import {
  computeStudentResultSummary,
  downloadCsvFile,
  formatDateTimeId,
} from '../../utils/cbt';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';

interface ScoreReportViewProps {
  exams: ExamSchedule[];
  classes: SchoolClass[];
  subjects: Subject[];
  users: UserAccount[];
  questions: QuestionItem[];
  results: StudentExamResult[];
  allowEssayGrading: boolean;
  onRefresh: () => Promise<void>;
}

interface EnrichedResultRow {
  result: StudentExamResult;
  student: UserAccount | undefined;
  schoolClass: SchoolClass | undefined;
  exam: ExamSchedule | undefined;
  subject: Subject | undefined;
  summary: ComputedResultSummary;
}

export function ScoreReportView({
  exams,
  classes,
  subjects,
  users,
  questions,
  results,
  allowEssayGrading,
  onRefresh,
}: ScoreReportViewProps) {
  const { showToast } = useToast();
  const [examFilter, setExamFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Essay Grading Modal State
  const [gradingRow, setGradingRow] = useState<EnrichedResultRow | null>(null);
  const [essayScores, setEssayScores] = useState<Record<string, string>>({});
  const [savingScores, setSavingScores] = useState(false);
  const [gradingError, setGradingError] = useState<string | null>(null);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const questionsByPackage = useMemo(() => {
    const map = new Map<string, QuestionItem[]>();
    for (const q of questions) {
      const list = map.get(q.packageId) ?? [];
      list.push(q);
      map.set(q.packageId, list);
    }
    map.forEach((list) => list.sort((a, b) => a.orderIndex - b.orderIndex));
    return map;
  }, [questions]);

  const enrichedRows: EnrichedResultRow[] = useMemo(() => {
    return results.map((result) => {
      const student = userMap.get(result.studentId);
      const schoolClass = classMap.get(result.classId);
      const exam = examMap.get(result.examScheduleId);
      const subject = exam ? subjectMap.get(exam.subjectId) : undefined;
      const pkgQuestions = questionsByPackage.get(result.packageId) ?? [];
      const summary = computeStudentResultSummary(result, pkgQuestions);
      return { result, student, schoolClass, exam, subject, summary };
    });
  }, [results, userMap, classMap, examMap, subjectMap, questionsByPackage]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter((row) => {
      if (examFilter !== 'ALL' && row.result.examScheduleId !== examFilter) return false;
      if (classFilter !== 'ALL' && row.result.classId !== classFilter) return false;
      if (!q) return true;
      const name = row.student?.fullName.toLowerCase() ?? '';
      const nis = row.student?.identityNumber.toLowerCase() ?? '';
      const examTitle = row.exam?.title.toLowerCase() ?? '';
      return name.includes(q) || nis.includes(q) || examTitle.includes(q);
    });
  }, [enrichedRows, examFilter, classFilter, search]);

  const stats = useMemo(() => {
    if (filteredRows.length === 0) {
      return { count: 0, avg: 0, max: 0, pendingEssay: 0 };
    }
    const scores = filteredRows.map((r) => r.summary.finalScore);
    const sum = scores.reduce((a, b) => a + b, 0);
    const max = Math.max(...scores);
    const pendingEssay = filteredRows.filter(
      (r) => r.summary.gradingStatus === 'MENUNGGU_KOREKSI',
    ).length;
    return {
      count: filteredRows.length,
      avg: Math.round((sum / filteredRows.length) * 10) / 10,
      max,
      pendingEssay,
    };
  }, [filteredRows]);

  function openGradingModal(row: EnrichedResultRow) {
    const pkgQuestions = questionsByPackage.get(row.result.packageId) ?? [];
    const essayQuestions = pkgQuestions.filter((q) => q.type === 'ESAI');
    const ansMap = new Map(row.result.answers.map((a) => [a.questionId, a]));

    const initial: Record<string, string> = {};
    essayQuestions.forEach((q) => {
      const ans = ansMap.get(q.id);
      initial[q.id] =
        typeof ans?.manualScore === 'number' ? String(ans.manualScore) : '';
    });

    setEssayScores(initial);
    setGradingError(null);
    setGradingRow(row);
  }

  async function handleSaveEssayScores(e: FormEvent) {
    e.preventDefault();
    if (!gradingRow) return;
    setGradingError(null);

    const pkgQuestions = questionsByPackage.get(gradingRow.result.packageId) ?? [];
    const essayMap = new Map(
      pkgQuestions.filter((q) => q.type === 'ESAI').map((q) => [q.id, q]),
    );

    const payloadScores: Record<string, number | null> = {};
    for (const [qId, rawVal] of Object.entries(essayScores)) {
      const q = essayMap.get(qId);
      if (!q) continue;
      if (rawVal.trim() === '') {
        payloadScores[qId] = null;
      } else {
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num < 0 || num > q.weight) {
          setGradingError(
            `Skor Soal #${q.orderIndex} harus antara 0 hingga bobot maksimal (${q.weight}).`,
          );
          return;
        }
        payloadScores[qId] = num;
      }
    }

    setSavingScores(true);
    try {
      await cbtApi.updateEssayScores(gradingRow.result.id, payloadScores);
      await onRefresh();
      showToast({
        tone: 'success',
        title: 'Skor Esai Disimpan',
        description: `Nilai ${gradingRow.student?.fullName ?? 'siswa'} berhasil dihitung ulang.`,
      });
      setGradingRow(null);
    } catch (err) {
      setGradingError(err instanceof Error ? err.message : 'Gagal menyimpan nilai esai.');
    } finally {
      setSavingScores(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      'NIS',
      'Nama Siswa',
      'Kelas',
      'Judul Ujian',
      'Mata Pelajaran',
      'PG Benar',
      'Total Soal PG',
      'Poin PG',
      'Poin Maks PG',
      'Poin Esai',
      'Poin Maks Esai',
      'Total Poin',
      'Poin Maksimal',
      'Nilai Akhir (0-100)',
      'Status Koreksi',
      'Waktu Pengumpulan',
    ];

    const rows = filteredRows.map((row) => [
      row.student?.identityNumber ?? '-',
      row.student?.fullName ?? 'Siswa',
      row.schoolClass?.name ?? '-',
      row.exam?.title ?? '-',
      row.subject?.name ?? '-',
      row.summary.pgCorrectCount,
      row.summary.pgTotalCount,
      row.summary.pgEarnedPoints,
      row.summary.pgMaxPoints,
      row.summary.essayEarnedPoints,
      row.summary.essayMaxPoints,
      row.summary.totalEarnedPoints,
      row.summary.totalMaxPoints,
      row.summary.finalScore,
      row.summary.gradingStatus === 'DINILAI' ? 'Dinilai' : 'Menunggu Koreksi Esai',
      formatDateTimeId(row.result.submittedAt),
    ]);

    const selectedExamName =
      examFilter === 'ALL'
        ? 'Semua_Ujian'
        : (examMap.get(examFilter)?.title ?? 'Ujian').replace(/[^a-zA-Z0-9]+/g, '_');
    downloadCsvFile(`Rekap_Nilai_${selectedExamName}.csv`, headers, rows);
    showToast({
      tone: 'success',
      title: 'Rekap CSV Diunduh',
      description: `${filteredRows.length} baris nilai siswa diekspor ke berkas CSV.`,
    });
  }

  function handlePrintPdf() {
    window.print();
  }

  // Live preview of final score inside Essay Grading Modal
  const liveGradingPreview = useMemo(() => {
    if (!gradingRow) return null;
    const pkgQuestions = questionsByPackage.get(gradingRow.result.packageId) ?? [];
    const previewAnswers = gradingRow.result.answers.map((a) => {
      if (a.type !== 'ESAI') return a;
      const raw = essayScores[a.questionId];
      const parsed = raw !== undefined && raw.trim() !== '' ? Number(raw) : null;
      return {
        ...a,
        manualScore: parsed !== null && Number.isFinite(parsed) ? parsed : null,
      };
    });
    return computeStudentResultSummary(
      { ...gradingRow.result, answers: previewAnswers },
      pkgQuestions,
    );
  }, [gradingRow, essayScores, questionsByPackage]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="cbt-card p-5">
          <p className="text-xs font-semibold text-[#64748B]">Total Sesi Tersimpan</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#102A56] tabular-nums">
            {stats.count}
          </p>
          <p className="mt-2 text-xs text-[#64748B]">Termasuk data simulasi hasil ujian</p>
        </div>

        <div className="cbt-card p-5">
          <p className="text-xs font-semibold text-[#64748B]">Rata-Rata Nilai</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#2563EB] tabular-nums">
            {stats.avg}
          </p>
          <p className="mt-2 text-xs text-[#64748B]">Skala 0 – 100 terhitung otomatis</p>
        </div>

        <div className="cbt-card p-5">
          <p className="text-xs font-semibold text-[#64748B]">Nilai Tertinggi</p>
          <p className="mt-2 font-mono text-3xl font-bold text-[#16A34A] tabular-nums">
            {stats.max}
          </p>
          <p className="mt-2 text-xs text-[#64748B]">Berdasarkan filter aktif saat ini</p>
        </div>

        <div className="cbt-card p-5">
          <p className="text-xs font-semibold text-[#64748B]">Menunggu Koreksi Esai</p>
          <p
            className={`mt-2 font-mono text-3xl font-bold tabular-nums ${
              stats.pendingEssay > 0 ? 'text-[#F59E0B]' : 'text-[#102A56]'
            }`}
          >
            {stats.pendingEssay}
          </p>
          <p className="mt-2 text-xs text-[#64748B]">
            {allowEssayGrading ? 'Klik Koreksi Esai pada tabel' : 'Dikelola oleh Guru mapel'}
          </p>
        </div>
      </div>

      {/* Filter & Export Controls (Hidden on Print) */}
      <div className="cbt-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama siswa atau NIS..."
              className="min-h-10 w-full rounded-xl border border-slate-200 bg-[#F4F7FC]/60 py-2 pl-9 pr-3.5 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            aria-label="Filter jadwal ujian"
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="ALL">Semua Jadwal Ujian</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter kelas"
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="ALL">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Unduh CSV / Excel</span>
          </button>

          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={handlePrintPdf}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-[#2563EB]/20 transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Cetak / PDF</span>
          </button>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
        <h2 className="text-lg font-bold text-[#102A56]">
          Rekapan Nilai Ujian — CendekiaCBT
        </h2>
        <p className="text-xs text-[#64748B]">
          Filter Ujian: {examFilter === 'ALL' ? 'Semua Ujian' : examMap.get(examFilter)?.title} ·
          Kelas: {classFilter === 'ALL' ? 'Semua Kelas' : classMap.get(classFilter)?.name}
        </p>
      </div>

      {/* Data Table */}
      <div className="cbt-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-[#F4F7FC]/80 text-xs font-semibold text-[#64748B]">
                <th className="px-5 py-3.5">Siswa</th>
                <th className="px-5 py-3.5">Kelas</th>
                <th className="px-5 py-3.5">Ujian &amp; Mapel</th>
                <th className="px-5 py-3.5 text-right">Skor PG (Otomatis)</th>
                <th className="px-5 py-3.5 text-right">Skor Esai</th>
                <th className="px-5 py-3.5 text-right">Nilai Akhir</th>
                <th className="px-5 py-3.5">Status</th>
                {allowEssayGrading && <th className="px-5 py-3.5 text-right print:hidden">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={allowEssayGrading ? 8 : 7}
                    className="px-5 py-10 text-center text-sm text-slate-500"
                  >
                    Belum ada data nilai siswa yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const { result, student, schoolClass, exam, subject, summary } = row;
                  const needsEssay = summary.gradingStatus === 'MENUNGGU_KOREKSI';
                  return (
                    <tr key={result.id} className="hover:bg-slate-50/75">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {student?.fullName ?? 'Siswa'}
                        </p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          NIS {student?.identityNumber ?? '-'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-slate-800">
                        {schoolClass?.name ?? '-'}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">{exam?.title ?? '-'}</p>
                        <p className="text-xs text-slate-500">
                          {subject?.name ?? '-'} · {formatDateTimeId(result.submittedAt)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {summary.pgEarnedPoints} / {summary.pgMaxPoints}
                        </p>
                        <p className="text-slate-500">
                          {summary.pgCorrectCount}/{summary.pgTotalCount} benar
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {summary.essayTotalCount === 0 ? (
                          <span className="text-slate-400">Tidak ada</span>
                        ) : (
                          <>
                            <p className="font-semibold text-slate-900">
                              {summary.essayEarnedPoints} / {summary.essayMaxPoints}
                            </p>
                            <p className="text-slate-500">
                              {summary.essayGradedCount}/{summary.essayTotalCount} dinilai
                            </p>
                          </>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-base font-bold text-slate-900 tabular-nums">
                        {summary.finalScore}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        {needsEssay ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>Perlu Koreksi Esai</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Dinilai</span>
                          </span>
                        )}
                      </td>
                      {allowEssayGrading && (
                        <td className="px-5 py-3.5 text-right print:hidden">
                          <button
                            type="button"
                            onClick={() => openGradingModal(row)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-50 whitespace-nowrap"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            <span>
                              {summary.essayTotalCount > 0 ? 'Koreksi Esai' : 'Detail Jawaban'}
                            </span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Koreksi Skor Esai (Guru) */}
      <Modal
        open={gradingRow !== null}
        onClose={() => setGradingRow(null)}
        title="Koreksi Jawaban & Input Skor Esai"
        subtitle={
          gradingRow
            ? `${gradingRow.student?.fullName ?? 'Siswa'} (${gradingRow.schoolClass?.name ?? '-'}) · ${gradingRow.exam?.title ?? ''}`
            : ''
        }
        maxWidthClass="max-w-3xl"
      >
        {gradingRow && (
          <form onSubmit={handleSaveEssayScores} className="space-y-5">
            {gradingError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {gradingError}
              </div>
            )}

            {/* Live Score Calculation Header */}
            {liveGradingPreview && (
              <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                <div>
                  <p className="text-xs text-slate-500">Skor PG (Otomatis)</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {liveGradingPreview.pgEarnedPoints} / {liveGradingPreview.pgMaxPoints}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Skor Esai (Manual)</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {liveGradingPreview.essayEarnedPoints} / {liveGradingPreview.essayMaxPoints}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Total Nilai Akhir</p>
                  <p className="mt-1 font-mono text-lg font-bold text-blue-800 tabular-nums">
                    {liveGradingPreview.finalScore}
                  </p>
                </div>
              </div>
            )}

            {/* Essay Questions Grading List */}
            {(() => {
              const pkgQuestions = questionsByPackage.get(gradingRow.result.packageId) ?? [];
              const essayQuestions = pkgQuestions.filter((q) => q.type === 'ESAI');
              const pgQuestions = pkgQuestions.filter((q) => q.type === 'PG');
              const ansMap = new Map(gradingRow.result.answers.map((a) => [a.questionId, a]));

              return (
                <div className="space-y-4">
                  {essayQuestions.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                      Paket ujian ini hanya terdiri atas soal Pilihan Ganda (skor dihitung otomatis).
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Soal Esai ({essayQuestions.length} butir)
                      </h3>
                      {essayQuestions.map((q) => {
                        const ans = ansMap.get(q.id);
                        return (
                          <div
                            key={q.id}
                            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="font-mono text-xs font-bold text-slate-900">
                                Soal #{q.orderIndex} · Esai
                              </span>
                              <span className="font-mono text-xs text-slate-600 tabular-nums">
                                Bobot Maksimal: {q.weight}
                              </span>
                            </div>
                            <p className="text-sm text-slate-900">{q.prompt}</p>

                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                              <p className="font-semibold text-slate-700">Jawaban Siswa:</p>
                              <p className="mt-1 whitespace-pre-line text-slate-900">
                                {ans?.essayAnswer?.trim() || '(Siswa tidak mengisi jawaban)'}
                              </p>
                            </div>

                            {q.essayKey && (
                              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950">
                                <span className="font-semibold">Acuan Kunci Jawaban: </span>
                                <span>{q.essayKey}</span>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-3 pt-1">
                              <label
                                htmlFor={`essay-score-${q.id}`}
                                className="text-xs font-semibold text-slate-800"
                              >
                                Input Skor Esai (0 – {q.weight}):
                              </label>
                              <input
                                id={`essay-score-${q.id}`}
                                type="number"
                                min={0}
                                max={q.weight}
                                step={0.5}
                                value={essayScores[q.id] ?? ''}
                                onChange={(e) =>
                                  setEssayScores((prev) => ({
                                    ...prev,
                                    [q.id]: e.target.value,
                                  }))
                                }
                                placeholder="Belum dinilai"
                                className="w-36 rounded-lg border border-slate-300 px-3 py-1.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {pgQuestions.length > 0 && (
                    <div className="space-y-2 border-t border-slate-200 pt-4">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Ringkasan Jawaban Pilihan Ganda ({pgQuestions.length} butir)
                      </h3>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {pgQuestions.map((q) => {
                          const ans = ansMap.get(q.id);
                          const isCorrect =
                            ans?.selectedOption && ans.selectedOption === q.correctOption;
                          return (
                            <div
                              key={q.id}
                              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                                isCorrect
                                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                                  : 'border-red-200 bg-red-50/60 text-red-900'
                              }`}
                            >
                              <span className="font-mono font-semibold">#{q.orderIndex}</span>
                              <span className="font-mono">
                                Jawab: {ans?.selectedOption ?? '-'} (Kunci: {q.correctOption})
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setGradingRow(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={savingScores}
                className="rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap"
              >
                {savingScores ? 'Menyimpan...' : 'Simpan Skor Esai'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
