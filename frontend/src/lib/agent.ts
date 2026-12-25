/**
 * 真实智能体运行时：OpenAI 兼容的 function-calling 循环。
 * 流程：用户提问 → 后端代理请求模型 → 模型决定调用哪个工具 → 前端真实执行工具（检索/读档案/打开页面）→ 结果回传模型 → 模型给出最终回答。
 * 模型配置与 API Key 由后端托管（/api/v1/agent/models），对话请求走后端 /api/v1/agent/chat/stream 代理，Key 不出服务端。
 */
import { AGENT_TOOLS, executeTool, type ToolContext, type ToolExecutionResult } from '@/lib/agentTools';
import { getProject, getProjectScope } from '@/lib/project';
import { authHeaders } from '@/lib/auth';
import { getAgentPromptConfig, renderSystemPrompt } from '@/lib/agentPrompt';
import { currentAgentRole, filterToolsByRole, isToolAllowed, normalizeRole } from '@/lib/toolPermissions';
import { mergeSourceRefs, type SourceCitation } from '@/lib/sourceRefs';
import {
  PROVIDERS, loadAgentConfig, saveAgentConfig, isAgentConfigured, applyProviderPreset,
  selectAgentModel, refreshAgentModels, getCachedAgentModels, fetchAllAgentModels,
  createAgentModel, updateAgentModel, deleteAgentModel, setDefaultAgentModel, testAgentModel,
  readLegacyAgentConfig, clearLegacyAgentConfig, pickVisionModel,
  type AgentProvider, type AgentConfig, type AgentModelInfo, type AgentModelReq, type AgentModelTestReq,
} from '@/lib/agentApi';

export {
  PROVIDERS, loadAgentConfig, saveAgentConfig, isAgentConfigured, applyProviderPreset,
  selectAgentModel, refreshAgentModels, getCachedAgentModels, fetchAllAgentModels,
  createAgentModel, updateAgentModel, deleteAgentModel, setDefaultAgentModel, testAgentModel,
  readLegacyAgentConfig, clearLegacyAgentConfig, pickVisionModel,
};
export type { AgentProvider, AgentConfig, AgentModelInfo, AgentModelReq, AgentModelTestReq };

// ---------- 消息与事件类型 ----------

export interface AgentToolCallMsg {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/** OpenAI 多模态消息内容片段（图片提问时 user content 为数组） */
export type AgentContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface AgentChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | AgentContentPart[] | null;
  tool_calls?: AgentToolCallMsg[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolStep {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  summary?: string;
  link?: { label: string; to: string };
}

export type AgentEvent =
  | { type: 'round'; round: number }
  | { type: 'tool_start'; step: ToolStep }
  | { type: 'tool_end'; step: ToolStep }
  /** 模型流式返回的文字片段（工具轮次一般为空，只有最终回答会逐字到达） */
  | { type: 'assistant_delta'; text: string }
  /** 推理模型返回的思考片段（reasoning_content） */
  | { type: 'assistant_reasoning'; text: string }
  | { type: 'assistant_text'; text: string }
  /** 平台 client.action 下发的客户端动作（如 open_page 跳转） */
  | { type: 'client_action'; action: { type: string; target: string } };

/** 工具名 → 中文名（展示在步骤条上） */
export const TOOL_LABELS: Record<string, string> = {
  list_projects: '列出项目',
  open_page: '打开页面',
  search_knowledge: '检索知识库',
  search_code: '检索源码线索',
  list_interfaces: '列出接口',
  get_interface_detail: '读取接口档案',
  get_change_detail: '读取变更档案',
  get_runbook: '读取运维手册',
  get_project_overview: '读取项目档案',
  trace_question: '问题追溯',
  inspect_archive: '档案巡检',
  save_project_analysis: '写入项目档案',
  compare_changes: '对比变更差异',
  timeline: '查看变更时间线',
  find_usage: '分析引用与影响范围',
  explain_error: '定位错误码',
};

/**
 * 构建系统提示词：正文来自配置文件 src/config/agent-prompt.json（不再硬编码在本文件），
 * 这里只计算运行时变量（当前位置 / 当前项目 / 项目规模 / 角色说明）并渲染。
 * @param ctx 工具上下文
 * @param role 可选角色覆盖（默认取当前登录用户角色）
 */
export function buildSystemPrompt(ctx: ToolContext, role?: string): string {
  let projectLine = '当前不在任何项目内（在项目列表页）';
  let projectDetail = '';
  if (ctx.currentProjectCode) {
    const p = getProject(ctx.currentProjectCode);
    const scope = getProjectScope(ctx.currentProjectCode);
    projectLine = `当前所在项目：${p?.projectName ?? ''}（编码 ${ctx.currentProjectCode}）`;
    if (scope) {
      projectDetail = `当前项目规模：${scope.interfaces.length} 个接口、${scope.changes.length} 条变更、${scope.flows.length} 条业务链路、${scope.runbooks.length} 篇运维手册、${p?.frontendPages?.length ?? 0} 个前端页面。`;
    }
  }
  const cfg = getAgentPromptConfig();
  const r = normalizeRole(role ?? currentAgentRole());
  return renderSystemPrompt({
    currentPath: ctx.currentPath,
    projectLine,
    projectDetail: projectDetail ? ` ${projectDetail}` : '',
    roleLine: cfg.roleLines[r],
  });
}

function describeHttpError(status: number, body: string): string {
  const snippet = body.slice(0, 300);
  if (status === 401) return '登录已过期或无权访问，请重新登录';
  if (status === 403) return '当前账号无权执行该操作（403）';
  if (status === 404) return '接口不存在（404），请检查后端服务版本';
  if (status === 429) return '请求过于频繁或额度不足（429），稍后再试';
  if (status === 400) return `请求被拒绝（400）：${snippet}`;
  if (status === 503) return `模型服务暂时不可用（503）：${snippet}`;
  return `智能体接口返回错误（${status}）：${snippet}`;
}

/** 模型返回的单轮结果（流式与非流式统一成这个形状） */
interface ChatChoiceResult {
  content: string | null;
  reasoning?: string;
  tool_calls?: AgentToolCallMsg[];
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  model?: string;
  agentAction?: { type: string; target: string };
}

/**
 * 发起一次对话请求（经后端 /api/v1/agent/chat/stream 代理转发到上游模型）：
 * - 后端返回 text/event-stream 时逐块读取 `choices[0].delta.content`，通过 onDelta 实时回调；
 *   同时按 index 拼装 tool_calls（函数参数可能分多片到达），并解析 usage chunk 与 error 事件。
 * - 后端返回 JSON（业务异常）或非流式响应时直接解析。
 */
async function requestChatCompletion(opts: {
  modelId?: number;
  messages: AgentChatMessage[];
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onReasoningDelta?: (text: string) => void;
  /** A+ 客户端工具：收到平台 tool.started(clientInvoke=true) 时异步执行并回传结果 */
  onClientTool?: (runId: string, toolCallId: string, toolName: string, argumentsJson: string) => void;
  /** 是否携带工具定义（默认携带；导入档案的 JSON 补全等单轮场景不携带） */
  withTools?: boolean;
  /** 当前项目编码（用于服务端按项目统计 token 用量） */
  projectCode?: string;
}): Promise<ChatChoiceResult> {
  const { modelId, messages, signal, onDelta, onReasoningDelta, onClientTool, withTools = true, projectCode } = opts;
  // 工具权限注册表：只把当前角色有权限的工具定义发给模型（后端代理还会再过滤一次兜底）
  const tools = withTools ? filterToolsByRole(AGENT_TOOLS, currentAgentRole()) : [];
  let res: Response;
  try {
    res = await fetch('/api/v1/agent/chat/stream', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        modelId,
        messages,
        ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
        projectCode: projectCode ?? '',
        temperature: 0.2,
        stream: true,
      }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('网络请求失败：无法连接后端智能体接口，请检查服务是否正常或稍后重试。');
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(describeHttpError(res.status, body));
  }

  const contentType = res.headers?.get?.('content-type') ?? '';
  let respModel: string | undefined;
  try {
    const rawModel = res.headers?.get?.('X-Agent-Model');
    if (rawModel) respModel = decodeURIComponent(rawModel);
  } catch {
    // ignore
  }

  if (!contentType.includes('text/event-stream') || typeof res.body?.getReader !== 'function') {
    const data = await res.json().catch(() => null);
    if (data && data.code !== undefined && data.code !== 200) {
      throw new Error(String(data.message || '模型请求失败'));
    }
    const msg = data?.choices?.[0]?.message as (ChatChoiceResult & { reasoning_content?: string; reasoning?: string }) | undefined;
    if (!msg) throw new Error('模型返回为空，请检查模型配置是否正确');
    const nonStreamReasoning = msg.reasoning_content ?? msg.reasoning ?? undefined;
    if (nonStreamReasoning) onReasoningDelta?.(nonStreamReasoning);
    return { content: msg.content ?? null, reasoning: nonStreamReasoning, tool_calls: msg.tool_calls, model: respModel };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let finished = false;
  let usage: ChatChoiceResult['usage'];
  let agentAction: ChatChoiceResult['agentAction'];
  let activeRunId = '';
  const calls = new Map<number, AgentToolCallMsg>();

  // 流读取超时：服务端保持连接但长时间不发数据时，reader.read() 会永久挂起。
  // 用 Promise.race 加 90 秒无数据超时，避免助手一直转圈。
  const STREAM_IDLE_MS = 90_000;
  while (!finished) {
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_, reject) => {
      idleTimer = setTimeout(() => reject(new Error('模型响应超时（90 秒未返回数据），请稍后重试或检查模型服务')), STREAM_IDLE_MS);
    });
    let value: Uint8Array | undefined;
    let done = false;
    try {
      const r = await Promise.race([reader.read(), idle]);
      value = r.value;
      done = r.done;
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
    }
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf('\n\n');
    while (sep >= 0) {
      const chunk = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          finished = true;
          break;
        }
        let evt: {
          error?: { message?: string; status?: number };
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
          agent_action?: { type?: string; target?: string };
          run_id?: string;
          tool_started?: { tool_call_id?: string; tool_name?: string; args_summary?: string; client_invoke?: boolean; arguments?: string };
          choices?: Array<{ delta?: { content?: string; reasoning_content?: string; reasoning?: string; tool_calls?: Array<{ index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }> } }>;
        } | null = null;
        try {
          evt = JSON.parse(payload);
        } catch {
          continue;
        }
        if (evt?.error) {
          try { void reader.cancel(); } catch { /* ignore */ }
          throw new Error(evt.error.message || `模型服务返回错误（${evt.error.status ?? '未知'}）`);
        }
        if (evt?.run_id) {
          activeRunId = evt.run_id;
        }
        if (evt?.tool_started && evt.tool_started.client_invoke && onClientTool) {
          const ts = evt.tool_started;
          onClientTool(activeRunId, ts.tool_call_id ?? '', ts.tool_name ?? '', ts.arguments ?? '{}');
        }
        if (evt?.agent_action) {
          agentAction = { type: evt.agent_action.type ?? '', target: evt.agent_action.target ?? '' };
        }
        if (evt?.usage) {
          usage = {
            promptTokens: Number(evt.usage.prompt_tokens ?? 0) || 0,
            completionTokens: Number(evt.usage.completion_tokens ?? 0) || 0,
            totalTokens: Number(evt.usage.total_tokens ?? 0) || 0,
          };
        }
        const delta = evt?.choices?.[0]?.delta;
        if (!delta) continue;
        const rChunk = typeof delta.reasoning_content === 'string' && delta.reasoning_content
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string' && delta.reasoning
            ? delta.reasoning
            : '';
        if (rChunk) {
          reasoning += rChunk;
          onReasoningDelta?.(rChunk);
        }
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          content += delta.content;
          onDelta?.(delta.content);
        }
        for (const tc of delta.tool_calls ?? []) {
          const idx = Number(tc.index ?? 0);
          const cur = calls.get(idx) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
          if (tc.id) cur.id = tc.id;
          if (tc.type === 'function') cur.type = 'function';
          if (tc.function?.name) cur.function.name += tc.function.name;
          if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
          calls.set(idx, cur);
        }
      }
      sep = buffer.indexOf('\n\n');
    }
  }

  return {
    content: content || null,
    reasoning: reasoning || undefined,
    tool_calls: calls.size > 0
      ? [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
      : undefined,
    usage,
    model: respModel,
    agentAction,
  };
}

/**
 * 单轮对话（不带工具）：经后端代理请求模型并返回完整文本。
 * 用于导入档案的 JSON 补全等不需要 function-calling 的场景。
 */
export async function completeChatOnce(opts: {
  config: AgentConfig;
  messages: AgentChatMessage[];
  signal?: AbortSignal;
}): Promise<{ text: string }> {
  const choice = await requestChatCompletion({
    modelId: opts.config.modelId,
    messages: opts.messages,
    signal: opts.signal,
    withTools: false,
  });
  return { text: choice.content ?? '' };
}

export interface RunAgentOptions {
  config: AgentConfig;
  /** 历史对话（仅 user / assistant 文本轮次，最近若干轮原文） */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 更早轮次的压缩摘要（作为 system 消息注入，帮助理解指代；不参与存储） */
  contextSummary?: string;
  userText: string;
  /** 图片提问：用户附带的图片（data URL 或 http URL），作为 OpenAI 多模态 image_url 发送给模型 */
  userAttachments?: string[];
  /** 当前项目编码（用于服务端按项目统计 token 用量；默认取 context.currentProjectCode） */
  projectCode?: string;
  context: ToolContext;
  onEvent?: (e: AgentEvent) => void;
  /** A+ 客户端工具执行器（平台编排模式下由前端执行本地工具并回传） */
  onClientTool?: (runId: string, toolCallId: string, toolName: string, argumentsJson: string) => void;
  signal?: AbortSignal;
}

export interface AgentUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  model?: string;
}

export interface RunAgentResult {
  text: string;
  /** 推理模型的思考过程（流式累计） */
  reasoning?: string;
  steps: ToolStep[];
  links: Array<{ label: string; to: string }>;
  /** 本轮回答引用到的源码出处（去重后，供回答里「文件:行号」可点击跳转） */
  sources: SourceCitation[];
  usage?: AgentUsage;
}

/** 运行智能体：工具调用循环，直到模型给出最终回答；不设固定轮数上限 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const { config, history, contextSummary, userText, userAttachments, context, onEvent, onClientTool, signal } = opts;
  // 只保留防失控保护：连续多轮「调用与结果都完全相同」才判定循环，超时或用户主动停止才结束
  // 3 轮太短，模型分多步查同一主题（参数相近但结果不同）容易被误停，放宽到 5 轮且要求结果也无变化
  const MAX_AGENT_DURATION_MS = 10 * 60 * 1000;
  const REPEAT_STOP = 5;
  const projectCode = opts.projectCode ?? context.currentProjectCode ?? '';
  const startedAt = Date.now();
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let reasoningAll = '';
  let modelName: string | undefined;

  // 图片提问：user content 转为 OpenAI 多模态数组（文本 + image_url）
  const userContent: string | AgentContentPart[] = userAttachments && userAttachments.length > 0
    ? [
        { type: 'text', text: userText },
        ...userAttachments.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
      ]
    : userText;

  const messages: AgentChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(context) },
    ...(contextSummary ? [{ role: 'system', content: contextSummary } as AgentChatMessage] : []),
    ...history.map((m) => ({ role: m.role, content: m.content }) as AgentChatMessage),
    { role: 'user', content: userContent },
  ];

  const steps: ToolStep[] = [];
  const links: Array<{ label: string; to: string }> = [];
  let sources: SourceCitation[] = [];
  const role = currentAgentRole();

  const buildUsage = (): AgentUsage => ({
    promptTokens,
    completionTokens,
    totalTokens: totalTokens || promptTokens + completionTokens,
    durationMs: Date.now() - startedAt,
    model: modelName ?? config.model,
  });

  let round = 0;
  let repeated = 0;
  let lastSignature = '';
  // 不限制工具调用轮数：只要模型还在推进就继续；仅靠「重复调用」与「总时长」兜底防跑飞
  while (true) {
    if (signal?.aborted) throw new DOMException('已停止', 'AbortError');
    if (Date.now() - startedAt > MAX_AGENT_DURATION_MS) {
      return {
        text: `本轮已连续取证约 ${Math.round(MAX_AGENT_DURATION_MS / 60000)} 分钟，为避免长时间无结果已停止。已取得的 ${steps.length} 步结果见下方，可以把问题拆小一点再问。`,
        reasoning: reasoningAll || undefined,
        steps, links, sources, usage: buildUsage(),
      };
    }
    onEvent?.({ type: 'round', round });

    // 流式请求：文字片段通过 assistant_delta 事件实时送到界面，工具调用照常循环
    const choice = await requestChatCompletion({
      modelId: config.modelId,
      messages,
      projectCode,
      signal,
      onDelta: (text) => onEvent?.({ type: 'assistant_delta', text }),
      onReasoningDelta: (text) => {
        reasoningAll += text;
        onEvent?.({ type: 'assistant_reasoning', text });
      },
      onClientTool,
    });
    if (choice.usage) {
      promptTokens += choice.usage.promptTokens;
      completionTokens += choice.usage.completionTokens;
      totalTokens += choice.usage.totalTokens;
    }
    if (choice.model) modelName = choice.model;
    if (choice.agentAction) {
      onEvent?.({ type: 'client_action', action: choice.agentAction });
    }

    // 有工具调用：逐个真实执行，把结果回传给模型
    if (Array.isArray(choice.tool_calls) && choice.tool_calls.length > 0) {
      messages.push({ role: 'assistant', content: choice.content ?? null, tool_calls: choice.tool_calls });
      for (const tc of choice.tool_calls) {
        const name = tc.function?.name ?? '';
        let args: Record<string, unknown> = {};
        try {
          args = tc.function?.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {};
        } catch {
          args = {};
        }
        const step: ToolStep = { id: tc.id, name, args, status: 'running' };
        steps.push(step);
        onEvent?.({ type: 'tool_start', step });

        let result: ToolExecutionResult;
        try {
          if (!isToolAllowed(name, role)) {
            // 工具权限注册表兜底：模型臆造或历史上下文带入的无权工具直接拒绝执行
            const label = TOOL_LABELS[name] ?? name;
            result = {
              ok: false,
              summary: `当前账号无权使用工具：${label}`,
              content: JSON.stringify({
                error: `工具权限不足：当前登录角色（${role}）无权调用 ${name}，该操作需要管理员权限。请告知用户联系管理员。`,
              }),
            };
          } else {
            result = await executeTool(name, args, context);
          }
        } catch (e) {
          result = { ok: false, summary: `工具 ${TOOL_LABELS[name] ?? name} 执行出错`, content: JSON.stringify({ error: String(e) }) };
        }
        step.status = result.ok ? 'done' : 'error';
        step.summary = result.summary;
        step.link = result.link;
        if (result.link) links.push(result.link);
        if (result.sources && result.sources.length > 0) {
          sources = mergeSourceRefs(sources, result.sources, 16);
        }
        onEvent?.({ type: 'tool_end', step });

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name,
          content: result.content.slice(0, 8000),
        });
      }
      // 连续多轮「工具+参数+返回结果」完全一致才判定循环。
      // 只比参数太激进：模型分多步查同一主题时参数相近但结果不同，3 轮就停会误伤正常检索。
      const callSig = choice.tool_calls
        .map((tc) => `${tc.function?.name ?? ''}(${tc.function?.arguments ?? ''})`)
        .join('|');
      const resultSig = steps.slice(-choice.tool_calls.length).map((s) => (s.summary ?? '').slice(0, 200)).join('|');
      const signature = `${callSig}=>${resultSig}`;
      if (signature === lastSignature) repeated += 1;
      else {
        repeated = 0;
        lastSignature = signature;
      }
      if (repeated >= REPEAT_STOP) {
        return {
          text: `检测到连续 ${REPEAT_STOP} 轮工具调用与返回内容完全相同，判断为重复循环，已停止以避免无意义消耗。已取得的 ${steps.length} 步结果见下方，可以把问题拆小或换个说法再问。`,
          reasoning: reasoningAll || undefined,
          steps, links, sources, usage: buildUsage(),
        };
      }
      round += 1;
      continue;
    }

    const text = (choice.content ?? '').trim() || '（模型没有返回文字内容）';
    messages.push({ role: 'assistant', content: text });
    onEvent?.({ type: 'assistant_text', text });
    return { text, reasoning: reasoningAll || undefined, steps, links, sources, usage: buildUsage() };
  }

}

/** 测试连通性（管理员在设置里测试；未保存配置传完整字段，已保存模型可只传 modelId 用库中 Key） */
export async function testAgentConnection(cfg: AgentConfig): Promise<{ ok: boolean; message: string }> {
  try {
    return await testAgentModel({
      modelId: cfg.modelId,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      apiKey: cfg.apiKey && cfg.apiKey !== '***' ? cfg.apiKey : undefined,
    });
  } catch (e) {
    return { ok: false, message: (e as Error).message || '测试失败' };
  }
}
