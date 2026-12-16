/**
 * 真实智能体运行时：OpenAI 兼容的 function-calling 循环。
 * 流程：用户提问 → 模型决定调用哪个工具 → 前端真实执行工具（检索/读档案/打开页面）→ 结果回传模型 → 模型给出最终回答。
 * 配置（服务商 / API Key / 模型）保存在浏览器 localStorage，开发环境通过 Vite 代理转发规避跨域。
 */
import { AGENT_TOOLS, executeTool, type ToolContext, type ToolExecutionResult } from '@/lib/agentTools';
import { getProject, getProjectScope } from '@/lib/project';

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

export interface AgentConfig {
  provider: AgentProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 是否允许智能体自动跳转页面（open_page 工具） */
  autoNavigate: boolean;
}

const CONFIG_KEY = 'trace-agent-config';

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  autoNavigate: true,
};

export function loadAgentConfig(): AgentConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AGENT_CONFIG };
    return { ...DEFAULT_AGENT_CONFIG, ...(JSON.parse(raw) as Partial<AgentConfig>) };
  } catch {
    return { ...DEFAULT_AGENT_CONFIG };
  }
}

export function saveAgentConfig(cfg: AgentConfig) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // 存储不可用时忽略
  }
}

export function isAgentConfigured(cfg: AgentConfig): boolean {
  return cfg.apiKey.trim().length > 0 && cfg.baseUrl.trim().length > 0 && cfg.model.trim().length > 0;
}

/** 切换服务商时套用预设（保留 API Key） */
export function applyProviderPreset(provider: AgentProvider, prevKey = ''): AgentConfig {
  const p = PROVIDERS[provider];
  return {
    provider,
    baseUrl: provider === 'custom' ? '' : `${p.origin}${p.path}`,
    model: p.model,
    apiKey: prevKey,
    autoNavigate: true,
  };
}

/**
 * 请求地址：
 * - 预设服务商（deepseek / dashscope / hunyuan / openai）统一走同源 `/llm/<provider>/...`，
 *   由 Vite（开发）或 Nginx（Docker 部署）代理转发到服务商真实地址，规避浏览器跨域；
 * - 自定义网关直接请求其 Base URL。
 */
export function resolveChatEndpoint(cfg: AgentConfig): string {
  const base = cfg.baseUrl.trim().replace(/\/+$/, '');
  if (cfg.provider !== 'custom') {
    const preset = PROVIDERS[cfg.provider];
    const rel = base.startsWith(preset.origin) ? base.slice(preset.origin.length) : preset.path;
    return `/llm/${cfg.provider}${rel}/chat/completions`;
  }
  return `${base}/chat/completions`;
}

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
    '可用工具：查项目列表、检索知识库（search_knowledge，关键词+向量语义）、检索源码线索（search_code，源码文件/行号/片段）、列接口、读接口/变更/运维手册/项目档案、问题追溯、档案巡检、打开系统页面（open_page 会真实跳转）、把分析结果写入项目档案（save_project_analysis）。',
    '',
    '工作方法（请按这个流程思考与行动）：',
    '1. 先判断问题属于哪个项目、需要哪些证据；默认且只允许查询当前项目。当前项目查不到时换关键词、按接口路径（如 /engineerScheduleRecord/list）再查，查不到就如实说当前项目档案中没有；禁止自动跨项目检索或把其它项目的数据当成本项目的答案。只有用户明确点名另一个项目时，才可指定 projectCode 查询那个项目。',
    '2. 查接口：可用 list_interfaces 看清单，用 get_interface_detail 读完整档案（业务规则、字段字典、前端调用方、源码位置）；interfaceId 支持传接口编号、接口路径或名称。',
    '3. 查历史：问"改过吗/为什么改/谁改的"先用 trace_question，再用 get_change_detail 读细节；问"有哪些接口/规则/字段"先 search_knowledge 或 list_interfaces，再 get_interface_detail。',
    '3.1 查"项目是否涉及某技术/国密/加密/安全/某中间件/某实现"：必须同时调用 search_knowledge（档案）与 search_code（源码线索）再下结论；禁止只调用 get_project_overview 看到档案里没写就断言"项目没有/未涉及"。只有两个工具都没查到证据时，才能说"档案与源码线索中均未发现"，并说明查了哪些关键词。',
    '4. 用户说"打开/带我去/看一下 XX 页面/在哪个页面看"，或你判断某个页面能更好展示答案时，调用 open_page 切换主内容区页面。助手是浮动面板，跳转后仍可见，用户能同时看到页面和你的回答；回答里说明页面上应该重点看什么。',
    '5. 用户要求"分析项目/补全档案/自动填入/整理档案"时：先 get_project_overview + list_interfaces 了解现状，只做分析并给出拟修改清单；写入必须经用户二次确认且当前账号为管理员，只有获得授权后才可调用 save_project_analysis，否则只输出建议、不调用写工具。',
    '6. 回答必须基于工具返回的真实档案内容，禁止编造；确实查不到时，先说明你查了哪些范围（项目、关键词），再给出下一步建议，而不是直接说"没有"。',
    '6.1 用户问“是不是/能不能/是否/对吗/有没有”这类是非题时，第一行必须直接给出“是”“否”或“不一定”的明确结论，再用不超过3句话说明依据；禁止先复述问题、禁止罗列大段档案、禁止主动输出表格，除非用户要求展开。',
    '6.2 最终回答正文直接从结论开始，严禁输出任何过程说明，例如“我需要查询…”“让我使用…工具”“我将调用…”这类文字一律不要写；工具调用记录由界面单独展示。',
    '7. 回答用中文，结论先行、分点简洁，可使用标准 Markdown：标题（# 后加空格）、无序/有序列表（每项单独一行，列表前后空一行）、加粗、行内代码、表格（标准 GFM 语法：表头行 + | --- | 分隔行 + 数据行，每个表格独占连续行）；不要输出 HTML 标签（如 <br>），表格单元格内需要换行时用分号或顿号代替；提到具体接口/变更/手册时带上编号；如果调用了 open_page，结尾说一句"已为你打开 XX 页面"。',
    `8. 用户当前位置：${ctx.currentPath}；${projectLine}${projectDetail ? ' ' + projectDetail : ''}。项目之间强制隔离：本轮所有工具调用都必须限定在当前项目，禁止引用未在当前项目档案/源码里出现的项目、接口、变更、术语或依赖；系统其它项目不在本轮上下文中，用户明确点名时再调用 list_projects 确认编码。`,
    '9. 涉及代码对比但工具没返回 diff 时，直接说明"档案未收录该提交的 diff，可到仓库按 commit 查看"。',
    '10. 多轮对话严格按「本轮问题是否明确指代上一轮」处理：只有用户用了“它/这个/那个/该模块/这条变更/上面/刚才/继续/再”等指代或延续词，才结合历史理解；否则把本轮当作全新独立问题，禁止把上一轮的项目、模块、接口、变更编号带入回答或检索词，禁止复述上一轮结论。',
    '10.1 用户问“某模块有哪些接口/变更/字段”时，只统计该模块本身的数据，且必须用工具重新查证（list_interfaces 按 module 过滤、trace_question 查变更关系）；不得把“最近一次变更”当成所有接口的共同结论，除非变更档案明确覆盖这些接口。回答只答所问，不主动扩展用户没问的主题。',
  ].join('\n');
}

function describeHttpError(status: number, body: string): string {
  const snippet = body.slice(0, 300);
  if (status === 401) return 'API Key 无效或已过期（401），请在智能体设置里检查密钥';
  if (status === 403) return '无权访问该模型（403），请检查密钥权限或模型名称';
  if (status === 404) return '接口地址或模型不存在（404），请检查 Base URL 与模型名';
  if (status === 429) return '请求过于频繁或额度不足（429），稍后再试';
  if (status === 400) return `请求被拒绝（400），可能是该模型不支持工具调用：${snippet}`;
  return `模型接口返回错误（${status}）：${snippet}`;
}

/** 模型返回的单轮结果（流式与非流式统一成这个形状） */
interface ChatChoiceResult {
  content: string | null;
  tool_calls?: AgentToolCallMsg[];
}

/**
 * 发起一次 chat/completions 请求，优先走 SSE 流式返回：
 * - 服务商返回 text/event-stream 时逐块读取 `choices[0].delta.content`，通过 onDelta 实时回调；
 *   同时按 index 拼装 tool_calls（函数参数可能分多片到达），保证 function-calling 不受影响。
 * - 非流式响应（代理降级、mock、部分兼容网关）直接解析 JSON，行为与以前一致。
 */
async function requestChatCompletion(opts: {
  endpoint: string;
  apiKey: string;
  model: string;
  messages: AgentChatMessage[];
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}): Promise<ChatChoiceResult> {
  const { endpoint, apiKey, model, messages, signal, onDelta } = opts;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: model.trim(),
        messages,
        tools: AGENT_TOOLS,
        tool_choice: 'auto',
        temperature: 0.2,
        stream: true,
      }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('网络请求失败：可能是跨域（CORS）被拦截、地址不可达或代理未生效。请检查 Base URL，或在本地用 npm run dev 启动（开发环境走 Vite 代理）。');
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(describeHttpError(res.status, body));
  }

  const contentType = res.headers?.get?.('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || typeof res.body?.getReader !== 'function') {
    const data = await res.json();
    const msg = data?.choices?.[0]?.message as ChatChoiceResult | undefined;
    if (!msg) throw new Error('模型返回为空，请检查模型名称是否正确');
    return { content: msg.content ?? null, tool_calls: msg.tool_calls };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finished = false;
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
        let evt: { choices?: Array<{ delta?: { content?: string; tool_calls?: Array<{ index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }> } }> } | null = null;
        try {
          evt = JSON.parse(payload);
        } catch {
          continue;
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
  };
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

export interface RunAgentResult {
  text: string;
  steps: ToolStep[];
  links: Array<{ label: string; to: string }>;
}

/** 运行智能体：工具调用循环，直到模型给出最终回答或达到最大轮次 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const { config, history, contextSummary, userText, context, onEvent, maxRounds = 12, signal } = opts;
  const endpoint = resolveChatEndpoint(config);

  const messages: AgentChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(context) },
    ...(contextSummary ? [{ role: 'system', content: contextSummary } as AgentChatMessage] : []),
    ...history.map((m) => ({ role: m.role, content: m.content }) as AgentChatMessage),
    { role: 'user', content: userText },
  ];

  const steps: ToolStep[] = [];
  const links: Array<{ label: string; to: string }> = [];

  for (let round = 0; round < maxRounds; round++) {
    onEvent?.({ type: 'round', round });

    // 流式请求：文字片段通过 assistant_delta 事件实时送到界面，工具调用照常循环
    const choice = await requestChatCompletion({
      endpoint,
      apiKey: config.apiKey,
      model: config.model,
      messages,
      signal,
      onDelta: (text) => onEvent?.({ type: 'assistant_delta', text }),
    });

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
    return { text, steps, links };
  }

  return {
    text: `这个问题较复杂，已连续调用 ${maxRounds} 轮工具（轮次太多）后主动停止，避免无限循环。下面保留了已取得的 ${steps.length} 步取证结果；可以把问题拆小一点再问，或点下方追问继续。`,
    steps,
    links,
  };
}

/** 测试连通性：发一条最小请求 */
export async function testAgentConnection(cfg: AgentConfig): Promise<{ ok: boolean; message: string }> {
  const endpoint = resolveChatEndpoint(cfg);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey.trim()}` },
      body: JSON.stringify({
        model: cfg.model.trim(),
        messages: [{ role: 'user', content: '回复 ok 两个字母即可' }],
        max_tokens: 8,
        stream: false,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, message: describeHttpError(res.status, body) };
    }
    const data = await res.json();
    const reply = data?.choices?.[0]?.message?.content ?? '';
    return { ok: true, message: `连接成功，模型回复：${String(reply).slice(0, 30) || '（空）'}` };
  } catch (e) {
    if ((e as Error).message?.includes('网络请求失败')) return { ok: false, message: (e as Error).message };
    return { ok: false, message: `连接失败：${(e as Error).message || '未知错误'}（可能是跨域或地址不可达）` };
  }
}
