<template>
  <view class="browser-page">
    <!-- Apple-style Minimal Browser Top Bar -->
    <view class="browser-bar">
      <view class="bar-btn" @tap="goBack">‹</view>
      <view class="addr-box">
        <input
          v-model="addressBarUrl"
          class="addr-input"
          placeholder="输入任意学校教务网址..."
          confirm-type="go"
          @confirm="navigateToUrl"
        />
        <text class="addr-go" @tap="navigateToUrl">前往</text>
      </view>
      <view class="bar-btn text-btn" @tap="openExternally">外开</view>
    </view>

    <!-- Subtle Guided Pill -->
    <view class="guide-strip">
      <text class="guide-text">
        {{ statusHint }}
      </text>
    </view>

    <!-- Live Portal Viewport -->
    <view class="viewport-wrap">
      <!-- #ifdef APP-PLUS -->
      <web-view :src="activeNativeUrl" @message="onAppWebViewMessage" />
      <!-- #endif -->

      <!-- #ifdef H5 -->
      <view v-if="iframeLoading" class="iframe-loading">
        <view class="spinner" />
        <text class="loading-text">正在加载教务页面...</text>
      </view>
      <iframe
        v-if="activeIframeSrc"
        id="qingke-portal-frame"
        class="h5-iframe"
        :src="activeIframeSrc"
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals"
        frameborder="0"
        @load="onIframeLoad"
      />
      <view v-else class="mp-notice-card">
        <text class="mp-title">请输入学校教务网址</text>
        <text class="mp-desc">在顶部地址栏输入任意学校教务网址点「前往」，或点下方快速体验演示教务门户。</text>
        <view class="mp-btn" @tap="loadDemoPortal">✨ 打开演示教务门户</view>
      </view>
      <!-- #endif -->

      <!-- #ifdef MP-WEIXIN -->
      <view class="mp-notice-card">
        <text class="mp-title">微信小程序教务直连说明</text>
        <text class="mp-desc">
          目标教务网址：{{ activeNativeUrl || '未输入' }}
        </text>
        <text class="mp-desc">
          由于微信官方限制小程序内无法直接打开外部高校域名，请点击下方「粘贴课表源码识别」，或在 iOS / Android App 端直接内置打开该网址并一键识别，三端账号登录即可实时云互通！
        </text>
        <view class="mp-btn" @tap="showPasteFallback = true">📋 粘贴课表源码自适应识别</view>
      </view>
      <!-- #endif -->
    </view>

    <!-- Floating Apple Glassmorphic Action Dock -->
    <view class="floating-dock">
      <view class="dock-btn secondary" @tap="showPasteFallback = true">
        <text>粘贴识别</text>
      </view>
      <view
        class="dock-btn primary"
        :class="{ loading: extracting }"
        @tap="triggerAdaptiveExtract"
      >
        <text class="dock-spark">✨</text>
        <text>{{ extracting ? '正在自适应识别...' : '自适应识别当前页（课表/考试）并应用' }}</text>
      </view>
    </view>

    <!-- Instant Recognition Confirmation Sheet -->
    <view v-if="store.pendingSync" class="sheet-mask" @tap="store.clearPendingSync()">
      <view class="apple-sheet" @tap.stop>
        <view class="sheet-grabber" />
        <text class="sheet-title">✨ 课表自适应识别成功</text>
        <text class="sheet-sub">
          {{ store.pendingSync.schoolName }} · 共识别 {{ store.pendingSync.incomingCourses.length }} 门课程
        </text>

        <view class="diff-pills">
          <text class="dp g">新增 {{ store.pendingSync.diff.added.length }}</text>
          <text class="dp a">变更 {{ store.pendingSync.diff.modified.length }}</text>
          <text class="dp r">移除 {{ store.pendingSync.diff.removed.length }}</text>
        </view>

        <scroll-view scroll-y class="preview-courses">
          <view
            v-for="crs in store.pendingSync.incomingCourses"
            :key="crs.fingerprint"
            class="pc-row"
          >
            <text class="pc-name">{{ crs.name }}</text>
            <text class="pc-meta">
              {{ crs.sessions.map((s) => `周${weekdayNames[s.dayOfWeek]} ${s.startSection}-${s.endSection}节 @${s.room}`).join(' · ') }}
            </text>
          </view>
        </scroll-view>

        <text class="remember-tip">
          ✓ 应用后将自动记住此教务课表网址，下次点击「同步」一键直达！
        </text>

        <view class="sheet-actions">
          <view class="btn-cancel" @tap="store.clearPendingSync()">取消</view>
          <view class="btn-apply" @tap="applyRecognizedSchedule">应用到我的课表</view>
        </view>
      </view>
    </view>

    <!-- Intranet / External Browser Paste Fallback Sheet -->
    <view v-if="showPasteFallback" class="sheet-mask" @tap="showPasteFallback = false">
      <view class="apple-sheet" @tap.stop>
        <view class="sheet-grabber" />
        <text class="sheet-title">粘贴课表页源码自适应识别</text>
        <text class="sheet-sub">
          校园内网或外部浏览器打开课表页后，复制网页 HTML / 课表文本粘贴到下方，同样自动识别并记住该校网址：
        </text>
        <textarea
          v-model="manualHtml"
          class="paste-box"
          maxlength="-1"
          placeholder="粘贴网页 HTML 源码、JSON 或表格文本..."
        />
        <view class="sheet-actions">
          <view class="btn-cancel" @tap="showPasteFallback = false">取消</view>
          <view class="btn-apply" @tap="runManualPasteExtract">立即识别</view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { buildWebViewExtractorScript, type AcademicSystemType } from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { apiRequest, getServerBaseUrl } from '../../utils/api';

const store = useAppStore();
const weekdayNames = ['', '一', '二', '三', '四', '五', '六', '日'];

const addressBarUrl = ref('');
const activeNativeUrl = ref('');
const schoolName = ref('');
const systemType = ref<AcademicSystemType>('generic-table');
const lastLoadedUrl = ref('');
const lastLoadedTitle = ref('');
const extracting = ref(false);
const iframeLoading = ref(false);
const portalSid = ref(`s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
const showPasteFallback = ref(false);
const manualHtml = ref('');
const statusHint = ref('登录并进入【个人课表】页面后，点击下方蓝色按钮即可自适应识别');

const activeIframeSrc = computed(() => {
  const u = activeNativeUrl.value.trim();
  if (!u) return '';
  const serverBase = getServerBaseUrl();
  // Demo portal always resolves against current active server origin
  const demoIdx = u.indexOf('/api/portal/demo-school');
  if (demoIdx >= 0) {
    return `${serverBase}${u.slice(demoIdx)}`;
  }
  if (u.startsWith('/api/portal/')) {
    return `${serverBase}${u}`;
  }
  return `${serverBase}/api/portal/browse?sid=${encodeURIComponent(portalSid.value)}&url=${encodeURIComponent(u)}`;
});

function safeDecode(val: unknown): string {
  if (!val) return '';
  const s = String(val);
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

onLoad((query) => {
  const rawUrl = safeDecode(query?.url);
  const incomingSid = safeDecode(query?.sid);
  const handoffId = safeDecode(query?.handoff);
  schoolName.value = safeDecode(query?.school);
  systemType.value = (query?.system as AcademicSystemType) || 'generic-table';

  if (incomingSid) {
    portalSid.value = incomingSid;
  }
  if (rawUrl) {
    addressBarUrl.value = rawUrl;
    lastLoadedUrl.value = rawUrl;
    // Keep same logged-in sid when loading iframe!
    activeNativeUrl.value = rawUrl;
    iframeLoading.value = !handoffId;
  }
  if (query?.fast === '1') {
    statusHint.value = '已直达上次记住的学校教务入口，核对页面显示课表后点击下方按钮即可快速更新';
  }
  // Handle standalone-tab handoff payload seamlessly (try all captured JSONs + HTML fallback!)
  if (handoffId) {
    statusHint.value = '正在解析已捕获的课表数据...';
    apiRequest<{ content: string; jsonCandidates?: string[]; url: string; title: string }>(
      `/api/portal/handoff/${handoffId}`
    )
      .then((res) => {
        if (res) {
          handleMultiCandidateExtraction(
            res.jsonCandidates || [],
            res.content || '',
            res.url || rawUrl,
            res.title || ''
          );
        }
      })
      .catch(() => {
        uni.showToast({ title: '提取数据已过期，请点下方按钮重新识别', icon: 'none' });
      });
  }
});

function onIframeLoad() {
  iframeLoading.value = false;
}

function loadDemoPortal() {
  const demoUrl = `${getServerBaseUrl()}/api/portal/demo-school?page=login`;
  addressBarUrl.value = demoUrl;
  activeNativeUrl.value = demoUrl;
  lastLoadedUrl.value = demoUrl;
  iframeLoading.value = true;
}

// Listen to H5 iframe postMessage events from our portal bridge
function handleWindowMessage(ev: MessageEvent) {
  const data = ev?.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'QINGKE_JSON_CAPTURED') {
    statusHint.value = '✅ 已捕获教务课表/考试接口数据！点击下方蓝色按钮立即识别应用';
    return;
  }

  if (data.type === 'QINGKE_PAGE_LOADED') {
    iframeLoading.value = false;
    if (data.url) {
      lastLoadedUrl.value = String(data.url);
      if (!String(data.url).includes('/api/portal/browse') && !String(data.url).includes('/p/')) {
        addressBarUrl.value = String(data.url);
      }
    }
    if (data.title) {
      lastLoadedTitle.value = String(data.title);
    }
    return;
  }

  if (data.type === 'AUTH_REQUIRED' || data.type === 'NAVIGATE_HINT') {
    extracting.value = false;
    uni.showToast({
      title: String(data.message || '请先登录并点开课表页后再点击识别'),
      icon: 'none',
      duration: 2800,
    });
    return;
  }

  if (data.type === 'SCHEDULE_EXTRACTED' && typeof data.content === 'string') {
    extracting.value = false;
    handleExtractedHtml(data.content, String(data.url || lastLoadedUrl.value || activeNativeUrl.value), String(data.title || lastLoadedTitle.value));
  }
}

onMounted(() => {
  // #ifdef H5
  if (typeof window !== 'undefined') {
    window.addEventListener('message', handleWindowMessage);
  }
  // #endif
});

onUnmounted(() => {
  // #ifdef H5
  if (typeof window !== 'undefined') {
    window.removeEventListener('message', handleWindowMessage);
  }
  // #endif
});

function navigateToUrl() {
  let u = addressBarUrl.value.trim();
  if (!u) return;
  if (!/^https?:\/\//i.test(u) && !u.startsWith('/api/')) {
    u = `https://${u}`;
    addressBarUrl.value = u;
  }
  activeNativeUrl.value = u;
  lastLoadedUrl.value = u;
  iframeLoading.value = true;
  statusHint.value = '页面加载中… 进入课表页后点击底部按钮自适应识别';
}

function goBack() {
  uni.navigateBack({
    fail: () => uni.switchTab({ url: '/pages/index/index' }),
  });
}

function openExternally() {
  const target = activeNativeUrl.value.trim();
  if (!target) return;
  // #ifdef H5
  if (typeof window !== 'undefined') {
    window.open(target, '_blank');
    return;
  }
  // #endif
  uni.setClipboardData({
    data: target,
    success: () => uni.showToast({ title: '已复制教务网址，请用浏览器打开', icon: 'none' }),
  });
}

function triggerAdaptiveExtract() {
  extracting.value = true;

  // #ifdef APP-PLUS
  try {
    const pages = getCurrentPages();
    const cur = pages[pages.length - 1] as unknown as {
      $getAppWebview?: () => { children: () => Array<{ evalJS: (s: string) => void }> };
    };
    const wv = cur?.$getAppWebview?.()?.children?.()?.[0];
    if (wv) {
      wv.evalJS(buildWebViewExtractorScript(systemType.value));
      setTimeout(() => {
        extracting.value = false;
      }, 3000);
      return;
    }
  } catch {
    extracting.value = false;
  }
  // #endif

  // #ifdef H5
  try {
    const frame = document.getElementById('qingke-portal-frame') as HTMLIFrameElement | null;
    if (frame && frame.contentWindow) {
      // First try direct same-origin extraction (checking captured XHR JSON + nested iframes + DOM HTML!)
      try {
        const win = frame.contentWindow as unknown as {
          __QINGKE_CAPTURED_JSON__?: { content?: string; url?: string };
          document?: Document;
        };
        const doc = frame.contentDocument || win.document;
        const title = doc?.title || lastLoadedTitle.value;
        const curUrl = lastLoadedUrl.value || activeNativeUrl.value;

        // 1. Recursively scan main window + nested iframes (up to depth 4) for ALL captured JSONs + best schedule HTML
        const jsonEntries: Array<{ content: string; itemCount: number }> = [];
        let bestHtml = '';
        let bestScore = -1;

        const scoreHtml = (h: string): number => {
          if (!h) return 0;
          let sc = 0;
          if (/new\s+TaskActivity\s*\(/i.test(h)) sc += 100;
          if (/kbgrid_table_0|timetable_con/i.test(h)) sc += 95;
          if (/id=["']Table1["']/i.test(h)) sc += 95;
          if (/kbcontent|kbtable/i.test(h)) sc += 95;
          if (/考试时间|考场教室|座位号|期末考试/.test(h) && /<table/i.test(h)) sc += 85;
          if (/<table[\s\S]*(?:星期一|周一)/i.test(h)) sc += 65;
          return sc;
        };

        const scanWin = (w: Window, depth: number) => {
          if (depth > 4) return;
          try {
            const qkWin = w as unknown as {
              __QINGKE_CAPTURED_JSONS__?: Array<{ content?: string; itemCount?: number }>;
              __QINGKE_CAPTURED_JSON__?: { content?: string; itemCount?: number };
            };
            if (Array.isArray(qkWin.__QINGKE_CAPTURED_JSONS__)) {
              for (const item of qkWin.__QINGKE_CAPTURED_JSONS__) {
                if (item?.content) {
                  jsonEntries.push({ content: item.content, itemCount: item.itemCount || 1 });
                }
              }
            } else if (qkWin.__QINGKE_CAPTURED_JSON__?.content) {
              jsonEntries.push({
                content: qkWin.__QINGKE_CAPTURED_JSON__.content,
                itemCount: qkWin.__QINGKE_CAPTURED_JSON__.itemCount || 1,
              });
            }

            const d = w.document;
            if (d?.documentElement) {
              const h = d.documentElement.outerHTML;
              const sc = scoreHtml(h);
              if (sc > bestScore) {
                bestScore = sc;
                bestHtml = h;
              }
              const frames = d.querySelectorAll('iframe, frame');
              for (let i = 0; i < frames.length; i++) {
                try {
                  const cw = (frames[i] as HTMLIFrameElement).contentWindow;
                  if (cw) scanWin(cw, depth + 1);
                } catch {
                  // skip cross-origin
                }
              }
            }
          } catch {
            // skip
          }
        };

        scanWin(frame.contentWindow, 0);
        jsonEntries.sort((a, b) => b.itemCount - a.itemCount);
        const jsonCandidates = jsonEntries.map((x) => x.content);

        if (jsonCandidates.length > 0 || bestHtml) {
          extracting.value = false;
          handleMultiCandidateExtraction(jsonCandidates, bestHtml, curUrl, title);
          return;
        }
      } catch {
        // Fallback to postMessage bridge
      }
      frame.contentWindow.postMessage({ type: 'QINGKE_TRIGGER_EXTRACT' }, '*');
      setTimeout(() => {
        if (extracting.value) {
          extracting.value = false;
          uni.showToast({
            title: '请确认页面已显示课表，或点击左侧「粘贴识别」',
            icon: 'none',
          });
        }
      }, 2500);
      return;
    }
  } catch {
    // Fallback
  }
  // #endif

  extracting.value = false;
  showPasteFallback.value = true;
}

function onAppWebViewMessage(e: { detail?: { data?: Array<Record<string, unknown>> } }) {
  const payload = e.detail?.data?.[0];
  extracting.value = false;
  if (!payload) return;
  if (payload.type === 'AUTH_REQUIRED' || payload.type === 'NAVIGATE_HINT') {
    uni.showToast({ title: String(payload.message || '请先打开课表页面'), icon: 'none', duration: 2800 });
    return;
  }
  if (payload.type === 'SCHEDULE_EXTRACTED' && typeof payload.content === 'string') {
    handleExtractedHtml(
      payload.content,
      String(payload.url || activeNativeUrl.value),
      String(payload.title || '')
    );
  }
}

/**
 * Tries every captured XHR JSON candidate first (sorted richest-first!),
 * and cleanly falls back to DOM HTML extraction if none of the JSONs match.
 * Prevents empty auxiliary XHRs (e.g. empty lab schedule) from ever blocking the real timetable!
 */
async function handleMultiCandidateExtraction(
  jsonCandidates: string[],
  domHtml: string,
  pageUrl: string,
  pageTitle: string
) {
  const guessedName =
    schoolName.value.trim() ||
    pageTitle.replace(/教务管理系统|教务系统|个人课表|学期课表|[-_—|].*$/g, '').trim() ||
    '自定义学校教务';

  // 1. Try each captured JSON candidate (courses or exams)
  for (const jsonStr of jsonCandidates) {
    if (!jsonStr || !jsonStr.trim()) continue;
    try {
      await store.previewOneClickSync({
        mode: 'payload',
        rawContent: jsonStr,
        portalUrl: activeNativeUrl.value || pageUrl,
        lastScheduleUrl: pageUrl || activeNativeUrl.value,
        schoolName: guessedName,
      });
      return; // Success! Diff & Confirmation sheet is now open!
    } catch {
      // Try exam JSON on this candidate
      const examRes = await store.syncExamsFromAcademicHtml(jsonStr);
      if (examRes.matched) {
        uni.showToast({
          title: `已同步 ${examRes.totalCount} 场期末考试到课表并开启提醒！`,
          icon: 'success',
          duration: 2400,
        });
        setTimeout(() => uni.switchTab({ url: '/pages/index/index' }), 600);
        return;
      }
    }
  }

  // 2. Fall back to DOM HTML extraction
  if (domHtml && domHtml.trim()) {
    await handleExtractedHtml(domHtml, pageUrl, pageTitle);
  } else {
    uni.showToast({
      title: '未检测到课表内容，请确认当前页已显示课表后重试',
      icon: 'none',
      duration: 2800,
    });
  }
}

async function handleExtractedHtml(rawHtml: string, pageUrl: string, pageTitle: string) {
  // 1. First detect if the student opened a Final Exam Schedule page (考试安排查询页)
  const looksLikeExamPage =
    /考试时间|期末考试|考场教室|座位号|cxxsksap|kscx_cx/i.test(rawHtml) &&
    !/kbgrid_table_0|timetable_con|new\s+TaskActivity/i.test(rawHtml);

  if (looksLikeExamPage) {
    const examRes = await store.syncExamsFromAcademicHtml(rawHtml);
    if (examRes.matched) {
      uni.showToast({
        title: `已同步 ${examRes.totalCount} 场期末考试到课表并开启提醒！`,
        icon: 'success',
        duration: 2400,
      });
      setTimeout(() => {
        uni.switchTab({ url: '/pages/index/index' });
      }, 600);
      return;
    }
  }

  const guessedName =
    schoolName.value.trim() ||
    pageTitle.replace(/教务管理系统|教务系统|个人课表|学期课表|[-_—|].*$/g, '').trim() ||
    '自定义学校教务';

  try {
    await store.previewOneClickSync({
      mode: 'payload',
      rawContent: rawHtml,
      portalUrl: activeNativeUrl.value || pageUrl,
      lastScheduleUrl: pageUrl || activeNativeUrl.value,
      schoolName: guessedName,
    });
  } catch (err) {
    // Fallback: maybe it's an exam table without the obvious Chinese title keywords
    const examFallback = await store.syncExamsFromAcademicHtml(rawHtml);
    if (examFallback.matched) {
      uni.showToast({
        title: `已识别并同步 ${examFallback.totalCount} 场期末考试！`,
        icon: 'success',
        duration: 2400,
      });
      setTimeout(() => uni.switchTab({ url: '/pages/index/index' }), 600);
      return;
    }
    uni.showToast({
      title: err instanceof Error ? err.message : '当前页面未检测到课表或考试表格',
      icon: 'none',
      duration: 2800,
    });
  }
}

async function runManualPasteExtract() {
  if (!manualHtml.value.trim()) {
    uni.showToast({ title: '请先粘贴课表内容', icon: 'none' });
    return;
  }
  showPasteFallback.value = false;
  await handleExtractedHtml(
    manualHtml.value,
    lastLoadedUrl.value || activeNativeUrl.value,
    schoolName.value
  );
  manualHtml.value = '';
}

async function applyRecognizedSchedule() {
  try {
    await store.commitPendingSync({
      applyAdded: true,
      applyModified: true,
      applyRemoved: true,
      preserveManualCourses: true,
    });
    uni.showToast({ title: '课表已应用，并已记住该校入口！', icon: 'success', duration: 2000 });
    setTimeout(() => {
      uni.switchTab({ url: '/pages/index/index' });
    }, 500);
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '应用失败', icon: 'none' });
  }
}
</script>

<style lang="scss" scoped>
.browser-page {
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  background: #f5f5f7;
  color: #1d1d1f;
  overflow: hidden;
  padding-bottom: calc(136rpx + env(safe-area-inset-bottom));
}

.browser-bar {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: calc(var(--status-bar-height) + 14rpx) 20rpx 14rpx;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(18px);
  border-bottom: 1rpx solid rgba(0, 0, 0, 0.06);
}

.bar-btn {
  width: 64rpx;
  height: 64rpx;
  line-height: 60rpx;
  text-align: center;
  border-radius: 50%;
  background: #f5f5f7;
  font-size: 40rpx;
  color: #1d1d1f;
  flex-shrink: 0;

  &.text-btn {
    width: auto;
    padding: 0 20rpx;
    border-radius: 999rpx;
    font-size: 23rpx;
    font-weight: 600;
    color: #0071e3;
  }
}

.addr-box {
  flex: 1;
  display: flex;
  align-items: center;
  height: 68rpx;
  padding: 0 18rpx;
  border-radius: 999rpx;
  background: #f5f5f7;
}

.addr-input {
  flex: 1;
  font-size: 23rpx;
  color: #1d1d1f;
}

.addr-go {
  font-size: 23rpx;
  font-weight: 700;
  color: #0071e3;
  padding-left: 12rpx;
}

.guide-strip {
  padding: 12rpx 24rpx;
  background: #eef5ff;
}

.guide-text {
  font-size: 22rpx;
  color: #0071e3;
}

.viewport-wrap {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
  background: #ffffff;
}

.h5-iframe {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: none;
  display: block;
}

.iframe-loading {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: rgba(255, 255, 255, 0.9);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16rpx;
}

.spinner {
  width: 52rpx;
  height: 52rpx;
  border-radius: 50%;
  border: 6rpx solid rgba(0, 113, 227, 0.18);
  border-top-color: #0071e3;
  animation: spin 0.8s linear infinite;
}

.loading-text {
  font-size: 24rpx;
  color: #6e6e73;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.mp-notice-card {
  margin: 40rpx 28rpx;
  padding: 32rpx;
  border-radius: 30rpx;
  background: #f5f5f7;
}

.mp-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  margin-bottom: 12rpx;
}

.mp-desc {
  display: block;
  font-size: 24rpx;
  color: #6e6e73;
  line-height: 1.55;
  margin-bottom: 14rpx;
}

.mp-btn {
  margin-top: 18rpx;
  padding: 22rpx;
  border-radius: 20rpx;
  background: #0071e3;
  color: #ffffff;
  text-align: center;
  font-size: 26rpx;
  font-weight: 700;
}

/* ============ Floating Apple Action Dock (Pinned Fixed Always Visible!) ============ */
.floating-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1500;
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 18rpx 24rpx calc(26rpx + env(safe-area-inset-bottom));
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(20px);
  border-top: 1rpx solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 -8rpx 24rpx rgba(0, 0, 0, 0.06);
}

.dock-btn {
  height: 88rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  font-size: 26rpx;
  font-weight: 700;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);

  &:active {
    transform: scale(0.96);
  }

  &.secondary {
    padding: 0 28rpx;
    background: #f5f5f7;
    color: #1d1d1f;
    flex-shrink: 0;
  }

  &.primary {
    flex: 1;
    background: linear-gradient(135deg, #0071e3 0%, #2997ff 100%);
    color: #ffffff;
    box-shadow: 0 10rpx 26rpx rgba(0, 113, 227, 0.32);
  }
}

.dock-spark {
  font-size: 28rpx;
}

/* ============ Confirmation & Paste Sheets ============ */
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
}

.apple-sheet {
  width: 100%;
  max-height: 84vh;
  background: #ffffff;
  border-radius: 38rpx 38rpx 0 0;
  padding: 18rpx 30rpx calc(60rpx + env(safe-area-inset-bottom));
  overflow-y: auto;
  animation: up 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.sheet-grabber {
  width: 72rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: rgba(142, 142, 147, 0.35);
  margin: 0 auto 20rpx;
}

.sheet-title {
  display: block;
  font-size: 34rpx;
  font-weight: 700;
}

.sheet-sub {
  display: block;
  font-size: 23rpx;
  color: #6e6e73;
  margin-top: 6rpx;
}

.diff-pills {
  display: flex;
  gap: 10rpx;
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

.preview-courses {
  max-height: 360rpx;
  margin-bottom: 16rpx;
}

.pc-row {
  padding: 14rpx 18rpx;
  border-radius: 16rpx;
  background: #f5f5f7;
  margin-bottom: 10rpx;
}

.pc-name {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
}

.pc-meta {
  display: block;
  font-size: 21rpx;
  color: #6e6e73;
  margin-top: 4rpx;
}

.remember-tip {
  display: block;
  font-size: 22rpx;
  color: #1b8a39;
  margin-bottom: 18rpx;
}

.paste-box {
  width: 100%;
  height: 240rpx;
  padding: 18rpx;
  border-radius: 20rpx;
  background: #f5f5f7;
  font-size: 23rpx;
  margin: 18rpx 0;
}

.sheet-actions {
  display: flex;
  gap: 14rpx;
}

.btn-cancel,
.btn-apply {
  flex: 1;
  text-align: center;
  padding: 22rpx;
  border-radius: 22rpx;
  font-size: 27rpx;
  font-weight: 700;
}

.btn-cancel {
  flex: 0.45;
  background: #f5f5f7;
  color: #1d1d1f;
}

.btn-apply {
  background: #0071e3;
  color: #ffffff;
}

@keyframes up {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
</style>
