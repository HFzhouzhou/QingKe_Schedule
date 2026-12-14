const STORAGE_SERVER_URL_KEY = 'qingke_server_url';
const STORAGE_TOKEN_KEY = 'qingke_auth_token';

export function getServerBaseUrl(): string {
  const saved = uni.getStorageSync(STORAGE_SERVER_URL_KEY);
  if (typeof saved === 'string' && saved.trim()) {
    return saved.trim().replace(/\/$/, '');
  }
  // #ifdef H5
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    if (window.location.port === '5173') {
      return `${window.location.protocol}//${window.location.hostname}:3456`;
    }
    return window.location.origin.replace(/\/$/, '');
  }
  // #endif
  return 'http://193.112.193.58:3456';
}

export function setServerBaseUrl(url: string): void {
  uni.setStorageSync(STORAGE_SERVER_URL_KEY, url.trim().replace(/\/$/, ''));
}

export function getAuthToken(): string {
  return String(uni.getStorageSync(STORAGE_TOKEN_KEY) || '');
}

export function setAuthToken(token: string): void {
  if (!token) {
    uni.removeStorageSync(STORAGE_TOKEN_KEY);
  } else {
    uni.setStorageSync(STORAGE_TOKEN_KEY, token);
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  data?: Record<string, unknown> | unknown;
  timeout?: number;
}

export function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const baseUrl = getServerBaseUrl();
  const token = getAuthToken();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  return new Promise<T>((resolve, reject) => {
    uni.request({
      url,
      method: options.method || 'GET',
      data: options.data as string | Record<string, unknown> | ArrayBuffer | undefined,
      timeout: options.timeout || 12000,
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T);
        } else {
          const errData = (res.data || {}) as { error?: string; message?: string };
          reject(new Error(errData.error || errData.message || `请求失败 (${res.statusCode})`));
        }
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '网络连接失败，请检查云服务地址或网络状态'));
      },
    });
  });
}
