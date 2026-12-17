/**
 * 智能体工具权限注册表（前端）：
 * 集中声明每个工具的名称、中文名、是否写入类以及允许使用的角色（admin / user）。
 * - runAgent 只把当前角色有权限的工具定义发给模型；
 * - executeTool 执行前再校验一次（防止模型臆造或历史上下文带入无权工具）；
 * - 后端代理还会按同名注册表（ToolPermissionRegistry.java）再过滤一次，服务端兜底。
 * 新增工具时需同时更新本文件与后端 ToolPermissionRegistry.java。
 */
import { getStoredUser } from '@/lib/auth';

export type AgentRole = 'admin' | 'user';

export interface ToolPermission {
  name: string;
  label: string;
  /** 是否为写入/变更类工具（需要管理员并二次确认） */
  write: boolean;
  /** 允许使用的角色 */
  roles: AgentRole[];
}

/** 工具权限注册表（顺序与 agentTools.ts 中 AGENT_TOOLS 保持一致） */
export const TOOL_PERMISSIONS: ToolPermission[] = [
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
  return TOOL_PERMISSIONS.find((p) => p.name === name);
}

/** 某角色可用的工具名集合 */
export function allowedToolNames(role?: string | null): Set<string> {
  const r = normalizeRole(role);
  return new Set(TOOL_PERMISSIONS.filter((p) => p.roles.includes(r)).map((p) => p.name));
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
  return TOOL_PERMISSIONS.filter((p) => !allowed.has(p.name)).map((p) => p.name);
}
