import type {
  Course,
  CourseDiffItem,
  CourseSession,
  FieldChange,
  ParsedCourseInput,
  SyncDiffReport,
} from './types.js';
import { createCourseFingerprint } from './templates.js';
import { formatWeeks, normalizeWeeks } from './weeks.js';

const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function makeId(prefix: string, seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}_${(h >>> 0).toString(36)}`;
}

/**
 * Group flat ParsedCourseInput[] (one entry per time slot) into canonical Course[]
 * where multi-session courses (e.g. Mon 1-2 & Wed 3-4) are cleanly combined under
 * one Course entity with deterministic fingerprints.
 */
export function groupParsedIntoCourses(
  parsedItems: ParsedCourseInput[],
  scheduleId: string,
  source: Course['source'] = 'official',
  nowIso: string = new Date().toISOString()
): Course[] {
  const byFingerprint = new Map<string, Course>();

  for (const item of parsedItems) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const fp = createCourseFingerprint(cleanName, item.officialCode);
    const weeks = normalizeWeeks(item.weeks);
    const sessionSeed = `${fp}|${item.dayOfWeek}|${item.startSection}-${item.endSection}|${item.room}|${weeks.join(',')}`;

    const session: CourseSession = {
      id: makeId('ses', sessionSeed),
      dayOfWeek: item.dayOfWeek,
      startSection: item.startSection,
      endSection: item.endSection,
      weeks,
      rawWeekText: item.rawWeekText || formatWeeks(weeks),
      room: item.room.trim() || '待定教室',
      teacher: item.teacher.trim(),
    };

    const existing = byFingerprint.get(fp);
    if (existing) {
      // Deduplicate identical sessions
      const dup = existing.sessions.some(
        (s) =>
          s.dayOfWeek === session.dayOfWeek &&
          s.startSection === session.startSection &&
          s.endSection === session.endSection &&
          s.room === session.room &&
          s.weeks.join(',') === session.weeks.join(',')
      );
      if (!dup) {
        existing.sessions.push(session);
      }
      if (!existing.credits && item.credits) {
        existing.credits = item.credits;
      }
    } else {
      byFingerprint.set(fp, {
        id: makeId('crs', `${scheduleId}:${fp}`),
        scheduleId,
        officialCode: item.officialCode,
        fingerprint: fp,
        name: cleanName,
        credits: item.credits,
        source,
        sessions: [session],
        customNote: '',
        todos: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  // Sort sessions canonically inside each course for stable diff comparison
  for (const course of byFingerprint.values()) {
    course.sessions.sort(
      (a, b) => a.dayOfWeek - b.dayOfWeek || a.startSection - b.startSection || a.endSection - b.endSection
    );
  }

  return Array.from(byFingerprint.values());
}

function describeSessionTime(s: CourseSession): string {
  return `${WEEKDAY_NAMES[s.dayOfWeek] || `周${s.dayOfWeek}`} 第${s.startSection}-${s.endSection}节`;
}

function summarizeSessions(sessions: CourseSession[]): string {
  return sessions
    .map((s) => `${describeSessionTime(s)}(${formatWeeks(s.weeks)}) @${s.room}`)
    .join('；');
}

function compareCourseFields(existing: Course, incoming: Course): FieldChange[] {
  const changes: FieldChange[] = [];

  if (existing.name !== incoming.name) {
    changes.push({
      field: 'name',
      label: '课程名变更',
      before: existing.name,
      after: incoming.name,
    });
  }

  const oldRooms = Array.from(new Set(existing.sessions.map((s) => s.room))).join(' / ');
  const newRooms = Array.from(new Set(incoming.sessions.map((s) => s.room))).join(' / ');
  if (oldRooms !== newRooms) {
    changes.push({
      field: 'room',
      label: '上课教室变更',
      before: oldRooms || '无',
      after: newRooms || '无',
    });
  }

  const oldTimes = existing.sessions.map(describeSessionTime).join(' / ');
  const newTimes = incoming.sessions.map(describeSessionTime).join(' / ');
  if (oldTimes !== newTimes) {
    changes.push({
      field: 'time',
      label: '上课时间/节次调整',
      before: oldTimes,
      after: newTimes,
    });
  }

  const oldWeeks = existing.sessions.map((s) => formatWeeks(s.weeks)).join(' / ');
  const newWeeks = incoming.sessions.map((s) => formatWeeks(s.weeks)).join(' / ');
  if (oldWeeks !== newWeeks) {
    changes.push({
      field: 'weeks',
      label: '上课周次变更',
      before: oldWeeks,
      after: newWeeks,
    });
  }

  const oldTeachers = Array.from(new Set(existing.sessions.map((s) => s.teacher).filter(Boolean))).join(' / ');
  const newTeachers = Array.from(new Set(incoming.sessions.map((s) => s.teacher).filter(Boolean))).join(' / ');
  if (oldTeachers !== newTeachers) {
    changes.push({
      field: 'teacher',
      label: '授课教师变更',
      before: oldTeachers || '无',
      after: newTeachers || '无',
    });
  }

  return changes;
}

/**
 * Compute rich diff report between current schedule courses and freshly synced official courses.
 * Manual user-created courses (`source === 'manual'`) are NEVER marked as removed during official sync!
 */
export function computeCourseDiff(
  existingCourses: Course[],
  incomingCourses: Course[],
  nowIso: string = new Date().toISOString()
): SyncDiffReport {
  const officialExisting = existingCourses.filter((c) => c.source !== 'manual');
  const manualExisting = existingCourses.filter((c) => c.source === 'manual');

  const existingMap = new Map<string, Course>();
  for (const c of officialExisting) {
    existingMap.set(c.fingerprint, c);
  }

  const incomingMap = new Map<string, Course>();
  for (const c of incomingCourses) {
    incomingMap.set(c.fingerprint, c);
  }

  const added: CourseDiffItem[] = [];
  const modified: CourseDiffItem[] = [];
  const removed: CourseDiffItem[] = [];
  let unchangedCount = 0;
  let preservedNotesCount = 0;

  for (const incoming of incomingCourses) {
    const existing = existingMap.get(incoming.fingerprint);
    if (!existing) {
      added.push({
        kind: 'added',
        courseName: incoming.name,
        fingerprint: incoming.fingerprint,
        summary: `新增课程：${summarizeSessions(incoming.sessions)}`,
        changes: [],
        incomingCourse: incoming,
      });
      continue;
    }

    const hasPersonalData =
      Boolean(existing.customNote.trim()) ||
      existing.todos.length > 0 ||
      Boolean(existing.customColor) ||
      existing.customReminderMinutes !== undefined;
    if (Boolean(existing.customNote.trim()) || existing.todos.length > 0) {
      preservedNotesCount++;
    }

    const fieldChanges = compareCourseFields(existing, incoming);
    if (fieldChanges.length === 0) {
      unchangedCount++;
    } else {
      const summary = fieldChanges
        .map((ch) => `${ch.label}（${ch.before} → ${ch.after}）`)
        .join('；');
      modified.push({
        kind: 'modified',
        courseName: incoming.name,
        fingerprint: incoming.fingerprint,
        summary,
        changes: fieldChanges,
        existingCourseId: existing.id,
        incomingCourse: incoming,
        preservedCustomFields: hasPersonalData
          ? {
              hasNote: Boolean(existing.customNote.trim()),
              todoCount: existing.todos.length,
              hasCustomColor: Boolean(existing.customColor),
              hasCustomReminder: existing.customReminderMinutes !== undefined && existing.customReminderMinutes !== null,
            }
          : undefined,
      });
    }
  }

  for (const existing of officialExisting) {
    if (!incomingMap.has(existing.fingerprint)) {
      removed.push({
        kind: 'removed',
        courseName: existing.name,
        fingerprint: existing.fingerprint,
        summary: `教务系统已移除/停课：原排课 ${summarizeSessions(existing.sessions)}`,
        changes: [],
        existingCourseId: existing.id,
      });
    }
  }

  // Count manual courses' notes too
  for (const m of manualExisting) {
    if (m.customNote.trim() || m.todos.length > 0) {
      preservedNotesCount++;
    }
  }

  return {
    generatedAt: nowIso,
    hasChanges: added.length > 0 || modified.length > 0 || removed.length > 0,
    added,
    removed,
    modified,
    unchangedCount,
    preservedManualCoursesCount: manualExisting.length,
    preservedNotesCount,
  };
}

export interface MergeOptions {
  applyAdded?: boolean;
  applyModified?: boolean;
  applyRemoved?: boolean;
  preserveManualCourses?: boolean;
}

/**
 * Lossless smart merge of official academic sync into user's schedule:
 * - Updates official schedule fields (sessions, room, teacher, weeks, officialCode)
 * - 100% preserves user custom fields (customNickname, customColor, customNote, todos, customReminderMinutes)
 * - 100% preserves user-manually-added courses (source === 'manual') by default
 */
export function mergeScheduleSafely(
  existingCourses: Course[],
  incomingCourses: Course[],
  options: MergeOptions = {},
  nowIso: string = new Date().toISOString()
): { mergedCourses: Course[]; diff: SyncDiffReport } {
  const {
    applyAdded = true,
    applyModified = true,
    applyRemoved = true,
    preserveManualCourses = true,
  } = options;

  const diff = computeCourseDiff(existingCourses, incomingCourses, nowIso);
  const existingOfficialMap = new Map<string, Course>();
  const manualCourses: Course[] = [];

  for (const c of existingCourses) {
    if (c.source === 'manual') {
      manualCourses.push(c);
    } else {
      existingOfficialMap.set(c.fingerprint, c);
    }
  }

  const incomingMap = new Map<string, Course>();
  for (const inc of incomingCourses) {
    incomingMap.set(inc.fingerprint, inc);
  }

  const merged: Course[] = [];

  // 1. Handle existing official courses (update or keep or remove)
  for (const existing of existingOfficialMap.values()) {
    const incoming = incomingMap.get(existing.fingerprint);
    if (!incoming) {
      if (!applyRemoved) {
        merged.push(existing);
      }
      continue;
    }

    if (applyModified) {
      merged.push({
        ...existing,
        // Overwrite official academic fields cleanly
        officialCode: incoming.officialCode ?? existing.officialCode,
        name: incoming.name,
        credits: incoming.credits ?? existing.credits,
        sessions: incoming.sessions,
        source: 'official',
        // Explicitly preserve all user custom fields!
        customNickname: existing.customNickname,
        customColor: existing.customColor,
        customNote: existing.customNote,
        customReminderMinutes: existing.customReminderMinutes,
        todos: existing.todos,
        updatedAt: nowIso,
      });
    } else {
      merged.push(existing);
    }
  }

  // 2. Append newly added official courses
  if (applyAdded) {
    for (const incoming of incomingCourses) {
      if (!existingOfficialMap.has(incoming.fingerprint)) {
        merged.push({
          ...incoming,
          source: 'official',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  // 3. Re-attach user-created manual courses untouched
  if (preserveManualCourses) {
    merged.push(...manualCourses);
  }

  return { mergedCourses: merged, diff };
}
