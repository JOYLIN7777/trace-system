/**
 * 登录鉴权与用户管理接口层：
 * - 令牌保存在 localStorage（trace-auth-token / trace-auth-user），不参与服务端数据同步；
 * - apiRequest 统一携带 Authorization: Bearer <token>，遇到 401 自动清理登录态并广播 trace-auth-expired 事件；
 * - 提供登录、当前用户、修改密码、管理员维护用户（增删改）等接口。
 */

const TOKEN_KEY = 'trace-auth-token';
const USER_KEY = 'trace-auth-user';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  status: string;
  createTime?: string;
  updateTime?: string;
}

interface ApiResult<T> {
  code: number;
  message: string;
  data: T;
}

export class ApiError extends Error {
  code: number;
  status: number;
  constructor(message: string, code: number, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw || raw === 'null') return null;
    const u = JSON.parse(raw) as AuthUser;
    if (!u || typeof u !== 'object') return null;
    // 历史缓存里曾把 null 序列化成字符串 "null"，这里统一清洗掉
    const fixed = { ...u } as AuthUser;
    if (typeof fixed.displayName === 'string') {
      const d = fixed.displayName.trim();
      if (!d || d.toLowerCase() === 'null' || d.toLowerCase() === 'undefined') fixed.displayName = '';
    }
    if (typeof fixed.username === 'string' && fixed.username.trim().toLowerCase() === 'null') {
      fixed.username = '';
    }
    return fixed;
  } catch {
    return null;
  }
}

export function setAuth(token: string, user: AuthUser) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

export function updateStoredUser(user: AuthUser) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

/** 统一附加令牌请求头（同步层 / 向量检索层 / 鉴权接口共用） */
export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return {
    ...(extra ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function isAdmin(): boolean {
  return getStoredUser()?.role === 'admin';
}

export interface RequestOptions {
  /** 静默模式：401 不广播登录失效事件（用于启动时探测） */
  silent401?: boolean;
  timeoutMs?: number;
}

/** 通用 JSON 请求：自动带令牌、校验业务码、401 时清理登录态 */
export async function apiRequest<T>(path: string, init: RequestInit = {}, opts: RequestOptions = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12000);
  try {
    let res: Response;
    try {
      res = await fetch(path, {
        ...init,
        headers: authHeaders({ 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) }),
        signal: ctrl.signal,
      });
    } catch {
      throw new ApiError('网络请求失败：请确认后端服务已启动', -1, 0);
    }
    const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
    if (res.status === 401 || json?.code === 401) {
      clearAuth();
      if (!opts.silent401) {
        window.dispatchEvent(new CustomEvent('trace-auth-expired'));
      }
      throw new ApiError(json?.message || '登录已过期，请重新登录', 401, 401);
    }
    if (!res.ok || !json || json.code !== 200) {
      throw new ApiError(json?.message || `请求失败（HTTP ${res.status}）`, json?.code ?? -1, res.status);
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

export interface LoginResp {
  token: string;
  expiresAt: number;
  user: AuthUser;
}

export async function login(username: string, password: string): Promise<AuthUser> {
  const data = await apiRequest<LoginResp>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  }, { silent401: true });
  setAuth(data.token, data.user);
  return data.user;
}

export async function fetchMe(): Promise<AuthUser> {
  const user = await apiRequest<AuthUser>('/api/v1/auth/me', {}, { silent401: true });
  updateStoredUser(user);
  return user;
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  await apiRequest('/api/v1/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ oldPassword, newPassword }),
  });
}

export async function logout(): Promise<void> {
  try {
    await apiRequest('/api/v1/auth/logout', { method: 'POST' });
  } catch {
    // 令牌无状态，接口失败也直接清理本地登录态
  }
  clearAuth();
}

// ---------- 管理员：用户管理 ----------

export async function listUsers(): Promise<AuthUser[]> {
  return apiRequest<AuthUser[]>('/api/v1/users');
}

export async function createUser(input: {
  username: string;
  password: string;
  displayName: string;
  role: 'admin' | 'user';
  status: '启用' | '停用';
}): Promise<AuthUser> {
  return apiRequest<AuthUser>('/api/v1/users', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateUser(id: number, patch: {
  displayName?: string;
  role?: 'admin' | 'user';
  status?: '启用' | '停用';
  password?: string;
}): Promise<AuthUser> {
  return apiRequest<AuthUser>(`/api/v1/users/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
}

export async function deleteUser(id: number): Promise<void> {
  await apiRequest(`/api/v1/users/${id}`, { method: 'DELETE' });
}
