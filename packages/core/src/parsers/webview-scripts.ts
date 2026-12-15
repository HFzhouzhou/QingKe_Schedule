import type { AcademicSystemType } from '../types.js';

/**
 * Generates a self-contained, zero-dependency adaptive JS extraction script
 * injected inside iOS / Android App WebView (`APP-PLUS`) or same-origin H5 preview.
 *
 * Works for ANY school in China — even schools NOT in our built-in directory!
 *  - Detects whether the page is still at Login / CAS / CAPTCHA stage
 *    (strictly compliant: hands control to the student to complete login/CAPTCHA manually!).
 *  - Recursively scans main document + all same-origin iframes (including nested framesets)
 *    to locate the highest-confidence schedule DOM / TaskActivity script / table!
 *  - Captures exact `url` & `title` so the app remembers the school's schedule entry
 *    for 1-tap repeat sync next time!
 */
export function buildWebViewExtractorScript(systemType?: AcademicSystemType): string {
  return `(function() {
  try {
    var href = String(window.location.href || '');
    var pageTitle = String(document.title || '').trim();

    function emit(payload) {
      var msg = JSON.stringify(payload);
      if (window.uni && typeof window.uni.postMessage === 'function') {
        window.uni.postMessage({ data: payload });
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.QingKeBridge) {
        window.webkit.messageHandlers.QingKeBridge.postMessage(msg);
      } else if (window.QingKeBridge && typeof window.QingKeBridge.postMessage === 'function') {
        window.QingKeBridge.postMessage(msg);
      } else {
        try {
          if (window.top && window.top !== window) {
            window.top.postMessage(payload, '*');
          } else if (window.parent && window.parent !== window) {
            window.parent.postMessage(payload, '*');
          }
        } catch (e) {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(payload, '*');
          }
        }
      }
    }

    function scoreHtml(html) {
      if (!html) return 0;
      var s = 0;
      if (/new\\s+TaskActivity\\s*\\(/i.test(html)) s += 100;
      if (/kbgrid_table_0|timetable_con/i.test(html)) s += 95;
      if (/id=["']Table1["']/i.test(html) && /\\{第?\\d+/.test(html)) s += 95;
      if (/class=["'][^"']*kbcontent/i.test(html) || /id=["']kbtable["']/i.test(html)) s += 95;
      if (/Pri_StuSel|kingosoft/i.test(html)) s += 85;
      if (/<table[\\s\\S]*星期一|周一/i.test(html)) s += 60;
      if (/第[一二三四五六七八九十1-9].*节/.test(html)) s += 20;
      if (/考试时间|考场|座位号|期末考试/.test(html) && /<table/i.test(html)) s += 85;
      return s;
    }

    var bestHtml = document.documentElement ? document.documentElement.outerHTML : '';
    var bestScore = scoreHtml(bestHtml);
    var bestUrl = href;

    // 0. Check if our portal proxy runtime already captured an exact schedule/exam XHR JSON payload!
    var capturedJson = '';
    try {
      if (window.__QINGKE_CAPTURED_JSON__ && window.__QINGKE_CAPTURED_JSON__.content) {
        capturedJson = String(window.__QINGKE_CAPTURED_JSON__.content);
      }
    } catch (e) {}

    function scanFrames(win, depth) {
      if (depth > 3) return;
      try {
        if (!capturedJson && win.__QINGKE_CAPTURED_JSON__ && win.__QINGKE_CAPTURED_JSON__.content) {
          capturedJson = String(win.__QINGKE_CAPTURED_JSON__.content);
        }
      } catch (e) {}
      var list = [];
      try { list = win.document.querySelectorAll('iframe, frame'); } catch (e) { return; }
      for (var i = 0; i < list.length; i++) {
        try {
          var childWin = list[i].contentWindow;
          var childDoc = list[i].contentDocument || (childWin && childWin.document);
          if (childDoc && childDoc.documentElement) {
            var h = childDoc.documentElement.outerHTML;
            var sc = scoreHtml(h);
            if (sc > bestScore) {
              bestScore = sc;
              bestHtml = h;
              bestUrl = String(childWin.location.href || href);
            }
            scanFrames(childWin, depth + 1);
          }
        } catch (e) {}
      }
    }

    scanFrames(window, 0);

    if (capturedJson) {
      emit({
        type: 'SCHEDULE_EXTRACTED',
        systemType: ${JSON.stringify(systemType || 'generic-table')},
        url: bestUrl,
        portalUrl: href,
        title: pageTitle,
        score: 120,
        content: capturedJson,
        message: '已直接捕获教务系统标准课表/考试接口数据，正在智能解析...'
      });
      return;
    }

    var hasPasswordInput = !!document.querySelector('input[type="password"]');
    var hasCaptcha = !!document.querySelector('img[src*="captcha" i], img[src*="verify" i], input[name*="captcha" i], .geetest_holder');

    if (bestScore < 50 && (hasPasswordInput || hasCaptcha)) {
      emit({
        type: 'AUTH_REQUIRED',
        url: href,
        title: pageTitle,
        hasCaptcha: hasCaptcha,
        message: '检测到登录或验证码页面，请先手动登录并进入【个人课表】页面后再点击识别'
      });
      return;
    }

    emit({
      type: bestScore >= 40 ? 'SCHEDULE_EXTRACTED' : 'NAVIGATE_HINT',
      systemType: ${JSON.stringify(systemType || 'generic-table')},
      url: bestUrl,
      portalUrl: href,
      title: pageTitle,
      score: bestScore,
      content: bestScore >= 40 ? bestHtml : '',
      message: bestScore >= 40
        ? '已自动捕获当前页面课表结构，正在智能识别...'
        : '当前页未检测到课表表格，请先在教务系统中点开【学期课表 / 个人课表】页再试'
    });
  } catch (err) {
    console.error('[QingKeAdaptiveExtractor]', err);
  }
})();`;
}
