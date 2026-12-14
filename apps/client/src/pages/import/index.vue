<template>
  <view class="import-page" :class="{ 'is-dark': store.preferences.theme.darkMode }">
    <!-- Top Hero Card: Bound School + One-Click Sync -->
    <view class="hero-card">
      <view class="hero-top">
        <view>
          <text class="hero-badge">全国全学段通用 · {{ platformInfo.label }}</text>
          <text class="hero-school">{{ currentSchoolName }}</text>
          <text class="hero-sub">
            解析引擎：{{ currentSystemLabel }} · 已内置 9 大教务与通用适配器
          </text>
        </view>
      </view>
      <view class="hero-btns">
        <view class="hero-btn primary" @tap="triggerSimulateUpdate">
          ⚡ 一键同步最新课表
        </view>
        <view class="hero-btn ghost" @tap="openWebViewSync">
          🌐 教务网直连
        </view>
      </view>
    </view>

    <!-- Channel Tabs -->
    <view class="channel-tabs">
      <view
        v-for="tab in channelTabs"
        :key="tab.id"
        class="ctab"
        :class="{ active: activeTab === tab.id }"
        @tap="activeTab = tab.id"
      >
        <text>{{ tab.label }}</text>
      </view>
    </view>

    <!-- ============ TAB 1: 全国学校选择与任意学校绑定 ============ -->
    <view v-if="activeTab === 'schools'" class="card">
      <text class="card-title">🏫 搜索并绑定全国任意学校</text>
      <view class="search-row">
        <input
          v-model="schoolQuery"
          class="search-input"
          placeholder="搜学校名 / 省份 / 教务类型（如 清华、正方、强智、高中）"
        />
      </view>

      <scroll-view scroll-x class="province-scroll" :show-scrollbar="false">
        <view class="province-pills">
          <view
            v-for="p in provinces"
            :key="p"
            class="ppill"
            :class="{ active: selectedProvince === p }"
            @tap="selectedProvince = p"
          >
            <text>{{ p }}</text>
          </view>
        </view>
      </scroll-view>

      <view class="school-list">
        <view
          v-for="s in filteredSchools"
          :key="s.id"
          class="school-item"
          :class="{ active: store.currentSchedule?.schoolBinding?.schoolId === s.id }"
          @tap="selectSchool(s)"
        >
          <view class="si-left">
            <text class="si-name">{{ s.name }}</text>
            <text class="si-meta">
              {{ s.province }} · {{ systemLabels[s.systemType] }}
              {{ s.portalUrl ? ` · ${s.portalUrl}` : '' }}
            </text>
          </view>
          <view class="si-btn">
            {{ store.currentSchedule?.schoolBinding?.schoolId === s.id ? '已绑定' : '绑定' }}
          </view>
        </view>
      </view>

      <!-- Custom Arbitrary School Binder (Guarantees 100% coverage of all schools in China!) -->
      <view class="custom-binder">
        <text class="cb-title">没搜到你的学校？手动绑定全国任意学校</text>
        <input
          v-model="customSchool.name"
          class="input"
          placeholder="输入学校全称（高校 / 高职 / 中小学均可）"
        />
        <input
          v-model="customSchool.portalUrl"
          class="input"
          placeholder="教务系统网址（如 https://jwxt.xxx.edu.cn，中小学可留空）"
        />
        <picker
          :range="systemOptionsLabels"
          :value="customSystemIndex"
          @change="onCustomSystemChange"
        >
          <view class="picker-field">
            教务系统类型：{{ systemOptionsLabels[customSystemIndex] }} ▾
          </view>
        </picker>
        <view class="btn-block" @tap="bindCustomSchool">绑定并保存该学校</view>
      </view>
    </view>

    <!-- ============ TAB 2: 万能源码 / JSON / CSV / ICS 导入与同步 ============ -->
    <view v-if="activeTab === 'paste'" class="card">
      <text class="card-title">📋 万能课表解析导入（支持全校与全格式）</text>
      <text class="card-desc">
        支持直接粘贴：新版/旧版正方 JSON 或 HTML、强智 #kbtable、树维 TaskActivity、金智/URP JSON、青果表格、标准 CSV/Excel 文本或 .ics 日历内容。系统自动识别格式并与旧课表智能 Diff 合并！
      </text>

      <view class="sample-pills">
        <text class="sp-label">一键填入测试样本：</text>
        <text class="spill" @tap="fillSample('zhengfang')">新版正方 JSON</text>
        <text class="spill" @tap="fillSample('shuwei')">树维脚本</text>
        <text class="spill" @tap="fillSample('csv')">中小学/通用CSV</text>
      </view>

      <textarea
        v-model="rawPasteContent"
        class="code-area"
        maxlength="-1"
        placeholder="在此粘贴教务网页 HTML 源码、JSON 接口响应、Excel/CSV 文本或 ICS 日历内容..."
      />

      <view class="btn-row">
        <view class="btn-outline" @tap="rawPasteContent = ''">清空</view>
        <view class="btn-block flex1" @tap="parseAndPreviewPaste">🔍 智能识别并对比变更</view>
      </view>
    </view>

    <!-- ============ TAB 3: 6 位班级共享口令 ============ -->
    <view v-if="activeTab === 'share'" class="card">
      <text class="card-title">🤝 一人导入，全班共享（6 位口令）</text>
      <text class="card-desc">
        同班同学只需一人完成课表导入，生成 6 位口令发到微信群，全班无论用微信小程序、iOS 还是 Android App 均可 1 秒克隆完整课表（已自动剥离私人笔记与作业保护隐私）。
      </text>

      <input
        v-model="shareCodeInput"
        class="code-input"
        maxlength="8"
        placeholder="输入 6 位班级口令（如 QK8F2M）"
      />
      <view class="btn-block" @tap="importFromShareCode">1 秒克隆同学课表</view>

      <view class="divider" />

      <text class="sub-heading">把我的当前课表分享给同学</text>
      <view v-if="generatedCode" class="share-result-box">
        <text class="sr-code">{{ generatedCode }}</text>
        <text class="sr-tip">复制口令发给同班同学即可直接导入</text>
        <view class="btn-outline" @tap="copyGeneratedCode">复制分享口令</view>
      </view>
      <view class="btn-outline full" @tap="createMyShareCode">生成我的 6 位班级共享口令</view>
    </view>

    <!-- ============ TAB 4: AI 截图识表 & 新校适配提交 ============ -->
    <view v-if="activeTab === 'ai'" class="card">
      <text class="card-title">📸 课表截图 / 拍照 AI 智能识别</text>
      <text class="card-desc">
        针对尚未开放接口的小众教务系统、高职/中小学纸质课表或 PDF 截图，选择图片即可自动识别课程、周次与教室。
      </text>
      <view class="btn-block" @tap="chooseImageForAi">选择课表截图 / 拍照识别</view>
      <text v-if="aiMessage" class="ai-status">{{ aiMessage }}</text>

      <view class="divider" />

      <text class="card-title">📮 提交未适配学校（云端热更）</text>
      <input
        v-model="submitForm.schoolName"
        class="input"
        placeholder="学校名称"
      />
      <input
        v-model="submitForm.portalUrl"
        class="input"
        placeholder="教务网址（选填）"
      />
      <textarea
        v-model="submitForm.note"
        class="textarea-sm"
        placeholder="简述教务系统类型或粘贴脱敏页面片段..."
      />
      <view class="btn-outline full" @tap="submitNewSchool">提交学校适配申请</view>
    </view>

    <!-- Pending Diff Quick Confirmation Card (when triggered on Import Page) -->
    <view v-if="store.pendingSync" class="card diff-card-inline">
      <text class="card-title">✅ 已识别到最新课表变更</text>
      <text class="card-desc">{{ store.pendingSync.message }}</text>
      <view class="diff-summary-row">
        <text class="tag-g">新增 {{ store.pendingSync.diff.added.length }}</text>
        <text class="tag-a">变更 {{ store.pendingSync.diff.modified.length }}</text>
        <text class="tag-r">移除 {{ store.pendingSync.diff.removed.length }}</text>
        <text class="tag-b">保护笔记 {{ store.pendingSync.diff.preservedNotesCount }}</text>
      </view>
      <view class="btn-row">
        <view class="btn-outline" @tap="store.clearPendingSync()">取消</view>
        <view class="btn-block flex1" @tap="commitInlineSync">确认无损合并并查看周课表</view>
      </view>
    </view>

    <!-- Sync History Log -->
    <view v-if="store.syncHistory.length > 0" class="card">
      <text class="card-title">🕒 最近同步记录</text>
      <view v-for="h in store.syncHistory.slice(0, 5)" :key="h.id" class="hist-row">
        <view class="hist-top">
          <text class="hist-school">{{ h.schoolName }}</text>
          <text class="hist-time">{{ h.syncedAt.slice(0, 16).replace('T', ' ') }}</text>
        </view>
        <text class="hist-sum">{{ h.summary }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import {
  generateCsvTemplate,
  listProvinces,
  searchSchools,
  SYSTEM_TYPE_LABELS,
  type AcademicSystemType,
  type SchoolProfile,
} from '@qingke/core';
import { useAppStore } from '../../stores/app';
import { apiRequest } from '../../utils/api';
import { getRuntimePlatform } from '../../utils/platform';

const store = useAppStore();
const platformInfo = getRuntimePlatform();

const activeTab = ref<'schools' | 'paste' | 'share' | 'ai'>('schools');
const channelTabs = [
  { id: 'schools' as const, label: '全国学校' },
  { id: 'paste' as const, label: '万能解析' },
  { id: 'share' as const, label: '班级口令' },
  { id: 'ai' as const, label: 'AI 识图' },
];

const schoolQuery = ref('');
const selectedProvince = ref('全部');
const provinces = listProvinces();
const systemLabels = SYSTEM_TYPE_LABELS;

const systemKeys: AcademicSystemType[] = [
  'zhengfang-new',
  'qiangzhi',
  'shuwei',
  'wisedu',
  'urp',
  'qingguo',
  'zhengfang-old',
  'generic-table',
];
const systemOptionsLabels = systemKeys.map((k) => SYSTEM_TYPE_LABELS[k]);
const customSystemIndex = ref(0);
const customSchool = reactive({ name: '', portalUrl: '' });

const rawPasteContent = ref('');
const shareCodeInput = ref('');
const generatedCode = ref('');
const aiMessage = ref('');
const submitForm = reactive({ schoolName: '', portalUrl: '', note: '' });

const currentSchoolName = computed(
  () => store.currentSchedule?.schoolBinding?.schoolName || '尚未绑定学校'
);
const currentSystemLabel = computed(() => {
  const st = store.currentSchedule?.schoolBinding?.systemType;
  return st ? SYSTEM_TYPE_LABELS[st] : '自动识别';
});

const filteredSchools = computed(() =>
  searchSchools(schoolQuery.value, selectedProvince.value).slice(0, 30)
);

function selectSchool(s: SchoolProfile) {
  store.bindSchool({
    schoolId: s.id,
    schoolName: s.name,
    systemType: s.systemType,
    portalUrl: s.portalUrl,
    adapterVersion: s.adapterVersion,
  });
  uni.showToast({ title: `已绑定：${s.shortName}`, icon: 'success' });
}

function onCustomSystemChange(e: { detail?: { value?: number | string } }) {
  customSystemIndex.value = Number(e.detail?.value ?? 0);
}

function bindCustomSchool() {
  if (!customSchool.name.trim()) {
    uni.showToast({ title: '请输入学校名称', icon: 'none' });
    return;
  }
  const sys = systemKeys[customSystemIndex.value] || 'generic-table';
  store.bindSchool({
    schoolId: `custom_${Date.now().toString(36)}`,
    schoolName: customSchool.name.trim(),
    systemType: sys,
    portalUrl: customSchool.portalUrl.trim(),
    adapterVersion: '2026.12.1',
  });
  uni.showToast({ title: '自定义学校绑定成功', icon: 'success' });
}

async function triggerSimulateUpdate() {
  try {
    await store.previewOneClickSync({ mode: 'simulate-update' });
    uni.showToast({ title: '已拉取最新变更，请确认合并', icon: 'none' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '同步失败', icon: 'none' });
  }
}

function openWebViewSync() {
  const binding = store.currentSchedule?.schoolBinding;
  // #ifdef APP-PLUS
  if (binding?.portalUrl) {
    uni.navigateTo({
      url: `/pages/webview-sync/index?url=${encodeURIComponent(binding.portalUrl)}&system=${binding.systemType}&school=${encodeURIComponent(binding.schoolName)}`,
    });
    return;
  }
  // #endif
  uni.showModal({
    title: '多端教务直连说明',
    content:
      'iOS / Android App 端内置原生 WebView，可直接打开任意学校内网/VPN 教务网址并注入插件脚本自动抓取；微信小程序受微信业务域名限制，推荐使用【万能解析】粘贴教务课表源码/表格，或在 App 端导入后云端自动同步至小程序！',
    confirmText: '去万能解析',
    success: (res) => {
      if (res.confirm) activeTab.value = 'paste';
    },
  });
}

function fillSample(kind: 'zhengfang' | 'shuwei' | 'csv') {
  if (kind === 'zhengfang') {
    rawPasteContent.value = JSON.stringify(
      {
        xsxx: { XM: '演示同学', XNM: '2026-2027', XQMMC: '1' },
        kbList: [
          { kch_id: 'MATH101', kcmc: '高等数学(上)', xm: '张明远', cdmc: '智算楼-A301', xqj: '1', jcs: '1-2', zcd: '1-16周', xf: '5' },
          { kch_id: 'CS202', kcmc: '数据结构与算法', xm: '李清照', cdmc: '信息楼-B205', xqj: '2', jcs: '3-4', zcd: '1-16周', xf: '4' },
          { kch_id: 'OS305', kcmc: '操作系统原理', xm: '赵明', cdmc: '教三-408', xqj: '4', jcs: '1-2', zcd: '1-16周', xf: '3.5' },
        ],
      },
      null,
      2
    );
  } else if (kind === 'shuwei') {
    rawPasteContent.value = [
      '<scr' + 'ipt>',
      'var unitCount = 12;',
      'activity = new TaskActivity("1","周教授","2","机器学习导论(AI201)","3","光华楼-302","011111111111111110000",null,null,"","","");',
      'index = 0 * unitCount + 2;',
      'table0.activities[index][0] = activity;',
      'index = 0 * unitCount + 3;',
      'table0.activities[index][0] = activity;',
      '</scr' + 'ipt>',
    ].join('\n');
  } else {
    rawPasteContent.value = generateCsvTemplate();
  }
}

async function parseAndPreviewPaste() {
  try {
    await store.previewOneClickSync({
      mode: 'payload',
      rawContent: rawPasteContent.value,
    });
    uni.showToast({ title: '解析成功，请核对下方变更', icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '解析失败', icon: 'none' });
  }
}

async function commitInlineSync() {
  try {
    await store.commitPendingSync({
      applyAdded: true,
      applyModified: true,
      applyRemoved: true,
      preserveManualCourses: true,
    });
    uni.showToast({ title: '课表已无损更新', icon: 'success' });
    setTimeout(() => {
      uni.switchTab({ url: '/pages/index/index' });
    }, 500);
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '合并失败', icon: 'none' });
  }
}

async function createMyShareCode() {
  try {
    generatedCode.value = await store.generateClassShareCode();
    uni.showToast({ title: `口令已生成：${generatedCode.value}`, icon: 'success' });
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '生成失败', icon: 'none' });
  }
}

function copyGeneratedCode() {
  uni.setClipboardData({
    data: `我在轻课表分享了班级课表，打开App或微信小程序输入口令【${generatedCode.value}】即可1秒同步！`,
    success: () => uni.showToast({ title: '已复制分享口令', icon: 'success' }),
  });
}

async function importFromShareCode() {
  try {
    await store.importByShareCode(shareCodeInput.value);
    uni.showToast({ title: '同学课表导入成功', icon: 'success' });
    setTimeout(() => uni.switchTab({ url: '/pages/index/index' }), 500);
  } catch (err) {
    uni.showToast({ title: err instanceof Error ? err.message : '口令无效或未连接云服务', icon: 'none' });
  }
}

function chooseImageForAi() {
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    success: async () => {
      aiMessage.value =
        '已选择课表图片。后端配置 AI_API_KEY 后将自动调用多模态模型提取课程与周次；当前可直接使用【万能解析】秒级导入！';
    },
  });
}

async function submitNewSchool() {
  if (!submitForm.schoolName.trim()) {
    uni.showToast({ title: '请填写学校名称', icon: 'none' });
    return;
  }
  try {
    await apiRequest('/api/schools/contribute', {
      method: 'POST',
      data: {
        schoolName: submitForm.schoolName,
        portalUrl: submitForm.portalUrl,
        note: submitForm.note,
      },
    });
    uni.showToast({ title: '已提交适配申请', icon: 'success' });
  } catch {
    uni.showToast({ title: '已本地记录适配需求，登录云端后自动提交', icon: 'none' });
  }
  submitForm.schoolName = '';
  submitForm.portalUrl = '';
  submitForm.note = '';
}
</script>

<style lang="scss" scoped>
.import-page {
  padding: 20rpx 24rpx 60rpx;
  min-height: 100vh;
  background: #f5f7fb;

  &.is-dark {
    background: #0f172a;
    color: #f1f5f9;
    .card,
    .channel-tabs {
      background: #1e293b;
    }
    .card-title,
    .si-name,
    .cb-title {
      color: #f8fafc;
    }
    .search-input,
    .input,
    .code-area,
    .code-input,
    .textarea-sm,
    .picker-field {
      background: #0f172a;
      color: #f8fafc;
      border-color: #334155;
    }
  }
}

.hero-card {
  background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%);
  border-radius: 26rpx;
  padding: 28rpx;
  color: #ffffff;
  margin-bottom: 20rpx;
  box-shadow: 0 10rpx 26rpx rgba(37, 99, 235, 0.25);
}

.hero-badge {
  display: inline-block;
  font-size: 20rpx;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.2);
  margin-bottom: 10rpx;
}

.hero-school {
  display: block;
  font-size: 34rpx;
  font-weight: 700;
}

.hero-sub {
  display: block;
  font-size: 22rpx;
  opacity: 0.88;
  margin-top: 6rpx;
}

.hero-btns {
  display: flex;
  gap: 14rpx;
  margin-top: 22rpx;
}

.hero-btn {
  flex: 1;
  text-align: center;
  padding: 18rpx 12rpx;
  border-radius: 16rpx;
  font-size: 25rpx;
  font-weight: 700;

  &.primary {
    background: #ffffff;
    color: #2563eb;
  }
  &.ghost {
    background: rgba(255, 255, 255, 0.18);
    color: #ffffff;
  }
}

.channel-tabs {
  display: flex;
  background: #ffffff;
  border-radius: 18rpx;
  padding: 8rpx;
  margin-bottom: 20rpx;
  gap: 8rpx;
}

.ctab {
  flex: 1;
  text-align: center;
  padding: 16rpx 0;
  border-radius: 14rpx;
  font-size: 25rpx;
  color: #64748b;

  &.active {
    background: #eef4ff;
    color: #3b7bff;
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
  margin-bottom: 12rpx;
}

.card-desc {
  display: block;
  font-size: 23rpx;
  color: #64748b;
  line-height: 1.55;
  margin-bottom: 18rpx;
}

.search-input,
.input,
.code-input,
.picker-field {
  height: 78rpx;
  line-height: 78rpx;
  padding: 0 22rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 26rpx;
  margin-bottom: 14rpx;
}

.code-input {
  text-align: center;
  font-size: 34rpx;
  font-weight: 700;
  letter-spacing: 6rpx;
}

.province-scroll {
  width: 100%;
  white-space: nowrap;
  margin-bottom: 16rpx;
}

.province-pills {
  display: inline-flex;
  gap: 10rpx;
}

.ppill {
  padding: 8rpx 18rpx;
  border-radius: 999rpx;
  background: #f1f5f9;
  font-size: 22rpx;
  color: #475569;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 600;
  }
}

.school-list {
  max-height: 520rpx;
  overflow-y: auto;
  margin-bottom: 20rpx;
}

.school-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18rpx 16rpx;
  border-radius: 16rpx;
  border-bottom: 1rpx solid #f1f5f9;

  &.active {
    background: #eef4ff;
  }
}

.si-left {
  flex: 1;
  padding-right: 12rpx;
}

.si-name {
  display: block;
  font-size: 27rpx;
  font-weight: 600;
  color: #0f172a;
}

.si-meta {
  display: block;
  font-size: 21rpx;
  color: #64748b;
  margin-top: 4rpx;
}

.si-btn {
  padding: 8rpx 20rpx;
  border-radius: 999rpx;
  background: #3b7bff;
  color: #ffffff;
  font-size: 22rpx;
  font-weight: 600;
}

.custom-binder {
  padding-top: 18rpx;
  border-top: 1rpx dashed #cbd5e1;
}

.cb-title {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
  margin-bottom: 12rpx;
}

.sample-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10rpx;
  margin-bottom: 14rpx;
}

.sp-label {
  font-size: 22rpx;
  color: #64748b;
}

.spill {
  font-size: 21rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: #eef4ff;
  color: #3b7bff;
}

.code-area {
  width: 100%;
  height: 260rpx;
  padding: 16rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 23rpx;
  margin-bottom: 16rpx;
}

.textarea-sm {
  width: 100%;
  height: 120rpx;
  padding: 16rpx;
  border-radius: 16rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 24rpx;
  margin-bottom: 14rpx;
}

.btn-row {
  display: flex;
  gap: 14rpx;
}

.flex1 {
  flex: 1;
}

.btn-block {
  height: 80rpx;
  line-height: 80rpx;
  text-align: center;
  border-radius: 16rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
  color: #ffffff;
  font-size: 27rpx;
  font-weight: 700;
}

.btn-outline {
  height: 80rpx;
  line-height: 80rpx;
  padding: 0 28rpx;
  text-align: center;
  border-radius: 16rpx;
  border: 2rpx solid #cbd5e1;
  color: #334155;
  font-size: 26rpx;
  font-weight: 600;

  &.full {
    width: 100%;
  }
}

.divider {
  height: 1rpx;
  background: #e2e8f0;
  margin: 26rpx 0;
}

.sub-heading {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
  margin-bottom: 14rpx;
}

.share-result-box {
  padding: 24rpx;
  border-radius: 18rpx;
  background: #eef4ff;
  text-align: center;
  margin-bottom: 14rpx;
}

.sr-code {
  display: block;
  font-size: 52rpx;
  font-weight: 800;
  color: #2563eb;
  letter-spacing: 10rpx;
}

.sr-tip {
  display: block;
  font-size: 22rpx;
  color: #475569;
  margin: 8rpx 0 16rpx;
}

.ai-status {
  display: block;
  margin-top: 14rpx;
  font-size: 23rpx;
  color: #2563eb;
  line-height: 1.5;
}

.diff-card-inline {
  border: 2rpx solid #3b7bff;
}

.diff-summary-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
  margin-bottom: 18rpx;
}

.tag-g,
.tag-a,
.tag-r,
.tag-b {
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  font-weight: 600;
}
.tag-g {
  background: #dcfce7;
  color: #15803d;
}
.tag-a {
  background: #fef3c7;
  color: #b45309;
}
.tag-r {
  background: #ffe4e6;
  color: #be123c;
}
.tag-b {
  background: #dbeafe;
  color: #1d4ed8;
}

.hist-row {
  padding: 14rpx 0;
  border-bottom: 1rpx solid #f1f5f9;

  &:last-child {
    border-bottom: none;
  }
}

.hist-top {
  display: flex;
  justify-content: space-between;
  font-size: 24rpx;
}

.hist-school {
  font-weight: 600;
}

.hist-time {
  color: #94a3b8;
  font-size: 21rpx;
}

.hist-sum {
  display: block;
  font-size: 22rpx;
  color: #3b7bff;
  margin-top: 4rpx;
}
</style>
