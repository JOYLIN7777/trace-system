import { apiRequest } from '@/lib/auth';
import { invalidateKnowledgeIndex } from '@/lib/knowledge';
import { resolveEmbeddingConfig, syncProjectRag } from '@/lib/rag';
import { flushNow, pullServerKey } from '@/lib/sync';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';

/** GitHub 同步配置（Token 只返回掩码，不会下发明文） */
export interface GithubSyncConfig {
  projectCode: string;
  repo: string;
  branch: string;
  enabled: boolean;
  hasToken: boolean;
  tokenMasked: string;
  lastCommitSha?: string | null;
  lastSyncAt?: number | null;
  lastSyncStatus?: string | null;
  lastSyncMessage?: string | null;
}

export interface GithubSyncResult {
  projectCode: string;
  newCommits: number;
  totalChanges: number;
  message: string;
  added: Array<{ changeNo: string; summary: string }>;
}

export interface GithubSyncLog {
  status: string;
  newCommits: number;
  message: string;
  triggerType: string;
  createTime: number;
}

/** 同步完成后广播，项目列表/侧栏据此刷新变更数量 */
export const GITHUB_SYNCED_EVENT = 'trace-github-synced';

export function listGithubConfigs(): Promise<GithubSyncConfig[]> {
  return apiRequest<GithubSyncConfig[]>('/api/v1/github/configs');
}

export function getGithubConfig(projectCode: string): Promise<GithubSyncConfig | null> {
  return apiRequest<GithubSyncConfig | null>(`/api/v1/github/configs/${encodeURIComponent(projectCode)}`);
}

export interface GithubConfigSave {
  repo: string;
  branch: string;
  token?: string;
  enabled: boolean;
}

export function saveGithubConfig(projectCode: string, body: GithubConfigSave): Promise<GithubSyncConfig> {
  return apiRequest<GithubSyncConfig>(`/api/v1/github/configs/${encodeURIComponent(projectCode)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteGithubConfig(projectCode: string): Promise<void> {
  return apiRequest<void>(`/api/v1/github/configs/${encodeURIComponent(projectCode)}`, { method: 'DELETE' });
}

export function listGithubLogs(projectCode: string, limit = 20): Promise<GithubSyncLog[]> {
  return apiRequest<GithubSyncLog[]>(
    `/api/v1/github/logs?projectCode=${encodeURIComponent(projectCode)}&limit=${limit}`,
  );
}

/**
 * 手动重新同步：后端追加新提交到档案 → 前端拉回最新档案 → 重建该项目向量索引。
 * 向量化失败不阻断同步结果（档案已经落库）。
 */
export async function syncProjectGithub(projectCode: string): Promise<GithubSyncResult> {
  const result = await apiRequest<GithubSyncResult>(
    `/api/v1/github/sync/${encodeURIComponent(projectCode)}`,
    { method: 'POST' },
    { timeoutMs: 180000 },
  );
  await pullServerKey('trace-user-archives', true);
  invalidateKnowledgeIndex();
  if (result.newCommits > 0 && resolveEmbeddingConfig()) {
    try {
      await syncProjectRag(projectCode);
    } catch {
      // 向量索引重建失败不影响档案同步结果
    }
  }
  window.dispatchEvent(new CustomEvent(GITHUB_SYNCED_EVENT, { detail: { projectCode } }));
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
  return result;
}

/** 比较轮询前后档案 payload，找出新增了提交的项目（只对真正变化的项目重建向量） */
export function changedProjectCodes(before: string | null, after: string): string[] {
  const count = (raw: string | null): Record<string, number> => {
    if (!raw) return {};
    try {
      const obj = JSON.parse(raw) as Record<string, { changes?: unknown[] }>;
      const out: Record<string, number> = {};
      Object.entries(obj ?? {}).forEach(([code, archive]) => {
        out[code] = Array.isArray(archive?.changes) ? archive!.changes!.length : 0;
      });
      return out;
    } catch {
      return {};
    }
  };
  const prev = count(before);
  const next = count(after);
  return Object.keys(next).filter((code) => (next[code] ?? 0) > (prev[code] ?? 0));
}

/** 轮询拉到新档案后的统一处理：刷新索引、重建向量、通知页面 */
export async function applyPolledArchives(previous: string | null, current: string): Promise<string[]> {
  const codes = changedProjectCodes(previous, current);
  invalidateKnowledgeIndex();
  window.dispatchEvent(new CustomEvent(GITHUB_SYNCED_EVENT, { detail: { projectCodes: codes, source: 'poll' } }));
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
  if (codes.length > 0 && resolveEmbeddingConfig()) {
    for (const code of codes) {
      try {
        await syncProjectRag(code);
      } catch {
        // 单个项目向量化失败不影响其他项目
      }
    }
  }
  return codes;
}

/** 后端配置写入后确保本端口数据已落库（避免前端旧缓存覆盖后端追加的提交） */
export async function flushArchives(): Promise<void> {
  await flushNow(['trace-user-archives']);
}
