import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression, parseWeekday } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

/**
 * 通用网页表格 / CSV / Excel 文本智能启发式解析器
 * Covers K12 schools, vocational colleges, self-built university systems,
 * and standard CSV/TSV templates:
 *   课程名称,星期,节次,周次,教室,教师
 *   高等数学,星期一,1-2,1-16周,教二-201,张教授
 */
export const genericTableParser: AcademicParserAdapter = {
  systemType: 'generic-table',
  displayName: '通用表格 / CSV / Excel 智能解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content.trim();
    if (!c) return 0;
    if (/课程名|课程名称/.test(c) && /星期|周[一二三四五六日]/.test(c)) {
      return 0.85;
    }
    if (/<table[\s\S]*<\/table>/i.test(c) && /星期一|周一/.test(c)) {
      return 0.65;
    }
    // Simple delimited rows with weekday & section pattern
    if (/^.+[,;\t|].*(?:星期[一二三四五六日天]|周[一二三四五六日天]|[1-7])[,;\t|].*\d+-\d+/m.test(c)) {
      return 0.72;
    }
    return 0.1;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const raw = input.content.trim();

    // Strategy A: HTML <table> grid (Mon..Sun columns)
    if (/<table/i.test(raw) && /<tr/i.test(raw)) {
      const htmlCourses = parseGenericHtmlTable(raw);
      if (htmlCourses.length > 0) {
        return {
          success: true,
          systemType: 'generic-table',
          courses: htmlCourses,
          warnings,
          rawCount: htmlCourses.length,
          detectedMeta: { schoolName: input.schoolName },
        };
      }
    }

    // Strategy B: CSV / TSV / Pipe-delimited rows
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      return {
        success: false,
        systemType: 'generic-table',
        courses: [],
        warnings: ['输入内容为空'],
        rawCount: 0,
      };
    }

    const delimiter = lines[0].includes('\t')
      ? '\t'
      : lines[0].includes('|')
        ? '|'
        : ',';

    const splitLine = (line: string): string[] => {
      if (delimiter !== ',') {
        return line.split(delimiter).map((s) => s.trim().replace(/^["']|["']$/g, ''));
      }
      // CSV quote-aware split
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    };

    // Detect optional header row
    const firstCols = splitLine(lines[0]);
    let startIndex = 0;
    let colMap = { name: 0, day: 1, section: 2, weeks: 3, room: 4, teacher: 5 };

    if (firstCols.some((c) => /课程|科目|名称/.test(c))) {
      startIndex = 1;
      const findCol = (re: RegExp, fallback: number) => {
        const idx = firstCols.findIndex((c) => re.test(c));
        return idx >= 0 ? idx : fallback;
      };
      colMap = {
        name: findCol(/课程|科目|名称/, 0),
        day: findCol(/星期|周几/, 1),
        section: findCol(/节次|时间|课节/, 2),
        weeks: findCol(/周次|起止周/, 3),
        room: findCol(/教室|地点|场地/, 4),
        teacher: findCol(/教师|老师|授课/, 5),
      };
    }

    for (let i = startIndex; i < lines.length; i++) {
      const cols = splitLine(lines[i]);
      const name = (cols[colMap.name] ?? '').trim();
      if (!name) continue;

      const day = parseWeekday(cols[colMap.day] ?? '');
      const sec = parseSectionRange(cols[colMap.section] ?? '');
      const weekRaw = cols[colMap.weeks] ?? '1-16周';
      const weeks = parseWeekExpression(weekRaw);
      const room = (cols[colMap.room] ?? '待定教室').trim() || '待定教室';
      const teacher = (cols[colMap.teacher] ?? '').trim();

      if (!day || !sec) {
        warnings.push(`第 ${i + 1} 行无法识别星期或节次: ${lines[i]}`);
        continue;
      }

      courses.push({
        name,
        dayOfWeek: day,
        startSection: sec.start,
        endSection: sec.end,
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, w) => w + 1),
        rawWeekText: weekRaw,
        room,
        teacher,
      });
    }

    return {
      success: courses.length > 0,
      systemType: 'generic-table',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};

function parseGenericHtmlTable(html: string): ParsedCourseInput[] {
  const courses: ParsedCourseInput[] = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  let dayColOffset = 1;
  let rowIndex = 0;

  while ((trMatch = trRegex.exec(html)) !== null) {
    const rowHtml = trMatch[1];
    const cells: string[] = [];
    const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = cellRegex.exec(rowHtml)) !== null) {
      cells.push(stripHtml(cm[1]));
    }
    if (cells.length < 5) continue;

    // Header row detection
    const monIdx = cells.findIndex((c) => /星期一|周一|Mon/i.test(c));
    if (monIdx >= 0) {
      dayColOffset = monIdx;
      continue;
    }

    rowIndex++;
    const labelSec = parseSectionRange(cells[0] ?? '') ?? {
      start: (rowIndex - 1) * 2 + 1,
      end: rowIndex * 2,
    };

    for (let d = 0; d < 7; d++) {
      const cell = (cells[dayColOffset + d] ?? '').trim();
      if (!cell || cell.length < 2) continue;
      const lines = cell
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const name = lines[0];
      const joined = lines.slice(1).join(' ');
      const weekMatch = joined.match(/(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*周(?:\([单双]\)|[单双])?)/);
      const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');
      const secMatch = joined.match(/(\d{1,2}-\d{1,2})节/);
      const sec = parseSectionRange(secMatch?.[1] ?? '') ?? labelSec;

      const room =
        lines.find((l, idx) => idx > 0 && /楼|教|室|馆|场/.test(l)) ??
        lines[2] ??
        '待定教室';
      const teacher =
        lines.find((l, idx) => idx > 0 && l !== room && !/周|节/.test(l)) ??
        lines[1] ??
        '';

      courses.push({
        name,
        dayOfWeek: d + 1,
        startSection: sec.start,
        endSection: sec.end,
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, w) => w + 1),
        rawWeekText: weekMatch?.[1],
        room,
        teacher,
      });
    }
  }

  return courses;
}

export function generateCsvTemplate(): string {
  return [
    '课程名称,星期,节次,周次,教室,教师',
    '高等数学(上),星期一,1-2,1-16周,教二-201,张明远',
    '数据结构与算法,星期二,3-4,1-16周,信息楼-A305,李清照',
    '大学物理实验,星期四,5-6,2-16周(双),理科实验楼-B102,王振华',
  ].join('\n');
}
