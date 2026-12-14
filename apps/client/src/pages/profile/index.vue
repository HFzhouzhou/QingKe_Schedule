<template>
  <view class="profile-page" :class="{ 'is-dark': theme.darkMode }">
    <!-- 1. Multi-Platform Cloud Sync Account Card -->
    <view class="account-card">
      <view class="acc-top">
        <view class="avatar">
          <text>{{ store.user ? store.user.nickname.slice(0, 1) : '轻' }}</text>
        </view>
        <view class="acc-info">
          <text class="acc-name">{{ store.user ? store.user.nickname : '本地离线模式' }}</text>
          <text class="acc-sub">
            {{
              store.user
                ? `账号：${store.user.username} · 三端云互通已开启`
                : '登录即可实时同步 微信小程序 / iOS / Android 课表与笔记'
            }}
          </text>
        </view>
        <view v-if="store.user" class="acc-logout" @tap="store.logout()">退出</view>
      </view>

      <view v-if="!store.user" class="acc-actions">
        <view class="acc-btn primary" @tap="quickWechatLogin">微信一键登录互通</view>
        <view class="acc-btn ghost" @tap="showAuthModal = true">账号密码登录 / 注册</view>
      </view>
      <view v-else class="acc-actions">
        <view class="acc-btn primary" @tap="manualCloudSync">☁️ 立即双向云同步</view>
        <view class="acc-btn ghost" @tap="showServerModal = true">云端服务器设置</view>
      </view>
    </view>

    <!-- 2. Multi-Schedule Manager & Semester Settings -->
    <view class="card">
      <view class="row-between">
        <text class="card-title no-mb">📚 多课表管理（{{ store.schedules.length }}）</text>
        <text class="link-btn" @tap="createBlankSchedule">+ 新建课表</text>
      </view>

      <view class="schedule-list">
        <view
          v-for="s in store.schedules"
          :key="s.id"
          class="sch-item"
          :class="{ current: s.id === store.currentSchedule?.id }"
          @tap="store.switchSchedule(s.id)"
        >
          <view class="sch-left">
            <text class="sch-name">{{ s.name }}</text>
            <text class="sch-meta">
              {{ s.courses.length }} 门课 · 开学 {{ s.semesterStartDate }} · 共 {{ s.totalWeeks }} 周
            </text>
          </view>
          <view class="sch-right">
            <text v-if="s.id === store.currentSchedule?.id" class="tag-cur">使用中</text>
            <text
              v-else
              class="del-link"
              @tap.stop="confirmDeleteSchedule(s.id)"
            >
              删除
            </text>
          </view>
        </view>
      </view>

      <!-- Current Semester Config -->
      <view v-if="store.currentSchedule" class="meta-editor">
        <view class="meta-row">
          <text class="mlabel">第一周周一日期</text>
          <picker
            mode="date"
            :value="store.currentSchedule.semesterStartDate"
            @change="onSemesterStartChange"
          >
            <view class="mpicker">{{ store.currentSchedule.semesterStartDate }} ▾</view>
          </picker>
        </view>
        <view class="meta-row">
          <text class="mlabel">学期总周数</text>
          <view class="stepper">
            <text class="step-btn" @tap="changeTotalWeeks(-1)">-</text>
            <text class="step-val">{{ store.currentSchedule.totalWeeks }} 周</text>
            <text class="step-btn" @tap="changeTotalWeeks(1)">+</text>
          </view>
        </view>
      </view>
    </view>

    <!-- 3. Winter / Summer Time & Bell Schedule Templates -->
    <view class="card">
      <text class="card-title">⏱️ 作息时间与冬/夏令时切换</text>
      <view class="season-row">
        <view
          class="season-pill"
          :class="{ active: store.currentSchedule?.seasonMode === 'winter' }"
          @tap="setSeason('winter')"
        >
          ❄️ 冬令时（下午 14:00）
        </view>
        <view
          class="season-pill"
          :class="{ active: store.currentSchedule?.seasonMode === 'summer' }"
          @tap="setSeason('summer')"
        >
          ☀️ 夏令时（下午 14:30）
        </view>
      </view>

      <view class="tpl-list">
        <view
          v-for="tpl in templates"
          :key="tpl.id"
          class="tpl-item"
          :class="{ active: store.currentSchedule?.timeTable.id === tpl.id }"
          @tap="selectTemplate(tpl.id)"
        >
          <text class="tpl-name">{{ tpl.name }}</text>
          <text class="tpl-check">
            {{ store.currentSchedule?.timeTable.id === tpl.id ? '✓' : '' }}
          </text>
        </view>
      </view>
    </view>

    <!-- 4. Visual Theme & Customization Studio -->
    <view class="card">
      <text class="card-title">🎨 个性化外观与壁纸工作室</text>

      <text class="sub-label">课程色卡主题</text>
      <view class="palette-grid">
        <view
          v-for="(pal, key) in palettes"
          :key="key"
          class="pal-card"
          :class="{ active: theme.paletteId === key }"
          @tap="setPalette(key)"
        >
          <view class="pal-dots">
            <view
              v-for="c in pal.colors.slice(0, 4)"
              :key="c"
              class="pdot"
              :style="{ backgroundColor: c }"
            />
          </view>
          <text class="pal-name">{{ pal.name }}</text>
        </view>
      </view>

      <view class="toggle-list">
        <view class="trow">
          <text>深色护眼模式（Dark Mode）</text>
          <switch :checked="theme.darkMode" color="#3B7BFF" @change="setThemeBool('darkMode', $event)" />
        </view>
        <view class="trow">
          <text>显示周六与周日</text>
          <switch :checked="theme.showWeekend" color="#3B7BFF" @change="setThemeBool('showWeekend', $event)" />
        </view>
        <view class="trow">
          <text>显示非本周课程（浅色预览）</text>
          <switch :checked="theme.showNonCurrentWeek" color="#3B7BFF" @change="setThemeBool('showNonCurrentWeek', $event)" />
        </view>
        <view class="trow">
          <text>课表卡片显示教师姓名</text>
          <switch :checked="theme.showTeacher" color="#3B7BFF" @change="setThemeBool('showTeacher', $event)" />
        </view>
        <view class="trow">
          <text>左侧时间轴显示上下课时间</text>
          <switch :checked="theme.showTimeRail" color="#3B7BFF" @change="setThemeBool('showTimeRail', $event)" />
        </view>
      </view>

      <view class="slider-row">
        <text class="sub-label">卡片透明度：{{ Math.round(theme.cardOpacity * 100) }}%</text>
        <slider
          :value="Math.round(theme.cardOpacity * 100)"
          min="55"
          max="100"
          activeColor="#3B7BFF"
          @change="onOpacityChange"
        />
      </view>

      <view class="wallpaper-btns">
        <view class="wp-btn" @tap="pickWallpaper">🖼️ 自定义课表壁纸</view>
        <view v-if="theme.backgroundImage" class="wp-btn clear" @tap="clearWallpaper">
          清除壁纸
        </view>
      </view>
    </view>

    <!-- Cloud Server Config Entry -->
    <view class="card mini-card" @tap="showServerModal = true">
      <view class="row-between">
        <text class="row-text">⚙️ 云端三端同步服务器地址</text>
        <text class="server-url-hint">{{ serverUrl }}</text>
      </view>
    </view>

    <!-- ============ Login / Register Modal ============ -->
    <view v-if="showAuthModal" class="modal-mask" @tap="showAuthModal = false">
      <view class="modal-card" @tap.stop>
        <text class="modal-title">{{ authMode === 'login' ? '账号密码登录' : '注册三端互通账号' }}</text>
        <input v-model="authForm.username" class="input" placeholder="手机号或用户名（至少3位）" />
        <input
          v-model="authForm.password"
          class="input"
          password
          placeholder="密码（至少6位）"
        />
        <input
          v-if="authMode === 'register'"
          v-model="authForm.nickname"
          class="input"
          placeholder="显示昵称（选填）"
        />
        <view class="btn-primary-full" @tap="submitAuth">
          {{ authMode === 'login' ? '登录并同步云端课表' : '注册并开启三端互通' }}
        </view>
        <text
          class="switch-auth"
          @tap="authMode = authMode === 'login' ? 'register' : 'login'"
        >
          {{ authMode === 'login' ? '还没有账号？立即注册' : '已有账号？直接登录' }}
        </text>
      </view>
    </view>

    <!-- ============ Cloud Server URL Modal ============ -->
    <view v-if="showServerModal" class="modal-mask" @tap="showServerModal = false">
      <view class="modal-card" @tap.stop>
        <text class="modal-title">云端同步服务器地址</text>
        <text class="modal-desc">
          本地调试默认 http://127.0.0.1:3456；部署上线后填写您的 HTTPS 域名即可让微信小程序、iOS、Android 实时云端互通。
        </text>
        <input v-model="serverUrlInput" class="input" placeholder="https://api.your-domain.com" />
        <view class="btn-primary-full" @tap="saveServerUrl">保存服务器地址</view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { COLOR_PALETTES, TIME_TABLE_TEMPLATES, type SeasonMode, type ThemeSettings } from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { getServerBaseUrl, setServerBaseUrl } from '../../utils/api';

const store = useAppStore();
const theme = computed(() => store.preferences.theme);
const palettes = COLOR_PALETTES;
const templates = TIME_TABLE_TEMPLATES;

const showAuthModal = ref(false);
const showServerModal = ref(false);
const authMode = ref<'login' | 'register'>('login');
const authForm = reactive({ username: '', password: '', nickname: '' });
const serverUrl = ref(getServerBaseUrl());
const serverUrlInput = ref(serverUrl.value);

async function quickWechatLogin() {
  try {
    await store.loginWithWechat();
    uni.showToast({ title: '微信三端云互通已开启', icon: 'success' });
  } catch (err) {
    uni.showToast({
      title: err instanceof Error ? err.message : '请先启动后端服务',
      icon: 'none',
      duration: 2800,
    });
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
    uni.showToast({ title: '登录成功，已开启三端互通', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '操作失败', icon: 'none' });
  }
}

async function manualCloudSync() {
  try {
    await store.pushCurrentScheduleToCloud();
    await store.pullFromCloud();
    uni.showToast({ title: '三端云端数据已同步', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '同步失败', icon: 'none' });
  }
}

function saveServerUrl() {
  setServerBaseUrl(serverUrlInput.value);
  serverUrl.value = getServerBaseUrl();
  showServerModal.value = false;
  uni.showToast({ title: '云服务地址已更新', icon: 'success' });
}

function createBlankSchedule() {
  const num = store.schedules.length + 1;
  store.createNewSchedule(`课表 ${num}（新学期）`);
  uni.showToast({ title: '已新建并切换课表', icon: 'success' });
}

function confirmDeleteSchedule(id: string) {
  uni.showModal({
    title: '删除课表',
    content: '确定删除这张课表吗？',
    confirmColor: '#E11D48',
    success: async (res) => {
      if (res.confirm) {
        try {
          await store.deleteSchedule(id);
          uni.showToast({ title: '已删除', icon: 'success' });
        } catch (err) {
          uni.showToast({ title: err instanceof Error ? err.message : '无法删除', icon: 'none' });
        }
      }
    },
  });
}

function onSemesterStartChange(e: { detail?: { value?: string } }) {
  if (e.detail?.value) {
    store.updateScheduleMeta({ semesterStartDate: e.detail.value });
  }
}

function changeTotalWeeks(delta: number) {
  const cur = store.currentSchedule?.totalWeeks || 18;
  const next = Math.max(8, Math.min(26, cur + delta));
  store.updateScheduleMeta({ totalWeeks: next });
}

function setSeason(season: SeasonMode) {
  store.updateScheduleMeta({ seasonMode: season });
  uni.showToast({
    title: season === 'summer' ? '已切换至夏令时作息' : '已切换至冬令时作息',
    icon: 'none',
  });
}

function selectTemplate(id: string) {
  store.updateScheduleMeta({ timeTableId: id });
  uni.showToast({ title: '作息时间表已更新', icon: 'success' });
}

function setPalette(key: string) {
  store.updatePreferences({
    theme: {
      ...store.preferences.theme,
      paletteId: key as ThemeSettings['paletteId'],
    },
  });
}

function setThemeBool(
  key: 'darkMode' | 'showWeekend' | 'showNonCurrentWeek' | 'showTeacher' | 'showTimeRail',
  e: unknown
) {
  const detail = (e as { detail?: { value?: boolean } })?.detail;
  store.updatePreferences({
    theme: {
      ...store.preferences.theme,
      [key]: Boolean(detail?.value),
    },
  });
}

function onOpacityChange(e: { detail?: { value?: number } }) {
  const val = Number(e.detail?.value ?? 92) / 100;
  store.updatePreferences({
    theme: { ...store.preferences.theme, cardOpacity: val },
  });
}

function pickWallpaper() {
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    success: (res) => {
      const path = res.tempFilePaths?.[0];
      if (path) {
        store.updatePreferences({
          theme: { ...store.preferences.theme, backgroundImage: path },
        });
        uni.showToast({ title: '课表壁纸已应用', icon: 'success' });
      }
    },
  });
}

function clearWallpaper() {
  store.updatePreferences({
    theme: { ...store.preferences.theme, backgroundImage: null },
  });
}
</script>

<style lang="scss" scoped>
.profile-page {
  padding: 20rpx 24rpx 60rpx;
  min-height: 100vh;
  background: #f5f7fb;

  &.is-dark {
    background: #0f172a;
    color: #f1f5f9;
    .card,
    .modal-card {
      background: #1e293b;
    }
    .card-title,
    .sch-name,
    .tpl-name,
    .modal-title {
      color: #f8fafc;
    }
    .sch-item,
    .tpl-item,
    .pal-card,
    .input,
    .mpicker {
      background: #0f172a;
      border-color: #334155;
      color: #f8fafc;
    }
  }
}

.account-card {
  background: linear-gradient(135deg, #1d4ed8 0%, #4338ca 100%);
  border-radius: 26rpx;
  padding: 28rpx;
  color: #ffffff;
  margin-bottom: 20rpx;
}

.acc-top {
  display: flex;
  align-items: center;
  gap: 18rpx;
}

.avatar {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 38rpx;
  font-weight: 800;
}

.acc-info {
  flex: 1;
}

.acc-name {
  display: block;
  font-size: 32rpx;
  font-weight: 700;
}

.acc-sub {
  display: block;
  font-size: 21rpx;
  opacity: 0.88;
  margin-top: 6rpx;
}

.acc-logout {
  font-size: 23rpx;
  padding: 8rpx 18rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.18);
}

.acc-actions {
  display: flex;
  gap: 14rpx;
  margin-top: 22rpx;
}

.acc-btn {
  flex: 1;
  text-align: center;
  padding: 16rpx 10rpx;
  border-radius: 14rpx;
  font-size: 24rpx;
  font-weight: 700;

  &.primary {
    background: #ffffff;
    color: #1d4ed8;
  }
  &.ghost {
    background: rgba(255, 255, 255, 0.18);
    color: #ffffff;
  }
}

.card {
  background: #ffffff;
  border-radius: 22rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 4rpx 14rpx rgba(15, 23, 42, 0.04);
}

.mini-card {
  padding: 22rpx 24rpx;
}

.card-title {
  display: block;
  font-size: 29rpx;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 16rpx;

  &.no-mb {
    margin-bottom: 0;
  }
}

.row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.link-btn {
  font-size: 25rpx;
  color: #3b7bff;
  font-weight: 700;
}

.schedule-list {
  margin-top: 16rpx;
}

.sch-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 18rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  border: 2rpx solid transparent;
  margin-bottom: 12rpx;

  &.current {
    border-color: #3b7bff;
    background: #eef4ff;
  }
}

.sch-name {
  display: block;
  font-size: 27rpx;
  font-weight: 700;
  color: #0f172a;
}

.sch-meta {
  display: block;
  font-size: 21rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.tag-cur {
  font-size: 21rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: #3b7bff;
  color: #ffffff;
  font-weight: 600;
}

.del-link {
  font-size: 23rpx;
  color: #e11d48;
}

.meta-editor {
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx dashed #cbd5e1;
}

.meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14rpx;
}

.mlabel {
  font-size: 25rpx;
  color: #475569;
}

.mpicker {
  padding: 10rpx 20rpx;
  border-radius: 12rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 25rpx;
  font-weight: 600;
}

.stepper {
  display: flex;
  align-items: center;
  gap: 18rpx;
}

.step-btn {
  width: 52rpx;
  height: 52rpx;
  line-height: 52rpx;
  text-align: center;
  border-radius: 12rpx;
  background: #eef4ff;
  color: #3b7bff;
  font-weight: 700;
  font-size: 30rpx;
}

.step-val {
  font-size: 26rpx;
  font-weight: 700;
}

.season-row {
  display: flex;
  gap: 12rpx;
  margin-bottom: 16rpx;
}

.season-pill {
  flex: 1;
  text-align: center;
  padding: 16rpx 10rpx;
  border-radius: 14rpx;
  background: #f1f5f9;
  color: #475569;
  font-size: 23rpx;
  font-weight: 600;

  &.active {
    background: #3b7bff;
    color: #ffffff;
  }
}

.tpl-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16rpx 18rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  margin-bottom: 10rpx;

  &.active {
    border: 2rpx solid #3b7bff;
    background: #eef4ff;
  }
}

.tpl-name {
  font-size: 24rpx;
  color: #1e293b;
}

.tpl-check {
  color: #3b7bff;
  font-weight: 800;
}

.sub-label {
  display: block;
  font-size: 23rpx;
  color: #64748b;
  margin-bottom: 10rpx;
}

.palette-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-bottom: 18rpx;
}

.pal-card {
  width: 31%;
  padding: 14rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 2rpx solid transparent;

  &.active {
    border-color: #3b7bff;
    background: #eef4ff;
  }
}

.pal-dots {
  display: flex;
  gap: 6rpx;
  margin-bottom: 8rpx;
}

.pdot {
  width: 24rpx;
  height: 24rpx;
  border-radius: 50%;
}

.pal-name {
  font-size: 22rpx;
  font-weight: 600;
}

.trow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14rpx 0;
  border-bottom: 1rpx solid #f1f5f9;
  font-size: 26rpx;
}

.slider-row {
  margin-top: 16rpx;
}

.wallpaper-btns {
  display: flex;
  gap: 14rpx;
  margin-top: 14rpx;
}

.wp-btn {
  flex: 1;
  text-align: center;
  padding: 18rpx;
  border-radius: 14rpx;
  background: #eef4ff;
  color: #3b7bff;
  font-size: 25rpx;
  font-weight: 600;

  &.clear {
    background: #ffe4e6;
    color: #e11d48;
  }
}

.row-text {
  font-size: 26rpx;
  font-weight: 600;
}

.server-url-hint {
  font-size: 22rpx;
  color: #64748b;
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32rpx;
}

.modal-card {
  width: 100%;
  background: #ffffff;
  border-radius: 26rpx;
  padding: 32rpx 28rpx;
}

.modal-title {
  display: block;
  font-size: 32rpx;
  font-weight: 700;
  margin-bottom: 14rpx;
}

.modal-desc {
  display: block;
  font-size: 23rpx;
  color: #64748b;
  line-height: 1.5;
  margin-bottom: 18rpx;
}

.input {
  height: 80rpx;
  line-height: 80rpx;
  padding: 0 20rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 26rpx;
  margin-bottom: 14rpx;
}

.btn-primary-full {
  height: 84rpx;
  line-height: 84rpx;
  text-align: center;
  border-radius: 16rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
  margin-top: 8rpx;
}

.switch-auth {
  display: block;
  text-align: center;
  margin-top: 20rpx;
  font-size: 24rpx;
  color: #3b7bff;
}
</style>
