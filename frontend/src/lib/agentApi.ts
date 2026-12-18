/**
 * 智能体模型配置与配置缓存：
 *  - 模型与 API Key 由后端托管（管理员在「系统维护 → 智能体设置」维护，Key 加密落库、不下发前端）；
 *  - 前端只缓存启用模型的非敏感信息（名称/服务商/模型名/Key 掩码），用于界面展示与选择；
 *  - 对话请求统一走后端 /api/v1/agent/chat/stream 代理，Key 不出服务端。
 */
import { authHeaders } from '@/lib/auth';

export type AgentProvider = 'deepseek' | 'dashscope' | 'hunyuan' | 'openai' | 'custom';

export interface AgentProviderPreset {
  label: string;
  origin: string;
  path: string;
  model: string;
  keyUrl: string;
  hint: string;
}

export const PROVIDERS: Record<AgentProvider, AgentProviderPreset> = {
  deepseek: {
    label: 'DeepSeek',
    origin: 'https://api.deepseek.com',
    path: '/v1',
    model: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    hint: 'OpenAI 兼容协议，支持工具调用，中文效果好',
  },
  dashscope: {
    label: '通义千问 DashScope',
    origin: 'https://dashscope.aliyuncs.com',
    path: '/compatible-mode/v1',
    model: 'qwen-plus',
    keyUrl: 'https://bailian.console.aliyun.com/',
    hint: '阿里云百炼，OpenAI 兼容模式',
  },
  hunyuan: {
    label: '腾讯混元',
    origin: 'https://api.hunyuan.cloud.tencent.com',
    path: '/v1',
    model: 'hunyuan-turbos-latest',
    keyUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    hint: 'OpenAI 兼容接口',
  },
  openai: {
    label: 'OpenAI',
    origin: 'https://api.openai.com',
    path: '/v1',
    model: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    hint: '需要能直连 api.openai.com',
  },
  custom: {
    label: '自定义（OpenAI 兼容）',
    origin: '',
    path: '',
    model: '',
    keyUrl: '',
    hint: '填写任意 OpenAI 兼容服务的 Base URL（如公司内网网关）',
  },
};

/** 模型配置（后端返回，不含明文 API Key） */
export interface AgentModelInfo {
  id: number;
  name: string;
  provider: AgentProvider;
  baseUrl: string;
  model: string;
  enabled: boolean;
  isDefault: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  createTime?: string;
  updateTime?: string;
}

/** 管理员新增/编辑模型配置请求 */
export interface AgentModelReq {
  name?: string;
  provider?: string;
  baseUrl?: string;
  model?: string;
  /** 编辑时留空表示不修改原 Key */
  apiKey?: string;
  enabled?: boolean;
  isDefault?: boolean;
}

/** 连接测试请求 */
export interface AgentModelTestReq {
  modelId?: number;
  provider?: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

/** 前端当前选用的模型（apiKey 仅保留兼容字段，实际不再保存/下发明文 Key） */
export interface AgentConfig {
  provider: AgentProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 是否允许智能体自动跳转页面 */
  autoNavigate: boolean;
  /** 后端模型配置主键 */
  modelId?: number;
  /** 模型配置名称 */
  modelName?: string;
  /** 后端是否已配置 API Key */
  hasApiKey?: boolean;
}

const MODELS_CACHE_KEY = 'trace-agent-models-cache';
const SELECTED_MODEL_KEY = 'trace-agent-selected-model';
const AUTO_NAV_KEY = 'trace-agent-auto-nav';
/** 旧版浏览器端模型配置（含明文 Key），已废弃，启动时清理 */
const LEGACY_CONFIG_KEY = 'trace-agent-config';

interface ApiResult<T> {
  code: number;
  message: string;
  data: T;
}

/** 统一请求后端智能体接口（带登录令牌） */
export async function agentFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: authHeaders({ 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) }),
  });
  const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
  if (res.status === 401 || json?.code === 401) {
    window.dispatchEvent(new CustomEvent('trace-auth-expired'));
  }
  if (!res.ok || !json || json.code !== 200) {
    throw new Error(json?.message || `请求失败（HTTP ${res.status}）`);
  }
  return json.data;
}

/** 读取本地缓存的启用模型列表（不含 Key） */
export function getCachedAgentModels(): AgentModelInfo[] {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? (list as AgentModelInfo[]) : [];
  } catch {
    return [];
  }
}

/** 视觉模型识别：模型名或配置名含 vl / vision / image / qvq / GPT-4V 等标记，且已启用并配有 Key */
export function isVisionModel(m: AgentModelInfo): boolean {
  if (!m.enabled || !m.hasApiKey) return false;
  return /(vl|vision|image|qvq|4v)/i.test(`${m.model} ${m.name ?? ''}`);
}

/** 图片提问优先选用的视觉模型（没有则返回 null，由界面明确提示用户配置） */
export function pickVisionModel(): AgentModelInfo | null {
  return getCachedAgentModels().find(isVisionModel) ?? null;
}

function setCachedAgentModels(list: AgentModelInfo[]) {
  try {
    localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

/** 拉取启用模型列表并更新缓存（失败时返回旧缓存） */
export async function refreshAgentModels(): Promise<AgentModelInfo[]> {
  try {
    const list = await agentFetch<AgentModelInfo[]>('/api/v1/agent/models');
    setCachedAgentModels(Array.isArray(list) ? list : []);
    return Array.isArray(list) ? list : [];
  } catch {
    return getCachedAgentModels();
  }
}

/** 拉取全部模型配置（管理员） */
export async function fetchAllAgentModels(): Promise<AgentModelInfo[]> {
  return agentFetch<AgentModelInfo[]>('/api/v1/agent/models/all');
}

/** 新增模型配置（管理员） */
export async function createAgentModel(req: AgentModelReq): Promise<AgentModelInfo> {
  return agentFetch<AgentModelInfo>('/api/v1/agent/models', { method: 'POST', body: JSON.stringify(req) });
}

/** 编辑模型配置（管理员） */
export async function updateAgentModel(id: number, req: AgentModelReq): Promise<AgentModelInfo> {
  return agentFetch<AgentModelInfo>(`/api/v1/agent/models/${id}`, { method: 'PUT', body: JSON.stringify(req) });
}

/** 删除模型配置（管理员） */
export async function deleteAgentModel(id: number): Promise<void> {
  await agentFetch<void>(`/api/v1/agent/models/${id}`, { method: 'DELETE' });
}

/** 设为默认模型（管理员） */
export async function setDefaultAgentModel(id: number): Promise<AgentModelInfo> {
  return agentFetch<AgentModelInfo>(`/api/v1/agent/models/${id}/default`, { method: 'POST' });
}

/** 测试模型连接（管理员） */
export async function testAgentModel(req: AgentModelTestReq): Promise<{ ok: boolean; message: string }> {
  return agentFetch<{ ok: boolean; message: string }>('/api/v1/agent/models/test', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

/** 旧版浏览器端保存的模型配置（含明文 Key，仅用于迁移到服务端数据库） */
export interface LegacyAgentConfig {
  provider: AgentProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  autoNavigate: boolean;
}

const KNOWN_PROVIDERS: AgentProvider[] = ['deepseek', 'dashscope', 'hunyuan', 'openai', 'custom'];

/**
 * 读取旧版浏览器端模型配置（trace-agent-config）。
 * 只读不删：数据库里还没有模型时，由管理员在「智能体设置」里一键写入数据库后再清理。
 */
export function readLegacyAgentConfig(): LegacyAgentConfig | null {
  try {
    const raw = localStorage.getItem(LEGACY_CONFIG_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '';
    const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '';
    const model = typeof obj.model === 'string' ? obj.model.trim() : '';
    if (!apiKey || !baseUrl || !model || apiKey === '***') return null;
    const p = typeof obj.provider === 'string' ? obj.provider.trim().toLowerCase() : '';
    const provider = (KNOWN_PROVIDERS as string[]).includes(p) ? (p as AgentProvider) : 'custom';
    return { provider, baseUrl, model, apiKey, autoNavigate: obj.autoNavigate !== false };
  } catch {
    return null;
  }
}

/** 迁移写入数据库成功后清理浏览器里的旧版明文配置 */
export function clearLegacyAgentConfig() {
  try {
    localStorage.removeItem(LEGACY_CONFIG_KEY);
  } catch {
    // ignore
  }
}

/** 读取当前选用的模型配置（来自后端模型缓存；不含明文 Key） */
export function loadAgentConfig(): AgentConfig {
  const models = getCachedAgentModels();
  try {
    // 清理旧版本地配置（含明文 API Key），避免继续留在浏览器或同步层；
    // 但数据库里还没有任何模型时先保留，交给「智能体设置」页一键写入数据库，避免旧配置被静默丢弃
    if (models.length > 0 && localStorage.getItem(LEGACY_CONFIG_KEY) != null) {
      localStorage.removeItem(LEGACY_CONFIG_KEY);
    }
  } catch {
    // ignore
  }
  let selectedId = 0;
  let autoNavigate = true;
  try {
    selectedId = Number(localStorage.getItem(SELECTED_MODEL_KEY) || 0);
    autoNavigate = localStorage.getItem(AUTO_NAV_KEY) !== '0';
  } catch {
    // ignore
  }
  const model =
    models.find((m) => m.id === selectedId && m.enabled)
    ?? models.find((m) => m.isDefault && m.enabled)
    ?? models.find((m) => m.enabled)
    ?? null;
  if (!model) {
    return { provider: 'deepseek', baseUrl: '', apiKey: '', model: '', autoNavigate };
  }
  return {
    provider: model.provider,
    baseUrl: model.baseUrl,
    apiKey: model.hasApiKey ? '***' : '',
    model: model.model,
    autoNavigate,
    modelId: model.id,
    modelName: model.name,
    hasApiKey: model.hasApiKey,
  };
}

/** 保存前端偏好（仅保存选中的模型 id 与自动跳转开关，不保存 Key） */
export function saveAgentConfig(cfg: AgentConfig) {
  try {
    if (cfg.modelId) localStorage.setItem(SELECTED_MODEL_KEY, String(cfg.modelId));
    localStorage.setItem(AUTO_NAV_KEY, cfg.autoNavigate ? '1' : '0');
  } catch {
    // ignore
  }
}

/** 切换选中的模型并持久化 */
export function selectAgentModel(modelId: number): AgentConfig {
  try {
    localStorage.setItem(SELECTED_MODEL_KEY, String(modelId));
  } catch {
    // ignore
  }
  return loadAgentConfig();
}

/** 是否已配置可用模型（后端已配置 Key） */
export function isAgentConfigured(cfg: AgentConfig): boolean {
  return Boolean(cfg.modelId && cfg.model && cfg.hasApiKey !== false);
}

/** 切换服务商时套用预设（仅用于管理员表单新增模型） */
export function applyProviderPreset(provider: AgentProvider): { baseUrl: string; model: string } {
  const p = PROVIDERS[provider];
  return {
    baseUrl: provider === 'custom' ? '' : `${p.origin}${p.path}`,
    model: p.model,
  };
}

// ---------- 服务端用量统计（管理员）与工具权限注册表 ----------

/** 用量统计：总量汇总 */
export interface AgentUsageSummary {
  requests: number;
  successCount: number;
  failedCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  avgDurationMs: number;
}

/** 用量统计：按模型聚合行 */
export interface AgentUsageModelRow {
  modelId?: number | null;
  model: string;
  provider: string;
  requests: number;
  failedCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  avgDurationMs: number;
}

/** 用量统计：按项目聚合行 */
export interface AgentUsageProjectRow {
  projectCode: string;
  requests: number;
  failedCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** 用量统计：按天聚合行 */
export interface AgentUsageDailyRow {
  day: string;
  requests: number;
  failedCount: number;
  totalTokens: number;
}

/** 用量统计：最近调用记录行 */
export interface AgentUsageRecentRow {
  id: number;
  createTime?: string;
  userName?: string;
  projectCode?: string;
  model?: string;
  provider?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  success?: boolean;
  errorMessage?: string;
}

/** 用量统计响应 */
export interface AgentUsageStats {
  days: number;
  total: AgentUsageSummary;
  byModel: AgentUsageModelRow[];
  byProject: AgentUsageProjectRow[];
  daily: AgentUsageDailyRow[];
  recent: AgentUsageRecentRow[];
}

/** 拉取智能体用量统计（管理员；days=0 表示全部） */
export async function fetchAgentUsageStats(days = 30): Promise<AgentUsageStats> {
  return agentFetch<AgentUsageStats>(`/api/v1/agent/usage/stats?days=${encodeURIComponent(String(days))}`);
}

/** 工具权限矩阵项（后端 /api/v1/agent/tools 与 /api/v1/agent/tool-permissions 返回） */
export interface AgentToolPermissionInfo {
  name: string;
  label: string;
  write: boolean;
  /** 允许使用的角色（由 user / admin 派生） */
  roles: string[];
  /** 普通用户是否允许 */
  user?: boolean;
  /** 管理员是否允许 */
  admin?: boolean;
}

/** 拉取服务端工具权限矩阵（登录用户可读，数据库驱动） */
export async function fetchToolPermissions(): Promise<AgentToolPermissionInfo[]> {
  const list = await agentFetch<AgentToolPermissionInfo[]>('/api/v1/agent/tools');
  return Array.isArray(list) ? list : [];
}

/** 拉取服务端工具权限矩阵（管理员编辑用） */
export async function fetchToolPermissionMatrix(): Promise<AgentToolPermissionInfo[]> {
  const list = await agentFetch<AgentToolPermissionInfo[]>('/api/v1/agent/tool-permissions');
  return Array.isArray(list) ? list : [];
}

/** 保存权限矩阵的单项 */
export interface AgentToolPermissionSaveItem {
  name: string;
  user: boolean;
  admin: boolean;
}

/** 保存工具权限矩阵（管理员；保存后立即对所有用户生效） */
export async function saveToolPermissions(items: AgentToolPermissionSaveItem[]): Promise<AgentToolPermissionInfo[]> {
  const list = await agentFetch<AgentToolPermissionInfo[]>('/api/v1/agent/tool-permissions', {
    method: 'PUT',
    body: JSON.stringify({ items }),
  });
  return Array.isArray(list) ? list : [];
}
