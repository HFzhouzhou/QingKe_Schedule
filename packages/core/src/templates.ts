import type {
  Course,
  ReminderSettings,
  Schedule,
  ThemeSettings,
  TimeSlot,
  TimeTableTemplate,
  UserPreferences,
} from './types.js';

export const COLOR_PALETTES: Record<
  ThemeSettings['paletteId'],
  { name: string; colors: string[] }
> = {
  morandi: {
    name: '莫兰迪柔雾',
    colors: [
      '#5B8FF9',
      '#61DDAA',
      '#F6BD16',
      '#E8684A',
      '#9270CA',
      '#6DC8EC',
      '#FF9D4D',
      '#269A99',
      '#FF99C3',
      '#78A6C8',
      '#C28CAE',
      '#84B59F',
    ],
  },
  macaron: {
    name: '马卡龙元气',
    colors: [
      '#FF8BA7',
      '#72C3FF',
      '#7ED9B8',
      '#FFB86C',
      '#B39DDB',
      '#FF9AA2',
      '#64DFDF',
      '#FFD166',
      '#95D5B2',
      '#A0C4FF',
      '#F4A261',
      '#CDB4DB',
    ],
  },
  forest: {
    name: '森系治愈',
    colors: [
      '#4D9078',
      '#5FAD56',
      '#B4436C',
      '#F2C14E',
      '#3D5A80',
      '#98C1D9',
      '#EE6C4D',
      '#7FB069',
      '#6B9080',
      '#A4C3B2',
      '#C89F9C',
      '#52796F',
    ],
  },
  ocean: {
    name: '海盐蔚蓝',
    colors: [
      '#2B7DE9',
      '#00A8E8',
      '#00B4D8',
      '#48CAE4',
      '#5E60CE',
      '#6930C3',
      '#3A86FF',
      '#0077B6',
      '#4361EE',
      '#4CC9F0',
      '#2EC4B6',
      '#7209B7',
    ],
  },
  midnight: {
    name: '极简暗夜',
    colors: [
      '#4F86F7',
      '#38B2AC',
      '#ED8936',
      '#E53E3E',
      '#9F7AEA',
      '#319795',
      '#D69E2E',
      '#667EEA',
      '#F56565',
      '#48BB78',
      '#4299E1',
      '#B794F4',
    ],
  },
};

export const STANDARD_SUMMER_SLOTS: TimeSlot[] = [
  { section: 1, startTime: '08:00', endTime: '08:45', period: 'morning' },
  { section: 2, startTime: '08:55', endTime: '09:40', period: 'morning' },
  { section: 3, startTime: '10:00', endTime: '10:45', period: 'morning' },
  { section: 4, startTime: '10:55', endTime: '11:40', period: 'morning' },
  { section: 5, startTime: '14:30', endTime: '15:15', period: 'afternoon' },
  { section: 6, startTime: '15:25', endTime: '16:10', period: 'afternoon' },
  { section: 7, startTime: '16:30', endTime: '17:15', period: 'afternoon' },
  { section: 8, startTime: '17:25', endTime: '18:10', period: 'afternoon' },
  { section: 9, startTime: '19:30', endTime: '20:15', period: 'evening' },
  { section: 10, startTime: '20:25', endTime: '21:10', period: 'evening' },
  { section: 11, startTime: '21:20', endTime: '22:05', period: 'evening' },
  { section: 12, startTime: '22:10', endTime: '22:55', period: 'evening' },
];

export const STANDARD_WINTER_SLOTS: TimeSlot[] = [
  { section: 1, startTime: '08:00', endTime: '08:45', period: 'morning' },
  { section: 2, startTime: '08:55', endTime: '09:40', period: 'morning' },
  { section: 3, startTime: '10:00', endTime: '10:45', period: 'morning' },
  { section: 4, startTime: '10:55', endTime: '11:40', period: 'morning' },
  { section: 5, startTime: '14:00', endTime: '14:45', period: 'afternoon' },
  { section: 6, startTime: '14:55', endTime: '15:40', period: 'afternoon' },
  { section: 7, startTime: '16:00', endTime: '16:45', period: 'afternoon' },
  { section: 8, startTime: '16:55', endTime: '17:40', period: 'afternoon' },
  { section: 9, startTime: '19:00', endTime: '19:45', period: 'evening' },
  { section: 10, startTime: '19:55', endTime: '20:40', period: 'evening' },
  { section: 11, startTime: '20:50', endTime: '21:35', period: 'evening' },
  { section: 12, startTime: '21:40', endTime: '22:25', period: 'evening' },
];

export const TIME_TABLE_TEMPLATES: TimeTableTemplate[] = [
  {
    id: 'tpl-university-std',
    name: '高校标准 12 节作息（支持冬/夏令时）',
    season: 'winter',
    summerSlots: STANDARD_SUMMER_SLOTS,
    winterSlots: STANDARD_WINTER_SLOTS,
  },
  {
    id: 'tpl-university-830',
    name: '高校 8:30 早八作息（12 节）',
    season: 'winter',
    summerSlots: [
      { section: 1, startTime: '08:30', endTime: '09:15', period: 'morning' },
      { section: 2, startTime: '09:20', endTime: '10:05', period: 'morning' },
      { section: 3, startTime: '10:25', endTime: '11:10', period: 'morning' },
      { section: 4, startTime: '11:15', endTime: '12:00', period: 'morning' },
      { section: 5, startTime: '14:30', endTime: '15:15', period: 'afternoon' },
      { section: 6, startTime: '15:20', endTime: '16:05', period: 'afternoon' },
      { section: 7, startTime: '16:25', endTime: '17:10', period: 'afternoon' },
      { section: 8, startTime: '17:15', endTime: '18:00', period: 'afternoon' },
      { section: 9, startTime: '19:00', endTime: '19:45', period: 'evening' },
      { section: 10, startTime: '19:50', endTime: '20:35', period: 'evening' },
      { section: 11, startTime: '20:45', endTime: '21:30', period: 'evening' },
      { section: 12, startTime: '21:35', endTime: '22:20', period: 'evening' },
    ],
    winterSlots: [
      { section: 1, startTime: '08:30', endTime: '09:15', period: 'morning' },
      { section: 2, startTime: '09:20', endTime: '10:05', period: 'morning' },
      { section: 3, startTime: '10:25', endTime: '11:10', period: 'morning' },
      { section: 4, startTime: '11:15', endTime: '12:00', period: 'morning' },
      { section: 5, startTime: '14:00', endTime: '14:45', period: 'afternoon' },
      { section: 6, startTime: '14:50', endTime: '15:35', period: 'afternoon' },
      { section: 7, startTime: '15:55', endTime: '16:40', period: 'afternoon' },
      { section: 8, startTime: '16:45', endTime: '17:30', period: 'afternoon' },
      { section: 9, startTime: '18:30', endTime: '19:15', period: 'evening' },
      { section: 10, startTime: '19:20', endTime: '20:05', period: 'evening' },
      { section: 11, startTime: '20:15', endTime: '21:00', period: 'evening' },
      { section: 12, startTime: '21:05', endTime: '21:50', period: 'evening' },
    ],
  },
  {
    id: 'tpl-k12-std',
    name: '中小学标准 10 节作息（含早读/晚自习）',
    season: 'winter',
    summerSlots: [
      { section: 1, startTime: '07:30', endTime: '08:00', period: 'morning' },
      { section: 2, startTime: '08:10', endTime: '08:55', period: 'morning' },
      { section: 3, startTime: '09:05', endTime: '09:50', period: 'morning' },
      { section: 4, startTime: '10:10', endTime: '10:55', period: 'morning' },
      { section: 5, startTime: '11:05', endTime: '11:50', period: 'morning' },
      { section: 6, startTime: '14:30', endTime: '15:15', period: 'afternoon' },
      { section: 7, startTime: '15:25', endTime: '16:10', period: 'afternoon' },
      { section: 8, startTime: '16:20', endTime: '17:05', period: 'afternoon' },
      { section: 9, startTime: '19:00', endTime: '20:00', period: 'evening' },
      { section: 10, startTime: '20:10', endTime: '21:10', period: 'evening' },
    ],
    winterSlots: [
      { section: 1, startTime: '07:40', endTime: '08:10', period: 'morning' },
      { section: 2, startTime: '08:20', endTime: '09:05', period: 'morning' },
      { section: 3, startTime: '09:15', endTime: '10:00', period: 'morning' },
      { section: 4, startTime: '10:20', endTime: '11:05', period: 'morning' },
      { section: 5, startTime: '11:15', endTime: '12:00', period: 'morning' },
      { section: 6, startTime: '14:00', endTime: '14:45', period: 'afternoon' },
      { section: 7, startTime: '14:55', endTime: '15:40', period: 'afternoon' },
      { section: 8, startTime: '15:50', endTime: '16:35', period: 'afternoon' },
      { section: 9, startTime: '18:30', endTime: '19:30', period: 'evening' },
      { section: 10, startTime: '19:40', endTime: '20:40', period: 'evening' },
    ],
  },
];

export function getActiveTimeSlots(schedule: Pick<Schedule, 'seasonMode' | 'timeTable'>): TimeSlot[] {
  return schedule.seasonMode === 'summer'
    ? schedule.timeTable.summerSlots
    : schedule.timeTable.winterSlots;
}

export function getDefaultReminderSettings(): ReminderSettings {
  return {
    enabled: true,
    defaultLeadMinutes: 15,
    morningSummaryEnabled: true,
    morningSummaryTime: '07:30',
    eveningSummaryEnabled: true,
    eveningSummaryTime: '21:30',
    skipHolidays: true,
    holidayDates: ['2026-10-01', '2026-10-02', '2026-10-03', '2027-01-01'],
    soundEnabled: true,
    vibrateEnabled: true,
    wechatSubscribeQuota: 0,
  };
}

export function getDefaultThemeSettings(): ThemeSettings {
  return {
    paletteId: 'morandi',
    darkMode: false,
    showWeekend: true,
    showNonCurrentWeek: true,
    showTeacher: true,
    showTimeRail: true,
    cardOpacity: 0.92,
    cardRadius: 12,
    backgroundImage: null,
    backgroundBlur: 0,
    fontSize: 'md',
  };
}

export function getDefaultUserPreferences(): UserPreferences {
  return {
    reminder: getDefaultReminderSettings(),
    theme: getDefaultThemeSettings(),
    updatedAt: new Date().toISOString(),
  };
}

export function pickDeterministicColor(
  seed: string,
  paletteId: ThemeSettings['paletteId'] = 'morandi'
): string {
  const palette = COLOR_PALETTES[paletteId]?.colors ?? COLOR_PALETTES.morandi.colors;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function createCourseFingerprint(name: string, officialCode?: string): string {
  if (officialCode && officialCode.trim()) {
    return `code:${officialCode.trim().toLowerCase()}`;
  }
  const normalizedName = name
    .trim()
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '');
  return `name:${normalizedName || name.trim().toLowerCase()}`;
}

/**
 * Create a realistic demo schedule for immediate first-launch onboarding
 * aligned with current date so Week view immediately shows rich courses.
 */
export function createStarterDemoSchedule(ownerId: string, now: Date = new Date()): Schedule {
  // Align Semester Week 1 Monday to 14 weeks ago (so today is around Week 15, inside term!)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = today.getDay() || 7; // 1..7
  const thisMonday = new Date(today);
  thisMonday.setDate(today.getDate() - (day - 1));
  const week1Monday = new Date(thisMonday);
  week1Monday.setDate(thisMonday.getDate() - 10 * 7); // Today is Week 11!

  const y = week1Monday.getFullYear();
  const m = String(week1Monday.getMonth() + 1).padStart(2, '0');
  const d = String(week1Monday.getDate()).padStart(2, '0');
  const semesterStartDate = `${y}-${m}-${d}`;
  const isoNow = now.toISOString();
  const scheduleId = `sch_demo_${ownerId.slice(0, 8)}`;

  const courses: Course[] = [
    {
      id: 'c_math',
      scheduleId,
      officialCode: 'MATH101',
      fingerprint: createCourseFingerprint('高等数学(上)', 'MATH101'),
      name: '高等数学(上)',
      credits: 5,
      source: 'official',
      sessions: [
        {
          id: 's_math_1',
          dayOfWeek: 1,
          startSection: 1,
          endSection: 2,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '教二-201',
          teacher: '张明远',
        },
        {
          id: 's_math_2',
          dayOfWeek: 3,
          startSection: 3,
          endSection: 4,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '教二-201',
          teacher: '张明远',
        },
      ],
      customNote: '每周三交习题册，期中重点看定积分应用',
      customReminderMinutes: 20,
      todos: [
        {
          id: 't_math_1',
          title: '完成第四章微积分课后习题 P128',
          dueDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
            Math.min(28, now.getDate() + 3)
          ).padStart(2, '0')}`,
          completed: false,
          createdAt: isoNow,
        },
      ],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_ds',
      scheduleId,
      officialCode: 'CS202',
      fingerprint: createCourseFingerprint('数据结构与算法', 'CS202'),
      name: '数据结构与算法',
      credits: 4,
      source: 'official',
      sessions: [
        {
          id: 's_ds_1',
          dayOfWeek: 2,
          startSection: 3,
          endSection: 4,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '信息楼-A305',
          teacher: '李清照',
        },
        {
          id: 's_ds_2',
          dayOfWeek: 4,
          startSection: 5,
          endSection: 6,
          weeks: [1, 3, 5, 7, 9, 11, 13, 15],
          rawWeekText: '1-15周(单)',
          room: '计算机实验中心-402',
          teacher: '李清照',
        },
      ],
      customNote: '实验课记得带 U 盘和笔记本电脑',
      todos: [
        {
          id: 't_ds_1',
          title: '提交红黑树实现实验报告',
          completed: false,
          createdAt: isoNow,
        },
      ],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_eng',
      scheduleId,
      officialCode: 'ENG103',
      fingerprint: createCourseFingerprint('大学英语视听说', 'ENG103'),
      name: '大学英语视听说',
      credits: 2,
      source: 'official',
      sessions: [
        {
          id: 's_eng_1',
          dayOfWeek: 1,
          startSection: 5,
          endSection: 6,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '外语楼-308',
          teacher: 'Sarah Lin',
        },
      ],
      customNote: '',
      todos: [],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_phy',
      scheduleId,
      officialCode: 'PHY201',
      fingerprint: createCourseFingerprint('大学物理实验', 'PHY201'),
      name: '大学物理实验',
      credits: 1.5,
      source: 'official',
      sessions: [
        {
          id: 's_phy_1',
          dayOfWeek: 4,
          startSection: 5,
          endSection: 6,
          weeks: [2, 4, 6, 8, 10, 12, 14, 16],
          rawWeekText: '2-16周(双)',
          room: '理科实验楼-B102',
          teacher: '王振华',
        },
      ],
      customNote: '双周上课，需提前写好预习报告',
      todos: [],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_ai',
      scheduleId,
      officialCode: 'AI301',
      fingerprint: createCourseFingerprint('人工智能导论', 'AI301'),
      name: '人工智能导论',
      credits: 3,
      source: 'official',
      sessions: [
        {
          id: 's_ai_1',
          dayOfWeek: 5,
          startSection: 1,
          endSection: 2,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '逸夫楼-阶梯204',
          teacher: '陈思源',
        },
      ],
      customNote: '',
      todos: [],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_pe',
      scheduleId,
      officialCode: 'PE108',
      fingerprint: createCourseFingerprint('羽毛球专项', 'PE108'),
      name: '羽毛球专项',
      credits: 1,
      source: 'official',
      sessions: [
        {
          id: 's_pe_1',
          dayOfWeek: 2,
          startSection: 7,
          endSection: 8,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '综合体育馆-3号场',
          teacher: '刘教练',
        },
      ],
      customNote: '穿运动鞋、自备球拍',
      todos: [],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'c_club_manual',
      scheduleId,
      fingerprint: createCourseFingerprint('自习与考研英语打卡'),
      name: '自习与考研英语打卡',
      source: 'manual',
      sessions: [
        {
          id: 's_club_1',
          dayOfWeek: 3,
          startSection: 9,
          endSection: 10,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          rawWeekText: '1-16周',
          room: '图书馆-4F静音区',
          teacher: '自主安排',
        },
      ],
      customColor: '#9270CA',
      customNote: '个人手动添加，一键同步教务系统时会被安全保留',
      todos: [],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  return {
    id: scheduleId,
    ownerId,
    name: '2026秋·主课表',
    semesterStartDate,
    totalWeeks: 18,
    isCurrent: true,
    seasonMode: 'winter',
    timeTable: TIME_TABLE_TEMPLATES[0],
    schoolBinding: {
      schoolId: 'zju',
      schoolName: '浙江大学（示例绑定·可切换任意学校）',
      systemType: 'zhengfang-new',
      portalUrl: 'https://zdbk.zju.edu.cn',
      academicYear: '2026-2027',
      termCode: '1',
      adapterVersion: '2026.12.1',
      lastSyncedAt: isoNow,
    },
    courses,
    shareCode: null,
    version: 1,
    createdAt: isoNow,
    updatedAt: isoNow,
  };
}
