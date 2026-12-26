/**
 * 平台知识库同步客户端：通过 trace 后端代理把项目档案同步到通用Agent平台内置知识库，
 * 前端不再触发本地向量化或本地 RAG 同步。
 */
import { authHeaders } from '@/lib/auth';

const KB_SYNC_TIMEOUT_MS = 360000;

async function postPlatformKb(path: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KB_SYNC_TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: '{}',
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`平台知识库请求失败（${res.status}）：${text.slice(0, 200)}`);
    }
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json || typeof json !== 'object') {
      throw new Error('平台知识库接口返回格式异常');
    }
    if (json.code != null && json.code !== 200 && json.code !== 0) {
      throw new Error(String(json.message || `平台知识库操作失败（code=${String(json.code)}）`));
    }
    if ('data' in json && json.data !== undefined) return json.data;
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/** 把单个项目的知识条目同步到平台内置知识库 */
export async function syncProjectToPlatformKb(
  projectCode: string,
): Promise<{ chunks?: number; [k: string]: unknown }> {
  const data = await postPlatformKb(`/api/v1/platform/kb/sync/${encodeURIComponent(projectCode)}`);
  return (data && typeof data === 'object' ? data : {}) as { chunks?: number; [k: string]: unknown };
}

/** 全量同步所有项目到平台知识库 */
export async function syncAllToPlatformKb(): Promise<{
  totalProjects?: number;
  succeeded?: number;
  results?: unknown[];
  errors?: Record<string, string>;
  [k: string]: unknown;
}> {
  const data = await postPlatformKb('/api/v1/platform/kb/sync-all');
  return (data && typeof data === 'object' ? data : {}) as {
    totalProjects?: number;
    succeeded?: number;
    results?: unknown[];
    errors?: Record<string, string>;
    [k: string]: unknown;
  };
}

/** 清空项目在平台知识库的分片；失败由调用方通过 .catch 兜底，不阻塞业务主流程 */
export async function clearProjectPlatformKb(projectCode: string): Promise<void> {
  await postPlatformKb(`/api/v1/platform/kb/clear/${encodeURIComponent(projectCode)}`);
}


/** 清空某项目在平台的全部历史会话（删除项目或用户点"清空历史"时调用） */
export async function clearProjectSessions(projectCode: string): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`/api/v1/platform/sessions?bizKey=${encodeURIComponent(projectCode)}`, {
      method: 'DELETE',
      headers: authHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`清空会话失败（${res.status}）：${text.slice(0, 200)}`);
    }
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (json && json.code != null && json.code !== 200 && json.code !== 0) {
      throw new Error(String(json.message || '清空会话失败'));
    }
    return Number(json?.data ?? 0) || 0;
  } finally {
    clearTimeout(timer);
  }
}

/** 清除本机 localStorage 中该项目记住的会话ID，避免删除/清空后又被恢复 */
export function clearLocalChatSession(projectCode: string): void {
  try {
    const map = JSON.parse(localStorage.getItem('trace-platform-session') || '{}') as Record<string, string>;
    if (projectCode in map) {
      delete map[projectCode];
      localStorage.setItem('trace-platform-session', JSON.stringify(map));
    }
  } catch { /* ignore */ }
}
