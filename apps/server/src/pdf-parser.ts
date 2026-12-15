import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  defaultParserRegistry,
  parseSectionRange,
  parseWeekExpression,
  parseWeekday,
  type ParsedCourseInput,
} from '@qingke/core';

export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  page: number;
}

export interface PdfParseOutput {
  success: boolean;
  strategy: 'grid-2d' | 'list-rows' | 'text-fallback' | 'scanned-image' | 'empty';
  courses: ParsedCourseInput[];
  pageCount: number;
  extractedChars: number;
  detectedSchoolName?: string;
  warnings: string[];
  rawTextPreview: string;
}

const require = createRequire(import.meta.url);

function resolvePdfJsAssetDir(subDir: 'cmaps' | 'standard_fonts'): string | undefined {
  try {
    const pkgPath = require.resolve('pdfjs-dist/package.json');
    const dir = path.join(path.dirname(pkgPath), subDir) + path.sep;
    if (fs.existsSync(dir)) return dir;
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Extract all positioned text items (x, y, text) from a PDF buffer using pdfjs-dist.
 * Configured with CJK CMaps so Chinese university exported PDFs decode cleanly.
 */
export async function extractPdfTextItems(pdfBuffer: Uint8Array): Promise<{
  items: PdfTextItem[];
  pageCount: number;
}> {
  // Dynamically import legacy Node-friendly build of pdfjs-dist
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const cMapUrl = resolvePdfJsAssetDir('cmaps');
  const standardFontDataUrl = resolvePdfJsAssetDir('standard_fonts');

  const loadingTask = pdfjs.getDocument({
    data: pdfBuffer,
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  });

  const doc = await loadingTask.promise;
  const items: PdfTextItem[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    for (const raw of content.items) {
      if (!('str' in raw)) continue;
      const text = String(raw.str || '').trim();
      if (!text) continue;
      const tr = raw.transform || [1, 0, 0, 1, 0, 0];
      items.push({
        text,
        x: Number(tr[4] || 0),
        y: Number(tr[5] || 0),
        width: Number(raw.width || 0),
        height: Number(raw.height || Math.abs(tr[3] || 10)),
        page: p,
      });
    }
  }

  await doc.destroy();
  return { items, pageCount: doc.numPages };
}

/**
 * Core coordinate-aware PDF timetable recognizer.
 * Exposed cleanly for both live PDF uploads and direct unit testing!
 */
export function parsePdfTextItems(
  items: PdfTextItem[],
  pageCount = 1,
  hintSchoolName?: string
): PdfParseOutput {
  const warnings: string[] = [];
  const totalChars = items.reduce((acc, it) => acc + it.text.length, 0);

  if (totalChars < 8) {
    return {
      success: false,
      strategy: 'scanned-image',
      courses: [],
      pageCount,
      extractedChars: totalChars,
      warnings: [
        '该 PDF 中未检测到可选文字（可能是纯图片扫描件）。请导出教务系统原生文字版 PDF，或将课表截图上传 AI 识别。',
      ],
      rawTextPreview: '',
    };
  }

  // Group lines top-to-bottom across pages for title detection & text fallback
  const linesByPage = groupItemsIntoLines(items);
  const allLineTexts = linesByPage.flat().map((l) => l.text);
  const rawTextPreview = allLineTexts.slice(0, 25).join('\n');

  // Auto-detect school name from top heading lines
  let detectedSchoolName = hintSchoolName?.trim() || undefined;
  if (!detectedSchoolName) {
    for (const line of allLineTexts.slice(0, 5)) {
      const m = line.match(/([\u4e00-\u9fa5A-Za-z]{2,18}(?:大学|学院|中学|小学|学校|职院))/);
      if (m) {
        detectedSchoolName = m[1];
        break;
      }
    }
  }

  // Stage 1: 2D Spatial Weekly Grid Matrix Reconstruction (page by page)
  const gridCourses: ParsedCourseInput[] = [];
  for (let p = 1; p <= pageCount; p++) {
    const pageItems = items.filter((it) => it.page === p);
    const parsedPage = parsePageAs2DGrid(pageItems);
    gridCourses.push(...parsedPage);
  }

  if (gridCourses.length > 0) {
    return {
      success: true,
      strategy: 'grid-2d',
      courses: deduplicateCourses(gridCourses),
      pageCount,
      extractedChars: totalChars,
      detectedSchoolName,
      warnings,
      rawTextPreview,
    };
  }

  // Stage 2: Row / List-style PDF Schedule Parser
  const listCourses = parseLinesAsScheduleList(allLineTexts);
  if (listCourses.length > 0) {
    return {
      success: true,
      strategy: 'list-rows',
      courses: deduplicateCourses(listCourses),
      pageCount,
      extractedChars: totalChars,
      detectedSchoolName,
      warnings,
      rawTextPreview,
    };
  }

  // Stage 3: Delegate raw extracted text to @qingke/core universal parser registry
  const fallbackRes = defaultParserRegistry.parseAuto({
    content: allLineTexts.join('\n'),
    schoolName: detectedSchoolName,
  });
  if (fallbackRes.success && fallbackRes.courses.length > 0) {
    return {
      success: true,
      strategy: 'text-fallback',
      courses: deduplicateCourses(fallbackRes.courses),
      pageCount,
      extractedChars: totalChars,
      detectedSchoolName,
      warnings: fallbackRes.warnings,
      rawTextPreview,
    };
  }

  return {
    success: false,
    strategy: 'empty',
    courses: [],
    pageCount,
    extractedChars: totalChars,
    detectedSchoolName,
    warnings: [
      '已提取 PDF 文本，但未能匹配标准周课表或列表格式。建议确认上传的是学期个人课表 PDF。',
    ],
    rawTextPreview,
  };
}

interface TextLine {
  y: number;
  items: PdfTextItem[];
  text: string;
}

function groupItemsIntoLines(items: PdfTextItem[]): TextLine[][] {
  const byPage = new Map<number, PdfTextItem[]>();
  for (const it of items) {
    const arr = byPage.get(it.page) || [];
    arr.push(it);
    byPage.set(it.page, arr);
  }

  const result: TextLine[][] = [];
  for (const pageItems of byPage.values()) {
    const sorted = [...pageItems].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: TextLine[] = [];
    for (const item of sorted) {
      const existing = lines.find((l) => Math.abs(l.y - item.y) <= 4.5);
      if (existing) {
        existing.items.push(item);
      } else {
        lines.push({ y: item.y, items: [item], text: '' });
      }
    }
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      l.text = l.items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
    }
    result.push(lines);
  }
  return result;
}

/**
 * Reconstruct a 2D Mon..Sun timetable grid from PDF (x, y) coordinates.
 */
function parsePageAs2DGrid(pageItems: PdfTextItem[]): ParsedCourseInput[] {
  if (pageItems.length === 0) return [];

  // 1. Locate weekday header row (>= 5 distinct weekdays sharing similar Y coordinate)
  const dayCandidates: Array<{ dayOfWeek: number; item: PdfTextItem }> = [];
  for (const it of pageItems) {
    const t = it.text.trim();
    if (t.length > 14) continue;
    if (/^(?:星期[一二三四五六日天]|周[一二三四五六日天]|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(t)) {
      const d = parseWeekday(t);
      if (d) dayCandidates.push({ dayOfWeek: d, item: it });
    }
  }

  // Cluster candidates by Y coordinate (±10pt) to find the true table header row
  let headerCols: Array<{ dayOfWeek: number; xCenter: number; y: number }> = [];
  for (const cand of dayCandidates) {
    const rowGroup = dayCandidates.filter((c) => Math.abs(c.item.y - cand.item.y) <= 10);
    const byDay = new Map<number, { dayOfWeek: number; xCenter: number; y: number }>();
    for (const rc of rowGroup) {
      if (!byDay.has(rc.dayOfWeek)) {
        byDay.set(rc.dayOfWeek, {
          dayOfWeek: rc.dayOfWeek,
          xCenter: rc.item.x + rc.item.width / 2,
          y: rc.item.y,
        });
      }
    }
    if (byDay.size >= 5 && byDay.size > headerCols.length) {
      headerCols = Array.from(byDay.values()).sort((a, b) => a.xCenter - b.xCenter);
    }
  }

  if (headerCols.length < 5) {
    return [];
  }

  const headerY = headerCols[0].y;
  const colStep =
    headerCols.length >= 2
      ? (headerCols[headerCols.length - 1].xCenter - headerCols[0].xCenter) / (headerCols.length - 1)
      : 80;
  const leftBoundaryX = headerCols[0].xCenter - colStep * 0.52;

  // Build X intervals for each weekday column
  const colBands = headerCols.map((col, idx) => {
    const prevMid = idx === 0 ? leftBoundaryX : (headerCols[idx - 1].xCenter + col.xCenter) / 2;
    const nextMid =
      idx === headerCols.length - 1
        ? col.xCenter + colStep * 0.65
        : (col.xCenter + headerCols[idx + 1].xCenter) / 2;
    return {
      dayOfWeek: col.dayOfWeek,
      xMin: prevMid,
      xMax: nextMid,
    };
  });

  // 2. Locate section rows on the left rail (x < leftBoundaryX, y < headerY - 4)
  const leftItems = pageItems
    .filter((it) => it.x + it.width * 0.5 <= leftBoundaryX + 12 && it.y < headerY - 4)
    .sort((a, b) => b.y - a.y);

  const sectionMarkers: Array<{ start: number; end: number; y: number }> = [];
  for (const it of leftItems) {
    const t = it.text.replace(/\s+/g, '');
    if (/^(上午|下午|晚上|中午|节次|时间)$/.test(t)) continue;
    const range = parseSectionRange(t);
    if (range) {
      sectionMarkers.push({ start: range.start, end: range.end, y: it.y });
      continue;
    }
    const single = t.match(/^第?(\d{1,2})节?$/);
    if (single) {
      const n = parseInt(single[1], 10);
      if (n >= 1 && n <= 16) {
        sectionMarkers.push({ start: n, end: n, y: it.y });
        continue;
      }
    }
    const cnBig = t.match(/^第([一二三四五六])大?节$/);
    if (cnBig) {
      const idx = '一二三四五六'.indexOf(cnBig[1]) + 1;
      sectionMarkers.push({ start: (idx - 1) * 2 + 1, end: idx * 2, y: it.y });
    }
  }

  // Merge duplicate Y markers
  const uniqueRows: Array<{ start: number; end: number; y: number }> = [];
  for (const sm of sectionMarkers.sort((a, b) => b.y - a.y)) {
    if (!uniqueRows.some((u) => Math.abs(u.y - sm.y) <= 8)) {
      uniqueRows.push(sm);
    }
  }

  // 3. Assign every course text item below headerY into its weekday column
  const bodyItems = pageItems.filter(
    (it) => it.y < headerY - 4 && it.x + it.width * 0.35 >= leftBoundaryX
  );

  const courses: ParsedCourseInput[] = [];
  for (const col of colBands) {
    const colItems = bodyItems
      .filter((it) => {
        const cx = it.x + Math.min(it.width * 0.4, 24);
        return cx >= col.xMin && cx < col.xMax;
      })
      .sort((a, b) => b.y - a.y || a.x - b.x);

    if (colItems.length === 0) continue;

    // Group column items into visual lines (y tolerance ±4pt)
    const colLines: Array<{ y: number; text: string }> = [];
    for (const it of colItems) {
      const found = colLines.find((l) => Math.abs(l.y - it.y) <= 4.5);
      if (found) {
        found.text = `${found.text} ${it.text}`.trim();
      } else {
        colLines.push({ y: it.y, text: it.text });
      }
    }

    // Cluster vertically adjacent lines into individual course cards (gap > 22pt splits cards)
    const cards: Array<{ yTop: number; yBottom: number; lines: string[] }> = [];
    for (const line of colLines) {
      const prev = cards[cards.length - 1];
      const lineGap = prev ? prev.yBottom - line.y : 999;
      if (prev && lineGap <= 22) {
        prev.lines.push(line.text);
        prev.yBottom = line.y;
      } else {
        cards.push({ yTop: line.y, yBottom: line.y, lines: [line.text] });
      }
    }

    for (const card of cards) {
      const parsed = extractCourseFromLines(card.lines, col.dayOfWeek, card.yTop, card.yBottom, uniqueRows);
      if (parsed) courses.push(parsed);
    }
  }

  return courses;
}

function extractCourseFromLines(
  lines: string[],
  dayOfWeek: number,
  yTop: number,
  yBottom: number,
  rowMarkers: Array<{ start: number; end: number; y: number }>
): ParsedCourseInput | null {
  const cleanedLines = lines.map((l) => l.trim()).filter((l) => l.length > 0);
  if (cleanedLines.length === 0) return null;

  const first = cleanedLines[0];
  if (/^(午休|晚休|自习|备注|打印时间|注[:：]|合计)/.test(first)) return null;

  const joined = cleanedLines.join(' ');
  const weekMatch = joined.match(
    /(第?\s*\d+(?:-\d+)?(?:[,，、]\d+(?:-\d+)?)*\s*(?:周|w)(?:\s*[（(](?:[单双]周?|odd|even)[）)]|[单双]周?)?)/i
  );
  const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');

  const explicitSecMatch = joined.match(/[\[（(]?\s*(?:第)?(\d{1,2}\s*[-~～]\s*\d{1,2})\s*(?:节|sec)\s*[\]）)]?/i);
  let sec = explicitSecMatch ? parseSectionRange(explicitSecMatch[1]) : null;

  // Infer section from nearest Y row marker(s) if not explicitly written inside cell
  if (!sec && rowMarkers.length > 0) {
    let bestTop = rowMarkers[0];
    let bestTopDist = Math.abs(rowMarkers[0].y - yTop);
    let bestBot = rowMarkers[0];
    let bestBotDist = Math.abs(rowMarkers[0].y - yBottom);
    for (const rm of rowMarkers) {
      const dt = Math.abs(rm.y - yTop);
      if (dt < bestTopDist) {
        bestTopDist = dt;
        bestTop = rm;
      }
      const db = Math.abs(rm.y - yBottom);
      if (db < bestBotDist) {
        bestBotDist = db;
        bestBot = rm;
      }
    }
    const s = Math.min(bestTop.start, bestBot.start);
    const e = Math.max(bestTop.end, bestBot.end, s + 1);
    sec = { start: s, end: Math.min(16, e) };
  }

  if (!sec) {
    sec = { start: 1, end: 2 };
  }

  // Extract course name cleanly
  const name = first
    .replace(/(第?\s*\d+(?:-\d+)?\s*(?:周|w).*)$/i, '')
    .replace(/[\[（(]?\d{1,2}-\d{1,2}节[\]）)]?/, '')
    .replace(/@.*$/, '')
    .trim();
  if (!name || name.length < 2) return null;

  let room = '';
  for (const l of cleanedLines) {
    const atMatch = l.match(/@([^\s,，]+)/);
    if (atMatch) {
      room = atMatch[1].trim();
      break;
    }
    if (/(?:教室|地点)[：:]/.test(l)) {
      room = l.replace(/^.*?(?:教室|地点)[：:]\s*/, '').trim();
      break;
    }
    if (l !== first && /(?:楼|教|室|馆|场|中心|实验|Room|Bldg|[A-Za-z]-?\d{2,4})/i.test(l) && !/周/.test(l)) {
      room = l;
      break;
    }
  }

  let teacher = '';
  for (const l of cleanedLines.slice(1)) {
    if (/(?:教师|老师)[：:]/.test(l)) {
      teacher = l.replace(/^.*?(?:教师|老师)[：:]\s*/, '').trim();
      break;
    }
    if (l !== room && !/@|周|节|\d+-\d+/.test(l) && l.length <= 18) {
      teacher = l;
      break;
    }
  }

  return {
    name,
    dayOfWeek,
    startSection: sec.start,
    endSection: sec.end,
    weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
    rawWeekText: weekMatch?.[1],
    room: room || '待定教室',
    teacher,
  };
}

/**
 * Fallback Stage 2: parse horizontal list-style PDF lines such as:
 *   "高等数学  星期一  1-2节  1-16周  明德楼-201  张明远"
 */
function parseLinesAsScheduleList(lines: string[]): ParsedCourseInput[] {
  const courses: ParsedCourseInput[] = [];
  for (const line of lines) {
    const dayMatch = line.match(/(星期[一二三四五六日天]|周[一二三四五六日天]|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b)/i);
    const secMatch = line.match(/(?:第)?(\d{1,2}\s*[-~～]\s*\d{1,2})\s*(?:节|sec)/i);
    if (!dayMatch || !secMatch) continue;

    const day = parseWeekday(dayMatch[1]);
    const sec = parseSectionRange(secMatch[1]);
    if (!day || !sec) continue;

    const weekMatch = line.match(
      /(第?\s*\d+(?:-\d+)?(?:[,，、]\d+(?:-\d+)?)*\s*(?:周|w)(?:\s*[（(](?:[单双]周?|odd|even)[）)]|[单双]周?)?)/i
    );
    const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');

    const beforeDay = line.slice(0, line.indexOf(dayMatch[0])).trim();
    const afterAll = line
      .replace(beforeDay, '')
      .replace(dayMatch[0], '')
      .replace(secMatch[0], '')
      .replace(weekMatch?.[0] ?? '', '')
      .trim();

    const tokens = afterAll.split(/\s+/).filter(Boolean);
    const room = tokens[0]?.replace(/^@/, '') || '待定教室';
    const teacher = tokens.slice(1).join(' ');

    if (beforeDay.length >= 2) {
      courses.push({
        name: beforeDay.replace(/^\d+[\.\s、]+/, '').trim(),
        dayOfWeek: day,
        startSection: sec.start,
        endSection: sec.end,
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
        rawWeekText: weekMatch?.[1],
        room,
        teacher,
      });
    }
  }
  return courses;
}

function deduplicateCourses(list: ParsedCourseInput[]): ParsedCourseInput[] {
  const seen = new Set<string>();
  const out: ParsedCourseInput[] = [];
  for (const c of list) {
    const key = `${c.name}|${c.dayOfWeek}|${c.startSection}-${c.endSection}|${c.room}|${c.weeks.join(',')}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(c);
    }
  }
  return out;
}

export async function parsePdfBuffer(
  pdfBuffer: Uint8Array,
  hintSchoolName?: string
): Promise<PdfParseOutput> {
  const { items, pageCount } = await extractPdfTextItems(pdfBuffer);
  return parsePdfTextItems(items, pageCount, hintSchoolName);
}

/**
 * Generates a real, standards-compliant minimal binary PDF containing a 2D Mon-Fri
 * timetable grid so users can download & immediately test PDF upload parsing!
 */
export function buildSampleSchedulePdfBuffer(): Buffer {
  const drawText = (x: number, y: number, size: number, text: string) =>
    `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`;

  const cmds: string[] = [
    drawText(45, 760, 14, 'QingKe Demo University - Fall 2026 Schedule'),
    // Weekday headers (Y = 720)
    drawText(45, 720, 10, 'Sec'),
    drawText(110, 720, 10, 'Mon'),
    drawText(205, 720, 10, 'Tue'),
    drawText(300, 720, 10, 'Wed'),
    drawText(395, 720, 10, 'Thu'),
    drawText(490, 720, 10, 'Fri'),
    // Section left rail
    drawText(45, 670, 10, '1-2'),
    drawText(45, 580, 10, '3-4'),
    drawText(45, 490, 10, '5-6'),
    // Mon 1-2
    drawText(105, 675, 10, 'Advanced Calculus'),
    drawText(105, 661, 9, '1-16w @BldgA-201'),
    drawText(105, 648, 9, 'Prof. Zhang'),
    // Tue 3-4
    drawText(200, 585, 10, 'Data Structures'),
    drawText(200, 571, 9, '1-16w @Info-305'),
    drawText(200, 558, 9, 'Prof. Li'),
    // Wed 1-2
    drawText(295, 675, 10, 'Linear Algebra'),
    drawText(295, 661, 9, '1-15w(odd) @Sci-108'),
    drawText(295, 648, 9, 'Prof. Wang'),
    // Thu 5-6
    drawText(390, 495, 10, 'AI Fundamentals'),
    drawText(390, 481, 9, '1-16w @Lab-402'),
    drawText(390, 468, 9, 'Prof. Chen'),
    // Fri 3-4
    drawText(485, 585, 10, 'Product Design'),
    drawText(485, 571, 9, '2-16w(even) @Art-206'),
    drawText(485, 558, 9, 'Prof. Lin'),
  ];

  const stream = cmds.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
