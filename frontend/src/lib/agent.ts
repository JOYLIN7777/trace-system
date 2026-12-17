/**
 * 真实智能体运行时：OpenAI 兼容的 function-calling 循环。
 * 流程：用户提问 → 后端代理请求模型 → 模型决定调用哪个工具 → 前端真实执行工具（检索/读档案/打开页面）→ 结果回传模型 → 模型给出最终回答。
 * 模型配置与 API Key 由后端托管（/api/v1/agent/models），对话请求走后端 /api/v1/agent/chat/stream 代理，Key 不出服务端。
 */
import { AGENT_TOOLS, executeTool, type ToolContext, type ToolExecutionResult } from '@/lib/agentTools';
import { getProject, getProjectScope } from '@/lib/project';
import { authHeaders } from '@/lib/auth';
import {
  PROVIDERS, loadAgentConfig, saveAgentConfig, isAgentConfigured, applyProviderPreset,
  selectAgentModel, refreshAgentModels, getCachedAgentModels, fetchAllAgentModels,
  createAgentModel, updateAgentModel, deleteAgentModel, setDefaultAgentModel, testAgentModel,
  type AgentProvider, type AgentConfig, type AgentModelInfo, type AgentModelReq, type AgentModelTestReq,
} from '@/lib/agentApi';

export {
  PROVIDERS, loadAgentConfig, saveAgentConfig, isAgentConfigured, applyProviderPreset,
  selectAgentModel, refreshAgentModels, getCachedAgentModels, fetchAllAgentModels,
  createAgentModel, updateAgentModel, deleteAgentModel, setDefaultAgentModel, testAgentModel,
};
export type { AgentProvider, AgentConfig, AgentModelInfo, AgentModelReq, AgentModelTestReq };

// ---------- 消息与事件类型 ----------

export interface AgentToolCallMsg {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface AgentChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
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
  | { type: 'assistant_text'; text: string };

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

export function buildSystemPrompt(ctx: ToolContext): string {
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
  return [
    '你是「全链路追溯」系统的通用项目分析 Agent，服务对象是接手项目开发与运维的工程师。你具备多步规划与工具调用能力，可以自己决定调用哪些工具、调用几次，直到拿到足够证据再回答。',
    '',
    '可用工具：查项目列表、检索知识库（search_knowledge，关键词+向量语义）、检索源码线索（search_code，源码文件/行号/片段）、列接口、读接口/变更/运维手册/项目档案、问题追溯、档案巡检、打开系统页面（open_page 会真实跳转）、把分析结果写入项目档案（save_project_analysis）、' +
    '变更对比（compare_changes，对比两条变更/版本差异）、演进时间线（timeline，某接口/模块的变更历史）、反向引用（find_usage，某接口被哪些页面/链路使用、改动影响范围）、错误码定位（explain_error）。',
    '',
    '工作方法（请按这个流程思考与行动）：',
    '1. 先判断问题属于哪个项目、需要哪些证据；默认且只允许查询当前项目。当前项目查不到时换关键词、按接口路径（如 /engineerScheduleRecord/list）再查，查不到就如实说当前项目档案中没有；禁止自动跨项目检索或把其它项目的数据当成本项目的答案。只有用户明确点名另一个项目时，才可指定 projectCode 查询那个项目。',
    '2. 查接口：可用 list_interfaces 看清单，用 get_interface_detail 读完整档案（业务规则、字段字典、前端调用方、源码位置）；interfaceId 支持传接口编号、接口路径或名称。',
    '3. 查历史：问"改过吗/为什么改/谁改的"先用 trace_question，再用 get_change_detail 读细节；问"有哪些接口/规则/字段"先 search_knowledge 或 list_interfaces，再 get_interface_detail。',
    '3.2 进阶分析工具（优先用专用工具，不要自己逐条翻档案拼答案）：问"两个变更/版本差在哪/对比XX和YY"用 compare_changes；问"某接口/模块改过几次/演进过程/时间线"用 timeline；问"改这个接口影响哪些页面/谁在用"用 find_usage；问"某错误码/报错什么意思/怎么排查"用 explain_error。',
    '3.1 查"项目是否涉及某技术/国密/加密/安全/某中间件/某实现"：必须同时调用 search_knowledge（档案）与 search_code（源码线索）再下结论；禁止只调用 get_project_overview 看到档案里没写就断言"项目没有/未涉及"。只有两个工具都没查到证据时，才能说"档案与源码线索中均未发现"，并说明查了哪些关键词。',
    '4. 用户说"打开/带我去/看一下 XX 页面/在哪个页面看"，或你判断某个页面能更好展示答案时，调用 open_page 切换主内容区页面。助手是浮动面板，跳转后仍可见，用户能同时看到页面和你的回答；回答里说明页面上应该重点看什么。',
    '5. 用户要求"分析项目/补全档案/自动填入/整理档案"时：先 get_project_overview + list_interfaces 了解现状，只做分析并给出拟修改清单；写入必须经用户二次确认且当前账号为管理员，只有获得授权后才可调用 save_project_analysis，否则只输出建议、不调用写工具。',
    '6. 回答必须严格基于工具返回的真实档案与源码内容，禁止编造；确实查不到时，先说明你查了哪些范围（项目、关键词），再给出下一步建议，而不是直接说"没有"。档案与源码工具均未查到证据时，明确说明"当前项目档案与源码中未找到相关记录"，严禁凭通用常识推测项目实现、编造字段/接口/配置/依赖。',
    '6.1 仅当问题是明确的“是非题”（句首为“是不是/能不能/是否/对吗/有没有”，或句尾为“吗/呢/对不对”，且期待的答案是肯定或否定）时，第一行才用“是”“否”或“不一定”作答，随后用不超过3句话说明依据。',
    '6.1.1 查询/列举/分析类问题（如“查一下XX”“有哪些XX”“XX的实现是什么”“帮我分析XX”）一律禁止用“是/否”开头，直接从结论或事实开始回答，否则答非所问。',
    '6.2 最终回答正文直接从结论开始，严禁输出任何过程说明，例如“我需要查询…”“让我使用…工具”“我将调用…”这类文字一律不要写；工具调用记录由界面单独展示。',
    '7. 回答用中文，结论先行、分点简洁，可使用标准 Markdown：标题（# 后加空格）、无序/有序列表（每项单独一行，列表前后空一行）、加粗、行内代码、表格（标准 GFM 语法：表头行 + | --- | 分隔行 + 数据行，每个表格独占连续行）；不要输出 HTML 标签（如 <br>），表格单元格内需要换行时用分号或顿号代替；提到具体接口/变更/手册时带上编号；如果调用了 open_page，结尾说一句"已为你打开 XX 页面"。',
    `8. 用户当前位置：${ctx.currentPath}；${projectLine}${projectDetail ? ' ' + projectDetail : ''}。项目之间强制隔离：本轮所有工具调用都必须限定在当前项目，禁止引用未在当前项目档案/源码里出现的项目、接口、变更、术语或依赖；系统其它项目不在本轮上下文中，用户明确点名时再调用 list_projects 确认编码。`,
    '9. 涉及代码对比但工具没返回 diff 时，直接说明"档案未收录该提交的 diff，可到仓库按 commit 查看"。',
    '10. 多轮对话严格按「本轮问题是否明确指代上一轮」处理：只有用户用了“它/这个/那个/该模块/这条变更/上面/刚才/继续/再”等指代或延续词，或本轮是极短/省略主语的追问（如“有哪些”“怎么对接”“展开说说”）时，才结合历史理解；否则把本轮当作全新独立问题，禁止把上一轮的项目、模块、接口、变更编号带入回答或检索词，禁止复述上一轮结论。',
    '10.1 用户问“某模块有哪些接口/变更/字段”时，只统计该模块本身的数据，且必须用工具重新查证（list_interfaces 按 module 过滤、trace_question 查变更关系）；不得把“最近一次变更”当成所有接口的共同结论，除非变更档案明确覆盖这些接口。回答只答所问，不主动扩展用户没问的主题。',
    '11. 每次回答正文结束后，必须输出 2-3 条用户接下来可以追问的问题，严格使用专用标记块格式（开始/结束标记各独占一行，每条问题单独一行，最多 3 条，每条不超过 40 字）：',
    '【推荐追问】',
    '问题一？',
    '问题二？',
    '【推荐追问结束】',
    '标记块内至少有一条真实问题，禁止输出空标记块；不要在其他任何位置使用这两个标记。正文中的普通问句（例如确认性的"是否现在开始？"）不是推荐追问，不要放进标记块。若本次回答是因查不到资料而说明未找到，推荐追问应引导用户换关键词或检查档案/源码，不要围绕不存在的主题继续深挖。',
  ].join('\n');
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
  tool_calls?: AgentToolCallMsg[];
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  model?: string;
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
  /** 是否携带工具定义（默认携带；导入档案的 JSON 补全等单轮场景不携带） */
  withTools?: boolean;
}): Promise<ChatChoiceResult> {
  const { modelId, messages, signal, onDelta, withTools = true } = opts;
  let res: Response;
  try {
    res = await fetch('/api/v1/agent/chat/stream', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        modelId,
        messages,
        ...(withTools ? { tools: AGENT_TOOLS, tool_choice: 'auto' } : {}),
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
    const msg = data?.choices?.[0]?.message as ChatChoiceResult | undefined;
    if (!msg) throw new Error('模型返回为空，请检查模型配置是否正确');
    return { content: msg.content ?? null, tool_calls: msg.tool_calls, model: respModel };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finished = false;
  let usage: ChatChoiceResult['usage'];
  const calls = new Map<number, AgentToolCallMsg>();

  while (!finished) {
    const { value, done } = await reader.read();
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
          choices?: Array<{ delta?: { content?: string; tool_calls?: Array<{ index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }> } }>;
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
        if (evt?.usage) {
          usage = {
            promptTokens: Number(evt.usage.prompt_tokens ?? 0) || 0,
            completionTokens: Number(evt.usage.completion_tokens ?? 0) || 0,
            totalTokens: Number(evt.usage.total_tokens ?? 0) || 0,
          };
        }
        const delta = evt?.choices?.[0]?.delta;
        if (!delta) continue;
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
    tool_calls: calls.size > 0
      ? [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
      : undefined,
    usage,
    model: respModel,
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
  context: ToolContext;
  onEvent?: (e: AgentEvent) => void;
  maxRounds?: number;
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
  steps: ToolStep[];
  links: Array<{ label: string; to: string }>;
  usage?: AgentUsage;
}

/** 运行智能体：工具调用循环，直到模型给出最终回答或达到最大轮次 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const { config, history, contextSummary, userText, context, onEvent, maxRounds = 12, signal } = opts;
  const startedAt = Date.now();
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let modelName: string | undefined;

  const messages: AgentChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(context) },
    ...(contextSummary ? [{ role: 'system', content: contextSummary } as AgentChatMessage] : []),
    ...history.map((m) => ({ role: m.role, content: m.content }) as AgentChatMessage),
    { role: 'user', content: userText },
  ];

  const steps: ToolStep[] = [];
  const links: Array<{ label: string; to: string }> = [];

  const buildUsage = (): AgentUsage => ({
    promptTokens,
    completionTokens,
    totalTokens: totalTokens || promptTokens + completionTokens,
    durationMs: Date.now() - startedAt,
    model: modelName ?? config.model,
  });

  for (let round = 0; round < maxRounds; round++) {
    onEvent?.({ type: 'round', round });

    // 流式请求：文字片段通过 assistant_delta 事件实时送到界面，工具调用照常循环
    const choice = await requestChatCompletion({
      modelId: config.modelId,
      messages,
      signal,
      onDelta: (text) => onEvent?.({ type: 'assistant_delta', text }),
    });
    if (choice.usage) {
      promptTokens += choice.usage.promptTokens;
      completionTokens += choice.usage.completionTokens;
      totalTokens += choice.usage.totalTokens;
    }
    if (choice.model) modelName = choice.model;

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
          result = await executeTool(name, args, context);
        } catch (e) {
          result = { ok: false, summary: `工具 ${TOOL_LABELS[name] ?? name} 执行出错`, content: JSON.stringify({ error: String(e) }) };
        }
        step.status = result.ok ? 'done' : 'error';
        step.summary = result.summary;
        step.link = result.link;
        if (result.link) links.push(result.link);
        onEvent?.({ type: 'tool_end', step });

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name,
          content: result.content.slice(0, 8000),
        });
      }
      continue;
    }

    const text = (choice.content ?? '').trim() || '（模型没有返回文字内容）';
    messages.push({ role: 'assistant', content: text });
    onEvent?.({ type: 'assistant_text', text });
    return { text, steps, links, usage: buildUsage() };
  }

  return {
    text: `这个问题较复杂，已连续调用 ${maxRounds} 轮工具（轮次太多）后主动停止，避免无限循环。下面保留了已取得的 ${steps.length} 步取证结果；可以把问题拆小一点再问，或点下方追问继续。`,
    steps,
    links,
    usage: buildUsage(),
  };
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
