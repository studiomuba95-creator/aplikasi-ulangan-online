import { jsPDF } from 'jspdf';

export interface ExamCardConfig {
  schoolName: string;
  cardTitle: string;
  examName: string;
  academicYear: string;
  scheduleText: string;
  locationText: string;
  sessionText: string;
  selectedExamId: string;
  showPassword: boolean;
  showToken: boolean;
  showPhotoBox: boolean;
  showSignature: boolean;
  signerCityDate: string;
  signerTitle: string;
  signerName: string;
  signerNip: string;
  notes: string;
}

export interface PrintableStudentCard {
  id: string;
  fullName: string;
  identityNumber: string;
  className: string;
  passwordText: string;
  tokenText?: string;
}

function toPdfSafeText(input: string): string {
  return String(input ?? '')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('·', '|')
    .replaceAll('×', 'x')
    .replace(/[^\x20-\xFF]/g, '');
}

function drawTruncatedOrWrappedLines(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  maxLines: number,
  lineHeight: number,
): number {
  const safe = toPdfSafeText(text).trim() || '-';
  const lines = doc.splitTextToSize(safe, maxWidth) as string[];
  const clipped = lines.slice(0, maxLines);
  if (lines.length > maxLines && clipped.length > 0) {
    const last = clipped[clipped.length - 1];
    clipped[clipped.length - 1] = last.length > 3 ? `${last.slice(0, -3)}...` : last;
  }
  doc.text(clipped, x, y, { lineHeightFactor: 1.15 });
  return clipped.length * lineHeight;
}

export function generateExamCardsPdf(
  students: PrintableStudentCard[],
  config: ExamCardConfig,
  filenameSuffix = 'Semua_Kelas',
): void {
  if (students.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const marginX = 10;
  const marginY = 10;
  const gapX = 6;
  const gapY = 6;
  const cardW = 92; // (210 - 20 - 6) / 2
  const cardH = 88; // 10 + 3*88 + 2*6 = 286mm <= 297mm
  const cardsPerPage = 6;

  students.forEach((student, index) => {
    if (index > 0 && index % cardsPerPage === 0) {
      doc.addPage('a4', 'portrait');
    }

    const slot = index % cardsPerPage;
    const col = slot % 2;
    const row = Math.floor(slot / 2);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    // Garis potong halus di luar kartu & bingkai utama kartu
    doc.setDrawColor(180, 192, 210);
    doc.setLineDashPattern([1.5, 1.5], 0);
    doc.rect(x - 1, y - 1, cardW + 2, cardH + 2);
    doc.setLineDashPattern([], 0);

    doc.setDrawColor(16, 42, 86);
    doc.setLineWidth(0.35);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

    // Header Navy Kartu
    doc.setFillColor(16, 42, 86);
    doc.rect(x, y, cardW, 13.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const schoolLines = doc.splitTextToSize(
      toPdfSafeText(config.schoolName.toUpperCase() || 'SEKOLAH CENDEKIA CBT'),
      cardW - 6,
    ) as string[];
    doc.text(schoolLines[0] ?? 'SEKOLAH CENDEKIA CBT', x + cardW / 2, y + 4.8, {
      align: 'center',
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(56, 189, 248);
    const titleText = toPdfSafeText(
      config.cardTitle.toUpperCase() || 'KARTU PESERTA UJIAN ONLINE',
    );
    const titleLines = doc.splitTextToSize(titleText, cardW - 6) as string[];
    doc.text(titleLines[0] ?? 'KARTU PESERTA UJIAN', x + cardW / 2, y + 8.6, {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(226, 232, 240);
    const subBanner = toPdfSafeText(
      [config.examName, config.academicYear].filter(Boolean).join(' - '),
    );
    const subLines = doc.splitTextToSize(subBanner || 'Ujian Berbasis Komputer', cardW - 6) as string[];
    doc.text(subLines[0] ?? '', x + cardW / 2, y + 12, { align: 'center' });

    // Area Foto (Opsional)
    const contentStartX = config.showPhotoBox ? x + 23.5 : x + 3.5;
    const contentWidth = config.showPhotoBox ? cardW - 26.5 : cardW - 7;

    if (config.showPhotoBox) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineDashPattern([1, 1], 0);
      doc.rect(x + 3.5, y + 16, 17.5, 23);
      doc.setLineDashPattern([], 0);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('PAS FOTO', x + 12.25, y + 26.5, { align: 'center' });
      doc.text('3 x 4', x + 12.25, y + 30, { align: 'center' });
    }

    // Tabel Informasi Peserta
    let curY = y + 18.2;
    const labelW = 19;
    const valueX = contentStartX + labelW;
    const valueMaxW = contentWidth - labelW;

    const addField = (
      label: string,
      value: string,
      opts?: { mono?: boolean; bold?: boolean; maxLines?: number },
    ) => {
      if (curY > y + 63.5) return;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(100, 116, 139);
      doc.text(toPdfSafeText(label), contentStartX, curY);
      doc.text(':', valueX - 2, curY);

      doc.setFont(opts?.mono ? 'courier' : 'helvetica', opts?.bold ? 'bold' : 'normal');
      doc.setFontSize(opts?.mono ? 7.6 : 7.3);
      doc.setTextColor(23, 43, 77);
      const usedH = drawTruncatedOrWrappedLines(
        doc,
        value,
        valueX,
        curY,
        valueMaxW,
        opts?.maxLines ?? 1,
        3.5,
      );
      curY += Math.max(4.4, usedH + 1.1);
    };

    addField('Nama', student.fullName, { bold: true, maxLines: 2 });
    addField('No. Induk', student.identityNumber, { mono: true, bold: true });
    addField('Kelas', student.className || '-', { bold: true });
    if (config.showPassword) {
      addField('Kata Sandi', student.passwordText || '-', { mono: true, bold: true });
    }
    if (config.scheduleText.trim()) {
      addField('Tanggal/Jam', config.scheduleText, { maxLines: 2 });
    }
    if (config.locationText.trim()) {
      const locValue = config.sessionText.trim()
        ? `${config.locationText} (${config.sessionText})`
        : config.locationText;
      addField('Lokasi/Ruang', locValue, { maxLines: 2 });
    } else if (config.sessionText.trim()) {
      addField('Sesi', config.sessionText);
    }
    if (config.showToken && student.tokenText) {
      addField('Token Ujian', student.tokenText, { mono: true, bold: true });
    }

    // Garis pemisah bagian bawah
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(x + 3, y + 66, x + cardW - 3, y + 66);

    // Catatan & Tanda Tangan Panitia
    const notesWidth = config.showSignature ? 48 : cardW - 7;
    if (config.notes.trim()) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(16, 42, 86);
      doc.text('Catatan:', x + 3.5, y + 69.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.1);
      doc.setTextColor(100, 116, 139);
      drawTruncatedOrWrappedLines(doc, config.notes, x + 3.5, y + 72.5, notesWidth, 4, 2.8);
    }

    if (config.showSignature) {
      const sigX = x + cardW - 3.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(71, 85, 105);
      if (config.signerCityDate.trim()) {
        doc.text(toPdfSafeText(config.signerCityDate), sigX, y + 69.5, { align: 'right' });
      }
      doc.text(toPdfSafeText(config.signerTitle || 'Panitia Ujian'), sigX, y + 72.4, {
        align: 'right',
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(16, 42, 86);
      doc.text(toPdfSafeText(config.signerName || 'Administrator'), sigX, y + 82.8, {
        align: 'right',
      });
      if (config.signerNip.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.8);
        doc.setTextColor(100, 116, 139);
        doc.text(toPdfSafeText(`NIP. ${config.signerNip}`), sigX, y + 85.4, { align: 'right' });
      }
    }
  });

  const cleanSuffix = filenameSuffix.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Semua_Kelas';
  doc.save(`Kartu_Peserta_Ujian_${cleanSuffix}.pdf`);
}
