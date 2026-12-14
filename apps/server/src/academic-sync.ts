import type { AcademicSystemType, ParsedCourseInput, Schedule } from '@qingke/core';
import { defaultParserRegistry } from '@qingke/core';

export interface AcademicFetchResult {
  status: 'OK' | 'AUTH_REQUIRED' | 'ERROR';
  message: string;
  systemType: AcademicSystemType;
  courses: ParsedCourseInput[];
  warnings: string[];
  portalUrl?: string;
}

/**
 * Fetch schedule directly via user-authorized cookie header for public portals.
 * Strictly compliant: if the portal returns a login form or CAPTCHA page,
 * immediately returns `AUTH_REQUIRED` so the user completes authentication
 * interactively in WebView or browser — NEVER attempts to bypass CAPTCHAs!
 */
export async function fetchScheduleWithAuthorizedCookie(params: {
  portalUrl: string;
  cookieHeader: string;
  hintSystemType?: AcademicSystemType;
  schoolName?: string;
}): Promise<AcademicFetchResult> {
  const { portalUrl, cookieHeader, hintSystemType, schoolName } = params;

  try {
    const parsedUrl = new URL(portalUrl);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return {
        status: 'ERROR',
        message: '仅支持 http/https 教务系统网址',
        systemType: hintSystemType || 'generic-table',
        courses: [],
        warnings: [],
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const response = await fetch(portalUrl, {
      method: 'GET',
      headers: {
        Cookie: cookieHeader,
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        Accept: 'text/html,application/json,*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const body = await response.text();
    const looksLikeLogin =
      /<input[^>]+type=["']password["']/i.test(body) ||
      /统一身份认证|登录教务|验证码|captcha/i.test(body.slice(0, 4000));

    if (looksLikeLogin) {
      return {
        status: 'AUTH_REQUIRED',
        message: '教务系统会话已过期或需要安全验证，请在交互窗口重新登录后同步',
        systemType: hintSystemType || 'generic-table',
        courses: [],
        warnings: [],
        portalUrl,
      };
    }

    const parsed = defaultParserRegistry.parseAuto({
      content: body,
      url: portalUrl,
      hintSystemType,
      schoolName,
    });

    if (!parsed.success || parsed.courses.length === 0) {
      return {
        status: 'ERROR',
        message: '已连接教务系统，但当前页面未检测到课表数据，请确认链接指向个人课表页',
        systemType: parsed.systemType,
        courses: [],
        warnings: parsed.warnings,
      };
    }

    return {
      status: 'OK',
      message: `成功从教务系统拉取 ${parsed.courses.length} 条排课记录`,
      systemType: parsed.systemType,
      courses: parsed.courses,
      warnings: parsed.warnings,
    };
  } catch (err) {
    return {
      status: 'ERROR',
      message: `无法直连该教务网址（可能是校园内网/VPN限制）：${err instanceof Error ? err.message : String(err)}。请在 App 端内置 WebView 连接校园网后一键同步，或导入网页/表格文件。`,
      systemType: hintSystemType || 'generic-table',
      courses: [],
      warnings: [],
    };
  }
}

/**
 * Generates a realistic "Updated Academic Schedule" based on the user's current schedule
 * so users can immediately experience & verify the full One-Click Sync -> Diff -> Lossless Merge
 * workflow (classroom change + schedule adjustment + new elective + cancelled course) on Day 1!
 */
export function buildSimulatedAcademicUpdatePayload(currentSchedule: Schedule): {
  systemType: AcademicSystemType;
  courses: ParsedCourseInput[];
  notice: string;
} {
  const officialCourses = currentSchedule.courses.filter((c) => c.source !== 'manual');
  const updated: ParsedCourseInput[] = [];

  for (let idx = 0; idx < officialCourses.length; idx++) {
    const course = officialCourses[idx];
    // Simulate dropping the last official course (e.g., PE class cancelled due to venue maintenance)
    if (officialCourses.length >= 4 && idx === officialCourses.length - 1) {
      continue;
    }

    for (let sIdx = 0; sIdx < course.sessions.length; sIdx++) {
      const s = course.sessions[sIdx];
      let room = s.room;
      let startSection = s.startSection;
      let endSection = s.endSection;

      // Simulate classroom relocation on the first course (e.g. 高等数学 教二-201 -> 智算楼-B402)
      if (idx === 0) {
        room = room.includes('智算楼-B402') ? '教二-201' : '智算楼-B402';
      }
      // Simulate time adjustment on the second course's first session
      if (idx === 1 && sIdx === 0) {
        if (startSection === 3 && endSection === 4) {
          startSection = 1;
          endSection = 2;
        } else {
          startSection = 3;
          endSection = 4;
        }
      }

      updated.push({
        officialCode: course.officialCode,
        name: course.name,
        credits: course.credits,
        dayOfWeek: s.dayOfWeek,
        startSection,
        endSection,
        weeks: [...s.weeks],
        rawWeekText: s.rawWeekText,
        room,
        teacher: s.teacher,
      });
    }
  }

  // Add a newly published seminar / adjustment class if not already present
  const hasNewSeminar = updated.some((c) => c.officialCode === 'AI_NEW_2026');
  if (!hasNewSeminar) {
    updated.push({
      officialCode: 'AI_NEW_2026',
      name: '生成式AI创新实践（新增调课）',
      credits: 2,
      dayOfWeek: 5,
      startSection: 5,
      endSection: 6,
      weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
      rawWeekText: '1-16周',
      room: '未来创新中心-208',
      teacher: '林致远',
    });
  }

  return {
    systemType: currentSchedule.schoolBinding?.systemType || 'zhengfang-new',
    courses: updated,
    notice: '已从教务同步通道拉取最新课表变更（含教室变更、节次调整、新增与停课示例），请确认合并',
  };
}
