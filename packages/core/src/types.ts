export type PlatformType = 'mp-weixin' | 'ios' | 'android' | 'h5';

export type AcademicSystemType =
  | 'zhengfang-new'
  | 'zhengfang-old'
  | 'qiangzhi'
  | 'qingguo'
  | 'shuwei'
  | 'urp'
  | 'wisedu'
  | 'generic-table'
  | 'ics'
  | 'ai-vision'
  | 'manual';

export type SeasonMode = 'summer' | 'winter';

export interface TimeSlot {
  section: number; // 1-based section index
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  period: 'morning' | 'afternoon' | 'evening';
}

export interface TimeTableTemplate {
  id: string;
  name: string;
  season: SeasonMode;
  summerSlots: TimeSlot[];
  winterSlots: TimeSlot[];
}

export interface HomeworkTodo {
  id: string;
  title: string;
  dueDate?: string; // ISO date string YYYY-MM-DD or YYYY-MM-DD HH:mm
  completed: boolean;
  createdAt: string;
}

/**
 * Single scheduled time-location session of a course.
 * One course (e.g. 高等数学) can have multiple sessions per week
 * (e.g. Mon 1-2 in A201, Wed 3-4 in B305).
 */
export interface CourseSession {
  id: string;
  dayOfWeek: number; // 1 (Mon) to 7 (Sun)
  startSection: number; // 1-based inclusive
  endSection: number; // 1-based inclusive
  weeks: number[]; // Normalized sorted unique 1-based week numbers, e.g. [1,2,3,5,7]
  rawWeekText?: string; // Original string like "1-16周(单)"
  room: string;
  teacher: string;
}

/**
 * Canonical Course entity.
 * Explicitly separates official synced fields from user custom fields
 * so one-click academic sync preserves personal data losslessly.
 */
export interface Course {
  id: string;
  scheduleId: string;
  // --- Official Synced Fields ---
  officialCode?: string; // Academic system course code (kch / courseId)
  fingerprint: string; // Deterministic key for diff matching
  name: string;
  credits?: number;
  source: 'official' | 'manual' | 'shared' | 'imported';
  sessions: CourseSession[];
  // --- User Custom Fields (Always preserved across syncs!) ---
  customNickname?: string;
  customColor?: string;
  customNote: string;
  customReminderMinutes?: number | null; // null/undefined => use global setting
  todos: HomeworkTodo[];
  createdAt: string;
  updatedAt: string;
}

export interface SchoolBinding {
  schoolId: string;
  schoolName: string;
  systemType: AcademicSystemType;
  portalUrl: string;
  lastScheduleUrl?: string;
  studentId?: string;
  academicYear?: string; // e.g. "2026-2027"
  termCode?: string; // e.g. "1" or "2"
  adapterVersion?: string;
  lastSyncedAt?: string;
}

export interface Schedule {
  id: string;
  ownerId: string;
  name: string; // e.g. "2026秋·主课表"
  semesterStartDate: string; // YYYY-MM-DD (Monday of Week 1)
  totalWeeks: number; // typically 16-24
  isCurrent: boolean;
  seasonMode: SeasonMode;
  timeTable: TimeTableTemplate;
  schoolBinding?: SchoolBinding | null;
  courses: Course[];
  shareCode?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExamItem {
  id: string;
  scheduleId: string;
  courseName: string;
  courseCode?: string;
  fingerprint?: string;
  source?: 'official' | 'manual';
  examDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  room: string;
  seatNumber?: string;
  campus?: string;
  note?: string;
  reminderMinutes?: number; // default 60 min before exam
  syncedAt?: string;
}

export interface GridExamCard {
  examId: string;
  courseName: string;
  examDate: string;
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  startTime: string;
  endTime: string;
  room: string;
  seatNumber?: string;
  note?: string;
}

export interface ReminderSettings {
  enabled: boolean;
  defaultLeadMinutes: number; // e.g. 15 minutes before class
  morningSummaryEnabled: boolean;
  morningSummaryTime: string; // HH:mm e.g. "07:30"
  eveningSummaryEnabled: boolean;
  eveningSummaryTime: string; // HH:mm e.g. "21:30"
  skipHolidays: boolean;
  holidayDates: string[]; // YYYY-MM-DD list to skip class reminders
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  wechatSubscribeQuota: number;
}

export interface ThemeSettings {
  paletteId: 'morandi' | 'macaron' | 'forest' | 'ocean' | 'midnight';
  darkMode: boolean;
  showWeekend: boolean;
  showNonCurrentWeek: boolean;
  showTeacher: boolean;
  showTimeRail: boolean;
  cardOpacity: number; // 0.5 - 1.0
  cardRadius: number; // 4 - 18 px
  backgroundImage?: string | null;
  backgroundBlur: number; // 0 - 20 px
  fontSize: 'sm' | 'md' | 'lg';
}

export interface UserPreferences {
  reminder: ReminderSettings;
  theme: ThemeSettings;
  updatedAt: string;
}

export interface SchoolProfile {
  id: string;
  name: string;
  shortName: string;
  province: string;
  city: string;
  level: 'university' | 'vocational' | 'k12' | 'universal';
  systemType: AcademicSystemType;
  portalUrl: string;
  schedulePathHint?: string;
  defaultTemplateId: string;
  adapterVersion: string;
  tags: string[];
}

export interface ParsedCourseInput {
  officialCode?: string;
  name: string;
  credits?: number;
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  weeks: number[];
  rawWeekText?: string;
  room: string;
  teacher: string;
}

export interface ParseResult {
  success: boolean;
  systemType: AcademicSystemType;
  courses: ParsedCourseInput[];
  warnings: string[];
  rawCount: number;
  detectedMeta?: {
    semester?: string;
    studentName?: string;
    schoolName?: string;
  };
}

export type DiffChangeKind = 'added' | 'removed' | 'modified';

export interface FieldChange {
  field: 'room' | 'teacher' | 'time' | 'weeks' | 'name';
  label: string;
  before: string;
  after: string;
}

export interface CourseDiffItem {
  kind: DiffChangeKind;
  courseName: string;
  fingerprint: string;
  summary: string;
  changes: FieldChange[];
  existingCourseId?: string;
  incomingCourse?: Course;
  preservedCustomFields?: {
    hasNote: boolean;
    todoCount: number;
    hasCustomColor: boolean;
    hasCustomReminder: boolean;
  };
}

export interface SyncDiffReport {
  generatedAt: string;
  hasChanges: boolean;
  added: CourseDiffItem[];
  removed: CourseDiffItem[];
  modified: CourseDiffItem[];
  unchangedCount: number;
  preservedManualCoursesCount: number;
  preservedNotesCount: number;
}

export interface SyncHistoryRecord {
  id: string;
  scheduleId: string;
  schoolName: string;
  systemType: AcademicSystemType;
  syncedAt: string;
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
  summary: string;
}

export interface GridCourseCard {
  courseId: string;
  sessionId: string;
  courseName: string;
  displayName: string;
  room: string;
  teacher: string;
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  span: number;
  color: string;
  isCurrentWeek: boolean;
  weeksText: string;
  hasTodos: boolean;
  hasNote: boolean;
  source: Course['source'];
}

export interface GridSlotCluster {
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  primary: GridCourseCard;
  conflicts: GridCourseCard[];
  isConflict: boolean;
}

export interface FreeTimeSlot {
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  startTime: string;
  endTime: string;
}

export interface ScheduledReminder {
  id: string;
  type: 'class' | 'exam' | 'exam-eve' | 'morning-summary' | 'evening-summary';
  triggerAt: string; // ISO datetime string
  date: string; // YYYY-MM-DD
  title: string;
  body: string;
  courseId?: string;
  examId?: string;
  courseName?: string;
  room?: string;
  leadMinutes?: number;
}

export interface TodayClassItem {
  courseId: string;
  sessionId: string;
  examId?: string;
  isExam?: boolean;
  seatNumber?: string;
  courseName: string;
  displayName: string;
  room: string;
  teacher: string;
  color: string;
  startSection: number;
  endSection: number;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  startMinutes: number;
  endMinutes: number;
  status: 'past' | 'ongoing' | 'next' | 'upcoming';
  progressPct: number; // 0..100 when ongoing
  remainingMinutes: number; // minutes left until end (ongoing) or start (next/upcoming)
}

export interface LiveClassStatus {
  mode: 'in-class' | 'upcoming' | 'done-today' | 'no-class-today' | 'vacation' | 'before-term';
  nowTimeText: string; // HH:mm
  nowSecondsText: string; // ss
  dateText: string; // 12月15日 周二
  weekNumber: number;
  weekLabel: string;
  activeClass: TodayClassItem | null;
  nextClass: TodayClassItem | null;
  todayClasses: TodayClassItem[];
  tomorrowFirst: {
    courseName: string;
    startTime: string;
    room: string;
  } | null;
}
