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
  // 模型由通用Agent平台统一配置，业务侧不再本地判断 Key
  return true;
}

/** 兼容业务系统自有模块的工具步骤类型引用 */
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
  params?: Record<string, unknown> | null;
}

export interface PlatformCitation {
  citationId: string;
  docId?: string;
  title?: string;
  url?: string;
  score?: number;
  snippet?: string;
  chunkId?: string;
}

export interface PlatformImageInput {
  data?: string;
  url?: string;
  mediaType?: string;
}

/** 平台写工具运行中审批请求（approval.required 事件） */
export interface PlatformApprovalRequest {
  approvalId: string;
  toolName: string;
  argsPreview?: string;
  riskLevel?: string;
  expiresAt?: string;
}

export interface PlatformStreamOptions {
  sessionId?: string;
  projectCode?: string;
  bizKey?: string;
  onDelta?: (text: string) => void;
  onTool?: (name: string, status: 'started' | 'ok' | 'failed') => void;
  onPlanStep?: (step: { index: number; total: number; title: string; status: string }) => void;
  onAction?: (action: PlatformAction) => void;
  /** 平台 follow_ups 事件下发的推荐追问 */
  onFollowUps?: (items: string[]) => void;
  /** 平台 citation 事件下发的引用出处 */
  onCitation?: (citation: PlatformCitation) => void;
  /** 写工具等待人工审批：前端展示确认卡片，由管理员通过/拒绝 */
  onApprovalRequired?: (req: PlatformApprovalRequest) => void;
  /** run.started 下发 sessionId 时立即回调，便于前端在失败/超时/刷新前持久化会话 */
  onSession?: (sessionId: string) => void;
  signal?: AbortSignal;
}

export interface PlatformChatOptions extends PlatformStreamOptions {
  input: string;
  images?: PlatformImageInput[];
}

export interface PlatformChatResult {
  text: string;
  runId?: string;
  sessionId?: string;
  actions: PlatformAction[];
  citations: PlatformCitation[];
  /** 平台 run.completed 下发的回答置信度（N-71） */
  confidence?: number;
  confidenceLevel?: string;
  /** 是否因证据不足被平台拒答（N-71） */
  abstained?: boolean;
}

/** 单次问答兼容导出（档案补全已改用 runPlatformTask 结构化任务接口） */
export async function completeChatOnce(opts: {
  config?: AgentConfig;
  messages: Array<{ role: string; content: string }>;
  signal?: AbortSignal;
}): Promise<{ text: string }> {
  const last = [...opts.messages].reverse().find((m) => m.role === 'user');
  const result = await runPlatformChat({ input: last?.content ?? '', signal: opts.signal });
  return { text: result.text };
}

export interface PlatformTaskOptions {
  input: string;
  outputSchema?: Record<string, unknown>;
  taskType?: string;
  agentId?: string;
  context?: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface PlatformTaskResult {
  status: string;
  result: unknown;
  errorCode?: string;
  errorMessage?: string;
}

/** 平台 task result 通常是已解析的 JSON 对象；兼容字符串形式（含 Markdown 包裹）的 JSON */
function parseTaskResultValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const s = value.trim();
  if (!s) return value;
  try {
    return JSON.parse(s);
  } catch { /* 继续尝试提取对象片段 */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch { /* 返回原文交由调用方容错解析 */ }
  }
  return value;
}

/**
 * 调用平台结构化任务接口（经后端 POST /api/v1/platform/tasks 转发平台 /api/v1/agent/tasks）。
 * 不传 sessionId，每次独立运行；非 SUCCEEDED 或带 errorCode 时直接抛错。
 */
export async function runPlatformTask(opts: PlatformTaskOptions): Promise<PlatformTaskResult> {
  const res = await fetch('/api/v1/platform/tasks', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      agentId: opts.agentId || 'archive-structurer',
      taskType: opts.taskType || 'default',
      input: opts.input,
      outputSchema: opts.outputSchema,
      context: opts.context,
    }),
    signal: opts.signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`平台任务请求失败（${res.status}）：${text.slice(0, 200)}`);
  }
  const json = (await res.json().catch(() => null)) as { data?: unknown; message?: unknown } | null;
  const d = (json?.data && typeof json.data === 'object' ? json.data : {}) as Record<string, unknown>;
  const status = String(d.status ?? '');
  const errorCode = typeof d.errorCode === 'string' && d.errorCode ? d.errorCode : undefined;
  const errorMessage = typeof d.errorMessage === 'string' && d.errorMessage
    ? d.errorMessage
    : (!d.status && typeof json?.message === 'string' ? json.message : undefined);
  if (status !== 'SUCCEEDED' || errorCode) {
    throw new Error(errorMessage || errorCode || 'AI 补全任务执行失败');
  }
  return {
    status,
    result: parseTaskResultValue(d.result),
    ...(errorCode ? { errorCode } : {}),
    ...(errorMessage ? { errorMessage } : {}),
  };
}

/**
 * 调用平台 runs 接口（经本系统 /api/v1/platform/runs 纯透传代理），原样消费平台 SSE。
 * 引用只存 map 并通过 onCitation 回调下发，绝不拼接进正文文本。
 */
export async function runPlatformChat(opts: PlatformChatOptions): Promise<PlatformChatResult> {
  const body: Record<string, unknown> = {
    input: opts.input,
    stream: true,
  };
  if (opts.sessionId) body.sessionId = opts.sessionId;
  if (opts.projectCode) body.context = { projectCode: opts.projectCode, bizKey: opts.projectCode };
  else if (opts.bizKey) body.context = { bizKey: opts.bizKey };
  if (opts.images && opts.images.length > 0) {
    body.images = opts.images.map((img) => {
      const item: PlatformImageInput = {};
      if (img.data !== undefined) item.data = img.data;
      if (img.url !== undefined) item.url = img.url;
      if (img.mediaType !== undefined) item.mediaType = img.mediaType;
      return item;
    });
  }
  return consumePlatformSse('/api/v1/platform/runs', body, opts);
}

/** 管理员决策写工具审批：经 trace 代理转发平台 /api/v1/agent/approvals/{id}/decide */
export async function decidePlatformApproval(approvalId: string, approve: boolean, note?: string): Promise<void> {
  const qs = new URLSearchParams({ approve: String(approve) });
  if (note && note.trim()) qs.set('note', note.trim());
  const res = await fetch(`/api/v1/platform/approvals/${encodeURIComponent(approvalId)}/decide?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders({ Accept: 'application/json' }),
  });
  const text = await res.text().catch(() => '');
  let message = '';
  try {
    const json = JSON.parse(text) as { message?: string; status?: number };
    message = typeof json.message === 'string' ? json.message : '';
  } catch { /* ignore */ }
  if (!res.ok) {
    throw new Error(message || `审批操作失败（${res.status}）`);
  }
}

/**
 * 重新生成（N-71 流式自纠）：经 trace 代理转平台 /api/v1/agent/runs/{runId}/regenerate，
 * 平台按源运行的失败信号带约束重问并流式返回新运行事件。
 */
export async function regeneratePlatformRun(
  runId: string,
  opts: PlatformStreamOptions = {},
): Promise<PlatformChatResult> {
  const body: Record<string, unknown> = {};
  if (opts.projectCode) body.context = { projectCode: opts.projectCode, bizKey: opts.projectCode };
  else if (opts.bizKey) body.context = { bizKey: opts.bizKey };
  return consumePlatformSse(`/api/v1/platform/runs/${encodeURIComponent(runId)}/regenerate`, body, opts);
}

async function consumePlatformSse(
  url: string,
  body: Record<string, unknown>,
  opts: PlatformStreamOptions,
): Promise<PlatformChatResult> {
  const res = await fetch(url, {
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
  let deltaText = '';
  let completedText: string | undefined;
  let runId: string | undefined;
  let sessionId = opts.sessionId;
  let confidence: number | undefined;
  let confidenceLevel: string | undefined;
  let abstained: boolean | undefined;
  const actions: PlatformAction[] = [];
  const seenActionKeys = new Set<string>();
  const citationsMap: Record<string, PlatformCitation> = {};

  const handlePayload = (json: string) => {
    if (!json || json === '[DONE]') return;
    let evt: { type?: string; runId?: string; data?: unknown; error?: unknown } | null = null;
    try { evt = JSON.parse(json); } catch { return; }
    if (!evt || typeof evt !== 'object') return;

    // trace 后端透传代理在平台 HTTP >=400 时写入 {"error":{...}} 错误帧（无 type 字段）
    if (evt.error && (typeof evt.error === 'object' || typeof evt.error === 'string')) {
      const message = typeof evt.error === 'string'
        ? evt.error
        : String((evt.error as Record<string, unknown>).message ?? '平台代理请求失败');
      throw new Error(message || '平台代理请求失败');
    }

    const d = (evt.data && typeof evt.data === 'object' ? evt.data : {}) as Record<string, unknown>;
    if (typeof evt.runId === 'string' && evt.runId) runId = evt.runId;

    switch (evt.type) {
      case 'run.started':
        if (typeof d.sessionId === 'string') {
          sessionId = d.sessionId;
          opts.onSession?.(sessionId);
        }
        break;
      case 'message.delta':
        if (typeof d.delta === 'string') {
          deltaText += d.delta;
          opts.onDelta?.(d.delta);
        }
        break;
      case 'message.completed':
        completedText = String(d.content ?? '');
        break;
      case 'citation':
        if (typeof d.citationId === 'string' && d.citationId) {
          const citation: PlatformCitation = {
            citationId: d.citationId,
            docId: typeof d.docId === 'string' ? d.docId : undefined,
            title: typeof d.title === 'string' ? d.title : undefined,
            url: typeof d.url === 'string' ? d.url : undefined,
            score: typeof d.score === 'number' ? d.score : undefined,
            snippet: typeof d.snippet === 'string' ? d.snippet : undefined,
            chunkId: typeof d.chunkId === 'string' ? d.chunkId : undefined,
          };
          citationsMap[citation.citationId.toLowerCase()] = citation;
          opts.onCitation?.(citation);
        }
        break;
      case 'plan.step':
        opts.onPlanStep?.({
          index: Number(d.step ?? 0),
          total: Number(d.totalSteps ?? 0),
          title: String(d.title ?? ''),
          status: String(d.status ?? ''),
        });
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
        const rawAction = d.action as PlatformAction | undefined;
        if (rawAction && rawAction.type) {
          const action: PlatformAction = {
            type: String(rawAction.type),
            target: String(rawAction.target ?? ''),
          };
          if (rawAction.params !== undefined) action.params = rawAction.params;
          const key = `${action.type}|${action.target}`;
          if (!seenActionKeys.has(key)) {
            seenActionKeys.add(key);
            actions.push(action);
            opts.onAction?.(action);
          }
        }
        break;
      }
      case 'follow_ups': {
        const items = d.items;
        if (Array.isArray(items)) {
          const cleanItems = items
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim());
          if (cleanItems.length > 0) opts.onFollowUps?.(cleanItems);
        }
        break;
      }
      case 'approval.required': {
        const approvalId = typeof d.approvalId === 'string' ? d.approvalId : '';
        const toolName = typeof d.toolName === 'string' ? d.toolName : '';
        if (approvalId && toolName) {
          opts.onApprovalRequired?.({
            approvalId,
            toolName,
            argsPreview: typeof d.argsPreview === 'string' ? d.argsPreview : undefined,
            riskLevel: typeof d.riskLevel === 'string' ? d.riskLevel : undefined,
            expiresAt: typeof d.expiresAt === 'string' ? d.expiresAt : undefined,
          });
        }
        break;
      }
      case 'run.completed': {
        const rawConfidence = d.confidence;
        if (typeof rawConfidence === 'number') {
          confidence = rawConfidence;
        } else if (typeof rawConfidence === 'string' && rawConfidence.trim()) {
          const parsed = Number(rawConfidence);
          if (!Number.isNaN(parsed)) confidence = parsed;
        }
        if (typeof d.confidenceLevel === 'string' && d.confidenceLevel) confidenceLevel = d.confidenceLevel;
        if (typeof d.abstained === 'boolean') abstained = d.abstained;
        break;
      }
      case 'run.failed':
        throw new Error(
          typeof d.message === 'string' && d.message
            ? d.message
            : '平台运行失败（' + String(d.code || '') + '）',
        );
      case 'error':
        throw new Error(String(d.message ?? '平台运行异常'));
      default:
        // ping / usage / plan.created 等事件忽略
        break;
    }
  };

  const handleEvent = (raw: string) => {
    // 平台 SSE 每个事件块含 id:/event:/data: 多行，取 data: 行解析（兼容单行与多行 data）
    const dataLines = raw
      .split(/\r?\n/)
      .map((l) => l.trimStart())
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim());
    if (dataLines.length === 0) return;
    if (dataLines.length > 1) {
      const joined = dataLines.join('\n');
      let parsed: unknown = null;
      let parsedOk = true;
      try { parsed = JSON.parse(joined); } catch { parsedOk = false; }
      if (parsedOk && parsed && typeof parsed === 'object') {
        handlePayload(joined);
        return;
      }
    }
    for (const json of dataLines) handlePayload(json);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';
      for (const part of parts) handleEvent(part);
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleEvent(buffer);
  } catch (err) {
    try { await reader.cancel(); } catch { /* ignore */ }
    throw err;
  }

  return {
    text: completedText !== undefined ? completedText : deltaText,
    runId,
    sessionId,
    actions,
    citations: Object.values(citationsMap),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(confidenceLevel ? { confidenceLevel } : {}),
    ...(abstained !== undefined ? { abstained } : {}),
  };
}

export interface PlatformPushMessage {
  runId: string;
  status: string;
  output?: string;
  timestampMs?: number;
  actions?: Array<{ type: string; target: string }>;
}

/**
 * 订阅平台主动推送 SSE（经 trace 代理 GET /api/v1/platform/push/stream）：
 * 仅消费运行终态摘要，连接断开由调用方延迟重连。
 */
export async function subscribePlatformPush(
  onMessage: (msg: PlatformPushMessage) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/v1/platform/push/stream', {
    method: 'GET',
    headers: authHeaders({ Accept: 'text/event-stream' }),
    signal,
  });
  if (!res.ok || !res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const msg = JSON.parse(payload) as PlatformPushMessage;
        if (msg && msg.runId) onMessage(msg);
      } catch { /* 忽略心跳/非法帧 */ }
    }
  }
}

/** 上传会话附件到平台（经 trace 后端代理 POST /api/v1/platform/sessions/{sessionId}/attachments），返回附件信息 */
export async function uploadPlatformAttachment(
  sessionId: string,
  file: File,
): Promise<{ id: string; filename: string; size: number; chunks: number }> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await fetch(`/api/v1/platform/sessions/${encodeURIComponent(sessionId)}/attachments`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  const text = await res.text().catch(() => '');
  if (!res.ok) throw new Error(`附件上传失败（${res.status}）：${text.slice(0, 150)}`);
  let json: Record<string, unknown> | null = null;
  try { json = text ? JSON.parse(text) as Record<string, unknown> : null; } catch { /* ignore */ }
  if (json && json.code != null && json.code !== 200 && json.code !== 0) {
    throw new Error(String(json.message || '附件上传失败'));
  }
  const data = (json?.data ?? null) as Record<string, unknown> | null;
  if (!data || !data.id) throw new Error('附件上传失败：平台未返回附件ID');
  return {
    id: String(data.id),
    filename: String(data.filename ?? file.name),
    size: Number(data.size ?? file.size),
    chunks: Number(data.chunks ?? 0),
  };
}

/** 提交某次平台运行的反馈（1=好评，-1=差评，0=取消评价），经 trace 后端代理落平台 ag_run_feedback */
export async function submitPlatformFeedback(runId: string, rating: 1 | -1 | 0, comment?: string): Promise<void> {
  const res = await fetch(`/api/v1/platform/runs/${encodeURIComponent(runId)}/feedback`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ rating, ...(comment ? { comment } : {}) }),
  });
  const text = await res.text().catch(() => '');
  if (!res.ok) throw new Error(`提交反馈失败（${res.status}）：${text.slice(0, 150)}`);
  let json: Record<string, unknown> | null = null;
  try { json = text ? JSON.parse(text) as Record<string, unknown> : null; } catch { /* 非 JSON 响应按成功处理 */ }
  if (json && json.code != null && json.code !== 200 && json.code !== 0) {
    throw new Error(String(json.message || '提交反馈失败'));
  }
}
