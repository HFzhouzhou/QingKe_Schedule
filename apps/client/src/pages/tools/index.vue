<template>
  <view class="tools-page" :class="{ 'is-dark': store.preferences.theme.darkMode }">
    <!-- Tool Segment Switcher -->
    <view class="seg-bar">
      <view
        v-for="t in toolTabs"
        :key="t.id"
        class="seg-item"
        :class="{ active: activeTab === t.id }"
        @tap="activeTab = t.id"
      >
        <text>{{ t.label }}</text>
      </view>
    </view>

    <!-- ============ TAB 1: 智能上课提醒中心 ============ -->
    <view v-if="activeTab === 'reminders'">
      <view class="card">
        <view class="row-between">
          <view>
            <text class="card-title no-mb">🔔 上课提醒总开关</text>
            <text class="sub-desc">精准按单双周、离散周次与节假日计算，绝不误报</text>
          </view>
          <switch
            :checked="rem.enabled"
            color="#3B7BFF"
            @change="onReminderSwitch('enabled', $event)"
          />
        </view>

        <view class="divider" />

        <text class="field-label">课前默认提前提醒时间</text>
        <view class="chips">
          <view
            v-for="m in [5, 10, 15, 20, 30, 45]"
            :key="m"
            class="chip"
            :class="{ active: rem.defaultLeadMinutes === m }"
            @tap="setLeadMinutes(m)"
          >
            <text>提前 {{ m }} 分钟</text>
          </view>
        </view>

        <view class="row-between mt16">
          <text class="row-label">早间今日课表汇总（{{ rem.morningSummaryTime }}）</text>
          <switch
            :checked="rem.morningSummaryEnabled"
            color="#3B7BFF"
            @change="onReminderSwitch('morningSummaryEnabled', $event)"
          />
        </view>

        <view class="row-between mt12">
          <text class="row-label">晚间明日课表预告（{{ rem.eveningSummaryTime }}）</text>
          <switch
            :checked="rem.eveningSummaryEnabled"
            color="#3B7BFF"
            @change="onReminderSwitch('eveningSummaryEnabled', $event)"
          />
        </view>

        <view class="row-between mt12">
          <text class="row-label">法定节假日自动跳过提醒</text>
          <switch
            :checked="rem.skipHolidays"
            color="#3B7BFF"
            @change="onReminderSwitch('skipHolidays', $event)"
          />
        </view>

        <!-- Action Buttons: Native Notifications + System Calendar + ICS -->
        <view class="action-grid">
          <view class="act-btn primary" @tap="activatePlatformReminders">
            🚀 应用提醒到本机
          </view>
          <view class="act-btn" @tap="exportFullIcs">
            📅 导出 .ics 同步日历
          </view>
        </view>
      </view>

      <!-- Upcoming 7 Days Reminder Timeline -->
      <view class="card">
        <text class="card-title">⏰ 未来 7 天精准提醒队列（{{ store.upcomingReminders.length }} 条）</text>
        <view v-if="store.upcomingReminders.length === 0" class="empty-box">
          <text class="empty-text">当前提醒已关闭或未来 7 天暂无排课</text>
        </view>
        <view
          v-for="item in store.upcomingReminders.slice(0, 15)"
          :key="item.id"
          class="rem-item"
          :class="item.type"
        >
          <view class="rem-time-col">
            <text class="rem-date">{{ item.date.slice(5) }}</text>
            <text class="rem-clock">{{ item.triggerAt.slice(11, 16) }}</text>
          </view>
          <view class="rem-body-col">
            <text class="rem-title">{{ item.title }}</text>
            <text class="rem-desc">{{ item.body }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- ============ TAB 2: 期末考试倒计时 & 全局作业 ============ -->
    <view v-if="activeTab === 'exams'">
      <view class="card">
        <view class="row-between">
          <text class="card-title no-mb">🎯 期末考试倒计时</text>
          <text class="link-add" @tap="showAddExam = !showAddExam">
            {{ showAddExam ? '收起' : '+ 添加考试' }}
          </text>
        </view>

        <view v-if="showAddExam" class="exam-form">
          <input v-model="examForm.courseName" class="input" placeholder="考试科目（如：线性代数）" />
          <view class="form-row">
            <input v-model="examForm.examDate" class="input half" placeholder="日期 YYYY-MM-DD" />
            <input v-model="examForm.startTime" class="input half" placeholder="开考时间 09:00" />
          </view>
          <view class="form-row">
            <input v-model="examForm.room" class="input half" placeholder="考场教室" />
            <input v-model="examForm.seatNumber" class="input half" placeholder="座位号（选填）" />
          </view>
          <view class="btn-full" @tap="submitNewExam">保存考试倒计时</view>
        </view>

        <view v-if="store.exams.length === 0" class="empty-box">
          <text class="empty-text">暂无考试安排，点击右上角添加考试倒计时</text>
        </view>

        <view v-for="ex in store.exams" :key="ex.id" class="exam-item">
          <view class="exam-left">
            <text class="exam-name">{{ ex.courseName }}</text>
            <text class="exam-meta">
              {{ ex.examDate }} {{ ex.startTime }}-{{ ex.endTime }} · 📍 {{ ex.room }}
              {{ ex.seatNumber ? `(${ex.seatNumber})` : '' }}
            </text>
          </view>
          <view class="exam-right">
            <view class="countdown-pill" :class="{ urgent: daysLeft(ex.examDate) <= 7 }">
              <text v-if="daysLeft(ex.examDate) > 0">剩 {{ daysLeft(ex.examDate) }} 天</text>
              <text v-else-if="daysLeft(ex.examDate) === 0">今天考试</text>
              <text v-else>已结束</text>
            </view>
            <text class="del-x" @tap="store.deleteExam(ex.id)">删除</text>
          </view>
        </view>
      </view>

      <!-- Aggregated Pending Homework Across All Courses -->
      <view class="card">
        <text class="card-title">📝 全课程未完成作业（{{ store.allPendingTodos.length }}）</text>
        <view v-if="store.allPendingTodos.length === 0" class="empty-box">
          <text class="empty-text">太棒了！当前所有课程作业均已完成</text>
        </view>
        <view v-for="t in store.allPendingTodos" :key="t.todoId" class="todo-row">
          <view class="todo-check" @tap="store.toggleCourseTodo(t.courseId, t.todoId)" />
          <view class="todo-info">
            <text class="todo-title">{{ t.title }}</text>
            <text class="todo-sub">{{ t.courseName }}{{ t.dueDate ? ` · 截止 ${t.dueDate}` : '' }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- ============ TAB 3: 双人 / 情侣 / 室友共同空课对比 ============ -->
    <view v-if="activeTab === 'partner'">
      <view class="card">
        <text class="card-title">💞 双人 / 室友共同空课对比</text>
        <text class="sub-desc">
          选择另一张已导入的课表（或从【教务同步】输入 Ta 的 6 位共享口令导入），一键找出本周双方都没课的黄金约饭 / 自习时段！
        </text>

        <view class="compare-picker-row">
          <text class="cp-label">对比课表：</text>
          <picker
            :range="scheduleNames"
            :value="compareIndex"
            @change="onComparePick"
          >
            <view class="cp-box">{{ scheduleNames[compareIndex] || '当前课表' }} ▾</view>
          </picker>
        </view>

        <view class="compare-week-row">
          <text class="cp-label">目标周次：第 {{ store.selectedWeek }} 周</text>
          <text class="cp-badge">共找到 {{ freeSlots.length }} 段共同空闲</text>
        </view>

        <view v-for="slot in freeSlots" :key="`${slot.dayOfWeek}-${slot.startSection}`" class="free-slot-card">
          <view class="fs-left">
            <text class="fs-day">周{{ weekdayNames[slot.dayOfWeek] }}</text>
            <text class="fs-sec">第 {{ slot.startSection }}-{{ slot.endSection }} 节</text>
          </view>
          <view class="fs-right">
            <text class="fs-time">{{ slot.startTime }} - {{ slot.endTime }}</text>
            <text class="fs-tag">双方均有空</text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { compareFreeSlots } from '@qingke/core';
import { useAppStore } from '../../stores/app';
import {
  exportScheduleIcsLocally,
  registerPlatformClassReminders,
} from '../../utils/platform';

const store = useAppStore();
const activeTab = ref<'reminders' | 'exams' | 'partner'>('reminders');
const toolTabs = [
  { id: 'reminders' as const, label: '上课提醒' },
  { id: 'exams' as const, label: '考试与作业' },
  { id: 'partner' as const, label: '双人空课' },
];

const weekdayNames = ['', '一', '二', '三', '四', '五', '六', '日'];
const showAddExam = ref(false);
const examForm = reactive({
  courseName: '',
  examDate: '2027-01-10',
  startTime: '09:00',
  endTime: '11:00',
  room: '',
  seatNumber: '',
});

const rem = computed(() => store.preferences.reminder);

function onReminderSwitch(
  key: 'enabled' | 'morningSummaryEnabled' | 'eveningSummaryEnabled' | 'skipHolidays',
  e: unknown
) {
  const detail = (e as { detail?: { value?: boolean } })?.detail;
  store.updatePreferences({
    reminder: {
      ...store.preferences.reminder,
      [key]: Boolean(detail?.value),
    },
  });
}

function setLeadMinutes(m: number) {
  store.updatePreferences({
    reminder: {
      ...store.preferences.reminder,
      defaultLeadMinutes: m,
    },
  });
  uni.showToast({ title: `已设为课前 ${m} 分钟提醒`, icon: 'none' });
}

async function activatePlatformReminders() {
  const msg = await registerPlatformClassReminders(store.upcomingReminders);
  uni.showToast({ title: msg, icon: 'none', duration: 2800 });
}

function exportFullIcs() {
  const sch = store.currentSchedule;
  if (!sch) return;
  exportScheduleIcsLocally(
    sch,
    rem.value.defaultLeadMinutes,
    rem.value.skipHolidays ? rem.value.holidayDates : []
  );
}

function submitNewExam() {
  if (!examForm.courseName.trim()) {
    uni.showToast({ title: '请输入考试科目', icon: 'none' });
    return;
  }
  store.addExam({
    courseName: examForm.courseName.trim(),
    examDate: examForm.examDate.trim() || '2027-01-10',
    startTime: examForm.startTime.trim() || '09:00',
    endTime: examForm.endTime.trim() || '11:00',
    room: examForm.room.trim() || '待定考场',
    seatNumber: examForm.seatNumber.trim() || undefined,
  });
  examForm.courseName = '';
  examForm.room = '';
  examForm.seatNumber = '';
  showAddExam.value = false;
  uni.showToast({ title: '已添加考试倒计时', icon: 'success' });
}

function daysLeft(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, (m || 1) - 1, d || 1);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

// Partner Free Slot Comparator
const compareIndex = ref(0);
const scheduleNames = computed(() => store.schedules.map((s) => s.name));
function onComparePick(e: { detail?: { value?: number | string } }) {
  compareIndex.value = Number(e.detail?.value ?? 0);
}

const freeSlots = computed(() => {
  const a = store.currentSchedule;
  const b = store.schedules[compareIndex.value] || a;
  if (!a || !b) return [];
  return compareFreeSlots(a, b, store.selectedWeek, store.preferences.theme.showWeekend);
});
</script>

<style lang="scss" scoped>
.tools-page {
  padding: 20rpx 24rpx 60rpx;
  min-height: 100vh;
  background: #f5f7fb;

  &.is-dark {
    background: #0f172a;
    color: #f1f5f9;
    .card,
    .seg-bar {
      background: #1e293b;
    }
    .card-title,
    .rem-title,
    .exam-name,
    .fs-day,
    .fs-time {
      color: #f8fafc;
    }
    .input,
    .cp-box,
    .rem-item,
    .free-slot-card {
      background: #0f172a;
      border-color: #334155;
      color: #f8fafc;
    }
  }
}

.seg-bar {
  display: flex;
  background: #ffffff;
  border-radius: 18rpx;
  padding: 8rpx;
  margin-bottom: 20rpx;
  gap: 8rpx;
}

.seg-item {
  flex: 1;
  text-align: center;
  padding: 16rpx 0;
  border-radius: 14rpx;
  font-size: 26rpx;
  color: #64748b;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 700;
  }
}

.card {
  background: #ffffff;
  border-radius: 22rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 4rpx 14rpx rgba(15, 23, 42, 0.04);
}

.card-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 16rpx;

  &.no-mb {
    margin-bottom: 4rpx;
  }
}

.sub-desc {
  display: block;
  font-size: 22rpx;
  color: #64748b;
  line-height: 1.5;
}

.row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mt12 {
  margin-top: 14rpx;
}

.mt16 {
  margin-top: 20rpx;
}

.row-label {
  font-size: 26rpx;
}

.divider {
  height: 1rpx;
  background: #e2e8f0;
  margin: 20rpx 0;
}

.field-label {
  display: block;
  font-size: 24rpx;
  color: #64748b;
  margin-bottom: 12rpx;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}

.chip {
  padding: 12rpx 20rpx;
  border-radius: 14rpx;
  background: #f1f5f9;
  color: #475569;
  font-size: 23rpx;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 600;
  }
}

.action-grid {
  display: flex;
  gap: 14rpx;
  margin-top: 24rpx;
}

.act-btn {
  flex: 1;
  text-align: center;
  padding: 20rpx 10rpx;
  border-radius: 16rpx;
  background: #f1f5f9;
  color: #1e293b;
  font-size: 24rpx;
  font-weight: 700;

  &.primary {
    background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
    color: #ffffff;
  }
}

.empty-box {
  padding: 36rpx 0;
  text-align: center;
}

.empty-text {
  font-size: 24rpx;
  color: #94a3b8;
}

.rem-item {
  display: flex;
  gap: 18rpx;
  padding: 16rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  margin-bottom: 12rpx;
  border-left: 8rpx solid #3b7bff;

  &.morning-summary {
    border-left-color: #f59e0b;
  }
  &.evening-summary {
    border-left-color: #8b5cf6;
  }
}

.rem-time-col {
  width: 110rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.rem-date {
  font-size: 20rpx;
  color: #64748b;
}

.rem-clock {
  font-size: 28rpx;
  font-weight: 700;
  color: #3b7bff;
}

.rem-body-col {
  flex: 1;
}

.rem-title {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
  color: #0f172a;
}

.rem-desc {
  display: block;
  font-size: 22rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.link-add {
  font-size: 25rpx;
  color: #3b7bff;
  font-weight: 700;
}

.exam-form {
  margin-top: 18rpx;
  padding-top: 18rpx;
  border-top: 1rpx dashed #cbd5e1;
}

.form-row {
  display: flex;
  gap: 12rpx;
}

.half {
  flex: 1;
}

.input {
  height: 74rpx;
  line-height: 74rpx;
  padding: 0 18rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 25rpx;
  margin-bottom: 12rpx;
}

.btn-full {
  height: 78rpx;
  line-height: 78rpx;
  text-align: center;
  border-radius: 14rpx;
  background: #3b7bff;
  color: #ffffff;
  font-size: 26rpx;
  font-weight: 700;
  margin-bottom: 14rpx;
}

.exam-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 0;
  border-bottom: 1rpx solid #f1f5f9;

  &:last-child {
    border-bottom: none;
  }
}

.exam-left {
  flex: 1;
  padding-right: 16rpx;
}

.exam-name {
  display: block;
  font-size: 28rpx;
  font-weight: 700;
  color: #0f172a;
}

.exam-meta {
  display: block;
  font-size: 22rpx;
  color: #64748b;
  margin-top: 6rpx;
}

.exam-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8rpx;
}

.countdown-pill {
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: #eef4ff;
  color: #3b7bff;
  font-size: 22rpx;
  font-weight: 700;

  &.urgent {
    background: #ffe4e6;
    color: #e11d48;
  }
}

.del-x {
  font-size: 21rpx;
  color: #94a3b8;
}

.todo-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 14rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
}

.todo-check {
  width: 36rpx;
  height: 36rpx;
  border-radius: 10rpx;
  border: 2rpx solid #3b7bff;
}

.todo-info {
  flex: 1;
}

.todo-title {
  display: block;
  font-size: 26rpx;
  font-weight: 600;
}

.todo-sub {
  display: block;
  font-size: 21rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.compare-picker-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
  margin-top: 18rpx;
}

.cp-label {
  font-size: 25rpx;
  color: #475569;
}

.cp-box {
  padding: 12rpx 22rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 25rpx;
  font-weight: 600;
}

.compare-week-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 18rpx 0;
}

.cp-badge {
  font-size: 22rpx;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: #dcfce7;
  color: #15803d;
  font-weight: 600;
}

.free-slot-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18rpx 20rpx;
  border-radius: 16rpx;
  background: #f0fdf4;
  border: 1rpx solid #bbf7d0;
  margin-bottom: 12rpx;
}

.fs-day {
  font-size: 28rpx;
  font-weight: 700;
  color: #166534;
  margin-right: 12rpx;
}

.fs-sec {
  font-size: 24rpx;
  color: #15803d;
}

.fs-right {
  text-align: right;
}

.fs-time {
  display: block;
  font-size: 25rpx;
  font-weight: 700;
  color: #0f172a;
}

.fs-tag {
  font-size: 20rpx;
  color: #16a34a;
}
</style>
