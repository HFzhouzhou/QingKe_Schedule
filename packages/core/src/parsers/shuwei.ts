import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseWeekBitstring } from '../weeks.js';
import type { AcademicParserAdapter, ParserInput } from './types.js';

/**
 * 树维教务系统解析器 (Supwisdom / EAMS)
 * Used by Fudan, PKU, USTC, Tongji, UESTC, NWPU, NKU, TJU, etc.
 * Signature JS payload inside courseTableForStd.action HTML:
 *   activity = new TaskActivity(
 *     "1234", "张教授", "5678", "机器学习(CS301)", "901", "教三-302",
 *     "0111111111111111100000000000", null, null, assistantName, "", ""
 *   );
 *   index = 2 * unitCount + 0;
 *   table0.activities[index][table0.activities[index].length] = activity;
 */
export const shuweiParser: AcademicParserAdapter = {
  systemType: 'shuwei',
  displayName: '树维教务系统解析器 (EAMS)',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content;
    const url = (input.url ?? '').toLowerCase();
    if (/new\s+TaskActivity\s*\(/i.test(c)) {
      return 0.99;
    }
    if (/courseTableForStd|eams\/|unitCount/i.test(c) || /eams|coursetableforstd/i.test(url)) {
      return 0.88;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const src = input.content;

    // Split by `new TaskActivity(` blocks so each activity carries its index slots
    const parts = src.split(/new\s+TaskActivity\s*\(/i);
    if (parts.length <= 1) {
      return {
        success: false,
        systemType: 'shuwei',
        courses: [],
        warnings: ['未在源码中找到树维 TaskActivity 课表脚本块'],
        rawCount: 0,
      };
    }

    for (let i = 1; i < parts.length; i++) {
      const chunk = parts[i];
      const argsEnd = chunk.indexOf(');');
      if (argsEnd === -1) continue;

      const argsRaw = chunk.slice(0, argsEnd);
      // Extract quoted string arguments safely
      const strArgs: string[] = [];
      const argRegex = /"([^"]*)"|'([^']*)'/g;
      let am: RegExpExecArray | null;
      while ((am = argRegex.exec(argsRaw)) !== null) {
        strArgs.push(am[1] ?? am[2] ?? '');
      }

      if (strArgs.length < 7) {
        warnings.push(`树维 TaskActivity 参数不足 (${strArgs.length})`);
        continue;
      }

      const teacher = strArgs[1].trim();
      const rawName = strArgs[3].trim();
      const room = strArgs[5].trim() || '待定教室';
      const validWeeksBits = strArgs[6].trim();

      // Extract optional course code from "机器学习(CS301.01)"
      const codeMatch = rawName.match(/\(([A-Za-z0-9._-]+)\)\s*$/);
      const officialCode = codeMatch ? codeMatch[1] : undefined;
      const name = rawName.replace(/\([A-Za-z0-9._-]+\)\s*$/, '').trim() || rawName;
      const weeks = parseWeekBitstring(validWeeksBits);

      // Find all `index = day * unitCount + section;` occurrences following this TaskActivity
      const afterArgs = chunk.slice(argsEnd);
      const slotRegex = /index\s*=\s*(\d+)\s*\*\s*unitCount\s*\+\s*(\d+)/g;
      const byDay = new Map<number, number[]>();
      let sm: RegExpExecArray | null;
      while ((sm = slotRegex.exec(afterArgs)) !== null) {
        const day0 = parseInt(sm[1], 10); // 0 = Mon .. 6 = Sun
        const sec0 = parseInt(sm[2], 10); // 0 = section 1
        const dayOfWeek = day0 + 1;
        const section = sec0 + 1;
        if (dayOfWeek >= 1 && dayOfWeek <= 7 && section >= 1 && section <= 16) {
          const arr = byDay.get(dayOfWeek) ?? [];
          if (!arr.includes(section)) arr.push(section);
          byDay.set(dayOfWeek, arr);
        }
      }

      // Group contiguous sections per weekday into sessions
      for (const [dayOfWeek, secs] of byDay.entries()) {
        secs.sort((a, b) => a - b);
        let runStart = secs[0];
        let prev = secs[0];
        for (let k = 1; k <= secs.length; k++) {
          const cur = secs[k];
          if (cur === prev + 1) {
            prev = cur;
          } else {
            courses.push({
              officialCode,
              name,
              dayOfWeek,
              startSection: runStart,
              endSection: prev,
              weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, w) => w + 1),
              room,
              teacher,
            });
            runStart = cur;
            prev = cur;
          }
        }
      }
    }

    return {
      success: courses.length > 0,
      systemType: 'shuwei',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
