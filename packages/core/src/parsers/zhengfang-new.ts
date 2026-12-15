import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression, parseWeekday } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

interface ZhengfangKbItem {
  kcmc?: string; // 课程名称
  kch_id?: string; // 课程号
  kch?: string;
  xm?: string; // 教师姓名
  jsmc?: string; // 教师姓名备用
  cdmc?: string; // 场地名称（教室）
  skdd?: string; // 上课地点备用
  xqj?: string | number; // 星期几 1-7
  xqjmc?: string; // 星期一
  jcs?: string; // 节次 "1-2"
  jcor?: string; // 节次备用
  jc?: string; // 节次备用2 "1-2节"
  zcd?: string; // 周次 "1-16周(单)"
  xf?: string | number; // 学分
}

/**
 * 新版正方教务系统解析器 (ZFSoft 2018-2026)
 * Covers ~45% of Chinese universities.
 * Supports:
 *  1) Official JSON response from /kbcx/xskbcx_cxXsKb.html (`{ kbList: [...] }`)
 *  2) HTML table rendered inside `#kbgrid_table_0` with `.timetable_con` blocks
 */
export const zhengfangNewParser: AcademicParserAdapter = {
  systemType: 'zhengfang-new',
  displayName: '新版正方教务解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content.trim();
    const url = (input.url ?? '').toLowerCase();
    if (c.startsWith('{') || c.startsWith('[')) {
      if (/"kbList"|"kcmc"/.test(c) && /"zcd"|"jcs"|"cdmc"/.test(c)) {
        return 0.98;
      }
    }
    if (/kbgrid_table_0|timetable_con|xskbcx_cx/i.test(c) || /xskbcx|jwglxt/i.test(url)) {
      return 0.92;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const trimmed = input.content.trim();
    const courses: ParsedCourseInput[] = [];

    // 1. JSON mode (most reliable & standard from WebView fetch or XHR hook)
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        const list: ZhengfangKbItem[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.kbList)
            ? parsed.kbList
            : [];

        const semester =
          parsed?.xsxx?.XNM && parsed?.xsxx?.XQMMC
            ? `${parsed.xsxx.XNM}第${parsed.xsxx.XQMMC}学期`
            : undefined;
        const studentName = parsed?.xsxx?.XM;

        for (const item of list) {
          const name = (item.kcmc ?? '').trim();
          if (!name) continue;
          const day = parseWeekday(item.xqj ?? item.xqjmc ?? '');
          const sec = parseSectionRange(item.jcs ?? item.jcor ?? item.jc ?? '');
          const weeks = parseWeekExpression(item.zcd ?? '');
          if (!day || !sec) {
            warnings.push(`跳过无法识别星期/节次的课程: ${name}`);
            continue;
          }
          courses.push({
            officialCode: (item.kch_id || item.kch || '').trim() || undefined,
            name,
            credits: item.xf !== undefined ? Number(item.xf) || undefined : undefined,
            dayOfWeek: day,
            startSection: sec.start,
            endSection: sec.end,
            weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
            rawWeekText: item.zcd,
            room: (item.cdmc ?? item.skdd ?? '待定教室').trim(),
            teacher: (item.xm ?? item.jsmc ?? '').trim(),
          });
        }

        return {
          success: courses.length > 0,
          systemType: 'zhengfang-new',
          courses,
          warnings,
          rawCount: list.length,
          detectedMeta: { semester, studentName, schoolName: input.schoolName },
        };
      } catch {
        warnings.push('JSON 解析失败，尝试 HTML 表格模式回退解析');
      }
    }

    // 2. HTML mode (`<td id="1-1"><div class="timetable_con">...</div></td>`)
    const tdRegex = /<td[^>]*id=["'](\d)-(\d+)["'][^>]*>([\s\S]*?)<\/td>/gi;
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(trimmed)) !== null) {
      const dayOfWeek = parseInt(tdMatch[1], 10);
      const cellHtml = tdMatch[3];
      // Split by timetable_con start tags so nested <div> tags inside a course block never truncate it!
      const rawSplit = cellHtml.split(/<div[^>]*class=["'][^"']*timetable_con[^"']*["'][^>]*>/i);
      const blocks: string[] =
        rawSplit.length > 1
          ? rawSplit.slice(1).filter((b) => stripHtml(b).trim().length > 1)
          : cellHtml.trim()
            ? [cellHtml]
            : [];

      for (const block of blocks) {
        const lines = stripHtml(block)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) continue;

        const name = lines[0].replace(/[★☆●◆■]/g, '').trim();
        const combined = lines.slice(1).join(' | ');
        const secMatch = combined.match(/[（(]?(\d{1,2}-\d{1,2})节[）)]?/);
        const sec = parseSectionRange(secMatch?.[1] ?? `${tdMatch[2]}-${tdMatch[2]}`);
        const weekMatch = combined.match(/(\d+(?:-\d+)?(?:[,，]\d+(?:-\d+)?)*周(?:\([单双]\)|[（(][单双]周?[）)]|[单双]周?)?)/);
        const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');

        // Room & teacher extraction from typical New Zhengfang glyphs/lines
        const roomLine =
          lines.find((l, i) => i > 0 && /校区|楼|教|室|馆|场|实验室|中心|楼\d|[A-Za-z]-?\d{2,4}/.test(l) && !/周/.test(l)) ??
          lines[2] ??
          '待定教室';
        const teacherLine =
          lines.find((l, i) => i > 0 && l !== roomLine && !/周|节/.test(l)) ??
          lines[3] ??
          '';

        if (dayOfWeek >= 1 && dayOfWeek <= 7 && sec) {
          courses.push({
            name,
            dayOfWeek,
            startSection: sec.start,
            endSection: sec.end,
            weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
            rawWeekText: weekMatch?.[1],
            room: roomLine.replace(/^.*?[：:]/, '').trim(),
            teacher: teacherLine.replace(/^.*?[：:]/, '').trim(),
          });
        }
      }
    }

    return {
      success: courses.length > 0,
      systemType: 'zhengfang-new',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: input.schoolName },
    };
  },
};
