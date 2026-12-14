import type { AcademicSystemType } from '../types.js';

/**
 * Generates self-contained, zero-dependency JS extraction scripts injected
 * inside iOS / Android App WebView (`APP-PLUS` native WebView).
 *
 * Compliance & UX design:
 *  - Detects whether the page is still at Login / CAS / CAPTCHA stage
 *    (if so, notifies the native container to keep WebView visible for manual user auth —
 *    NEVER attempts to crack or bypass CAPTCHAs!).
 *  - Once user reaches the timetable page, extracts raw HTML or JSON directly in-browser
 *    using the student's active session & posts it back via uni.postMessage / QingKeBridge.
 */
export function buildWebViewExtractorScript(systemType: AcademicSystemType): string {
  return `(function() {
  try {
    var href = String(window.location.href || '');
    var docHtml = document.documentElement ? document.documentElement.outerHTML : '';
    var hasPasswordInput = !!document.querySelector('input[type="password"]');
    var hasCaptcha = !!document.querySelector('img[src*="captcha" i], img[src*="verify" i], img[id*="code" i], input[name*="captcha" i], .geetest_holder, #nc_1_wrapper');

    function emit(payload) {
      var msg = JSON.stringify(payload);
      if (window.uni && typeof window.uni.postMessage === 'function') {
        window.uni.postMessage({ data: payload });
      } else if (window.plus && window.plus.webview) {
        window.parent.postMessage(msg, '*');
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.QingKeBridge) {
        window.webkit.messageHandlers.QingKeBridge.postMessage(msg);
      } else if (window.QingKeBridge && typeof window.QingKeBridge.postMessage === 'function') {
        window.QingKeBridge.postMessage(msg);
      } else {
        window.parent.postMessage(msg, '*');
      }
    }

    if (hasPasswordInput || hasCaptcha) {
      emit({
        type: 'AUTH_REQUIRED',
        url: href,
        hasCaptcha: hasCaptcha,
        message: hasCaptcha
          ? '检测到教务系统登录或安全验证码，请手动完成验证后点击“提取课表”'
          : '请先完成学校教务系统登录'
      });
      return;
    }

    var systemType = ${JSON.stringify(systemType)};
    var extracted = '';
    var format = 'html';

    // 1. Check iframe documents (many older 正方/青果/强智 portals render schedule inside an iframe)
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      try {
        var fDoc = frames[i].contentDocument || frames[i].contentWindow.document;
        if (fDoc && fDoc.documentElement) {
          var fHtml = fDoc.documentElement.outerHTML;
          if (/kbgrid_table_0|Table1|kbtable|kbcontent|TaskActivity|Pri_StuSel/i.test(fHtml)) {
            extracted = fHtml;
            break;
          }
        }
      } catch (e) {}
    }

    // 2. Fallback to current document HTML
    if (!extracted) {
      extracted = docHtml;
    }

    var looksLikeSchedule = /kbgrid_table_0|timetable_con|Table1|kbtable|kbcontent|TaskActivity|xskcb|selectCourseList|星期一|周一/i.test(extracted);

    emit({
      type: looksLikeSchedule ? 'SCHEDULE_EXTRACTED' : 'NAVIGATE_HINT',
      systemType: systemType,
      format: format,
      url: href,
      title: document.title || '',
      content: looksLikeSchedule ? extracted : '',
      message: looksLikeSchedule
        ? '已识别到当前页面课表数据，正在解析并对比变更...'
        : '请先在教务系统中点开【个人课表 / 学期课表】页面，再点击下方提取按钮'
    });
  } catch (err) {
    console.error('[QingKeExtractor]', err);
  }
})();`;
}
