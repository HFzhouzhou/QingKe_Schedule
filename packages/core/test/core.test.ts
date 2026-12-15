import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSyncedExamsFromSchedule,
  buildWeeklyExamCards,
  buildWeeklyGrid,
  compareFreeSlots,
  computeCourseDiff,
  createStarterDemoSchedule,
  defaultParserRegistry,
  exportScheduleToICS,
  formatWeeks,
  generateUpcomingReminders,
  getDefaultReminderSettings,
  getLiveClassStatus,
  getSemesterWeekInfo,
  groupParsedIntoCourses,
  mergeScheduleSafely,
  mergeSyncedExams,
  parseAcademicExamsAuto,
  parseWeekBitstring,
  parseWeekExpression,
  searchSchools,
} from '../src/index.js';

describe('@qingke/core - Week Parser & Formatter', () => {
  it('parses contiguous, odd, even, discrete, and Supwisdom bitstring expressions', () => {
    assert.deepEqual(parseWeekExpression('1-4周'), [1, 2, 3, 4]);
    assert.deepEqual(parseWeekExpression('1-7周(单)'), [1, 3, 5, 7]);
    assert.deepEqual(parseWeekExpression('2-8双周'), [2, 4, 6, 8]);
    assert.deepEqual(parseWeekExpression('第1-3, 6, 9-11周'), [1, 2, 3, 6, 9, 10, 11]);
    assert.deepEqual(parseWeekExpression('1-5周(单), 10-12周'), [1, 3, 5, 10, 11, 12]);
    assert.deepEqual(parseWeekBitstring('0101010000000'), [1, 3, 5]);
    assert.equal(formatWeeks([1, 3, 5, 7]), '1-7周(单)');
    assert.equal(formatWeeks([2, 4, 6, 8]), '2-8周(双)');
    assert.equal(formatWeeks([1, 2, 3, 5, 8, 9]), '1-3,5,8-9周');
  });

  it('computes semester week status accurately', () => {
    const before = getSemesterWeekInfo('2026-09-07', 16, new Date(2026, 8, 4));
    assert.equal(before.status, 'before-term');
    assert.equal(before.daysUntilStart, 3);

    const during = getSemesterWeekInfo('2026-09-07', 16, new Date(2026, 8, 21));
    assert.equal(during.status, 'in-term');
    assert.equal(during.rawWeek, 3);

    const vac = getSemesterWeekInfo('2026-09-07', 16, new Date(2027, 0, 20));
    assert.equal(vac.status, 'vacation');
  });
});

describe('@qingke/core - Nationwide Academic System Parsers', () => {
  it('auto-detects and parses 新版正方 JSON payload', () => {
    const payload = JSON.stringify({
      xsxx: { XM: '林清', XNM: '2026-2027', XQMMC: '1' },
      kbList: [
        {
          kch_id: 'CS101',
          kcmc: '计算机组成原理',
          xm: '王建国',
          cdmc: '东教-302',
          xqj: '2',
          jcs: '3-4',
          zcd: '1-16周',
          xf: '4',
        },
        {
          kch_id: 'CS101',
          kcmc: '计算机组成原理',
          xm: '王建国',
          cdmc: '实验楼-105',
          xqj: '4',
          jcs: '5-6',
          zcd: '1-15周(单)',
          xf: '4',
        },
      ],
    });
    const res = defaultParserRegistry.parseAuto({ content: payload });
    assert.equal(res.success, true);
    assert.equal(res.systemType, 'zhengfang-new');
    assert.equal(res.courses.length, 2);
    assert.deepEqual(res.courses[1].weeks, [1, 3, 5, 7, 9, 11, 13, 15]);
    assert.equal(res.detectedMeta?.studentName, '林清');
  });

  it('auto-detects and parses 旧版正方 HTML Table1', () => {
    const html = `
      <table id="Table1">
        <tr>
          <td>线性代数<br>周一第1,2节{第1-12周}<br>赵老师<br>主楼A101</td>
        </tr>
      </table>`;
    const res = defaultParserRegistry.parseAuto({ content: html });
    assert.equal(res.success, true);
    assert.equal(res.systemType, 'zhengfang-old');
    assert.equal(res.courses[0].name, '线性代数');
    assert.equal(res.courses[0].room, '主楼A101');
    assert.equal(res.courses[0].dayOfWeek, 1);
  });

  it('auto-detects and parses 强智教务 HTML kbtable', () => {
    const html = `
      <table id="kbtable">
        <tr>
          <th>第一大节</th>
          <td><div class="kbcontent">操作系统<br><font title="老师">周教授</font><br><font title="周次(节次)">1-16(周)[01-02节]</font><br><font title="教室">新校C204</font></div></td>
          <td><div class="kbcontent"></div></td>
        </tr>
      </table>`;
    const res = defaultParserRegistry.parseAuto({ content: html });
    assert.equal(res.success, true);
    assert.equal(res.systemType, 'qiangzhi');
    assert.equal(res.courses.length, 1);
    assert.equal(res.courses[0].name, '操作系统');
    assert.equal(res.courses[0].teacher, '周教授');
    assert.equal(res.courses[0].room, '新校C204');
  });

  it('auto-detects and parses 树维教务 (Supwisdom EAMS) TaskActivity script', () => {
    const script = `
      <script>
        var unitCount = 12;
        activity = new TaskActivity("11","陈教授","22","深度学习(AI402)","33","光华楼东301","011111111000000000",null,null,"","","");
        index = 2 * unitCount + 4;
        table0.activities[index][0] = activity;
        index = 2 * unitCount + 5;
        table0.activities[index][0] = activity;
      </script>`;
    const res = defaultParserRegistry.parseAuto({ content: script });
    assert.equal(res.success, true);
    assert.equal(res.systemType, 'shuwei');
    assert.equal(res.courses.length, 1);
    assert.equal(res.courses[0].name, '深度学习');
    assert.equal(res.courses[0].officialCode, 'AI402');
    assert.equal(res.courses[0].dayOfWeek, 3);
    assert.equal(res.courses[0].startSection, 5);
    assert.equal(res.courses[0].endSection, 6);
    assert.deepEqual(res.courses[0].weeks, [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('auto-detects and parses 金智 Wisedu JSON & URP JSON', () => {
    const wisedu = JSON.stringify({
      datas: {
        xskcb: {
          rows: [
            {
              KCH: 'SE301',
              KCM: '软件工程',
              SKJS: '吴教授',
              JASMC: '仙林-教1-208',
              SKXQ: 5,
              KSJC: 3,
              JSJC: 4,
              ZCMC: '1-14周',
            },
          ],
        },
      },
    });
    const wRes = defaultParserRegistry.parseAuto({ content: wisedu });
    assert.equal(wRes.success, true);
    assert.equal(wRes.systemType, 'wisedu');
    assert.equal(wRes.courses[0].name, '软件工程');

    const urp = JSON.stringify({
      dateList: [
        {
          selectCourseList: [
            {
              courseName: '编译原理',
              attendClassTeacher: '刘老师*',
              timeAndPlaceList: [
                {
                  classDay: 3,
                  classSessions: 1,
                  continuingSession: 3,
                  classWeek: '1111000011110000',
                  campusName: '江安',
                  teachingBuildingName: '一教',
                  classroomName: 'B202',
                },
              ],
            },
          ],
        },
      ],
    });
    const uRes = defaultParserRegistry.parseAuto({ content: urp });
    assert.equal(uRes.success, true);
    assert.equal(uRes.systemType, 'urp');
    assert.equal(uRes.courses[0].endSection, 3);
    assert.equal(uRes.courses[0].room, '江安-一教-B202');
    assert.deepEqual(uRes.courses[0].weeks, [1, 2, 3, 4, 9, 10, 11, 12]);
  });

  it('parses generic CSV template & roundtrips ICS calendar export/import', () => {
    const csv = `课程名称,星期,节次,周次,教室,教师
高中物理,星期一,1-2,1-18周,高二3班,张老师
语文早读,星期三,1-1,1-18周,高二3班,李老师`;
    const csvRes = defaultParserRegistry.parseAuto({ content: csv });
    assert.equal(csvRes.success, true);
    assert.equal(csvRes.courses.length, 2);

    const demo = createStarterDemoSchedule('u_test');
    const ics = exportScheduleToICS(demo, 15);
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('BEGIN:VALARM'));
    const icsRes = defaultParserRegistry.parseAuto({ content: ics });
    assert.equal(icsRes.success, true);
    assert.equal(icsRes.systemType, 'ics');
    assert.ok(icsRes.courses.length >= 6);
  });
});

describe('@qingke/core - One-Click Sync Smart Diff & Lossless Merge', () => {
  it('detects room changes, added & removed courses while preserving notes, todos, colors & manual courses', () => {
    const demo = createStarterDemoSchedule('u_diff');
    // User customized MATH101 color and note
    const math = demo.courses.find((c) => c.officialCode === 'MATH101')!;
    math.customColor = '#FF5733';

    // Incoming fresh academic schedule:
    // 1) MATH101 room changed from 教二-201 to 教三-502!
    // 2) PE108 dropped/cancelled!
    // 3) New course ML401 added!
    // 4) Other official courses kept intact
    const incomingRaw = [
      {
        officialCode: 'MATH101',
        name: '高等数学(上)',
        dayOfWeek: 1,
        startSection: 1,
        endSection: 2,
        weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
        room: '教三-502',
        teacher: '张明远',
      },
      {
        officialCode: 'MATH101',
        name: '高等数学(上)',
        dayOfWeek: 3,
        startSection: 3,
        endSection: 4,
        weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
        room: '教三-502',
        teacher: '张明远',
      },
      {
        officialCode: 'ML401',
        name: '大模型工程实战',
        dayOfWeek: 5,
        startSection: 5,
        endSection: 6,
        weeks: [1, 2, 3, 4, 5, 6, 7, 8],
        room: '创新中心-101',
        teacher: '林博士',
      },
    ];

    const incomingCourses = groupParsedIntoCourses(incomingRaw, demo.id, 'official');
    const diff = computeCourseDiff(demo.courses, incomingCourses);

    assert.equal(diff.hasChanges, true);
    assert.equal(diff.added.length, 1);
    assert.equal(diff.added[0].courseName, '大模型工程实战');
    assert.equal(diff.modified.length, 1);
    assert.equal(diff.modified[0].changes[0].field, 'room');
    assert.equal(diff.preservedManualCoursesCount, 1); // manual study course protected!

    const { mergedCourses } = mergeScheduleSafely(demo.courses, incomingCourses);
    const mergedMath = mergedCourses.find((c) => c.officialCode === 'MATH101')!;
    assert.equal(mergedMath.sessions[0].room, '教三-502');
    assert.equal(mergedMath.customColor, '#FF5733');
    assert.equal(mergedMath.customNote, '每周三交习题册，期中重点看定积分应用');
    assert.equal(mergedMath.todos.length, 1);
    assert.equal(mergedMath.customReminderMinutes, 20);

    // Manual course must survive untouched!
    assert.ok(mergedCourses.some((c) => c.id === 'c_club_manual'));
  });
});

describe('@qingke/core - Weekly Grid, Free Slots, Reminders & School Search', () => {
  it('stacks overlapping courses cleanly and compares partner free slots', () => {
    const demo = createStarterDemoSchedule('u_grid');
    // Week 11 (odd week): DS lab is active on Thu 5-6, Physics lab (even) is non-current-week
    const gridOdd = buildWeeklyGrid(demo.courses, 11, { showNonCurrentWeek: true });
    const thu56 = gridOdd.find((c) => c.dayOfWeek === 4 && c.startSection === 5)!;
    assert.equal(thu56.primary.courseName, '数据结构与算法');
    assert.equal(thu56.primary.isCurrentWeek, true);
    assert.equal(thu56.isConflict, false); // non-current-week course is not a real conflict!

    const freeSlots = compareFreeSlots(demo, demo, 11, false);
    assert.ok(freeSlots.length > 0);
  });

  it('generates exact class reminders respecting odd/even weeks and holidays', () => {
    const demo = createStarterDemoSchedule('u_rem', new Date(2026, 8, 7)); // Sem start aligned
    demo.semesterStartDate = '2026-09-07'; // Mon Week 1
    const settings = getDefaultReminderSettings();
    settings.holidayDates = ['2026-09-07']; // Skip Monday!

    const reminders = generateUpcomingReminders(demo, settings, new Date(2026, 8, 7, 6, 0), 7);
    assert.ok(reminders.length > 0);
    // Monday 2026-09-07 skipped due to holiday
    assert.equal(reminders.some((r) => r.type === 'class' && r.date === '2026-09-07'), false);
    // Thursday Week 1 (odd): DS Lab exists, Physics (even) must NOT trigger!
    const thuReminders = reminders.filter((r) => r.type === 'class' && r.date === '2026-09-10');
    assert.equal(thuReminders.length, 1);
    assert.equal(thuReminders[0].courseName, '数据结构与算法');
  });

  it('searches nationwide Chinese schools accurately', () => {
    assert.ok(searchSchools('清华').some((s) => s.id === 'thu'));
    assert.ok(searchSchools('正方').length >= 10);
    assert.ok(searchSchools('高中').some((s) => s.id === 'universal-k12'));
  });

  it('adaptively parses unknown custom-school HTML timetable with rowspan/colspan & auto-detects school name', () => {
    const unknownSchoolHtml = `
      <html>
        <head><title>星河理工大学教务管理系统 - 个人课表</title></head>
        <body>
          <table><tr><td>导航菜单</td></tr></table>
          <table border="1">
            <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
            <tr>
              <td>第1节</td>
              <td rowspan="2">量子计算导论<br>1-16周<br>@科研楼B401<br>林教授</td>
              <td></td>
              <td rowspan="2">概率论与数理统计<br>1-15周(单)<br>明德楼305<br>周老师</td>
              <td></td>
              <td></td>
            </tr>
            <tr>
              <td>第2节</td>
              <td>大学语文<br>2-16周(双)<br>文学院102<br>吴老师</td>
              <td></td>
              <td></td>
            </tr>
          </table>
        </body>
      </html>`;
    const res = defaultParserRegistry.parseAuto({ content: unknownSchoolHtml });
    assert.equal(res.success, true);
    assert.equal(res.courses.length, 3);
    const qc = res.courses.find((c) => c.name === '量子计算导论')!;
    assert.equal(qc.dayOfWeek, 1);
    assert.equal(qc.startSection, 1);
    assert.equal(qc.endSection, 2);
    assert.equal(qc.room, '科研楼B401');
    const chinese = res.courses.find((c) => c.name === '大学语文')!;
    assert.equal(chinese.dayOfWeek, 2); // Properly aligned to Tuesday despite Mon rowspan=2!
    assert.equal(chinese.startSection, 2);
    assert.equal(chinese.endSection, 2);
    assert.equal(res.detectedMeta?.schoolName, '星河理工大学');
  });

  it('computes real-time Apple Live Class Status accurately (in-class, upcoming, done-today)', () => {
    const demo = createStarterDemoSchedule('u_live', new Date(2026, 8, 7));
    demo.semesterStartDate = '2026-09-07'; // Mon Week 1 (MATH101 is Mon 08:00-09:40, ENG103 is Mon 14:00-15:40)

    const inClass = getLiveClassStatus(demo, 'morandi', new Date(2026, 8, 7, 8, 50, 15));
    assert.equal(inClass.mode, 'in-class');
    assert.equal(inClass.activeClass?.courseName, '高等数学(上)');
    assert.equal(inClass.activeClass?.progressPct, 50);
    assert.equal(inClass.activeClass?.remainingMinutes, 50);
    assert.equal(inClass.nextClass?.courseName, '大学英语视听说');

    const beforeFirst = getLiveClassStatus(demo, 'morandi', new Date(2026, 8, 7, 7, 30, 0));
    assert.equal(beforeFirst.mode, 'upcoming');
    assert.equal(beforeFirst.nextClass?.remainingMinutes, 30);

    const nightDone = getLiveClassStatus(demo, 'morandi', new Date(2026, 8, 7, 21, 0, 0));
    assert.equal(nightDone.mode, 'done-today');
    assert.ok(nightDone.tomorrowFirst);
  });

  it('parses academic final exams, merges from schedule, maps onto weekly grid & generates exam reminders + ICS', () => {
    // 1. Parse Zhengfang exam JSON & unknown HTML table
    const zfExamJson = JSON.stringify({
      items: [
        { kcmc: '高等数学(上)', kssj: '2026-09-10(09:00-11:00)', cdmc: '明德楼-201', zwh: '18' },
      ],
    });
    const r1 = parseAcademicExamsAuto(zfExamJson);
    assert.equal(r1.success, true);
    assert.equal(r1.exams[0].examDate, '2026-09-10');
    assert.equal(r1.exams[0].seatNumber, '18号');

    const htmlExams = `
      <table>
        <tr><th>课程名称</th><th>考试时间</th><th>考场教室</th><th>座位号</th></tr>
        <tr><td>数据结构与算法</td><td>2026年9月11日 14:30-16:30</td><td>信息楼-A305</td><td>7</td></tr>
      </table>`;
    const r2 = parseAcademicExamsAuto(htmlExams);
    assert.equal(r2.success, true);
    assert.equal(r2.exams[0].courseName, '数据结构与算法');
    assert.equal(r2.exams[0].seatNumber, '7号');

    // 2. Sync from schedule & map into Week 1 grid + reminders + ICS
    const demo = createStarterDemoSchedule('u_exam', new Date(2026, 8, 7));
    demo.semesterStartDate = '2026-09-07';
    const synced = buildSyncedExamsFromSchedule(demo, new Date(2026, 8, 7));
    assert.ok(synced.length >= 4);

    const { merged } = mergeSyncedExams([], [...r1.exams, ...r2.exams], demo.id);
    const week1Exams = buildWeeklyExamCards(merged, demo, 1);
    assert.equal(week1Exams.length, 2);
    assert.equal(week1Exams[0].dayOfWeek, 4); // Thu 2026-09-10

    const reminders = generateUpcomingReminders(
      demo,
      getDefaultReminderSettings(),
      new Date(2026, 8, 9, 12, 0),
      7,
      merged
    );
    assert.ok(reminders.some((r) => r.type === 'exam' && r.courseName === '高等数学(上)'));
    assert.ok(reminders.some((r) => r.type === 'exam-eve' && r.courseName === '高等数学(上)'));

    const ics = exportScheduleToICS(demo, 15, [], merged);
    assert.ok(ics.includes('【期末考试】高等数学(上)'));
  });
});
