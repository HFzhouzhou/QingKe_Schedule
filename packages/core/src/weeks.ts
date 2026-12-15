/**
 * Chinese University Week Expression Parser & Date/Week Calculator.
 * Supports arbitrary expressions found across 正方, 强智, 青果, 树维, 金智, URP, etc.:
 *   - "1-16周"
 *   - "1-15周(单)" / "1-15单周" / "单周1-15"
 *   - "2-16周(双)" / "2-16双周"
 *   - "第1-4,7,10-14周(双)"
 *   - "1-8周,10-16周(单)"
 *   - "1,3,5,7周"
 *   - "第3周"
 *   - Bitstring "01111001..." (Supwisdom 树维 validWeeks format!)
 */

export function normalizeWeeks(weeks: number[], maxWeek = 30): number[] {
  const unique = new Set<number>();
  for (const w of weeks) {
    if (Number.isInteger(w) && w >= 1 && w <= maxWeek) {
      unique.add(w);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Parse Supwisdom (树维) binary validWeeks bitstring such as "011111111000000000"
 * where index 1 corresponds to week 1 (index 0 is typically unused padding '0').
 */
export function parseWeekBitstring(bitstring: string): number[] {
  const cleaned = bitstring.trim();
  if (!/^[01]{4,60}$/.test(cleaned)) {
    return [];
  }
  const result: number[] = [];
  // Supwisdom uses 1-indexed bitstrings starting with leading '0' (length 53)
  // If index 0 is '1', treat as 0-indexed fallback.
  const oneIndexed = cleaned[0] === '0';
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === '1') {
      const weekNum = oneIndexed ? i : i + 1;
      if (weekNum >= 1 && weekNum <= 30) {
        result.push(weekNum);
      }
    }
  }
  return normalizeWeeks(result);
}

export function parseWeekExpression(expr: string, defaultMaxWeek = 16): number[] {
  if (!expr || !expr.trim()) {
    return [];
  }
  const trimmed = expr.trim();

  // Handle Supwisdom bitstrings directly
  if (/^[01]{8,60}$/.test(trimmed)) {
    return parseWeekBitstring(trimmed);
  }

  // Normalize Chinese punctuation and spaces
  let text = trimmed
    .replace(/[，、；;]/g, ',')
    .replace(/[（【\[]/g, '(')
    .replace(/[）】\]]/g, ')')
    .replace(/[～~—–－至到]/g, '-')
    .replace(/\s+/g, '');

  // Check if a global odd/even qualifier sits at the very end like "(1-16)单周" or "1-4,8-12周(双)"
  let globalParity: 'all' | 'odd' | 'even' = 'all';
  if (/^\(?单周?\)?$/.test(text)) {
    return normalizeWeeks(
      Array.from({ length: defaultMaxWeek }, (_, i) => i + 1).filter((w) => w % 2 === 1)
    );
  }
  if (/^\(?双周?\)?$/.test(text)) {
    return normalizeWeeks(
      Array.from({ length: defaultMaxWeek }, (_, i) => i + 1).filter((w) => w % 2 === 0)
    );
  }

  // Split into comma-separated segments
  const segments = text.split(',').filter(Boolean);
  const weeks: number[] = [];

  // Detect trailing global parity if last segment carries parity and earlier segments don't
  const lastSeg = segments[segments.length - 1] ?? '';
  const hasPerSegmentParity = segments.slice(0, -1).some((s) => /[单双]/.test(s));
  if (!hasPerSegmentParity && segments.length > 1) {
    if (/\(单周?\)$|单周?$/.test(lastSeg) && !/\d+-\d+.*单/.test(lastSeg.replace(/\(单周?\)$|单周?$/, ''))) {
      // Only apply globally if text explicitly ends with "周(单)" / "周(双)"
      if (/周\(单周?\)$/.test(text)) globalParity = 'odd';
      if (/周\(双周?\)$/.test(text)) globalParity = 'even';
    }
  }

  for (const seg of segments) {
    let parity: 'all' | 'odd' | 'even' = globalParity;
    if (/单|odd/i.test(seg)) parity = 'odd';
    else if (/双|even/i.test(seg)) parity = 'even';

    // Strip non-numeric/range wrappers while preserving digits and hyphen
    const numericPart = seg.replace(/[^0-9-]/g, '');
    if (!numericPart) continue;

    const rangeMatch = numericPart.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      let start = parseInt(rangeMatch[1], 10);
      let end = parseInt(rangeMatch[2], 10);
      if (start > end) [start, end] = [end, start];
      for (let w = start; w <= end && w <= 30; w++) {
        if (parity === 'odd' && w % 2 === 0) continue;
        if (parity === 'even' && w % 2 === 1) continue;
        weeks.push(w);
      }
    } else {
      const singleMatch = numericPart.match(/^(\d+)$/);
      if (singleMatch) {
        const w = parseInt(singleMatch[1], 10);
        if (parity === 'odd' && w % 2 === 0) continue;
        if (parity === 'even' && w % 2 === 1) continue;
        weeks.push(w);
      }
    }
  }

  return normalizeWeeks(weeks);
}

/**
 * Format a normalized week number array into compact Chinese display text.
 * Examples:
 *  [1,2,3,4,5,6] -> "1-6周"
 *  [1,3,5,7] -> "1-7周(单)"
 *  [2,4,6,8] -> "2-8周(双)"
 *  [1,2,3,5,8,9,10] -> "1-3, 5, 8-10周"
 */
export function formatWeeks(weeks: number[]): string {
  const sorted = normalizeWeeks(weeks);
  if (sorted.length === 0) return '未设置周次';
  if (sorted.length === 1) return `第${sorted[0]}周`;

  // Check if entire set is a clean contiguous odd or even progression (len >= 3)
  if (sorted.length >= 3) {
    const allOdd = sorted.every((w) => w % 2 === 1);
    const allEven = sorted.every((w) => w % 2 === 0);
    const step2Contiguous = sorted.every((w, i) => i === 0 || w - sorted[i - 1] === 2);
    if (step2Contiguous && allOdd) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}周(单)`;
    }
    if (step2Contiguous && allEven) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}周(双)`;
    }
  }

  const parts: string[] = [];
  let runStart = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      parts.push(runStart === prev ? `${runStart}` : `${runStart}-${prev}`);
      runStart = cur;
      prev = cur;
    }
  }
  return `${parts.join(',')}周`;
}

export function isCourseInWeek(weeks: number[], weekNumber: number): boolean {
  return weeks.includes(weekNumber);
}

/**
 * Parse a YYYY-MM-DD local date safely without UTC timezone drift.
 */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, days: number): string {
  const dt = parseLocalDate(dateStr);
  dt.setDate(dt.getDate() + days);
  return formatLocalDate(dt);
}

/**
 * Calculate semester week status for a target date.
 * Returns rawWeek (can be <= 0 before semester starts, or > totalWeeks during vacation),
 * clampedWeek (within [1, totalWeeks] for grid display), and human status label.
 */
export function getSemesterWeekInfo(
  semesterStartDate: string,
  totalWeeks: number,
  targetDate: Date = new Date()
): {
  rawWeek: number;
  clampedWeek: number;
  status: 'before-term' | 'in-term' | 'vacation';
  daysUntilStart: number;
  label: string;
} {
  const start = parseLocalDate(semesterStartDate);
  const today = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
    0,
    0,
    0,
    0
  );
  const diffDays = Math.floor((today.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays < 0) {
    const daysUntilStart = Math.abs(diffDays);
    return {
      rawWeek: 0,
      clampedWeek: 1,
      status: 'before-term',
      daysUntilStart,
      label: `距开学还有 ${daysUntilStart} 天`,
    };
  }

  const rawWeek = Math.floor(diffDays / 7) + 1;
  if (rawWeek > totalWeeks) {
    return {
      rawWeek,
      clampedWeek: totalWeeks,
      status: 'vacation',
      daysUntilStart: 0,
      label: '假期中',
    };
  }

  return {
    rawWeek,
    clampedWeek: rawWeek,
    status: 'in-term',
    daysUntilStart: 0,
    label: `第 ${rawWeek} 周`,
  };
}

/**
 * Get the 7 dates (Mon..Sun) for a given 1-based week number.
 */
export function getDatesForWeek(
  semesterStartDate: string,
  weekNumber: number
): Array<{
  dayOfWeek: number;
  weekdayLabel: string;
  dateStr: string;
  month: number;
  day: number;
  isToday: boolean;
}> {
  const labels = ['一', '二', '三', '四', '五', '六', '日'];
  const todayStr = formatLocalDate(new Date());
  const baseOffset = (weekNumber - 1) * 7;

  return labels.map((label, idx) => {
    const dateStr = addDays(semesterStartDate, baseOffset + idx);
    const dt = parseLocalDate(dateStr);
    return {
      dayOfWeek: idx + 1,
      weekdayLabel: label,
      dateStr,
      month: dt.getMonth() + 1,
      day: dt.getDate(),
      isToday: dateStr === todayStr,
    };
  });
}

/**
 * Parse section range string such as "1-2节", "0304", "3-4", "第5、6节", "7-9"
 */
export function parseSectionRange(expr: string): { start: number; end: number } | null {
  if (!expr) return null;
  const cleaned = expr.replace(/\s+/g, '').replace(/[～~—–－至到]/g, '-');

  // Format like "1-2", "第3-4节", "3-5节"
  const rangeMatch = cleaned.match(/(\d{1,2})-(\d{1,2})/);
  if (rangeMatch) {
    const s = parseInt(rangeMatch[1], 10);
    const e = parseInt(rangeMatch[2], 10);
    if (s >= 1 && e >= s && e <= 16) {
      return { start: s, end: e };
    }
  }

  // Format like "0102" or "030405" (Qiangzhi / Qingguo compact 2-digit section encoding)
  const compactMatch = cleaned.match(/^((?:0[1-9]|1[0-6]){2,5})$/);
  if (compactMatch) {
    const nums: number[] = [];
    for (let i = 0; i < compactMatch[1].length; i += 2) {
      nums.push(parseInt(compactMatch[1].slice(i, i + 2), 10));
    }
    if (nums.length > 0) {
      return { start: Math.min(...nums), end: Math.max(...nums) };
    }
  }

  // Comma separated like "3,4" or "5、6"
  const listNums = cleaned
    .split(/[,、]/)
    .map((x) => parseInt(x.replace(/\D/g, ''), 10))
    .filter((n) => !Number.isNaN(n) && n >= 1 && n <= 16);
  if (listNums.length > 0) {
    return { start: Math.min(...listNums), end: Math.max(...listNums) };
  }

  return null;
}

/**
 * Parse Chinese weekday text ("星期一", "周三", "Tue", "3") to 1..7
 */
export function parseWeekday(expr: string | number): number | null {
  if (typeof expr === 'number') {
    return expr >= 1 && expr <= 7 ? expr : null;
  }
  const text = String(expr).trim();
  const direct = parseInt(text, 10);
  if (!Number.isNaN(direct) && direct >= 1 && direct <= 7) {
    return direct;
  }
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    日: 7,
    天: 7,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
    sun: 7,
  };
  for (const [k, v] of Object.entries(map)) {
    if (text.toLowerCase().includes(k)) {
      return v;
    }
  }
  return null;
}
