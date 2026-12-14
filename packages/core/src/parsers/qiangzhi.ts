import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

/**
 * 强智教务系统解析器 (Qiangzhi / jsxsd)
 * Covers ~20% of Chinese universities (e.g., CSU, HNU, BIT, SDU, BUPT).
 * Standard HTML table `#kbtable` with `<div class="kbcontent">` containing:
 *   课程名<br><font title="老师">李教授</font><br><font title="周次(节次)">1-16(周)[01-02节]</font><br><font title="教室">新校A203</font>
 */
export const qiangzhiParser: AcademicParserAdapter = {
  systemType: 'qiangzhi',
  displayName: '强智教务系统解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content;
    const url = (input.url ?? '').toLowerCase();
    if (/class=["'][^"']*kbcontent[^"']*["']/i.test(c) || /id=["']kbtable["']/i.test(c)) {
      return 0.96;
    }
    if (/jsxsd\/xskb/i.test(url)) {
      return 0.9;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const html = input.content;

    // Extract rows from #kbtable or whole HTML
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    let rowIdx = 0;

    while ((trMatch = trRegex.exec(html)) !== null) {
      const rowHtml = trMatch[1];
      if (!/kbcontent/i.test(rowHtml)) continue;
      rowIdx++;

      const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      let tdMatch: RegExpExecArray | null;
      let colIdx = 0;

      while ((tdMatch = tdRegex.exec(rowHtml)) !== null) {
        const cellHtml = tdMatch[1];
        if (!/kbcontent/i.test(cellHtml)) {
          // Often first column is section header if <td> instead of <th>
          if (colIdx === 0 && /第?\d+/.test(stripHtml(cellHtml))) {
            continue;
          }
          colIdx++;
          continue;
        }
        colIdx++;
        const dayOfWeek = colIdx; // 1..7

        // Extract kbcontent inner HTML (prefer full version, skip kbcontent1 abbreviated duplicate)
        const divMatch = cellHtml.match(
          /<div[^>]*class=["'][^"']*\bkbcontent\b(?!1)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
        );
        const contentHtml = divMatch ? divMatch[1] : cellHtml;

        // Multiple courses in one slot are separated by `---------------------`
        const blocks = contentHtml.split(/-{5,}/).filter((b) => stripHtml(b).trim().length > 0);
        for (const block of blocks) {
          const teacherMatch = block.match(/<font[^>]*title=["'](?:老师|教师)["'][^>]*>([\s\S]*?)<\/font>/i);
          const weekSecMatch = block.match(/<font[^>]*title=["']周次\(节次\)["'][^>]*>([\s\S]*?)<\/font>/i);
          const roomMatch = block.match(/<font[^>]*title=["']教室["'][^>]*>([\s\S]*?)<\/font>/i);

          const lines = stripHtml(block)
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length === 0) continue;

          const name = lines[0];
          const teacher = teacherMatch ? stripHtml(teacherMatch[1]) : lines[1] ?? '';
          const weekSecRaw = weekSecMatch ? stripHtml(weekSecMatch[1]) : lines[2] ?? '';
          const room = roomMatch ? stripHtml(roomMatch[1]) : lines[3] ?? '待定教室';

          // Parse e.g. "1-16(周)[01-02节]" or "1-15(单周)[03-04节]"
          const secBracket = weekSecRaw.match(/\[([^\]]+)\]/);
          const weekPart = weekSecRaw.replace(/\[[^\]]+\]/g, '').trim();
          const weeks = parseWeekExpression(weekPart);
          const sec =
            parseSectionRange(secBracket?.[1] ?? '') ??
            ({ start: (rowIdx - 1) * 2 + 1, end: rowIdx * 2 });

          if (dayOfWeek >= 1 && dayOfWeek <= 7) {
            courses.push({
              name,
              dayOfWeek,
              startSection: sec.start,
              endSection: sec.end,
              weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
              rawWeekText: weekPart || undefined,
              room: room || '待定教室',
              teacher,
            });
          } else {
            warnings.push(`强智课程列越界: ${name}`);
          }
        }
      }
    }

    return {
      success: courses.length > 0,
      systemType: 'qiangzhi',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
