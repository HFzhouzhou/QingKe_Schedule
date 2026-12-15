<template>
  <view class="settings-page" :class="{ 'is-dark': theme.darkMode }">
    <view class="apple-header">
      <text class="large-title">设置</text>
    </view>

    <view class="page-body">
      <!-- 1. Apple Minimal Reminder Section (Super Clean!) -->
      <text class="group-header">上课提醒</text>
      <view class="inset-group">
        <view class="setting-row">
          <view class="row-col">
            <text class="row-title">开启上课与考试提醒</text>
            <text class="row-sub">上课按单双周提醒 · 期末考前 1 天与 60 分钟自动提醒</text>
          </view>
          <switch :checked="rem.enabled" color="#34C759" @change="onReminderToggle" />
        </view>

        <view v-if="rem.enabled" class="row-sep" />

        <view v-if="rem.enabled" class="lead-row">
          <text class="lead-label">课前提前</text>
          <view class="lead-pills">
            <view
              v-for="m in [5, 10, 15, 30]"
              :key="m"
              class="lpill"
              :class="{ active: rem.defaultLeadMinutes === m }"
              @tap="setLead(m)"
            >
              <text>{{ m }}分</text>
            </view>
          </view>
        </view>

        <view class="row-sep" />

        <view class="dual-btn-row">
          <view class="soft-btn primary" @tap="activateReminders">开启本机通知</view>
          <view class="soft-btn" @tap="exportCalendar">同步手机日历 (.ics)</view>
        </view>
      </view>

      <!-- 2. Schedule & Appearance (iOS Inset Grouped List) -->
      <text class="group-header">课表与外观</text>
      <view class="inset-group">
        <view class="setting-row">
          <text class="row-title">作息时令</text>
          <view class="mini-seg">
            <view
              class="ms-item"
              :class="{ active: store.currentSchedule?.seasonMode === 'winter' }"
              @tap="setSeason('winter')"
            >
              冬令时
            </view>
            <view
              class="ms-item"
              :class="{ active: store.currentSchedule?.seasonMode === 'summer' }"
              @tap="setSeason('summer')"
            >
              夏令时
            </view>
          </view>
        </view>

        <view class="row-sep" />

        <view class="setting-row" @tap="goCustomTimeTable">
          <view class="row-col">
            <text class="row-title">自定义每节课时间</text>
            <text class="row-sub">自由修改每节起止时间与总节数</text>
          </view>
          <text class="row-value">{{ activeSlotsSummary }} ›</text>
        </view>

        <view class="row-sep" />

        <view class="setting-row">
          <text class="row-title">第一周周一</text>
          <picker
            mode="date"
            :value="store.currentSchedule?.semesterStartDate || '2026-09-07'"
            @change="onStartDateChange"
          >
            <text class="row-value">{{ store.currentSchedule?.semesterStartDate }} ›</text>
          </picker>
        </view>

        <view class="row-sep" />

        <view class="setting-row">
          <text class="row-title">深色模式</text>
          <switch :checked="theme.darkMode" color="#34C759" @change="setThemeBool('darkMode', $event)" />
        </view>

        <view class="row-sep" />

        <view class="setting-row">
          <text class="row-title">显示周末</text>
          <switch :checked="theme.showWeekend" color="#34C759" @change="setThemeBool('showWeekend', $event)" />
        </view>

        <view class="row-sep" />

        <view class="setting-row">
          <text class="row-title">显示非本周课程</text>
          <switch
            :checked="theme.showNonCurrentWeek"
            color="#34C759"
            @change="setThemeBool('showNonCurrentWeek', $event)"
          />
        </view>

        <view class="row-sep" />

        <view class="palette-row">
          <text class="row-title">配色风格</text>
          <view class="pal-dots-row">
            <view
              v-for="(pal, key) in palettes"
              :key="key"
              class="pal-pill"
              :class="{ active: theme.paletteId === key }"
              @tap="setPalette(key)"
            >
              <view class="pal-swatch" :style="{ backgroundColor: pal.colors[0] }" />
              <text class="pal-txt">{{ pal.name.slice(0, 2) }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 3. Multi-Schedule & Class Share -->
      <text class="group-header">多课表与分享</text>
      <view class="inset-group">
        <view
          v-for="(s, idx) in store.schedules"
          :key="s.id"
          class="setting-row"
          @tap="store.switchSchedule(s.id)"
        >
          <view class="row-col">
            <text class="row-title">{{ s.name }}</text>
            <text class="row-sub">{{ s.courses.length }} 门课程</text>
          </view>
          <text v-if="s.id === store.currentSchedule?.id" class="check-blue">✓</text>
          <text v-else class="del-red" @tap.stop="confirmDeleteSchedule(s.id)">删除</text>
        </view>

        <view class="row-sep" />

        <view class="dual-btn-row">
          <view class="soft-btn" @tap="createBlankSchedule">+ 新建课表</view>
          <view class="soft-btn primary" @tap="shareMySchedule">生成 6 位分享码</view>
        </view>
      </view>

      <!-- 4. Cross-Platform Cloud Sync Account -->
      <text class="group-header">微信 / iOS / Android 云互通</text>
      <view class="inset-group">
        <view class="setting-row">
          <view class="row-col">
            <text class="row-title">
              {{ store.user ? store.user.nickname : '未登录云同步' }}
            </text>
            <text class="row-sub">
              {{ store.user ? `已连通三端云端 · ${store.user.username}` : '登录后小程序与 App 课表实时互通' }}
            </text>
          </view>
          <text v-if="store.user" class="del-red" @tap="store.logout()">退出</text>
        </view>

        <view class="row-sep" />

        <view v-if="!store.user" class="dual-btn-row">
          <view class="soft-btn primary" @tap="quickWechatLogin">微信一键互通</view>
          <view class="soft-btn" @tap="showAuthModal = true">账号登录 / 注册</view>
        </view>
        <view v-else class="dual-btn-row">
          <view class="soft-btn primary" @tap="manualCloudSync">☁️ 立即双向同步</view>
        </view>
      </view>

      <!-- 5. Optional Extra Tools Link -->
      <view class="inset-group mt20">
        <view class="setting-row" @tap="goExtraTools">
          <text class="row-title">考试倒计时 · 双人空课对比</text>
          <text class="row-value">›</text>
        </view>
      </view>

      <view class="bottom-spacer" />
    </view>

    <!-- Login / Register Modal -->
    <view v-if="showAuthModal" class="modal-mask" @tap="showAuthModal = false">
      <view class="modal-card" @tap.stop>
        <text class="modal-title">{{ authMode === 'login' ? '登录三端云账号' : '注册三端云账号' }}</text>
        <input v-model="authForm.username" class="input" placeholder="用户名或手机号（至少3位）" />
        <input v-model="authForm.password" class="input" password placeholder="密码（至少6位）" />
        <input v-if="authMode === 'register'" v-model="authForm.nickname" class="input" placeholder="昵称（选填）" />
        <view class="btn-primary-full" @tap="submitAuth">
          {{ authMode === 'login' ? '登录并同步' : '注册并开启三端互通' }}
        </view>
        <text class="switch-link" @tap="authMode = authMode === 'login' ? 'register' : 'login'">
          {{ authMode === 'login' ? '没有账号？点击注册' : '已有账号？直接登录' }}
        </text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { COLOR_PALETTES, getActiveTimeSlots, type SeasonMode, type ThemeSettings } from '@qingke/core';
import { useAppStore } from '../../stores/app';
import {
  exportScheduleIcsLocally,
  registerPlatformClassReminders,
} from '../../utils/platform';

const store = useAppStore();
const theme = computed(() => store.preferences.theme);
const rem = computed(() => store.preferences.reminder);
const palettes = COLOR_PALETTES;
const activeSlotsSummary = computed(() => {
  const sch = store.currentSchedule;
  if (!sch) return '12节';
  const slots = getActiveTimeSlots(sch);
  return `${slots.length}节 · ${slots[0]?.startTime || '08:00'}起`;
});

const showAuthModal = ref(false);
const authMode = ref<'login' | 'register'>('login');
const authForm = reactive({ username: '', password: '', nickname: '' });

function onReminderToggle(e: unknown) {
  const val = Boolean((e as { detail?: { value?: boolean } })?.detail?.value);
  store.updatePreferences({
    reminder: { ...store.preferences.reminder, enabled: val },
  });
}

function setLead(minutes: number) {
  store.updatePreferences({
    reminder: { ...store.preferences.reminder, defaultLeadMinutes: minutes },
  });
  uni.showToast({ title: `课前 ${minutes} 分钟提醒`, icon: 'none' });
}

async function activateReminders() {
  const msg = await registerPlatformClassReminders(store.upcomingReminders);
  uni.showToast({ title: msg, icon: 'none', duration: 2500 });
}

function exportCalendar() {
  const sch = store.currentSchedule;
  if (!sch) return;
  exportScheduleIcsLocally(sch, rem.value.defaultLeadMinutes, rem.value.holidayDates, store.exams);
}

function setSeason(season: SeasonMode) {
  store.updateScheduleMeta({ seasonMode: season });
  uni.showToast({ title: season === 'summer' ? '已切换夏令时' : '已切换冬令时', icon: 'none' });
}

function onStartDateChange(e: { detail?: { value?: string } }) {
  if (e.detail?.value) store.updateScheduleMeta({ semesterStartDate: e.detail.value });
}

function setThemeBool(
  key: 'darkMode' | 'showWeekend' | 'showNonCurrentWeek',
  e: unknown
) {
  const val = Boolean((e as { detail?: { value?: boolean } })?.detail?.value);
  store.updatePreferences({
    theme: { ...store.preferences.theme, [key]: val },
  });
}

function setPalette(key: string) {
  store.updatePreferences({
    theme: { ...store.preferences.theme, paletteId: key as ThemeSettings['paletteId'] },
  });
}

function createBlankSchedule() {
  store.createNewSchedule(`课表 ${store.schedules.length + 1}`);
  uni.showToast({ title: '已新建课表', icon: 'success' });
}

function confirmDeleteSchedule(id: string) {
  uni.showModal({
    title: '删除课表',
    content: '确定删除该课表吗？',
    confirmColor: '#FF3B30',
    success: async (res) => {
      if (res.confirm) {
        try {
          await store.deleteSchedule(id);
        } catch (err) {
          uni.showToast({ title: err instanceof Error ? err.message : '无法删除', icon: 'none' });
        }
      }
    },
  });
}

async function shareMySchedule() {
  try {
    const code = await store.generateClassShareCode();
    uni.setClipboardData({
      data: code,
      success: () => uni.showToast({ title: `分享码 ${code} 已复制`, icon: 'success', duration: 2400 }),
    });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '生成失败', icon: 'none' });
  }
}

async function quickWechatLogin() {
  try {
    await store.loginWithWechat();
    uni.showToast({ title: '三端云互通已开启', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '连接失败', icon: 'none' });
  }
}

async function submitAuth() {
  try {
    if (authMode.value === 'login') {
      await store.loginAccount(authForm.username, authForm.password);
    } else {
      await store.registerAccount(authForm.username, authForm.password, authForm.nickname);
    }
    showAuthModal.value = false;
    uni.showToast({ title: '登录成功', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '操作失败', icon: 'none' });
  }
}

async function manualCloudSync() {
  try {
    await store.pushCurrentScheduleToCloud();
    await store.pullFromCloud();
    uni.showToast({ title: '云端数据已同步', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '同步失败', icon: 'none' });
  }
}

function goCustomTimeTable() {
  uni.navigateTo({ url: '/pages/timetable-edit/index' });
}

function goExtraTools() {
  uni.navigateTo({ url: '/pages/tools/index' });
}
</script>

<style lang="scss" scoped>
.settings-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f5f5f7;
  color: #1d1d1f;

  &.is-dark {
    background: #000000;
    color: #f5f5f7;
    .large-title,
    .row-title,
    .modal-title {
      color: #f5f5f7;
    }
    .inset-group,
    .modal-card {
      background: #1c1c1e;
    }
    .soft-btn,
    .lpill,
    .mini-seg,
    .pal-pill,
    .input {
      background: #2c2c2e;
      color: #f5f5f7;
    }
    .ms-item.active {
      background: #3a3a3c;
      color: #ffffff;
    }
  }
}

.apple-header {
  padding: calc(var(--status-bar-height) + 28rpx) 32rpx 14rpx;
}

.large-title {
  font-size: 56rpx;
  font-weight: 800;
  letter-spacing: -1.5rpx;
  color: #1d1d1f;
}

.page-body {
  flex: 1;
  padding: 0 28rpx calc(160rpx + env(safe-area-inset-bottom));
}

.group-header {
  display: block;
  font-size: 23rpx;
  font-weight: 600;
  color: #86868b;
  margin: 26rpx 0 12rpx 18rpx;
}

.inset-group {
  background: #ffffff;
  border-radius: 30rpx;
  padding: 6rpx 26rpx;
  box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.03);

  &.mt20 {
    margin-top: 26rpx;
  }
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 92rpx;
  padding: 16rpx 0;
}

.row-col {
  display: flex;
  flex-direction: column;
}

.row-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1d1d1f;
}

.row-sub {
  font-size: 21rpx;
  color: #86868b;
  margin-top: 4rpx;
}

.row-value {
  font-size: 26rpx;
  color: #86868b;
}

.row-sep {
  height: 1rpx;
  background: rgba(142, 142, 147, 0.16);
}

.lead-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 0;
}

.lead-label {
  font-size: 26rpx;
  color: #6e6e73;
}

.lead-pills {
  display: flex;
  gap: 10rpx;
}

.lpill {
  padding: 10rpx 20rpx;
  border-radius: 999rpx;
  background: #f5f5f7;
  font-size: 23rpx;
  font-weight: 600;
  color: #3a3a3c;

  &.active {
    background: #0071e3;
    color: #ffffff;
  }
}

.dual-btn-row {
  display: flex;
  gap: 14rpx;
  padding: 20rpx 0;
}

.soft-btn {
  flex: 1;
  text-align: center;
  padding: 20rpx 10rpx;
  border-radius: 20rpx;
  background: #f5f5f7;
  color: #1d1d1f;
  font-size: 25rpx;
  font-weight: 600;
  transition: transform 0.16s ease;

  &:active {
    transform: scale(0.96);
  }

  &.primary {
    background: rgba(0, 113, 227, 0.12);
    color: #0071e3;
  }
}

.mini-seg {
  display: flex;
  padding: 4rpx;
  border-radius: 14rpx;
  background: #f5f5f7;
}

.ms-item {
  padding: 8rpx 20rpx;
  border-radius: 10rpx;
  font-size: 23rpx;
  color: #6e6e73;

  &.active {
    background: #ffffff;
    color: #1d1d1f;
    font-weight: 700;
    box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.08);
  }
}

.palette-row {
  padding: 20rpx 0;
}

.pal-dots-row {
  display: flex;
  gap: 10rpx;
  margin-top: 14rpx;
}

.pal-pill {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  padding: 12rpx 6rpx;
  border-radius: 16rpx;
  background: #f5f5f7;
  border: 2rpx solid transparent;

  &.active {
    border-color: #0071e3;
    background: rgba(0, 113, 227, 0.08);
  }
}

.pal-swatch {
  width: 28rpx;
  height: 28rpx;
  border-radius: 50%;
}

.pal-txt {
  font-size: 20rpx;
  font-weight: 600;
}

.check-blue {
  font-size: 32rpx;
  font-weight: 800;
  color: #0071e3;
}

.del-red {
  font-size: 24rpx;
  color: #ff3b30;
}

.bottom-spacer {
  height: 70rpx;
}

.modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(6px);
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 36rpx;
}

.modal-card {
  width: 100%;
  background: #ffffff;
  border-radius: 34rpx;
  padding: 34rpx 28rpx;
}

.modal-title {
  display: block;
  font-size: 32rpx;
  font-weight: 700;
  margin-bottom: 20rpx;
}

.input {
  height: 82rpx;
  line-height: 82rpx;
  padding: 0 22rpx;
  border-radius: 18rpx;
  background: #f5f5f7;
  font-size: 26rpx;
  margin-bottom: 14rpx;
}

.btn-primary-full {
  height: 84rpx;
  line-height: 84rpx;
  text-align: center;
  border-radius: 20rpx;
  background: #0071e3;
  color: #ffffff;
  font-size: 27rpx;
  font-weight: 700;
  margin-top: 8rpx;
}

.switch-link {
  display: block;
  text-align: center;
  margin-top: 20rpx;
  font-size: 24rpx;
  color: #0071e3;
}
</style>
