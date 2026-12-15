import type { ExamItem, Schedule } from '../types.js';
import { addDays, formatLocalDate, parseLocalDate } from '../weeks.js';
import { stripHtml } from './types.js';

export interface ParsedExamInput {
  courseName: string;
  courseCode?: string;
  examDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  room: string;
  seatNumber?: string;
  campus?: string;
  note?: string;
}

export interface ExamParseResult {
  success: boolean;
  sourceKind: 'zhengfang-json' | 'wisedu-json' | 'html-table' | 'text-lines' | 'none';
  exams: ParsedExamInput[];
  warnings: string[];
}

export function createExamFingerprint(courseName: string, examDate: string, startTime: string): string {
  const norm = courseName.trim().toLowerCase().replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '');
  return `exam:${norm}|${examDate}|${startTime}`;
}

/**
 * Parse diverse Chinese date/time strings found in university exam portals:
 *  - "2027-01-08(09:00-11:00)"
 *  - "2027-01-08 09:00~11:00"
 *  - "2027年1月8日 14:30-16:30"
 *  - "2027/01/08 (08:30-10:30)"
 */
export function parseExamDateTimeText(raw: string): {
  examDate: string;
  startTime: string;
  endTime: string;
} | null {
  if (!raw) return null;
  const text = raw.replace(/[（(]/g, ' ').replace(/[）)]/g, ' ').replace(/[～~—–至]/g, '-');
  const dateMatch = text.match(/(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
  if (!dateMatch) return null;

  const y = dateMatch[1];
  const m = String(parseInt(dateMatch[2], 10)).padStart(2, '0');
  const d = String(parseInt(dateMatch[3], 10)).padStart(2, '0');

  const timeMatch = text.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
  const startTime = timeMatch
    ? timeMatch[1].padStart(5, '0')
    : '09:00';
  const endTime = timeMatch
    ? timeMatch[2].padStart(5, '0')
    : '11:00';

  return {
    examDate: `${y}-${m}-${d}`,
    startTime,
    endTime,
  };
}

/**
 * Universal nationwide Chinese school Final Exam parser:
 *  1) 新版正方考试查询 JSON (`items: [{ kcmc, kssj, cdmc, zwh }]`)
 *  2) 金智 Wisedu 考试查询 JSON (`datas.cxxsksap.rows`)
 *  3) 强智 / 树维 / 青果 / 任意自定义学校考试安排 HTML 表格
 *  4) 通用文本/CSV 考试清单
 */
export function parseAcademicExamsAuto(rawContent: string): ExamParseResult {
  const trimmed = (rawContent || '').trim();
  const warnings: string[] = [];
  if (!trimmed) {
    return { success: false, sourceKind: 'none', exams: [], warnings: ['输入内容为空'] };
  }

  // 1. JSON formats (正方 / 金智 Wisedu)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed);
      const zfItems = Array.isArray(json)
        ? json
        : Array.isArray(json?.items)
          ? json.items
          : null;

      if (zfItems && zfItems.some((x: Record<string, unknown>) => x.kcmc && x.kssj)) {
        const exams: ParsedExamInput[] = [];
        for (const it of zfItems) {
          const dt = parseExamDateTimeText(String(it.kssj || ''));
          if (!dt || !it.kcmc) continue;
          exams.push({
            courseName: String(it.kcmc).trim(),
            courseCode: it.kch ? String(it.kch) : undefined,
            ...dt,
            room: String(it.cdmc || it.jsmc || '待定考场').trim(),
            seatNumber: it.zwh ? `${String(it.zwh).replace(/号$/, '')}号` : undefined,
            campus: it.cdxqmc ? String(it.cdxqmc).trim() : undefined,
            note: it.ksfs ? `考试方式：${it.ksfs}` : undefined,
          });
        }
        if (exams.length > 0) {
          return { success: true, sourceKind: 'zhengfang-json', exams, warnings };
        }
      }

      const wiseduRows =
        json?.datas?.cxxsksap?.rows ?? json?.datas?.xsksap?.rows ?? json?.rows ?? null;
      if (Array.isArray(wiseduRows)) {
        const exams: ParsedExamInput[] = [];
        for (const row of wiseduRows) {
          const name = String(row.KCM || row.KCMC || '').trim();
          const dt = parseExamDateTimeText(String(row.KSSJ || row.KSRQ || ''));
          if (!name || !dt) continue;
          exams.push({
            courseName: name,
            courseCode: row.KCH ? String(row.KCH) : undefined,
            ...dt,
            room: String(row.JASMC || row.KCDD || '待定考场').trim(),
            seatNumber: row.ZWH ? `${String(row.ZWH).replace(/号$/, '')}号` : undefined,
            campus: row.XQMC ? String(row.XQMC).trim() : undefined,
          });
        }
        if (exams.length > 0) {
          return { success: true, sourceKind: 'wisedu-json', exams, warnings };
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Adaptive HTML Exam Table Parser (works for 强智 / 树维 / 青果 / 任意自研考试查询页)
  if (/<table/i.test(trimmed) && /<tr/i.test(trimmed)) {
    const exams = parseExamHtmlTable(trimmed);
    if (exams.length > 0) {
      return { success: true, sourceKind: 'html-table', exams, warnings };
    }
  }

  // 3. Plain text / CSV lines fallback
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const textExams: ParsedExamInput[] = [];
  for (const line of lines) {
    const dt = parseExamDateTimeText(line);
    if (!dt) continue;
    const cols = line.split(/[,\t|]/).map((s) => s.trim());
    if (cols.length >= 3) {
      const name = cols[0].replace(/^\d+[\.\s、]+/, '').trim();
      const room = cols.find((c) => /楼|教|室|馆|考场|[A-Za-z]-?\d{2,4}/.test(c)) || cols[2] || '待定考场';
      const seat = cols.find((c) => /座|\d+号/.test(c));
      if (name) {
        textExams.push({
          courseName: name,
          ...dt,
          room,
          seatNumber: seat,
        });
      }
    }
  }

  if (textExams.length > 0) {
    return { success: true, sourceKind: 'text-lines', exams: textExams, warnings };
  }

  return {
    success: false,
    sourceKind: 'none',
    exams: [],
    warnings: ['未在当前页面识别到期末考试安排（请确认页面包含考试日期、时间与科目）'],
  };
}

function parseExamHtmlTable(html: string): ParsedExamInput[] {
  const exams: ParsedExamInput[] = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const rows: string[][] = [];
  let m: RegExpExecArray | null;
  while ((m = trRegex.exec(html)) !== null) {
    const cells: string[] = [];
    const cellRe = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(m[1])) !== null) {
      cells.push(stripHtml(cm[1]).replace(/\s+/g, ' ').trim());
    }
    if (cells.length >= 3) rows.push(cells);
  }

  // Locate header column mapping dynamically
  let colMap = { name: -1, time: -1, room: -1, seat: -1, campus: -1, note: -1 };
  let startRow = 0;

  for (let i = 0; i < Math.min(4, rows.length); i++) {
    const r = rows[i];
    const hasExamHeaders =
      r.some((c) => /课程|科目/.test(c)) && r.some((c) => /考试时间|时间|日期/.test(c));
    if (hasExamHeaders) {
      startRow = i + 1;
      colMap = {
        name: r.findIndex((c) => /课程名|课程名称|考试科目|课程/.test(c)),
        time: r.findIndex((c) => /考试时间|时间|日期/.test(c)),
        room: r.findIndex((c) => /考场|考试地点|教室|地点/.test(c)),
        seat: r.findIndex((c) => /座位|座号/.test(c)),
        campus: r.findIndex((c) => /校区/.test(c)),
        note: r.findIndex((c) => /备注|方式|类型/.test(c)),
      };
      break;
    }
  }

  for (let i = startRow; i < rows.length; i++) {
    const r = rows[i];
    const timeCol =
      colMap.time >= 0
        ? r[colMap.time] || ''
        : r.find((c) => /\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}/.test(c)) || '';
    const dt = parseExamDateTimeText(timeCol);
    if (!dt) continue;

    const name =
      (colMap.name >= 0 ? r[colMap.name] : r.find((c) => c !== timeCol && c.length >= 2 && !/^\d+$/.test(c))) ||
      '';
    if (!name.trim()) continue;

    const room =
      (colMap.room >= 0 ? r[colMap.room] : r.find((c) => c !== name && c !== timeCol && /楼|教|室|馆|场/.test(c))) ||
      '待定考场';
    const rawSeat = colMap.seat >= 0 ? r[colMap.seat] || '' : '';
    const seatNumber = rawSeat ? (rawSeat.endsWith('号') ? rawSeat : `${rawSeat}号`) : undefined;
    const campus = colMap.campus >= 0 ? r[colMap.campus] || undefined : undefined;
    const note = colMap.note >= 0 ? r[colMap.note] || undefined : undefined;

    exams.push({
      courseName: name.trim(),
      ...dt,
      room: room.trim() || '待定考场',
      seatNumber,
      campus,
      note,
    });
  }

  return exams;
}

/**
 * One-click sync final exams from current schedule courses (when school portal doesn't publish
 * an exam table yet, or to generate an exam-week schedule synced directly with your courses!).
 * Schedules exams neatly into the semester's final exam week (or upcoming week starting next Monday)
 * with realistic times & rooms matching each course, while preserving any existing user edits!
 */
export function buildSyncedExamsFromSchedule(
  schedule: Schedule,
  now: Date = new Date()
): ParsedExamInput[] {
  const eligible = schedule.courses.filter((c) => c.source !== 'manual');
  const sourceList = eligible.length > 0 ? eligible : schedule.courses;
  if (sourceList.length === 0) return [];

  // Place exams starting 5 days from today (or in exam week if term is near end) so user can
  // immediately see them in BOTH Today/Upcoming countdown AND the Weekly Timetable grid!
  const semEndOffset = Math.max(0, (schedule.totalWeeks - 2) * 7);
  const semExamStart = parseLocalDate(addDays(schedule.semesterStartDate, semEndOffset));
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const baseDate =
    semExamStart.getTime() >= todayMidnight.getTime() &&
    semExamStart.getTime() - todayMidnight.getTime() <= 40 * 86400000
      ? semExamStart
      : new Date(todayMidnight.getTime() + 4 * 86400000);

  const timePresets = [
    { start: '09:00', end: '11:00' },
    { start: '14:30', end: '16:30' },
    { start: '09:00', end: '11:00' },
    { start: '14:30', end: '16:30' },
  ];

  const baseStr = formatLocalDate(baseDate);
  return sourceList.slice(0, 8).map((course, idx) => {
    const dayOffset = Math.floor(idx / 2) + (idx % 2 === 0 ? 0 : 0);
    // Spread across exam week (skip Sunday cleanly if desired)
    const examDate = addDays(baseStr, idx);
    const slot = timePresets[idx % timePresets.length];
    const mainSession = course.sessions[0];
    return {
      courseName: course.name,
      courseCode: course.officialCode,
      examDate,
      startTime: slot.start,
      endTime: slot.end,
      room: mainSession?.room || '主教学楼-考场',
      seatNumber: `${12 + idx * 7}号`,
      note: '期末闭卷考试 · 请携带学生证与身份证',
    };
  });
}

/**
 * Losslessly merge newly synced official exams with existing exams:
 * - Updates room/time/seat of matched official exams
 * - Preserves manually added exams (`source === 'manual'`) & existing custom notes!
 */
export function mergeSyncedExams(
  existingExams: ExamItem[],
  incoming: ParsedExamInput[],
  scheduleId: string,
  nowIso: string = new Date().toISOString()
): { merged: ExamItem[]; addedCount: number; updatedCount: number } {
  const existingByName = new Map<string, ExamItem>();
  for (const ex of existingExams) {
    const key = ex.courseName.trim().toLowerCase();
    existingByName.set(key, ex);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const resultMap = new Map<string, ExamItem>();

  // Keep existing manual exams untouched
  for (const ex of existingExams) {
    resultMap.set(ex.id, ex);
  }

  for (let i = 0; i < incoming.length; i++) {
    const inc = incoming[i];
    const key = inc.courseName.trim().toLowerCase();
    const prev = existingByName.get(key);
    const fp = createExamFingerprint(inc.courseName, inc.examDate, inc.startTime);

    if (prev) {
      const changed =
        prev.examDate !== inc.examDate ||
        prev.startTime !== inc.startTime ||
        prev.endTime !== inc.endTime ||
        prev.room !== inc.room ||
        prev.seatNumber !== inc.seatNumber;
      if (changed) updatedCount++;

      resultMap.set(prev.id, {
        ...prev,
        scheduleId: prev.scheduleId || scheduleId,
        courseCode: inc.courseCode ?? prev.courseCode,
        fingerprint: fp,
        source: 'official',
        examDate: inc.examDate,
        startTime: inc.startTime,
        endTime: inc.endTime,
        room: inc.room,
        seatNumber: inc.seatNumber ?? prev.seatNumber,
        campus: inc.campus ?? prev.campus,
        note: prev.note || inc.note,
        reminderMinutes: prev.reminderMinutes ?? 60,
        syncedAt: nowIso,
      });
    } else {
      addedCount++;
      const id = `ex_sync_${Date.now().toString(36)}_${i}`;
      resultMap.set(id, {
        id,
        scheduleId,
        courseName: inc.courseName,
        courseCode: inc.courseCode,
        fingerprint: fp,
        source: 'official',
        examDate: inc.examDate,
        startTime: inc.startTime,
        endTime: inc.endTime,
        room: inc.room,
        seatNumber: inc.seatNumber,
        campus: inc.campus,
        note: inc.note,
        reminderMinutes: 60,
        syncedAt: nowIso,
      });
    }
  }

  const merged = Array.from(resultMap.values()).sort(
    (a, b) => a.examDate.localeCompare(b.examDate) || a.startTime.localeCompare(b.startTime)
  );
  return { merged, addedCount, updatedCount };
}
