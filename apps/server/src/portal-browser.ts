import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildWebViewExtractorScript } from '@qingke/core';

/**
 * Ephemeral in-memory per-tab cookie jar for interactive portal browsing.
 * Allows real Chinese university login/redirect flows (route + JSESSIONID + CAPTCHA cookies)
 * to function smoothly inside the embedded H5 portal viewport without storing any credentials.
 */
interface SessionEntry {
  cookies: Map<string, Map<string, string>>; // hostname -> (cookieName -> cookieValue)
  lastUsed: number;
}

const sessionJars = new Map<string, SessionEntry>();
const SESSION_TTL_MS = 30 * 60 * 1000;

function getOrCreateSession(sid?: string): { sid: string; entry: SessionEntry } {
  const now = Date.now();
  // Prune expired sessions lazily
  for (const [k, v] of sessionJars.entries()) {
    if (now - v.lastUsed > SESSION_TTL_MS) {
      sessionJars.delete(k);
    }
  }
  const id = sid && /^[a-zA-Z0-9_-]{8,40}$/.test(sid) ? sid : crypto.randomBytes(10).toString('hex');
  let entry = sessionJars.get(id);
  if (!entry) {
    entry = { cookies: new Map(), lastUsed: now };
    sessionJars.set(id, entry);
  } else {
    entry.lastUsed = now;
  }
  return { sid: id, entry };
}

function storeResponseCookies(entry: SessionEntry, url: URL, headers: Headers): void {
  const rawList: string[] =
    typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie')!]
        : [];

  const host = url.hostname.toLowerCase();
  let hostMap = entry.cookies.get(host);
  if (!hostMap) {
    hostMap = new Map();
    entry.cookies.set(host, hostMap);
  }

  for (const raw of rawList) {
    const firstPart = raw.split(';')[0]?.trim();
    if (!firstPart || !firstPart.includes('=')) continue;
    const eq = firstPart.indexOf('=');
    const name = firstPart.slice(0, eq).trim();
    const val = firstPart.slice(eq + 1).trim();
    if (!name) continue;
    if (val === '' || val === '""' || /Max-Age=0/i.test(raw)) {
      hostMap.delete(name);
    } else {
      hostMap.set(name, val);
    }
  }
}

function buildCookieHeader(entry: SessionEntry, url: URL): string {
  const host = url.hostname.toLowerCase();
  const pairs: string[] = [];
  for (const [storedHost, map] of entry.cookies.entries()) {
    if (host === storedHost || host.endsWith(`.${storedHost}`)) {
      for (const [k, v] of map.entries()) {
        pairs.push(`${k}=${v}`);
      }
    }
  }
  return pairs.join('; ');
}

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

function decodeHtmlBuffer(buf: Uint8Array, contentType: string): string {
  const headerCharset = contentType.match(/charset=([^;\s]+)/i)?.[1]?.toLowerCase() || '';
  if (/gbk|gb2312|gb18030/.test(headerCharset)) {
    return new TextDecoder('gb18030').decode(buf);
  }
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  // Inspect HTML meta charset if header didn't specify GBK
  const headSlice = utf8.slice(0, 2000);
  if (/charset\s*=\s*["']?\s*(?:gbk|gb2312|gb18030)/i.test(headSlice)) {
    return new TextDecoder('gb18030').decode(buf);
  }
  return utf8;
}

function extractClientRedirectUrl(html: string, baseUrl: string): string | null {
  // 1. `<meta http-equiv="refresh" content="0; url=/jwglxt">`
  const metaMatch = html.match(
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*([^"'\s>]+)/i
  );
  if (metaMatch?.[1]) {
    try {
      return new URL(metaMatch[1].replace(/^['"]|['"]$/g, ''), baseUrl).toString();
    } catch {
      return null;
    }
  }

  // 2. Tiny JS-only redirect page (< 2500 chars with location.href = "...")
  if (html.length < 2500 && !/<form|<table|<input/i.test(html)) {
    const jsMatch = html.match(
      /(?:window|self|top|document)\.location(?:\.href)?\s*=\s*["']([^"']+)["']/i
    );
    if (jsMatch?.[1]) {
      try {
        return new URL(jsMatch[1], baseUrl).toString();
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function fetchFollowingRedirectsWithJar(params: {
  initialUrl: string;
  method: 'GET' | 'POST';
  body?: string;
  contentType?: string;
  entry: SessionEntry;
}): Promise<{ finalUrl: string; status: number; contentType: string; buf: Uint8Array }> {
  let currentUrl = params.initialUrl;
  let method: 'GET' | 'POST' = params.method;
  let body = params.body;
  let reqContentType = params.contentType;

  for (let hop = 0; hop < 8; hop++) {
    const parsed = new URL(currentUrl);
    if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
      throw new Error('目标地址属于内网或保留网段，已被安全策略拦截');
    }

    const cookieHeader = buildCookieHeader(params.entry, parsed);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);

    const resp = await fetch(parsed.toString(), {
      method,
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        ...(method === 'POST' && reqContentType ? { 'Content-Type': reqContentType } : {}),
      },
      body: method === 'POST' ? body : undefined,
      signal: controller.signal,
    });
    clearTimeout(timer);

    storeResponseCookies(params.entry, parsed, resp.headers);

    // Handle HTTP 3xx redirects carrying cookies cleanly
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      const loc = resp.headers.get('location');
      if (loc) {
        currentUrl = new URL(loc, parsed.toString()).toString();
        if (resp.status !== 307 && resp.status !== 308) {
          method = 'GET';
          body = undefined;
          reqContentType = undefined;
        }
        continue;
      }
    }

    const respType = resp.headers.get('content-type') || 'text/html; charset=utf-8';
    const arrBuf = new Uint8Array(await resp.arrayBuffer());

    // Automatically follow `<meta http-equiv="refresh">` & tiny JS redirects server-side!
    if (respType.includes('html') || arrBuf.length < 4000) {
      const text = decodeHtmlBuffer(arrBuf, respType);
      const clientRedirect = extractClientRedirectUrl(text, parsed.toString());
      if (clientRedirect && clientRedirect !== currentUrl) {
        currentUrl = clientRedirect;
        method = 'GET';
        body = undefined;
        reqContentType = undefined;
        continue;
      }
    }

    return {
      finalUrl: parsed.toString(),
      status: resp.status,
      contentType: respType,
      buf: arrBuf,
    };
  }

  throw new Error('教务系统跳转次数过多，请使用外部浏览器打开');
}

function buildIframeBridgeScript(originalUrl: string, sid: string): string {
  const extractor = buildWebViewExtractorScript();
  return `<script>
(function() {
  var ORIGINAL_URL = ${JSON.stringify(originalUrl)};
  var SID = ${JSON.stringify(sid)};

  function wrapBrowseUrl(absUrl) {
    return '/api/portal/browse?sid=' + encodeURIComponent(SID) + '&url=' + encodeURIComponent(absUrl);
  }

  window.addEventListener('message', function(ev) {
    if (ev && ev.data && ev.data.type === 'QINGKE_TRIGGER_EXTRACT') {
      ${extractor}
    }
  });

  try {
    window.parent.postMessage({
      type: 'QINGKE_PAGE_LOADED',
      url: ORIGINAL_URL,
      sid: SID,
      title: document.title || ''
    }, '*');
  } catch (e) {}

  // Keep link clicks inside our same-origin portal browser preserving session cookies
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
        window.location.href = wrapBrowseUrl(abs);
      }
    } catch (e) {}
  }, true);

  // Rewrite form submissions to route cleanly through our session-aware proxy
  document.addEventListener('submit', function(ev) {
    var form = ev.target;
    if (!form || form.tagName !== 'FORM') return;
    try {
      var rawAction = form.getAttribute('action') || ORIGINAL_URL;
      var absAction = new URL(rawAction, ORIGINAL_URL).toString();
      if (absAction.indexOf('/api/portal/browse') === -1) {
        form.setAttribute('action', wrapBrowseUrl(absAction));
      }
    } catch (e) {}
  }, true);
})();
</script>`;
}

function rewriteHtmlForViewer(html: string, finalUrl: string, sid: string): string {
  const baseTag = `<base href="${finalUrl.replace(/"/g, '&quot;')}" />`;
  const bridge = buildIframeBridgeScript(finalUrl, sid);

  let out = html
    // Remove restrictive meta CSP that blocks base/bridge script in preview iframe
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, '')
    // Rewrite any remaining meta refresh URLs through our viewer
    .replace(
      /(<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*)([^"'\s>]+)/gi,
      (_m, prefix, rawTarget) => {
        try {
          const abs = new URL(rawTarget.replace(/^['"]|['"]$/g, ''), finalUrl).toString();
          return `${prefix}/api/portal/browse?sid=${encodeURIComponent(sid)}&url=${encodeURIComponent(abs)}`;
        } catch {
          return `${prefix}${rawTarget}`;
        }
      }
    );

  // Proxy CAPTCHA / verification images through the same session jar so the student sees the real matching CAPTCHA
  out = out.replace(
    /(<img\b[^>]*\bsrc\s*=\s*["'])([^"']*(?:captcha|kaptcha|verify|checkcode|yzm|rand)[^"']*)(["'])/gi,
    (_m, p1, src, p3) => {
      try {
        const abs = new URL(src, finalUrl).toString();
        return `${p1}/api/portal/asset?sid=${encodeURIComponent(sid)}&url=${encodeURIComponent(abs)}${p3}`;
      } catch {
        return `${p1}${src}${p3}`;
      }
    }
  );

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
  } else {
    out = `${baseTag}${out}`;
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, `${bridge}</body>`);
  } else {
    out = `${out}${bridge}`;
  }
  return out;
}

export function registerPortalBrowserRoutes(app: FastifyInstance): void {
  // Support standard HTML form POST payloads for portal logins without extra plugins
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body, done) => {
      done(null, body);
    }
  );

  // === 1. Built-in Interactive Demo University Academic Portal ===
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
    <div class="sub">体验：登录教务 → 打开课表页/考试页 → 点击底部「自适应识别并应用」</div>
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
  <div class="hint">✅ 已到达课表页面！现在点击下方蓝色悬浮按钮【自适应识别当前页并应用】即可自动解析并导入！</div>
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

  // === 2. Same-session binary asset proxy (for CAPTCHA / verification images) ===
  app.get('/api/portal/asset', async (req, reply) => {
    const { url, sid } = (req.query || {}) as { url?: string; sid?: string };
    if (!url) return reply.code(400).send();
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
        return reply.code(403).send();
      }
      const { entry } = getOrCreateSession(sid);
      const res = await fetchFollowingRedirectsWithJar({
        initialUrl: parsed.toString(),
        method: 'GET',
        entry,
      });
      return reply
        .header('Content-Type', res.contentType)
        .header('Cache-Control', 'no-store')
        .send(Buffer.from(res.buf));
    } catch {
      return reply.code(502).send();
    }
  });

  // === 3. Full Session-Aware Public Portal Browser (GET + POST + Redirects + Meta-Refresh + GBK!) ===
  const handleBrowse = async (
    urlRaw: string | undefined,
    sidRaw: string | undefined,
    method: 'GET' | 'POST',
    rawBody?: string,
    reqContentType?: string
  ): Promise<{ status: number; contentType: string; body: string | Buffer }> => {
    if (!urlRaw || !urlRaw.trim()) {
      return {
        status: 400,
        contentType: 'text/html; charset=utf-8',
        body: '<html><body style="font-family:sans-serif;padding:24px;">请输入学校教务系统网址</body></html>',
      };
    }

    let normalizedUrl = urlRaw.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }

    let parsed: URL;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      return {
        status: 400,
        contentType: 'text/html; charset=utf-8',
        body: '<html><body style="font-family:sans-serif;padding:24px;">网址格式不正确，请输入完整网址如 https://jwxt.xxx.edu.cn</body></html>',
      };
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
      return {
        status: 403,
        contentType: 'text/html; charset=utf-8',
        body: '<html><body style="font-family:sans-serif;padding:24px;">不允许访问内网或保留地址，请使用公开教务网址或在 App 端连接校园网直接打开。</body></html>',
      };
    }

    const { sid, entry } = getOrCreateSession(sidRaw);

    try {
      const fetched = await fetchFollowingRedirectsWithJar({
        initialUrl: parsed.toString(),
        method,
        body: rawBody,
        contentType: reqContentType,
        entry,
      });

      const isHtml =
        fetched.contentType.includes('html') ||
        /<html|<head|<body|<table|<form/i.test(
          new TextDecoder('utf-8', { fatal: false }).decode(fetched.buf.slice(0, 1200))
        );

      if (isHtml) {
        const decoded = decodeHtmlBuffer(fetched.buf, fetched.contentType);
        const rewritten = rewriteHtmlForViewer(decoded, fetched.finalUrl, sid);
        return {
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: rewritten,
        };
      }

      return {
        status: 200,
        contentType: fetched.contentType,
        body: Buffer.from(fetched.buf),
      };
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
    <div style="font-size:13px;color:#1d1d1f;line-height:1.6;background:#f5f5f7;padding:14px;border-radius:14px;">
      <b>2 种无障碍导入方案：</b><br/>
      1. <b>手机 App 端（iOS / Android）</b>：连接校园 Wi-Fi / VPN 后，原生 WebView 可直接访问内网并一键识别。<br/>
      2. <b>网页端最快方案</b>：点右上角「外开」登录后进入课表页，导出 <b>PDF 课表</b> 上传，或复制页面源码点左下角「粘贴识别」即可！
    </div>
  </div>
</body>
</html>`;
      return {
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: fallbackHtml,
      };
    }
  };

  app.get('/api/portal/browse', async (req, reply) => {
    const { url, sid } = (req.query || {}) as { url?: string; sid?: string };
    const result = await handleBrowse(url, sid, 'GET');
    return reply.code(result.status).header('Content-Type', result.contentType).send(result.body);
  });

  app.post('/api/portal/browse', async (req, reply) => {
    const { url, sid } = (req.query || {}) as { url?: string; sid?: string };
    const bodyStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    const result = await handleBrowse(
      url,
      sid,
      'POST',
      bodyStr,
      String(req.headers['content-type'] || 'application/x-www-form-urlencoded')
    );
    return reply.code(result.status).header('Content-Type', result.contentType).send(result.body);
  });
}
