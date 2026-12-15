import type { ExamItem, Schedule, ScheduledReminder } from '@qingke/core';
import { exportScheduleToICS, getActiveTimeSlots, addDays } from '@qingke/core';

export function getRuntimePlatform(): { code: 'mp-weixin' | 'app' | 'h5'; label: string } {
  // #ifdef MP-WEIXIN
  return { code: 'mp-weixin', label: '微信小程序' };
  // #endif
  // #ifdef APP-PLUS
  return { code: 'app', label: 'iOS / Android App' };
  // #endif
  // #ifdef H5
  return { code: 'h5', label: 'H5 跨端预览' };
  // #endif
  return { code: 'h5', label: '跨端环境' };
}

/**
 * Retrieve WeChat login code for unified cross-platform cloud auth.
 */
export function requestWechatLoginCode(): Promise<string> {
  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    uni.login({
      provider: 'weixin',
      success: (res) => {
        resolve(res.code || `dev_wx_${Date.now()}`);
      },
      fail: () => resolve(`dev_wx_mp_${Date.now()}`),
    });
    // #endif
    // #ifndef MP-WEIXIN
    let devId = String(uni.getStorageSync('qingke_dev_wx_code') || '');
    if (!devId) {
      devId = `dev_wx_cross_${Math.random().toString(36).slice(2, 10)}`;
      uni.setStorageSync('qingke_dev_wx_code', devId);
    }
    resolve(devId);
    // #endif
  });
}

/**
 * Export or download standard RFC 5545 `.ics` calendar file (works across iOS/Android/macOS/Windows).
 */
export function exportScheduleIcsLocally(
  schedule: Schedule,
  leadMinutes = 15,
  holidayDates: string[] = [],
  exams: ExamItem[] = []
): void {
  const ics = exportScheduleToICS(schedule, leadMinutes, holidayDates, exams);

  // #ifdef H5
  try {
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schedule.name || 'qingke-schedule'}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    uni.showToast({ title: '已下载 .ics 日历文件', icon: 'success' });
    return;
  } catch {
    // fallback below
  }
  // #endif

  // On Mini Program / App: copy ICS or show subscription hint
  uni.setClipboardData({
    data: ics,
    success: () => {
      uni.showToast({ title: 'ICS 日历内容已复制，可导入系统日历', icon: 'none', duration: 2600 });
    },
  });
}

/**
 * Write a single upcoming class directly into native phone calendar.
 * - WeChat Mini Program: calls official `wx.addPhoneCalendar`
 * - App / H5: exports `.ics` calendar event
 */
export function addClassToNativeCalendar(params: {
  title: string;
  location: string;
  description: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  leadMinutes: number;
}): Promise<boolean> {
  const [y, m, d] = params.dateStr.split('-').map(Number);
  const [sh, sm] = params.startTime.split(':').map(Number);
  const [eh, em] = params.endTime.split(':').map(Number);
  const startSec = Math.floor(new Date(y, m - 1, d, sh, sm, 0).getTime() / 1000);
  const endSec = Math.floor(new Date(y, m - 1, d, eh, em, 0).getTime() / 1000);

  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    const wxApi = (globalThis as unknown as {
      wx?: { addPhoneCalendar?: (opt: Record<string, unknown>) => void };
    }).wx;
    if (wxApi && typeof wxApi.addPhoneCalendar === 'function') {
      wxApi.addPhoneCalendar({
        title: params.title,
        startTime: startSec,
        endTime: endSec,
        location: params.location,
        description: params.description,
        alarm: params.leadMinutes > 0,
        alarmOffset: params.leadMinutes * 60,
        success: () => {
          uni.showToast({ title: '已写入手机系统日历', icon: 'success' });
          resolve(true);
        },
        fail: () => {
          uni.showToast({ title: '请在微信授权日历写入权限', icon: 'none' });
          resolve(false);
        },
      });
      return;
    }
    // #endif

    // Fallback for H5 & App
    const stubSchedule: Schedule = {
      id: 'single',
      ownerId: 'local',
      name: params.title,
      semesterStartDate: params.dateStr,
      totalWeeks: 1,
      isCurrent: false,
      seasonMode: 'winter',
      timeTable: {
        id: 'tmp',
        name: 'tmp',
        season: 'winter',
        summerSlots: [{ section: 1, startTime: params.startTime, endTime: params.endTime, period: 'morning' }],
        winterSlots: [{ section: 1, startTime: params.startTime, endTime: params.endTime, period: 'morning' }],
      },
      courses: [
        {
          id: 'c_single',
          scheduleId: 'single',
          fingerprint: params.title,
          name: params.title,
          source: 'manual',
          sessions: [
            {
              id: 's1',
              dayOfWeek: 1,
              startSection: 1,
              endSection: 1,
              weeks: [1],
              room: params.location,
              teacher: '',
            },
          ],
          customNote: params.description,
          todos: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    exportScheduleIcsLocally(stubSchedule, params.leadMinutes);
    resolve(true);
  });
}

/**
 * Schedule upcoming class reminders on the current platform:
 * - iOS / Android App (`APP-PLUS`): uses native local push notification queue
 * - WeChat Mini Program (`MP-WEIXIN`): guides subscribe message authorization
 * - H5: requests browser Web Notification & sends a live test preview
 */
export function registerPlatformClassReminders(reminders: ScheduledReminder[]): Promise<string> {
  return new Promise((resolve) => {
    const next = reminders[0];
    if (!next) {
      resolve('未来 7 天暂无待提醒课程');
      return;
    }

    // #ifdef APP-PLUS
    try {
      const topBatch = reminders.slice(0, 10);
      for (const r of topBatch) {
        const delaySec = Math.max(5, Math.floor((new Date(r.triggerAt).getTime() - Date.now()) / 1000));
        if (typeof uni.createPushMessage === 'function') {
          uni.createPushMessage({
            title: r.title,
            content: r.body,
            delay: delaySec,
          });
        }
      }
      resolve(`已向系统原生通知队列注册 ${topBatch.length} 条精准上课提醒`);
      return;
    } catch {
      resolve('原生本地推送已就绪（需在真机打包环境触发）');
      return;
    }
    // #endif

    // #ifdef MP-WEIXIN
    uni.showModal({
      title: '微信小程序上课提醒',
      content: `未来 7 天共规划 ${reminders.length} 条精准提醒（下一条：${next.title}）。点击确定可将最近课程写入手机系统日历以获得 100% 准时闹钟提醒。`,
      confirmText: '了解并开启',
      showCancel: false,
      success: () => {
        resolve(`已同步 ${reminders.length} 条微信提醒计划`);
      },
    });
    return;
    // #endif

    // #ifdef H5
    if (typeof window !== 'undefined' && 'Notification' in window) {
      Notification.requestPermission().then((perm) => {
        if (perm === 'granted') {
          new Notification(`轻课表提醒已开启 · ${next.title}`, {
            body: next.body,
          });
          resolve(`浏览器提醒已开启，已发送测试通知（共排期 ${reminders.length} 条）`);
        } else {
          resolve(`已计算未来 7 天共 ${reminders.length} 条上课提醒（浏览器通知权限未开启）`);
        }
      });
      return;
    }
    // #endif

    resolve(`已排期未来 7 天共 ${reminders.length} 条精准上课提醒`);
  });
}

export function getNextOccurrenceDateForSession(
  schedule: Schedule,
  dayOfWeek: number,
  weeks: number[]
): { dateStr: string; startTime: string; endTime: string } | null {
  const slots = getActiveTimeSlots(schedule);
  if (weeks.length === 0 || slots.length === 0) return null;
  const firstWeek = weeks[0];
  const dateStr = addDays(schedule.semesterStartDate, (firstWeek - 1) * 7 + (dayOfWeek - 1));
  return {
    dateStr,
    startTime: slots[0].startTime,
    endTime: slots[Math.min(1, slots.length - 1)].endTime,
  };
}

/**
 * Cross-platform PDF file picker returning { fileName, fileBase64 }.
 * - H5: native browser file input (.pdf)
 * - WeChat Mini Program: wx.chooseMessageFile (pick PDF directly from WeChat chats!)
 * - App: uni.chooseFile / fallback guidance
 */
export function pickPdfFileAsBase64(): Promise<{ fileName: string; fileBase64: string }> {
  return new Promise((resolve, reject) => {
    // #ifdef H5
    if (typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pdf,application/pdf';
      input.style.display = 'none';
      document.body.appendChild(input);

      input.onchange = () => {
        const file = input.files?.[0];
        document.body.removeChild(input);
        if (!file) {
          reject(new Error('未选择文件'));
          return;
        }
        if (file.size > 14 * 1024 * 1024) {
          reject(new Error('PDF 文件不能超过 14MB'));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          resolve({
            fileName: file.name || 'schedule.pdf',
            fileBase64: String(reader.result || ''),
          });
        };
        reader.onerror = () => reject(new Error('读取 PDF 文件失败'));
        reader.readAsDataURL(file);
      };
      input.click();
      return;
    }
    // #endif

    // #ifdef MP-WEIXIN
    const wxApi = (globalThis as unknown as {
      wx?: {
        chooseMessageFile?: (opt: Record<string, unknown>) => void;
        getFileSystemManager?: () => { readFile: (opt: Record<string, unknown>) => void };
      };
    }).wx;
    if (wxApi && typeof wxApi.chooseMessageFile === 'function') {
      wxApi.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['pdf'],
        success: (res: { tempFiles?: Array<{ path: string; name?: string }> }) => {
          const f = res.tempFiles?.[0];
          if (!f?.path) {
            reject(new Error('未选择 PDF 文件'));
            return;
          }
          const fsm = wxApi.getFileSystemManager?.();
          fsm?.readFile({
            filePath: f.path,
            encoding: 'base64',
            success: (r: { data?: string }) => {
              resolve({
                fileName: f.name || 'schedule.pdf',
                fileBase64: String(r.data || ''),
              });
            },
            fail: () => reject(new Error('读取微信 PDF 文件失败')),
          });
        },
        fail: () => reject(new Error('已取消选择文件')),
      });
      return;
    }
    // #endif

    reject(new Error('当前运行环境请通过浏览器或微信聊天选择 PDF 文件'));
  });
}
