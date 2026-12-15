import type { FastifyInstance } from 'fastify';
import { buildWebViewExtractorScript } from '@qingke/core';

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

/**
 * Small same-origin listener script injected into proxied H5 preview pages
 * so when the user clicks "自适应识别当前页课表并应用" in the parent UI,
 * the iframe runs our adaptive extractor and sends back its DOM HTML & URL.
 */
function buildIframeBridgeScript(originalUrl: string): string {
  const extractor = buildWebViewExtractorScript();
  return `<script>
(function() {
  var ORIGINAL_URL = ${JSON.stringify(originalUrl)};
  window.addEventListener('message', function(ev) {
    if (ev && ev.data && ev.data.type === 'QINGKE_TRIGGER_EXTRACT') {
      ${extractor}
    }
  });
  // Notify parent of loaded page title & original URL
  try {
    window.parent.postMessage({
      type: 'QINGKE_PAGE_LOADED',
      url: ORIGINAL_URL,
      title: document.title || ''
    }, '*');
  } catch (e) {}

  // Keep relative/same-origin navigation inside our safe portal viewer when user clicks links
  document.addEventListener('click', function(ev) {
    var el = ev.target;
    while (el && el.tagName !== 'A') el = el.parentElement;
    if (!el || !el.getAttribute) return;
    var href = el.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    try {
      var abs = new URL(href, ORIGINAL_URL).toString();
      if (abs.startsWith('http://') || abs.startsWith('https://')) {
        ev.preventDefault();
        window.location.href = '/api/portal/browse?url=' + encodeURIComponent(abs);
      }
    } catch (e) {}
  }, true);
})();
</script>`;
}

export function registerPortalBrowserRoutes(app: FastifyInstance): void {
  // === 1. Built-in Interactive Demo University Academic Portal ===
  // Lets users immediately test: Open URL -> Login -> Navigate to Timetable -> Tap "Adaptive Recognize & Apply" -> Next-time 1-Tap Quick Sync!
  app.get('/api/portal/demo-school', async (req, reply) => {
    const query = (req.query || {}) as { page?: string; updated?: string };
    const page = query.page || 'login';
    const isUpdated = query.updated === '1';

    const bridge = `<script>
window.addEventListener('message', function(ev) {
  if (ev && ev.data && ev.data.type === 'QINGKE_TRIGGER_EXTRACT') {
    ${buildWebViewExtractorScript('generic-table')}
  }
});
try {
  window.parent.postMessage({
    type: 'QINGKE_PAGE_LOADED',
    url: window.location.href,
    title: document.title || '星河大学教务系统'
  }, '*');
} catch (e) {}
</script>`;

    let html = '';
    if (page === 'login') {
      html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>星河大学教务管理系统 - 登录</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #f2f5f9; color: #1d1d1f; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .box { width: 90%; max-width: 380px; background: #fff; border-radius: 20px; padding: 28px 24px; box-shadow: 0 12px 32px rgba(0,0,0,0.06); }
    .logo { font-size: 20px; font-weight: 700; margin-bottom: 6px; }
    .sub { font-size: 13px; color: #6e6e73; margin-bottom: 22px; }
    label { display: block; font-size: 12px; color: #6e6e73; margin-bottom: 6px; }
    input { width: 100%; box-sizing: border-box; padding: 11px 14px; border: 1px solid #d2d2d7; border-radius: 12px; font-size: 15px; margin-bottom: 14px; }
    .btn { display: block; width: 100%; text-align: center; padding: 13px; border-radius: 12px; background: #0071e3; color: #fff; font-weight: 600; text-decoration: none; font-size: 15px; }
    .tip { margin-top: 14px; font-size: 12px; color: #86868b; text-align: center; }
  </style>
</head>
<body>
  <div class="box">
    <div class="logo">🏫 星河大学教务系统（演示门户）</div>
    <div class="sub">体验：登录教务 → 打开课表页 → 点击底部「自适应识别课表并应用」</div>
    <label>学号</label>
    <input type="text" value="2026081201" />
    <label>密码</label>
    <input type="password" value="demo123456" />
    <a class="btn" href="/api/portal/demo-school?page=timetable${isUpdated ? '&updated=1' : ''}">登录并进入我的学期课表 →</a>
    <div class="tip">注：真实学校请直接在上方地址栏输入您学校的教务网址</div>
  </div>
  ${bridge}
</body>
</html>`;
    } else if (page === 'exams') {
      const now = new Date();
      const fmtOffset = (days: number) => {
        const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      };
      html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>星河大学教务管理系统 - 2026秋期末考试安排</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #f5f5f7; color: #1d1d1f; padding: 14px 12px 96px; }
    .bar { display: flex; justify-content: space-between; align-items: center; background: #fff; padding: 12px 14px; border-radius: 14px; margin-bottom: 12px; box-shadow: 0 2px 10px rgba(0,0,0,0.04); }
    .bar-title { font-size: 15px; font-weight: 700; }
    .bar-link { font-size: 12px; color: #0071e3; text-decoration: none; background: #eef5ff; padding: 6px 10px; border-radius: 999px; font-weight: 600; }
    .hint { font-size: 12px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; padding: 9px 12px; border-radius: 12px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 14px; overflow: hidden; font-size: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.04); }
    th, td { border: 1px solid #e5e5ea; padding: 10px 6px; text-align: center; }
    th { background: #fff5f5; font-weight: 700; color: #991b1b; }
  </style>
</head>
<body>
  <div class="bar">
    <div class="bar-title">📝 星河大学 · 2026秋期末考试安排</div>
    <a class="bar-link" href="/api/portal/demo-school?page=timetable">返回学期课表</a>
  </div>
  <div class="hint">✅ 已到达期末考试安排页！点击下方蓝色按钮【自适应识别当前页并应用】，即可把所有期末考一键同步进课表与提醒！</div>
  <table>
    <tr>
      <th>课程名称</th><th>考试时间</th><th>考场教室</th><th>座位号</th><th>备注</th>
    </tr>
    <tr>
      <td>高等数学(上)</td><td>${fmtOffset(2)}(09:00-11:00)</td><td>明德楼-201</td><td>18</td><td>闭卷 · 带学生证</td>
    </tr>
    <tr>
      <td>数据结构与算法</td><td>${fmtOffset(3)}(14:30-16:30)</td><td>信息楼-A305</td><td>07</td><td>闭卷</td>
    </tr>
    <tr>
      <td>大学英语视听说</td><td>${fmtOffset(4)}(09:00-11:00)</td><td>外语楼-308</td><td>25</td><td>需自备调频耳机</td>
    </tr>
    <tr>
      <td>人工智能导论</td><td>${fmtOffset(5)}(14:30-16:30)</td><td>逸夫楼-204</td><td>32</td><td>半开卷</td>
    </tr>
  </table>
  ${bridge}
</body>
</html>`;
    } else {
      const mathRoom = isUpdated ? '智算中心-B402' : '明德楼-201';
      const extraFriRow = isUpdated
        ? `AI前沿设计工作坊<br>1-16周<br>@未来实验室301<br>陈博士`
        : '';

      html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>星河大学教务管理系统 - 2026秋个人课表</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #f5f5f7; color: #1d1d1f; padding: 14px 12px 96px; }
    .bar { display: flex; justify-content: space-between; align-items: center; background: #fff; padding: 12px 14px; border-radius: 14px; margin-bottom: 12px; box-shadow: 0 2px 10px rgba(0,0,0,0.04); }
    .bar-title { font-size: 15px; font-weight: 700; }
    .bar-link { font-size: 12px; color: #0071e3; text-decoration: none; background: #eef5ff; padding: 6px 10px; border-radius: 999px; font-weight: 600; }
    .hint { font-size: 12px; color: #15803d; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 9px 12px; border-radius: 12px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 14px; overflow: hidden; font-size: 11px; box-shadow: 0 2px 12px rgba(0,0,0,0.04); }
    th, td { border: 1px solid #e5e5ea; padding: 6px 4px; text-align: center; vertical-align: middle; }
    th { background: #f9f9fb; font-weight: 600; color: #3a3a3c; }
    .course { background: #f0f7ff; color: #1d4ed8; font-weight: 500; line-height: 1.35; }
  </style>
</head>
<body>
  <div class="bar">
    <div class="bar-title">星河大学 · 2026秋学期个人课表${isUpdated ? '（已调课版）' : ''}</div>
    <div style="display:flex;gap:6px;">
      <a class="bar-link" style="background:#fff1f2;color:#e11d48;" href="/api/portal/demo-school?page=exams">期末考试安排</a>
      <a class="bar-link" href="/api/portal/demo-school?page=timetable&updated=${isUpdated ? '0' : '1'}">${isUpdated ? '切回原课表' : '模拟调课'}</a>
    </div>
  </div>
  <div class="hint">✅ 已到达课表页面！现在点击下方蓝色悬浮按钮【自适应识别当前页课表并应用】即可自动解析并导入！</div>
  <table>
    <tr>
      <th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th>
    </tr>
    <tr>
      <td>第1节</td>
      <td rowspan="2" class="course">高等数学(上)<br>1-16周<br>@${mathRoom}<br>张明远</td>
      <td></td>
      <td></td>
      <td rowspan="2" class="course">离散数学<br>1-16周<br>@理学楼-108<br>赵建华</td>
      <td rowspan="2" class="course">人工智能导论<br>1-16周<br>@逸夫楼-204<br>陈思源</td>
    </tr>
    <tr>
      <td>第2节</td>
      <td></td>
      <td></td>
    </tr>
    <tr>
      <td>第3节</td>
      <td></td>
      <td rowspan="2" class="course">数据结构与算法<br>1-16周<br>@信息楼-A305<br>李清照</td>
      <td rowspan="2" class="course">高等数学(上)<br>1-16周<br>@${mathRoom}<br>张明远</td>
      <td></td>
      <td></td>
    </tr>
    <tr>
      <td>第4节</td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
    <tr>
      <td>第5节</td>
      <td rowspan="2" class="course">大学英语视听说<br>1-16周<br>@外语楼-308<br>Sarah Lin</td>
      <td></td>
      <td></td>
      <td rowspan="2" class="course">数据结构实验<br>1-15周(单)<br>@实验中心-402<br>李清照<hr>大学物理实验<br>2-16周(双)<br>@理科楼-B102<br>王振华</td>
      <td rowspan="2" class="${extraFriRow ? 'course' : ''}">${extraFriRow}</td>
    </tr>
    <tr>
      <td>第6节</td>
      <td></td>
      <td></td>
    </tr>
    <tr>
      <td>第7节</td>
      <td></td>
      <td rowspan="2" class="course">产品交互设计<br>1-14周<br>@艺术楼-206<br>林清</td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
    <tr>
      <td>第8节</td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
  </table>
  ${bridge}
</body>
</html>`;
    }

    return reply.header('Content-Type', 'text/html; charset=utf-8').send(html);
  });

  // === 2. Safe Same-Origin Public Portal Viewer for Arbitrary User-Entered URLs (H5) ===
  app.get('/api/portal/browse', async (req, reply) => {
    const { url } = (req.query || {}) as { url?: string };
    if (!url || !url.trim()) {
      return reply.code(400).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">请输入学校教务系统网址</body></html>'
      );
    }

    let normalizedUrl = url.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }

    let parsed: URL;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      return reply.code(400).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">网址格式不正确，请输入完整网址如 https://jwxt.xxx.edu.cn</body></html>'
      );
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
      return reply.code(403).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">不允许访问内网或保留地址，请使用公开教务网址或在 App 端连接校园网直接打开。</body></html>'
      );
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const upstream = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      const finalUrl = upstream.url || parsed.toString();
      const contentType = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
      let body = await upstream.text();

      if (contentType.includes('html') || /<html|<body|<table/i.test(body)) {
        const baseTag = `<base href="${finalUrl.replace(/"/g, '&quot;')}" />`;
        const bridge = buildIframeBridgeScript(finalUrl);
        if (/<head[^>]*>/i.test(body)) {
          body = body.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
        } else {
          body = `${baseTag}${body}`;
        }
        if (/<\/body>/i.test(body)) {
          body = body.replace(/<\/body>/i, `${bridge}</body>`);
        } else {
          body = `${body}${bridge}`;
        }
        return reply.header('Content-Type', 'text/html; charset=utf-8').send(body);
      }

      return reply.header('Content-Type', contentType).send(body);
    } catch (err) {
      const safeMsg = (err instanceof Error ? err.message : String(err))
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const fallbackHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;background:#f5f5f7;color:#1d1d1f;padding:28px 20px;">
  <div style="max-width:420px;margin:0 auto;background:#fff;border-radius:20px;padding:24px;box-shadow:0 8px 24px rgba(0,0,0,0.05);">
    <div style="font-size:18px;font-weight:700;margin-bottom:10px;">该教务网需校园网直连或外部浏览器打开</div>
    <div style="font-size:13px;color:#6e6e73;line-height:1.6;margin-bottom:14px;">
      目标地址：${parsed.toString().replace(/</g, '&lt;')}<br/>
      连接信息：${safeMsg}
    </div>
    <div style="font-size:13px;color:#1d1d1f;line-height:1.6;background:#f5f5f7;padding:12px 14px;border-radius:12px;">
      <b>快捷解决方案：</b><br/>
      1. <b>iOS / Android App 端</b>：手机连上校园 Wi-Fi/VPN 后，本页面原生 WebView 可直接穿透内网打开并一键识别。<br/>
      2. <b>网页 H5 端</b>：点击右上角「外部打开」，登录进入课表页后复制页面源码或表格，点「粘贴识别」同样自适应导入并记住该校！
    </div>
  </div>
</body>
</html>`;
      return reply.code(200).header('Content-Type', 'text/html; charset=utf-8').send(fallbackHtml);
    }
  });
}
