import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Sparkles, Send, Bot, User, AlertTriangle, Info, ShieldCheck, ArrowRight,
  MessageCircleQuestion, ScanSearch, Square, Loader2, CheckCircle2,
  XCircle, MapPin, Wrench, MessageSquarePlus, Copy, Check,
  Globe, X, Database, ChevronDown, History, Trash2, Pencil, Plus,
  GitBranch, ImagePlus, Shuffle, FileCode2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { isAdmin } from '@/lib/auth';
import { useUIStore } from '@/stores/ui';
import {
  runInspection, KNOWLEDGE_TYPE_META, knowledgeStats,
  type AnswerCitation,
} from '@/lib/knowledge';
import { answerQuestionRag, describeEmbeddingSource } from '@/lib/rag';
import {
  loadAgentConfig, isAgentConfigured, runAgent, PROVIDERS, TOOL_LABELS,
  refreshAgentModels, selectAgentModel, getCachedAgentModels,
  type AgentConfig, type AgentModelInfo, type ToolStep,
} from '@/lib/agent';
import {
  listAgentSessions, createAgentSession, renameAgentSession, deleteAgentSession,
  listAgentMessages, saveAgentMessage, forkAgentSession,
  type AgentChatSession, type AgentChatMessageRecord, type AgentMessageAttachment,
} from '@/lib/agentChat';
import { AGENT_PAGES } from '@/lib/agentTools';
import { linkifySourceRefs, buildSourceRoute, sourceRefLabel, type SourceCitation } from '@/lib/sourceRefs';
import { buildQuickQuestionPool, pickQuickQuestions } from '@/lib/quickQuestions';
import { suggestFollowUps, isFollowUpQuestion, stripFollowUpBlock, parseFollowUps } from '@/lib/followUps';
import { needsContext, lastUserTopic } from '@/lib/contextResolver';
import { DEFAULT_PROJECT_CODE, getAllProjects, getProject } from '@/lib/project';
import { MarkdownLite } from '@/components/features/MarkdownLite';
import { cn } from '@/lib/utils';

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  bullets?: string[];
  citations?: AnswerCitation[];
  /** 智能体本轮调用过的工具步骤 */
  steps?: ToolStep[];
  /** 本轮落地页（open_page / 检索命中的详情页） */
  links?: Array<{ label: string; to: string }>;
  mode?: 'agent' | 'local' | 'navigate';
  /** 本地模式回答方式说明（如"关键词 + 向量语义混合检索"） */
  note?: string;
  error?: string;
  createdAt?: number;
  /** 本轮回答结束后给出的可点击追问 */
  followUps?: string[];
  /** 流式输出中：未完成时不显示复制/追问 */
  streaming?: boolean;
  /** 本轮模型用量（耗时 / token 数） */
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    durationMs?: number;
    model?: string;
  };
  /** 服务端消息主键（用于「从此分支」定位到具体消息） */
  serverId?: number;
  /** 回答引用的源码出处（回答里的「文件:行号」可点击跳回源码线索页） */
  sourceRefs?: SourceCitation[];
  /** 用户提问附带的图片 */
  attachments?: AgentMessageAttachment[];
}

/** 图片提问：最多附带张数、压缩后长边与单张字节上限 */
const MAX_IMAGES = 4;
const IMAGE_MAX_EDGE = 1280;
const IMAGE_MAX_BYTES = 600 * 1024;

/** 把图片文件压缩为 data URL（长边 <= 1280，JPEG，尽量 <= 600KB；gif/svg 原样保留） */
async function compressImageToDataUrl(file: File): Promise<AgentMessageAttachment> {
  if (!file.type.startsWith('image/')) throw new Error('仅支持图片文件');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
  if (typeof document === 'undefined' || file.type === 'image/gif' || file.type === 'image/svg+xml') {
    return { url: dataUrl, name: file.name, size: file.size, type: file.type };
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解析失败'));
      el.src = dataUrl;
    });
    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(img.width || 1, img.height || 1));
    let w = Math.max(1, Math.round((img.width || 1) * scale));
    let h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement('canvas');
    let quality = 0.85;
    let out = dataUrl;
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      out = canvas.toDataURL('image/jpeg', quality);
      if (out.length * 0.75 <= IMAGE_MAX_BYTES) break;
      quality = Math.max(0.5, quality - 0.12);
      if (attempt === 2) {
        w = Math.max(1, Math.round(w * 0.75));
        h = Math.max(1, Math.round(h * 0.75));
      }
    }
    return { url: out, name: file.name, size: Math.round(out.length * 0.75), type: 'image/jpeg' };
  } catch {
    return { url: dataUrl, name: file.name, size: file.size, type: file.type };
  }
}

const CHAT_KEY = 'trace-ai-chat-v1';
const AI_TAB_KEY = 'trace-ai-tab';
/** 助手面板宽度（可拖动左边框调节，持久化） */
const AI_WIDTH_KEY = 'trace-ai-width';
const AI_MIN_WIDTH = 320;
const AI_MAX_WIDTH = 860;
const AI_DEFAULT_WIDTH = 420;
function loadAiWidth(): number {
  try {
    const n = Number(localStorage.getItem(AI_WIDTH_KEY));
    if (Number.isFinite(n) && n >= AI_MIN_WIDTH) return Math.min(Math.round(n), AI_MAX_WIDTH);
  } catch {
    // ignore
  }
  return AI_DEFAULT_WIDTH;
}

/** 每个项目对话的滚动位置：默认贴底显示最新消息；用户手动滚动过则记住上次位置 */
const AI_SCROLL_KEY = 'trace-ai-scroll';
interface ChatScrollPos {
  top: number;
  atBottom: boolean;
}
function loadScrollMap(): Record<string, ChatScrollPos> {
  try {
    const raw = localStorage.getItem(AI_SCROLL_KEY);
    const obj = raw ? (JSON.parse(raw) as unknown) : null;
    return obj && typeof obj === 'object' ? (obj as Record<string, ChatScrollPos>) : {};
  } catch {
    return {};
  }
}
function saveScrollPos(key: string, pos: ChatScrollPos) {
  try {
    const map = loadScrollMap();
    map[key] = pos;
    localStorage.setItem(AI_SCROLL_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/** 对话记录按项目分桶：项目内用 trace-ai-chat-v1:<projectCode>，项目列表页用 trace-ai-chat-v1:global */
function chatKeyFor(code: string | null): string {
  return `${CHAT_KEY}:${code ?? 'global'}`;
}

/** 页签状态按项目保存（消息本身已改为服务端会话持久化） */
function loadTab(code: string | null): 'ask' | 'inspect' {
  try {
    return localStorage.getItem(`${AI_TAB_KEY}:${code ?? 'global'}`) === 'inspect' ? 'inspect' : 'ask';
  } catch {
    return 'ask';
  }
}

function saveTab(code: string | null, tab: 'ask' | 'inspect') {
  try {
    localStorage.setItem(`${AI_TAB_KEY}:${code ?? 'global'}`, tab);
  } catch {
    // ignore
  }
}

/** 服务端消息记录 → 界面消息 */
function recordsToUiMessages(recs: AgentChatMessageRecord[], projectCode: string | null): UiMessage[] {
  if (!recs.length) return [makeWelcome(projectCode)];
  return recs.map((r) => ({
    id: `srv-${r.id}`,
    serverId: r.id,
    role: r.role === 'assistant' ? 'assistant' : 'user',
    text: r.content || '',
    steps: Array.isArray(r.steps) ? (r.steps as unknown as ToolStep[]) : undefined,
    links: Array.isArray(r.links) ? (r.links as unknown as Array<{ label: string; to: string }>) : undefined,
    citations: Array.isArray(r.citations) ? (r.citations as unknown as AnswerCitation[]) : undefined,
    sourceRefs: Array.isArray(r.sourceRefs) ? (r.sourceRefs as unknown as SourceCitation[]) : undefined,
    attachments: Array.isArray(r.attachments) ? (r.attachments as unknown as AgentMessageAttachment[]) : undefined,
    followUps: Array.isArray(r.suggestions) ? r.suggestions : undefined,
    usage: (r.usage as UiMessage['usage']) ?? undefined,
    error: r.error || undefined,
    mode: 'agent',
    createdAt: r.createdAt,
  }));
}

/** 按当前项目生成欢迎语（切换项目 / 新对话 / 首次打开时使用） */
function makeWelcome(code: string | null): UiMessage {
  const cfg = loadAgentConfig();
  const configured = isAgentConfigured(cfg);
  const pname = code ? getProject(code)?.projectName ?? code : null;
  const total = knowledgeStats(code ?? undefined).total;
  return {
    id: 'welcome',
    role: 'assistant',
    text: configured
      ? `我是项目知识助手，已接入 ${PROVIDERS[cfg.provider]?.label ?? cfg.provider}（${cfg.model}）。\n\n可以调用工具查档案、读接口/变更/运维手册、检索源码线索，也能直接把你带到目标页面。会话记录保存在服务端，支持多会话与历史回看。\n\n直接问，或点下面的示例问题。`
      : `我是项目知识助手，已索引${pname ? `「${pname}」` : '全部项目'}的 ${total} 条追溯档案（接口/变更/业务链路/术语/架构决策/运维/前端页面/源码线索/字段）。\n\n当前是**本地检索模式**：回答抽取自档案原文并附出处，也支持说"打开 XX 页面"直接跳转。会话记录保存在服务端。\n\n由管理员在「系统维护 → 智能体设置」配置大模型后，可升级为会调用工具的智能体。`,
  };
}

/** 保留最近多少轮对话原文（其余更早轮次压成摘要，避免上下文无限膨胀） */
const CONTEXT_RECENT_ROUNDS = 4;
/** 单条历史消息进入上下文时的最大字数 */
const CONTEXT_MSG_MAX = 1200;

/**
 * 构建多轮对话上下文（参考 water-kb-rag 的 historyChain：最近几轮保留原文，更早的压成摘要注入 prompt）：
 *  - history：最近 N 轮（user/assistant 成对）原文，按 OpenAI messages 传入；
 *  - summary：更早轮次的本地压缩摘要（每条截前 120 字），作为 system 消息注入，帮助模型理解“它/这个/刚才”等指代。
 * 只影响发送给模型的上下文，不改写本地保存的对话记录。
 */
function buildAgentContext(messages: UiMessage[]): {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  summary: string;
  rounds: number;
} {
  const turns = messages.filter(
    (m) => m.id !== 'welcome' && (m.role === 'user' || (m.role === 'assistant' && !!m.text && !m.error)),
  );
  const keepCount = CONTEXT_RECENT_ROUNDS * 2;
  const recent = turns.slice(-keepCount);
  const older = turns.slice(0, Math.max(0, turns.length - keepCount));
  const history = recent.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.text.slice(0, CONTEXT_MSG_MAX) }));
  const summaryLines = older.slice(-12).map((m) => {
    const oneLine = m.text.replace(/\s+/g, ' ').trim().slice(0, 120);
    return `${m.role === 'user' ? '用户' : '助手'}：${oneLine}${m.text.length > 120 ? '…' : ''}`;
  });
  const summary = summaryLines.length > 0
    ? `以下是本次会话更早轮次的压缩摘要（共 ${older.length} 条，仅用于理解指代与上下文；具体细节请以工具实时查询结果为准）：\n${summaryLines.join('\n')}`
    : '';
  return { history, summary, rounds: Math.ceil(recent.length / 2) };
}

/** 与顶栏一致的页面名称映射 */
const PAGE_LABELS: Array<{ suffix: string; label: string }> = [
  { suffix: '/guide', label: '8步导读' },
  { suffix: '/glossary', label: '术语表' },
  { suffix: '/flows', label: '业务链路' },
  { suffix: '/interfaces', label: '接口档案' },
  { suffix: '/changes', label: '变更记录' },
  { suffix: '/architecture', label: '系统架构' },
  { suffix: '/setup', label: '本地启动' },
  { suffix: '/ops', label: '运维手册' },
  { suffix: '/code', label: '源码线索' },
];

function pageLabelOf(pathname: string, code: string | null): string {
  if (!code) return '项目列表';
  const base = `/projects/${code}`;
  const sub = pathname.slice(base.length);
  return PAGE_LABELS.find((p) => sub === p.suffix || sub.startsWith(`${p.suffix}/`))?.label ?? '项目概览';
}

/** 当前可选的真实项目名，供推荐追问生成具体问题（避免"打开某个项目"这种泛指） */
function allProjectNames(): string[] {
  try {
    return getAllProjects().map((p) => p.projectName).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * 模型常在正文前写一段"我需要查询…"的过程说明：拆出来单独渲染，和正式答案明显区分。
 * 只拆回答开头的连续过程句，不碰标题、列表、表格等正文结构。
 * 覆盖带"好的/嗯"开头、以及"让我/为了/根据问题"等常见变体；流式输出中也实时拆分。
 */
const THINKING_PREFIX = /^(好的[，,]?\s*)?(我需要|我要|让我|我先|我先来|为了|根据问题|这个问题需要|我将|下面我|接下来我|首先我|嗯[，,]?\s*我)/;

export function splitAssistantText(text: string): { thinking: string; answer: string } {
  const lines = text.split('\n');
  const thinking: string[] = [];
  let i = 0;
  while (i < lines.length && lines[i].trim()) {
    const line = lines[i].trim();
    // 正文结构（标题/列表/表格）一律不拆
    if (/^#{1,6}\s|^[-*+]\s|^\d+\.\s|^\|/.test(line)) break;
    if (!THINKING_PREFIX.test(line)) break;
    thinking.push(lines[i]);
    i++;
  }
  if (thinking.length === 0) return { thinking: '', answer: text };
  return { thinking: thinking.join('\n').trim(), answer: lines.slice(i).join('\n').trimStart() };
}

/** 首屏推荐问题池由 @/lib/quickQuestions 统一生成（结合页面与项目真实档案，支持「换一批」轮换） */

/** 本地模式（未配置大模型）的页面跳转规则：关键词 → 页面 key */
const LOCAL_PAGE_RULES: Array<{ re: RegExp; page: string }> = [
  { re: /导读|上手步骤|新手|8\s*步/, page: 'guide' },
  { re: /术语/, page: 'glossary' },
  { re: /链路|业务流程|流程/, page: 'flows' },
  { re: /接口/, page: 'interfaces' },
  { re: /变更|改动|提交记录/, page: 'changes' },
  { re: /决策|adr/i, page: 'architecture' },
  { re: /架构/, page: 'architecture' },
  { re: /启动|本地跑|怎么运行|依赖|账号|环境变量/, page: 'setup' },
  { re: /运维|手册|回滚|发布/, page: 'ops' },
  { re: /概览|首页|主页/, page: 'overview' },
];

const LOCAL_NAV_INTENT = /打开|带我去|跳到|跳转|进入|去哪|在哪里?看|在哪个页面|看看.*页面|去.*页/;

/** 本地跳转意图识别（未配置大模型时的兜底能力） */
function tryLocalNavigate(text: string, currentCode: string | null): { label: string; to: string } | null {
  if (!LOCAL_NAV_INTENT.test(text)) return null;
  if (/项目列表|所有项目|全部项目/.test(text)) return { label: '项目列表', to: '/' };
  const rule = LOCAL_PAGE_RULES.find((r) => r.re.test(text));
  if (!rule) return null;
  const meta = AGENT_PAGES.find((p) => p.key === rule.page);
  if (!meta) return null;
  const mentioned = getAllProjects().find((p) => text.includes(p.projectCode))?.projectCode;
  const code = mentioned ?? currentCode ?? DEFAULT_PROJECT_CODE;
  return { label: meta.label, to: `/projects/${code}${meta.suffix}` };
}

/**
 * 知识助手：固定在右侧的常驻面板（打开时自动收起左侧导航，把主内容区让出来）。
 * - 跳转页面时面板保持打开，可一边看页面一边追问
 * - 详情与设置改为居中弹框，不再遮挡助手面板
 * - 已配置大模型：真实 function-calling 智能体（工具调用 + 页面联动）；未配置：本地检索 + 本地跳转
 */
export function AiAssistant({ code: layoutCode }: { code?: string | null }) {
  const aiOpen = useUIStore((s) => s.aiOpen);
  const setAiOpen = useUIStore((s) => s.setAiOpen);
  const pendingQuestion = useUIStore((s) => s.pendingQuestion);
  const consumePendingQuestion = useUIStore((s) => s.consumePendingQuestion);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  /** 当前路由里的项目编码（不在项目内为 null） */
  const projectCode = useMemo(() => {
    const m = pathname.match(/^\/projects\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : (layoutCode ?? null);
  }, [pathname, layoutCode]);

  // 项目列表页不展示智能助手：进入列表时自动收起（助手服务于具体项目的档案）
  useEffect(() => {
    if (pathname === '/' && aiOpen) setAiOpen(false);
  }, [pathname, aiOpen, setAiOpen]);
  const projectName = projectCode ? getProject(projectCode)?.projectName ?? projectCode : null;
  const pageLabel = pageLabelOf(pathname, projectCode);
  const quickPool = useMemo(
    () => buildQuickQuestionPool({ projectCode, pageLabel, projectName }),
    [projectCode, pageLabel, projectName],
  );
  const [quickBatch, setQuickBatch] = useState(0);
  const quickQuestions = useMemo(() => pickQuickQuestions(quickPool, quickBatch, 4), [quickPool, quickBatch]);
  const chatKey = chatKeyFor(projectCode);

  const [tab, setTab] = useState<'ask' | 'inspect'>(() => loadTab(projectCode));
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(() => [makeWelcome(projectCode)]);
  const [config, setConfig] = useState<AgentConfig>(() => loadAgentConfig());
  const [models, setModels] = useState<AgentModelInfo[]>(() => getCachedAgentModels());
  const [sessions, setSessions] = useState<AgentChatSession[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** 图片提问：待发送的图片附件（压缩后的 data URL） */
  const [pendingImages, setPendingImages] = useState<AgentMessageAttachment[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  /** 会话分支：正在创建分支的源会话 id */
  const [forkingId, setForkingId] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** 写操作二次确认：暂存待发送的问题，用户同意后才以 allowWrite=true 重发 */
  const [confirmWrite, setConfirmWrite] = useState<string | null>(null);
  /** 每条回答的工具调用详情是否展开（默认收起，避免刷屏） */
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 助手宽度（拖动左边框调整） */
  const [width, setWidth] = useState(loadAiWidth);
  /** 是否贴底跟随最新消息：新消息到达时仅在贴底状态下自动滚动，用户上翻阅读历史时不打扰 */
  const stickBottomRef = useRef(true);
  const scrollSaveTimerRef = useRef<number | null>(null);
  /** 发送防抖（1.5 秒内相同问题不重复发送） */
  const lastSendRef = useRef<{ q: string; sid: number | null; at: number } | null>(null);
  /** 流式输出累积（供停止/异常时保存已生成部分与 rAF 节流刷新） */
  const streamTextRef = useRef('');
  const streamStepsRef = useRef<ToolStep[]>([]);
  const rafRef = useRef<number | null>(null);

  const configured = isAgentConfigured(config);
  const embeddingInfo = describeEmbeddingSource();
  const enabledModels = useMemo(() => models.filter((m) => m.enabled), [models]);

  // 档案巡检发现；对话推进后重新计算（智能体可能写入了档案）
  const findings = useMemo(
    () => runInspection(projectCode ?? undefined),
    [projectCode, tab, messages.length, aiOpen],
  );

  // 切换项目 / 首次进入：加载该项目的会话列表与最近一个会话的消息（服务端为唯一数据源）
  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();
    setThinking(false);
    setSessions([]);
    setSessionId(null);
    setHistoryOpen(false);
    setModelMenuOpen(false);
    setRenamingId(null);
    setPendingImages([]);
    setQuickBatch(0);
    setForkingId(null);
    stickBottomRef.current = true;
    setTab(loadTab(projectCode));
    setMessages([makeWelcome(projectCode)]);
    // 清理旧版本地聊天记录（已迁移到服务端会话表）
    try {
      localStorage.removeItem(chatKeyFor(projectCode));
    } catch {
      // ignore
    }
    void (async () => {
      const list = await listAgentSessions(projectCode ?? '').catch(() => []);
      if (cancelled) return;
      setSessions(list);
      if (list.length > 0) {
        const recs = await listAgentMessages(list[0].id).catch(() => []);
        if (cancelled) return;
        setSessionId(list[0].id);
        setMessages(recordsToUiMessages(recs, projectCode));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectCode]);

  // 打开助手 / 项目切换时刷新模型列表与当前配置（模型与 Key 由后端托管）
  useEffect(() => {
    if (!aiOpen) return;
    let cancelled = false;
    void refreshAgentModels().then((list) => {
      if (cancelled) return;
      setModels(list);
      const next = loadAgentConfig();
      setConfig(next);
      // 欢迎语随模型配置刷新（仍停留在初始欢迎页时）
      setMessages((m) => (m.length === 1 && m[0]?.id === 'welcome' ? [makeWelcome(projectCode)] : m));
    });
    return () => {
      cancelled = true;
    };
  }, [aiOpen, projectCode]);

  // 新消息：仅在用户处于贴底状态时滚动到底部（用户上翻查看历史时不强行拉回）
  useEffect(() => {
    if (!aiOpen || tab !== 'ask' || !stickBottomRef.current) return;
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking, aiOpen, tab]);

  // 打开助手 / 切换项目 / 切回问答页签：恢复上次滚动位置；没有记录或上次在底部则显示最新消息（底部）
  useEffect(() => {
    if (!aiOpen || tab !== 'ask') return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const el = listRef.current;
        if (!el) return;
        const saved = loadScrollMap()[chatKey];
        if (saved && !saved.atBottom && saved.top > 0) {
          el.scrollTop = Math.min(saved.top, Math.max(0, el.scrollHeight - el.clientHeight));
          stickBottomRef.current = false;
        } else {
          el.scrollTop = el.scrollHeight;
          stickBottomRef.current = true;
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [aiOpen, chatKey, tab]);

  /** 用户滚动消息区：记录是否贴底 + 防抖保存滚动位置（收起状态下不记录，避免把 0 覆盖进去） */
  function handleListScroll() {
    if (!aiOpen) return;
    const el = listRef.current;
    if (!el || el.clientHeight === 0) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    stickBottomRef.current = atBottom;
    const top = el.scrollTop;
    if (scrollSaveTimerRef.current) window.clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = window.setTimeout(() => {
      saveScrollPos(chatKey, { top, atBottom });
    }, 180);
  }

  /** 拖动助手左边框调整宽度（持久化到 localStorage，双击恢复默认宽度） */
  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: MouseEvent) => {
      const maxW = Math.min(AI_MAX_WIDTH, Math.max(AI_MIN_WIDTH, window.innerWidth * 0.72));
      const next = Math.max(AI_MIN_WIDTH, Math.min(maxW, startW - (ev.clientX - startX)));
      setWidth(Math.round(next));
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setWidth((w) => {
        try {
          localStorage.setItem(AI_WIDTH_KEY, String(w));
        } catch {
          // ignore
        }
        return w;
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // 页签状态按项目保存（消息本身走服务端会话持久化）
  useEffect(() => {
    saveTab(projectCode, tab);
  }, [tab, projectCode]);

  // 顶栏搜索 / 页面按钮排队的提问：助手打开后自动发送
  useEffect(() => {
    if (!aiOpen || !pendingQuestion || thinking) return;
    consumePendingQuestion();
    void ask(pendingQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOpen, pendingQuestion, thinking]);

  function updateMessage(id: string, patch: Partial<UiMessage>) {
    setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg)));
  }

  function goLink(link: { label: string; to: string }) {
    navigate(link.to);
    toast.success(`已打开：${link.label}`, { description: '助手面板保持打开，可继续追问' });
  }

  async function copyMessage(m: UiMessage) {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
    } catch {
      toast.error('复制失败，请手动选择文本复制');
    }
  }

  function newChat() {
    abortRef.current?.abort();
    stickBottomRef.current = true;
    setSessionId(null);
    setHistoryOpen(false);
    setMessages([makeWelcome(projectCode)]);
    setInput('');
    setPendingImages([]);
    setThinking(false);
  }

  /** 选择图片：压缩后加入待发送附件（最多 MAX_IMAGES 张） */
  async function handlePickImages(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const room = MAX_IMAGES - pendingImages.length;
    if (room <= 0) {
      toast.warning(`最多附带 ${MAX_IMAGES} 张图片`);
      return;
    }
    setUploadingImages(true);
    try {
      const out: AgentMessageAttachment[] = [];
      for (const f of files.slice(0, room)) {
        if (f.size > 10 * 1024 * 1024) {
          toast.warning(`图片 ${f.name} 超过 10MB，已跳过`);
          continue;
        }
        try {
          out.push(await compressImageToDataUrl(f));
        } catch (err) {
          toast.error((err as Error).message || `处理图片 ${f.name} 失败`);
        }
      }
      if (files.length > room) toast.warning(`最多附带 ${MAX_IMAGES} 张图片，超出部分已忽略`);
      if (out.length > 0) setPendingImages((prev) => [...prev, ...out].slice(0, MAX_IMAGES));
    } finally {
      setUploadingImages(false);
    }
  }

  /** 会话分支：复制原会话（全部或到某条消息为止）到新会话并打开 */
  async function forkSession(sourceId: number, upToMessageId?: number) {
    if (forkingId != null) return;
    setForkingId(sourceId);
    try {
      const created = await forkAgentSession(sourceId, upToMessageId ? { upToMessageId } : {});
      setSessions((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setHistoryOpen(false);
      await openSession(created.id);
      toast.success('已创建分支会话', {
        description: upToMessageId ? '已复制到该条消息为止，可在新分支继续追问' : '已复制原会话全部消息，可继续追问',
      });
    } catch (e) {
      toast.error((e as Error).message || '创建分支会话失败');
    } finally {
      setForkingId(null);
    }
  }

  /** 把会话移到列表最前（有新消息后刷新排序） */
  function bumpSession(sid: number) {
    setSessions((prev) => {
      const cur = prev.find((s) => s.id === sid);
      if (!cur) return prev;
      return [cur, ...prev.filter((s) => s.id !== sid)];
    });
  }

  /** 确保当前对话有服务端会话：首次提问时创建，失败返回 null（降级为不保存） */
  async function ensureSession(question: string): Promise<number | null> {
    if (sessionId != null) return sessionId;
    try {
      const s = await createAgentSession(projectCode ?? '', question.trim().slice(0, 18) || '新对话');
      setSessions((prev) => [s, ...prev.filter((x) => x.id !== s.id)]);
      setSessionId(s.id);
      return s.id;
    } catch {
      return null;
    }
  }

  async function openSession(id: number) {
    setHistoryOpen(false);
    abortRef.current?.abort();
    setThinking(false);
    setLoadingHistory(true);
    try {
      const recs = await listAgentMessages(id);
      setSessionId(id);
      setMessages(recordsToUiMessages(recs, projectCode));
      stickBottomRef.current = true;
    } catch (e) {
      toast.error((e as Error).message || '加载会话失败');
    } finally {
      setLoadingHistory(false);
    }
  }

  async function removeSession(id: number, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await deleteAgentSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (sessionId === id) {
        abortRef.current?.abort();
        setThinking(false);
        setSessionId(null);
        setMessages([makeWelcome(projectCode)]);
      }
      toast.success('会话已删除');
    } catch (err) {
      toast.error((err as Error).message || '删除会话失败');
    }
  }

  async function commitRename(id: number) {
    const title = renameText.trim();
    setRenamingId(null);
    if (!title) return;
    try {
      const updated = await renameAgentSession(id, title);
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: updated.title } : s)));
    } catch (err) {
      toast.error((err as Error).message || '重命名失败');
    }
  }

  function pickModel(id: number) {
    const next = selectAgentModel(id);
    setConfig(next);
    setModelMenuOpen(false);
    toast.success(`已切换模型：${next.modelName ?? next.model}`);
  }

  async function ask(text: string, opts: { allowWrite?: boolean; usePendingImages?: boolean } = {}) {
    const imgs = opts.usePendingImages ? pendingImages : [];
    const q = text.trim() || (imgs.length > 0 ? '请结合图片回答' : '');
    if (!q || thinking) return;
    if (q.length > 2000) {
      toast.warning('问题长度不能超过 2000 字');
      return;
    }
    // 1.5 秒内重复提交同一问题忽略（防止双击重复发送、重复计费）
    const now = Date.now();
    const dedupeKey = `${q}#${imgs.length}`;
    if (lastSendRef.current && lastSendRef.current.q === dedupeKey && lastSendRef.current.sid === sessionId && now - lastSendRef.current.at < 1500) {
      return;
    }
    lastSendRef.current = { q: dedupeKey, sid: sessionId, at: now };
    // 写操作二次确认：命中写入意图且本轮未获授权时，先弹确认框，不直接发送给模型
    const wantsWrite = /补全档案|自动填入|整理档案|写入档案|更新档案|修改档案|帮(我)?补(全|充)|补字段|补评审人|保存到档案/.test(q);
    if (wantsWrite && !opts.allowWrite) {
      if (!isAdmin()) {
        toast.error('只有管理员可以授权智能体写入项目档案', { description: '本次提问已保留在输入框，可删掉写入要求后继续询问' });
        setInput(q);
        return;
      }
      setConfirmWrite(q);
      return;
    }
    stickBottomRef.current = true;
    const userMsgId = `u-${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: userMsgId, role: 'user', text: q, attachments: imgs.length ? imgs : undefined, createdAt: Date.now() },
    ]);
    setInput('');
    if (opts.usePendingImages) setPendingImages([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setThinking(true);

    const cfg = loadAgentConfig();
    setConfig(cfg);

    // 确保有服务端会话，并保存用户提问（含图片附件）
    const sid = await ensureSession(q);
    if (sid != null) {
      try {
        const savedUser = await saveAgentMessage(sid, {
          role: 'user',
          content: q,
          attachments: imgs.length ? imgs : undefined,
        });
        if (savedUser?.id) updateMessage(userMsgId, { serverId: savedUser.id });
      } catch {
        // 保存失败不阻塞问答
      }
    }

    // ---------- 未配置大模型：本地检索 + 本地页面跳转 ----------
    if (!isAgentConfigured(cfg)) {
      if (/巡检|缺口|待完善/.test(q)) {
        setTab('inspect');
        setThinking(false);
        return;
      }
      const nav = tryLocalNavigate(q, projectCode);
      if (nav) {
        setMessages((m) => [
          ...m,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: `已为你打开「${nav.label}」页面（主内容区已切换，右侧助手面板保持打开）。配置大模型后我还能结合档案内容回答你的问题，并自动判断该去哪个页面。`,
            mode: 'navigate',
            links: [nav],
            createdAt: Date.now(),
          },
        ]);
        setThinking(false);
        navigate(nav.to);
        toast.success(`已为你打开：${nav.label}`, { description: '助手面板保持打开，可继续追问' });
        return;
      }
      try {
        // 追问（指代词或极短/省略主语的问句）时把上一轮用户问题并入检索词，避免本地检索丢失上下文
        const prevUser = [...messages].reverse().find((m) => m.role === 'user')?.text ?? '';
        const ragQuery = prevUser && (isFollowUpQuestion(q) || needsContext(q)) ? `${prevUser} ${q}` : q;
        const result = await answerQuestionRag(ragQuery, projectCode ?? undefined);
        const localFollowUps = suggestFollowUps({
          question: q,
          answer: result.answer,
          steps: [],
          pageLabel: pageLabelOf(pathname, projectCode),
          projectNames: allProjectNames(),
        });
        setMessages((m) => [
          ...m,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: result.answer,
            bullets: result.bullets,
            citations: result.citations,
            mode: 'local',
            note: result.note,
            followUps: localFollowUps,
            createdAt: Date.now(),
          },
        ]);
        if (sid != null) {
          void saveAgentMessage(sid, {
            role: 'assistant', content: result.answer, citations: result.citations, suggestions: localFollowUps,
          }).then(() => bumpSession(sid)).catch(() => { /* ignore */ });
        }
      } catch (e) {
        const errMsg = (e as Error).message || '本地检索失败';
        setMessages((m) => [
          ...m,
          { id: `a-${Date.now()}`, role: 'assistant', text: '', mode: 'local', error: errMsg, createdAt: Date.now() },
        ]);
        if (sid != null) {
          void saveAgentMessage(sid, { role: 'assistant', content: '', error: errMsg }).catch(() => { /* ignore */ });
        }
      } finally {
        setThinking(false);
      }
      return;
    }

    // ---------- 已配置大模型：真实 function-calling 智能体 ----------
    // 指代词延续 或 极短/省略主语的追问 才注入历史；其他新问题保持独立，避免串味
    const followUp = isFollowUpQuestion(q) || needsContext(q);
    const ctx = followUp
      ? buildAgentContext(messages)
      : { history: [] as Array<{ role: 'user' | 'assistant'; content: string }>, summary: '' };
    // 短句消解：把上一轮议题显式告诉模型（否则"有哪些/怎么对接/继续"容易被当成独立新问题）
    let userText = q;
    if (needsContext(q) && ctx.history.length > 0) {
      const topic = lastUserTopic(ctx.history);
      if (topic && !topic.includes(q)) {
        userText = `${q}\n\n【多轮追问】当前问题省略了主语，承接上一轮议题「${topic}」。请沿用历史对话中的同一主题继续回答，不要切换到其他主题或其它项目。`;
      }
    }

    const assistantId = `a-${Date.now()}`;
    streamTextRef.current = '';
    streamStepsRef.current = [];
    setMessages((m) => [
      ...m,
      { id: assistantId, role: 'assistant', text: '', mode: 'agent', steps: [], streaming: true, createdAt: Date.now() },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    // 流式增量用 rAF 节流刷新，避免每个 token 一次 setState 导致长回答卡顿
    const flushStream = () => {
      rafRef.current = null;
      const text = streamTextRef.current;
      setMessages((m) => m.map((msg) => (msg.id === assistantId ? { ...msg, text } : msg)));
    };

    try {
      const result = await runAgent({
        config: cfg,
        history: ctx.history,
        contextSummary: ctx.summary,
        userText,
        userAttachments: imgs.length ? imgs.map((a) => a.url) : undefined,
        projectCode: projectCode ?? '',
        context: {
          currentProjectCode: projectCode,
          currentPath: pathname,
          navigate: (to: string) => navigate(to),
          autoNavigate: cfg.autoNavigate,
          allowWrite: opts.allowWrite === true && isAdmin(),
        },
        signal: controller.signal,
        onEvent: (e) => {
          if (e.type === 'assistant_delta') {
            streamTextRef.current += e.text;
            if (typeof requestAnimationFrame === 'function') {
              if (rafRef.current == null) rafRef.current = requestAnimationFrame(flushStream);
            } else {
              flushStream();
            }
            return;
          }
          if (e.type === 'tool_start' || e.type === 'tool_end') {
            const list = streamStepsRef.current;
            const i = list.findIndex((s) => s.id === e.step.id);
            if (i >= 0) list[i] = { ...e.step };
            else list.push({ ...e.step });
            setMessages((m) =>
              m.map((msg) => {
                if (msg.id !== assistantId) return msg;
                return { ...msg, steps: list.map((s) => ({ ...s })) };
              }),
            );
          }
        },
      });
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      // 推荐追问：优先用模型标记块（【推荐追问】…），没有则用规则兜底；正文剥离标记块
      const rawText = result.text || streamTextRef.current;
      const modelFollowUps = parseFollowUps(rawText);
      const cleanText = stripFollowUpBlock(rawText);
      const finalFollowUps = modelFollowUps.length > 0
        ? modelFollowUps
        : suggestFollowUps({
          question: q,
          answer: cleanText,
          steps: result.steps,
          pageLabel: pageLabelOf(pathname, projectCode),
          projectNames: allProjectNames(),
        });
      updateMessage(assistantId, {
        text: cleanText,
        steps: result.steps.map((s) => ({ ...s })),
        links: result.links,
        sourceRefs: result.sources,
        streaming: false,
        followUps: finalFollowUps,
        usage: result.usage,
      });
      if (sid != null) {
        void saveAgentMessage(sid, {
          role: 'assistant',
          content: cleanText,
          steps: result.steps,
          links: result.links,
          sourceRefs: result.sources,
          suggestions: finalFollowUps,
          usage: result.usage as unknown as Record<string, unknown>,
        }).then((saved) => {
          if (saved?.id) updateMessage(assistantId, { serverId: saved.id });
          bumpSession(sid);
        }).catch(() => { /* ignore */ });
      }
      const navigated = result.steps.some((s) => s.name === 'open_page' && s.status === 'done' && s.link);
      if (navigated && cfg.autoNavigate) {
        const last = result.links[result.links.length - 1];
        toast.success(`已切换到：${last?.label ?? '目标页面'}`, { description: '主内容区已跳转，助手面板保持打开可继续追问' });
      }
    } catch (e) {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const err = e as Error;
      const partial = stripFollowUpBlock(streamTextRef.current || '');
      if (err.name === 'AbortError') {
        const stoppedText = partial || '已停止。';
        setMessages((m) =>
          m.map((msg) => (msg.id === assistantId ? { ...msg, text: stoppedText, steps: msg.steps, streaming: false } : msg)),
        );
        // 停止生成也保存已收到的部分，刷新/切会话不丢
        if (sid != null) {
          void saveAgentMessage(sid, {
            role: 'assistant',
            content: partial || '（已手动停止生成）',
            steps: streamStepsRef.current,
            error: '已停止生成',
          }).then(() => bumpSession(sid)).catch(() => { /* ignore */ });
        }
      } else {
        const errMsg = err.message || '调用模型失败';
        updateMessage(assistantId, { text: partial, error: errMsg, streaming: false });
        if (sid != null) {
          void saveAgentMessage(sid, {
            role: 'assistant',
            content: partial,
            steps: streamStepsRef.current,
            error: errMsg,
          }).then(() => bumpSession(sid)).catch(() => { /* ignore */ });
        }
      }
    } finally {
      abortRef.current = null;
      setThinking(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // 收起时保持组件挂载（仅用 hidden 隐藏），这样正在进行的回答不会被中断，再次展开可看到完整结果

  const waitingLast = thinking && messages[messages.length - 1]?.role === 'user';
  const isFreshChat = messages.length === 1 && messages[0]?.id === 'welcome';

  return (
    <>
      <aside
        className={cn('relative flex h-full shrink-0 flex-col overflow-hidden border-l bg-card', !aiOpen && 'hidden')}
        style={{ width }}
      >
        {/* 左边框拖动调宽（双击恢复默认） */}
        <div
          onMouseDown={startResize}
          onDoubleClick={() => {
            setWidth(AI_DEFAULT_WIDTH);
            try {
              localStorage.setItem(AI_WIDTH_KEY, String(AI_DEFAULT_WIDTH));
            } catch {
              // ignore
            }
          }}
          title="拖动调整助手宽度（双击恢复默认）"
          className="group absolute inset-y-0 left-0 z-20 w-2 cursor-col-resize"
        >
          <div className="mx-auto h-full w-[3px] bg-transparent transition-colors group-hover:bg-primary/50 group-active:bg-primary" />
        </div>
        {/* 头部 */}
        <header className="shrink-0 border-b px-4 pb-2.5 pt-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[14px] font-semibold tracking-tight">知识助手</span>
                <Badge variant={configured ? 'default' : 'outline'} className="px-1.5 py-0 text-[10px]">
                  {configured ? '智能体' : '本地模式'}
                </Badge>
              </div>
              {configured ? (
                <div className="relative mt-0.5">
                  <button
                    onClick={() => enabledModels.length > 1 && setModelMenuOpen((v) => !v)}
                    disabled={enabledModels.length <= 1}
                    title={enabledModels.length > 1 ? '点击切换模型' : '当前模型（由管理员在智能体设置中维护）'}
                    className="inline-flex max-w-full items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:cursor-default disabled:hover:text-muted-foreground"
                  >
                    <span className="truncate">
                      {PROVIDERS[config.provider]?.label ?? config.provider} · {config.modelName ?? config.model}
                    </span>
                    {enabledModels.length > 1 && (
                      <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform', modelMenuOpen && 'rotate-180')} />
                    )}
                  </button>
                  {modelMenuOpen && enabledModels.length > 1 && (
                    <div className="absolute left-0 top-full z-30 mt-1 w-60 overflow-hidden rounded-lg border bg-card p-1 shadow-lg">
                      <div className="px-2 py-1 text-[10px] text-muted-foreground">选择模型（仅显示已启用）</div>
                      {enabledModels.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => pickModel(m.id)}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-muted',
                            m.id === config.modelId ? 'text-primary' : 'text-foreground',
                          )}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {m.name || m.model}
                            <span className="ml-1 text-[10px] text-muted-foreground">{m.model}</span>
                          </span>
                          {m.id === config.modelId && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="truncate text-[11px] text-muted-foreground">本地检索 · 页面直达</div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                onClick={() => setHistoryOpen((v) => !v)}
                title="历史会话"
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-muted hover:text-foreground',
                  historyOpen ? 'bg-muted text-foreground' : 'text-muted-foreground',
                )}
              >
                <History className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={newChat}
                title="新对话（新建会话，历史记录保留在服务端）"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setAiOpen(false)}
                title="收起助手"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 页面上下文：助手一直知道你在看什么 */}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex min-w-0 items-center gap-1">
              <Globe className="h-3 w-3 shrink-0 text-primary" />
              <span className="truncate">
                {projectName ? `${projectName} · ` : ''}
                {pageLabel}
              </span>
            </span>
            {embeddingInfo.configured && (
              <span className="inline-flex items-center gap-1" title={`向量 RAG 已启用：${embeddingInfo.label}`}>
                <Database className="h-3 w-3 text-primary" />
                向量 RAG
              </span>
            )}
            {configured && (
              <span className="ml-auto inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {config.autoNavigate ? '可自动跳转' : '仅给链接'}
              </span>
            )}
          </div>

          {/* 页签 */}
          <div className="mt-2 flex gap-1 rounded-md bg-muted p-1">
            <button
              onClick={() => setTab('ask')}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-sm py-1.5 text-xs font-medium transition-colors',
                tab === 'ask' ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <MessageCircleQuestion className="h-3.5 w-3.5" /> 知识问答
            </button>
            <button
              onClick={() => setTab('inspect')}
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-sm py-1.5 text-xs font-medium transition-colors',
                tab === 'inspect' ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ScanSearch className="h-3.5 w-3.5" /> 档案巡检
              {findings.length > 0 && (
                <span className="rounded-full bg-warning/15 px-1.5 text-[10px] text-warning">{findings.length}</span>
              )}
            </button>
          </div>
        </header>

        {tab === 'ask' ? (
          <>
            {/* 历史会话面板：服务端会话列表，支持切换 / 重命名 / 删除 / 新建 */}
            {historyOpen && (
              <div className="flex max-h-[55%] min-h-0 shrink-0 flex-col border-b bg-muted/20">
                <div className="flex shrink-0 items-center justify-between px-4 py-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <History className="h-3 w-3" /> 历史会话（{sessions.length}）
                  </span>
                  <button
                    onClick={newChat}
                    className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    <Plus className="h-3 w-3" /> 新对话
                  </button>
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2 pb-2">
                  {loadingHistory && (
                    <div className="flex items-center gap-1.5 px-2 py-2 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> 正在加载会话…
                    </div>
                  )}
                  {!loadingHistory && sessions.length === 0 && (
                    <div className="rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
                      当前项目还没有历史会话，直接提问即可自动创建。
                    </div>
                  )}
                  {sessions.map((s) => {
                    const active = s.id === sessionId;
                    const editing = renamingId === s.id;
                    return (
                      <div
                        key={s.id}
                        onClick={() => { if (!editing) void openSession(s.id); }}
                        className={cn(
                          'group flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-[12px] transition-colors',
                          active ? 'bg-primary/10 text-primary' : 'text-foreground/85 hover:bg-muted',
                        )}
                      >
                        {editing ? (
                          <input
                            autoFocus
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={() => void commitRename(s.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') { e.preventDefault(); void commitRename(s.id); }
                              if (e.key === 'Escape') { e.preventDefault(); setRenamingId(null); }
                            }}
                            className="h-6 min-w-0 flex-1 rounded border border-input bg-card px-1.5 text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                        ) : (
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              {s.parentSessionId ? (
                                <GitBranch className="h-2.5 w-2.5 shrink-0 text-primary/70" />
                              ) : null}
                              <span className="truncate">{s.title || '未命名会话'}</span>
                              {s.parentSessionId ? (
                                <span className="shrink-0 rounded bg-primary/10 px-1 text-[9px] text-primary">分支</span>
                              ) : null}
                            </div>
                            {s.updateTime && <div className="truncate text-[10px] text-muted-foreground">{s.updateTime}</div>}
                          </div>
                        )}
                        {!editing && (
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingId(s.id);
                                setRenameText(s.title || '');
                              }}
                              title="重命名会话"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-card hover:text-foreground group-hover:opacity-100"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void forkSession(s.id);
                              }}
                              disabled={forkingId === s.id}
                              title="分支此会话（复制全部消息到新会话）"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-card hover:text-primary group-hover:opacity-100 disabled:opacity-60"
                            >
                              {forkingId === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitBranch className="h-3 w-3" />}
                            </button>
                            <button
                              onClick={(e) => void removeSession(s.id, e)}
                              title="删除会话"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-card hover:text-destructive group-hover:opacity-100"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 消息区 */}
            <div
              ref={listRef}
              onScroll={handleListScroll}
              className={cn('min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4', historyOpen && 'hidden')}
            >
              {messages.map((m) => {
                const waiting = m.role === 'assistant' && !m.text && !m.error && thinking;
                // 流式输出中也实时拆分，过程句不混入正文（避免"我需要查询…"直接显示在答案里）
                // 同时隐藏推荐追问标记块（【推荐追问】…），避免标记文本出现在正文
                const parts = m.role === 'assistant'
                  ? splitAssistantText(stripFollowUpBlock(m.text))
                  : { thinking: '', answer: m.text };
                // 引用归因：把回答里命中的「文件:行号」渲染成可点击的源码链接
                const linkedAnswer = m.role === 'assistant' && m.sourceRefs && m.sourceRefs.length > 0
                  ? linkifySourceRefs(parts.answer, m.sourceRefs, projectCode)
                  : parts.answer;
                return (
                  <div key={m.id} className={cn('flex gap-2.5', m.role === 'user' && 'flex-row-reverse')}>
                    <div
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                        m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary',
                      )}
                    >
                      {m.role === 'user' ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                    </div>
                    <div className={cn('min-w-0 flex-1', m.role === 'user' && 'flex flex-col items-end')}>
                      {/* 推理过程：放在答案上方，与正式回答明显区分 */}
                      {m.role === 'assistant' && parts.thinking && (
                        <div className="mb-2 rounded-lg border border-dashed border-muted-foreground/30 bg-muted/60 px-3 py-2.5">
                          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-muted-foreground">
                            <Sparkles className="h-3 w-3" /> 模型思考过程
                          </div>
                          <span className="whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground/90">{parts.thinking}</span>
                        </div>
                      )}

                      {/* 工具调用：默认收起，放在答案上方 */}
                      {m.role === 'assistant' && m.steps && m.steps.length > 0 && (() => {
                        const expanded = expandedSteps[m.id] ?? false;
                        const running = m.steps.find((s) => s.status === 'running');
                        const failed = m.steps.filter((s) => s.status === 'error').length;
                        return (
                          <div className="mb-2 w-full overflow-hidden rounded-xl border bg-card">
                            <button
                              onClick={() => setExpandedSteps((prev) => ({ ...prev, [m.id]: !expanded }))}
                              className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted/40"
                              title={expanded ? '收起工具调用详情' : '展开工具调用详情'}
                            >
                              <Wrench className="h-3.5 w-3.5 shrink-0 text-primary" />
                              <span className="shrink-0 font-medium text-foreground">
                                {expanded ? '收起' : '展开'}工具调用（{m.steps.length} 步 · 上限 12 轮）
                              </span>
                              {!expanded && (
                                <span className="min-w-0 flex-1 truncate">
                                  {running ? `正在${TOOL_LABELS[running.name] ?? running.name}…` : failed > 0 ? `${failed} 步失败` : '已基于档案与工具结果回答'}
                                </span>
                              )}
                              <ChevronDown className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                            </button>
                            {expanded && (
                              <div className="space-y-1.5 border-t p-2.5">
                                {m.steps.map((s) => (
                                  <div key={s.id} className="flex items-start gap-2 text-[11px]">
                                    {s.status === 'running' ? (
                                      <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                                    ) : s.status === 'done' ? (
                                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                    ) : (
                                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span className="shrink-0 font-medium">{TOOL_LABELS[s.name] ?? s.name}</span>
                                        {s.link && (
                                          <button
                                            onClick={() => goLink(s.link!)}
                                            className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                                          >
                                            <MapPin className="h-2.5 w-2.5" /> 打开
                                          </button>
                                        )}
                                      </div>
                                      <div className="mt-0.5 break-words leading-5 text-muted-foreground">
                                        {s.summary ?? '执行中…'}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {(m.text || (m.attachments && m.attachments.length > 0)) && (
                        <div
                          className={cn(
                            'group inline-block max-w-full rounded-xl px-3.5 py-2.5 text-left',
                            m.role === 'user'
                              ? 'bg-primary text-[13px] leading-6 text-primary-foreground'
                              : 'border bg-muted/30 text-foreground',
                          )}
                        >
                          {m.role === 'user' ? (
                            <span className="flex flex-col gap-2">
                              {m.attachments && m.attachments.length > 0 && (
                                <span className="flex flex-wrap gap-1.5">
                                  {m.attachments.map((att, i) => (
                                    <img
                                      key={`${att.name ?? 'img'}-${i}`}
                                      src={att.url}
                                      alt={att.name ?? `图片 ${i + 1}`}
                                      title={att.name ?? `图片 ${i + 1}`}
                                      className="h-20 w-20 rounded-lg border border-primary-foreground/25 object-cover"
                                    />
                                  ))}
                                </span>
                              )}
                              {m.text && (
                                <span className="inline-flex items-center gap-2">
                                  <span className="whitespace-pre-wrap">{m.text}</span>
                                  <button
                                    onClick={(e) => { e.stopPropagation(); void copyMessage(m); }}
                                    title={copiedId === m.id ? '已复制' : '复制问题'}
                                    className="opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100"
                                  >
                                    {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  </button>
                                </span>
                              )}
                            </span>
                          ) : (
                            <>
                              {parts.answer && <MarkdownLite text={linkedAnswer} />}
                              {m.streaming && <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-primary/70 align-middle" />}
                            </>
                          )}
                        </div>
                      )}


                      {waiting && (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {m.steps && m.steps.some((s) => s.status === 'running') ? '正在调用工具…' : '正在思考…'}
                        </div>
                      )}

                      {m.bullets && m.bullets.length > 0 && (
                        <ul className="mt-2 w-full space-y-1.5 rounded-xl border bg-card p-3">
                          {m.bullets.map((b, i) => (
                            <li key={i} className="flex items-start gap-1.5 text-xs leading-relaxed">
                              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" /> {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* 落地页链接：多轮工具可能返回同一链接，去重后最多显示 4 个 */}
                      {m.links && m.links.length > 0 && (() => {
                        const uniqueLinks = Array.from(new Map(m.links.map((l) => [`${l.to}|${l.label}`, l])).values()).slice(0, 4);
                        return (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {uniqueLinks.map((l) => (
                              <button
                                key={l.to + l.label}
                                onClick={() => goLink(l)}
                                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                              >
                                <MapPin className="h-2.5 w-2.5" /> {l.label}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </button>
                            ))}
                          </div>
                        );
                      })()}

                      {m.citations && m.citations.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-muted-foreground">出处：</span>
                          {m.citations.map((c) => (
                            <button
                              key={c.key}
                              onClick={() => goLink({ label: c.label, to: c.route })}
                              className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-1 text-[11px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                              title={`打开：${c.label}`}
                            >
                              <span className="text-[10px] text-muted-foreground">{KNOWLEDGE_TYPE_META[c.type].label}</span>
                              <span className="max-w-[160px] truncate">{c.label}</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* 源码出处（引用归因）：点开直达源码线索页对应文件与行号并高亮 */}
                      {m.role === 'assistant' && m.sourceRefs && m.sourceRefs.length > 0 && !m.streaming && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                            <FileCode2 className="h-2.5 w-2.5" /> 源码出处
                          </span>
                          {m.sourceRefs.map((ref, i) => {
                            const to = ref.route ?? buildSourceRoute(ref.projectCode ?? projectCode, { file: ref.file, line: ref.line });
                            const label = sourceRefLabel(ref);
                            return (
                              <button
                                key={`${ref.file}:${ref.line ?? ''}:${i}`}
                                onClick={() => goLink({ label, to })}
                                title={ref.snippet ? `${label}\n${ref.snippet}` : `打开源码线索：${label}`}
                                className="inline-flex max-w-full items-center gap-1 rounded-md border bg-card px-2 py-0.5 font-mono text-[10.5px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                              >
                                <FileCode2 className="h-3 w-3 shrink-0" />
                                <span className="max-w-[220px] truncate">{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* 推荐追问：无底色、轻边框，回答结束后点击直接发送 */}
                      {m.role === 'assistant' && m.followUps && m.followUps.length > 0 && !m.streaming && !m.error && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                            <Sparkles className="h-2.5 w-2.5" /> 推荐追问
                          </span>
                          {m.followUps.map((s) => (
                            <button
                              key={s}
                              onClick={() => ask(s)}
                              disabled={thinking}
                              className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/[0.03] px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/10 disabled:opacity-50"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* 错误提示 */}
                      {m.error && (
                        <div className="mt-2 w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                          <div className="font-medium">调用失败</div>
                          <div className="mt-1 whitespace-pre-wrap">{m.error}</div>
                          <div className="mt-2 text-[11px]">
                            模型配置由管理员在「系统维护 → 智能体设置」中统一维护，请联系管理员检查。
                          </div>
                        </div>
                      )}

                      {/* 消息操作 */}
                      {m.role === 'assistant' && m.text && !waiting && !m.streaming && (
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <button
                            onClick={() => copyMessage(m)}
                            className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                          >
                            {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            {copiedId === m.id ? '已复制' : '复制'}
                          </button>
                          {sessionId != null && (
                            <button
                              onClick={() => void forkSession(sessionId, m.serverId)}
                              disabled={forkingId === sessionId}
                              title={m.serverId ? '从此消息分支：把到这条消息为止的对话复制到新会话' : '分支当前会话'}
                              className="inline-flex items-center gap-1 transition-colors hover:text-foreground disabled:opacity-50"
                            >
                              {forkingId === sessionId ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitBranch className="h-3 w-3" />}
                              从此分支
                            </button>
                          )}
                          {m.mode === 'local' && <span>{m.note ?? '本地检索模式'}</span>}
                          {m.mode === 'agent' && <span>智能体回答 · 基于档案与工具结果</span>}
                          {m.usage && (m.usage.totalTokens || m.usage.durationMs) ? (
                            <span
                              className="ml-auto inline-flex items-center gap-1"
                              title={`输入 ${m.usage.promptTokens ?? 0} tokens · 输出 ${m.usage.completionTokens ?? 0} tokens${m.usage.model ? ` · 模型 ${m.usage.model}` : ''}`}
                            >
                              {m.usage.durationMs ? `${(m.usage.durationMs / 1000).toFixed(1)}s` : ''}
                              {m.usage.durationMs && m.usage.totalTokens ? ' · ' : ''}
                              {m.usage.totalTokens ? `${m.usage.totalTokens} tokens` : ''}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* 新对话时的示例问题（只在欢迎语下方展示，不常驻占位） */}
              {isFreshChat && (
                <div className="pl-[38px]">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Sparkles className="h-3 w-3 text-primary" /> 你可以这样问
                    <button
                      type="button"
                      onClick={() => setQuickBatch((b) => b + 1)}
                      disabled={quickPool.length <= 4 || thinking}
                      title={quickPool.length <= 4 ? '当前项目可生成的示例问题不足 4 条' : '换一批示例问题'}
                      className="ml-auto inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[10.5px] font-normal text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40"
                    >
                      <Shuffle className="h-3 w-3" /> 换一批
                    </button>
                  </div>
                  <div className="grid gap-1.5">
                    {quickQuestions.map((q) => (
                      <button
                        key={q}
                        onClick={() => ask(q)}
                        disabled={thinking}
                        className="group flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left text-[12px] leading-5 text-foreground/85 transition-all hover:-translate-y-px hover:border-primary/40 hover:bg-primary/[0.04] hover:text-primary disabled:opacity-50"
                      >
                        <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                        <span className="min-w-0 flex-1">{q}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 本地模式检索中的占位 */}
              {waitingLast && (
                <div className="flex gap-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Bot className="h-3.5 w-3.5" />
                  </div>
                  <div className="rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                    正在检索追溯库并核对出处…
                  </div>
                </div>
              )}
            </div>

            {/* 输入区 */}
            <form
              className="flex shrink-0 flex-col gap-2 border-t px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!thinking && !uploadingImages) void ask(input, { usePendingImages: true });
              }}
            >
              {/* 待发送图片预览 */}
              {(pendingImages.length > 0 || uploadingImages) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {pendingImages.map((att, i) => (
                    <div key={`${att.name ?? 'img'}-${i}`} className="relative">
                      <img
                        src={att.url}
                        alt={att.name ?? `图片 ${i + 1}`}
                        title={att.name ?? `图片 ${i + 1}`}
                        className="h-14 w-14 rounded-lg border object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPendingImages((prev) => prev.filter((_, idx) => idx !== i))}
                        title="移除图片"
                        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm transition-colors hover:text-destructive"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                  {uploadingImages && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> 正在处理图片…
                    </span>
                  )}
                  <span className="ml-auto text-[10px] text-muted-foreground">已附带 {pendingImages.length}/{MAX_IMAGES} 张</span>
                </div>
              )}
              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handlePickImages(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={thinking || uploadingImages || pendingImages.length >= MAX_IMAGES}
                  title={`添加图片（最多 ${MAX_IMAGES} 张，支持截图/照片）`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-input bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ImagePlus className="h-4 w-4" />
                </button>
                <textarea
                  ref={textareaRef}
                  value={input}
                  rows={1}
                  onChange={(e) => {
                    setInput(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (!thinking && !uploadingImages) void ask(input, { usePendingImages: true });
                    }
                  }}
                  placeholder="问业务、接口或变更…（可附带图片）"
                  title="Enter 发送，Shift+Enter 换行"
                  className="max-h-[120px] min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-6 shadow-soft placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                />
                {thinking && configured ? (
                  <Button type="button" size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={stop} title="停止">
                    <Square className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    disabled={(!input.trim() && pendingImages.length === 0) || thinking || uploadingImages}
                    title="发送"
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </form>
          </>
        ) : (
          /* 巡检页签 */
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">
                  档案巡检{projectName ? ` · ${projectName}` : ''} · 发现 {findings.length} 项待完善
                </span><br />
                基于档案数据做确定性规则校验（不依赖大模型）：接口无变更记录、变更缺评审人、字段字典覆盖不足等。点"去处理"直达对应档案（助手面板保持打开）。
              </div>
            </div>
            {findings.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                当前项目档案没有发现明显缺口。
              </div>
            ) : (
              <div className="space-y-2.5">
                {findings.map((f) => (
                  <div key={f.id} className="rounded-lg border bg-card p-3.5">
                    <div className="flex items-start gap-2.5">
                      {f.level === 'warn' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium leading-relaxed">{f.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{f.detail}</p>
                        {f.route && (
                          <button
                            onClick={() => goLink({ label: f.title, to: f.route! })}
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                          >
                            去处理 <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 rounded-lg border border-dashed p-3 text-[11px] leading-relaxed text-muted-foreground">
              接入智能体后：直接问"巡检一下档案缺口"，模型会调用巡检工具汇总问题并给出处理建议，再按你的确认逐个带你跳转处理。
            </div>
          </div>
        )}

      </aside>

      {/* 写入档案二次确认：模型不能自行修改项目资料 */}
      <Dialog open={!!confirmWrite} onOpenChange={(v) => !v && setConfirmWrite(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" /> 确认授权写入项目档案
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              本次提问包含档案写入意图。同意后，本轮允许智能体调用写入工具，可能更新当前项目的项目描述、架构、依赖、启动步骤、术语、架构决策、业务链路与运维手册，结果会保存到服务端数据库并同步。
              写入只作用于当前项目（{projectName ?? projectCode ?? '当前项目'}）。
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 rounded-md border bg-muted/40 p-2.5 text-[12px] leading-relaxed">
            <span className="text-muted-foreground">待发送：</span>{confirmWrite}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => { setInput(confirmWrite ?? ''); setConfirmWrite(null); }}>取消（放回输入框）</Button>
            <Button size="sm" onClick={() => { const q = confirmWrite ?? ''; setConfirmWrite(null); void ask(q, { allowWrite: true, usePendingImages: true }); }}>确认允许本轮写入</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
