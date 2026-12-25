/**
 * 通用Agent平台薄壳客户端：本系统不内置任何 Agent 编排、模型配置或工具执行器。
 * 只负责把用户输入与已登录身份送经后端纯透传代理 POST /api/v1/platform/runs，
 * 解析平台原生 SSE 事件（文本、引用、工具步骤、client.action 跳转），不做协议转换。
 */
import { authHeaders } from '@/lib/auth';

/** 兼容业务系统自有模块（导入档案补全 / RAG 配置）的配置读取；平台接入后不再由本系统维护模型配置。 */
export type AgentProvider = 'dashscope' | 'deepseek' | 'custom' | 'openai' | 'hunyuan';
export interface AgentConfig {
  modelId?: number;
  provider?: AgentProvider;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  hasApiKey?: boolean;
  configured?: boolean;
}
export function loadAgentConfig(): AgentConfig {
  return { configured: false, hasApiKey: false, provider: 'dashscope' };
}
export function isAgentConfigured(_cfg?: AgentConfig | null): boolean {
  return false;
}

/** 兼容 followUps.ts 的类型引用 */
export interface ToolStep {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  summary?: string;
  link?: { label: string; to: string };
}

export interface PlatformAction {
  type: string;
  target: string;
}

export interface PlatformChatOptions {
  input: string;
  sessionId?: string;
  projectCode?: string;
  onDelta?: (text: string) => void;
  onTool?: (name: string, status: 'started' | 'ok' | 'failed') => void;
  onAction?: (action: PlatformAction) => void;
  /** 平台 follow_ups 事件下发的推荐追问 */
  onFollowUps?: (items: string[]) => void;
  signal?: AbortSignal;
}

export interface PlatformChatResult {
  text: string;
  runId?: string;
  sessionId?: string;
  actions: PlatformAction[];
}

/** 单次问答（供业务系统自有档案补全使用；无工具编排） */
export async function completeChatOnce(opts: {
  config?: AgentConfig;
  messages: Array<{ role: string; content: string }>;
  signal?: AbortSignal;
}): Promise<{ text: string }> {
  const last = [...opts.messages].reverse().find((m) => m.role === 'user');
  const result = await runPlatformChat({ input: last?.content ?? '', signal: opts.signal });
  return { text: result.text };
}

/**
 * 调用平台 /api/v1/agent/runs（经本系统纯透传代理），原样消费平台 SSE。
 */
export async function runPlatformChat(opts: PlatformChatOptions): Promise<PlatformChatResult> {
  const body: Record<string, unknown> = {
    input: opts.input,
    stream: true,
  };
  if (opts.sessionId) body.sessionId = opts.sessionId;
  if (opts.projectCode) body.context = { projectCode: opts.projectCode };

  const res = await fetch('/api/v1/platform/runs', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`平台对话请求失败（${res.status}）：${text.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let runId: string | undefined;
  let sessionId = opts.sessionId;
  const actions: PlatformAction[] = [];

  const handleEvent = (raw: string) => {
    // 平台 SSE 每个事件块含 id:/event:/data: 多行，必须逐行取 data: 而不能要求整块以 data: 开头
    for (const line of raw.split('\n')) {
      const payload = line.trim();
      if (!payload.startsWith('data:')) continue;
      const json = payload.slice(5).trim();
      if (!json || json === '[DONE]') continue;
      let evt: { type?: string; runId?: string; data?: Record<string, unknown> } | null = null;
      try { evt = JSON.parse(json); } catch { continue; }
      if (!evt) continue;
      const d = evt.data ?? {};
      if (evt.runId) runId = evt.runId;
      switch (evt.type) {
        case 'run.started':
          if (typeof d.sessionId === 'string') sessionId = d.sessionId;
          break;
        case 'message.delta':
          if (typeof d.delta === 'string') {
            text += d.delta;
            opts.onDelta?.(d.delta);
          }
          break;
        case 'citation':
          if (typeof d.citationId === 'string') {
            const suffix = ` [${d.citationId}]`;
            text += suffix;
            opts.onDelta?.(suffix);
          }
          break;
        case 'tool.started':
          opts.onTool?.(String(d.toolName ?? ''), 'started');
          break;
        case 'tool.result':
          opts.onTool?.(String(d.toolName ?? ''), 'ok');
          break;
        case 'tool.failed':
          opts.onTool?.(String(d.toolName ?? ''), 'failed');
          break;
        case 'client.action': {
          const action = d.action as PlatformAction | undefined;
          if (action?.type && action?.target) {
            actions.push(action);
            opts.onAction?.(action);
          }
          break;
        }
        case 'follow_ups': {
          const items = d.items;
          if (Array.isArray(items) && items.length > 0) {
            opts.onFollowUps?.(items.map(String));
          }
          break;
        }
        case 'error':
          throw new Error(String(d.message ?? '平台运行异常'));
        default:
          break;
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? '';
    for (const part of parts) handleEvent(part);
  }
  if (buffer.trim()) handleEvent(buffer);
  return { text, runId, sessionId, actions };
}
