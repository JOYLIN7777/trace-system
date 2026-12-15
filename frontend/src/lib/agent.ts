/**
 * 真实智能体运行时：OpenAI 兼容的 function-calling 循环。
 * 流程：用户提问 → 模型决定调用哪个工具 → 前端真实执行工具（检索/读档案/打开页面）→ 结果回传模型 → 模型给出最终回答。
 * 配置（服务商 / API Key / 模型）保存在浏览器 localStorage，开发环境通过 Vite 代理转发规避跨域。
 */
import { AGENT_TOOLS, executeTool, type ToolContext, type ToolExecutionResult } from '@/lib/agentTools';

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
  | { type: 'assistant_text'; text: string };

/** 工具名 → 中文名（展示在步骤条上） */
export const TOOL_LABELS: Record<string, string> = {
  list_projects: '列出项目',
  open_page: '打开页面',
  search_knowledge: '检索知识库',
  get_change_detail: '读取变更档案',
  get_interface_detail: '读取接口档案',
  get_runbook: '读取运维手册',
  get_project_overview: '读取项目档案',
  trace_question: '问题追溯',
  inspect_archive: '档案巡检',
};

function buildSystemPrompt(ctx: ToolContext): string {
  const projectLine = ctx.currentProjectCode
    ? `当前所在项目编码：${ctx.currentProjectCode}`
    : '当前不在任何项目内（在项目列表页）';
  return [
    '你是「全链路追溯」系统的智能体，服务对象是接手项目开发与运维的工程师。',
    '你可以调用工具：查项目知识库、读变更/接口/运维手册/项目档案、问题追溯、档案巡检，以及直接打开系统页面（open_page 会自动让浏览器跳转到对应页面）。',
    '',
    '工作规则：',
    '1. 回答必须基于工具返回的真实档案内容，禁止编造；查不到就明确说"档案里没有找到"，并给出下一步建议。',
    '2. 用户问业务/接口/变更/运维问题：先用 search_knowledge 或 trace_question 拿证据，需要细节时再调用 get_change_detail / get_interface_detail / get_runbook / get_project_overview。',
    '3. 用户说"打开/带我去/看一下 XX 页面/在哪个页面看"，或你判断某个页面能更好展示答案时，调用 open_page 切换主内容区页面。助手是停靠式面板，跳转后依然常驻可见，用户能同时看到页面和你的回答；你可以在回答里说明页面上应该重点看什么。',
    '4. 回答用中文，简洁、分点，可使用 Markdown（标题、列表、加粗、行内代码）；提到具体变更/接口/手册时带上编号；如果调用了 open_page，结尾说一句"已为你打开 XX 页面"。',
    `5. 用户当前位置：${ctx.currentPath}；${projectLine}。若用户没指明项目且当前不在项目内，先调用 list_projects 确认或直接询问。`,
    '6. 档案里查不到的内容不要编造；涉及代码对比但工具没返回 diff 时，直接说明"档案未收录该提交的 diff，可到仓库按 commit 查看"。',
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

export interface RunAgentOptions {
  config: AgentConfig;
  /** 历史对话（仅 user / assistant 文本轮次） */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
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
  const { config, history, userText, context, onEvent, maxRounds = 6, signal } = opts;
  const endpoint = resolveChatEndpoint(config);

  const messages: AgentChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(context) },
    ...history.map((m) => ({ role: m.role, content: m.content }) as AgentChatMessage),
    { role: 'user', content: userText },
  ];

  const steps: ToolStep[] = [];
  const links: Array<{ label: string; to: string }> = [];

  for (let round = 0; round < maxRounds; round++) {
    onEvent?.({ type: 'round', round });

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.model.trim(),
          messages,
          tools: AGENT_TOOLS,
          tool_choice: 'auto',
          temperature: 0.2,
          stream: false,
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

    const data = await res.json();
    const choice = data?.choices?.[0]?.message as
      | { content?: string | null; tool_calls?: AgentToolCallMsg[] }
      | undefined;
    if (!choice) throw new Error('模型返回为空，请检查模型名称是否正确');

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
          result = executeTool(name, args, context);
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

  return { text: '这个问题需要调用的工具轮次太多了，已中止。请把问题拆小一点再问一次。', steps, links };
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
