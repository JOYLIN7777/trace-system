/**
 * 本地数据跨端口同步层：
 * 浏览器 localStorage 按 origin 隔离（localhost:5173 与 localhost:8088 互不相通），
 * 因此把 trace-* 数据（项目 / 档案 / 模型配置 / 助手对话 / 窗口位置等）同步到服务端 user_data_store 表：
 *  - 启动时先拉取服务端数据：服务端更新则覆盖本地，本地独有则推送到服务端（首次迁移）；
 *  - 运行期间拦截 localStorage.setItem/removeItem，对 trace-* 键防抖推送到服务端；
 *  - 后端不可用时静默降级为纯本地模式，不影响任何功能。
 */
import { authHeaders, getToken } from '@/lib/auth';

const API_BASE = '/api/v1/user-data';
const META_KEY = 'trace-sync-meta';
const SYNC_PREFIX = 'trace-';

interface ServerItem {
  key: string;
  payload: string;
  updatedAt: number;
}

interface ApiResult<T> {
  code: number;
  message: string;
  data: T;
}

/** 登录态相关键不参与同步（令牌按端口/浏览器各自登录，避免跨端泄露） */
function isSyncKey(key: string): boolean {
  return key.startsWith(SYNC_PREFIX)
    && !key.startsWith('trace-auth-')
    && key !== META_KEY
    && key !== 'trace-sync-state';
}

function readMeta(): Record<string, number> {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? (obj as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeMeta(meta: Record<string, number>) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

function rawSet(key: string, value: string) {
  Storage.prototype.setItem.call(localStorage, key, value);
}

async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: authHeaders({ 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) }),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
    if (!res.ok || !json || json.code !== 200) {
      throw new Error(json?.message || `HTTP ${res.status}`);
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 推送（防抖） ----------

const pending = new Map<string, { payload: string; updatedAt: number }>();
const timers = new Map<string, number>();
let hookInstalled = false;

function flushKey(key: string) {
  const item = pending.get(key);
  pending.delete(key);
  timers.delete(key);
  if (!item) return;
  const meta = readMeta();
  meta[key] = item.updatedAt;
  writeMeta(meta);
  void fetchJson(`${API_BASE}/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ payload: item.payload, updatedAt: item.updatedAt }),
  }).catch(() => {
    // 后端不可用时静默失败：本地数据仍然有效，下次写入/启动时会再次尝试
  });
}

function schedulePush(key: string, value: string) {
  const updatedAt = Date.now();
  pending.set(key, { payload: value, updatedAt });
  const old = timers.get(key);
  if (old) window.clearTimeout(old);
  timers.set(
    key,
    window.setTimeout(() => flushKey(key), 350),
  );
}

function scheduleDelete(key: string) {
  pending.delete(key);
  const old = timers.get(key);
  if (old) window.clearTimeout(old);
  timers.delete(key);
  void fetchJson(`${API_BASE}/${encodeURIComponent(key)}`, { method: 'DELETE' }).catch(() => {
    // ignore
  });
}

/** 拦截 localStorage 写入：trace-* 键自动防抖同步到服务端 */
function installLocalStorageHook() {
  if (hookInstalled || typeof window === 'undefined') return;
  hookInstalled = true;
  const proto = Storage.prototype;
  const origSet = proto.setItem;
  const origRemove = proto.removeItem;
  proto.setItem = function (key: string, value: string) {
    origSet.call(this, key, value);
    if (this === window.localStorage && isSyncKey(key)) {
      schedulePush(key, String(value));
    }
  };
  proto.removeItem = function (key: string) {
    origRemove.call(this, key);
    if (this === window.localStorage && isSyncKey(key)) {
      scheduleDelete(key);
    }
  };
}

let syncState: 'idle' | 'online' | 'offline' = 'idle';

/** 最近一次启动同步的结果：online 表示已与服务端同步，offline 表示后端不可用（纯本地模式） */
export function getSyncState(): 'idle' | 'online' | 'offline' {
  return syncState;
}

/**
 * 启动时从服务端拉取并合并数据，然后安装写入钩子。
 * 失败（后端未启动等）不抛异常，直接降级为本地模式。
 */
export async function hydrateFromServer(): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  // 未登录时不同步（登录后由登录流程触发同步）
  if (!getToken()) {
    syncState = 'offline';
    installLocalStorageHook();
    return;
  }
  let items: ServerItem[];
  try {
    items = await fetchJson<ServerItem[]>(API_BASE, {}, 3500);
    syncState = 'online';
  } catch {
    syncState = 'offline';
    installLocalStorageHook();
    return;
  }

  const server = new Map(items.map((i) => [i.key, i]));
  const meta = readMeta();

  // 快照本地全部 trace-* 键（避免遍历时修改 localStorage）
  const localKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSyncKey(k)) localKeys.push(k);
  }

  const allKeys = new Set<string>([...localKeys, ...server.keys()]);
  const toPush: ServerItem[] = [];

  for (const key of allKeys) {
    if (!isSyncKey(key)) continue;
    const local = localStorage.getItem(key);
    const srv = server.get(key);
    if (local != null && !srv) {
      // 本地独有：首次迁移推送到服务端
      const ts = meta[key] ?? Date.now();
      toPush.push({ key, payload: local, updatedAt: ts });
      meta[key] = ts;
    } else if (local == null && srv) {
      // 服务端独有（如 Docker 端口首次打开）：拉取到本地
      rawSet(key, srv.payload);
      meta[key] = srv.updatedAt;
    } else if (local != null && srv) {
      const localTs = meta[key] ?? 0;
      if (srv.updatedAt > localTs && srv.payload !== local) {
        rawSet(key, srv.payload);
        meta[key] = srv.updatedAt;
      } else if (srv.payload !== local) {
        // 本地更新或服务端较旧：以本地为准推送
        const ts = Math.max(localTs, Date.now());
        toPush.push({ key, payload: local, updatedAt: ts });
        meta[key] = ts;
      }
    }
  }
  writeMeta(meta);

  if (toPush.length > 0) {
    try {
      await fetchJson(`${API_BASE}/batch`, { method: 'POST', body: JSON.stringify({ items: toPush }) }, 6000);
    } catch {
      // 推送失败不影响本地使用
    }
  }

  installLocalStorageHook();
}
