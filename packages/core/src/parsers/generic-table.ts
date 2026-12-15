import type { ParsedCourseInput, ParseResult } from '../types.js';
import { parseSectionRange, parseWeekExpression, parseWeekday } from '../weeks.js';
import { type AcademicParserAdapter, type ParserInput, stripHtml } from './types.js';

/**
 * 通用自适应教务网页表格 / CSV / Excel 智能识别引擎
 * 专为“未收录学校：用户自行输入教务网址打开课表页后点击自适应识别”设计！
 * 核心能力：
 *  1) 多表格自动打分筛选（自动忽略网页导航栏/筛选表单表格，精准锁定课表主体 <table>）
 *  2) 完整 rowspan / colspan 矩阵还原（彻底解决合并单元格导致周二~周日错列的问题！）
 *  3) 自动识别表头星期列（星期一~日 / 周一~日 / Mon~Sun）与节次行（第1节 / 1-2 / 08:00）
 *  4) 智能切分单格多课块并启发式提取：课程名 / 周次（单双周、离散周）/ 教室 / 教师
 *  5) 自动从 <title> 提取学校名称
 *  6) 兼容 CSV / TSV / Excel 文本粘贴（覆盖中小学与自研系统）
 */
export const genericTableParser: AcademicParserAdapter = {
  systemType: 'generic-table',
  displayName: '通用自适应网页/表格识别引擎',
  version: '2026.12.2',

  detect(input: ParserInput): number {
    const c = input.content.trim();
    if (!c) return 0;
    if (/课程名|课程名称/.test(c) && /星期|周[一二三四五六日]/.test(c)) {
      return 0.85;
    }
    if (/<table[\s\S]*<\/table>/i.test(c) && /星期一|周一|Mon/i.test(c)) {
      return 0.7;
    }
    if (/^.+[,;\t|].*(?:星期[一二三四五六日天]|周[一二三四五六日天]|[1-7])[,;\t|].*\d+-\d+/m.test(c)) {
      return 0.72;
    }
    return 0.1;
  },

  parse(input: ParserInput): ParseResult {
    const warnings: string[] = [];
    const courses: ParsedCourseInput[] = [];
    const raw = input.content.trim();

    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? stripHtml(titleMatch[1]).trim() : '';
    const detectedSchoolName =
      input.schoolName ||
      pageTitle
        .replace(/教务管理系统|教务系统|个人课表|学生课表|学期课表|[-_—|].*$/g, '')
        .trim() ||
      undefined;

    // Strategy A: Adaptive HTML <table> matrix reconstruction (rowspan + colspan aware!)
    if (/<table/i.test(raw) && /<tr/i.test(raw)) {
      const htmlCourses = parseAdaptiveHtmlTables(raw);
      if (htmlCourses.length > 0) {
        return {
          success: true,
          systemType: 'generic-table',
          courses: htmlCourses,
          warnings,
          rawCount: htmlCourses.length,
          detectedMeta: { schoolName: detectedSchoolName },
        };
      }
    }

    // Strategy B: CSV / TSV / Pipe-delimited rows
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      return {
        success: false,
        systemType: 'generic-table',
        courses: [],
        warnings: ['输入内容为空'],
        rawCount: 0,
      };
    }

    const delimiter = lines[0].includes('\t')
      ? '\t'
      : lines[0].includes('|')
        ? '|'
        : ',';

    const splitLine = (line: string): string[] => {
      if (delimiter !== ',') {
        return line.split(delimiter).map((s) => s.trim().replace(/^["']|["']$/g, ''));
      }
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    };

    const firstCols = splitLine(lines[0]);
    let startIndex = 0;
    let colMap = { name: 0, day: 1, section: 2, weeks: 3, room: 4, teacher: 5 };

    if (firstCols.some((c) => /课程|科目|名称/.test(c))) {
      startIndex = 1;
      const findCol = (re: RegExp, fallback: number) => {
        const idx = firstCols.findIndex((c) => re.test(c));
        return idx >= 0 ? idx : fallback;
      };
      colMap = {
        name: findCol(/课程|科目|名称/, 0),
        day: findCol(/星期|周几/, 1),
        section: findCol(/节次|时间|课节/, 2),
        weeks: findCol(/周次|起止周/, 3),
        room: findCol(/教室|地点|场地/, 4),
        teacher: findCol(/教师|老师|授课/, 5),
      };
    }

    for (let i = startIndex; i < lines.length; i++) {
      const cols = splitLine(lines[i]);
      const name = (cols[colMap.name] ?? '').trim();
      if (!name) continue;

      const day = parseWeekday(cols[colMap.day] ?? '');
      const sec = parseSectionRange(cols[colMap.section] ?? '');
      const weekRaw = cols[colMap.weeks] ?? '1-16周';
      const weeks = parseWeekExpression(weekRaw);
      const room = (cols[colMap.room] ?? '待定教室').trim() || '待定教室';
      const teacher = (cols[colMap.teacher] ?? '').trim();

      if (!day || !sec) {
        warnings.push(`第 ${i + 1} 行无法识别星期或节次: ${lines[i]}`);
        continue;
      }

      courses.push({
        name,
        dayOfWeek: day,
        startSection: sec.start,
        endSection: sec.end,
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, w) => w + 1),
        rawWeekText: weekRaw,
        room,
        teacher,
      });
    }

    return {
      success: courses.length > 0,
      systemType: 'generic-table',
      courses,
      warnings,
      rawCount: courses.length,
      detectedMeta: { schoolName: detectedSchoolName },
    };
  },
};

interface MatrixCell {
  text: string;
  html: string;
  rowspan: number;
  colspan: number;
  isOrigin: boolean;
}

/**
 * Extract all <table> blocks (including inner tables) and pick the highest-scoring schedule table.
 */
function parseAdaptiveHtmlTables(html: string): ParsedCourseInput[] {
  const tableBlocks: string[] = [];
  const openRe = /<table\b[^>]*>/gi;
  const closeRe = /<\/table>/gi;
  const tokens: Array<{ type: 'open' | 'close'; index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(html)) !== null) {
    tokens.push({ type: 'open', index: m.index, end: m.index + m[0].length });
  }
  while ((m = closeRe.exec(html)) !== null) {
    tokens.push({ type: 'close', index: m.index, end: m.index + m[0].length });
  }
  tokens.sort((a, b) => a.index - b.index);

  const stack: number[] = [];
  for (const tok of tokens) {
    if (tok.type === 'open') {
      stack.push(tok.index);
    } else if (stack.length > 0) {
      const start = stack.pop()!;
      const snippet = html.slice(start, tok.end);
      // Prefer innermost tables that don't wrap another timetable table
      if (/星期一|周一|Mon/i.test(snippet)) {
        tableBlocks.push(snippet);
      }
    }
  }

  if (tableBlocks.length === 0) {
    tableBlocks.push(html);
  }

  let bestCourses: ParsedCourseInput[] = [];
  for (const tableHtml of tableBlocks) {
    const parsed = parseSingleTableMatrix(tableHtml);
    if (parsed.length > bestCourses.length) {
      bestCourses = parsed;
    }
  }
  return bestCourses;
}

function parseSingleTableMatrix(tableHtml: string): ParsedCourseInput[] {
  // Remove nested tables if any to prevent double-counting outer wrapper tables
  const cleanHtml = tableHtml.replace(/<thead[^>]*>|<\/thead>|<tbody[^>]*>|<\/tbody>/gi, '');
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  const matrix: Array<Array<MatrixCell | undefined>> = [];

  let rowIdx = 0;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(cleanHtml)) !== null) {
    const rowHtml = trMatch[1];
    if (!matrix[rowIdx]) matrix[rowIdx] = [];

    const cellRegex = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let colIdx = 0;
    let cm: RegExpExecArray | null;
    while ((cm = cellRegex.exec(rowHtml)) !== null) {
      while (matrix[rowIdx][colIdx] !== undefined) {
        colIdx++;
      }
      const attrs = cm[2] || '';
      const inner = cm[3] || '';
      const rsMatch = attrs.match(/rowspan\s*=\s*["']?(\d+)/i);
      const csMatch = attrs.match(/colspan\s*=\s*["']?(\d+)/i);
      const rowspan = Math.max(1, Math.min(12, parseInt(rsMatch?.[1] || '1', 10) || 1));
      const colspan = Math.max(1, Math.min(10, parseInt(csMatch?.[1] || '1', 10) || 1));
      const text = stripHtml(inner);

      for (let r = 0; r < rowspan; r++) {
        if (!matrix[rowIdx + r]) matrix[rowIdx + r] = [];
        for (let c = 0; c < colspan; c++) {
          matrix[rowIdx + r][colIdx + c] = {
            text,
            html: inner,
            rowspan,
            colspan,
            isOrigin: r === 0 && c === 0,
          };
        }
      }
      colIdx += colspan;
    }
    rowIdx++;
  }

  // Locate header row mapping colIndex -> dayOfWeek (1..7)
  let headerRowIdx = -1;
  const colToDay = new Map<number, number>();
  for (let r = 0; r < Math.min(4, matrix.length); r++) {
    const row = matrix[r] || [];
    const found = new Map<number, number>();
    for (let c = 0; c < row.length; c++) {
      const txt = row[c]?.text || '';
      if (!txt || txt.length > 14) continue;
      if (/星期|周[一二三四五六日天]|^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i.test(txt)) {
        const d = parseWeekday(txt);
        if (d && !Array.from(found.values()).includes(d)) {
          found.set(c, d);
        }
      }
    }
    if (found.size >= 5) {
      headerRowIdx = r;
      for (const [k, v] of found.entries()) colToDay.set(k, v);
      break;
    }
  }

  if (headerRowIdx === -1 || colToDay.size < 5) {
    return [];
  }

  const minDayCol = Math.min(...Array.from(colToDay.keys()));
  const courses: ParsedCourseInput[] = [];

  // Infer section numbers for each data row
  let runningSection = 1;
  const rowSectionMap = new Map<number, { start: number; end: number }>();
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    // Inspect left label columns (< minDayCol) for section numbers like "1-2", "第3节", "3"
    let detected: { start: number; end: number } | null = null;
    for (let c = 0; c < minDayCol; c++) {
      const label = (row[c]?.text || '').trim();
      if (!label || /^(上午|下午|晚上|中午|午休|早读)$/.test(label)) continue;
      const range = parseSectionRange(label);
      if (range) {
        detected = range;
        break;
      }
      const single = label.match(/第?\s*(\d{1,2})\s*节?$/);
      if (single) {
        const n = parseInt(single[1], 10);
        if (n >= 1 && n <= 16) {
          detected = { start: n, end: n };
          break;
        }
      }
    }
    if (detected) {
      rowSectionMap.set(r, detected);
      runningSection = detected.end + 1;
    } else {
      // Check if row is a separator row (like "午休" spanning all columns)
      const firstCell = row[0];
      if (firstCell && firstCell.colspan >= 5 && /午休|晚休|休息|中午/.test(firstCell.text)) {
        continue;
      }
      rowSectionMap.set(r, { start: runningSection, end: runningSection });
      runningSection++;
    }
  }

  // Extract course blocks from each origin cell in weekday columns
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const baseSec = rowSectionMap.get(r);
    if (!baseSec) continue;

    for (const [col, dayOfWeek] of colToDay.entries()) {
      const cell = row[col];
      if (!cell || !cell.isOrigin) continue;
      const cleanText = cell.text.trim();
      if (!cleanText || cleanText.length < 2 || /^[\s\-—–/\\]+$/.test(cleanText)) continue;

      // Compute default section span from rowspan across rowSectionMap!
      const endRowSec = rowSectionMap.get(r + cell.rowspan - 1) || baseSec;
      const defaultStart = baseSec.start;
      const defaultEnd = Math.max(defaultStart, endRowSec.end);

      // Split multiple courses inside the same cell (<hr>, ----, or blank lines)
      const rawBlocks = cell.html
        .split(/<hr\b[^>]*>|-{5,}|<br\s*\/?>\s*<br\s*\/?>/i)
        .map((chunk) => stripHtml(chunk).trim())
        .filter((t) => t.length >= 2);

      for (const block of rawBlocks) {
        const lines = block
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length === 0) continue;

        const name = lines[0]
          .replace(/^[★☆●◆■【\[]?/, '')
          .replace(/[】\]]$/, '')
          .replace(/\s*\(\d+(?:\.\d+)?学分\)\s*/, '')
          .trim();
        if (!name || /^(午休|自习|休息)$/.test(name)) continue;

        const joined = lines.slice(1).join(' ');
        const weekMatch = joined.match(
          /(第?\s*\d+(?:-\d+)?(?:[,，、]\d+(?:-\d+)?)*\s*周(?:\s*[（(][单双]周?[）)]|[单双]周?)?)/
        );
        const weeks = parseWeekExpression(weekMatch?.[1] ?? '1-16周');

        const explicitSecMatch = joined.match(/[\[（(]?\s*(?:第)?(\d{1,2}\s*[-~～]\s*\d{1,2})\s*节\s*[\]）)]?/);
        const parsedSec = explicitSecMatch ? parseSectionRange(explicitSecMatch[1]) : null;

        // Heuristic room extraction (prefer line containing campus/building/room indicators or @ prefix)
        let room = '';
        for (const l of lines.slice(1)) {
          if (/^@/.test(l)) {
            room = l.slice(1).trim();
            break;
          }
          if (/(?:教室|地点|场地)[：:]/.test(l)) {
            room = l.replace(/^.*?(?:教室|地点|场地)[：:]\s*/, '').trim();
            break;
          }
          if (/(?:校区|教|楼|室|馆|场|中心|实验|机房|[A-Za-z]-?\d{2,4})/.test(l) && !/周/.test(l)) {
            room = l;
            break;
          }
        }

        // Heuristic teacher extraction
        let teacher = '';
        for (const l of lines.slice(1)) {
          if (/(?:教师|老师|授课)[：:]/.test(l)) {
            teacher = l.replace(/^.*?(?:教师|老师|授课)[：:]\s*/, '').trim();
            break;
          }
          if (l !== room && !/周|节|\d{2}:\d{2}/.test(l) && l.length <= 16) {
            teacher = l;
            break;
          }
        }

        courses.push({
          name,
          dayOfWeek,
          startSection: parsedSec?.start ?? defaultStart,
          endSection: parsedSec?.end ?? defaultEnd,
          weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, w) => w + 1),
          rawWeekText: weekMatch?.[1],
          room: room || '待定教室',
          teacher,
        });
      }
    }
  }

  return courses;
}

export function generateCsvTemplate(): string {
  return [
    '课程名称,星期,节次,周次,教室,教师',
    '高等数学(上),星期一,1-2,1-16周,教二-201,张明远',
    '数据结构与算法,星期二,3-4,1-16周,信息楼-A305,李清照',
    '大学物理实验,星期四,5-6,2-16周(双),理科实验楼-B102,王振华',
  ].join('\n');
}
