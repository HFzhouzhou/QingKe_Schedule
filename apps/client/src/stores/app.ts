import { defineStore } from 'pinia';
import {
  buildSyncedExamsFromSchedule,
  computeCourseDiff,
  createCourseFingerprint,
  createStarterDemoSchedule,
  defaultParserRegistry,
  generateUpcomingReminders,
  getDefaultUserPreferences,
  getSchoolById,
  getSemesterWeekInfo,
  groupParsedIntoCourses,
  mergeScheduleSafely,
  mergeSyncedExams,
  parseAcademicExamsAuto,
  TIME_TABLE_TEMPLATES,
  type AcademicSystemType,
  type Course,
  type ExamItem,
  type ParsedCourseInput,
  type Schedule,
  type SchoolBinding,
  type SeasonMode,
  type SyncDiffReport,
  type SyncHistoryRecord,
  type TimeSlot,
  type UserPreferences,
} from '@qingke/core';
import { apiRequest, getAuthToken, setAuthToken } from '../utils/api';
import { requestWechatLoginCode } from '../utils/platform';

const STORAGE_STATE_KEY = 'qingke_local_state_v1';

export interface AuthUserSummary {
  id: string;
  username: string;
  nickname: string;
  wechatBound: boolean;
}

export interface PendingSyncState {
  mode: 'payload' | 'cookie-bridge' | 'simulate-update';
  schoolName: string;
  systemType: AcademicSystemType;
  portalUrl?: string;
  lastScheduleUrl?: string;
  rawContent?: string;
  message: string;
  diff: SyncDiffReport;
  incomingCourses: Course[];
}

interface PersistedLocalState {
  user: AuthUserSummary | null;
  schedules: Schedule[];
  exams: ExamItem[];
  preferences: UserPreferences;
  syncHistory: SyncHistoryRecord[];
  lastCloudSyncedAt: string | null;
}

export const useAppStore = defineStore('qingke-app', {
  state: () => ({
    initialized: false,
    user: null as AuthUserSummary | null,
    cloudConnected: false,
    lastCloudSyncedAt: null as string | null,
    syncing: false,
    schedules: [] as Schedule[],
    exams: [] as ExamItem[],
    preferences: getDefaultUserPreferences() as UserPreferences,
    syncHistory: [] as SyncHistoryRecord[],
    selectedWeek: 1,
    pendingSync: null as PendingSyncState | null,
  }),

  getters: {
    currentSchedule(state): Schedule | null {
      return state.schedules.find((s) => s.isCurrent) || state.schedules[0] || null;
    },

    currentSemesterWeekInfo(): ReturnType<typeof getSemesterWeekInfo> {
      const sch = this.currentSchedule;
      if (!sch) {
        return {
          rawWeek: 1,
          clampedWeek: 1,
          status: 'in-term',
          daysUntilStart: 0,
          label: '第 1 周',
        };
      }
      return getSemesterWeekInfo(sch.semesterStartDate, sch.totalWeeks);
    },

    upcomingReminders(): ReturnType<typeof generateUpcomingReminders> {
      const sch = this.currentSchedule;
      if (!sch) return [];
      return generateUpcomingReminders(sch, this.preferences.reminder, new Date(), 14, this.exams);
    },

    allPendingTodos(): Array<{
      courseId: string;
      courseName: string;
      todoId: string;
      title: string;
      dueDate?: string;
    }> {
      const sch = this.currentSchedule;
      if (!sch) return [];
      const list: Array<{
        courseId: string;
        courseName: string;
        todoId: string;
        title: string;
        dueDate?: string;
      }> = [];
      for (const c of sch.courses) {
        for (const t of c.todos) {
          if (!t.completed) {
            list.push({
              courseId: c.id,
              courseName: c.customNickname || c.name,
              todoId: t.id,
              title: t.title,
              dueDate: t.dueDate,
            });
          }
        }
      }
      return list;
    },
  },

  actions: {
    bootstrap(): void {
      if (this.initialized) return;
      this.initialized = true;

      try {
        const saved = uni.getStorageSync(STORAGE_STATE_KEY) as PersistedLocalState | '';
        if (saved && typeof saved === 'object' && Array.isArray(saved.schedules) && saved.schedules.length > 0) {
          this.user = saved.user || null;
          this.schedules = saved.schedules;
          this.exams = Array.isArray(saved.exams) ? saved.exams : [];
          this.preferences = {
            reminder: { ...getDefaultUserPreferences().reminder, ...(saved.preferences?.reminder || {}) },
            theme: { ...getDefaultUserPreferences().theme, ...(saved.preferences?.theme || {}) },
            updatedAt: saved.preferences?.updatedAt || new Date().toISOString(),
          };
          this.syncHistory = Array.isArray(saved.syncHistory) ? saved.syncHistory : [];
          this.lastCloudSyncedAt = saved.lastCloudSyncedAt || null;
        }
      } catch {
        // Ignore corrupt local cache
      }

      if (this.schedules.length === 0) {
        const starter = createStarterDemoSchedule('local_student');
        this.schedules = [starter];
        // Add a realistic sample exam so Tools page immediately showcases Exam Countdown
        const examDate = new Date();
        examDate.setDate(examDate.getDate() + 18);
        const exDateStr = `${examDate.getFullYear()}-${String(examDate.getMonth() + 1).padStart(2, '0')}-${String(
          examDate.getDate()
        ).padStart(2, '0')}`;
        this.exams = [
          {
            id: 'ex_demo_1',
            scheduleId: starter.id,
            courseName: '高等数学(上) 期末考试',
            examDate: exDateStr,
            startTime: '09:00',
            endTime: '11:00',
            room: '教二-201',
            seatNumber: '28号',
            note: '带学生证、身份证、黑色签字笔',
          },
        ];
        this.persistLocal();
      }

      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;

      // Quietly try syncing with cloud if user already has a token
      if (getAuthToken()) {
        this.pullFromCloud(true);
      }
    },

    persistLocal(): void {
      const payload: PersistedLocalState = {
        user: this.user,
        schedules: this.schedules,
        exams: this.exams,
        preferences: this.preferences,
        syncHistory: this.syncHistory.slice(0, 30),
        lastCloudSyncedAt: this.lastCloudSyncedAt,
      };
      try {
        uni.setStorageSync(STORAGE_STATE_KEY, payload);
      } catch {
        // Storage quota fallback
      }
    },

    setSelectedWeek(week: number): void {
      const maxW = this.currentSchedule?.totalWeeks || 20;
      this.selectedWeek = Math.max(1, Math.min(maxW, week));
    },

    jumpToCurrentWeek(): void {
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
    },

    // === Multi-Platform Cloud Auth ===
    async registerAccount(username: string, password: string, nickname?: string): Promise<void> {
      const res = await apiRequest<{
        token: string;
        user: AuthUserSummary & { preferences: UserPreferences };
        schedules: Schedule[];
      }>('/api/auth/register', {
        method: 'POST',
        data: { username, password, nickname: nickname || username },
      });
      setAuthToken(res.token);
      this.user = {
        id: res.user.id,
        username: res.user.username,
        nickname: res.user.nickname,
        wechatBound: res.user.wechatBound,
      };
      this.preferences = res.user.preferences;
      if (res.schedules?.length) {
        this.schedules = res.schedules;
      }
      this.cloudConnected = true;
      this.lastCloudSyncedAt = new Date().toISOString();
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      this.persistLocal();
    },

    async loginAccount(username: string, password: string): Promise<void> {
      const res = await apiRequest<{
        token: string;
        user: AuthUserSummary & { preferences: UserPreferences };
        schedules: Schedule[];
      }>('/api/auth/login', {
        method: 'POST',
        data: { username, password },
      });
      setAuthToken(res.token);
      this.user = {
        id: res.user.id,
        username: res.user.username,
        nickname: res.user.nickname,
        wechatBound: res.user.wechatBound,
      };
      this.preferences = res.user.preferences;
      if (res.schedules?.length) {
        this.schedules = res.schedules;
      }
      this.cloudConnected = true;
      this.lastCloudSyncedAt = new Date().toISOString();
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      await this.pullExtraCloudData();
      this.persistLocal();
    },

    async loginWithWechat(nickname?: string): Promise<void> {
      const code = await requestWechatLoginCode();
      const res = await apiRequest<{
        token: string;
        user: AuthUserSummary & { preferences: UserPreferences };
        schedules: Schedule[];
      }>('/api/auth/wechat', {
        method: 'POST',
        data: { code, nickname: nickname || '轻课表同学' },
      });
      setAuthToken(res.token);
      this.user = {
        id: res.user.id,
        username: res.user.username,
        nickname: res.user.nickname,
        wechatBound: res.user.wechatBound,
      };
      this.preferences = res.user.preferences;
      if (res.schedules?.length) {
        this.schedules = res.schedules;
      }
      this.cloudConnected = true;
      this.lastCloudSyncedAt = new Date().toISOString();
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      await this.pullExtraCloudData();
      this.persistLocal();
    },

    logout(): void {
      setAuthToken('');
      this.user = null;
      this.cloudConnected = false;
      this.persistLocal();
    },

    async pullFromCloud(silent = false): Promise<boolean> {
      if (!getAuthToken()) return false;
      try {
        const [meRes, schRes] = await Promise.all([
          apiRequest<{ user: AuthUserSummary & { preferences: UserPreferences } }>('/api/auth/me'),
          apiRequest<{ schedules: Schedule[] }>('/api/schedules'),
        ]);
        this.user = {
          id: meRes.user.id,
          username: meRes.user.username,
          nickname: meRes.user.nickname,
          wechatBound: meRes.user.wechatBound,
        };
        this.preferences = meRes.user.preferences;
        if (schRes.schedules?.length) {
          this.schedules = schRes.schedules;
        }
        await this.pullExtraCloudData();
        this.cloudConnected = true;
        this.lastCloudSyncedAt = new Date().toISOString();
        this.persistLocal();
        return true;
      } catch (err) {
        this.cloudConnected = false;
        if (!silent) {
          throw err;
        }
        return false;
      }
    },

    async pullExtraCloudData(): Promise<void> {
      try {
        const [exRes, histRes] = await Promise.all([
          apiRequest<{ exams: ExamItem[] }>('/api/exams'),
          apiRequest<{ history: SyncHistoryRecord[] }>('/api/sync/history'),
        ]);
        if (Array.isArray(exRes.exams)) this.exams = exRes.exams;
        if (Array.isArray(histRes.history)) this.syncHistory = histRes.history;
      } catch {
        // Optional cloud data
      }
    },

    async pushCurrentScheduleToCloud(): Promise<void> {
      const sch = this.currentSchedule;
      if (!sch || !getAuthToken()) return;
      try {
        const res = await apiRequest<{ schedule: Schedule }>(`/api/schedules/${sch.id}`, {
          method: 'PUT',
          data: sch,
        });
        const idx = this.schedules.findIndex((s) => s.id === sch.id);
        if (idx >= 0 && res.schedule) {
          this.schedules[idx] = res.schedule;
        }
        this.cloudConnected = true;
        this.lastCloudSyncedAt = new Date().toISOString();
        this.persistLocal();
      } catch {
        // Keep local edits safe offline
      }
    },

    // === Schedule & Course Mutations ===
    async switchSchedule(scheduleId: string): Promise<void> {
      for (const s of this.schedules) {
        s.isCurrent = s.id === scheduleId;
      }
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest(`/api/schedules/${scheduleId}/set-current`, { method: 'POST' }).catch(() => {});
      }
    },

    async createNewSchedule(name: string, semesterStartDate?: string, totalWeeks = 18): Promise<Schedule> {
      const now = new Date().toISOString();
      const id = `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      for (const s of this.schedules) s.isCurrent = false;
      const sch: Schedule = {
        id,
        ownerId: this.user?.id || 'local_student',
        name: name.trim() || '新学期课表',
        semesterStartDate: semesterStartDate || new Date().toISOString().slice(0, 10),
        totalWeeks,
        isCurrent: true,
        seasonMode: 'winter',
        timeTable: TIME_TABLE_TEMPLATES[0],
        schoolBinding: null,
        courses: [],
        shareCode: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.schedules.unshift(sch);
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest('/api/schedules', { method: 'POST', data: sch }).catch(() => {});
      }
      return sch;
    },

    async deleteSchedule(scheduleId: string): Promise<void> {
      if (this.schedules.length <= 1) {
        throw new Error('至少需要保留一张课表');
      }
      this.schedules = this.schedules.filter((s) => s.id !== scheduleId);
      if (!this.schedules.some((s) => s.isCurrent) && this.schedules[0]) {
        this.schedules[0].isCurrent = true;
      }
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest(`/api/schedules/${scheduleId}`, { method: 'DELETE' }).catch(() => {});
      }
    },

    updateScheduleMeta(patch: {
      name?: string;
      semesterStartDate?: string;
      totalWeeks?: number;
      seasonMode?: SeasonMode;
      timeTableId?: string;
    }): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      if (patch.name !== undefined) sch.name = patch.name.trim() || sch.name;
      if (patch.semesterStartDate !== undefined) sch.semesterStartDate = patch.semesterStartDate;
      if (patch.totalWeeks !== undefined) sch.totalWeeks = patch.totalWeeks;
      if (patch.seasonMode !== undefined) sch.seasonMode = patch.seasonMode;
      if (patch.timeTableId) {
        const tpl = TIME_TABLE_TEMPLATES.find((t) => t.id === patch.timeTableId);
        if (tpl) {
          sch.timeTable = {
            ...tpl,
            summerSlots: tpl.summerSlots.map((s) => ({ ...s })),
            winterSlots: tpl.winterSlots.map((s) => ({ ...s })),
          };
        }
      }
      sch.updatedAt = new Date().toISOString();
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    saveCustomTimeSlots(slots: TimeSlot[]): void {
      const sch = this.currentSchedule;
      if (!sch || slots.length === 0) return;
      const normalized: TimeSlot[] = slots.map((s, idx) => {
        const hour = parseInt(s.startTime.split(':')[0] || '8', 10);
        const period: TimeSlot['period'] =
          hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
        return {
          section: idx + 1,
          startTime: s.startTime,
          endTime: s.endTime,
          period,
        };
      });
      const clonedTable = {
        ...sch.timeTable,
        id: 'tpl-custom',
        name: '自定义作息时间表',
        summerSlots:
          sch.seasonMode === 'summer'
            ? normalized
            : sch.timeTable.summerSlots.map((s) => ({ ...s })),
        winterSlots:
          sch.seasonMode === 'winter'
            ? normalized
            : sch.timeTable.winterSlots.map((s) => ({ ...s })),
      };
      sch.timeTable = clonedTable;
      sch.updatedAt = new Date().toISOString();
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    bindSchool(binding: SchoolBinding): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      sch.schoolBinding = binding;
      const profile = getSchoolById(binding.schoolId);
      if (profile) {
        const tpl = TIME_TABLE_TEMPLATES.find((t) => t.id === profile.defaultTemplateId);
        if (tpl) sch.timeTable = tpl;
      }
      sch.updatedAt = new Date().toISOString();
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    saveCourse(courseInput: Partial<Course> & { name: string; sessions: Course['sessions'] }): Course {
      const sch = this.currentSchedule;
      if (!sch) throw new Error('无活动课表');
      const now = new Date().toISOString();
      const existingIdx = courseInput.id
        ? sch.courses.findIndex((c) => c.id === courseInput.id)
        : -1;

      if (existingIdx >= 0) {
        const prev = sch.courses[existingIdx];
        const updated: Course = {
          ...prev,
          ...courseInput,
          fingerprint: prev.fingerprint || createCourseFingerprint(courseInput.name, courseInput.officialCode),
          updatedAt: now,
        };
        sch.courses[existingIdx] = updated;
        sch.updatedAt = now;
        this.persistLocal();
        this.pushCurrentScheduleToCloud();
        return updated;
      }

      const created: Course = {
        id: `crs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        scheduleId: sch.id,
        officialCode: courseInput.officialCode,
        fingerprint: createCourseFingerprint(courseInput.name, courseInput.officialCode),
        name: courseInput.name.trim(),
        credits: courseInput.credits,
        source: courseInput.source || 'manual',
        sessions: courseInput.sessions,
        customNickname: courseInput.customNickname,
        customColor: courseInput.customColor,
        customNote: courseInput.customNote || '',
        customReminderMinutes: courseInput.customReminderMinutes,
        todos: courseInput.todos || [],
        createdAt: now,
        updatedAt: now,
      };
      sch.courses.push(created);
      sch.updatedAt = now;
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
      return created;
    },

    deleteCourse(courseId: string): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      sch.courses = sch.courses.filter((c) => c.id !== courseId);
      sch.updatedAt = new Date().toISOString();
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    updateCoursePersonalFields(
      courseId: string,
      patch: {
        customColor?: string;
        customNote?: string;
        customReminderMinutes?: number | null;
        customNickname?: string;
      }
    ): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      const c = sch.courses.find((x) => x.id === courseId);
      if (!c) return;
      if (patch.customColor !== undefined) c.customColor = patch.customColor;
      if (patch.customNote !== undefined) c.customNote = patch.customNote;
      if (patch.customReminderMinutes !== undefined) c.customReminderMinutes = patch.customReminderMinutes;
      if (patch.customNickname !== undefined) c.customNickname = patch.customNickname;
      c.updatedAt = new Date().toISOString();
      sch.updatedAt = c.updatedAt;
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    addCourseTodo(courseId: string, title: string, dueDate?: string): void {
      const sch = this.currentSchedule;
      if (!sch || !title.trim()) return;
      const c = sch.courses.find((x) => x.id === courseId);
      if (!c) return;
      c.todos.unshift({
        id: `todo_${Date.now().toString(36)}`,
        title: title.trim(),
        dueDate: dueDate || undefined,
        completed: false,
        createdAt: new Date().toISOString(),
      });
      c.updatedAt = new Date().toISOString();
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    toggleCourseTodo(courseId: string, todoId: string): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      const c = sch.courses.find((x) => x.id === courseId);
      const t = c?.todos.find((x) => x.id === todoId);
      if (!t || !c) return;
      t.completed = !t.completed;
      c.updatedAt = new Date().toISOString();
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    deleteCourseTodo(courseId: string, todoId: string): void {
      const sch = this.currentSchedule;
      if (!sch) return;
      const c = sch.courses.find((x) => x.id === courseId);
      if (!c) return;
      c.todos = c.todos.filter((t) => t.id !== todoId);
      this.persistLocal();
      this.pushCurrentScheduleToCloud();
    },

    // === One-Click Academic Sync & Smart Diff Engine (Online + Offline Dual-Mode!) ===
    async previewOneClickSync(params: {
      mode: 'payload' | 'cookie-bridge' | 'simulate-update';
      rawContent?: string;
      portalUrl?: string;
      lastScheduleUrl?: string;
      cookieHeader?: string;
      systemType?: AcademicSystemType;
      schoolName?: string;
    }): Promise<PendingSyncState> {
      const sch = this.currentSchedule;
      if (!sch) throw new Error('无活动课表');
      this.syncing = true;

      try {
        const resolvedSchool = params.schoolName || sch.schoolBinding?.schoolName || '当前绑定教务系统';
        const resolvedSystem = params.systemType || sch.schoolBinding?.systemType || 'zhengfang-new';

        // Prefer cloud API when logged in & reachable
        if (getAuthToken() && (params.mode === 'cookie-bridge' || this.cloudConnected)) {
          try {
            const res = await apiRequest<{
              status: string;
              message: string;
              systemType?: AcademicSystemType;
              diff?: SyncDiffReport;
              incomingCourses?: Course[];
            }>('/api/sync/academic', {
              method: 'POST',
              data: {
                scheduleId: sch.id,
                mode: params.mode,
                commit: false,
                rawContent: params.rawContent,
                portalUrl: params.portalUrl || sch.schoolBinding?.portalUrl,
                cookieHeader: params.cookieHeader,
                schoolName: resolvedSchool,
                systemType: resolvedSystem,
              },
            });
            if (res.status === 'AUTH_REQUIRED') {
              throw new Error(res.message || '教务系统需要重新登录或输入验证码');
            }
            if (res.status === 'PREVIEW' && res.diff && res.incomingCourses) {
              const state: PendingSyncState = {
                mode: params.mode,
                schoolName: resolvedSchool,
                systemType: res.systemType || resolvedSystem,
                portalUrl: params.portalUrl || sch.schoolBinding?.portalUrl,
                rawContent: params.rawContent,
                message: res.message,
                diff: res.diff,
                incomingCourses: res.incomingCourses,
              };
              this.pendingSync = state;
              return state;
            }
          } catch (err) {
            if (params.mode === 'cookie-bridge') {
              throw err;
            }
            // Fall through to local on-device @qingke/core engine!
          }
        }

        // Local On-Device Execution via @qingke/core (Zero-latency, works 100% offline!)
        let parsedInputs: ParsedCourseInput[] = [];
        let detectedSystem: AcademicSystemType = resolvedSystem;
        let msg = '';

        if (params.mode === 'simulate-update') {
          const official = sch.courses.filter((c) => c.source !== 'manual');
          for (let i = 0; i < official.length; i++) {
            const c = official[i];
            if (official.length >= 4 && i === official.length - 1) continue; // simulated cancelled class
            for (let si = 0; si < c.sessions.length; si++) {
              const s = c.sessions[si];
              let room = s.room;
              let startSection = s.startSection;
              let endSection = s.endSection;
              if (i === 0) {
                room = room.includes('智算楼-B402') ? '教二-201' : '智算楼-B402';
              }
              if (i === 1 && si === 0) {
                if (startSection === 3 && endSection === 4) {
                  startSection = 1;
                  endSection = 2;
                } else {
                  startSection = 3;
                  endSection = 4;
                }
              }
              parsedInputs.push({
                officialCode: c.officialCode,
                name: c.name,
                credits: c.credits,
                dayOfWeek: s.dayOfWeek,
                startSection,
                endSection,
                weeks: [...s.weeks],
                rawWeekText: s.rawWeekText,
                room,
                teacher: s.teacher,
              });
            }
          }
          if (!parsedInputs.some((x) => x.officialCode === 'AI_NEW_2026')) {
            parsedInputs.push({
              officialCode: 'AI_NEW_2026',
              name: '生成式AI创新实践（新增调课）',
              credits: 2,
              dayOfWeek: 5,
              startSection: 5,
              endSection: 6,
              weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
              rawWeekText: '1-16周',
              room: '未来创新中心-208',
              teacher: '林致远',
            });
          }
          msg = '已拉取最新教务排课变更（含教室变更、时间调整、新增与停课），请核对并一键无损合并';
        } else {
          if (!params.rawContent?.trim()) {
            throw new Error('请粘贴或上传教务课表源码 / JSON / CSV / ICS 内容');
          }
          const parsed = defaultParserRegistry.parseAuto({
            content: params.rawContent,
            url: params.portalUrl || sch.schoolBinding?.portalUrl,
            hintSystemType: resolvedSystem,
            schoolName: resolvedSchool,
          });
          if (!parsed.success || parsed.courses.length === 0) {
            throw new Error('未能识别到有效课程，请确认已复制完整的教务课表页面源码或使用标准表格格式');
          }
          parsedInputs = parsed.courses;
          detectedSystem = parsed.systemType;
          const autoName = parsed.detectedMeta?.schoolName;
          msg = `自适应识别成功（${parsed.courses.length} 条排课）${autoName ? ` · ${autoName}` : ''}`;
          if (autoName && (!params.schoolName || params.schoolName === '自定义学校教务')) {
            params.schoolName = autoName;
          }
        }

        const incomingCourses = groupParsedIntoCourses(parsedInputs, sch.id, 'official');
        const diff = computeCourseDiff(sch.courses, incomingCourses);

        const state: PendingSyncState = {
          mode: params.mode,
          schoolName: params.schoolName || resolvedSchool,
          systemType: detectedSystem,
          portalUrl: params.portalUrl || sch.schoolBinding?.portalUrl,
          lastScheduleUrl: params.lastScheduleUrl || params.portalUrl || sch.schoolBinding?.lastScheduleUrl,
          rawContent: params.rawContent,
          message: msg,
          diff,
          incomingCourses,
        };
        this.pendingSync = state;
        return state;
      } finally {
        this.syncing = false;
      }
    },

    async commitPendingSync(options?: {
      applyAdded?: boolean;
      applyModified?: boolean;
      applyRemoved?: boolean;
      preserveManualCourses?: boolean;
    }): Promise<SyncDiffReport> {
      const sch = this.currentSchedule;
      const pending = this.pendingSync;
      if (!sch || !pending) throw new Error('没有待确认的同步变更');

      const nowIso = new Date().toISOString();
      const { mergedCourses, diff } = mergeScheduleSafely(
        sch.courses,
        pending.incomingCourses,
        options,
        nowIso
      );

      sch.courses = mergedCourses;
      sch.schoolBinding = {
        schoolId: sch.schoolBinding?.schoolId || 'custom',
        schoolName: pending.schoolName,
        systemType: pending.systemType,
        portalUrl: pending.portalUrl || sch.schoolBinding?.portalUrl || '',
        lastScheduleUrl: pending.lastScheduleUrl || pending.portalUrl || sch.schoolBinding?.lastScheduleUrl || '',
        adapterVersion: '2026.12.2',
        lastSyncedAt: nowIso,
      };
      sch.version += 1;
      sch.updatedAt = nowIso;

      const summary = diff.hasChanges
        ? `新增 ${diff.added.length} 门 · 变更 ${diff.modified.length} 门 · 停课 ${diff.removed.length} 门`
        : '课表已是最新状态，无变动';

      this.syncHistory.unshift({
        id: `sync_${Date.now().toString(36)}`,
        scheduleId: sch.id,
        schoolName: pending.schoolName,
        systemType: pending.systemType,
        syncedAt: nowIso,
        addedCount: diff.added.length,
        modifiedCount: diff.modified.length,
        removedCount: diff.removed.length,
        summary,
      });

      this.pendingSync = null;
      this.persistLocal();
      await this.pushCurrentScheduleToCloud();
      return diff;
    },

    clearPendingSync(): void {
      this.pendingSync = null;
    },

    // === Upload & Parse PDF Schedule (2D Coordinate Grid + List Parser) ===
    async previewPdfUploadSync(params: {
      fileBase64: string;
      fileName?: string;
      schoolName?: string;
    }): Promise<PendingSyncState> {
      const sch = this.currentSchedule;
      if (!sch) throw new Error('无活动课表');
      this.syncing = true;
      try {
        const res = await apiRequest<{
          success: boolean;
          strategy: string;
          pageCount: number;
          detectedSchoolName?: string;
          warnings: string[];
          rawCourses?: ParsedCourseInput[];
          courses?: Course[];
        }>('/api/import/pdf', {
          method: 'POST',
          timeout: 30000,
          data: {
            fileBase64: params.fileBase64,
            fileName: params.fileName || 'schedule.pdf',
            schoolName: params.schoolName,
            targetScheduleId: sch.id,
          },
        });

        const parsedRaw = res.rawCourses || [];
        if (!res.success || parsedRaw.length === 0) {
          throw new Error(res.warnings?.[0] || '未能从该 PDF 中提取到课表，请确认上传的是文字版课表 PDF');
        }

        const incomingCourses = groupParsedIntoCourses(parsedRaw, sch.id, 'official');
        const diff = computeCourseDiff(sch.courses, incomingCourses);
        const resolvedSchool =
          params.schoolName?.trim() ||
          res.detectedSchoolName ||
          sch.schoolBinding?.schoolName ||
          `PDF课表（${params.fileName || '已导入'}）`;

        const strategyText =
          res.strategy === 'grid-2d'
            ? '2D 网格坐标识别'
            : res.strategy === 'list-rows'
              ? '列表排课识别'
              : '智能文本识别';

        const state: PendingSyncState = {
          mode: 'payload',
          schoolName: resolvedSchool,
          systemType: 'generic-table',
          portalUrl: sch.schoolBinding?.portalUrl || '',
          lastScheduleUrl: sch.schoolBinding?.lastScheduleUrl || '',
          message: `PDF ${strategyText}成功（共 ${res.pageCount} 页 · 提取 ${incomingCourses.length} 门课）`,
          diff,
          incomingCourses,
        };
        this.pendingSync = state;
        return state;
      } finally {
        this.syncing = false;
      }
    },

    // === 6-Digit Share Code ===
    async generateClassShareCode(): Promise<string> {
      const sch = this.currentSchedule;
      if (!sch) throw new Error('无活动课表');
      if (getAuthToken()) {
        try {
          await this.pushCurrentScheduleToCloud();
          const res = await apiRequest<{ code: string }>('/api/share', {
            method: 'POST',
            data: { scheduleId: sch.id },
          });
          sch.shareCode = res.code;
          this.persistLocal();
          return res.code;
        } catch {
          // Offline fallback below
        }
      }
      // Local share code fallback (shows warning that cloud login is needed for cross-device sharing)
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let code = 'QK';
      for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
      sch.shareCode = code;
      this.persistLocal();
      return code;
    },

    async importByShareCode(code: string, customName?: string): Promise<Schedule> {
      const normalized = code.trim().toUpperCase();
      if (!normalized) throw new Error('请输入 6 位班级共享口令');

      if (!getAuthToken()) {
        // Preview public share code even before login, then clone locally
        const preview = await apiRequest<{ schedule: Schedule; scheduleName: string }>(
          `/api/share/${normalized}`
        );
        const now = new Date().toISOString();
        for (const s of this.schedules) s.isCurrent = false;
        const cloned: Schedule = {
          ...preview.schedule,
          id: `sch_share_${Date.now().toString(36)}`,
          ownerId: 'local_student',
          name: customName?.trim() || `${preview.scheduleName}（口令导入）`,
          isCurrent: true,
          updatedAt: now,
        };
        this.schedules.unshift(cloned);
        this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
        this.persistLocal();
        return cloned;
      }

      const res = await apiRequest<{ schedule: Schedule }>(`/api/share/${normalized}/import`, {
        method: 'POST',
        data: { customName, setAsCurrent: true },
      });
      for (const s of this.schedules) s.isCurrent = false;
      this.schedules.unshift(res.schedule);
      this.selectedWeek = this.currentSemesterWeekInfo.clampedWeek;
      this.persistLocal();
      return res.schedule;
    },

    // === Exams ===
    addExam(examInput: Omit<ExamItem, 'id' | 'scheduleId'>): void {
      const sch = this.currentSchedule;
      const item: ExamItem = {
        ...examInput,
        id: `ex_${Date.now().toString(36)}`,
        scheduleId: sch?.id || '',
      };
      this.exams.push(item);
      this.exams.sort((a, b) => a.examDate.localeCompare(b.examDate));
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest('/api/exams', { method: 'POST', data: item }).catch(() => {});
      }
    },

    deleteExam(examId: string): void {
      this.exams = this.exams.filter((e) => e.id !== examId);
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest(`/api/exams/${examId}`, { method: 'DELETE' }).catch(() => {});
      }
    },

    /**
     * One-click sync final exams from current schedule courses into the exam schedule & weekly timetable.
     */
    async syncExamsFromCurrentSchedule(): Promise<{ addedCount: number; updatedCount: number; totalCount: number }> {
      const sch = this.currentSchedule;
      if (!sch || sch.courses.length === 0) {
        throw new Error('当前课表暂无课程，请先导入或添加课程');
      }
      const incoming = buildSyncedExamsFromSchedule(sch);
      const { merged, addedCount, updatedCount } = mergeSyncedExams(this.exams, incoming, sch.id);
      this.exams = merged;
      this.persistLocal();

      if (getAuthToken()) {
        apiRequest('/api/sync/exams', {
          method: 'POST',
          data: {
            scheduleId: sch.id,
            mode: 'from-schedule',
            scheduleSnapshot: sch,
          },
        }).catch(() => {});
      }

      return { addedCount, updatedCount, totalCount: merged.length };
    },

    /**
     * Parse and sync final exams from an academic portal exam page (HTML/JSON/CSV).
     */
    async syncExamsFromAcademicHtml(rawContent: string): Promise<{
      matched: boolean;
      addedCount: number;
      updatedCount: number;
      totalCount: number;
    }> {
      const parsed = parseAcademicExamsAuto(rawContent);
      if (!parsed.success || parsed.exams.length === 0) {
        return { matched: false, addedCount: 0, updatedCount: 0, totalCount: this.exams.length };
      }
      const schId = this.currentSchedule?.id || 'local';
      const { merged, addedCount, updatedCount } = mergeSyncedExams(this.exams, parsed.exams, schId);
      this.exams = merged;
      this.persistLocal();

      if (getAuthToken()) {
        apiRequest('/api/sync/exams', {
          method: 'POST',
          data: {
            scheduleId: schId,
            mode: 'payload',
            rawContent,
          },
        }).catch(() => {});
      }

      return { matched: true, addedCount, updatedCount, totalCount: merged.length };
    },

    // === Preferences (Reminders & Theme) ===
    updatePreferences(patch: Partial<UserPreferences>): void {
      this.preferences = {
        reminder: { ...this.preferences.reminder, ...(patch.reminder || {}) },
        theme: { ...this.preferences.theme, ...(patch.theme || {}) },
        updatedAt: new Date().toISOString(),
      };
      this.persistLocal();
      if (getAuthToken()) {
        apiRequest('/api/preferences', { method: 'PUT', data: this.preferences }).catch(() => {});
      }
    },
  },
});
