import type { ExamItem, ReminderSettings, Schedule, ScheduledReminder } from './types.js';
import { getActiveTimeSlots } from './templates.js';
import { formatLocalDate, parseLocalDate } from './weeks.js';

function combineLocalDateTime(dateStr: string, timeHHMM: string): Date {
  const dt = parseLocalDate(dateStr);
  const [h, m] = timeHHMM.split(':').map((n) => parseInt(n, 10));
  dt.setHours(h || 0, m || 0, 0, 0);
  return dt;
}

function formatIsoLocal(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:00`;
}

/**
 * Compute exact upcoming reminders for the next `horizonDays` days.
 * Guarantees:
 *  - Zero false alarms on non-class weeks (single/double/discrete week precision!)
 *  - Respects statutory holiday skip dates
 *  - Respects per-course custom reminder lead time (e.g. far teaching building)
 *  - Generates daily morning & evening summary notifications when classes exist
 */
export function generateUpcomingReminders(
  schedule: Schedule,
  settings: ReminderSettings,
  fromDate: Date = new Date(),
  horizonDays = 7,
  exams: ExamItem[] = []
): ScheduledReminder[] {
  if (!settings.enabled) {
    return [];
  }

  const slots = getActiveTimeSlots(schedule);
  const slotMap = new Map(slots.map((s) => [s.section, s]));
  const holidaySet = new Set(settings.skipHolidays ? settings.holidayDates : []);
  const semStart = parseLocalDate(schedule.semesterStartDate);
  const reminders: ScheduledReminder[] = [];

  for (let offset = 0; offset < horizonDays; offset++) {
    const dayDate = new Date(
      fromDate.getFullYear(),
      fromDate.getMonth(),
      fromDate.getDate() + offset,
      0,
      0,
      0,
      0
    );
    const dateStr = formatLocalDate(dayDate);
    if (holidaySet.has(dateStr)) continue;

    const diffDays = Math.floor((dayDate.getTime() - semStart.getTime()) / 86400000);
    if (diffDays < 0) continue;
    const weekNumber = Math.floor(diffDays / 7) + 1;
    if (weekNumber < 1 || weekNumber > schedule.totalWeeks) continue;
    const dayOfWeek = dayDate.getDay() || 7; // 1..7

    const todaysClasses: Array<{
      courseId: string;
      courseName: string;
      room: string;
      startTime: string;
      endTime: string;
      startSection: number;
      leadMinutes: number;
    }> = [];

    for (const course of schedule.courses) {
      const displayName = course.customNickname?.trim() || course.name;
      const leadMinutes =
        course.customReminderMinutes !== undefined && course.customReminderMinutes !== null
          ? course.customReminderMinutes
          : settings.defaultLeadMinutes;

      for (const session of course.sessions) {
        if (session.dayOfWeek !== dayOfWeek) continue;
        if (!session.weeks.includes(weekNumber)) continue;

        const startSlot = slotMap.get(session.startSection);
        const endSlot = slotMap.get(session.endSection);
        if (!startSlot || !endSlot) continue;

        todaysClasses.push({
          courseId: course.id,
          courseName: displayName,
          room: session.room,
          startTime: startSlot.startTime,
          endTime: endSlot.endTime,
          startSection: session.startSection,
          leadMinutes,
        });

        // Individual pre-class reminder
        const classStartDt = combineLocalDateTime(dateStr, startSlot.startTime);
        const triggerDt = new Date(classStartDt.getTime() - leadMinutes * 60 * 1000);
        if (triggerDt.getTime() >= fromDate.getTime()) {
          reminders.push({
            id: `rem_${dateStr}_${course.id}_${session.startSection}`,
            type: 'class',
            triggerAt: formatIsoLocal(triggerDt),
            date: dateStr,
            title: `即将上课：${displayName}`,
            body: `${leadMinutes} 分钟后（${startSlot.startTime}）在 ${session.room || '指定教室'} 上课`,
            courseId: course.id,
            courseName: displayName,
            room: session.room,
            leadMinutes,
          });
        }
      }
    }

    todaysClasses.sort((a, b) => a.startSection - b.startSection);

    // Morning summary for today
    if (settings.morningSummaryEnabled && todaysClasses.length > 0) {
      const morningDt = combineLocalDateTime(dateStr, settings.morningSummaryTime);
      if (morningDt.getTime() >= fromDate.getTime()) {
        const first = todaysClasses[0];
        reminders.push({
          id: `rem_morning_${dateStr}`,
          type: 'morning-summary',
          triggerAt: formatIsoLocal(morningDt),
          date: dateStr,
          title: `今日共有 ${todaysClasses.length} 节课`,
          body: `第一节 ${first.startTime}《${first.courseName}》@${first.room}`,
        });
      }
    }

    // Evening preview for tomorrow (scheduled on previous evening!)
    if (settings.eveningSummaryEnabled && todaysClasses.length > 0) {
      const prevDay = new Date(dayDate.getTime() - 86400000);
      const prevDateStr = formatLocalDate(prevDay);
      const eveningDt = combineLocalDateTime(prevDateStr, settings.eveningSummaryTime);
      if (eveningDt.getTime() >= fromDate.getTime()) {
        const first = todaysClasses[0];
        reminders.push({
          id: `rem_evening_${prevDateStr}_for_${dateStr}`,
          type: 'evening-summary',
          triggerAt: formatIsoLocal(eveningDt),
          date: prevDateStr,
          title: `明日共有 ${todaysClasses.length} 节课`,
          body: `明早第一节 ${first.startTime}《${first.courseName}》@${first.room}，记得设好闹钟`,
        });
      }
    }
  }

  // Add Final Exam Reminders (1 day eve reminder + pre-exam lead reminder, default 60 min)
  const horizonEndMs = fromDate.getTime() + Math.max(horizonDays, 14) * 86400000;
  for (const ex of exams) {
    const examStartDt = combineLocalDateTime(ex.examDate, ex.startTime);
    if (examStartDt.getTime() < fromDate.getTime() || examStartDt.getTime() > horizonEndMs) {
      continue;
    }
    const lead = ex.reminderMinutes ?? 60;
    const preExamDt = new Date(examStartDt.getTime() - lead * 60 * 1000);
    if (preExamDt.getTime() >= fromDate.getTime()) {
      reminders.push({
        id: `rem_exam_${ex.id}`,
        type: 'exam',
        triggerAt: formatIsoLocal(preExamDt),
        date: formatLocalDate(preExamDt),
        title: `📝 期末考试提醒：${ex.courseName}`,
        body: `${lead} 分钟后（${ex.startTime}）在 ${ex.room}${ex.seatNumber ? `（座位 ${ex.seatNumber}）` : ''}开考，请带好证件！`,
        examId: ex.id,
        courseName: ex.courseName,
        room: ex.room,
        leadMinutes: lead,
      });
    }

    // Previous evening 20:00 reminder
    const eveDate = new Date(examStartDt.getFullYear(), examStartDt.getMonth(), examStartDt.getDate() - 1, 20, 0, 0);
    if (eveDate.getTime() >= fromDate.getTime()) {
      reminders.push({
        id: `rem_exam_eve_${ex.id}`,
        type: 'exam-eve',
        triggerAt: formatIsoLocal(eveDate),
        date: formatLocalDate(eveDate),
        title: `📝 明日有期末考试：${ex.courseName}`,
        body: `明日 ${ex.startTime}-${ex.endTime} · ${ex.room}${ex.seatNumber ? ` · 座位 ${ex.seatNumber}` : ''}，提前备好学生证与文具`,
        examId: ex.id,
        courseName: ex.courseName,
        room: ex.room,
      });
    }
  }

  reminders.sort((a, b) => a.triggerAt.localeCompare(b.triggerAt));
  return reminders;
}
