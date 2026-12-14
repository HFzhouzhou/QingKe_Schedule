import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression, parseWeekday } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

/**
 * 旧版正方教务系统解析器 (Table1 HTML 格式)
 * Classic cell format:
 *   高等数学<br>周一第1,2节{第1-16周}<br>张老师<br>教A-201
 */
export const zhengfangOldParser: AcademicParserAdapter = {
  systemType: 'zhengfang-old',
  displayName: '旧版正方教务解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content;
    if (/id=["']Table1["']/i.test(c) && /\{第?\d+/.test(c)) {
      return 0.95;
    }
    if (/周[一二三四五六日天]第\d+[,，-]\d+节\{第/.test(c)) {
      return 0.9;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const html = input.content;

    const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(html)) !== null) {
      const cellText = stripHtml(tdMatch[1]);
      if (!/\{第?\d+/.test(cellText)) continue;

      // Multiple courses in one cell are separated by blank line(s)
      const blocks = cellText.split(/\n{2,}/).filter((b) => /\{第?\d+/.test(b));
      for (const block of blocks) {
        const lines = block
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) continue;

        const name = lines[0];
        const scheduleLine = lines.find((l) => /\{第?\d+/.test(l)) ?? lines[1];
        const scheduleIdx = lines.indexOf(scheduleLine);

        const dayMatch = scheduleLine.match(/(周[一二三四五六日天]|星期[一二三四五六日天])/);
        const dayOfWeek = parseWeekday(dayMatch?.[1] ?? '');
        const secMatch = scheduleLine.match(/第([\d,，-]+)节/);
        const sec = parseSectionRange(secMatch?.[1] ?? '');
        const weekMatch = scheduleLine.match(/\{([^}]+)\}/);
        const weeks = parseWeekExpression(weekMatch?.[1] ?? '');

        const teacher = lines[scheduleIdx + 1] ?? '';
        const room = lines[scheduleIdx + 2] ?? '待定教室';

        if (!dayOfWeek || !sec) {
          warnings.push(`旧正方课程时间识别异常: ${name}`);
          continue;
        }

        courses.push({
          name,
          dayOfWeek,
          startSection: sec.start,
          endSection: sec.end,
          weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
          rawWeekText: weekMatch?.[1],
          room,
          teacher,
        });
      }
    }

    return {
      success: courses.length > 0,
      systemType: 'zhengfang-old',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
