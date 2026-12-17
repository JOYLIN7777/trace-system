/**
 * 智能体工具权限（前端）：
 * 权限矩阵（角色 × 工具）统一由服务端数据库 role_tool_permission 驱动，管理员在「系统维护 → 权限管理」页签编辑，
 * 前端启动/打开助手时从 /api/v1/agent/tools 拉取并缓存；服务端不可用时回退内置默认值（与后端默认权限一致）。
 * - runAgent 只把当前角色有权限的工具定义发给模型；
 * - executeTool 执行前再校验一次（防止模型臆造或历史上下文带入无权工具）；
 * - 后端代理转发上游前再按同一矩阵兜底过滤，未知工具一律拒绝。
 */
import { getStoredUser } from '@/lib/auth';
import {
  fetchToolPermissions,
  saveToolPermissions,
  type AgentToolPermissionInfo,
  type AgentToolPermissionSaveItem,
} from '@/lib/agentApi';

export type AgentRole = 'admin' | 'user';

export interface ToolPermission {
  name: string;
  label: string;
  /** 是否为写入/变更类工具（需要管理员并二次确认） */
  write: boolean;
  /** 允许使用的角色 */
  roles: AgentRole[];
}

/** 服务端不可用时的兜底默认权限（与后端 ToolPermissionRegistry 默认值保持一致） */
export const DEFAULT_TOOL_PERMISSIONS: ToolPermission[] = [
  { name: 'list_projects', label: '列出项目', write: false, roles: ['user', 'admin'] },
  { name: 'open_page', label: '打开页面', write: false, roles: ['user', 'admin'] },
  { name: 'search_knowledge', label: '检索知识库', write: false, roles: ['user', 'admin'] },
  { name: 'search_code', label: '检索源码线索', write: false, roles: ['user', 'admin'] },
  { name: 'list_interfaces', label: '列出接口', write: false, roles: ['user', 'admin'] },
  { name: 'get_interface_detail', label: '读取接口档案', write: false, roles: ['user', 'admin'] },
  { name: 'get_change_detail', label: '读取变更档案', write: false, roles: ['user', 'admin'] },
  { name: 'get_runbook', label: '读取运维手册', write: false, roles: ['user', 'admin'] },
  { name: 'get_project_overview', label: '读取项目档案', write: false, roles: ['user', 'admin'] },
  { name: 'trace_question', label: '问题追溯', write: false, roles: ['user', 'admin'] },
  { name: 'inspect_archive', label: '档案巡检', write: false, roles: ['user', 'admin'] },
  { name: 'save_project_analysis', label: '写入项目档案', write: true, roles: ['admin'] },
  { name: 'compare_changes', label: '对比变更差异', write: false, roles: ['user', 'admin'] },
  { name: 'timeline', label: '查看变更时间线', write: false, roles: ['user', 'admin'] },
  { name: 'find_usage', label: '分析引用与影响范围', write: false, roles: ['user', 'admin'] },
  { name: 'explain_error', label: '定位错误码', write: false, roles: ['user', 'admin'] },
];

const CACHE_KEY = 'trace-tool-permissions-cache';

function toPermission(row: AgentToolPermissionInfo): ToolPermission | null {
  if (!row || !row.name) return null;
  const roles: AgentRole[] = [];
  const userAllowed = typeof row.user === 'boolean' ? row.user : Array.isArray(row.roles) && row.roles.includes('user');
  const adminAllowed = typeof row.admin === 'boolean' ? row.admin : Array.isArray(row.roles) && row.roles.includes('admin');
  if (userAllowed) roles.push('user');
  if (adminAllowed) roles.push('admin');
  return { name: row.name, label: row.label || row.name, write: !!row.write, roles };
}

function loadCachedMatrix(): ToolPermission[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const rows = JSON.parse(raw) as AgentToolPermissionInfo[];
    if (!Array.isArray(rows)) return null;
    const list = rows.map(toPermission).filter((p): p is ToolPermission => !!p);
    return list.length > 0 ? list : null;
  } catch {
    return null;
  }
}

let matrix: ToolPermission[] = loadCachedMatrix() ?? DEFAULT_TOOL_PERMISSIONS;

function applyRows(rows: AgentToolPermissionInfo[]): ToolPermission[] {
  const list = rows.map(toPermission).filter((p): p is ToolPermission => !!p);
  if (list.length > 0) {
    matrix = list;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(rows));
    } catch {
      // ignore
    }
  }
  return matrix;
}

/** 从服务端刷新权限矩阵（数据库驱动；失败时保留当前缓存/默认值） */
export async function refreshToolPermissions(): Promise<ToolPermission[]> {
  try {
    const rows = await fetchToolPermissions();
    return applyRows(rows);
  } catch {
    return matrix;
  }
}

/** 当前生效的工具权限矩阵 */
export function getToolPermissionMatrix(): ToolPermission[] {
  return matrix;
}

/** 管理员保存权限矩阵并刷新本地缓存（保存后立即对所有用户生效） */
export async function updateToolPermissions(items: AgentToolPermissionSaveItem[]): Promise<ToolPermission[]> {
  const rows = await saveToolPermissions(items);
  return applyRows(rows);
}

/** 角色规范化：只有明确是 admin 才按管理员处理，其余一律普通用户 */
export function normalizeRole(role?: string | null): AgentRole {
  return String(role ?? '').toLowerCase() === 'admin' ? 'admin' : 'user';
}

/** 当前登录用户的智能体角色 */
export function currentAgentRole(): AgentRole {
  return normalizeRole(getStoredUser()?.role);
}

/** 查询单个工具的权限声明 */
export function toolPermissionOf(name: string): ToolPermission | undefined {
  return matrix.find((p) => p.name === name);
}

/** 某角色可用的工具名集合 */
export function allowedToolNames(role?: string | null): Set<string> {
  const r = normalizeRole(role);
  return new Set(matrix.filter((p) => p.roles.includes(r)).map((p) => p.name));
}

/** 某角色是否可用某工具（未知工具默认拒绝） */
export function isToolAllowed(name: string, role?: string | null): boolean {
  return allowedToolNames(role).has(name);
}

/** 按角色过滤 OpenAI function-calling 格式的 tools 定义（保持原顺序） */
export function filterToolsByRole<T extends { type: string; function: { name: string } }>(
  tools: readonly T[],
  role?: string | null,
): T[] {
  const allowed = allowedToolNames(role);
  return tools.filter((t) => allowed.has(t.function?.name));
}

/** 某角色被禁用的工具清单（用于提示词/界面展示） */
export function deniedToolNames(role?: string | null): string[] {
  const allowed = allowedToolNames(role);
  return matrix.filter((p) => !allowed.has(p.name)).map((p) => p.name);
}
