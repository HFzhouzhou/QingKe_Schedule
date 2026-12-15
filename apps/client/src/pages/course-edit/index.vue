<template>
  <view class="edit-page">
    <view class="card">
      <text class="section-title">课程基本信息</text>
      <view class="form-item">
        <text class="label">课程名称 *</text>
        <input v-model="form.name" class="input" placeholder="如：高等数学 / 机器学习" />
      </view>
      <view class="form-row">
        <view class="form-item half">
          <text class="label">显示简称（可选）</text>
          <input v-model="form.customNickname" class="input" placeholder="如：高数" />
        </view>
        <view class="form-item half">
          <text class="label">学分（可选）</text>
          <input v-model="form.creditsText" class="input" type="digit" placeholder="如：3.5" />
        </view>
      </view>
      <view class="form-item">
        <text class="label">卡片颜色</text>
        <view class="swatches">
          <view
            v-for="col in paletteColors"
            :key="col"
            class="swatch"
            :class="{ selected: form.customColor === col }"
            :style="{ backgroundColor: col }"
            @tap="form.customColor = col"
          />
        </view>
      </view>
    </view>

    <!-- Multi-Session Schedule Builder -->
    <view v-for="(ses, idx) in form.sessions" :key="ses.id" class="card">
      <view class="session-head">
        <text class="section-title">上课时间段 {{ idx + 1 }}</text>
        <text
          v-if="form.sessions.length > 1"
          class="del-btn"
          @tap="removeSession(idx)"
        >
          移除时段
        </text>
      </view>

      <view class="form-row">
        <view class="form-item half">
          <text class="label">星期</text>
          <picker :range="weekdayLabels" :value="ses.dayOfWeek - 1" @change="onDayChange(idx, $event)">
            <view class="picker-box">{{ weekdayLabels[ses.dayOfWeek - 1] }}</view>
          </picker>
        </view>
        <view class="form-item half">
          <text class="label">节次范围</text>
          <view class="sec-range-row">
            <picker :range="sectionOptions" :value="ses.startSection - 1" @change="onStartSec(idx, $event)">
              <view class="picker-box mini">第{{ ses.startSection }}节</view>
            </picker>
            <text class="dash">-</text>
            <picker :range="sectionOptions" :value="ses.endSection - 1" @change="onEndSec(idx, $event)">
              <view class="picker-box mini">第{{ ses.endSection }}节</view>
            </picker>
          </view>
        </view>
      </view>

      <view class="form-row">
        <view class="form-item half">
          <text class="label">上课教室</text>
          <input v-model="ses.room" class="input" placeholder="如：教二-201" />
        </view>
        <view class="form-item half">
          <text class="label">授课教师</text>
          <input v-model="ses.teacher" class="input" placeholder="如：张教授" />
        </view>
      </view>

      <!-- Visual Week Picker Grid -->
      <view class="form-item">
        <view class="weeks-header">
          <text class="label">上课周次：{{ formatWeeks(ses.weeks) }}</text>
          <view class="quick-week-btns">
            <text class="qbtn" @tap="setPresetWeeks(idx, 'all')">1-16周</text>
            <text class="qbtn" @tap="setPresetWeeks(idx, 'odd')">单周</text>
            <text class="qbtn" @tap="setPresetWeeks(idx, 'even')">双周</text>
          </view>
        </view>
        <view class="week-grid">
          <view
            v-for="w in maxWeeks"
            :key="w"
            class="week-cell"
            :class="{ active: ses.weeks.includes(w) }"
            @tap="toggleWeek(idx, w)"
          >
            <text>{{ w }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="add-session-btn" @tap="addSession">+ 添加一个上课时间段（如一周上两次课）</view>

    <view class="card">
      <text class="section-title">课程备注（教务同步时无损保留）</text>
      <textarea
        v-model="form.customNote"
        class="textarea"
        placeholder="填写课程要求、教室路线、随堂重点等..."
      />
    </view>

    <view class="save-bar">
      <view class="btn-save" @tap="save">保存课程到课表</view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { COLOR_PALETTES, formatWeeks, getActiveTimeSlots, type CourseSession } from '@qingke/core';
import { useAppStore } from '../../stores/app';

const store = useAppStore();
const editingId = ref<string>('');
const weekdayLabels = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
const sectionOptions = computed(() => {
  const count = store.currentSchedule ? getActiveTimeSlots(store.currentSchedule).length : 12;
  return Array.from({ length: Math.max(4, count) }, (_, i) => `第 ${i + 1} 节`);
});

const maxWeeks = computed(() => store.currentSchedule?.totalWeeks || 18);
const paletteColors = computed(
  () => COLOR_PALETTES[store.preferences.theme.paletteId]?.colors || COLOR_PALETTES.morandi.colors
);

const form = reactive({
  name: '',
  customNickname: '',
  creditsText: '',
  customColor: '#5B8FF9',
  customNote: '',
  sessions: [
    {
      id: `s_${Date.now()}`,
      dayOfWeek: 1,
      startSection: 1,
      endSection: 2,
      weeks: Array.from({ length: 16 }, (_, i) => i + 1),
      room: '',
      teacher: '',
    },
  ] as CourseSession[],
});

onLoad((query) => {
  const cid = query?.courseId ? String(query.courseId) : '';
  if (cid && store.currentSchedule) {
    const existing = store.currentSchedule.courses.find((c) => c.id === cid);
    if (existing) {
      editingId.value = existing.id;
      form.name = existing.name;
      form.customNickname = existing.customNickname || '';
      form.creditsText = existing.credits !== undefined ? String(existing.credits) : '';
      form.customColor = existing.customColor || paletteColors.value[0];
      form.customNote = existing.customNote || '';
      form.sessions = existing.sessions.map((s) => ({ ...s, weeks: [...s.weeks] }));
      uni.setNavigationBarTitle({ title: '编辑课程' });
      return;
    }
  }
  form.customColor = paletteColors.value[Math.floor(Math.random() * paletteColors.value.length)];
  uni.setNavigationBarTitle({ title: '手动添加课程' });
});

function onDayChange(idx: number, e: { detail?: { value?: number | string } }) {
  form.sessions[idx].dayOfWeek = Number(e.detail?.value ?? 0) + 1;
}

function onStartSec(idx: number, e: { detail?: { value?: number | string } }) {
  const s = Number(e.detail?.value ?? 0) + 1;
  form.sessions[idx].startSection = s;
  if (form.sessions[idx].endSection < s) form.sessions[idx].endSection = s;
}

function onEndSec(idx: number, e: { detail?: { value?: number | string } }) {
  const end = Number(e.detail?.value ?? 0) + 1;
  form.sessions[idx].endSection = Math.max(form.sessions[idx].startSection, end);
}

function toggleWeek(idx: number, w: number) {
  const arr = form.sessions[idx].weeks;
  const pos = arr.indexOf(w);
  if (pos >= 0) arr.splice(pos, 1);
  else {
    arr.push(w);
    arr.sort((a, b) => a - b);
  }
}

function setPresetWeeks(idx: number, mode: 'all' | 'odd' | 'even') {
  const list = Array.from({ length: 16 }, (_, i) => i + 1);
  if (mode === 'all') form.sessions[idx].weeks = list;
  else if (mode === 'odd') form.sessions[idx].weeks = list.filter((w) => w % 2 === 1);
  else form.sessions[idx].weeks = list.filter((w) => w % 2 === 0);
}

function addSession() {
  form.sessions.push({
    id: `s_${Date.now()}_${form.sessions.length}`,
    dayOfWeek: 3,
    startSection: 3,
    endSection: 4,
    weeks: Array.from({ length: 16 }, (_, i) => i + 1),
    room: form.sessions[0]?.room || '',
    teacher: form.sessions[0]?.teacher || '',
  });
}

function removeSession(idx: number) {
  form.sessions.splice(idx, 1);
}

function save() {
  if (!form.name.trim()) {
    uni.showToast({ title: '请输入课程名称', icon: 'none' });
    return;
  }
  if (form.sessions.some((s) => s.weeks.length === 0)) {
    uni.showToast({ title: '请至少选择一个上课周次', icon: 'none' });
    return;
  }

  store.saveCourse({
    id: editingId.value || undefined,
    name: form.name.trim(),
    customNickname: form.customNickname.trim() || undefined,
    credits: form.creditsText ? Number(form.creditsText) || undefined : undefined,
    customColor: form.customColor,
    customNote: form.customNote,
    source: editingId.value ? undefined : 'manual',
    sessions: form.sessions.map((s) => ({
      ...s,
      room: s.room.trim() || '待定教室',
      teacher: s.teacher.trim(),
      rawWeekText: formatWeeks(s.weeks),
    })),
  });

  uni.showToast({ title: '课程已保存', icon: 'success' });
  setTimeout(() => {
    uni.navigateBack();
  }, 400);
}
</script>

<style lang="scss" scoped>
.edit-page {
  padding: 20rpx 24rpx 140rpx;
  background: #f5f7fb;
  min-height: 100vh;
}

.card {
  background: #ffffff;
  border-radius: 22rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 4rpx 14rpx rgba(15, 23, 42, 0.04);
}

.section-title {
  display: block;
  font-size: 28rpx;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 18rpx;
}

.session-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.del-btn {
  font-size: 24rpx;
  color: #e11d48;
}

.form-item {
  margin-bottom: 18rpx;
}

.form-row {
  display: flex;
  gap: 16rpx;
}

.half {
  flex: 1;
}

.label {
  display: block;
  font-size: 23rpx;
  color: #64748b;
  margin-bottom: 8rpx;
}

.input,
.picker-box {
  height: 76rpx;
  line-height: 76rpx;
  padding: 0 20rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 26rpx;
  color: #0f172a;
}

.sec-range-row {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.picker-box.mini {
  padding: 0 14rpx;
  text-align: center;
}

.dash {
  color: #94a3b8;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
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

.weeks-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10rpx;
}

.quick-week-btns {
  display: flex;
  gap: 10rpx;
}

.qbtn {
  font-size: 21rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: #eef4ff;
  color: #3b7bff;
}

.week-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
}

.week-cell {
  width: 72rpx;
  height: 64rpx;
  border-radius: 12rpx;
  background: #f1f5f9;
  color: #475569;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24rpx;

  &.active {
    background: #3b7bff;
    color: #ffffff;
    font-weight: 700;
  }
}

.add-session-btn {
  text-align: center;
  padding: 22rpx;
  border-radius: 18rpx;
  border: 2rpx dashed #3b7bff;
  color: #3b7bff;
  font-size: 26rpx;
  font-weight: 600;
  margin-bottom: 20rpx;
}

.textarea {
  width: 100%;
  height: 140rpx;
  padding: 16rpx;
  border-radius: 14rpx;
  background: #f8fafc;
  border: 1rpx solid #e2e8f0;
  font-size: 25rpx;
}

.save-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 16rpx 24rpx 34rpx;
  background: rgba(255, 255, 255, 0.96);
  border-top: 1rpx solid #e2e8f0;
}

.btn-save {
  height: 86rpx;
  line-height: 86rpx;
  text-align: center;
  border-radius: 18rpx;
  background: linear-gradient(135deg, #3b7bff 0%, #4f46e5 100%);
  color: #ffffff;
  font-size: 30rpx;
  font-weight: 700;
}
</style>
