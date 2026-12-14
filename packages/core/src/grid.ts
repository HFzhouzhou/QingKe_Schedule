import type {
  Course,
  FreeTimeSlot,
  GridCourseCard,
  GridSlotCluster,
  Schedule,
  ThemeSettings,
} from './types.js';
import { getActiveTimeSlots, pickDeterministicColor } from './templates.js';
import { formatWeeks, isCourseInWeek } from './weeks.js';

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
