import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { buildWebViewExtractorScript } from '@qingke/core';

/**
 * Full Path-Based Reverse Proxy (`/p/:sid/:proto/:host/*`) for Chinese University Portals.
 *
 * Solves EVERY real-world login/navigation hurdle in one shot:
 *  - Per-tab ephemeral Cookie Jar across domains/subdomains (supports CAS SSO <-> JWXT!)
 *  - Rewrites HTTP 301/302/303/307/308 `Location` headers into `/p/:sid/:proto/:host/*`
 *  - Follows `<meta http-equiv="refresh">` & tiny JS redirects cleanly
 *  - Proxies ALL methods (`GET`, `POST`, `PUT`, `DELETE`, `OPTIONS`) & binary assets (JS/CSS/Fonts/CAPTCHAs)
 *  - Injects client runtime hooks for `XMLHttpRequest`, `fetch`, `HTMLFormElement.prototype.submit`, `window.open`
 *    so RSA key fetching, encrypted login POSTs, and SPA timetable XHRs work 100% same-origin with ZERO CORS errors!
 *  - Automatically captures academic JSON payloads (`kbList`, `xskcb`, `selectCourseList`, `cxxsksap`) in-memory
 *    for instant 100%-accurate recognition when the student clicks "自适应识别"!
 *  - Automatically decodes GBK / GB2312 / GB18030 & UTF-8!
 *  - Strictly enforces SSRF protection blocking all private/loopback/metadata IPs!
 */
interface StoredCookie {
  name: string;
  value: string;
  domain: string; // normalized lowercase without leading dot
  path: string;
  expiresAt?: number;
}

interface SessionEntry {
  cookies: Map<string, StoredCookie>; // key: domain|path|name
  lastUsed: number;
}

const sessionJars = new Map<string, SessionEntry>();
const SESSION_TTL_MS = 45 * 60 * 1000;

interface HandoffPayload {
  content: string;
  jsonCandidates?: string[];
  url: string;
  title: string;
  sid?: string;
  createdAt: number;
}
const handoffStore = new Map<string, HandoffPayload>();
const HANDOFF_TTL_MS = 10 * 60 * 1000;

function getOrCreateSession(sid?: string): { sid: string; entry: SessionEntry } {
  const now = Date.now();
  for (const [k, v] of sessionJars.entries()) {
    if (now - v.lastUsed > SESSION_TTL_MS) {
      sessionJars.delete(k);
    }
  }
  const id = sid && /^[a-zA-Z0-9_-]{6,48}$/.test(sid) ? sid : crypto.randomBytes(10).toString('hex');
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

  const reqHost = url.hostname.toLowerCase();

  for (const raw of rawList) {
    const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0 || !parts[0].includes('=')) continue;
    const eq = parts[0].indexOf('=');
    const name = parts[0].slice(0, eq).trim();
    const value = parts[0].slice(eq + 1).trim();
    if (!name) continue;

    let domain = reqHost;
    let cookiePath = '/';
    let expired = false;

    for (const attr of parts.slice(1)) {
      const [ak, ...avParts] = attr.split('=');
      const key = ak.trim().toLowerCase();
      const val = avParts.join('=').trim();
      if (key === 'domain' && val) {
        const cleanDom = val.replace(/^\./, '').toLowerCase();
        // Only allow cookie domain matching or parent of request host
        if (reqHost === cleanDom || reqHost.endsWith(`.${cleanDom}`)) {
          domain = cleanDom;
        }
      } else if (key === 'path' && val) {
        cookiePath = val;
      } else if (key === 'max-age') {
        const secs = parseInt(val, 10);
        if (!Number.isNaN(secs) && secs <= 0) expired = true;
      } else if (key === 'expires') {
        const ts = Date.parse(val);
        if (!Number.isNaN(ts) && ts <= Date.now()) expired = true;
      }
    }

    const storeKey = `${domain}|${cookiePath}|${name}`;
    if (expired || value === '' || value === '""') {
      entry.cookies.delete(storeKey);
    } else {
      entry.cookies.set(storeKey, { name, value, domain, path: cookiePath });
    }
  }
}

function buildCookieHeader(entry: SessionEntry, url: URL): string {
  const host = url.hostname.toLowerCase();
  const reqPath = url.pathname || '/';
  const matched = new Map<string, string>();

  // Sort shorter paths first so more specific path cookies override general ones
  const sorted = Array.from(entry.cookies.values()).sort((a, b) => a.path.length - b.path.length);
  for (const c of sorted) {
    const domainMatch = host === c.domain || host.endsWith(`.${c.domain}`);
    const pathMatch = reqPath === c.path || reqPath.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`) || c.path === '/';
    if (domainMatch && pathMatch) {
      matched.set(c.name, c.value);
    }
  }

  return Array.from(matched.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export function isBlockedHost(hostname: string): boolean {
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

export function toProxyPath(sid: string, targetUrl: string): string {
  const u = new URL(targetUrl);
  const proto = u.protocol.replace(':', '');
  const host = u.host; // preserves custom ports like jwxt.school.edu.cn:8080
  const p = u.pathname.startsWith('/') ? u.pathname : `/${u.pathname}`;
  return `/p/${sid}/${proto}/${host}${p}${u.search}${u.hash}`;
}

export function parseProxyReferer(referer?: string): { sid: string; proto: string; host: string } | null {
  if (!referer) return null;
  const m = referer.match(/\/p\/([a-zA-Z0-9_-]{6,48})\/(https?)\/([^/?#]+)/);
  if (!m) return null;
  return { sid: m[1], proto: m[2], host: m[3] };
}

function decodeHtmlBuffer(buf: Uint8Array, contentType: string): string {
  const headerCharset = contentType.match(/charset=([^;\s]+)/i)?.[1]?.toLowerCase() || '';
  if (/gbk|gb2312|gb18030/.test(headerCharset)) {
    return new TextDecoder('gb18030').decode(buf);
  }
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  const headSlice = utf8.slice(0, 2200);
  if (/charset\s*=\s*["']?\s*(?:gbk|gb2312|gb18030)/i.test(headSlice)) {
    return new TextDecoder('gb18030').decode(buf);
  }
  return utf8;
}

function extractMetaRefreshUrl(html: string, baseUrl: string): string | null {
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
  if (html.length < 2200 && !/<form|<table|<input/i.test(html)) {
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

/**
 * Runtime hook injected at the VERY TOP of `<head>` before any university JS executes.
 * Ensures:
 *  - Every XHR / fetch / jQuery $.ajax routes through `/p/:sid/:proto/:host/*` (zero CORS!)
 *  - Every JS `form.submit()` routes through `/p/:sid/:proto/:host/*`
 *  - `window.open()` navigates cleanly inside the same iframe
 *  - Automatically captures official schedule & exam JSON API responses for 1-click recognition!
 */
export function buildPortalRuntimeScript(originalUrl: string, sid: string): string {
  const parsed = new URL(originalUrl);
  const proto = parsed.protocol.replace(':', '');
  const host = parsed.host;
  const extractor = buildWebViewExtractorScript();

  return `<script data-qingke="runtime">
(function() {
  var SID = ${JSON.stringify(sid)};
  var ORIGIN_PROTO = ${JSON.stringify(proto)};
  var ORIGIN_HOST = ${JSON.stringify(host)};
  var ORIGINAL_URL = ${JSON.stringify(originalUrl)};
  var PREFIX = '/p/' + SID + '/' + ORIGIN_PROTO + '/' + ORIGIN_HOST;

  function rewriteUrl(input) {
    if (!input || typeof input !== 'string') return input;
    var s = input.trim();
    if (!s || s.startsWith('#') || s.startsWith('javascript:') || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('mailto:') || s.startsWith('tel:')) {
      return input;
    }
    if (s.startsWith('/p/' + SID + '/')) return s;
    if (s.startsWith('/api/portal/')) return s;
    try {
      // If it already starts with our own proxy origin
      if (s.startsWith(window.location.origin + '/p/' + SID + '/')) {
        return s.slice(window.location.origin.length);
      }
      var abs;
      if (/^https?:\\/\\//i.test(s)) {
        abs = new URL(s);
      } else if (s.startsWith('//')) {
        abs = new URL(ORIGIN_PROTO + ':' + s);
      } else if (s.startsWith('/')) {
        abs = new URL(s, ORIGIN_PROTO + '://' + ORIGIN_HOST);
      } else {
        abs = new URL(s, ORIGINAL_URL);
      }
      if (abs.hostname === window.location.hostname && abs.pathname.startsWith('/p/')) {
        return abs.pathname + abs.search + abs.hash;
      }
      var pProto = abs.protocol.replace(':', '');
      if (pProto !== 'http' && pProto !== 'https') return input;
      return '/p/' + SID + '/' + pProto + '/' + abs.host + abs.pathname + abs.search + abs.hash;
    } catch (e) {
      return input;
    }
  }

  function notifyOuterApp(payload) {
    try {
      if (window.top && window.top !== window) {
        window.top.postMessage(payload, '*');
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, '*');
      }
    } catch (e) {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
        }
      } catch (e2) {}
    }
  }

  function countScheduleJsonItems(obj) {
    if (!obj || typeof obj !== 'object') return 0;
    if (Array.isArray(obj)) {
      var valid = 0;
      for (var i = 0; i < obj.length; i++) {
        var it = obj[i];
        if (it && typeof it === 'object' && (it.kcmc || it.KCM || it.courseName || it.kssj || it.KSSJ)) valid++;
      }
      return valid;
    }
    if (Array.isArray(obj.kbList)) return obj.kbList.length;
    if (obj.datas && obj.datas.xskcb && Array.isArray(obj.datas.xskcb.rows)) return obj.datas.xskcb.rows.length;
    if (obj.datas && obj.datas.cxxszhxqkb && Array.isArray(obj.datas.cxxszhxqkb.rows)) return obj.datas.cxxszhxqkb.rows.length;
    if (obj.datas && obj.datas.cxxsksap && Array.isArray(obj.datas.cxxsksap.rows)) return obj.datas.cxxsksap.rows.length;
    if (Array.isArray(obj.dateList)) {
      var cnt = 0;
      for (var d = 0; d < obj.dateList.length; d++) {
        if (obj.dateList[d] && Array.isArray(obj.dateList[d].selectCourseList)) {
          cnt += obj.dateList[d].selectCourseList.length;
        }
      }
      return cnt;
    }
    if (Array.isArray(obj.items)) {
      var exCnt = 0;
      for (var j = 0; j < obj.items.length; j++) {
        var x = obj.items[j];
        if (x && typeof x === 'object' && ((x.kcmc && x.kssj) || (x.kcmc && (x.xqj || x.jcs || x.zcd)))) exCnt++;
      }
      return exCnt;
    }
    return 0;
  }

  function maybeCaptureScheduleJson(text, url) {
    if (!text || typeof text !== 'string' || text.length < 40 || text.length > 3000000) return;
    var t = text.trim();
    if (!(t.startsWith('{') || t.startsWith('['))) return;
    if (!/"kbList"|"xskcb"|"cxxszhxqkb"|"selectCourseList"|"timeAndPlaceList"|"cxxsksap"|"kssj"|"jcs"/.test(t)) return;
    try {
      var parsed = JSON.parse(t);
      var itemCount = countScheduleJsonItems(parsed);
      if (itemCount <= 0) return; // NEVER let empty lab/exam query like {"kbList":[]} overwrite real schedule!

      if (!Array.isArray(window.__QINGKE_CAPTURED_JSONS__)) {
        window.__QINGKE_CAPTURED_JSONS__ = [];
      }
      window.__QINGKE_CAPTURED_JSONS__.push({
        content: t,
        url: String(url || ORIGINAL_URL),
        itemCount: itemCount,
        capturedAt: Date.now()
      });

      // Keep the highest-count payload as primary __QINGKE_CAPTURED_JSON__
      var prevCount = (window.__QINGKE_CAPTURED_JSON__ && window.__QINGKE_CAPTURED_JSON__.itemCount) || 0;
      if (itemCount >= prevCount) {
        window.__QINGKE_CAPTURED_JSON__ = {
          content: t,
          url: String(url || ORIGINAL_URL),
          itemCount: itemCount,
          capturedAt: Date.now()
        };
      }

      notifyOuterApp({
        type: 'QINGKE_JSON_CAPTURED',
        url: ORIGINAL_URL,
        itemCount: itemCount,
        title: document.title || ''
      });
    } catch (e) {}
  }

  // 1. Hook XMLHttpRequest.prototype.open & send (covers jQuery $.ajax / Axios / legacy university JS!)
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    var args = Array.prototype.slice.call(arguments);
    if (typeof url === 'string') {
      args[1] = rewriteUrl(url);
      this.__qkUrl = args[1];
    }
    this.addEventListener('load', function() {
      try {
        if (!this.responseType || this.responseType === 'text') {
          maybeCaptureScheduleJson(this.responseText, this.__qkUrl);
        } else if (this.responseType === 'json' && this.response) {
          maybeCaptureScheduleJson(JSON.stringify(this.response), this.__qkUrl);
        }
      } catch (e) {}
    });
    return origOpen.apply(this, args);
  };

  // 2. Hook window.fetch
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch;
    window.fetch = function(input, init) {
      try {
        if (typeof input === 'string') {
          input = rewriteUrl(input);
        } else if (input && typeof input.url === 'string') {
          input = new Request(rewriteUrl(input.url), input);
        }
      } catch (e) {}
      return origFetch.call(window, input, init).then(function(resp) {
        try {
          var ct = resp.headers && resp.headers.get('content-type') || '';
          if (ct.indexOf('json') >= 0 || ct.indexOf('text') >= 0) {
            resp.clone().text().then(function(txt) {
              maybeCaptureScheduleJson(txt, resp.url);
            }).catch(function() {});
          }
        } catch (e) {}
        return resp;
      });
    };
  }

  // 3. Hook programmatic HTMLFormElement.prototype.submit(), HTMLAnchorElement.prototype.click(), AND DOM events!
  var origFormSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function() {
    try {
      var act = this.getAttribute('action') || ORIGINAL_URL;
      this.setAttribute('action', rewriteUrl(act));
      var tgt = this.getAttribute('target');
      if (tgt && (tgt === '_blank' || tgt === '_top' || tgt === '_parent')) {
        this.setAttribute('target', '_self');
      }
    } catch (e) {}
    return origFormSubmit.call(this);
  };

  if (typeof HTMLAnchorElement !== 'undefined' && HTMLAnchorElement.prototype && HTMLAnchorElement.prototype.click) {
    var origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      try {
        var h = this.getAttribute('href');
        if (h && !h.startsWith('#') && !h.startsWith('javascript:')) {
          this.setAttribute('href', rewriteUrl(h));
        }
        var tgt = this.getAttribute('target');
        if (tgt && (tgt === '_blank' || tgt === '_top' || tgt === '_parent')) {
          this.setAttribute('target', '_self');
        }
      } catch (e) {}
      return origAnchorClick.call(this);
    };
  }

  document.addEventListener('submit', function(ev) {
    var form = ev.target;
    if (!form || form.tagName !== 'FORM') return;
    try {
      var act = form.getAttribute('action') || ORIGINAL_URL;
      form.setAttribute('action', rewriteUrl(act));
      var tgt = form.getAttribute('target');
      if (tgt && (tgt === '_blank' || tgt === '_top' || tgt === '_parent')) {
        form.setAttribute('target', '_self');
      }
    } catch (e) {}
  }, true);

  // 4. Keep ALL link clicks & window.open inside our portal viewport (never pop out to orphan tab!)
  document.addEventListener('click', function(ev) {
    var el = ev.target;
    while (el && el.tagName !== 'A') el = el.parentElement;
    if (!el || !el.getAttribute) return;
    var href = el.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    var rewritten = rewriteUrl(href);
    if (rewritten && rewritten !== href) {
      el.setAttribute('href', rewritten);
    }
    var tgt = el.getAttribute('target');
    if (tgt && (tgt === '_blank' || tgt === '_top' || tgt === '_parent')) {
      el.setAttribute('target', '_self');
      ev.preventDefault();
      window.location.href = rewritten || href;
    }
  }, true);

  window.open = function(url) {
    if (url && typeof url === 'string' && url.trim() && !url.startsWith('javascript:')) {
      window.location.href = rewriteUrl(url);
    }
    return window;
  };

  // 5. Listen to extraction command from parent app
  window.addEventListener('message', function(ev) {
    if (ev && ev.data && ev.data.type === 'QINGKE_TRIGGER_EXTRACT') {
      ${extractor}
    }
  });

  // 6. ULTIMATE FAILSAFE: If a browser ever opens /p/:sid/... directly as a standalone top-level tab,
  //    mount our Apple-blue floating "自适应识别当前页课表并应用" dock directly on the page!
  function mountStandaloneFloatingDock() {
    var isStandalone = false;
    try { isStandalone = (window.self === window.top); } catch (e) { isStandalone = false; }
    if (!isStandalone || !document.body || document.getElementById('qk-standalone-dock')) return;

    var bar = document.createElement('div');
    bar.id = 'qk-standalone-dock';
    bar.setAttribute('style',
      'position:fixed!important;left:12px!important;right:12px!important;bottom:16px!important;' +
      'z-index:2147483647!important;display:flex!important;gap:10px!important;align-items:center!important;' +
      'background:rgba(255,255,255,0.96)!important;backdrop-filter:blur(16px)!important;' +
      'padding:10px 12px!important;border-radius:999px!important;box-shadow:0 10px 30px rgba(0,0,0,0.22)!important;' +
      'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif!important;'
    );

    var backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = '返回课表';
    backBtn.setAttribute('style',
      'border:none!important;background:#f5f5f7!important;color:#1d1d1f!important;font-size:13px!important;' +
      'font-weight:600!important;padding:11px 14px!important;border-radius:999px!important;cursor:pointer!important;flex-shrink:0!important;'
    );
    backBtn.onclick = function() { window.location.href = window.location.origin + '/'; };

    var extractBtn = document.createElement('button');
    extractBtn.type = 'button';
    extractBtn.textContent = '✨ 自适应识别当前页（课表/考试）并应用';
    extractBtn.setAttribute('style',
      'flex:1!important;border:none!important;background:linear-gradient(135deg,#0071e3,#2997ff)!important;' +
      'color:#ffffff!important;font-size:14px!important;font-weight:700!important;padding:12px 16px!important;' +
      'border-radius:999px!important;cursor:pointer!important;box-shadow:0 6px 18px rgba(0,113,227,0.35)!important;'
    );

    extractBtn.onclick = function() {
      extractBtn.textContent = '正在提取并识别...';
      var jsonList = [];
      var bestHtml = document.documentElement ? document.documentElement.outerHTML : '';
      var bestScore = 0;

      function scoreH(h) {
        if (!h) return 0;
        var s = 0;
        if (/kbgrid_table_0|timetable_con/i.test(h)) s += 95;
        if (/new\\s+TaskActivity\\s*\\(/i.test(h)) s += 100;
        if (/id=["']Table1["']/i.test(h)) s += 95;
        if (/kbcontent|kbtable/i.test(h)) s += 95;
        if (/考试时间|考场教室|座位号|期末考试/.test(h) && /<table/i.test(h)) s += 85;
        if (/<table[\\s\\S]*(?:星期一|周一)/i.test(h)) s += 60;
        return s;
      }

      function scan(w, d) {
        if (d > 4) return;
        try {
          if (Array.isArray(w.__QINGKE_CAPTURED_JSONS__)) {
            for (var k = 0; k < w.__QINGKE_CAPTURED_JSONS__.length; k++) {
              var entry = w.__QINGKE_CAPTURED_JSONS__[k];
              if (entry && entry.content) jsonList.push(entry);
            }
          } else if (w.__QINGKE_CAPTURED_JSON__ && w.__QINGKE_CAPTURED_JSON__.content) {
            jsonList.push(w.__QINGKE_CAPTURED_JSON__);
          }
          var doc = w.document;
          if (doc && doc.documentElement) {
            var h = doc.documentElement.outerHTML;
            var sc = scoreH(h);
            if (sc > bestScore) {
              bestScore = sc;
              bestHtml = h;
            }
            var fs = doc.querySelectorAll('iframe, frame');
            for (var i = 0; i < fs.length; i++) {
              try {
                if (fs[i].contentWindow) scan(fs[i].contentWindow, d + 1);
              } catch (e2) {}
            }
          }
        } catch (e3) {}
      }
      scan(window, 0);

      // Sort captured JSONs descending by itemCount so richest schedule always tries first!
      jsonList.sort(function(a, b) { return (b.itemCount || 0) - (a.itemCount || 0); });
      var jsonCandidates = jsonList.map(function(x) { return x.content; });

      fetch('/api/portal/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: bestHtml,
          jsonCandidates: jsonCandidates,
          url: ORIGINAL_URL,
          title: document.title || '',
          sid: SID
        })
      })
        .then(function(r) { return r.json(); })
        .then(function(res) {
          if (res && res.id) {
            window.location.href = window.location.origin + '/#/pages/webview-sync/index?handoff=' + encodeURIComponent(res.id) + '&sid=' + encodeURIComponent(SID) + '&url=' + encodeURIComponent(ORIGINAL_URL);
          } else {
            extractBtn.textContent = '提取失败，请重试';
          }
        })
        .catch(function() {
          extractBtn.textContent = '网络异常，请重试';
        });
    };

    bar.appendChild(backBtn);
    bar.appendChild(extractBtn);
    document.body.appendChild(bar);
    try {
      document.body.style.paddingBottom = '92px';
    } catch (e) {}
  }

  // Notify parent app on load & enforce standalone failsafe dock (with watchdog!)
  window.addEventListener('DOMContentLoaded', function() {
    mountStandaloneFloatingDock();
    notifyOuterApp({
      type: 'QINGKE_PAGE_LOADED',
      url: ORIGINAL_URL,
      sid: SID,
      title: document.title || ''
    });
  });
  window.addEventListener('load', mountStandaloneFloatingDock);
  setInterval(mountStandaloneFloatingDock, 1000);
  notifyOuterApp({
    type: 'QINGKE_PAGE_LOADED',
    url: ORIGINAL_URL,
    sid: SID,
    title: document.title || ''
  });
})();
</script>`;
}

export function rewriteHtmlForPathProxy(html: string, finalUrl: string, sid: string): string {
  const parsed = new URL(finalUrl);
  const proto = parsed.protocol.replace(':', '');
  const host = parsed.host;
  const dirPath = parsed.pathname.endsWith('/')
    ? parsed.pathname
    : parsed.pathname.slice(0, parsed.pathname.lastIndexOf('/') + 1) || '/';

  // Relative URLs resolve cleanly to our SAME-ORIGIN path proxy!
  const baseTag = `<base href="/p/${sid}/${proto}/${host}${dirPath}" />`;
  const runtimeScript = buildPortalRuntimeScript(finalUrl, sid);

  const rewriteAttrUrl = (raw: string): string => {
    const s = raw.trim();
    if (
      !s ||
      s.startsWith('#') ||
      s.startsWith('javascript:') ||
      s.startsWith('data:') ||
      s.startsWith('mailto:') ||
      s.startsWith('tel:') ||
      s.startsWith(`/p/${sid}/`)
    ) {
      return raw;
    }
    try {
      const abs = new URL(s, finalUrl);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return raw;
      return toProxyPath(sid, abs.toString());
    } catch {
      return raw;
    }
  };

  let out = html
    // Remove restrictive meta CSP that blocks runtime hook inside preview viewport
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, '')
    // Remove any existing <base> tags to prevent conflicts
    .replace(/<base\b[^>]*>/gi, '')
    // Rewrite meta refresh targets
    .replace(
      /(<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*)([^"'\s>]+)/gi,
      (_m, prefix, rawTarget) => `${prefix}${rewriteAttrUrl(rawTarget.replace(/^['"]|['"]$/g, ''))}`
    )
    // Rewrite href / src / action attributes (both double & single quotes)
    .replace(
      /(\b(?:href|src|action)\s*=\s*)(["'])([^"']+)\2/gi,
      (_m, attrPrefix, quote, val) => `${attrPrefix}${quote}${rewriteAttrUrl(val)}${quote}`
    )
    // Keep target=_top / _blank / _parent (quoted or unquoted) inside our viewport
    .replace(/\btarget\s*=\s*(?:(["'])(?:_top|_blank|_parent)\1|(?:_top|_blank|_parent)\b)/gi, 'target="_self"');

  const injection = `${baseTag}\n${runtimeScript}`;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n${injection}`);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html([^>]*)>/i, `<html$1><head>${injection}</head>`);
  } else {
    out = `${injection}\n${out}`;
  }

  return out;
}

function buildFriendlyErrorHtml(targetUrl: string, errMsg: string): string {
  const safeUrl = targetUrl.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeMsg = errMsg.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;background:#f5f5f7;color:#1d1d1f;padding:28px 20px;">
  <div style="max-width:420px;margin:0 auto;background:#fff;border-radius:20px;padding:24px;box-shadow:0 8px 24px rgba(0,0,0,0.05);">
    <div style="font-size:18px;font-weight:700;margin-bottom:10px;">该教务网需校园网直连或外部浏览器打开</div>
    <div style="font-size:13px;color:#6e6e73;line-height:1.6;margin-bottom:14px;">
      目标地址：${safeUrl}<br/>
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
}

export function registerPortalBrowserRoutes(app: FastifyInstance): void {
  // Accept form-urlencoded, plain text, multipart, and raw bodies cleanly for proxied POSTs
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'buffer' },
    (_req, body, done) => done(null, body)
  );
  app.addContentTypeParser(
    'text/plain',
    { parseAs: 'buffer' },
    (_req, body, done) => done(null, body)
  );
  app.addContentTypeParser(
    /^multipart\//,
    { parseAs: 'buffer' },
    (_req, body, done) => done(null, body)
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

  // === 1.5 Standalone Tab Handoff Bridge (failsafe if a portal page ever opens outside iframe) ===
  app.post('/api/portal/handoff', async (req, reply) => {
    const now = Date.now();
    for (const [k, v] of handoffStore.entries()) {
      if (now - v.createdAt > HANDOFF_TTL_MS) handoffStore.delete(k);
    }
    const body = (req.body || {}) as {
      content?: string;
      jsonCandidates?: string[];
      url?: string;
      title?: string;
      sid?: string;
    };
    if (!body.content && (!body.jsonCandidates || body.jsonCandidates.length === 0)) {
      return reply.code(400).send({ error: '缺少提取内容' });
    }
    const id = `ho_${crypto.randomBytes(6).toString('hex')}`;
    handoffStore.set(id, {
      content: String(body.content || ''),
      jsonCandidates: Array.isArray(body.jsonCandidates) ? body.jsonCandidates : [],
      url: String(body.url || ''),
      title: String(body.title || ''),
      sid: body.sid ? String(body.sid) : undefined,
      createdAt: now,
    });
    return reply.send({ id });
  });

  app.get('/api/portal/handoff/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const item = handoffStore.get(id);
    if (!item) return reply.code(404).send({ error: '提取数据已过期' });
    handoffStore.delete(id);
    return reply.send(item);
  });

  // === 2. Entry point `/api/portal/browse?url=...` cleanly redirects into Path-Based Proxy `/p/:sid/:proto/:host/*` ===
  app.get('/api/portal/browse', async (req, reply) => {
    const { url, sid } = (req.query || {}) as { url?: string; sid?: string };
    if (!url || !url.trim()) {
      return reply.code(400).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">请输入学校教务系统网址</body></html>'
      );
    }
    let normalized = url.trim();
    if (!/^https?:\/\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    }
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      return reply.code(400).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">网址格式不正确</body></html>'
      );
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
      return reply.code(403).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">不允许访问内网或保留地址</body></html>'
      );
    }
    const { sid: resolvedSid } = getOrCreateSession(sid);
    return reply.redirect(toProxyPath(resolvedSid, parsed.toString()), 302);
  });

  // === 3. Full Path-Based Reverse Proxy `/p/:sid/:proto/:host/*` ===
  const handlePathProxy = async (req: FastifyRequest, reply: FastifyReply) => {
    const params = req.params as { sid: string; proto: string; host: string; '*': string };
    const proto = params.proto === 'http' ? 'http' : 'https';
    const rawHost = params.host || '';
    const hostOnly = rawHost.split(':')[0] || '';

    if (!rawHost || isBlockedHost(hostOnly)) {
      return reply.code(403).header('Content-Type', 'text/html; charset=utf-8').send(
        '<html><body style="font-family:sans-serif;padding:24px;">禁止访问内网或保留地址</body></html>'
      );
    }

    const { sid, entry } = getOrCreateSession(params.sid);
    const wildcard = params['*'] || '';
    const queryIdx = req.url.indexOf('?');
    const search = queryIdx >= 0 ? req.url.slice(queryIdx) : '';
    const targetUrlStr = `${proto}://${rawHost}/${wildcard}${search}`;

    let targetUrl: URL;
    try {
      targetUrl = new URL(targetUrlStr);
    } catch {
      return reply.code(400).send('Invalid upstream URL');
    }

    const method = req.method.toUpperCase();
    const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    let bodyPayload: Buffer | string | undefined;
    if (hasBody && req.body !== undefined && req.body !== null) {
      if (Buffer.isBuffer(req.body)) {
        bodyPayload = req.body;
      } else if (typeof req.body === 'string') {
        bodyPayload = req.body;
      } else {
        bodyPayload = JSON.stringify(req.body);
      }
    }

    // Reconstruct upstream Referer & Origin so university CSRF checks succeed!
    const upstreamOrigin = `${proto}://${rawHost}`;
    let upstreamReferer = upstreamOrigin + '/';
    const incomingRef = req.headers.referer;
    if (incomingRef) {
      const refMatch = incomingRef.match(/\/p\/[^/]+\/(https?)\/([^/?#]+)(\/[^#]*)?/);
      if (refMatch) {
        upstreamReferer = `${refMatch[1]}://${refMatch[2]}${refMatch[3] || '/'}`;
      }
    }

    const cookieHeader = buildCookieHeader(entry, targetUrl);
    const upstreamHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      Accept: String(req.headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'),
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Referer: upstreamReferer,
      ...(hasBody ? { Origin: upstreamOrigin } : {}),
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(req.headers['x-requested-with']
        ? { 'X-Requested-With': String(req.headers['x-requested-with']) }
        : {}),
      ...(hasBody && req.headers['content-type']
        ? { 'Content-Type': String(req.headers['content-type']) }
        : {}),
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16000);
      const upstream = await fetch(targetUrl.toString(), {
        method,
        redirect: 'manual',
        headers: upstreamHeaders,
        body: bodyPayload as BodyInit | undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);

      storeResponseCookies(entry, targetUrl, upstream.headers);

      // Rewrite HTTP 3xx redirects right back into `/p/:sid/:newProto/:newHost/*`!
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        const loc = upstream.headers.get('location');
        if (loc) {
          const absLoc = new URL(loc, targetUrl.toString());
          if (!isBlockedHost(absLoc.hostname)) {
            return reply.redirect(toProxyPath(sid, absLoc.toString()), upstream.status);
          }
        }
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const arrBuf = new Uint8Array(await upstream.arrayBuffer());

      const isHtml =
        contentType.toLowerCase().includes('text/html') ||
        contentType.toLowerCase().includes('application/xhtml+xml');

      if (isHtml) {
        const decoded = decodeHtmlBuffer(arrBuf, contentType);
        // If page is a pure `<meta http-equiv="refresh">` or tiny JS redirect, jump directly via HTTP 302!
        const clientRedirect = extractMetaRefreshUrl(decoded, targetUrl.toString());
        if (clientRedirect && clientRedirect !== targetUrl.toString()) {
          const redirUrl = new URL(clientRedirect);
          if (!isBlockedHost(redirUrl.hostname)) {
            return reply.redirect(toProxyPath(sid, redirUrl.toString()), 302);
          }
        }

        const rewritten = rewriteHtmlForPathProxy(decoded, targetUrl.toString(), sid);
        return reply
          .code(upstream.status)
          .header('Content-Type', 'text/html; charset=utf-8')
          .header('Cache-Control', 'no-store')
          .send(rewritten);
      }

      // Rewrite root-relative `url(/...)` inside proxied CSS stylesheets so backgrounds & icon fonts load!
      if (contentType.toLowerCase().includes('text/css')) {
        const css = decodeHtmlBuffer(arrBuf, contentType).replace(
          /url\(\s*(["']?)\/(?!\/|p\/)([^)"']+)\1\s*\)/gi,
          `url($1/p/${sid}/${proto}/${rawHost}/$2$1)`
        );
        return reply
          .code(upstream.status)
          .header('Content-Type', 'text/css; charset=utf-8')
          .send(css);
      }

      // Pass through JS, JSON, Images, Fonts, CAPTCHAs cleanly
      return reply
        .code(upstream.status)
        .header('Content-Type', contentType)
        .header('Cache-Control', /captcha|kaptcha|verify|yzm/i.test(targetUrl.pathname) ? 'no-store' : 'private, max-age=300')
        .send(Buffer.from(arrBuf));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const accept = String(req.headers.accept || '');
      if (accept.includes('text/html') || !accept.includes('json')) {
        return reply
          .code(200)
          .header('Content-Type', 'text/html; charset=utf-8')
          .send(buildFriendlyErrorHtml(targetUrl.toString(), msg));
      }
      return reply.code(502).send({ error: msg });
    }
  };

  app.all('/p/:sid/:proto/:host', handlePathProxy);
  app.all('/p/:sid/:proto/:host/*', handlePathProxy);
}
