import { Document, Packer, Paragraph, TextRun } from 'docx';
import mammoth from 'mammoth';
import type { OptionKey, QuestionType } from '../types/cbt';

export interface ParsedDocxQuestion {
  tempId: string;
  sourceLabel: string;
  type: QuestionType;
  weight: number;
  prompt: string;
  imageDataUrl: string | null;
  options: Record<OptionKey, string>;
  correctOption: OptionKey | '';
  essayKey: string;
  issues: string[];
  isValid: boolean;
}

const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

export function validateParsedQuestion(
  q: Omit<ParsedDocxQuestion, 'issues' | 'isValid'>,
): { issues: string[]; isValid: boolean } {
  const issues: string[] = [];

  if (!q.prompt.trim()) {
    issues.push('Teks pertanyaan masih kosong.');
  }
  if (!Number.isFinite(q.weight) || q.weight <= 0) {
    issues.push('Bobot soal harus lebih besar dari 0.');
  }

  if (q.type === 'PG') {
    const missingOpts = OPTION_KEYS.filter((k) => !q.options[k]?.trim());
    if (missingOpts.length > 0) {
      issues.push(`Opsi jawaban belum lengkap (${missingOpts.join(', ')} kosong).`);
    }
    if (!q.correctOption || !OPTION_KEYS.includes(q.correctOption)) {
      issues.push('Kunci jawaban Pilihan Ganda belum diisi atau bukan A–E.');
    }
  } else {
    if (!q.essayKey.trim()) {
      issues.push('Kunci / poin utama jawaban esai masih kosong.');
    }
  }

  return { issues, isValid: issues.length === 0 };
}

export async function downloadWordTemplate(): Promise<void> {
  const lines = [
    '[SOAL 1]',
    '[TIPE: PG]',
    '[BOBOT: 2]',
    '[KUNCI: C]',
    'Pertanyaan pilihan ganda... (contoh: Ibu kota Provinsi Jawa Barat adalah ...)',
    'A. Opsi A',
    'B. Opsi B',
    'C. Opsi C',
    'D. Opsi D',
    'E. Opsi E',
    '',
    '[SOAL 2]',
    '[TIPE: ESAI]',
    '[BOBOT: 10]',
    '[KUNCI: Poin utama jawaban esai...]',
    'Pertanyaan esai... (contoh: Jelaskan langkah-langkah melakukan konfigurasi IP statis!)',
    '',
    '[SOAL 3]',
    '[TIPE: PG]',
    '[BOBOT: 2]',
    '[KUNCI: B]',
    'Tuliskan pertanyaan pilihan ganda berikutnya di sini (dapat menyisipkan gambar tepat di bawah baris pertanyaan).',
    'A. Pilihan pertama',
    'B. Pilihan kedua',
    'C. Pilihan ketiga',
    'D. Pilihan keempat',
    'E. Pilihan kelima',
  ];

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: lines.map(
          (line) =>
            new Paragraph({
              spacing: { after: line === '' ? 160 : 80 },
              children: [
                new TextRun({
                  text: line,
                  font: 'Calibri',
                  size: 22,
                }),
              ],
            }),
        ),
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Template_Soal_CendekiaCBT.docx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface ExtractedBlockToken {
  kind: 'text' | 'image';
  value: string;
}

function extractTokensFromHtml(html: string): ExtractedBlockToken[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const tokens: ExtractedBlockToken[] = [];

  function walkBlock(node: Node): void {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toUpperCase();

      if (tag === 'IMG') {
        const src = el.getAttribute('src') ?? '';
        if (src.startsWith('data:image/')) {
          tokens.push({ kind: 'image', value: src });
        }
        return;
      }

      if (tag === 'P' || tag === 'LI' || tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4' || tag === 'TR') {
        // Extract any images inside paragraph first or after text
        const imgs = el.querySelectorAll('img');
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('img').forEach((img) => img.remove());

        // Handle <br> as newline
        clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
        const text = (clone.textContent ?? '').replace(/\u00a0/g, ' ');
        text.split(/\r?\n/).forEach((line) => {
          const trimmed = line.trim();
          if (trimmed) {
            tokens.push({ kind: 'text', value: trimmed });
          }
        });
        imgs.forEach((img) => {
          const src = img.getAttribute('src') ?? '';
          if (src.startsWith('data:image/')) {
            tokens.push({ kind: 'image', value: src });
          }
        });
        return;
      }

      Array.from(el.childNodes).forEach(walkBlock);
    } else if (node.nodeType === Node.TEXT_NODE) {
      const trimmed = (node.textContent ?? '').replace(/\u00a0/g, ' ').trim();
      if (trimmed) {
        tokens.push({ kind: 'text', value: trimmed });
      }
    }
  }

  Array.from(doc.body.childNodes).forEach(walkBlock);
  return tokens;
}

export async function parseWordDocxFile(file: File): Promise<ParsedDocxQuestion[]> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const tokens = extractTokensFromHtml(result.value);

  const blocks: Array<{ label: string; tokens: ExtractedBlockToken[] }> = [];
  let current: { label: string; tokens: ExtractedBlockToken[] } | null = null;

  for (const token of tokens) {
    if (token.kind === 'text') {
      const headerMatch = token.value.match(/^\[SOAL\s*(.*?)\]$/i);
      if (headerMatch) {
        if (current) blocks.push(current);
        current = {
          label: token.value,
          tokens: [],
        };
        continue;
      }
    }
    if (!current) {
      // Abaikan teks pengantar sebelum [SOAL 1] jika ada, kecuali jika tidak ada marker sama sekali
      continue;
    }
    current.tokens.push(token);
  }
  if (current) blocks.push(current);

  if (blocks.length === 0) {
    throw new Error(
      'Format soal tidak dikenali. Pastikan setiap soal diawali penanda [SOAL 1], [SOAL 2], dan seterusnya sesuai template.',
    );
  }

  return blocks.map((block, index) => {
    let type: QuestionType = 'PG';
    let weight = 2;
    let hasExplicitType = false;
    let rawKey = '';
    let imageDataUrl: string | null = null;
    const promptLines: string[] = [];
    const options: Record<OptionKey, string> = { A: '', B: '', C: '', D: '', E: '' };

    for (const token of block.tokens) {
      if (token.kind === 'image') {
        if (!imageDataUrl) {
          imageDataUrl = token.value;
        }
        continue;
      }

      const line = token.value;

      const tipeMatch = line.match(/^\[TIPE\s*:\s*(.*?)\]$/i);
      if (tipeMatch) {
        const val = tipeMatch[1].trim().toUpperCase();
        if (val === 'ESAI' || val === 'ESSAY') {
          type = 'ESAI';
          hasExplicitType = true;
          if (weight === 2) weight = 10;
        } else if (val === 'PG' || val === 'PILIHAN GANDA') {
          type = 'PG';
          hasExplicitType = true;
        }
        continue;
      }

      const bobotMatch = line.match(/^\[BOBOT\s*:\s*(.*?)\]$/i);
      if (bobotMatch) {
        const parsedWeight = Number(bobotMatch[1].replace(',', '.').trim());
        weight = Number.isFinite(parsedWeight) ? parsedWeight : 0;
        continue;
      }

      const kunciMatch = line.match(/^\[KUNCI\s*:\s*(.*?)\]$/i);
      if (kunciMatch) {
        rawKey = kunciMatch[1].trim();
        continue;
      }

      const optionMatch = line.match(/^([A-E])[.)]\s*(.*)$/i);
      if (optionMatch && (!hasExplicitType || type === 'PG')) {
        const optKey = optionMatch[1].toUpperCase() as OptionKey;
        options[optKey] = optionMatch[2].trim();
        continue;
      }

      promptLines.push(line);
    }

    const normalizedCorrectOption =
      type === 'PG' && OPTION_KEYS.includes(rawKey.toUpperCase() as OptionKey)
        ? (rawKey.toUpperCase() as OptionKey)
        : '';

    const base: Omit<ParsedDocxQuestion, 'issues' | 'isValid'> = {
      tempId: `docx_${index}_${Date.now()}`,
      sourceLabel: block.label || `[SOAL ${index + 1}]`,
      type,
      weight,
      prompt: promptLines.join('\n').trim(),
      imageDataUrl,
      options,
      correctOption: normalizedCorrectOption,
      essayKey: type === 'ESAI' ? rawKey : '',
    };

    const validation = validateParsedQuestion(base);
    return {
      ...base,
      ...validation,
    };
  });
}
