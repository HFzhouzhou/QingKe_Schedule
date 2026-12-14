import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression, parseWeekday } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

/**
 * 青果教务系统解析器 (Kingosoft)
 * Widely used in universities & vocational colleges across China.
 * Typical format:
 *   HTML table with cells like:
 *     数据结构 [3.0学分]
 *     张教授 1-16周(1-2节) 教学楼B204
 *   OR Kingosoft JSON `{ rows: [...] }` / `Pri_StuSel` table.
 */
export const qingguoParser: AcademicParserAdapter = {
  systemType: 'qingguo',
  displayName: '青果教务系统解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content;
    const url = (input.url ?? '').toLowerCase();
    if (/kingosoft|Pri_StuSel|jwweb\/znpk/i.test(c) || /jwweb|kingosoft|pri_stusel/i.test(url)) {
      return 0.95;
    }
    if (/div_nokb|td_kb/i.test(c)) {
      return 0.85;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const html = input.content;

    // Parse standard Kingosoft grid cells with data-day or table columns
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    let sectionRow = 0;

    while ((trMatch = trRegex.exec(html)) !== null) {
      const rowHtml = trMatch[1];
      if (/<th/i.test(rowHtml) && /星期一|周一/.test(rowHtml)) continue;

      const tds: string[] = [];
      const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      let m: RegExpExecArray | null;
      while ((m = tdRegex.exec(rowHtml)) !== null) {
        tds.push(m[1]);
      }
      if (tds.length < 6) continue;

      // Determine whether first col is section label (e.g. "一", "1-2", "上午")
      const offset = tds.length >= 8 ? tds.length - 7 : 1;
      sectionRow++;

      for (let d = 0; d < 7; d++) {
        const cell = tds[offset + d];
        if (!cell) continue;
        const text = stripHtml(cell);
        if (!text || text.length < 3) continue;

        const blocks = text.split(/\n{2,}/).filter((b) => b.trim().length > 2);
        for (const block of blocks) {
          const lines = block
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length === 0) continue;

          const name = lines[0].replace(/\[[^\]]*\]/g, '').trim();
          const rest = lines.slice(1).join(' ');
          const weekMatch = rest.match(/(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*周?(?:\([单双]\)|[单双])?)/);
          const secMatch = rest.match(/\((\d{1,2}-\d{1,2})节?\)|\[(\d{1,2}-\d{1,2})节?\]/);
          const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');
          const sec =
            parseSectionRange(secMatch?.[1] ?? secMatch?.[2] ?? '') ??
            ({ start: (sectionRow - 1) * 2 + 1, end: sectionRow * 2 });

          const tokens = rest
            .replace(weekMatch?.[0] ?? '', '')
            .replace(secMatch?.[0] ?? '', '')
            .trim()
            .split(/\s+/)
            .filter(Boolean);

          const teacher = tokens[0] ?? '';
          const room = tokens.slice(1).join(' ') || lines[lines.length - 1] || '待定教室';
          const explicitDay = parseWeekday(rest.match(/周[一二三四五六日天]/)?.[0] ?? '');

          courses.push({
            name,
            dayOfWeek: explicitDay ?? d + 1,
            startSection: sec.start,
            endSection: sec.end,
            weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
            rawWeekText: weekMatch?.[1],
            room,
            teacher,
          });
        }
      }
    }

    if (courses.length === 0) {
      warnings.push('青果教务表格未提取到课程记录');
    }

    return {
      success: courses.length > 0,
      systemType: 'qingguo',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
