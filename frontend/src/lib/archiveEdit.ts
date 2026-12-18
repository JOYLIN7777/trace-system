/**
 * 档案编辑统一入口：管理员编辑任意页面档案时走这里，保证
 * ①写入正确的存储（项目档案 / 用户档案桶）②同步服务端 ③广播刷新事件 ④统一提示。
 * 页面只需提供 updater，不重复写保存、同步、提示与事件广播。
 */
import { toast } from 'sonner';
import { isAdmin } from '@/lib/auth';
import { getProject } from '@/lib/project';
import {
  updateProject, saveUserArchive, getUserArchive, PROJECTS_CHANGED_EVENT,
} from '@/lib/projectStore';
import { flushNow } from '@/lib/sync';
import type { ProjectArchive, InterfaceArchive, ChangeRecord, OpsRunbook, BusinessFlow } from '@/types';

/** 档案桶类型 → 存储键 */
const BUCKET_KEY: Record<string, string> = {
  interfaces: 'trace-user-archives',
  changes: 'trace-user-archives',
  runbooks: 'trace-user-archives',
  flows: 'trace-user-archives',
};

export interface EditResult {
  ok: boolean;
  error?: string;
}

/**
 * 编辑「项目档案」字段（description / glossary / modules / adrs / setupSteps / dependencies / accessEntry / chains / frontendPages / codeEvidence / dataTables / selfChecks 等）。
 * updater 接收当前项目档案，返回要合并的 patch。
 */
export async function editProject(
  code: string,
  updater: (current: ProjectArchive) => Partial<ProjectArchive>,
  successMsg = '已保存到服务端数据库',
): Promise<EditResult> {
  if (!isAdmin()) return { ok: false, error: '仅管理员可编辑档案' };
  const current = getProject(code);
  if (!current) return { ok: false, error: `项目 ${code} 不存在` };
  const patch = updater(current);
  updateProject(code, patch);
  const saved = await flushNow(['trace-user-projects']);
  if (saved.ok) toast.success(successMsg);
  else toast.warning('已存本机缓存，服务端待同步', { description: saved.error });
  // 广播刷新：侧栏/项目列表/各页面都能收到
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
  return { ok: true, error: saved.ok ? undefined : saved.error };
}

/**
 * 编辑「用户档案桶」（interfaces / changes / runbooks / flows）。
 * updater 接收该桶的当前数组，返回新数组。
 */
export async function editBucket(
  code: string,
  bucket: 'interfaces' | 'changes' | 'runbooks' | 'flows',
  updater: (current: InterfaceArchive[] | ChangeRecord[] | OpsRunbook[] | BusinessFlow[]) => unknown[],
  successMsg = '已保存到服务端数据库',
): Promise<EditResult> {
  if (!isAdmin()) return { ok: false, error: '仅管理员可编辑档案' };
  const cur = getUserArchive(code);
  const next = updater(cur[bucket]);
  // saveUserArchive 的 patch 类型要求各桶为对应数组，这里按 bucket 强转
  const patch: Record<string, unknown> = { [bucket]: next };
  saveUserArchive(code, patch as Parameters<typeof saveUserArchive>[1]);
  const saved = await flushNow([BUCKET_KEY[bucket]]);
  if (saved.ok) toast.success(successMsg);
  else toast.warning('已存本机缓存，服务端待同步', { description: saved.error });
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
  return { ok: true, error: saved.ok ? undefined : saved.error };
}

/** 供页面统一使用的编辑按钮可见性判断 */
export function canEdit(): boolean {
  return isAdmin();
}
