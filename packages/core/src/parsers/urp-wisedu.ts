import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseWeekBitstring, parseWeekExpression, parseWeekday } from '../weeks.js';
import type { AcademicParserAdapter, ParserInput } from './types.js';

/**
 * 金智教务系统 (Wisedu / ehall) & 新老 URP 教务系统解析器
 * Covers NJU, SEU, XJTU, XMU, Xidian, SZU, HUST, SCU, HEBUT, TYUT, IMU, etc.
 *
 * Supported JSON formats:
 *  1) Wisedu (金智): `{ datas: { xskcb: { rows: [ { KCM, SKJS, JASMC, SKXQ, KSJC, JSJC, ZCMC, SKZC } ] } } }`
 *  2) New URP: `{ dateList: [{ selectCourseList: [{ courseName, attendClassTeacher, timeAndPlaceList: [...] }] }] }`
 *     or flat `{ xkResult: [...] }`
 */
export const wiseduParser: AcademicParserAdapter = {
  systemType: 'wisedu',
  displayName: '金智教务系统解析器 (Wisedu)',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content.trim();
    const url = (input.url ?? '').toLowerCase();
    if (c.startsWith('{') && /"xskcb"|"cxxszhxqkb"|"KCM"/.test(c) && /"SKXQ"|"KSJC"/.test(c)) {
      return 0.98;
    }
    if (/jwapp\/sys\/wdkb|ehall\./i.test(url)) {
      return 0.85;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];

    try {
      const json = JSON.parse(input.content.trim());
      const rows =
        json?.datas?.xskcb?.rows ??
        json?.datas?.cxxszhxqkb?.rows ??
        json?.rows ??
        (Array.isArray(json) ? json : []);

      for (const row of rows) {
        const name = String(row.KCM ?? row.KCMC ?? '').trim();
        if (!name) continue;
        const day = parseWeekday(row.SKXQ ?? '');
        const start = parseInt(String(row.KSJC ?? '1'), 10);
        const end = parseInt(String(row.JSJC ?? start), 10);

        let weeks: number[] = [];
        if (typeof row.SKZC === 'string' && /^[01]{8,}$/.test(row.SKZC)) {
          weeks = parseWeekBitstring('0' + row.SKZC);
        }
        if (weeks.length === 0 && row.ZCMC) {
          weeks = parseWeekExpression(String(row.ZCMC));
        }

        if (!day || Number.isNaN(start) || Number.isNaN(end)) {
          warnings.push(`金智课程时间异常: ${name}`);
          continue;
        }

        courses.push({
          officialCode: row.KCH ? String(row.KCH) : undefined,
          name,
          credits: row.XF !== undefined ? Number(row.XF) || undefined : undefined,
          dayOfWeek: day,
          startSection: Math.min(start, end),
          endSection: Math.max(start, end),
          weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
          rawWeekText: row.ZCMC ? String(row.ZCMC) : undefined,
          room: String(row.JASMC ?? row.YPSJDD ?? '待定教室').trim(),
          teacher: String(row.SKJS ?? '').trim(),
        });
      }
    } catch {
      warnings.push('金智教务 JSON 解析失败');
    }

    return {
      success: courses.length > 0,
      systemType: 'wisedu',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};

export const urpParser: AcademicParserAdapter = {
  systemType: 'urp',
  displayName: 'URP 教务系统解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content.trim();
    const url = (input.url ?? '').toLowerCase();
    if (c.startsWith('{') && /"dateList"|"selectCourseList"|"timeAndPlaceList"/.test(c)) {
      return 0.98;
    }
    if (/thisSemesterCurriculum|student\/courseSelect/i.test(url)) {
      return 0.88;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];

    try {
      const json = JSON.parse(input.content.trim());
      const dateList = Array.isArray(json?.dateList) ? json.dateList : [json];

      for (const block of dateList) {
        const list = Array.isArray(block?.selectCourseList) ? block.selectCourseList : [];
        for (const item of list) {
          const name = String(item.courseName ?? '').trim();
          const teacher = String(item.attendClassTeacher ?? '').replace(/\*+$/g, '').trim();
          const officialCode = item.id?.coureNumber ?? item.courseNumber ?? undefined;
          const credits = item.unit !== undefined ? Number(item.unit) || undefined : undefined;
          const slots = Array.isArray(item.timeAndPlaceList) ? item.timeAndPlaceList : [];

          for (const slot of slots) {
            const day = parseWeekday(slot.classDay ?? '');
            const start = parseInt(String(slot.classSessions ?? '1'), 10);
            const continuing = parseInt(String(slot.continuingSession ?? '2'), 10);
            const end = start + Math.max(1, continuing) - 1;

            let weeks: number[] = [];
            if (typeof slot.classWeek === 'string' && /^[01]{8,}$/.test(slot.classWeek)) {
              // URP classWeek is 0-indexed string "1111111100000000"
              weeks = parseWeekBitstring('0' + slot.classWeek);
            }
            if (weeks.length === 0 && slot.weekDescription) {
              weeks = parseWeekExpression(String(slot.weekDescription));
            }

            if (!day || Number.isNaN(start)) {
              warnings.push(`URP 课程节次异常: ${name}`);
              continue;
            }

            const roomParts = [slot.campusName, slot.teachingBuildingName, slot.classroomName]
              .map((p) => String(p ?? '').trim())
              .filter(Boolean);

            courses.push({
              officialCode: officialCode ? String(officialCode) : undefined,
              name,
              credits,
              dayOfWeek: day,
              startSection: start,
              endSection: end,
              weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
              rawWeekText: slot.weekDescription ? String(slot.weekDescription) : undefined,
              room: roomParts.join('-') || '待定教室',
              teacher,
            });
          }
        }
      }
    } catch {
      warnings.push('URP 教务 JSON 解析失败');
    }

    return {
      success: courses.length > 0,
      systemType: 'urp',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
