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
    // 旧版模型配置含明文 API Key，已改为后端托管，不再同步（启动时清理残留）
    && key !== 'trace-agent-config'
    // 页面截图功能已下线，不再同步/上传
    && key !== 'trace-page-shots'
    && key !== META_KEY
    && key !== 'trace-sync-state';
}

/**
 * 关键数据键：项目列表、项目档案（接口/变更/运维/链路）、向量配置。
 * 这些键写入后立即推送服务端（不等防抖），推送成功后回读校验，确保真正落库。
 */
export const CRITICAL_KEYS: string[] = ['trace-user-projects', 'trace-user-archives', 'trace-rag-config'];

export function isCriticalKey(key: string): boolean {
  return CRITICAL_KEYS.includes(key);
}

/** 是否有等待推送/重试中的本地写入（后端轮询拉新数据时避免覆盖用户未落库的修改） */
export function hasPendingPush(key: string): boolean {
  return pending.has(key) || timers.has(key);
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
const retryCount = new Map<string, number>();
/** 推送失败后的重试间隔（毫秒），用完后不再自动重试，等下次写入或手动同步 */
const RETRY_DELAYS = [2000, 5000, 15000, 30000];
let hookInstalled = false;

/** 单条推送：成功返回 true 并标记在线，失败标记离线 */
async function pushItem(key: string, payload: string, updatedAt: number): Promise<boolean> {
  try {
    await fetchJson(
      `${API_BASE}/${encodeURIComponent(key)}`,
      { method: 'PUT', body: JSON.stringify({ payload, updatedAt }) },
      8000,
    );
    syncState = 'online';
    retryCount.delete(key);
    return true;
  } catch {
    syncState = 'offline';
    return false;
  }
}

/** 失败后延迟重试（本地值被新写入覆盖时以最新值为准） */
function scheduleRetry(key: string) {
  const n = retryCount.get(key) ?? 0;
  if (n >= RETRY_DELAYS.length) return;
  retryCount.set(key, n + 1);
  const delay = RETRY_DELAYS[n];
  const old = timers.get(key);
  if (old) window.clearTimeout(old);
  timers.set(
    key,
    window.setTimeout(() => {
      timers.delete(key);
      const cur = localStorage.getItem(key);
      if (cur == null) return;
      pending.set(key, { payload: cur, updatedAt: Date.now() });
      flushKey(key);
    }, delay),
  );
}

/** 回读服务端某键的 payload 并与本地比对（关键写操作落库校验） */
export async function verifyServerKey(key: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const item = await fetchJson<ServerItem | null>(`${API_BASE}/${encodeURIComponent(key)}`, {}, 8000);
    const local = localStorage.getItem(key);
    if (local == null) return { ok: true };
    if (item && item.payload === local) return { ok: true };
    return { ok: false, error: '服务端数据与本地不一致' };
  } catch (e) {
    return { ok: false, error: (e as Error).message || '回读失败' };
  }
}

function flushKey(key: string) {
  const item = pending.get(key);
  pending.delete(key);
  timers.delete(key);
  if (!item) return;
  const meta = readMeta();
  meta[key] = item.updatedAt;
  writeMeta(meta);
  void (async () => {
    const ok = await pushItem(key, item.payload, item.updatedAt);
    if (!ok) {
      scheduleRetry(key);
      return;
    }
    if (!isCriticalKey(key)) return;
    // 关键数据：推送成功后回读校验；不一致则以本地最新值重推一次，仍失败则排队重试
    const v = await verifyServerKey(key);
    if (v.ok) return;
    const latest = localStorage.getItem(key);
    if (latest != null && latest !== item.payload) {
      schedulePush(key, latest);
      return;
    }
    const ok2 = await pushItem(key, item.payload, Date.now());
    const v2 = ok2 ? await verifyServerKey(key) : { ok: false, error: '重试推送失败' };
    if (!v2.ok) {
      pending.set(key, { payload: item.payload, updatedAt: Date.now() });
      scheduleRetry(key);
    }
  })();
}

function schedulePush(key: string, value: string) {
  const updatedAt = Date.now();
  pending.set(key, { payload: value, updatedAt });
  const old = timers.get(key);
  if (old) {
    window.clearTimeout(old);
    timers.delete(key);
  }
  if (isCriticalKey(key)) {
    // 关键数据（项目 / 档案 / 向量配置）：立即推送并回读校验，不等防抖
    flushKey(key);
    return;
  }
  timers.set(
    key,
    window.setTimeout(() => flushKey(key), 350),
  );
}

/**
 * 立即把指定键（不传则全部待推送键）写入服务端数据库并等待结果。
 * 用于导入/创建项目等关键写入：成功后可明确提示“已保存到服务端数据库”，失败则保留本地缓存并自动重试。
 */
export interface FlushResult {
  ok: boolean;
  synced: number;
  failed: number;
  error?: string;
  /** 回读校验失败的关键键（已重新排队重试） */
  verifyFailed?: string[];
}

export async function flushNow(keys?: string[]): Promise<FlushResult> {
  if (typeof window === 'undefined' || typeof fetch !== 'function' || typeof localStorage === 'undefined') {
    return { ok: false, synced: 0, failed: 0, error: '当前环境不支持服务端同步' };
  }
  const targetKeys = keys && keys.length > 0 ? keys : Array.from(pending.keys());
  const items: ServerItem[] = [];
  for (const key of targetKeys) {
    if (!isSyncKey(key)) continue;
    const old = timers.get(key);
    if (old) {
      window.clearTimeout(old);
      timers.delete(key);
    }
    pending.delete(key);
    const payload = localStorage.getItem(key);
    if (payload == null) continue;
    items.push({ key, payload, updatedAt: Date.now() });
  }
  if (items.length === 0) return { ok: true, synced: 0, failed: 0 };

  // 单片上限：超过 1MB 的大档案单独发送，避免多个大 key 叠加触发网关 413
  const MAX_BATCH_BYTES = 900 * 1024;
  const chunks: ServerItem[][] = [];
  let cur: ServerItem[] = [];
  let curBytes = 0;
  for (const it of items) {
    const bytes = it.payload.length * 2; // UTF-16 粗估，留足余量
    if (cur.length > 0 && curBytes + bytes > MAX_BATCH_BYTES) {
      chunks.push(cur); cur = []; curBytes = 0;
    }
    cur.push(it); curBytes += bytes;
  }
  if (cur.length > 0) chunks.push(cur);

  try {
    for (const chunk of chunks) {
      await fetchJson(`${API_BASE}/batch`, { method: 'POST', body: JSON.stringify({ items: chunk }) }, 30000);
    }
    // 关键数据回读校验：服务端内容必须与刚写入的一致，否则重推一次
    let verifyFailed: string[] = [];
    const criticalItems = items.filter((it) => isCriticalKey(it.key));
    for (const it of criticalItems) {
      const v = await verifyServerKey(it.key);
      if (!v.ok) verifyFailed.push(it.key);
    }
    if (verifyFailed.length > 0) {
      try {
        const retryItems = items.filter((it) => verifyFailed.includes(it.key));
        await fetchJson(`${API_BASE}/batch`, { method: 'POST', body: JSON.stringify({ items: retryItems }) }, 30000);
      } catch {
        // 重推失败保持 verifyFailed，下面统一排队重试
      }
      const stillFailed: string[] = [];
      for (const k of verifyFailed) {
        const v = await verifyServerKey(k);
        if (!v.ok) stillFailed.push(k);
      }
      verifyFailed = stillFailed;
    }
    const meta = readMeta();
    for (const it of items) {
      meta[it.key] = it.updatedAt;
      if (!verifyFailed.includes(it.key)) retryCount.delete(it.key);
    }
    writeMeta(meta);
    syncState = verifyFailed.length > 0 ? 'offline' : 'online';
    if (verifyFailed.length > 0) {
      for (const it of items) {
        if (!verifyFailed.includes(it.key)) continue;
        pending.set(it.key, { payload: it.payload, updatedAt: it.updatedAt });
        scheduleRetry(it.key);
      }
      return {
        ok: false,
        synced: items.length - verifyFailed.length,
        failed: verifyFailed.length,
        error: `已提交但回读校验不一致：${verifyFailed.join('、')}（已排队重试）`,
        verifyFailed,
      };
    }
    return { ok: true, synced: items.length, failed: 0 };
  } catch (e) {
    syncState = 'offline';
    // 重新排队，稍后自动重试，避免后端短暂不可用导致数据一直没落库
    for (const it of items) {
      pending.set(it.key, { payload: it.payload, updatedAt: it.updatedAt });
      scheduleRetry(it.key);
    }
    return { ok: false, synced: 0, failed: items.length, error: (e as Error).message || '服务端数据库暂不可用' };
  }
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

  // 清理旧版本地模型配置（含明文 API Key）：本地直接删除，服务端残留异步删除
  try {
    localStorage.removeItem('trace-agent-config');
  } catch {
    // ignore
  }
  if (server.has('trace-agent-config')) {
    void fetch(`${API_BASE}/${encodeURIComponent('trace-agent-config')}`, {
      method: 'DELETE',
      headers: authHeaders(),
    }).catch(() => { /* 删除失败不影响使用 */ });
  }

  // 清理已下线功能的本地/服务端残留数据（页面截图，体积较大且不再使用）
  try {
    localStorage.removeItem('trace-page-shots');
  } catch {
    // ignore
  }
  if (server.has('trace-page-shots')) {
    void fetch(`${API_BASE}/${encodeURIComponent('trace-page-shots')}`, {
      method: 'DELETE',
      headers: authHeaders(),
    }).catch(() => { /* 删除失败不影响使用 */ });
  }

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

/** 服务端返回的轻量同步元信息 */
export interface ServerMetaItem {
  key: string;
  updatedAt: number;
}

/**
 * 拉取服务端当前所有同步键的 updatedAt（不取 payload），用于低频轮询。
 */
export async function fetchServerMeta(): Promise<ServerMetaItem[]> {
  const rows = await fetchJson<Array<{ key?: string; updatedAt?: number }>>(`${API_BASE}/meta`, {}, 6000);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => typeof r.key === 'string' && typeof r.updatedAt === 'number')
    .map((r) => ({ key: r.key as string, updatedAt: r.updatedAt as number }));
}

/**
 * 强制把服务端某个键的最新内容拉回本地（rawSet 不会触发回推）。
 * 用于手动 GitHub 同步后立即看到后端追加的新提交。
 */
export async function pullServerKey(key: string, force = false): Promise<boolean> {
  if (!getToken()) return false;
  const item = await fetchJson<ServerItem | null>(`${API_BASE}/${encodeURIComponent(key)}`, {}, 15000);
  if (!item || typeof item.payload !== 'string') return false;
  const meta = readMeta();
  const local = localStorage.getItem(key);
  const serverTs = item.updatedAt ?? 0;
  if (!force && (!(serverTs > (meta[key] ?? 0)) || item.payload === local)) return false;
  rawSet(key, item.payload);
  meta[key] = serverTs;
  writeMeta(meta);
  pending.delete(key);
  const timer = timers.get(key);
  if (timer) {
    window.clearTimeout(timer);
    timers.delete(key);
  }
  retryCount.delete(key);
  return true;
}

/** 某次轮询真正拉回本地的键及其原内容，供上层判断是否需要重建索引 */
export interface ServerPullChange {
  key: string;
  previous: string | null;
  current: string;
}

/**
 * 低频检查服务端是否有新数据（后端 GitHub 定时轮询写入档案后使用）。
 * 只拉取 updatedAt 变新的键；本地有未落库写入时跳过该键，避免覆盖用户修改。
 */
export async function pollServerUpdates(): Promise<ServerPullChange[]> {
  if (typeof window === 'undefined' || !getToken()) return [];
  let serverMeta: ServerMetaItem[];
  try {
    serverMeta = await fetchServerMeta();
  } catch {
    return [];
  }
  const meta = readMeta();
  const changes: ServerPullChange[] = [];
  for (const item of serverMeta) {
    if (!isSyncKey(item.key) || hasPendingPush(item.key)) continue;
    const localTs = meta[item.key] ?? 0;
    if (item.updatedAt <= localTs) continue;
    // 本地有数据但从未记录时间戳：交给启动时的 hydrateFromServer 处理，避免误覆盖
    if (!localTs && localStorage.getItem(item.key) != null) continue;
    let serverItem: ServerItem | null;
    try {
      serverItem = await fetchJson<ServerItem | null>(`${API_BASE}/${encodeURIComponent(item.key)}`, {}, 20000);
    } catch {
      continue;
    }
    if (!serverItem || typeof serverItem.payload !== 'string') continue;
    const local = localStorage.getItem(item.key);
    if (serverItem.payload !== local) {
      rawSet(item.key, serverItem.payload);
      changes.push({ key: item.key, previous: local, current: serverItem.payload });
    }
    meta[item.key] = serverItem.updatedAt ?? item.updatedAt;
  }
  if (changes.length > 0 || serverMeta.length > 0) writeMeta(meta);
  return changes;
}
