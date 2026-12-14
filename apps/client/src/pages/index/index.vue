<template>
  <view class="page-root" :class="{ 'is-dark': theme.darkMode }">
    <!-- Optional Custom Wallpaper Background -->
    <image
      v-if="theme.backgroundImage"
      class="wallpaper-img"
      :src="theme.backgroundImage"
      mode="aspectFill"
      :style="{ filter: theme.backgroundBlur ? `blur(${theme.backgroundBlur}px)` : 'none' }"
    />
    <view v-if="theme.backgroundImage" class="wallpaper-mask" />

    <!-- Top Glassmorphic Header -->
    <view class="top-header">
      <view class="header-row-1">
        <view class="title-block" @tap="showWeekBar = !showWeekBar">
          <view class="week-line">
            <text class="week-title">第 {{ store.selectedWeek }} 周</text>
            <view v-if="isViewingCurrentWeek" class="badge-current">本周</view>
            <view v-else class="badge-back" @tap.stop="store.jumpToCurrentWeek()">回到本周</view>
            <text class="caret">{{ showWeekBar ? '▴' : '▾' }}</text>
          </view>
          <text class="sub-info">
            {{ currentMonthLabel }} · {{ scheduleName }} ·
            {{ store.currentSchedule?.seasonMode === 'summer' ? '夏令时' : '冬令时' }}
          </text>
        </view>

        <view class="header-actions">
          <view
            class="btn-oneclick"
            :class="{ 'is-spinning': store.syncing }"
            @tap="openOneClickSyncModal"
          >
            <text class="sync-icon">⟳</text>
            <text class="sync-text">{{ store.syncing ? '同步中' : '一键更新' }}</text>
          </view>
          <view class="btn-add" @tap="goAddCourse">
            <text class="add-icon">+</text>
          </view>
        </view>
      </view>

      <!-- Bound School & Sync Status Strip -->
      <view class="school-strip" @tap="openOneClickSyncModal">
        <view class="school-strip-left">
          <text class="dot-live" />
          <text class="school-strip-text">
            {{ boundSchoolLabel }}
          </text>
        </view>
        <text class="school-strip-right">{{ lastSyncText }}</text>
      </view>

      <!-- Collapsible Week Switcher & Multi-Schedule Strip -->
      <view v-if="showWeekBar" class="week-drawer">
        <scroll-view scroll-x class="week-scroll" :show-scrollbar="false">
          <view class="week-pills">
            <view
              v-for="w in totalWeeksList"
              :key="w"
              class="week-pill"
              :class="{
                active: w === store.selectedWeek,
                todayWeek: w === store.currentSemesterWeekInfo.clampedWeek,
              }"
              @tap="selectWeek(w)"
            >
              <text>第{{ w }}周</text>
            </view>
          </view>
        </scroll-view>

        <view v-if="store.schedules.length > 1" class="schedule-switcher">
          <text class="switcher-label">切换课表：</text>
          <scroll-view scroll-x class="switcher-scroll" :show-scrollbar="false">
            <view class="switcher-items">
              <view
                v-for="s in store.schedules"
                :key="s.id"
                class="switcher-chip"
                :class="{ active: s.id === store.currentSchedule?.id }"
                @tap="store.switchSchedule(s.id)"
              >
                <text>{{ s.name }}</text>
              </view>
            </view>
          </scroll-view>
        </view>
      </view>

      <!-- Sticky Weekday Header Row -->
      <view class="weekday-header">
        <view class="month-cell">
          <text class="month-num">{{ headerMonth }}</text>
          <text class="month-unit">月</text>
        </view>
        <view class="days-row">
          <view
            v-for="d in visibleWeekDates"
            :key="d.dayOfWeek"
            class="day-col-head"
            :class="{ 'is-today': d.isToday }"
          >
            <text class="day-name">周{{ d.weekdayLabel }}</text>
            <text class="day-date">{{ d.day }}日</text>
          </view>
        </view>
      </view>
    </view>

    <!-- Scrollable Weekly Timetable Grid -->
    <scroll-view
      scroll-y
      class="grid-scroll"
      @touchstart="onGridTouchStart"
      @touchend="onGridTouchEnd"
    >
      <view class="grid-body" :style="{ height: gridTotalHeight + 'rpx' }">
        <!-- Left Time Rail -->
        <view class="time-rail">
          <view
            v-for="slot in activeSlots"
            :key="slot.section"
            class="time-cell"
            :style="{ height: rowHeightRpx + 'rpx' }"
          >
            <text class="sec-num">{{ slot.section }}</text>
            <text v-if="theme.showTimeRail" class="sec-time">{{ slot.startTime }}</text>
            <text v-if="theme.showTimeRail" class="sec-time muted">{{ slot.endTime }}</text>
          </view>
        </view>

        <!-- Course Grid Area -->
        <view class="columns-canvas">
          <!-- Horizontal dashed guides -->
          <view
            v-for="slot in activeSlots"
            :key="'line-' + slot.section"
            class="grid-hline"
            :style="{ top: (slot.section - 1) * rowHeightRpx + 'rpx' }"
          />

          <!-- Empty tap-to-add hint & Course Cards per day -->
          <view
            v-for="d in visibleWeekDates"
            :key="'col-' + d.dayOfWeek"
            class="day-column"
            :style="{ width: dayColWidthPct }"
          >
            <view
              v-for="cluster in clustersByDay[d.dayOfWeek] || []"
              :key="cluster.primary.courseId + '-' + cluster.primary.sessionId"
              class="course-card-wrap"
              :style="getClusterBoxStyle(cluster)"
              @tap="openClusterDetail(cluster)"
            >
              <view
                class="course-card"
                :class="{
                  'non-current': !cluster.primary.isCurrentWeek,
                  'has-conflict': cluster.isConflict,
                }"
                :style="getCardVisualStyle(cluster.primary)"
              >
                <view class="card-top-badges">
                  <text v-if="!cluster.primary.isCurrentWeek" class="tag-nonweek">非本周</text>
                  <text v-if="cluster.isConflict" class="tag-conflict">
                    +{{ cluster.conflicts.length }}重课
                  </text>
                  <view v-if="cluster.primary.hasTodos" class="todo-dot" />
                </view>
                <text class="card-title" :class="fontSizeClass">
                  {{ cluster.primary.displayName }}
                </text>
                <text v-if="cluster.primary.room" class="card-room">
                  @{{ cluster.primary.room }}
                </text>
                <text v-if="theme.showTeacher && cluster.primary.teacher" class="card-teacher">
                  {{ cluster.primary.teacher }}
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- Bottom Quick Summary Card -->
      <view class="week-footer-bar">
        <text class="footer-stat">
          本周 {{ weekStats.thisWeekSessions }} 节排课 · 共 {{ weekStats.totalCourses }} 门课 ·
          {{ weekStats.totalCredits }} 学分 · 待办作业 {{ weekStats.pendingTodos }} 项
        </text>
        <text class="footer-tip">左右滑动可快速切换周次</text>
      </view>
    </scroll-view>

    <!-- ============ Course Detail & Notes/Homework Drawer ============ -->
    <view v-if="activeCluster" class="modal-mask" @tap="activeCluster = null">
      <view class="bottom-sheet" @tap.stop>
        <view class="sheet-handle" />

        <!-- If overlapping conflict courses exist, show switcher tabs -->
        <view v-if="activeClusterCards.length > 1" class="conflict-tabs">
          <view
            v-for="card in activeClusterCards"
            :key="card.courseId + card.sessionId"
            class="conflict-tab"
            :class="{ active: selectedCard?.courseId === card.courseId }"
            @tap="selectConflictCard(card)"
          >
            <text>{{ card.displayName }}</text>
            <text v-if="!card.isCurrentWeek" class="mini-tag">非本周</text>
          </view>
        </view>

        <view v-if="selectedCourse && selectedCard" class="detail-body">
          <view class="detail-header">
            <view class="detail-color-bar" :style="{ backgroundColor: selectedCard.color }" />
            <view class="detail-title-col">
              <text class="detail-name">{{ selectedCourse.name }}</text>
              <text class="detail-meta">
                {{ selectedCourse.source === 'manual' ? '手动添加（同步保护）' : '教务同步课程' }}
                {{ selectedCourse.credits ? ` · ${selectedCourse.credits} 学分` : '' }}
              </text>
            </view>
            <view class="detail-actions-mini">
              <text class="link-btn" @tap="goEditCourse(selectedCourse.id)">编辑</text>
              <text class="link-btn danger" @tap="confirmDeleteCourse(selectedCourse.id)">删除</text>
            </view>
          </view>

          <!-- Sessions List -->
          <view class="info-card">
            <view
              v-for="ses in selectedCourse.sessions"
              :key="ses.id"
              class="session-row"
            >
              <text class="ses-time">
                周{{ weekdayNames[ses.dayOfWeek] }} 第{{ ses.startSection }}-{{ ses.endSection }}节
              </text>
              <text class="ses-weeks">{{ formatWeeksText(ses.weeks) }}</text>
              <text class="ses-room">📍 {{ ses.room || '待定教室' }}</text>
              <text v-if="ses.teacher" class="ses-teacher">👤 {{ ses.teacher }}</text>
            </view>
          </view>

          <!-- Custom Color Picker (Preserved Across Syncs!) -->
          <view class="section-row-block">
            <text class="block-label">课程专属配色（同步教务时自动保留）</text>
            <view class="color-swatches">
              <view
                v-for="col in activePaletteColors"
                :key="col"
                class="swatch"
                :class="{ selected: (selectedCourse.customColor || selectedCard.color) === col }"
                :style="{ backgroundColor: col }"
                @tap="setCourseColor(selectedCourse.id, col)"
              />
            </view>
          </view>

          <!-- Per-Course Reminder Lead Time -->
          <view class="section-row-block">
            <text class="block-label">课前独立提醒提前量</text>
            <view class="lead-chips">
              <view
                v-for="opt in leadTimeOptions"
                :key="String(opt.value)"
                class="lead-chip"
                :class="{
                  active:
                    (selectedCourse.customReminderMinutes ?? null) === opt.value,
                }"
                @tap="setCourseReminder(selectedCourse.id, opt.value)"
              >
                <text>{{ opt.label }}</text>
              </view>
            </view>
          </view>

          <!-- Personal Notes -->
          <view class="section-row-block">
            <text class="block-label">课程随堂笔记（无损保留）</text>
            <textarea
              class="note-input"
              :value="selectedCourse.customNote"
              placeholder="记录作业要求、签到方式、考试重点..."
              @blur="onNoteBlur(selectedCourse.id, $event)"
            />
          </view>

          <!-- Homework DDL Todos -->
          <view class="section-row-block">
            <text class="block-label">作业与待办清单 ({{ selectedCourse.todos.length }})</text>
            <view class="todo-add-row">
              <input
                v-model="newTodoTitle"
                class="todo-input"
                placeholder="输入作业内容，如：周五交实验报告"
                confirm-type="done"
                @confirm="addTodoForSelected"
              />
              <view class="todo-add-btn" @tap="addTodoForSelected">添加</view>
            </view>
            <view
              v-for="todo in selectedCourse.todos"
              :key="todo.id"
              class="todo-item"
            >
              <view
                class="todo-check"
                :class="{ checked: todo.completed }"
                @tap="store.toggleCourseTodo(selectedCourse.id, todo.id)"
              >
                <text v-if="todo.completed">✓</text>
              </view>
              <text
                class="todo-text"
                :class="{ done: todo.completed }"
                @tap="store.toggleCourseTodo(selectedCourse.id, todo.id)"
              >
                {{ todo.title }}
              </text>
              <text class="todo-del" @tap="store.deleteCourseTodo(selectedCourse.id, todo.id)">
                ×
              </text>
            </view>
          </view>

          <!-- Calendar Action -->
          <view class="detail-footer-btns">
            <view class="btn-secondary" @tap="syncSelectedToPhoneCalendar">
              📅 写入手机系统日历
            </view>
            <view class="btn-primary-sm" @tap="activeCluster = null">完成</view>
          </view>
        </view>
      </view>
    </view>

    <!-- ============ One-Click Sync & Smart Diff Modal ============ -->
    <view v-if="showSyncModal" class="modal-mask" @tap="closeSyncModal">
      <view class="bottom-sheet sync-sheet" @tap.stop>
        <view class="sheet-handle" />
        <view class="sync-head">
          <text class="sync-title">🔄 一键更新教务课表</text>
          <text class="sync-close" @tap="closeSyncModal">关闭</text>
        </view>

        <!-- Step A: Choose Sync Action if no pending diff yet -->
        <view v-if="!store.pendingSync" class="sync-launch-panel">
          <view class="bound-school-card">
            <text class="bs-label">当前已绑定学校</text>
            <text class="bs-name">{{ boundSchoolLabel }}</text>
            <text class="bs-meta">
              适配器：{{ boundSystemLabel }} · 上次同步：{{ lastSyncText }}
            </text>
          </view>

          <view class="sync-option-btn primary" @tap="runQuickAcademicSync">
            <view class="opt-main">
              <text class="opt-title">⚡ 立即一键检测教务最新课表</text>
              <text class="opt-desc">
                智能比对教室调整 / 调停课 / 新增课程，100% 保留您的笔记与自定义配色
              </text>
            </view>
            <text class="opt-arrow">→</text>
          </view>

          <view class="sync-option-btn" @tap="goWebViewOrImport">
            <view class="opt-main">
              <text class="opt-title">🌐 打开学校教务网直连同步 / 切换学校</text>
              <text class="opt-desc">
                支持全国高校正方/强智/树维/金智/青果/URP 及中小学表格导入
              </text>
            </view>
            <text class="opt-arrow">→</text>
          </view>

          <view class="sync-note-box">
            <text class="sync-note-text">
              安全承诺：教务会话仅在本地加密使用；遇到图形验证码或二次认证时自动弹出交互窗口由您本人完成验证，绝不上传密码。
            </text>
          </view>
        </view>

        <!-- Step B: Smart Diff Preview & Lossless Merge Confirmation -->
        <scroll-view v-else scroll-y class="diff-scroll">
          <view class="diff-banner">
            <text class="diff-banner-title">{{ store.pendingSync.message }}</text>
            <view class="diff-counts">
              <text class="cnt added">新增 {{ store.pendingSync.diff.added.length }}</text>
              <text class="cnt modified">变更 {{ store.pendingSync.diff.modified.length }}</text>
              <text class="cnt removed">停课 {{ store.pendingSync.diff.removed.length }}</text>
              <text class="cnt kept">未变 {{ store.pendingSync.diff.unchangedCount }}</text>
            </view>
          </view>

          <!-- Lossless Protection Shield -->
          <view class="shield-box">
            <text class="shield-text">
              🛡️ 无损保护已开启：保留 {{ store.pendingSync.diff.preservedNotesCount }} 门课程的个人笔记/作业，以及 {{ store.pendingSync.diff.preservedManualCoursesCount }} 门手动添加课程。
            </text>
          </view>

          <view v-if="!store.pendingSync.diff.hasChanges" class="no-diff-box">
            <text class="no-diff-text">🎉 您的课表与教务系统完全一致，暂无排课变动！</text>
          </view>

          <!-- Modified Courses -->
          <view v-if="store.pendingSync.diff.modified.length > 0" class="diff-group">
            <text class="diff-group-title amber">📝 排课变更 ({{ store.pendingSync.diff.modified.length }})</text>
            <view
              v-for="item in store.pendingSync.diff.modified"
              :key="item.fingerprint"
              class="diff-item modified"
            >
              <text class="di-name">{{ item.courseName }}</text>
              <view v-for="ch in item.changes" :key="ch.field" class="di-change-row">
                <text class="di-field">{{ ch.label }}：</text>
                <text class="di-before">{{ ch.before }}</text>
                <text class="di-arrow">→</text>
                <text class="di-after">{{ ch.after }}</text>
              </view>
              <text v-if="item.preservedCustomFields" class="di-shield">
                ✓ 已保留您的个人备注/配色/作业
              </text>
            </view>
          </view>

          <!-- Added Courses -->
          <view v-if="store.pendingSync.diff.added.length > 0" class="diff-group">
            <text class="diff-group-title green">✨ 新增课程 ({{ store.pendingSync.diff.added.length }})</text>
            <view
              v-for="item in store.pendingSync.diff.added"
              :key="item.fingerprint"
              class="diff-item added"
            >
              <text class="di-name">{{ item.courseName }}</text>
              <text class="di-summary">{{ item.summary }}</text>
            </view>
          </view>

          <!-- Removed Courses -->
          <view v-if="store.pendingSync.diff.removed.length > 0" class="diff-group">
            <text class="diff-group-title red">⚠️ 教务停课/移除 ({{ store.pendingSync.diff.removed.length }})</text>
            <view
              v-for="item in store.pendingSync.diff.removed"
              :key="item.fingerprint"
              class="diff-item removed"
            >
              <text class="di-name">{{ item.courseName }}</text>
              <text class="di-summary">{{ item.summary }}</text>
            </view>
          </view>

          <!-- Merge Policy Switches -->
          <view class="merge-switches">
            <view class="switch-row">
              <text class="sw-label">保留我手动添加的课程</text>
              <switch
                :checked="mergePreserveManual"
                color="#3B7BFF"
                @change="onTogglePreserveManual"
              />
            </view>
            <view class="switch-row">
              <text class="sw-label">同步移除教务已停课的课程</text>
              <switch
                :checked="mergeApplyRemoved"
                color="#3B7BFF"
                @change="onToggleApplyRemoved"
              />
            </view>
          </view>

          <view class="diff-footer">
            <view class="btn-secondary" @tap="store.clearPendingSync()">取消</view>
            <view class="btn-primary" @tap="confirmCommitSync">确认无损更新课表</view>
          </view>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShareAppMessage } from '@dcloudio/uni-app';
import {
  buildWeeklyGrid,
  COLOR_PALETTES,
  formatWeeks,
  getActiveTimeSlots,
  getDatesForWeek,
  getScheduleStats,
  SYSTEM_TYPE_LABELS,
  type GridCourseCard,
  type GridSlotCluster,
} from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { addClassToNativeCalendar, getNextOccurrenceDateForSession } from '../../utils/platform';

const store = useAppStore();
const showWeekBar = ref(false);
const showSyncModal = ref(false);
const activeCluster = ref<GridSlotCluster | null>(null);
const selectedCard = ref<GridCourseCard | null>(null);
const newTodoTitle = ref('');
const mergePreserveManual = ref(true);
const mergeApplyRemoved = ref(true);

const rowHeightRpx = 112;
const weekdayNames = ['', '一', '二', '三', '四', '五', '六', '日'];
const leadTimeOptions = [
  { label: '跟随全局', value: null as number | null },
  { label: '提前5分', value: 5 },
  { label: '提前10分', value: 10 },
  { label: '提前15分', value: 15 },
  { label: '提前20分', value: 20 },
  { label: '提前30分', value: 30 },
];

const theme = computed(() => store.preferences.theme);
const scheduleName = computed(() => store.currentSchedule?.name || '轻课表');
const activePaletteColors = computed(
  () => COLOR_PALETTES[theme.value.paletteId]?.colors || COLOR_PALETTES.morandi.colors
);
const fontSizeClass = computed(() => `fs-${theme.value.fontSize}`);

const isViewingCurrentWeek = computed(
  () => store.selectedWeek === store.currentSemesterWeekInfo.clampedWeek
);

const totalWeeksList = computed(() => {
  const n = store.currentSchedule?.totalWeeks || 18;
  return Array.from({ length: n }, (_, i) => i + 1);
});

const activeSlots = computed(() => {
  const sch = store.currentSchedule;
  return sch ? getActiveTimeSlots(sch) : [];
});

const gridTotalHeight = computed(() => Math.max(10, activeSlots.value.length) * rowHeightRpx + 20);

const weekDates = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return [];
  return getDatesForWeek(sch.semesterStartDate, store.selectedWeek);
});

const visibleWeekDates = computed(() =>
  theme.value.showWeekend ? weekDates.value : weekDates.value.slice(0, 5)
);

const dayColWidthPct = computed(() => `${(100 / Math.max(1, visibleWeekDates.value.length)).toFixed(4)}%`);

const headerMonth = computed(() => weekDates.value[0]?.month || new Date().getMonth() + 1);
const currentMonthLabel = computed(() => {
  const dt = new Date();
  return `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日`;
});

const boundSchoolLabel = computed(
  () => store.currentSchedule?.schoolBinding?.schoolName || '未绑定学校 · 点击绑定全国任意教务系统'
);

const boundSystemLabel = computed(() => {
  const st = store.currentSchedule?.schoolBinding?.systemType;
  return st ? SYSTEM_TYPE_LABELS[st] : '自动识别';
});

const lastSyncText = computed(() => {
  const ts = store.currentSchedule?.schoolBinding?.lastSyncedAt;
  if (!ts) return '点击一键同步';
  const dt = new Date(ts);
  return `${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(
    dt.getHours()
  ).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')} 已同步`;
});

const weeklyClusters = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return [];
  return buildWeeklyGrid(sch.courses, store.selectedWeek, {
    showNonCurrentWeek: theme.value.showNonCurrentWeek,
    paletteId: theme.value.paletteId,
  });
});

const clustersByDay = computed(() => {
  const map: Record<number, GridSlotCluster[]> = {};
  for (const c of weeklyClusters.value) {
    if (!map[c.dayOfWeek]) map[c.dayOfWeek] = [];
    map[c.dayOfWeek].push(c);
  }
  return map;
});

const weekStats = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return { totalCourses: 0, totalCredits: 0, thisWeekSessions: 0, pendingTodos: 0 };
  return getScheduleStats(sch, store.selectedWeek);
});

const activeClusterCards = computed(() => {
  if (!activeCluster.value) return [];
  return [activeCluster.value.primary, ...activeCluster.value.conflicts];
});

const selectedCourse = computed(() => {
  const cid = selectedCard.value?.courseId;
  if (!cid || !store.currentSchedule) return null;
  return store.currentSchedule.courses.find((c) => c.id === cid) || null;
});

function getClusterBoxStyle(cluster: GridSlotCluster) {
  const top = (cluster.startSection - 1) * rowHeightRpx + 4;
  const span = Math.max(1, cluster.endSection - cluster.startSection + 1);
  const height = span * rowHeightRpx - 8;
  return {
    top: `${top}rpx`,
    height: `${height}rpx`,
  };
}

function getCardVisualStyle(card: GridCourseCard) {
  const radius = `${theme.value.cardRadius}px`;
  if (!card.isCurrentWeek) {
    return {
      borderRadius: radius,
      opacity: '0.68',
    };
  }
  return {
    backgroundColor: card.color,
    borderRadius: radius,
    opacity: String(theme.value.cardOpacity),
  };
}

function selectWeek(w: number) {
  store.setSelectedWeek(w);
  showWeekBar.value = false;
}

// Swipe left/right to switch week
let touchStartX = 0;
let touchStartY = 0;
function onGridTouchStart(e: { touches?: Array<{ clientX: number; clientY: number }> }) {
  const t = e.touches?.[0];
  if (!t) return;
  touchStartX = t.clientX;
  touchStartY = t.clientY;
}
function onGridTouchEnd(e: { changedTouches?: Array<{ clientX: number; clientY: number }> }) {
  const t = e.changedTouches?.[0];
  if (!t) return;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (dx < 0) store.setSelectedWeek(store.selectedWeek + 1);
    else store.setSelectedWeek(store.selectedWeek - 1);
  }
}

function openClusterDetail(cluster: GridSlotCluster) {
  activeCluster.value = cluster;
  selectedCard.value = cluster.primary;
  newTodoTitle.value = '';
}

function selectConflictCard(card: GridCourseCard) {
  selectedCard.value = card;
}

function formatWeeksText(weeks: number[]) {
  return formatWeeks(weeks);
}

function setCourseColor(courseId: string, color: string) {
  store.updateCoursePersonalFields(courseId, { customColor: color });
  if (selectedCard.value && selectedCard.value.courseId === courseId) {
    selectedCard.value = { ...selectedCard.value, color };
  }
  uni.showToast({ title: '已保存课程配色', icon: 'none' });
}

function setCourseReminder(courseId: string, minutes: number | null) {
  store.updateCoursePersonalFields(courseId, { customReminderMinutes: minutes });
  uni.showToast({
    title: minutes === null ? '已恢复跟随全局提醒' : `已设为课前 ${minutes} 分钟提醒`,
    icon: 'none',
  });
}

function onNoteBlur(courseId: string, e: unknown) {
  const val = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail?.value
    ?? (e as { target?: { value?: string } })?.target?.value
    ?? '';
  store.updateCoursePersonalFields(courseId, { customNote: String(val) });
}

function addTodoForSelected() {
  if (!selectedCourse.value || !newTodoTitle.value.trim()) return;
  store.addCourseTodo(selectedCourse.value.id, newTodoTitle.value);
  newTodoTitle.value = '';
}

function syncSelectedToPhoneCalendar() {
  const sch = store.currentSchedule;
  const crs = selectedCourse.value;
  if (!sch || !crs || crs.sessions.length === 0) return;
  const firstSes = crs.sessions[0];
  const next = getNextOccurrenceDateForSession(sch, firstSes.dayOfWeek, firstSes.weeks);
  if (!next) return;
  const slots = getActiveTimeSlots(sch);
  const sSlot = slots.find((s) => s.section === firstSes.startSection);
  const eSlot = slots.find((s) => s.section === firstSes.endSection);

  addClassToNativeCalendar({
    title: crs.customNickname || crs.name,
    location: firstSes.room || '待定教室',
    description: `教师：${firstSes.teacher || '未知'} | ${crs.customNote || '轻课表同步'}`,
    dateStr: next.dateStr,
    startTime: sSlot?.startTime || next.startTime,
    endTime: eSlot?.endTime || next.endTime,
    leadMinutes: crs.customReminderMinutes ?? store.preferences.reminder.defaultLeadMinutes,
  });
}

function goAddCourse() {
  uni.navigateTo({ url: '/pages/course-edit/index' });
}

function goEditCourse(courseId: string) {
  activeCluster.value = null;
  uni.navigateTo({ url: `/pages/course-edit/index?courseId=${courseId}` });
}

function confirmDeleteCourse(courseId: string) {
  uni.showModal({
    title: '删除课程',
    content: '确定要从当前课表删除该课程及其随堂作业吗？',
    confirmColor: '#E11D48',
    success: (res) => {
      if (res.confirm) {
        store.deleteCourse(courseId);
        activeCluster.value = null;
        uni.showToast({ title: '已删除', icon: 'success' });
      }
    },
  });
}

// === One-Click Sync Modal ===
function openOneClickSyncModal() {
  showSyncModal.value = true;
}

function closeSyncModal() {
  showSyncModal.value = false;
  store.clearPendingSync();
}

async function runQuickAcademicSync() {
  try {
    await store.previewOneClickSync({ mode: 'simulate-update' });
  } catch (err) {
    uni.showToast({
      title: err instanceof Error ? err.message : '同步失败',
      icon: 'none',
    });
  }
}

function goWebViewOrImport() {
  showSyncModal.value = false;
  // #ifdef APP-PLUS
  const binding = store.currentSchedule?.schoolBinding;
  if (binding?.portalUrl) {
    uni.navigateTo({
      url: `/pages/webview-sync/index?url=${encodeURIComponent(binding.portalUrl)}&system=${binding.systemType}&school=${encodeURIComponent(binding.schoolName)}`,
    });
    return;
  }
  // #endif
  uni.switchTab({ url: '/pages/import/index' });
}

function onTogglePreserveManual(e: unknown) {
  const detail = (e as { detail?: { value?: boolean } })?.detail;
  mergePreserveManual.value = Boolean(detail?.value);
}

function onToggleApplyRemoved(e: unknown) {
  const detail = (e as { detail?: { value?: boolean } })?.detail;
  mergeApplyRemoved.value = Boolean(detail?.value);
}

async function confirmCommitSync() {
  try {
    const diff = await store.commitPendingSync({
      applyAdded: true,
      applyModified: true,
      applyRemoved: mergeApplyRemoved.value,
      preserveManualCourses: mergePreserveManual.value,
    });
    showSyncModal.value = false;
    uni.showToast({
      title: diff.hasChanges
        ? `同步成功：+${diff.added.length} 变${diff.modified.length}`
        : '课表已是最新',
      icon: 'success',
      duration: 2400,
    });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '合并失败', icon: 'none' });
  }
}

// WeChat Mini Program Native Share Card
onShareAppMessage(() => ({
  title: `我正在用轻课表看「${scheduleName.value}」，点击一起同步课表！`,
  path: '/pages/index/index',
}));
</script>

<style lang="scss" scoped>
.page-root {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #f5f7fb;
  position: relative;
  overflow: hidden;

  &.is-dark {
    background: #0f172a;
    color: #f1f5f9;

    .top-header {
      background: rgba(15, 23, 42, 0.92);
      border-bottom-color: #1e293b;
    }
    .week-title,
    .day-name,
    .sec-num,
    .detail-name,
    .sync-title {
      color: #f8fafc;
    }
    .school-strip {
      background: #1e293b;
    }
    .bottom-sheet {
      background: #1e293b;
      color: #f1f5f9;
    }
    .info-card,
    .bound-school-card,
    .sync-option-btn {
      background: #0f172a;
      border-color: #334155;
    }
    .note-input,
    .todo-input {
      background: #0f172a;
      color: #f8fafc;
      border-color: #334155;
    }
  }
}

.wallpaper-img {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
}

.wallpaper-mask {
  position: fixed;
  inset: 0;
  background: rgba(255, 255, 255, 0.35);
  z-index: 0;
}

.top-header {
  position: relative;
  z-index: 10;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(12px);
  padding-top: calc(var(--status-bar-height) + 14rpx);
  border-bottom: 1rpx solid #e6ecf5;
}

.header-row-1 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6rpx 24rpx 10rpx;
}

.title-block {
  display: flex;
  flex-direction: column;
}

.week-line {
  display: flex;
  align-items: center;
  gap: 10rpx;
}

.week-title {
  font-size: 38rpx;
  font-weight: 700;
  color: #0f172a;
}

.badge-current {
  font-size: 20rpx;
  padding: 4rpx 12rpx;
  border-radius: 999rpx;
  background: #eef4ff;
  color: #3b7bff;
  font-weight: 600;
}

.badge-back {
  font-size: 20rpx;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
  background: #3b7bff;
  color: #ffffff;
  font-weight: 600;
}

.caret {
  font-size: 22rpx;
  color: #64748b;
}

.sub-info {
  font-size: 22rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.btn-oneclick {
  display: flex;
  align-items: center;
  gap: 6rpx;
  padding: 12rpx 22rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #5c5cff 100%);
  color: #ffffff;
  box-shadow: 0 6rpx 16rpx rgba(59, 123, 255, 0.28);
}

.sync-icon {
  font-size: 28rpx;
  font-weight: 700;
}

.sync-text {
  font-size: 24rpx;
  font-weight: 600;
}

.btn-add {
  width: 62rpx;
  height: 62rpx;
  border-radius: 50%;
  background: #eef4ff;
  color: #3b7bff;
  display: flex;
  align-items: center;
  justify-content: center;
}

.add-icon {
  font-size: 40rpx;
  line-height: 1;
  font-weight: 500;
}

.school-strip {
  margin: 0 24rpx 10rpx;
  padding: 10rpx 18rpx;
  border-radius: 14rpx;
  background: #f1f5fb;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.school-strip-left {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex: 1;
  overflow: hidden;
}

.dot-live {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #22c55e;
  flex-shrink: 0;
}

.school-strip-text {
  font-size: 22rpx;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.school-strip-right {
  font-size: 20rpx;
  color: #3b7bff;
  flex-shrink: 0;
  margin-left: 12rpx;
}

.week-drawer {
  padding: 10rpx 20rpx 14rpx;
  border-top: 1rpx solid #eef2f7;
}

.week-scroll {
  width: 100%;
  white-space: nowrap;
}

.week-pills {
  display: inline-flex;
  gap: 12rpx;
}

.week-pill {
  padding: 10rpx 22rpx;
  border-radius: 14rpx;
  background: #f1f5f9;
  color: #475569;
  font-size: 24rpx;

  &.todayWeek {
    border: 2rpx solid #3b7bff;
  }
  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 600;
  }
}

.schedule-switcher {
  display: flex;
  align-items: center;
  margin-top: 14rpx;
}

.switcher-label {
  font-size: 22rpx;
  color: #64748b;
  flex-shrink: 0;
}

.switcher-scroll {
  flex: 1;
  white-space: nowrap;
}

.switcher-items {
  display: inline-flex;
  gap: 10rpx;
}

.switcher-chip {
  padding: 8rpx 18rpx;
  border-radius: 999rpx;
  background: #f1f5f9;
  font-size: 22rpx;
  color: #334155;

  &.active {
    background: #eef4ff;
    color: #3b7bff;
    font-weight: 600;
  }
}

.weekday-header {
  display: flex;
  align-items: center;
  padding: 8rpx 8rpx 10rpx 0;
}

.month-cell {
  width: 82rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.month-num {
  font-size: 28rpx;
  font-weight: 700;
  color: #3b7bff;
}

.month-unit {
  font-size: 18rpx;
  color: #64748b;
}

.days-row {
  flex: 1;
  display: flex;
}

.day-col-head {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6rpx 0;
  border-radius: 14rpx;

  &.is-today {
    background: #3b7bff;
    .day-name,
    .day-date {
      color: #ffffff;
      font-weight: 700;
    }
  }
}

.day-name {
  font-size: 24rpx;
  font-weight: 600;
  color: #1e293b;
}

.day-date {
  font-size: 20rpx;
  color: #64748b;
  margin-top: 2rpx;
}

.grid-scroll {
  flex: 1;
  position: relative;
  z-index: 5;
}

.grid-body {
  display: flex;
  position: relative;
  padding-right: 8rpx;
}

.time-rail {
  width: 82rpx;
  flex-shrink: 0;
}

.time-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-bottom: 1rpx dashed rgba(148, 163, 184, 0.25);
}

.sec-num {
  font-size: 24rpx;
  font-weight: 700;
  color: #334155;
}

.sec-time {
  font-size: 17rpx;
  color: #64748b;
  line-height: 1.25;

  &.muted {
    color: #94a3b8;
  }
}

.columns-canvas {
  flex: 1;
  display: flex;
  position: relative;
}

.grid-hline {
  position: absolute;
  left: 0;
  right: 0;
  height: 1rpx;
  border-top: 1rpx dashed rgba(148, 163, 184, 0.24);
  pointer-events: none;
}

.day-column {
  position: relative;
  height: 100%;
}

.course-card-wrap {
  position: absolute;
  left: 4rpx;
  right: 4rpx;
  z-index: 2;
}

.course-card {
  width: 100%;
  height: 100%;
  padding: 8rpx 8rpx;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #ffffff;
  box-shadow: 0 4rpx 12rpx rgba(15, 23, 42, 0.1);

  &.non-current {
    background: rgba(203, 213, 225, 0.55) !important;
    color: #475569;
    border: 2rpx dashed #94a3b8;
    box-shadow: none;
  }

  &.has-conflict {
    border: 3rpx solid #facc15;
  }
}

.card-top-badges {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4rpx;
  margin-bottom: 2rpx;
}

.tag-nonweek {
  font-size: 16rpx;
  background: rgba(71, 85, 105, 0.18);
  padding: 2rpx 6rpx;
  border-radius: 6rpx;
}

.tag-conflict {
  font-size: 16rpx;
  background: #facc15;
  color: #713f12;
  font-weight: 700;
  padding: 2rpx 6rpx;
  border-radius: 6rpx;
}

.todo-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #fde047;
  margin-left: auto;
}

.card-title {
  font-weight: 700;
  line-height: 1.25;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;

  &.fs-sm {
    font-size: 20rpx;
  }
  &.fs-md {
    font-size: 22rpx;
  }
  &.fs-lg {
    font-size: 25rpx;
  }
}

.card-room {
  font-size: 19rpx;
  opacity: 0.94;
  margin-top: 4rpx;
  line-height: 1.2;
}

.card-teacher {
  font-size: 18rpx;
  opacity: 0.82;
  margin-top: 2rpx;
}

.week-footer-bar {
  padding: 24rpx 24rpx 48rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
}

.footer-stat {
  font-size: 22rpx;
  color: #64748b;
}

.footer-tip {
  font-size: 20rpx;
  color: #94a3b8;
}

/* ============ Modals & Bottom Sheets ============ */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.52);
  z-index: 100;
  display: flex;
  align-items: flex-end;
}

.bottom-sheet {
  width: 100%;
  max-height: 84vh;
  background: #ffffff;
  border-radius: 32rpx 32rpx 0 0;
  padding: 16rpx 28rpx 40rpx;
  overflow-y: auto;
}

.sheet-handle {
  width: 72rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: #cbd5e1;
  margin: 0 auto 20rpx;
}

.conflict-tabs {
  display: flex;
  gap: 12rpx;
  margin-bottom: 18rpx;
  flex-wrap: wrap;
}

.conflict-tab {
  padding: 10rpx 18rpx;
  border-radius: 14rpx;
  background: #f1f5f9;
  font-size: 24rpx;
  display: flex;
  align-items: center;
  gap: 8rpx;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 600;
  }
}

.mini-tag {
  font-size: 18rpx;
  opacity: 0.85;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 18rpx;
}

.detail-color-bar {
  width: 12rpx;
  height: 76rpx;
  border-radius: 999rpx;
}

.detail-title-col {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.detail-name {
  font-size: 34rpx;
  font-weight: 700;
  color: #0f172a;
}

.detail-meta {
  font-size: 22rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.detail-actions-mini {
  display: flex;
  gap: 18rpx;
}

.link-btn {
  font-size: 26rpx;
  color: #3b7bff;
  font-weight: 600;

  &.danger {
    color: #e11d48;
  }
}

.info-card {
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  border-radius: 18rpx;
  padding: 16rpx 20rpx;
  margin-bottom: 20rpx;
}

.session-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  padding: 8rpx 0;
  font-size: 24rpx;
  color: #334155;
  border-bottom: 1rpx dashed #e2e8f0;

  &:last-child {
    border-bottom: none;
  }
}

.ses-time {
  font-weight: 700;
  color: #0f172a;
}

.ses-weeks {
  color: #3b7bff;
}

.section-row-block {
  margin-bottom: 20rpx;
}

.block-label {
  display: block;
  font-size: 24rpx;
  font-weight: 600;
  color: #475569;
  margin-bottom: 10rpx;
}

.color-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
}

.swatch {
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  border: 4rpx solid transparent;

  &.selected {
    border-color: #0f172a;
    transform: scale(1.1);
  }
}

.lead-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
}

.lead-chip {
  padding: 10rpx 18rpx;
  border-radius: 12rpx;
  background: #f1f5f9;
  font-size: 22rpx;
  color: #475569;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 600;
  }
}

.note-input {
  width: 100%;
  height: 120rpx;
  padding: 14rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 25rpx;
}

.todo-add-row {
  display: flex;
  gap: 12rpx;
  margin-bottom: 12rpx;
}

.todo-input {
  flex: 1;
  height: 70rpx;
  padding: 0 18rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 24rpx;
}

.todo-add-btn {
  padding: 0 24rpx;
  height: 70rpx;
  line-height: 70rpx;
  border-radius: 14rpx;
  background: #3b7bff;
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 600;
}

.todo-item {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 10rpx 4rpx;
}

.todo-check {
  width: 36rpx;
  height: 36rpx;
  border-radius: 10rpx;
  border: 2rpx solid #94a3b8;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22rpx;
  color: #ffffff;

  &.checked {
    background: #16a34a;
    border-color: #16a34a;
  }
}

.todo-text {
  flex: 1;
  font-size: 25rpx;

  &.done {
    text-decoration: line-through;
    color: #94a3b8;
  }
}

.todo-del {
  font-size: 32rpx;
  color: #94a3b8;
  padding: 0 10rpx;
}

.detail-footer-btns,
.diff-footer {
  display: flex;
  gap: 16rpx;
  margin-top: 20rpx;
}

.btn-secondary {
  flex: 1;
  text-align: center;
  padding: 20rpx;
  border-radius: 16rpx;
  background: #f1f5f9;
  color: #334155;
  font-size: 26rpx;
  font-weight: 600;
}

.btn-primary,
.btn-primary-sm {
  flex: 1;
  text-align: center;
  padding: 20rpx;
  border-radius: 16rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #5c5cff 100%);
  color: #ffffff;
  font-size: 26rpx;
  font-weight: 600;
}

/* ============ Sync Modal ============ */
.sync-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18rpx;
}

.sync-title {
  font-size: 32rpx;
  font-weight: 700;
}

.sync-close {
  font-size: 26rpx;
  color: #64748b;
}

.bound-school-card {
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  border-radius: 18rpx;
  padding: 18rpx 22rpx;
  margin-bottom: 18rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.bs-label {
  font-size: 20rpx;
  color: #64748b;
}

.bs-name {
  font-size: 30rpx;
  font-weight: 700;
  color: #0f172a;
}

.bs-meta {
  font-size: 22rpx;
  color: #3b7bff;
}

.sync-option-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22rpx 24rpx;
  border-radius: 20rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  margin-bottom: 16rpx;

  &.primary {
    background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
    border-color: transparent;
    color: #ffffff;
    .opt-desc {
      color: rgba(255, 255, 255, 0.88);
    }
  }
}

.opt-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.opt-title {
  font-size: 28rpx;
  font-weight: 700;
}

.opt-desc {
  font-size: 22rpx;
  color: #64748b;
}

.opt-arrow {
  font-size: 34rpx;
  margin-left: 16rpx;
}

.sync-note-box {
  padding: 14rpx 18rpx;
  border-radius: 14rpx;
  background: #eff6ff;
}

.sync-note-text {
  font-size: 21rpx;
  color: #1e40af;
  line-height: 1.5;
}

.diff-scroll {
  max-height: 66vh;
}

.diff-banner {
  background: #f8fafc;
  border-radius: 18rpx;
  padding: 18rpx;
  margin-bottom: 14rpx;
}

.diff-banner-title {
  display: block;
  font-size: 25rpx;
  font-weight: 600;
  color: #1e293b;
  margin-bottom: 12rpx;
}

.diff-counts {
  display: flex;
  gap: 12rpx;
  flex-wrap: wrap;
}

.cnt {
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  font-weight: 600;

  &.added {
    background: #dcfce7;
    color: #15803d;
  }
  &.modified {
    background: #fef3c7;
    color: #b45309;
  }
  &.removed {
    background: #ffe4e6;
    color: #be123c;
  }
  &.kept {
    background: #e2e8f0;
    color: #475569;
  }
}

.shield-box {
  padding: 14rpx 18rpx;
  border-radius: 14rpx;
  background: #ecfdf5;
  border: 1rpx solid #a7f3d0;
  margin-bottom: 16rpx;
}

.shield-text {
  font-size: 22rpx;
  color: #065f46;
}

.no-diff-box {
  padding: 36rpx 20rpx;
  text-align: center;
}

.no-diff-text {
  font-size: 28rpx;
  color: #16a34a;
  font-weight: 600;
}

.diff-group {
  margin-bottom: 16rpx;
}

.diff-group-title {
  display: block;
  font-size: 24rpx;
  font-weight: 700;
  margin-bottom: 8rpx;

  &.amber {
    color: #d97706;
  }
  &.green {
    color: #16a34a;
  }
  &.red {
    color: #e11d48;
  }
}

.diff-item {
  padding: 14rpx 18rpx;
  border-radius: 14rpx;
  margin-bottom: 10rpx;
  border-left: 8rpx solid;

  &.modified {
    background: #fffbeb;
    border-left-color: #f59e0b;
  }
  &.added {
    background: #f0fdf4;
    border-left-color: #22c55e;
  }
  &.removed {
    background: #fff1f2;
    border-left-color: #f43f5e;
  }
}

.di-name {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
  color: #0f172a;
}

.di-summary {
  display: block;
  font-size: 22rpx;
  color: #475569;
  margin-top: 4rpx;
}

.di-change-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6rpx;
  font-size: 22rpx;
  margin-top: 6rpx;
}

.di-field {
  font-weight: 600;
  color: #92400e;
}

.di-before {
  text-decoration: line-through;
  color: #94a3b8;
}

.di-arrow {
  color: #f59e0b;
  font-weight: 700;
}

.di-after {
  color: #b45309;
  font-weight: 700;
}

.di-shield {
  display: block;
  font-size: 20rpx;
  color: #059669;
  margin-top: 6rpx;
}

.merge-switches {
  background: #f8fafc;
  border-radius: 16rpx;
  padding: 8rpx 18rpx;
  margin-top: 8rpx;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 0;
}

.sw-label {
  font-size: 24rpx;
  color: #334155;
}
</style>
