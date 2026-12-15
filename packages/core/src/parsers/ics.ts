import type { ExamItem, ParsedCourseInput, ParseResult, Schedule } from '../types.js';
import { getActiveTimeSlots } from '../templates.js';
import { addDays, parseLocalDate } from '../weeks.js';
import type { AcademicParserAdapter, ParserInput } from './types.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function unescapeIcsText(text: string): string {
  return text
    .replace(/\\n/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function toIcsDateTime(dateStr: string, timeHHMM: string): string {
  const [y, m, d] = dateStr.split('-');
  const [hh, mm] = timeHHMM.split(':');
  return `${y}${m}${d}T${pad2(Number(hh))}${pad2(Number(mm))}00`;
}

/**
 * Export a Schedule into a standard RFC 5545 `.ics` iCalendar string.
 * Compatible with Apple iOS Calendar, Huawei/Xiaomi/OPPO/Google Calendar, Outlook, etc.
 * Includes VALARM class reminders based on per-course or global lead time!
 */
export function exportScheduleToICS(
  schedule: Schedule,
  defaultLeadMinutes = 15,
  holidayDates: string[] = [],
  exams: ExamItem[] = []
): string {
  const slots = getActiveTimeSlots(schedule);
  const slotMap = new Map(slots.map((s) => [s.section, s]));
  const holidaySet = new Set(holidayDates);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//QingKe Schedule//轻课表 1.0//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(schedule.name)}`,
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  for (const course of schedule.courses) {
    const lead =
      course.customReminderMinutes !== undefined && course.customReminderMinutes !== null
        ? course.customReminderMinutes
        : defaultLeadMinutes;

    for (const session of course.sessions) {
      const startSlot = slotMap.get(session.startSection);
      const endSlot = slotMap.get(session.endSection);
      if (!startSlot || !endSlot) continue;

      for (const weekNum of session.weeks) {
        const offsetDays = (weekNum - 1) * 7 + (session.dayOfWeek - 1);
        const classDate = addDays(schedule.semesterStartDate, offsetDays);
        if (holidaySet.has(classDate)) continue;

        const dtStart = toIcsDateTime(classDate, startSlot.startTime);
        const dtEnd = toIcsDateTime(classDate, endSlot.endTime);
        const uid = `${course.id}-${session.id}-w${weekNum}@qingke.app`;
        const summary = course.customNickname || course.name;
        const descParts = [
          `教师: ${session.teacher || '未知'}`,
          `第${weekNum}周 · 第${session.startSection}-${session.endSection}节`,
          course.customNote ? `备注: ${course.customNote}` : '',
        ].filter(Boolean);

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${uid}`);
        lines.push(`DTSTAMP:${stamp}`);
        lines.push(`DTSTART;TZID=Asia/Shanghai:${dtStart}`);
        lines.push(`DTEND;TZID=Asia/Shanghai:${dtEnd}`);
        lines.push(`SUMMARY:${escapeIcsText(summary)}`);
        if (session.room) {
          lines.push(`LOCATION:${escapeIcsText(session.room)}`);
        }
        lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
        if (lead > 0) {
          lines.push('BEGIN:VALARM');
          lines.push('ACTION:DISPLAY');
          lines.push(`TRIGGER:-PT${lead}M`);
          lines.push(
            `DESCRIPTION:${escapeIcsText(`${summary} 将于 ${lead} 分钟后在 ${session.room || '教室'} 上课`)}`
          );
          lines.push('END:VALARM');
        }
        lines.push('END:VEVENT');
      }
    }
  }

  // Export Final Exams as high-priority calendar events with 1-day + 60-min VALARMs
  for (const ex of exams) {
    const dtStart = toIcsDateTime(ex.examDate, ex.startTime);
    const dtEnd = toIcsDateTime(ex.examDate, ex.endTime);
    const lead = ex.reminderMinutes ?? 60;
    const loc = ex.seatNumber ? `${ex.room} (座位 ${ex.seatNumber})` : ex.room;
    const desc = [
      `期末考试：${ex.courseName}`,
      ex.seatNumber ? `座位号：${ex.seatNumber}` : '',
      ex.note ? `备注：${ex.note}` : '请携带学生证、身份证及考试文具',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:exam-${ex.id}@qingke.app`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;TZID=Asia/Shanghai:${dtStart}`);
    lines.push(`DTEND;TZID=Asia/Shanghai:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(`📝【期末考试】${ex.courseName}`)}`);
    lines.push(`LOCATION:${escapeIcsText(loc)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`TRIGGER:-PT${lead}M`);
    lines.push(`DESCRIPTION:${escapeIcsText(`期末考《${ex.courseName}》将于 ${lead} 分钟后在 ${loc} 开考`)}`);
    lines.push('END:VALARM');
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push('TRIGGER:-P1D');
    lines.push(`DESCRIPTION:${escapeIcsText(`明日期末考：《${ex.courseName}》${ex.startTime} @ ${loc}`)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * Import standard `.ics` calendar files back into canonical ParsedCourseInput[].
 * Groups recurring/repeated events with same name + weekday + section + room into unified week lists!
 */
export const icsParser: AcademicParserAdapter = {
  systemType: 'ics',
  displayName: 'ICS 标准日历解析器',
  version: '2026.12.1',

  detect(input: ParserInput): number {
    const c = input.content;
    if (/BEGIN:VCALENDAR/i.test(c) && /BEGIN:VEVENT/i.test(c)) {
      return 0.99;
    }
    return 0;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const unfolded = input.content.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    const eventRegex = /BEGIN:VEVENT([\s\S]*?)END:VEVENT/gi;
    const rawEvents: Array<{
      summary: string;
      location: string;
      description: string;
      dtStart: Date;
      dtEnd: Date;
    }> = [];

    let m: RegExpExecArray | null;
    while ((m = eventRegex.exec(unfolded)) !== null) {
      const body = m[1];
      const getField = (key: string) => {
        const re = new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'mi');
        const fm = body.match(re);
        return fm ? unescapeIcsText(fm[1].trim()) : '';
      };

      const summary = getField('SUMMARY');
      const dtStartRaw = getField('DTSTART');
      const dtEndRaw = getField('DTEND');
      if (!summary || !dtStartRaw) continue;

      const dtStart = parseIcsDateTime(dtStartRaw);
      const dtEnd = parseIcsDateTime(dtEndRaw || dtStartRaw);
      if (!dtStart || !dtEnd) continue;

      rawEvents.push({
        summary,
        location: getField('LOCATION') || '待定教室',
        description: getField('DESCRIPTION'),
        dtStart,
        dtEnd,
      });
    }

    if (rawEvents.length === 0) {
      return {
        success: false,
        systemType: 'ics',
        courses: [],
        warnings: ['ICS 文件中未解析到有效日程事件'],
        rawCount: 0,
      };
    }

    // Determine semester Week 1 Monday from earliest event date
    rawEvents.sort((a, b) => a.dtStart.getTime() - b.dtStart.getTime());
    const earliest = rawEvents[0].dtStart;
    const earliestDay = earliest.getDay() || 7;
    const week1Monday = new Date(
      earliest.getFullYear(),
      earliest.getMonth(),
      earliest.getDate() - (earliestDay - 1)
    );

    const grouped = new Map<string, ParsedCourseInput>();
    for (const ev of rawEvents) {
      const dayOfWeek = ev.dtStart.getDay() || 7;
      const evMidnight = new Date(ev.dtStart.getFullYear(), ev.dtStart.getMonth(), ev.dtStart.getDate());
      const diffDays = Math.floor((evMidnight.getTime() - week1Monday.getTime()) / 86400000);
      const weekNum = Math.max(1, Math.min(25, Math.floor(diffDays / 7) + 1));

      // Extract explicit section from description if present, else approximate from clock hour
      const secDescMatch = ev.description.match(/第(\d{1,2})-(\d{1,2})节/);
      const startSec = secDescMatch
        ? parseInt(secDescMatch[1], 10)
        : estimateSectionFromHour(ev.dtStart.getHours(), ev.dtStart.getMinutes());
      const endSec = secDescMatch
        ? parseInt(secDescMatch[2], 10)
        : Math.max(startSec, estimateSectionFromHour(ev.dtEnd.getHours(), ev.dtEnd.getMinutes()));

      const teacherMatch = ev.description.match(/(?:教师|老师)[:：]\s*([^\n]+)/);
      const teacher = teacherMatch ? teacherMatch[1].trim() : '';

      const key = `${ev.summary}|${dayOfWeek}|${startSec}-${endSec}|${ev.location}`;
      const existing = grouped.get(key);
      if (existing) {
        if (!existing.weeks.includes(weekNum)) {
          existing.weeks.push(weekNum);
          existing.weeks.sort((a, b) => a - b);
        }
      } else {
        grouped.set(key, {
          name: ev.summary,
          dayOfWeek,
          startSection: startSec,
          endSection: endSec,
          weeks: [weekNum],
          room: ev.location,
          teacher,
        });
      }
    }

    const courses = Array.from(grouped.values());
    return {
      success: courses.length > 0,
      systemType: 'ics',
      courses,
      warnings,
      rawCount: rawEvents.length,
    };
  },
};

function parseIcsDateTime(raw: string): Date | null {
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?/);
  if (!m) return null;
  const dt = parseLocalDate(`${m[1]}-${m[2]}-${m[3]}`);
  if (m[4] && m[5]) {
    dt.setHours(parseInt(m[4], 10), parseInt(m[5], 10), parseInt(m[6] || '0', 10));
  }
  return dt;
}

function estimateSectionFromHour(hour: number, minute: number): number {
  const mins = hour * 60 + minute;
  if (mins < 8 * 60 + 50) return 1;
  if (mins < 9 * 60 + 50) return 2;
  if (mins < 10 * 60 + 50) return 3;
  if (mins < 12 * 60) return 4;
  if (mins < 14 * 60 + 50) return 5;
  if (mins < 15 * 60 + 55) return 6;
  if (mins < 16 * 60 + 55) return 7;
  if (mins < 18 * 60 + 30) return 8;
  if (mins < 19 * 60 + 55) return 9;
  if (mins < 20 * 60 + 55) return 10;
  return 11;
}
