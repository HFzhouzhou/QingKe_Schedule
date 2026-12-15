<template>
  <view class="tt-page" :class="{ 'is-dark': theme.darkMode }">
    <!-- Quick Presets & Section Count Controls -->
    <view class="inset-group">
      <view class="control-row">
        <view>
          <text class="ctrl-title">每日总节数</text>
          <text class="ctrl-sub">可自由增减（4 – 16 节）</text>
        </view>
        <view class="stepper">
          <view class="step-btn" @tap="removeLastSlot">−</view>
          <text class="step-val">{{ slots.length }} 节</text>
          <view class="step-btn" @tap="addNewSlot">+</view>
        </view>
      </view>

      <view class="row-sep" />

      <view class="preset-block">
        <text class="block-label">快速套用参考模板（套用后仍可逐节微调）</text>
        <view class="preset-pills">
          <view class="ppill" @tap="applyPreset('winter')">冬令时 8:00</view>
          <view class="ppill" @tap="applyPreset('summer')">夏令时 14:30</view>
          <view class="ppill" @tap="applyPreset('830')">早八半 8:30</view>
          <view class="ppill" @tap="applyPreset('k12')">中小学 10节</view>
        </view>
      </view>

      <view class="row-sep" />

      <view class="preset-block">
        <text class="block-label">一键统一单节课时长（自动推算下课时间）</text>
        <view class="preset-pills">
          <view class="ppill soft" @tap="batchDuration(40)">40 分钟</view>
          <view class="ppill soft" @tap="batchDuration(45)">45 分钟</view>
          <view class="ppill soft" @tap="batchDuration(50)">50 分钟</view>
        </view>
      </view>
    </view>

    <!-- Per-Section Editable Rows -->
    <text class="group-header">逐节自定义上下课时间（点击时间即可修改）</text>
    <view class="inset-group">
      <view v-for="(slot, idx) in slots" :key="slot.section" class="slot-row-wrap">
        <view v-if="idx > 0" class="row-sep" />
        <view class="slot-row">
          <view class="sec-badge" :class="slot.period">
            <text>第 {{ slot.section }} 节</text>
          </view>

          <view class="time-pickers">
            <picker mode="time" :value="slot.startTime" @change="onTimeChange(idx, 'startTime', $event)">
              <view class="time-pill">{{ slot.startTime }}</view>
            </picker>
            <text class="time-dash">–</text>
            <picker mode="time" :value="slot.endTime" @change="onTimeChange(idx, 'endTime', $event)">
              <view class="time-pill">{{ slot.endTime }}</view>
            </picker>
          </view>

          <text class="dur-hint">{{ calcDuration(slot.startTime, slot.endTime) }}分</text>
        </view>
      </view>
    </view>

    <!-- Bottom Floating Save Button -->
    <view class="save-dock">
      <view class="save-btn" @tap="saveAll">保存自定义作息时间</view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { getActiveTimeSlots, TIME_TABLE_TEMPLATES, type TimeSlot } from '@qingke/core';
import { useAppStore } from '../../stores/app';

const store = useAppStore();
const theme = computed(() => store.preferences.theme);
const slots = ref<TimeSlot[]>([]);

onLoad(() => {
  const sch = store.currentSchedule;
  if (sch) {
    slots.value = getActiveTimeSlots(sch).map((s) => ({ ...s }));
  } else {
    slots.value = TIME_TABLE_TEMPLATES[0].winterSlots.map((s) => ({ ...s }));
  }
});

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function inferPeriod(hhmm: string): TimeSlot['period'] {
  const h = parseInt(hhmm.split(':')[0] || '8', 10);
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}

function calcDuration(start: string, end: string): number {
  return Math.max(5, toMinutes(end) - toMinutes(start));
}

function onTimeChange(idx: number, field: 'startTime' | 'endTime', e: unknown) {
  const val = (e as { detail?: { value?: string } })?.detail?.value;
  if (!val) return;
  const cur = slots.value[idx];
  if (!cur) return;

  if (field === 'startTime') {
    const oldDur = calcDuration(cur.startTime, cur.endTime);
    cur.startTime = val;
    if (toMinutes(cur.endTime) <= toMinutes(val)) {
      cur.endTime = fromMinutes(toMinutes(val) + oldDur);
    }
    cur.period = inferPeriod(val);
  } else {
    if (toMinutes(val) <= toMinutes(cur.startTime)) {
      uni.showToast({ title: '下课时间需晚于上课时间', icon: 'none' });
      return;
    }
    cur.endTime = val;
  }
}

function addNewSlot() {
  if (slots.value.length >= 16) {
    uni.showToast({ title: '最多支持 16 节课', icon: 'none' });
    return;
  }
  const last = slots.value[slots.value.length - 1];
  const nextStart = last ? fromMinutes(toMinutes(last.endTime) + 10) : '08:00';
  const nextEnd = fromMinutes(toMinutes(nextStart) + 45);
  slots.value.push({
    section: slots.value.length + 1,
    startTime: nextStart,
    endTime: nextEnd,
    period: inferPeriod(nextStart),
  });
}

function removeLastSlot() {
  if (slots.value.length <= 4) {
    uni.showToast({ title: '至少保留 4 节课', icon: 'none' });
    return;
  }
  slots.value.pop();
}

function applyPreset(kind: 'winter' | 'summer' | '830' | 'k12') {
  if (kind === 'winter') {
    slots.value = TIME_TABLE_TEMPLATES[0].winterSlots.map((s) => ({ ...s }));
  } else if (kind === 'summer') {
    slots.value = TIME_TABLE_TEMPLATES[0].summerSlots.map((s) => ({ ...s }));
  } else if (kind === '830') {
    slots.value = TIME_TABLE_TEMPLATES[1].winterSlots.map((s) => ({ ...s }));
  } else {
    slots.value = TIME_TABLE_TEMPLATES[2].winterSlots.map((s) => ({ ...s }));
  }
  uni.showToast({ title: '已填充模板，可继续逐节微调', icon: 'none' });
}

function batchDuration(minutes: number) {
  for (const s of slots.value) {
    s.endTime = fromMinutes(toMinutes(s.startTime) + minutes);
  }
  uni.showToast({ title: `全部课程已设为 ${minutes} 分钟`, icon: 'none' });
}

function saveAll() {
  store.saveCustomTimeSlots(slots.value);
  uni.showToast({ title: '作息时间表已保存', icon: 'success' });
  setTimeout(() => {
    uni.navigateBack();
  }, 400);
}
</script>

<style lang="scss" scoped>
.tt-page {
  min-height: 100vh;
  padding: 20rpx 28rpx calc(170rpx + env(safe-area-inset-bottom));
  background: #f5f5f7;
  color: #1d1d1f;

  &.is-dark {
    background: #000000;
    color: #f5f5f7;
    .inset-group {
      background: #1c1c1e;
    }
    .ctrl-title,
    .step-val,
    .time-pill {
      color: #f5f5f7;
    }
    .ppill,
    .time-pill,
    .step-btn {
      background: #2c2c2e;
    }
    .save-dock {
      background: rgba(28, 28, 30, 0.92);
    }
  }
}

.group-header {
  display: block;
  font-size: 23rpx;
  font-weight: 600;
  color: #86868b;
  margin: 26rpx 0 12rpx 16rpx;
}

.inset-group {
  background: #ffffff;
  border-radius: 30rpx;
  padding: 8rpx 26rpx;
  box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.03);
}

.control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 0;
}

.ctrl-title {
  display: block;
  font-size: 28rpx;
  font-weight: 700;
}

.ctrl-sub {
  display: block;
  font-size: 21rpx;
  color: #86868b;
  margin-top: 4rpx;
}

.stepper {
  display: flex;
  align-items: center;
  gap: 18rpx;
}

.step-btn {
  width: 58rpx;
  height: 58rpx;
  line-height: 56rpx;
  text-align: center;
  border-radius: 50%;
  background: #f5f5f7;
  color: #0071e3;
  font-size: 34rpx;
  font-weight: 700;
}

.step-val {
  font-size: 27rpx;
  font-weight: 700;
  min-width: 78rpx;
  text-align: center;
}

.row-sep {
  height: 1rpx;
  background: rgba(142, 142, 147, 0.16);
}

.preset-block {
  padding: 20rpx 0;
}

.block-label {
  display: block;
  font-size: 22rpx;
  color: #86868b;
  margin-bottom: 14rpx;
}

.preset-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}

.ppill {
  padding: 10rpx 22rpx;
  border-radius: 999rpx;
  background: #eef5ff;
  color: #0071e3;
  font-size: 23rpx;
  font-weight: 600;

  &.soft {
    background: #f5f5f7;
    color: #3a3a3c;
  }
}

.slot-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 0;
}

.sec-badge {
  padding: 8rpx 18rpx;
  border-radius: 999rpx;
  font-size: 23rpx;
  font-weight: 700;
  min-width: 124rpx;
  text-align: center;

  &.morning {
    background: rgba(0, 113, 227, 0.1);
    color: #0071e3;
  }
  &.afternoon {
    background: rgba(255, 149, 0, 0.12);
    color: #c26a00;
  }
  &.evening {
    background: rgba(88, 86, 214, 0.12);
    color: #5856d6;
  }
}

.time-pickers {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.time-pill {
  padding: 12rpx 24rpx;
  border-radius: 16rpx;
  background: #f5f5f7;
  font-size: 27rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #1d1d1f;
}

.time-dash {
  color: #8e8e93;
  font-weight: 600;
}

.dur-hint {
  font-size: 22rpx;
  color: #86868b;
  min-width: 68rpx;
  text-align: right;
}

.save-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 18rpx 28rpx calc(30rpx + env(safe-area-inset-bottom));
  background: rgba(245, 245, 247, 0.92);
  backdrop-filter: blur(16px);
  border-top: 1rpx solid rgba(0, 0, 0, 0.05);
}

.save-btn {
  height: 88rpx;
  line-height: 88rpx;
  text-align: center;
  border-radius: 24rpx;
  background: #0071e3;
  color: #ffffff;
  font-size: 28rpx;
  font-weight: 700;
  box-shadow: 0 10rpx 24rpx rgba(0, 113, 227, 0.25);
}
</style>
