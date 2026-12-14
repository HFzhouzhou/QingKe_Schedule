import crypto from 'node:crypto';

const DEFAULT_SECRET = process.env.QINGKE_JWT_SECRET || 'qingke-schedule-dev-secret-change-in-prod';

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export interface AuthTokenPayload {
  uid: string;
  username: string;
  exp: number;
}

export function signAuthToken(uid: string, username: string, ttlDays = 30): string {
  const payload: AuthTokenPayload = {
    uid,
    username,
    exp: Math.floor(Date.now() / 1000) + ttlDays * 24 * 3600,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', DEFAULT_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', DEFAULT_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthTokenPayload;
    if (!payload.uid || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function generateShareCode(): string {
  // Unambiguous uppercase alphanumeric characters (exclude 0/O/1/I)
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = 'QK';
  const bytes = crypto.randomBytes(4);
  for (let i = 0; i < 4; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * Exchange WeChat Mini Program `wx.login()` code for openid.
 * - Production: calls official `https://api.weixin.qq.com/sns/jscode2session` when
 *   WECHAT_APPID & WECHAT_SECRET are configured.
 * - Local/Dev: generates a deterministic dev openid so developers can test
 *   Mini Program <-> iOS <-> Android cloud sync immediately without AppSecret.
 */
export async function resolveWechatOpenId(code: string): Promise<{ openid: string; mode: 'live' | 'dev' }> {
  const appid = process.env.WECHAT_APPID;
  const secret = process.env.WECHAT_SECRET;

  if (appid && secret && !code.startsWith('dev_')) {
    const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
      appid
    )}&secret=${encodeURIComponent(secret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`;
    const res = await fetch(url);
    const data = (await res.json()) as { openid?: string; errcode?: number; errmsg?: string };
    if (!data.openid) {
      throw new Error(`微信登录失败: ${data.errmsg || data.errcode || '未获取到 openid'}`);
    }
    return { openid: data.openid, mode: 'live' };
  }

  // Dev fallback: stable deterministic openid from code
  const digest = crypto.createHash('sha256').update(code || 'default-wx-user').digest('hex').slice(0, 16);
  return { openid: `wx_dev_${digest}`, mode: 'dev' };
}
