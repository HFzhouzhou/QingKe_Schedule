import type {
  Course,
  ExamItem,
  FreeTimeSlot,
  GridCourseCard,
  GridExamCard,
  GridSlotCluster,
  LiveClassStatus,
  Schedule,
  ThemeSettings,
  TodayClassItem,
} from './types.js';
import { getActiveTimeSlots, pickDeterministicColor } from './templates.js';
import { formatLocalDate, formatWeeks, getSemesterWeekInfo, isCourseInWeek, parseLocalDate } from './weeks.js';

/**
 * Build weekly timetable grid clusters for a specific week number.
 * Features:
 *  - Separates current-week courses vs optional non-current-week preview cards
 *  - Automatically detects overlapping courses (重课/撞课) and stacks them cleanly
 *    with current-week courses prioritized on top!
 */
export function buildWeeklyGrid(
  courses: Course[],
  weekNumber: number,
  options: {
    showNonCurrentWeek?: boolean;
    paletteId?: ThemeSettings['paletteId'];
  } = {}
): GridSlotCluster[] {
  const { showNonCurrentWeek = true, paletteId = 'morandi' } = options;
  const rawCards: GridCourseCard[] = [];

  for (const course of courses) {
    const color = course.customColor || pickDeterministicColor(course.fingerprint || course.name, paletteId);
    const displayName = course.customNickname?.trim() || course.name;

    for (const session of course.sessions) {
      const inWeek = isCourseInWeek(session.weeks, weekNumber);
      if (!inWeek && !showNonCurrentWeek) {
        continue;
      }

      rawCards.push({
        courseId: course.id,
        sessionId: session.id,
        courseName: course.name,
        displayName,
        room: session.room,
        teacher: session.teacher,
        dayOfWeek: session.dayOfWeek,
        startSection: session.startSection,
        endSection: session.endSection,
        span: Math.max(1, session.endSection - session.startSection + 1),
        color,
        isCurrentWeek: inWeek,
        weeksText: formatWeeks(session.weeks),
        hasTodos: course.todos.some((t) => !t.completed),
        hasNote: Boolean(course.customNote.trim()),
        source: course.source,
      });
    }
  }

  // Group by weekday and merge overlapping intervals into conflict clusters
  const clusters: GridSlotCluster[] = [];
  for (let day = 1; day <= 7; day++) {
    const dayCards = rawCards
      .filter((c) => c.dayOfWeek === day)
      .sort((a, b) => {
        if (a.startSection !== b.startSection) return a.startSection - b.startSection;
        // Prioritize current-week card over non-current-week card
        if (a.isCurrentWeek !== b.isCurrentWeek) return a.isCurrentWeek ? -1 : 1;
        return b.span - a.span;
      });

    const groups: GridCourseCard[][] = [];
    for (const card of dayCards) {
      // Find existing overlapping group on this day
      const targetGroup = groups.find((g) =>
        g.some(
          (existing) =>
            card.startSection <= existing.endSection && card.endSection >= existing.startSection
        )
      );
      if (targetGroup) {
        targetGroup.push(card);
      } else {
        groups.push([card]);
      }
    }

    for (const group of groups) {
      // Sort group so active current-week courses are always promoted to primary card
      group.sort((a, b) => {
        if (a.isCurrentWeek !== b.isCurrentWeek) return a.isCurrentWeek ? -1 : 1;
        return a.startSection - b.startSection;
      });

      const primary = group[0];
      // If primary is active (current week), only count OTHER active courses as true conflicts
      // while keeping non-current-week cards tucked behind without alarming conflict badge if desired
      const otherCards = group.slice(1);
      const activeConflicts = group.filter((c) => c.isCurrentWeek);

      clusters.push({
        dayOfWeek: day,
        startSection: primary.startSection,
        endSection: primary.endSection,
        primary,
        conflicts: otherCards,
        isConflict: activeConflicts.length > 1,
      });
    }
  }

  return clusters;
}

/**
 * Partner / Roommate Free-Time Comparator (双人/情侣/室友共同空课对比)
 * Compares two schedules for a target week and finds every contiguous block
 * where BOTH students have no classes!
 */
export function compareFreeSlots(
  scheduleA: Schedule,
  scheduleB: Schedule,
  weekNumber: number,
  includeWeekend = false
): FreeTimeSlot[] {
  const slots = getActiveTimeSlots(scheduleA);
  const maxSection = slots.length || 12;
  const maxDay = includeWeekend ? 7 : 5;
  const slotMap = new Map(slots.map((s) => [s.section, s]));

  const buildBusySet = (schedule: Schedule) => {
    const busy = new Set<string>();
    for (const course of schedule.courses) {
      for (const session of course.sessions) {
        if (!isCourseInWeek(session.weeks, weekNumber)) continue;
        for (let sec = session.startSection; sec <= session.endSection; sec++) {
          busy.add(`${session.dayOfWeek}:${sec}`);
        }
      }
    }
    return busy;
  };

  const busyA = buildBusySet(scheduleA);
  const busyB = buildBusySet(scheduleB);
  const freeBlocks: FreeTimeSlot[] = [];

  for (let day = 1; day <= maxDay; day++) {
    let runStart: number | null = null;
    for (let sec = 1; sec <= maxSection + 1; sec++) {
      const isBothFree =
        sec <= maxSection && !busyA.has(`${day}:${sec}`) && !busyB.has(`${day}:${sec}`);
      if (isBothFree && runStart === null) {
        runStart = sec;
      } else if (!isBothFree && runStart !== null) {
        const endSec = sec - 1;
        // Group meaningful free blocks (at least 2 contiguous sections)
        if (endSec - runStart + 1 >= 2) {
          freeBlocks.push({
            dayOfWeek: day,
            startSection: runStart,
            endSection: endSec,
            startTime: slotMap.get(runStart)?.startTime ?? '08:00',
            endTime: slotMap.get(endSec)?.endTime ?? '22:00',
          });
        }
        runStart = null;
      }
    }
  }

  return freeBlocks;
}

export function getScheduleStats(schedule: Schedule, currentWeek: number): {
  totalCourses: number;
  totalCredits: number;
  thisWeekSessions: number;
  pendingTodos: number;
} {
  let totalCredits = 0;
  let thisWeekSessions = 0;
  let pendingTodos = 0;

  for (const c of schedule.courses) {
    totalCredits += c.credits ?? 0;
    pendingTodos += c.todos.filter((t) => !t.completed).length;
    for (const s of c.sessions) {
      if (isCourseInWeek(s.weeks, currentWeek)) {
        thisWeekSessions++;
      }
    }
  }

  return {
    totalCourses: schedule.courses.length,
    totalCredits: Math.round(totalCredits * 10) / 10,
    thisWeekSessions,
    pendingTodos,
  };
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

/**
 * Compute real-time Apple-style Live Class Status for the big-screen hero card:
 * Answers at a glance:
 *  - What time is it right now?
 *  - Which class is ongoing right now (+ exact progress % & remaining minutes)?
 *  - Or how many minutes until the next class and which room to walk to?
 *  - Complete today's timeline + tomorrow's first class preview!
 */
/**
 * Map final exams onto a specific week's timetable grid slots so exams appear
 * directly inside the Weekly Timetable alongside regular classes!
 */
export function buildWeeklyExamCards(
  exams: ExamItem[],
  schedule: Schedule,
  weekNumber: number
): GridExamCard[] {
  if (!exams || exams.length === 0) return [];
  const slots = getActiveTimeSlots(schedule);
  if (slots.length === 0) return [];

  const semStart = parseLocalDate(schedule.semesterStartDate);
  const cards: GridExamCard[] = [];

  for (const ex of exams) {
    const exDate = parseLocalDate(ex.examDate);
    const diffDays = Math.floor((exDate.getTime() - semStart.getTime()) / 86400000);
    if (diffDays < 0) continue;
    const exWeek = Math.floor(diffDays / 7) + 1;
    if (exWeek !== weekNumber) continue;

    const dayOfWeek = exDate.getDay() || 7;
    const sMin = hhmmToMinutes(ex.startTime);
    const eMin = hhmmToMinutes(ex.endTime);

    // Find closest matching section range from active bell schedule
    let startSection = 1;
    let bestStartDiff = Infinity;
    let endSection = 2;
    let bestEndDiff = Infinity;

    for (const sl of slots) {
      const slStart = hhmmToMinutes(sl.startTime);
      const slEnd = hhmmToMinutes(sl.endTime);
      const dStart = Math.abs(slStart - sMin);
      if (dStart < bestStartDiff) {
        bestStartDiff = dStart;
        startSection = sl.section;
      }
      const dEnd = Math.abs(slEnd - eMin);
      if (dEnd < bestEndDiff) {
        bestEndDiff = dEnd;
        endSection = sl.section;
      }
    }

    if (endSection < startSection) {
      endSection = Math.min(slots.length, startSection + 1);
    }

    cards.push({
      examId: ex.id,
      courseName: ex.courseName,
      examDate: ex.examDate,
      dayOfWeek,
      startSection,
      endSection,
      startTime: ex.startTime,
      endTime: ex.endTime,
      room: ex.room,
      seatNumber: ex.seatNumber,
      note: ex.note,
    });
  }

  return cards;
}

export function getLiveClassStatus(
  schedule: Schedule,
  paletteId: ThemeSettings['paletteId'] = 'morandi',
  now: Date = new Date(),
  exams: ExamItem[] = []
): LiveClassStatus {
  const weekInfo = getSemesterWeekInfo(schedule.semesterStartDate, schedule.totalWeeks, now);
  const weekdayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const nowHH = String(now.getHours()).padStart(2, '0');
  const nowMM = String(now.getMinutes()).padStart(2, '0');
  const nowSS = String(now.getSeconds()).padStart(2, '0');
  const dateText = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdayLabels[now.getDay()]}`;

  const slots = getActiveTimeSlots(schedule);
  const slotMap = new Map(slots.map((s) => [s.section, s]));
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const collectDayClasses = (targetDate: Date): TodayClassItem[] => {
    const info = getSemesterWeekInfo(schedule.semesterStartDate, schedule.totalWeeks, targetDate);
    const targetDateStr = formatLocalDate(targetDate);
    const list: TodayClassItem[] = [];

    // 1. Add final exams scheduled on this date first (always shown even in exam week!)
    for (const ex of exams) {
      if (ex.examDate !== targetDateStr) continue;
      const startMinutes = hhmmToMinutes(ex.startTime);
      const endMinutes = hhmmToMinutes(ex.endTime);
      list.push({
        courseId: ex.id,
        sessionId: `exam_${ex.id}`,
        examId: ex.id,
        isExam: true,
        seatNumber: ex.seatNumber,
        courseName: ex.courseName,
        displayName: `【期末考】${ex.courseName}`,
        room: ex.seatNumber ? `${ex.room} · ${ex.seatNumber}` : ex.room,
        teacher: '期末考试',
        color: '#FF3B30',
        startSection: 1,
        endSection: 2,
        startTime: ex.startTime,
        endTime: ex.endTime,
        startMinutes,
        endMinutes,
        status: 'upcoming',
        progressPct: 0,
        remainingMinutes: Math.max(0, startMinutes - nowMins),
      });
    }

    if (info.status === 'in-term') {
      const dow = targetDate.getDay() || 7;
      for (const course of schedule.courses) {
        const color = course.customColor || pickDeterministicColor(course.fingerprint || course.name, paletteId);
        const displayName = course.customNickname?.trim() || course.name;
        for (const session of course.sessions) {
          if (session.dayOfWeek !== dow) continue;
          if (!isCourseInWeek(session.weeks, info.rawWeek)) continue;
          const sSlot = slotMap.get(session.startSection);
          const eSlot = slotMap.get(session.endSection);
          if (!sSlot || !eSlot) continue;
          const startMinutes = hhmmToMinutes(sSlot.startTime);
          const endMinutes = hhmmToMinutes(eSlot.endTime);

          list.push({
            courseId: course.id,
            sessionId: session.id,
            courseName: course.name,
            displayName,
            room: session.room,
            teacher: session.teacher,
            color,
            startSection: session.startSection,
            endSection: session.endSection,
            startTime: sSlot.startTime,
            endTime: eSlot.endTime,
            startMinutes,
            endMinutes,
            status: 'upcoming',
            progressPct: 0,
            remainingMinutes: Math.max(0, startMinutes - nowMins),
          });
        }
      }
    }

    list.sort((a, b) => a.startMinutes - b.startMinutes || a.startSection - b.startSection);
    return list;
  };

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowList = collectDayClasses(tomorrow);
  const tomorrowFirst = tomorrowList[0]
    ? {
        courseName: tomorrowList[0].displayName,
        startTime: tomorrowList[0].startTime,
        room: tomorrowList[0].room,
      }
    : null;

  const todayClasses = collectDayClasses(now);

  if ((weekInfo.status === 'before-term' || weekInfo.status === 'vacation') && todayClasses.length === 0) {
    return {
      mode: weekInfo.status,
      nowTimeText: `${nowHH}:${nowMM}`,
      nowSecondsText: nowSS,
      dateText,
      weekNumber: weekInfo.clampedWeek,
      weekLabel: weekInfo.label,
      activeClass: null,
      nextClass: null,
      todayClasses: [],
      tomorrowFirst,
    };
  }

  let activeClass: TodayClassItem | null = null;
  let nextClass: TodayClassItem | null = null;

  for (const item of todayClasses) {
    if (nowMins >= item.startMinutes && nowMins < item.endMinutes) {
      item.status = 'ongoing';
      const dur = Math.max(1, item.endMinutes - item.startMinutes);
      item.progressPct = Math.min(100, Math.max(0, Math.round(((nowMins - item.startMinutes) / dur) * 100)));
      item.remainingMinutes = Math.max(1, item.endMinutes - nowMins);
      if (!activeClass) activeClass = item;
    } else if (nowMins >= item.endMinutes) {
      item.status = 'past';
      item.progressPct = 100;
      item.remainingMinutes = 0;
    } else {
      item.remainingMinutes = item.startMinutes - nowMins;
      if (!nextClass) {
        item.status = 'next';
        nextClass = item;
      } else {
        item.status = 'upcoming';
      }
    }
  }

  let mode: LiveClassStatus['mode'] = 'no-class-today';
  if (activeClass) mode = 'in-class';
  else if (nextClass) mode = 'upcoming';
  else if (todayClasses.length > 0) mode = 'done-today';

  return {
    mode,
    nowTimeText: `${nowHH}:${nowMM}`,
    nowSecondsText: nowSS,
    dateText,
    weekNumber: weekInfo.clampedWeek,
    weekLabel: weekInfo.label,
    activeClass,
    nextClass,
    todayClasses,
    tomorrowFirst,
  };
}
