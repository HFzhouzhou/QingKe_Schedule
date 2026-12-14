<template>
  <view class="wv-page">
    <view class="wv-banner">
      <text class="wv-title">{{ schoolName }} · 教务直连同步</text>
      <text class="wv-tip">
        请在下方完成学校教务登录（如遇验证码/统一身份认证请手动验证）并进入【个人课表】页，然后点击“提取当前页课表”。
      </text>
    </view>

    <!-- #ifdef APP-PLUS -->
    <web-view :src="targetUrl" @message="onWebViewMessage" />
    <!-- #endif -->

    <!-- #ifndef APP-PLUS -->
    <view class="fallback-card">
      <text class="fb-title">当前运行环境非原生 App WebView</text>
      <text class="fb-desc">
        目标教务地址：{{ targetUrl || '未设置' }}
      </text>
      <text class="fb-desc">
        打包为 iOS / Android App 后，此页面将直接加载学校内网/VPN 教务门户，并注入轻课表专属解析脚本自动识别页面 DOM。
      </text>
      <view class="fb-btn" @tap="copyExtractorScript">复制标准 JS 提取脚本</view>
    </view>
    <!-- #endif -->

    <view class="wv-footer">
      <view class="btn-extract" @tap="triggerExtract">⚡ 提取当前页课表并对比变更</view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { buildWebViewExtractorScript, type AcademicSystemType } from '@qingke/core';
import { useAppStore } from '../../stores/app';

const store = useAppStore();
const targetUrl = ref('');
const systemType = ref<AcademicSystemType>('zhengfang-new');
const schoolName = ref('学校教务系统');

onLoad((query) => {
  targetUrl.value = query?.url ? decodeURIComponent(String(query.url)) : '';
  systemType.value = (query?.system as AcademicSystemType) || 'zhengfang-new';
  schoolName.value = query?.school ? decodeURIComponent(String(query.school)) : '学校教务系统';
});

function triggerExtract() {
  // #ifdef APP-PLUS
  const pages = getCurrentPages();
  const cur = pages[pages.length - 1] as unknown as {
    $getAppWebview?: () => { children: () => Array<{ evalJS: (s: string) => void }> };
  };
  const wv = cur?.$getAppWebview?.()?.children?.()?.[0];
  if (wv) {
    wv.evalJS(buildWebViewExtractorScript(systemType.value));
    return;
  }
  // #endif
  uni.showToast({ title: '请在 App 真机环境执行 WebView 注入提取', icon: 'none' });
}

async function onWebViewMessage(e: { detail?: { data?: Array<Record<string, unknown>> } }) {
  const payload = e.detail?.data?.[0];
  if (!payload) return;

  if (payload.type === 'AUTH_REQUIRED' || payload.type === 'NAVIGATE_HINT') {
    uni.showToast({ title: String(payload.message || '请先进入课表页面'), icon: 'none', duration: 2800 });
    return;
  }

  if (payload.type === 'SCHEDULE_EXTRACTED' && typeof payload.content === 'string') {
    try {
      await store.previewOneClickSync({
        mode: 'payload',
        rawContent: payload.content,
        portalUrl: String(payload.url || targetUrl.value),
        systemType: systemType.value,
        schoolName: schoolName.value,
      });
      uni.showToast({ title: '提取成功！请确认变更合并', icon: 'success' });
      uni.switchTab({ url: '/pages/index/index' });
    } catch (err) {
      uni.showToast({ title: err instanceof Error ? err.message : '解析失败', icon: 'none' });
    }
  }
}

function copyExtractorScript() {
  uni.setClipboardData({
    data: buildWebViewExtractorScript(systemType.value),
    success: () => uni.showToast({ title: '已复制 JS 提取脚本', icon: 'success' }),
  });
}
</script>

<style lang="scss" scoped>
.wv-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f5f7fb;
}

.wv-banner {
  padding: 20rpx 24rpx;
  background: #eff6ff;
  border-bottom: 1rpx solid #dbeafe;
}

.wv-title {
  display: block;
  font-size: 28rpx;
  font-weight: 700;
  color: #1e40af;
}

.wv-tip {
  display: block;
  font-size: 22rpx;
  color: #3b82f6;
  margin-top: 6rpx;
}

.fallback-card {
  margin: 30rpx 24rpx;
  padding: 28rpx;
  border-radius: 22rpx;
  background: #ffffff;
}

.fb-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  margin-bottom: 12rpx;
}

.fb-desc {
  display: block;
  font-size: 24rpx;
  color: #64748b;
  margin-bottom: 12rpx;
  line-height: 1.5;
}

.fb-btn {
  margin-top: 16rpx;
  text-align: center;
  padding: 20rpx;
  border-radius: 14rpx;
  background: #eef4ff;
  color: #3b7bff;
  font-weight: 600;
}

.wv-footer {
  margin-top: auto;
  padding: 20rpx 24rpx 38rpx;
  background: #ffffff;
  border-top: 1rpx solid #e2e8f0;
}

.btn-extract {
  height: 84rpx;
  line-height: 84rpx;
  text-align: center;
  border-radius: 18rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
}
</style>
