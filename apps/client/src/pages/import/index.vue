<template>
  <view class="sync-page" :class="{ 'is-dark': theme.darkMode }">
    <!-- Large Apple Header -->
    <view class="apple-header">
      <text class="large-title">同步教务</text>
      <text class="large-sub">任意学校输入教务网址，点开课表页一键自适应识别</text>
    </view>

    <scroll-view scroll-y class="page-scroll" :show-scrollbar="false">
      <!-- 1. Saved School: 1-Tap Fast Repeat Sync Card -->
      <view v-if="savedBinding" class="fast-sync-card anim-rise">
        <view class="fs-top">
          <view class="fs-badge">已记住学校入口</view>
          <text class="fs-time">{{ lastSyncText }}</text>
        </view>
        <text class="fs-school">{{ savedBinding.schoolName }}</text>
        <text class="fs-url">{{ savedBinding.lastScheduleUrl || savedBinding.portalUrl || '演示教务通道' }}</text>
        <view class="fs-cta" @tap="openSavedSchoolFast">
          <text>⚡ 快捷同步最新课表</text>
        </view>
      </view>

      <!-- 2. Core Custom URL Adaptive Recognition Card -->
      <view class="apple-card anim-rise" style="animation-delay: 60ms">
        <text class="card-heading">输入任意学校教务网址</text>
        <text class="card-caption">
          无论你的学校是否在内置列表里，直接输入教务系统网址，登录后打开课表页点击底部「自适应识别」即可自动导入并记住该校。
        </text>

        <view class="input-box">
          <text class="input-icon">🌐</text>
          <input
            v-model="urlInput"
            class="url-input"
            placeholder="例如 https://jwxt.xxx.edu.cn"
            confirm-type="go"
            @confirm="openCustomUrlBrowser"
          />
          <text v-if="urlInput" class="clear-x" @tap="urlInput = ''">×</text>
        </view>

        <view class="input-box secondary">
          <text class="input-icon">🏫</text>
          <input
            v-model="schoolNameInput"
            class="url-input"
            placeholder="学校名称（选填，留空将自动从网页识别）"
          />
        </view>

        <view class="primary-btn" @tap="openCustomUrlBrowser">
          <text>打开教务页 · 自适应识别课表</text>
        </view>

        <!-- Instant Interactive Demo Portal Pill -->
        <view class="demo-portal-btn" @tap="openDemoSchoolPortal">
          <text>✨ 打开演示教务门户（体验登录 → 进课表 → 自适应识别）</text>
        </view>
      </view>

      <!-- 3. Quick Pick Built-in Schools (Fills URL in 1 tap) -->
      <view class="apple-card anim-rise" style="animation-delay: 110ms">
        <view class="row-between">
          <text class="card-heading no-mb">常用高校快捷填入</text>
          <text class="muted-count">支持全国检索</text>
        </view>
        <input
          v-model="schoolSearch"
          class="mini-search"
          placeholder="搜学校名自动填入教务网址..."
        />
        <view class="school-chips">
          <view
            v-for="s in quickSchools"
            :key="s.id"
            class="sch-chip"
            @tap="pickBuiltInSchool(s)"
          >
            <text class="sch-chip-name">{{ s.shortName }}</text>
          </view>
        </view>
      </view>

      <!-- 4. Collapsible Minimal Fallbacks (Share Code & Raw Paste) -->
      <view class="apple-card compact anim-rise" style="animation-delay: 160ms">
        <view class="collapse-row" @tap="expandedTool = expandedTool === 'code' ? '' : 'code'">
          <text class="collapse-title">🤝 输入 6 位班级口令 1 秒克隆</text>
          <text class="collapse-arrow">{{ expandedTool === 'code' ? '▴' : '›' }}</text>
        </view>
        <view v-if="expandedTool === 'code'" class="collapse-body">
          <input
            v-model="shareCodeInput"
            class="code-input"
            maxlength="8"
            placeholder="输入同学分享的 6 位口令（如 QK8F2M）"
          />
          <view class="primary-btn sm" @tap="importShareCode">立即克隆课表</view>
        </view>

        <view class="row-divider" />

        <view class="collapse-row" @tap="expandedTool = expandedTool === 'paste' ? '' : 'paste'">
          <text class="collapse-title">📋 粘贴教务网页源码 / CSV / ICS 识别</text>
          <text class="collapse-arrow">{{ expandedTool === 'paste' ? '▴' : '›' }}</text>
        </view>
        <view v-if="expandedTool === 'paste'" class="collapse-body">
          <textarea
            v-model="pasteContent"
            class="paste-area"
            maxlength="-1"
            placeholder="校园内网不方便直连时，复制教务课表网页源码、JSON、CSV 表格或 ICS 内容粘贴到此处即可自适应识别..."
          />
          <view class="primary-btn sm" @tap="parsePastedContent">自适应识别并对比</view>
        </view>
      </view>

      <view class="bottom-spacer" />
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { searchSchools, type SchoolProfile } from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { getServerBaseUrl } from '../../utils/api';

const store = useAppStore();
const theme = computed(() => store.preferences.theme);

const urlInput = ref('');
const schoolNameInput = ref('');
const schoolSearch = ref('');
const expandedTool = ref<'' | 'code' | 'paste'>('');
const shareCodeInput = ref('');
const pasteContent = ref('');

const savedBinding = computed(() => store.currentSchedule?.schoolBinding || null);

const lastSyncText = computed(() => {
  const ts = savedBinding.value?.lastSyncedAt;
  if (!ts) return '点击快捷同步';
  const dt = new Date(ts);
  return `上次 ${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(
    dt.getHours()
  ).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
});

const quickSchools = computed(() =>
  searchSchools(schoolSearch.value)
    .filter((s) => Boolean(s.portalUrl))
    .slice(0, 12)
);

function pickBuiltInSchool(s: SchoolProfile) {
  urlInput.value = s.portalUrl;
  schoolNameInput.value = s.name;
  uni.showToast({ title: `已填入 ${s.shortName} 教务网址`, icon: 'none' });
}

function openSavedSchoolFast() {
  const b = savedBinding.value;
  if (!b) return;
  const target = b.lastScheduleUrl || b.portalUrl || `${getServerBaseUrl()}/api/portal/demo-school?page=timetable`;
  uni.navigateTo({
    url: `/pages/webview-sync/index?url=${encodeURIComponent(target)}&school=${encodeURIComponent(
      b.schoolName
    )}&system=${b.systemType}&fast=1`,
  });
}

function openCustomUrlBrowser() {
  let raw = urlInput.value.trim();
  if (!raw) {
    uni.showToast({ title: '请先输入学校教务网址，或点击体验演示门户', icon: 'none' });
    return;
  }
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('/api/')) {
    raw = `https://${raw}`;
  }
  uni.navigateTo({
    url: `/pages/webview-sync/index?url=${encodeURIComponent(raw)}&school=${encodeURIComponent(
      schoolNameInput.value.trim()
    )}`,
  });
}

function openDemoSchoolPortal() {
  const demoUrl = `${getServerBaseUrl()}/api/portal/demo-school?page=login`;
  uni.navigateTo({
    url: `/pages/webview-sync/index?url=${encodeURIComponent(demoUrl)}&school=${encodeURIComponent(
      '星河大学（演示教务）'
    )}&demo=1`,
  });
}

async function importShareCode() {
  try {
    await store.importByShareCode(shareCodeInput.value);
    shareCodeInput.value = '';
    uni.showToast({ title: '课表克隆成功', icon: 'success' });
    setTimeout(() => uni.switchTab({ url: '/pages/index/index' }), 400);
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '口令无效', icon: 'none' });
  }
}

async function parsePastedContent() {
  try {
    await store.previewOneClickSync({
      mode: 'payload',
      rawContent: pasteContent.value,
      schoolName: schoolNameInput.value.trim() || undefined,
      portalUrl: urlInput.value.trim() || undefined,
    });
    pasteContent.value = '';
    uni.switchTab({ url: '/pages/index/index' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '未识别到课表内容', icon: 'none' });
  }
}
</script>

<style lang="scss" scoped>
.sync-page {
  min-height: 100vh;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f5f5f7;
  color: #1d1d1f;

  &.is-dark {
    background: #000000;
    color: #f5f5f7;
    .large-title,
    .card-heading,
    .collapse-title {
      color: #f5f5f7;
    }
    .apple-card {
      background: #1c1c1e;
    }
    .input-box,
    .mini-search,
    .sch-chip,
    .code-input,
    .paste-area,
    .demo-portal-btn {
      background: #2c2c2e;
      color: #f5f5f7;
    }
  }
}

.apple-header {
  padding: calc(var(--status-bar-height) + 28rpx) 32rpx 18rpx;
}

.large-title {
  display: block;
  font-size: 56rpx;
  font-weight: 800;
  letter-spacing: -1.5rpx;
  color: #1d1d1f;
}

.large-sub {
  display: block;
  font-size: 24rpx;
  color: #86868b;
  margin-top: 8rpx;
}

.page-scroll {
  flex: 1;
  padding: 8rpx 28rpx 0;
}

.fast-sync-card {
  background: linear-gradient(135deg, #0071e3 0%, #2997ff 100%);
  border-radius: 36rpx;
  padding: 30rpx;
  color: #ffffff;
  margin-bottom: 22rpx;
  box-shadow: 0 14rpx 34rpx rgba(0, 113, 227, 0.24);
}

.fs-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14rpx;
}

.fs-badge {
  font-size: 20rpx;
  font-weight: 600;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.22);
}

.fs-time {
  font-size: 21rpx;
  opacity: 0.85;
}

.fs-school {
  display: block;
  font-size: 36rpx;
  font-weight: 700;
}

.fs-url {
  display: block;
  font-size: 22rpx;
  opacity: 0.82;
  margin-top: 6rpx;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fs-cta {
  margin-top: 24rpx;
  text-align: center;
  padding: 22rpx;
  border-radius: 22rpx;
  background: #ffffff;
  color: #0071e3;
  font-size: 28rpx;
  font-weight: 700;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.97);
  }
}

.apple-card {
  background: #ffffff;
  border-radius: 34rpx;
  padding: 30rpx;
  margin-bottom: 22rpx;
  box-shadow: 0 6rpx 24rpx rgba(0, 0, 0, 0.04);

  &.compact {
    padding: 12rpx 30rpx;
  }
}

.card-heading {
  display: block;
  font-size: 32rpx;
  font-weight: 700;
  color: #1d1d1f;
  margin-bottom: 10rpx;

  &.no-mb {
    margin-bottom: 0;
  }
}

.card-caption {
  display: block;
  font-size: 23rpx;
  color: #86868b;
  line-height: 1.55;
  margin-bottom: 22rpx;
}

.input-box {
  display: flex;
  align-items: center;
  gap: 12rpx;
  height: 86rpx;
  padding: 0 22rpx;
  border-radius: 22rpx;
  background: #f5f5f7;
  margin-bottom: 14rpx;

  &.secondary {
    height: 78rpx;
  }
}

.input-icon {
  font-size: 28rpx;
}

.url-input {
  flex: 1;
  font-size: 26rpx;
}

.clear-x {
  font-size: 34rpx;
  color: #8e8e93;
  padding: 0 8rpx;
}

.primary-btn {
  margin-top: 10rpx;
  height: 88rpx;
  line-height: 88rpx;
  text-align: center;
  border-radius: 24rpx;
  background: #0071e3;
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.97);
  }

  &.sm {
    height: 78rpx;
    line-height: 78rpx;
    font-size: 26rpx;
  }
}

.demo-portal-btn {
  margin-top: 16rpx;
  padding: 20rpx;
  border-radius: 22rpx;
  background: #eef5ff;
  color: #0071e3;
  font-size: 23rpx;
  font-weight: 600;
  text-align: center;
}

.row-between {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16rpx;
}

.muted-count {
  font-size: 22rpx;
  color: #86868b;
}

.mini-search {
  height: 72rpx;
  line-height: 72rpx;
  padding: 0 22rpx;
  border-radius: 18rpx;
  background: #f5f5f7;
  font-size: 24rpx;
  margin-bottom: 16rpx;
}

.school-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}

.sch-chip {
  padding: 12rpx 22rpx;
  border-radius: 999rpx;
  background: #f5f5f7;
  font-size: 23rpx;
  font-weight: 600;
  color: #3a3a3c;
  transition: transform 0.15s ease;

  &:active {
    transform: scale(0.94);
  }
}

.collapse-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22rpx 0;
}

.collapse-title {
  font-size: 27rpx;
  font-weight: 600;
  color: #1d1d1f;
}

.collapse-arrow {
  font-size: 32rpx;
  color: #8e8e93;
}

.row-divider {
  height: 1rpx;
  background: rgba(142, 142, 147, 0.18);
}

.collapse-body {
  padding-bottom: 22rpx;
}

.code-input {
  height: 80rpx;
  line-height: 80rpx;
  text-align: center;
  border-radius: 18rpx;
  background: #f5f5f7;
  font-size: 32rpx;
  font-weight: 700;
  letter-spacing: 6rpx;
  margin-bottom: 12rpx;
}

.paste-area {
  width: 100%;
  height: 200rpx;
  padding: 18rpx;
  border-radius: 18rpx;
  background: #f5f5f7;
  font-size: 23rpx;
  margin-bottom: 12rpx;
}

.bottom-spacer {
  height: 60rpx;
}

.anim-rise {
  animation: rise 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(18rpx);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
