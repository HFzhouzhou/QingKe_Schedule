<template>
  <view class="apple-page" :class="{ 'is-dark': theme.darkMode }">
    <!-- Optional Custom Wallpaper -->
    <image
      v-if="theme.backgroundImage"
      class="wallpaper-bg"
      :src="theme.backgroundImage"
      mode="aspectFill"
      :style="{ filter: theme.backgroundBlur ? `blur(${theme.backgroundBlur}px)` : 'none' }"
    />
    <view v-if="theme.backgroundImage" class="wallpaper-scrim" />

    <!-- Top Minimal Apple Bar -->
    <view class="nav-bar">
      <view class="nav-left">
        <text class="nav-date">{{ live.dateText }}</text>
        <text class="nav-week">{{ live.weekLabel }} · {{ scheduleName }}</text>
      </view>
      <view class="nav-actions">
        <view class="glass-pill sync-pill" @tap="openQuickSync">
          <text class="pill-icon">⟳</text>
          <text class="pill-label">同步</text>
        </view>
        <view class="glass-circle" @tap="goAddCourse">
          <text class="plus-glyph">+</text>
        </view>
      </view>
    </view>

    <!-- Main Native Scrollable Content (Fixes bottom clipping across H5/MP/App!) -->
    <view class="main-body">
      <!-- ============ BIG-SCREEN APPLE LIVE HERO CARD ============ -->
      <view class="hero-wrap">
        <view class="live-hero" :class="`mode-${live.mode}`">
          <!-- Row 1: Giant Live Clock + Live Status Pill -->
          <view class="hero-clock-row">
            <view class="clock-group">
              <text class="clock-hm">{{ live.nowTimeText }}</text>
              <text class="clock-sec">:{{ live.nowSecondsText }}</text>
            </view>

            <view v-if="live.mode === 'in-class'" class="status-pill ongoing" :class="{ 'exam-pill': live.activeClass?.isExam }">
              <view class="pulse-dot" />
              <text class="status-pill-text">
                {{ live.activeClass?.isExam ? '考试中' : '上课中' }} · 剩 {{ live.activeClass?.remainingMinutes }} 分钟
              </text>
            </view>
            <view v-else-if="live.mode === 'upcoming'" class="status-pill upcoming" :class="{ 'exam-pill': live.nextClass?.isExam }">
              <view class="blue-dot" />
              <text class="status-pill-text">
                {{ formatCountdown(live.nextClass?.remainingMinutes || 0) }}后{{ live.nextClass?.isExam ? '开考' : '上课' }}
              </text>
            </view>
            <view v-else-if="live.mode === 'done-today'" class="status-pill done">
              <text class="status-pill-text">今日已结课</text>
            </view>
            <view v-else class="status-pill rest">
              <text class="status-pill-text">{{ live.mode === 'no-class-today' ? '今日无课' : live.weekLabel }}</text>
            </view>
          </view>

          <!-- Row 2: Active / Next Class Big Display -->
          <view v-if="live.mode === 'in-class' && live.activeClass" class="hero-focus">
            <text class="hero-kicker">正在进行 · 第{{ live.activeClass.startSection }}-{{ live.activeClass.endSection }}节</text>
            <text class="hero-course">{{ live.activeClass.displayName }}</text>
            <view class="hero-meta-row">
              <view class="meta-chip accent">
                <text>📍 {{ live.activeClass.room }}</text>
              </view>
              <view class="meta-chip">
                <text>{{ live.activeClass.startTime }} – {{ live.activeClass.endTime }}</text>
              </view>
              <view v-if="live.activeClass.teacher" class="meta-chip">
                <text>{{ live.activeClass.teacher }}</text>
              </view>
            </view>

            <!-- Smooth Animated Progress Bar -->
            <view class="progress-wrap">
              <view class="progress-track">
                <view
                  class="progress-fill"
                  :style="{
                    width: live.activeClass.progressPct + '%',
                    backgroundColor: live.activeClass.color,
                  }"
                />
              </view>
              <view class="progress-labels">
                <text>{{ live.activeClass.startTime }}</text>
                <text class="prog-pct">已进行 {{ live.activeClass.progressPct }}%</text>
                <text>{{ live.activeClass.endTime }}</text>
              </view>
            </view>

            <view v-if="live.nextClass" class="hero-next-line">
              <text class="next-tag">下一节</text>
              <text class="next-text">
                {{ live.nextClass.startTime }} {{ live.nextClass.displayName }} · {{ live.nextClass.room }}
              </text>
            </view>
          </view>

          <view v-else-if="live.mode === 'upcoming' && live.nextClass" class="hero-focus">
            <text class="hero-kicker">下一节课 · 第{{ live.nextClass.startSection }}-{{ live.nextClass.endSection }}节</text>
            <text class="hero-course">{{ live.nextClass.displayName }}</text>
            <view class="hero-meta-row">
              <view class="meta-chip accent">
                <text>📍 {{ live.nextClass.room }}</text>
              </view>
              <view class="meta-chip">
                <text>{{ live.nextClass.startTime }} – {{ live.nextClass.endTime }}</text>
              </view>
              <view v-if="live.nextClass.teacher" class="meta-chip">
                <text>{{ live.nextClass.teacher }}</text>
              </view>
            </view>
          </view>

          <view v-else class="hero-focus rest-focus">
            <text class="hero-course rest-title">
              {{ live.mode === 'done-today' ? '今天辛苦啦，好好休息' : '享受轻松自由的一天' }}
            </text>
            <text v-if="live.tomorrowFirst" class="hero-rest-sub">
              明日首节 · {{ live.tomorrowFirst.startTime }}《{{ live.tomorrowFirst.courseName }}》@{{ live.tomorrowFirst.room }}
            </text>
            <text v-else class="hero-rest-sub">
              明日暂无排课，可随时在「周课表」查看整周安排
            </text>
          </view>
        </view>
      </view>

      <!-- ============ APPLE MINIMAL FINAL EXAM STRIP ============ -->
      <view class="exam-strip-wrap">
        <view class="exam-strip" @tap="showExamSheet = true">
          <view class="es-left">
            <view class="es-badge">期末考</view>
            <text v-if="nextUpcomingExam" class="es-text">
              {{ examDaysLabel(nextUpcomingExam.examDate) }} · {{ nextUpcomingExam.courseName }}
              {{ nextUpcomingExam.seatNumber ? `(${nextUpcomingExam.seatNumber})` : '' }}
            </text>
            <text v-else class="es-text muted">
              一键同步课表期末考试到课表并开启考前提醒
            </text>
          </view>
          <view class="es-right">
            <text v-if="store.exams.length > 0" class="es-count">{{ store.exams.length }}场</text>
            <text class="es-chevron">›</text>
          </view>
        </view>
      </view>

      <!-- ============ APPLE SEGMENTED CONTROL (今日 / 周课表) ============ -->
      <view class="seg-container">
        <view class="apple-segmented">
          <view
            class="seg-thumb"
            :style="{ transform: viewMode === 'today' ? 'translateX(0%)' : 'translateX(100%)' }"
          />
          <view
            class="seg-btn"
            :class="{ active: viewMode === 'today' }"
            @tap="viewMode = 'today'"
          >
            <text>今日焦点 ({{ live.todayClasses.length }})</text>
          </view>
          <view
            class="seg-btn"
            :class="{ active: viewMode === 'week' }"
            @tap="viewMode = 'week'"
          >
            <text>周课表</text>
          </view>
        </view>
      </view>

      <!-- ============ VIEW 1: BIG-SCREEN TODAY TIMELINE ============ -->
      <view v-if="viewMode === 'today'" class="today-section anim-fade-in">
        <view v-if="live.todayClasses.length === 0" class="empty-apple-card">
          <text class="empty-emoji">☀️</text>
          <text class="empty-title">今天没有排课</text>
          <text class="empty-sub">切换到「周课表」查看本周全部课程，或点击右上角「同步」导入学校课表</text>
        </view>

        <view
          v-for="(item, idx) in live.todayClasses"
          :key="item.courseId + '-' + item.sessionId"
          class="today-card anim-card-rise"
          :class="[`state-${item.status}`]"
          :style="{ animationDelay: `${idx * 55}ms` }"
          @tap="item.isExam ? (showExamSheet = true) : openCourseById(item.courseId, item.sessionId)"
        >
          <view class="tc-accent" :style="{ backgroundColor: item.color }" />

          <view class="tc-time-col">
            <text class="tc-start">{{ item.startTime }}</text>
            <text class="tc-end">{{ item.endTime }}</text>
            <text class="tc-sec">{{ item.startSection }}-{{ item.endSection }}节</text>
          </view>

          <view class="tc-main">
            <text class="tc-title">{{ item.displayName }}</text>
            <view class="tc-sub-row">
              <text class="tc-room">📍 {{ item.room }}</text>
              <text v-if="item.teacher" class="tc-teacher">· {{ item.teacher }}</text>
            </view>
            <view v-if="item.status === 'ongoing'" class="tc-mini-bar">
              <view
                class="tc-mini-fill"
                :style="{ width: item.progressPct + '%', backgroundColor: item.color }"
              />
            </view>
          </view>

          <view class="tc-badge-col">
            <view v-if="item.status === 'ongoing'" class="tc-state-pill live">
              <view class="pulse-dot sm" />
              <text>正在上</text>
            </view>
            <view v-else-if="item.status === 'next'" class="tc-state-pill next">
              <text>{{ formatCountdown(item.remainingMinutes) }}后</text>
            </view>
            <view v-else-if="item.status === 'past'" class="tc-state-pill past">
              <text>已结束</text>
            </view>
            <view v-else class="tc-state-pill wait">
              <text>待上课</text>
            </view>
          </view>
        </view>
      </view>

      <!-- ============ VIEW 2: APPLE MINIMAL WEEKLY GRID ============ -->
      <view
        v-else
        class="week-section anim-fade-in"
        @touchstart="onGridTouchStart"
        @touchend="onGridTouchEnd"
      >
        <!-- Clean Week Bar -->
        <view class="week-toolbar">
          <view class="wk-arrow" @tap="switchWeekBy(-1)">‹</view>
          <view class="wk-center" @tap="showWeekPicker = !showWeekPicker">
            <text class="wk-title">第 {{ store.selectedWeek }} 周</text>
            <view v-if="!isViewingCurrentWeek" class="wk-back-pill" @tap.stop="store.jumpToCurrentWeek()">
              回本周
            </view>
            <text v-else class="wk-cur-tag">本周</text>
          </view>
          <view class="wk-arrow" @tap="switchWeekBy(1)">›</view>
        </view>

        <!-- Collapsible Horizontal Week Jumper -->
        <scroll-view v-if="showWeekPicker" scroll-x class="wk-jumper" :show-scrollbar="false">
          <view class="wk-jumper-inner">
            <view
              v-for="w in totalWeeksList"
              :key="w"
              class="wk-chip"
              :class="{ active: w === store.selectedWeek }"
              @tap="jumpWeek(w)"
            >
              <text>{{ w }}周</text>
            </view>
          </view>
        </scroll-view>

        <!-- Minimal Calendar Card -->
        <view class="week-card" :class="weekAnimClass">
          <!-- Weekday Header -->
          <view class="wk-head-row">
            <view class="wk-rail-head">
              <text class="wk-month">{{ headerMonth }}月</text>
            </view>
            <view class="wk-days-head">
              <view
                v-for="d in visibleWeekDates"
                :key="d.dayOfWeek"
                class="wk-day-cell"
                :class="{ today: d.isToday }"
              >
                <text class="wk-d-name">{{ d.weekdayLabel }}</text>
                <view class="wk-d-num-wrap">
                  <text class="wk-d-num">{{ d.day }}</text>
                </view>
              </view>
            </view>
          </view>

          <!-- Timetable Body -->
          <view class="wk-grid-body" :style="{ height: gridTotalHeight + 'rpx' }">
            <view class="wk-time-rail">
              <view
                v-for="slot in activeSlots"
                :key="slot.section"
                class="wk-time-slot"
                :style="{ height: rowHeightRpx + 'rpx' }"
              >
                <text class="wk-sec">{{ slot.section }}</text>
                <text v-if="theme.showTimeRail" class="wk-st">{{ slot.startTime }}</text>
              </view>
            </view>

            <view class="wk-cols">
              <view
                v-for="slot in activeSlots"
                :key="'hl-' + slot.section"
                class="wk-hline"
                :style="{ top: (slot.section - 1) * rowHeightRpx + 'rpx' }"
              />

              <view
                v-for="d in visibleWeekDates"
                :key="'c-' + d.dayOfWeek"
                class="wk-col"
                :style="{ width: dayColWidthPct }"
              >
                <view
                  v-for="cluster in clustersByDay[d.dayOfWeek] || []"
                  :key="cluster.primary.courseId + '-' + cluster.primary.sessionId"
                  class="wk-card-slot"
                  :style="getClusterBoxStyle(cluster)"
                  @tap="openClusterDetail(cluster)"
                >
                  <view
                    class="wk-course-tile"
                    :class="{
                      'is-nonweek': !cluster.primary.isCurrentWeek,
                      'is-ongoing': isClusterOngoing(cluster.primary),
                    }"
                    :style="getTileStyle(cluster.primary)"
                  >
                    <view
                      class="tile-bar"
                      :style="{ backgroundColor: cluster.primary.isCurrentWeek ? cluster.primary.color : '#AEAEB2' }"
                    />
                    <view class="tile-content">
                      <text v-if="cluster.isConflict" class="tile-conflict">+{{ cluster.conflicts.length }}</text>
                      <text class="tile-name">{{ cluster.primary.displayName }}</text>
                      <text v-if="cluster.primary.room" class="tile-room">{{ cluster.primary.room }}</text>
                    </view>
                  </view>
                </view>

                <!-- Fused Final Exam Cards Right Inside the Weekly Timetable Grid! -->
                <view
                  v-for="ex in examsByDay[d.dayOfWeek] || []"
                  :key="'ex-' + ex.examId"
                  class="wk-card-slot exam-slot"
                  :style="getExamBoxStyle(ex)"
                  @tap="showExamSheet = true"
                >
                  <view class="wk-exam-tile">
                    <view class="tile-bar exam-bar" />
                    <view class="tile-content">
                      <text class="exam-mini-tag">期末考</text>
                      <text class="tile-name exam-title">{{ ex.courseName }}</text>
                      <text class="tile-room exam-room">
                        {{ ex.room }}{{ ex.seatNumber ? `·${ex.seatNumber}` : '' }}
                      </text>
                    </view>
                  </view>
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>

      <view class="bottom-spacer" />
    </view>

    <!-- ============ APPLE MINIMAL COURSE DETAIL SHEET ============ -->
    <view v-if="activeCluster" class="sheet-mask" @tap="activeCluster = null">
      <view class="apple-sheet" @tap.stop>
        <view class="sheet-grabber" />

        <view v-if="activeClusterCards.length > 1" class="conflict-pills">
          <view
            v-for="card in activeClusterCards"
            :key="card.courseId + card.sessionId"
            class="cpill"
            :class="{ active: selectedCard?.courseId === card.courseId }"
            @tap="selectedCard = card"
          >
            <text>{{ card.displayName }}</text>
          </view>
        </view>

        <view v-if="selectedCourse && selectedCard" class="sheet-body">
          <view class="sheet-head">
            <view class="sheet-dot" :style="{ backgroundColor: selectedCard.color }" />
            <view class="sheet-title-col">
              <text class="sheet-title">{{ selectedCourse.name }}</text>
              <text class="sheet-sub">
                {{ selectedCourse.source === 'manual' ? '手动添加' : '教务同步' }}
                {{ selectedCourse.credits ? ` · ${selectedCourse.credits} 学分` : '' }}
              </text>
            </view>
            <text class="sheet-link" @tap="goEditCourse(selectedCourse.id)">编辑</text>
          </view>

          <view class="sheet-group">
            <view v-for="ses in selectedCourse.sessions" :key="ses.id" class="ses-line">
              <text class="ses-main">
                周{{ weekdayNames[ses.dayOfWeek] }} 第{{ ses.startSection }}-{{ ses.endSection }}节 · {{ formatWeeksText(ses.weeks) }}
              </text>
              <text class="ses-sub">📍 {{ ses.room || '待定教室' }} {{ ses.teacher ? `· ${ses.teacher}` : '' }}</text>
            </view>
          </view>

          <view class="color-row">
            <view
              v-for="col in activePaletteColors.slice(0, 8)"
              :key="col"
              class="color-dot"
              :class="{ active: (selectedCourse.customColor || selectedCard.color) === col }"
              :style="{ backgroundColor: col }"
              @tap="setCourseColor(selectedCourse.id, col)"
            />
          </view>

          <textarea
            class="sheet-note"
            :value="selectedCourse.customNote"
            placeholder="记一句课程备注（同步教务时自动保留）"
            @blur="onNoteBlur(selectedCourse.id, $event)"
          />

          <view class="sheet-actions">
            <view class="act-secondary" @tap="syncSelectedToPhoneCalendar">写入系统日历</view>
            <view class="act-danger" @tap="confirmDeleteCourse(selectedCourse.id)">删除</view>
          </view>
        </view>
      </view>
    </view>

    <!-- ============ APPLE MINIMAL FINAL EXAM SHEET ============ -->
    <view v-if="showExamSheet" class="sheet-mask" @tap="showExamSheet = false">
      <view class="apple-sheet exam-sheet" @tap.stop>
        <view class="sheet-grabber" />
        <view class="sheet-head">
          <view class="sheet-title-col">
            <text class="sheet-title">📝 期末考试安排</text>
            <text class="sheet-sub">
              同步后自动融入周课表显示，并在考前 1 天与 60 分钟自动提醒
            </text>
          </view>
          <text class="sheet-link" @tap="showAddExamForm = !showAddExamForm">
            {{ showAddExamForm ? '收起' : '+ 添加' }}
          </text>
        </view>

        <!-- One-Click Sync Final Exams CTA -->
        <view class="exam-sync-cta" @tap="oneClickSyncExams">
          <view class="cta-col">
            <text class="cta-title">⚡ 一键把课表期末考试同步过来</text>
            <text class="cta-sub">自动关联本学期课程、填入周课表并开启考前双重提醒</text>
          </view>
          <text class="cta-arrow">→</text>
        </view>

        <view class="quick-links exam-qlinks">
          <view class="qlink" @tap="openExamPortalWebView">🌐 从教务考试页抓取</view>
          <view class="qlink" @tap="exportExamsToCalendar">📅 同步到系统日历</view>
        </view>

        <!-- Compact Inline Add Exam Form -->
        <view v-if="showAddExamForm" class="inline-exam-form">
          <input v-model="newExam.courseName" class="ef-input" placeholder="考试科目（如：高等数学）" />
          <view class="ef-row">
            <input v-model="newExam.examDate" class="ef-input half" placeholder="日期 YYYY-MM-DD" />
            <input v-model="newExam.startTime" class="ef-input half" placeholder="开始 09:00" />
            <input v-model="newExam.endTime" class="ef-input half" placeholder="结束 11:00" />
          </view>
          <view class="ef-row">
            <input v-model="newExam.room" class="ef-input half" placeholder="考场教室" />
            <input v-model="newExam.seatNumber" class="ef-input half" placeholder="座位号（如 18号）" />
          </view>
          <view class="act-primary" @tap="saveManualExam">保存并同步进课表</view>
        </view>

        <!-- Exam List -->
        <scroll-view scroll-y class="exam-list-scroll">
          <view v-if="store.exams.length === 0" class="exam-empty">
            <text>暂无期末考试，点击上方按钮一键同步即可</text>
          </view>
          <view v-for="ex in store.exams" :key="ex.id" class="exam-card-row">
            <view class="ec-left">
              <view class="ec-top">
                <text class="ec-name">{{ ex.courseName }}</text>
                <view class="ec-days" :class="{ urgent: examDaysNum(ex.examDate) <= 7 }">
                  <text>{{ examDaysLabel(ex.examDate) }}</text>
                </view>
              </view>
              <text class="ec-meta">
                {{ ex.examDate }} {{ ex.startTime }}–{{ ex.endTime }} · 📍 {{ ex.room }}
                {{ ex.seatNumber ? ` · 座位 ${ex.seatNumber}` : '' }}
              </text>
              <view class="ec-actions">
                <text class="ec-link" @tap="jumpToExamWeek(ex.examDate)">在周课表查看</text>
                <text class="ec-link" @tap="writeSingleExamToCalendar(ex)">写系统日历</text>
                <text class="ec-link del" @tap="store.deleteExam(ex.id)">删除</text>
              </view>
            </view>
          </view>
        </scroll-view>
      </view>
    </view>

    <!-- ============ APPLE QUICK SYNC & DIFF SHEET ============ -->
    <view v-if="showSyncSheet" class="sheet-mask" @tap="closeSyncSheet">
      <view class="apple-sheet" @tap.stop>
        <view class="sheet-grabber" />

        <!-- Pending Diff Confirmation View -->
        <view v-if="store.pendingSync" class="sheet-body">
          <text class="sheet-title">发现教务课表更新</text>
          <text class="sheet-sub">{{ store.pendingSync.message }}</text>

          <view class="diff-pills">
            <text class="dp g">新增 {{ store.pendingSync.diff.added.length }}</text>
            <text class="dp a">变更 {{ store.pendingSync.diff.modified.length }}</text>
            <text class="dp r">停课 {{ store.pendingSync.diff.removed.length }}</text>
          </view>

          <scroll-view scroll-y class="diff-mini-list">
            <view
              v-for="item in store.pendingSync.diff.modified"
              :key="item.fingerprint"
              class="diff-row amber"
            >
              <text class="dr-title">{{ item.courseName }}</text>
              <text class="dr-sub">{{ item.summary }}</text>
            </view>
            <view
              v-for="item in store.pendingSync.diff.added"
              :key="item.fingerprint"
              class="diff-row green"
            >
              <text class="dr-title">+ {{ item.courseName }}</text>
              <text class="dr-sub">{{ item.summary }}</text>
            </view>
            <view
              v-for="item in store.pendingSync.diff.removed"
              :key="item.fingerprint"
              class="diff-row red"
            >
              <text class="dr-title">- {{ item.courseName }}</text>
              <text class="dr-sub">{{ item.summary }}</text>
            </view>
          </scroll-view>

          <text class="shield-hint">
            已自动保护您的个人备注、配色及手动添加的课程
          </text>

          <view class="sheet-actions">
            <view class="act-secondary" @tap="store.clearPendingSync()">取消</view>
            <view class="act-primary" @tap="confirmCommitSync">确认应用到课表</view>
          </view>
        </view>

        <!-- Quick Sync Launch View -->
        <view v-else class="sheet-body">
          <text class="sheet-title">同步教务课表</text>
          <text class="sheet-sub">
            {{ boundSchoolName }}
          </text>

          <view class="big-sync-cta" @tap="launchFastRepeatSync">
            <view class="cta-col">
              <text class="cta-title">⚡ 快捷同步 · {{ boundSchoolShort }}</text>
              <text class="cta-sub">
                {{ hasSavedUrl ? '直达上次识别的课表网址，一键对比并无损更新' : '打开学校教务页，进入课表后一键自适应识别' }}
              </text>
            </view>
            <text class="cta-arrow">→</text>
          </view>

          <view class="quick-links">
            <view class="qlink" @tap="goCustomUrlSync">🌐 输入新学校教务网址</view>
            <view class="qlink" @tap="runInstantDemoDiff">✨ 演练一键调课对比</view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { onShareAppMessage, onShow } from '@dcloudio/uni-app';
import {
  buildWeeklyExamCards,
  buildWeeklyGrid,
  COLOR_PALETTES,
  formatWeeks,
  getActiveTimeSlots,
  getDatesForWeek,
  getLiveClassStatus,
  getSemesterWeekInfo,
  parseLocalDate,
  type ExamItem,
  type GridCourseCard,
  type GridExamCard,
  type GridSlotCluster,
} from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { getServerBaseUrl } from '../../utils/api';
import {
  addClassToNativeCalendar,
  exportScheduleIcsLocally,
  getNextOccurrenceDateForSession,
  registerPlatformClassReminders,
} from '../../utils/platform';

const store = useAppStore();
const viewMode = ref<'today' | 'week'>('today');
const showWeekPicker = ref(false);
const showSyncSheet = ref(false);
const showExamSheet = ref(false);
const showAddExamForm = ref(false);
const newExam = reactive({
  courseName: '',
  examDate: '2026-12-22',
  startTime: '09:00',
  endTime: '11:00',
  room: '',
  seatNumber: '',
});
const activeCluster = ref<GridSlotCluster | null>(null);
const selectedCard = ref<GridCourseCard | null>(null);
const weekAnimClass = ref('');
const nowTick = ref(new Date());

let clockTimer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  clockTimer = setInterval(() => {
    nowTick.value = new Date();
  }, 1000);
});

onShow(() => {
  nowTick.value = new Date();
  if (store.pendingSync) {
    showSyncSheet.value = true;
  }
});

onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer);
});

const rowHeightRpx = 104;
const weekdayNames = ['', '一', '二', '三', '四', '五', '六', '日'];
const theme = computed(() => store.preferences.theme);
const scheduleName = computed(() => store.currentSchedule?.name || '轻课表');
const activePaletteColors = computed(
  () => COLOR_PALETTES[theme.value.paletteId]?.colors || COLOR_PALETTES.morandi.colors
);

const live = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) {
    return {
      mode: 'no-class-today' as const,
      nowTimeText: '00:00',
      nowSecondsText: '00',
      dateText: '',
      weekNumber: 1,
      weekLabel: '第 1 周',
      activeClass: null,
      nextClass: null,
      todayClasses: [],
      tomorrowFirst: null,
    };
  }
  return getLiveClassStatus(sch, theme.value.paletteId, nowTick.value, store.exams);
});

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

const gridTotalHeight = computed(() => Math.max(1, activeSlots.value.length) * rowHeightRpx + 24);

const weekDates = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return [];
  return getDatesForWeek(sch.semesterStartDate, store.selectedWeek);
});

const visibleWeekDates = computed(() =>
  theme.value.showWeekend ? weekDates.value : weekDates.value.slice(0, 5)
);

const dayColWidthPct = computed(() => `${(100 / Math.max(1, visibleWeekDates.value.length)).toFixed(4)}%`);
const headerMonth = computed(() => weekDates.value[0]?.month || nowTick.value.getMonth() + 1);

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

const examsByDay = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return {} as Record<number, GridExamCard[]>;
  const list = buildWeeklyExamCards(store.exams, sch, store.selectedWeek);
  const map: Record<number, GridExamCard[]> = {};
  for (const ex of list) {
    if (!map[ex.dayOfWeek]) map[ex.dayOfWeek] = [];
    map[ex.dayOfWeek].push(ex);
  }
  return map;
});

const nextUpcomingExam = computed(() => {
  const today = new Date(nowTick.value.getFullYear(), nowTick.value.getMonth(), nowTick.value.getDate());
  const upcoming = store.exams
    .filter((ex) => parseLocalDate(ex.examDate).getTime() >= today.getTime())
    .sort((a, b) => a.examDate.localeCompare(b.examDate) || a.startTime.localeCompare(b.startTime));
  return upcoming[0] || store.exams[0] || null;
});

const activeClusterCards = computed(() =>
  activeCluster.value ? [activeCluster.value.primary, ...activeCluster.value.conflicts] : []
);

const selectedCourse = computed(() => {
  const cid = selectedCard.value?.courseId;
  if (!cid || !store.currentSchedule) return null;
  return store.currentSchedule.courses.find((c) => c.id === cid) || null;
});

const hasSavedUrl = computed(() =>
  Boolean(
    store.currentSchedule?.schoolBinding?.lastScheduleUrl ||
      store.currentSchedule?.schoolBinding?.portalUrl
  )
);

const boundSchoolName = computed(
  () => store.currentSchedule?.schoolBinding?.schoolName || '尚未绑定学校，支持输入全国任意学校网址'
);

const boundSchoolShort = computed(() => {
  const full = store.currentSchedule?.schoolBinding?.schoolName || '输入学校网址';
  return full.replace(/（.*?）|\(.*?\)/g, '').slice(0, 12);
});

function formatCountdown(mins: number): string {
  if (mins <= 1) return '1 分钟';
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

function formatWeeksText(weeks: number[]) {
  return formatWeeks(weeks);
}

function isClusterOngoing(card: GridCourseCard): boolean {
  if (!isViewingCurrentWeek.value || !live.value.activeClass) return false;
  return (
    live.value.activeClass.courseId === card.courseId &&
    live.value.activeClass.sessionId === card.sessionId
  );
}

function getClusterBoxStyle(cluster: GridSlotCluster) {
  const top = (cluster.startSection - 1) * rowHeightRpx + 4;
  const span = Math.max(1, cluster.endSection - cluster.startSection + 1);
  return {
    top: `${top}rpx`,
    height: `${span * rowHeightRpx - 8}rpx`,
  };
}

function getExamBoxStyle(ex: GridExamCard) {
  const top = (ex.startSection - 1) * rowHeightRpx + 4;
  const span = Math.max(2, ex.endSection - ex.startSection + 1);
  return {
    top: `${top}rpx`,
    height: `${span * rowHeightRpx - 8}rpx`,
  };
}

function examDaysNum(dateStr: string): number {
  const target = parseLocalDate(dateStr);
  const today = new Date(nowTick.value.getFullYear(), nowTick.value.getMonth(), nowTick.value.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function examDaysLabel(dateStr: string): string {
  const d = examDaysNum(dateStr);
  if (d === 0) return '今天开考';
  if (d > 0) return `剩 ${d} 天`;
  return '已结束';
}

async function oneClickSyncExams() {
  try {
    const res = await store.syncExamsFromCurrentSchedule();
    registerPlatformClassReminders(store.upcomingReminders).catch(() => {});
    uni.showToast({
      title: `已同步 ${res.totalCount} 场期末考入课表并开启提醒`,
      icon: 'success',
      duration: 2400,
    });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '同步失败', icon: 'none' });
  }
}

function openExamPortalWebView() {
  showExamSheet.value = false;
  const target = `${getServerBaseUrl()}/api/portal/demo-school?page=exams`;
  uni.navigateTo({
    url: `/pages/webview-sync/index?url=${encodeURIComponent(target)}&school=${encodeURIComponent(
      store.currentSchedule?.schoolBinding?.schoolName || '期末考试查询'
    )}`,
  });
}

function exportExamsToCalendar() {
  const sch = store.currentSchedule;
  if (!sch) return;
  exportScheduleIcsLocally(
    sch,
    store.preferences.reminder.defaultLeadMinutes,
    store.preferences.reminder.holidayDates,
    store.exams
  );
}

function writeSingleExamToCalendar(ex: ExamItem) {
  addClassToNativeCalendar({
    title: `📝【期末考试】${ex.courseName}`,
    location: ex.seatNumber ? `${ex.room} (座位${ex.seatNumber})` : ex.room,
    description: ex.note || '期末考试提醒 · 请携带学生证与身份证',
    dateStr: ex.examDate,
    startTime: ex.startTime,
    endTime: ex.endTime,
    leadMinutes: ex.reminderMinutes ?? 60,
  });
}

function jumpToExamWeek(dateStr: string) {
  const sch = store.currentSchedule;
  if (!sch) return;
  const info = getSemesterWeekInfo(sch.semesterStartDate, sch.totalWeeks, parseLocalDate(dateStr));
  store.setSelectedWeek(info.clampedWeek);
  viewMode.value = 'week';
  showExamSheet.value = false;
  uni.showToast({ title: `已定位至第 ${info.clampedWeek} 周考试日`, icon: 'none' });
}

function saveManualExam() {
  if (!newExam.courseName.trim()) {
    uni.showToast({ title: '请输入考试科目', icon: 'none' });
    return;
  }
  store.addExam({
    courseName: newExam.courseName.trim(),
    examDate: newExam.examDate.trim() || '2026-12-22',
    startTime: newExam.startTime.trim() || '09:00',
    endTime: newExam.endTime.trim() || '11:00',
    room: newExam.room.trim() || '待定考场',
    seatNumber: newExam.seatNumber.trim() || undefined,
    source: 'manual',
    reminderMinutes: 60,
  });
  newExam.courseName = '';
  newExam.room = '';
  newExam.seatNumber = '';
  showAddExamForm.value = false;
  uni.showToast({ title: '已添加并同步进课表', icon: 'success' });
}

function getTileStyle(card: GridCourseCard) {
  if (!card.isCurrentWeek) {
    return {
      backgroundColor: theme.value.darkMode ? 'rgba(142,142,147,0.16)' : 'rgba(142,142,147,0.12)',
      borderRadius: `${theme.value.cardRadius}px`,
    };
  }
  return {
    backgroundColor: hexToRgba(card.color, theme.value.darkMode ? 0.24 : 0.14),
    borderRadius: `${theme.value.cardRadius}px`,
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(0, 113, 227, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function triggerWeekAnim(dir: 'left' | 'right') {
  weekAnimClass.value = dir === 'left' ? 'slide-left' : 'slide-right';
  setTimeout(() => {
    weekAnimClass.value = '';
  }, 280);
}

function switchWeekBy(delta: number) {
  store.setSelectedWeek(store.selectedWeek + delta);
  triggerWeekAnim(delta > 0 ? 'left' : 'right');
}

function jumpWeek(w: number) {
  const dir = w >= store.selectedWeek ? 'left' : 'right';
  store.setSelectedWeek(w);
  showWeekPicker.value = false;
  triggerWeekAnim(dir);
}

let touchStartX = 0;
let touchStartY = 0;
function onGridTouchStart(e: unknown) {
  const t = (e as { touches?: ArrayLike<{ clientX: number; clientY: number }> })?.touches?.[0];
  if (!t) return;
  touchStartX = t.clientX;
  touchStartY = t.clientY;
}
function onGridTouchEnd(e: unknown) {
  const t = (e as { changedTouches?: ArrayLike<{ clientX: number; clientY: number }> })?.changedTouches?.[0];
  if (!t) return;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    switchWeekBy(dx < 0 ? 1 : -1);
  }
}

function openClusterDetail(cluster: GridSlotCluster) {
  activeCluster.value = cluster;
  selectedCard.value = cluster.primary;
}

function openCourseById(courseId: string, sessionId: string) {
  const match = weeklyClusters.value.find(
    (c) =>
      c.primary.courseId === courseId ||
      c.conflicts.some((x) => x.courseId === courseId && x.sessionId === sessionId)
  );
  if (match) {
    openClusterDetail(match);
    return;
  }
  // Fallback construct card directly from store
  const crs = store.currentSchedule?.courses.find((c) => c.id === courseId);
  const ses = crs?.sessions.find((s) => s.id === sessionId) || crs?.sessions[0];
  if (!crs || !ses) return;
  const card: GridCourseCard = {
    courseId: crs.id,
    sessionId: ses.id,
    courseName: crs.name,
    displayName: crs.customNickname || crs.name,
    room: ses.room,
    teacher: ses.teacher,
    dayOfWeek: ses.dayOfWeek,
    startSection: ses.startSection,
    endSection: ses.endSection,
    span: Math.max(1, ses.endSection - ses.startSection + 1),
    color: crs.customColor || activePaletteColors.value[0],
    isCurrentWeek: true,
    weeksText: formatWeeks(ses.weeks),
    hasTodos: crs.todos.length > 0,
    hasNote: Boolean(crs.customNote),
    source: crs.source,
  };
  activeCluster.value = {
    dayOfWeek: ses.dayOfWeek,
    startSection: ses.startSection,
    endSection: ses.endSection,
    primary: card,
    conflicts: [],
    isConflict: false,
  };
  selectedCard.value = card;
}

function setCourseColor(courseId: string, color: string) {
  store.updateCoursePersonalFields(courseId, { customColor: color });
  if (selectedCard.value) selectedCard.value = { ...selectedCard.value, color };
}

function onNoteBlur(courseId: string, e: unknown) {
  const val =
    (e as { detail?: { value?: string }; target?: { value?: string } })?.detail?.value ??
    (e as { target?: { value?: string } })?.target?.value ??
    '';
  store.updateCoursePersonalFields(courseId, { customNote: String(val) });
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
    description: `教师：${firstSes.teacher || '未知'} ${crs.customNote || ''}`,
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
    content: '确定删除该课程吗？',
    confirmColor: '#FF3B30',
    success: (res) => {
      if (res.confirm) {
        store.deleteCourse(courseId);
        activeCluster.value = null;
      }
    },
  });
}

// === Quick Sync ===
function openQuickSync() {
  showSyncSheet.value = true;
}

function closeSyncSheet() {
  showSyncSheet.value = false;
  store.clearPendingSync();
}

function launchFastRepeatSync() {
  const binding = store.currentSchedule?.schoolBinding;
  const targetUrl = binding?.lastScheduleUrl || binding?.portalUrl || '';
  showSyncSheet.value = false;

  if (targetUrl) {
    uni.navigateTo({
      url: `/pages/webview-sync/index?url=${encodeURIComponent(targetUrl)}&school=${encodeURIComponent(
        binding?.schoolName || ''
      )}&system=${binding?.systemType || 'generic-table'}&fast=1`,
    });
    return;
  }
  uni.switchTab({ url: '/pages/import/index' });
}

function goCustomUrlSync() {
  showSyncSheet.value = false;
  uni.switchTab({ url: '/pages/import/index' });
}

async function runInstantDemoDiff() {
  try {
    await store.previewOneClickSync({ mode: 'simulate-update' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '同步失败', icon: 'none' });
  }
}

async function confirmCommitSync() {
  try {
    const diff = await store.commitPendingSync({
      applyAdded: true,
      applyModified: true,
      applyRemoved: true,
      preserveManualCourses: true,
    });
    showSyncSheet.value = false;
    uni.showToast({
      title: diff.hasChanges
        ? `已无损更新：+${diff.added.length} 变${diff.modified.length}`
        : '课表已是最新',
      icon: 'success',
    });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '更新失败', icon: 'none' });
  }
}

onShareAppMessage(() => ({
  title: `轻课表 · ${scheduleName.value}`,
  path: '/pages/index/index',
}));
</script>

<style lang="scss" scoped>
.apple-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f5f5f7;
  color: #1d1d1f;
  position: relative;
  overflow-x: hidden;

  &.is-dark {
    background: #000000;
    color: #f5f5f7;

    .nav-bar {
      background: rgba(0, 0, 0, 0.78);
    }
    .nav-date,
    .hero-course,
    .clock-hm,
    .tc-start,
    .tc-title,
    .wk-title,
    .wk-d-num,
    .tile-name,
    .sheet-title {
      color: #f5f5f7;
    }
    .live-hero,
    .today-card,
    .week-card,
    .empty-apple-card,
    .apple-sheet,
    .exam-strip {
      background: #1c1c1e;
      box-shadow: 0 12rpx 36rpx rgba(0, 0, 0, 0.45);
    }
    .es-text,
    .ec-name {
      color: #f5f5f7;
    }
    .exam-card-row,
    .inline-exam-form {
      background: #2c2c2e;
    }
    .ef-input {
      background: #1c1c1e;
      color: #f5f5f7;
    }
    .glass-pill,
    .glass-circle,
    .meta-chip,
    .apple-segmented,
    .sheet-group,
    .sheet-note,
    .qlink,
    .act-secondary {
      background: #2c2c2e;
      color: #f5f5f7;
    }
    .seg-thumb {
      background: #3a3a3c;
    }
    .seg-btn.active {
      color: #ffffff;
    }
    .wk-hline {
      border-top-color: rgba(255, 255, 255, 0.08);
    }
    .tile-room {
      color: rgba(245, 245, 247, 0.72);
    }
  }
}

.wallpaper-bg {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
}

.wallpaper-scrim {
  position: fixed;
  inset: 0;
  background: rgba(245, 245, 247, 0.55);
  z-index: 0;
}

/* ============ Top Minimal Nav ============ */
.nav-bar {
  position: sticky;
  top: 0;
  z-index: 25;
  padding: calc(var(--status-bar-height) + 18rpx) 32rpx 14rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: rgba(245, 245, 247, 0.88);
  backdrop-filter: blur(20px);
}

.nav-left {
  display: flex;
  flex-direction: column;
}

.nav-date {
  font-size: 34rpx;
  font-weight: 700;
  letter-spacing: -0.5rpx;
  color: #1d1d1f;
}

.nav-week {
  font-size: 22rpx;
  color: #86868b;
  margin-top: 2rpx;
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.glass-pill {
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 12rpx 24rpx;
  border-radius: 999rpx;
  background: #ffffff;
  color: #0071e3;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.05);
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.94);
  }
}

.pill-icon {
  font-size: 26rpx;
  font-weight: 700;
}

.pill-label {
  font-size: 24rpx;
  font-weight: 600;
}

.glass-circle {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: #0071e3;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6rpx 16rpx rgba(0, 113, 227, 0.28);
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.92);
  }
}

.plus-glyph {
  font-size: 38rpx;
  line-height: 1;
  font-weight: 400;
}

.main-body {
  flex: 1;
  position: relative;
  z-index: 5;
  padding-bottom: calc(160rpx + env(safe-area-inset-bottom));
}

/* ============ Apple Big-Screen Live Hero Card ============ */
.hero-wrap {
  padding: 12rpx 28rpx 20rpx;
}

.live-hero {
  background: #ffffff;
  border-radius: 40rpx;
  padding: 34rpx 34rpx 32rpx;
  box-shadow: 0 14rpx 40rpx rgba(0, 0, 0, 0.05);
  transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
  animation: hero-enter 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.hero-clock-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
}

.clock-group {
  display: flex;
  align-items: baseline;
}

.clock-hm {
  font-size: 76rpx;
  font-weight: 700;
  letter-spacing: -3rpx;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: #1d1d1f;
}

.clock-sec {
  font-size: 30rpx;
  font-weight: 500;
  color: #86868b;
  margin-left: 4rpx;
  font-variant-numeric: tabular-nums;
}

.status-pill {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 10rpx 20rpx;
  border-radius: 999rpx;
  font-size: 23rpx;
  font-weight: 600;

  &.ongoing {
    background: rgba(52, 199, 89, 0.14);
    color: #1b8a39;
  }
  &.upcoming {
    background: rgba(0, 113, 227, 0.12);
    color: #0071e3;
  }
  &.done {
    background: rgba(88, 86, 214, 0.12);
    color: #5856d6;
  }
  &.rest {
    background: rgba(142, 142, 147, 0.14);
    color: #6e6e73;
  }
  &.exam-pill {
    background: rgba(255, 59, 48, 0.14) !important;
    color: #ff3b30 !important;
  }
}

/* ============ Apple Minimal Exam Strip ============ */
.exam-strip-wrap {
  padding: 0 28rpx 18rpx;
}

.exam-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 24rpx;
  border-radius: 26rpx;
  background: #ffffff;
  box-shadow: 0 6rpx 20rpx rgba(255, 59, 48, 0.06);
  border: 1rpx solid rgba(255, 59, 48, 0.14);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.98);
  }
}

.es-left {
  display: flex;
  align-items: center;
  gap: 12rpx;
  flex: 1;
  overflow: hidden;
}

.es-badge {
  font-size: 20rpx;
  font-weight: 700;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: rgba(255, 59, 48, 0.12);
  color: #ff3b30;
  flex-shrink: 0;
}

.es-text {
  font-size: 24rpx;
  font-weight: 600;
  color: #1d1d1f;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &.muted {
    color: #6e6e73;
    font-weight: 500;
  }
}

.es-right {
  display: flex;
  align-items: center;
  gap: 8rpx;
  margin-left: 10rpx;
  flex-shrink: 0;
}

.es-count {
  font-size: 22rpx;
  font-weight: 700;
  color: #ff3b30;
}

.es-chevron {
  font-size: 30rpx;
  color: #aeaeb2;
}

/* ============ Fused Exam Tile Inside Weekly Grid ============ */
.exam-slot {
  z-index: 4;
}

.wk-exam-tile {
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
  border-radius: 12px;
  background: rgba(255, 59, 48, 0.14);
  box-shadow: 0 4rpx 14rpx rgba(255, 59, 48, 0.16);
}

.exam-bar {
  background-color: #ff3b30 !important;
}

.exam-mini-tag {
  display: inline-block;
  align-self: flex-start;
  font-size: 16rpx;
  font-weight: 700;
  padding: 2rpx 8rpx;
  border-radius: 6rpx;
  background: #ff3b30;
  color: #ffffff;
  margin-bottom: 4rpx;
}

.exam-title {
  color: #b91c1c !important;
}

.exam-room {
  color: #dc2626 !important;
}

/* ============ Exam Bottom Sheet ============ */
.exam-sync-cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 26rpx;
  border-radius: 26rpx;
  background: linear-gradient(135deg, #ff3b30 0%, #ff6b6b 100%);
  color: #ffffff;
  box-shadow: 0 10rpx 24rpx rgba(255, 59, 48, 0.26);
  margin-bottom: 14rpx;
}

.exam-qlinks {
  margin-top: 0;
  margin-bottom: 18rpx;
}

.inline-exam-form {
  background: #f5f5f7;
  border-radius: 22rpx;
  padding: 18rpx;
  margin-bottom: 18rpx;
}

.ef-row {
  display: flex;
  gap: 10rpx;
}

.ef-input {
  height: 70rpx;
  line-height: 70rpx;
  padding: 0 16rpx;
  border-radius: 14rpx;
  background: #ffffff;
  font-size: 24rpx;
  margin-bottom: 10rpx;

  &.half {
    flex: 1;
  }
}

.exam-list-scroll {
  max-height: 460rpx;
}

.exam-empty {
  text-align: center;
  padding: 40rpx 0;
  font-size: 24rpx;
  color: #86868b;
}

.exam-card-row {
  padding: 20rpx;
  border-radius: 22rpx;
  background: #f5f5f7;
  margin-bottom: 12rpx;
}

.ec-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.ec-name {
  font-size: 28rpx;
  font-weight: 700;
  color: #1d1d1f;
}

.ec-days {
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(0, 113, 227, 0.12);
  color: #0071e3;
  font-size: 21rpx;
  font-weight: 700;

  &.urgent {
    background: rgba(255, 59, 48, 0.14);
    color: #ff3b30;
  }
}

.ec-meta {
  display: block;
  font-size: 22rpx;
  color: #6e6e73;
  margin-top: 8rpx;
}

.ec-actions {
  display: flex;
  gap: 24rpx;
  margin-top: 12rpx;
}

.ec-link {
  font-size: 22rpx;
  font-weight: 600;
  color: #0071e3;

  &.del {
    color: #ff3b30;
    margin-left: auto;
  }
}

.pulse-dot {
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
  background: #34c759;
  box-shadow: 0 0 0 0 rgba(52, 199, 89, 0.6);
  animation: pulse-ring 1.8s infinite cubic-bezier(0.22, 1, 0.36, 1);

  &.sm {
    width: 10rpx;
    height: 10rpx;
  }
}

.blue-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #0071e3;
}

.hero-kicker {
  display: block;
  font-size: 22rpx;
  font-weight: 600;
  color: #86868b;
  margin-bottom: 8rpx;
  letter-spacing: 0.5rpx;
}

.hero-course {
  display: block;
  font-size: 46rpx;
  font-weight: 700;
  letter-spacing: -0.8rpx;
  line-height: 1.2;
  color: #1d1d1f;

  &.rest-title {
    font-size: 36rpx;
  }
}

.hero-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 18rpx;
}

.meta-chip {
  padding: 10rpx 20rpx;
  border-radius: 999rpx;
  background: #f5f5f7;
  font-size: 24rpx;
  font-weight: 600;
  color: #3a3a3c;

  &.accent {
    background: rgba(0, 113, 227, 0.1);
    color: #0071e3;
  }
}

.progress-wrap {
  margin-top: 26rpx;
}

.progress-track {
  height: 12rpx;
  border-radius: 999rpx;
  background: rgba(142, 142, 147, 0.18);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: 999rpx;
  transition: width 0.85s cubic-bezier(0.22, 1, 0.36, 1);
}

.progress-labels {
  display: flex;
  justify-content: space-between;
  margin-top: 10rpx;
  font-size: 21rpx;
  color: #86868b;
  font-variant-numeric: tabular-nums;
}

.prog-pct {
  font-weight: 600;
  color: #0071e3;
}

.hero-next-line {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-top: 22rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid rgba(142, 142, 147, 0.16);
}

.next-tag {
  font-size: 20rpx;
  font-weight: 700;
  padding: 4rpx 12rpx;
  border-radius: 8rpx;
  background: rgba(0, 113, 227, 0.1);
  color: #0071e3;
}

.next-text {
  font-size: 24rpx;
  color: #6e6e73;
  flex: 1;
}

.hero-rest-sub {
  display: block;
  font-size: 25rpx;
  color: #86868b;
  margin-top: 12rpx;
}

/* ============ Apple Segmented Control ============ */
.seg-container {
  padding: 0 28rpx 22rpx;
}

.apple-segmented {
  position: relative;
  display: flex;
  padding: 6rpx;
  border-radius: 22rpx;
  background: rgba(142, 142, 147, 0.14);
}

.seg-thumb {
  position: absolute;
  top: 6rpx;
  left: 6rpx;
  width: calc(50% - 6rpx);
  height: calc(100% - 12rpx);
  border-radius: 18rpx;
  background: #ffffff;
  box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.08);
  transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

.seg-btn {
  flex: 1;
  position: relative;
  z-index: 2;
  text-align: center;
  padding: 16rpx 0;
  font-size: 26rpx;
  font-weight: 600;
  color: #6e6e73;
  transition: color 0.25s ease;

  &.active {
    color: #1d1d1f;
  }
}

/* ============ Today Big Cards Timeline ============ */
.today-section {
  padding: 0 28rpx;
}

.empty-apple-card {
  background: #ffffff;
  border-radius: 34rpx;
  padding: 68rpx 40rpx;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
}

.empty-emoji {
  font-size: 64rpx;
}

.empty-title {
  font-size: 32rpx;
  font-weight: 700;
}

.empty-sub {
  font-size: 24rpx;
  color: #86868b;
  line-height: 1.5;
}

.today-card {
  display: flex;
  align-items: center;
  background: #ffffff;
  border-radius: 30rpx;
  padding: 26rpx 24rpx 26rpx 18rpx;
  margin-bottom: 18rpx;
  box-shadow: 0 6rpx 22rpx rgba(0, 0, 0, 0.04);
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease;

  &:active {
    transform: scale(0.98);
  }

  &.state-ongoing {
    box-shadow: 0 10rpx 28rpx rgba(0, 113, 227, 0.14);
    border: 2rpx solid rgba(0, 113, 227, 0.3);
  }

  &.state-past {
    opacity: 0.56;
  }
}

.tc-accent {
  width: 10rpx;
  height: 86rpx;
  border-radius: 999rpx;
  margin-right: 20rpx;
  flex-shrink: 0;
}

.tc-time-col {
  width: 112rpx;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.tc-start {
  font-size: 30rpx;
  font-weight: 700;
  color: #1d1d1f;
}

.tc-end {
  font-size: 22rpx;
  color: #86868b;
  margin-top: 2rpx;
}

.tc-sec {
  font-size: 19rpx;
  color: #aeaeb2;
  margin-top: 4rpx;
}

.tc-main {
  flex: 1;
  padding: 0 14rpx;
  overflow: hidden;
}

.tc-title {
  display: block;
  font-size: 31rpx;
  font-weight: 700;
  color: #1d1d1f;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tc-sub-row {
  display: flex;
  align-items: center;
  gap: 8rpx;
  margin-top: 8rpx;
  font-size: 23rpx;
  color: #6e6e73;
}

.tc-mini-bar {
  margin-top: 12rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: rgba(142, 142, 147, 0.18);
  overflow: hidden;
}

.tc-mini-fill {
  height: 100%;
  border-radius: 999rpx;
  transition: width 0.8s cubic-bezier(0.22, 1, 0.36, 1);
}

.tc-badge-col {
  flex-shrink: 0;
}

.tc-state-pill {
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 8rpx 16rpx;
  border-radius: 999rpx;
  font-size: 21rpx;
  font-weight: 600;

  &.live {
    background: rgba(52, 199, 89, 0.14);
    color: #1b8a39;
  }
  &.next {
    background: rgba(0, 113, 227, 0.12);
    color: #0071e3;
  }
  &.past {
    background: rgba(142, 142, 147, 0.12);
    color: #8e8e93;
  }
  &.wait {
    background: rgba(142, 142, 147, 0.1);
    color: #6e6e73;
  }
}

/* ============ Apple Minimal Weekly Grid ============ */
.week-section {
  padding: 0 20rpx;
}

.week-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12rpx 16rpx;
}

.wk-arrow {
  width: 60rpx;
  height: 60rpx;
  line-height: 56rpx;
  text-align: center;
  border-radius: 50%;
  font-size: 38rpx;
  color: #0071e3;
  transition: transform 0.15s ease;

  &:active {
    transform: scale(0.86);
  }
}

.wk-center {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.wk-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #1d1d1f;
}

.wk-cur-tag {
  font-size: 20rpx;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
  background: rgba(0, 113, 227, 0.1);
  color: #0071e3;
  font-weight: 600;
}

.wk-back-pill {
  font-size: 20rpx;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: #0071e3;
  color: #ffffff;
  font-weight: 600;
}

.wk-jumper {
  width: 100%;
  white-space: nowrap;
  margin-bottom: 14rpx;
}

.wk-jumper-inner {
  display: inline-flex;
  gap: 10rpx;
  padding: 0 8rpx;
}

.wk-chip {
  padding: 10rpx 22rpx;
  border-radius: 999rpx;
  background: rgba(142, 142, 147, 0.12);
  font-size: 23rpx;
  color: #6e6e73;

  &.active {
    background: #0071e3;
    color: #ffffff;
    font-weight: 600;
  }
}

.week-card {
  background: #ffffff;
  border-radius: 34rpx;
  padding: 18rpx 10rpx 20rpx 6rpx;
  box-shadow: 0 8rpx 30rpx rgba(0, 0, 0, 0.04);

  &.slide-left {
    animation: slide-from-right 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }
  &.slide-right {
    animation: slide-from-left 0.28s cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.wk-head-row {
  display: flex;
  align-items: center;
  padding-bottom: 14rpx;
}

.wk-rail-head {
  width: 68rpx;
  text-align: center;
  flex-shrink: 0;
}

.wk-month {
  font-size: 22rpx;
  font-weight: 700;
  color: #0071e3;
}

.wk-days-head {
  flex: 1;
  display: flex;
}

.wk-day-cell {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;

  &.today {
    .wk-d-name {
      color: #0071e3;
      font-weight: 700;
    }
    .wk-d-num-wrap {
      background: #0071e3;
      color: #ffffff;
    }
    .wk-d-num {
      color: #ffffff;
    }
  }
}

.wk-d-name {
  font-size: 21rpx;
  color: #86868b;
}

.wk-d-num-wrap {
  width: 44rpx;
  height: 44rpx;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.wk-d-num {
  font-size: 24rpx;
  font-weight: 600;
  color: #1d1d1f;
}

.wk-grid-body {
  display: flex;
  position: relative;
}

.wk-time-rail {
  width: 68rpx;
  flex-shrink: 0;
}

.wk-time-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.wk-sec {
  font-size: 22rpx;
  font-weight: 600;
  color: #86868b;
}

.wk-st {
  font-size: 16rpx;
  color: #aeaeb2;
  margin-top: 2rpx;
}

.wk-cols {
  flex: 1;
  display: flex;
  position: relative;
}

.wk-hline {
  position: absolute;
  left: 0;
  right: 0;
  height: 1rpx;
  border-top: 1rpx solid rgba(0, 0, 0, 0.04);
  pointer-events: none;
}

.wk-col {
  position: relative;
  height: 100%;
}

.wk-card-slot {
  position: absolute;
  left: 3rpx;
  right: 3rpx;
  z-index: 2;
}

.wk-course-tile {
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.95);
  }

  &.is-nonweek {
    opacity: 0.45;
  }

  &.is-ongoing {
    box-shadow: 0 0 0 3rpx #0071e3;
  }
}

.tile-bar {
  width: 7rpx;
  height: 100%;
  flex-shrink: 0;
}

.tile-content {
  flex: 1;
  padding: 6rpx 6rpx;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tile-conflict {
  align-self: flex-end;
  font-size: 16rpx;
  font-weight: 700;
  color: #d97706;
}

.tile-name {
  font-size: 21rpx;
  font-weight: 700;
  line-height: 1.25;
  color: #1d1d1f;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tile-room {
  font-size: 18rpx;
  color: #6e6e73;
  margin-top: 4rpx;
  line-height: 1.2;
}

.bottom-spacer {
  height: 48rpx;
}

/* ============ Apple Spring Bottom Sheets ============ */
.sheet-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(6px);
  z-index: 2000;
  display: flex;
  align-items: flex-end;
  animation: fade-in 0.22s ease both;
}

.apple-sheet {
  width: 100%;
  max-height: 84vh;
  background: #ffffff;
  border-radius: 40rpx 40rpx 0 0;
  padding: 18rpx 32rpx calc(64rpx + env(safe-area-inset-bottom));
  overflow-y: auto;
  animation: sheet-up 0.36s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.sheet-grabber {
  width: 76rpx;
  height: 9rpx;
  border-radius: 999rpx;
  background: rgba(142, 142, 147, 0.35);
  margin: 0 auto 24rpx;
}

.conflict-pills {
  display: flex;
  gap: 10rpx;
  margin-bottom: 18rpx;
  flex-wrap: wrap;
}

.cpill {
  padding: 10rpx 18rpx;
  border-radius: 999rpx;
  background: #f5f5f7;
  font-size: 23rpx;

  &.active {
    background: #0071e3;
    color: #ffffff;
    font-weight: 600;
  }
}

.sheet-head {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 22rpx;
}

.sheet-dot {
  width: 22rpx;
  height: 22rpx;
  border-radius: 50%;
  flex-shrink: 0;
}

.sheet-title-col {
  flex: 1;
}

.sheet-title {
  display: block;
  font-size: 36rpx;
  font-weight: 700;
  color: #1d1d1f;
}

.sheet-sub {
  display: block;
  font-size: 24rpx;
  color: #86868b;
  margin-top: 6rpx;
}

.sheet-link {
  font-size: 26rpx;
  color: #0071e3;
  font-weight: 600;
}

.sheet-group {
  background: #f5f5f7;
  border-radius: 22rpx;
  padding: 18rpx 22rpx;
  margin-bottom: 22rpx;
}

.ses-line {
  padding: 8rpx 0;
}

.ses-main {
  display: block;
  font-size: 25rpx;
  font-weight: 600;
}

.ses-sub {
  display: block;
  font-size: 23rpx;
  color: #6e6e73;
  margin-top: 4rpx;
}

.color-row {
  display: flex;
  justify-content: space-between;
  margin-bottom: 22rpx;
}

.color-dot {
  width: 52rpx;
  height: 52rpx;
  border-radius: 50%;
  border: 4rpx solid transparent;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);

  &.active {
    border-color: #1d1d1f;
    transform: scale(1.14);
  }
}

.sheet-note {
  width: 100%;
  height: 112rpx;
  padding: 18rpx;
  border-radius: 20rpx;
  background: #f5f5f7;
  font-size: 25rpx;
  margin-bottom: 22rpx;
}

.sheet-actions {
  display: flex;
  gap: 16rpx;
  margin-top: 12rpx;
}

.act-primary,
.act-secondary,
.act-danger {
  flex: 1;
  text-align: center;
  padding: 24rpx;
  border-radius: 22rpx;
  font-size: 27rpx;
  font-weight: 600;
  transition: transform 0.16s ease;

  &:active {
    transform: scale(0.96);
  }
}

.act-primary {
  background: #0071e3;
  color: #ffffff;
}

.act-secondary {
  background: #f5f5f7;
  color: #1d1d1f;
}

.act-danger {
  flex: 0.45;
  background: rgba(255, 59, 48, 0.12);
  color: #ff3b30;
}

.big-sync-cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 26rpx;
  padding: 28rpx;
  border-radius: 28rpx;
  background: #0071e3;
  color: #ffffff;
  box-shadow: 0 12rpx 28rpx rgba(0, 113, 227, 0.28);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.97);
  }
}

.cta-col {
  flex: 1;
}

.cta-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
}

.cta-sub {
  display: block;
  font-size: 22rpx;
  opacity: 0.86;
  margin-top: 6rpx;
}

.cta-arrow {
  font-size: 36rpx;
  margin-left: 16rpx;
}

.quick-links {
  display: flex;
  gap: 14rpx;
  margin-top: 18rpx;
}

.qlink {
  flex: 1;
  text-align: center;
  padding: 22rpx 12rpx;
  border-radius: 20rpx;
  background: #f5f5f7;
  font-size: 24rpx;
  font-weight: 600;
  color: #1d1d1f;
}

.diff-pills {
  display: flex;
  gap: 12rpx;
  margin: 18rpx 0;
}

.dp {
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  font-weight: 600;

  &.g {
    background: rgba(52, 199, 89, 0.14);
    color: #1b8a39;
  }
  &.a {
    background: rgba(255, 149, 0, 0.14);
    color: #c26a00;
  }
  &.r {
    background: rgba(255, 59, 48, 0.14);
    color: #ff3b30;
  }
}

.diff-mini-list {
  max-height: 360rpx;
  margin-bottom: 14rpx;
}

.diff-row {
  padding: 16rpx 18rpx;
  border-radius: 18rpx;
  margin-bottom: 10rpx;

  &.amber {
    background: rgba(255, 149, 0, 0.1);
  }
  &.green {
    background: rgba(52, 199, 89, 0.1);
  }
  &.red {
    background: rgba(255, 59, 48, 0.1);
  }
}

.dr-title {
  display: block;
  font-size: 25rpx;
  font-weight: 700;
}

.dr-sub {
  display: block;
  font-size: 22rpx;
  color: #6e6e73;
  margin-top: 4rpx;
}

.shield-hint {
  display: block;
  font-size: 22rpx;
  color: #1b8a39;
  margin-bottom: 16rpx;
}

/* ============ Apple Spring Keyframes ============ */
@keyframes pulse-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(52, 199, 89, 0.55);
  }
  70% {
    box-shadow: 0 0 0 14rpx rgba(52, 199, 89, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(52, 199, 89, 0);
  }
}

@keyframes hero-enter {
  from {
    opacity: 0;
    transform: translateY(18rpx) scale(0.985);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes card-rise {
  from {
    opacity: 0;
    transform: translateY(20rpx);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.anim-card-rise {
  animation: card-rise 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.anim-fade-in {
  animation: fade-in 0.28s ease both;
}

@keyframes fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes sheet-up {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

@keyframes slide-from-right {
  from {
    opacity: 0.45;
    transform: translateX(36rpx);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes slide-from-left {
  from {
    opacity: 0.45;
    transform: translateX(-36rpx);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
</style>
