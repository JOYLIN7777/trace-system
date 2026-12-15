import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Sparkles, Send, Bot, User, AlertTriangle, Info, ShieldCheck, ArrowRight,
  MessageCircleQuestion, ScanSearch, Settings2, Square, Loader2, CheckCircle2,
  XCircle, MapPin, Wrench, KeyRound, MessageSquarePlus, Copy, Check,
  Globe, GripHorizontal, X, Database,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/ui';
import {
  runInspection, KNOWLEDGE_TYPE_META, knowledgeStats,
  type AnswerCitation,
} from '@/lib/knowledge';
import { answerQuestionRag, describeEmbeddingSource } from '@/lib/rag';
import {
  loadAgentConfig, isAgentConfigured, runAgent, PROVIDERS, TOOL_LABELS,
  type AgentConfig, type ToolStep,
} from '@/lib/agent';
import { AGENT_PAGES } from '@/lib/agentTools';
import { DEFAULT_PROJECT_CODE, getAllProjects, getProject } from '@/lib/project';
import { AgentSettingsDialog } from '@/components/features/AgentSettingsDialog';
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
}

const CHAT_KEY = 'trace-ai-chat-v1';
const WIN_KEY = 'trace-ai-window';
const MIN_W = 380;
const MAX_W = 760;
const MIN_H = 420;
const MAX_H = 900;

interface StoredChat {
  messages: UiMessage[];
  tab: 'ask' | 'inspect';
}

interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 对话记录按项目分桶：项目内用 trace-ai-chat-v1:<projectCode>，项目列表页用 trace-ai-chat-v1:global */
function chatKeyFor(code: string | null): string {
  return `${CHAT_KEY}:${code ?? 'global'}`;
}

function loadChat(key: string): StoredChat {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { messages: [], tab: 'ask' };
    const d = JSON.parse(raw) as Partial<StoredChat>;
    return {
      messages: Array.isArray(d.messages) ? d.messages.slice(-40) : [],
      tab: d.tab === 'inspect' ? 'inspect' : 'ask',
    };
  } catch {
    return { messages: [], tab: 'ask' };
  }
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
      ? `我是项目知识助手，已接入 ${PROVIDERS[cfg.provider].label}（${cfg.model}）。\n\n可以调用工具查档案、读接口/变更/运维手册，也能直接把你带到目标页面。对话记录按项目分别保存，切换项目会自动切到该项目的记录。\n\n直接问，或点下面的示例问题。`
      : `我是项目知识助手，已索引${pname ? `「${pname}」` : '全部项目'}的 ${total} 条追溯档案（接口/变更/业务链路/术语/架构决策/运维/前端页面/字段）。\n\n当前是**本地检索模式**：回答抽取自档案原文并附出处，也支持说"打开 XX 页面"直接跳转。对话记录按项目分别保存。\n\n点右上角齿轮接入大模型后，可升级为会调用工具的智能体。`,
  };
}

/** 把窗口坐标限制在当前视口内，避免拖出屏幕后找不回来 */
function clampPos(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const maxX = Math.max(8, vw - w - 8);
  const maxY = Math.max(8, vh - h - 8);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(8, y), maxY),
  };
}

/** 初始窗口：默认停在右上角（不挡左侧导航），支持记忆上次位置与大小 */
function loadWindow(): WinRect {
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  let w = Math.min(460, Math.max(300, vw - 16));
  let h = Math.min(680, Math.max(MIN_H, vh - 48));
  let x = vw - w - 24;
  let y = 24;
  try {
    const raw = localStorage.getItem(WIN_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<WinRect>;
      const nw = Number(d.w);
      const nh = Number(d.h);
      if (Number.isFinite(nw)) w = Math.min(MAX_W, Math.max(Math.min(MIN_W, vw - 16), nw));
      if (Number.isFinite(nh)) h = Math.min(MAX_H, Math.max(MIN_H, nh));
      if (Number.isFinite(Number(d.x))) x = Number(d.x);
      if (Number.isFinite(Number(d.y))) y = Number(d.y);
    }
  } catch {
    // 忽略损坏的本地记录
  }
  const p = clampPos(x, y, w, h);
  return { x: p.x, y: p.y, w, h };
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
];

function pageLabelOf(pathname: string, code: string | null): string {
  if (!code) return '项目列表';
  const base = `/projects/${code}`;
  const sub = pathname.slice(base.length);
  return PAGE_LABELS.find((p) => sub === p.suffix || sub.startsWith(`${p.suffix}/`))?.label ?? '项目概览';
}

/** 根据当前所在页面给出更贴切的示例问题（不绑定具体项目，通用） */
function quickQuestionsFor(pageLabel: string, projectName: string | null): string[] {
  const p = projectName ? `「${projectName}」` : '这个项目';
  switch (pageLabel) {
    case '接口档案':
      return ['当前页面的接口谁改过？', '这些接口关联哪些业务链路？', '打开最近一次变更'];
    case '变更记录':
      return ['这条变更为什么改？', '它影响了哪些接口？', '打开运维手册'];
    case '业务链路':
      return ['这条链路经过哪些接口？', '最近一次变更是什么？', '打开接口档案'];
    case '运维手册':
      return ['回滚怎么做？', '生产发布流程是什么？', '巡检一下档案缺口'];
    case '系统架构':
      return [`${p}分几层？`, '有哪些核心模块？', '打开业务链路'];
    case '术语表':
      return ['这个术语在哪些接口出现？', '打开 8 步导读'];
    case '本地启动':
      return ['本地怎么跑起来？', '依赖和账号有哪些？'];
    case '8步导读':
      return ['这个项目怎么上手？', '先看哪几块？'];
    default:
      return [`${p}是做什么的？`, '核心业务链路怎么跑？', '最近改了什么？', '有哪些接口？', '巡检一下档案缺口'];
  }
}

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
 * 知识助手：可拖拽移动的浮动窗口（fixed 定位，不挤压页面布局）。
 * - 按住窗口顶部任意空白处可拖到屏幕任意位置，右下角手柄可调宽高；位置与大小记忆在 localStorage
 * - 跳转页面时窗口保持打开，可一边看页面一边追问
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
  const projectName = projectCode ? getProject(projectCode)?.projectName ?? projectCode : null;
  const pageLabel = pageLabelOf(pathname, projectCode);
  const quickQuestions = useMemo(() => quickQuestionsFor(pageLabel, projectName), [pageLabel, projectName]);
  const chatKey = chatKeyFor(projectCode);

  const [tab, setTab] = useState<'ask' | 'inspect'>(() => loadChat(chatKey).tab);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(() => {
    const c = loadChat(chatKey);
    return c.messages.length > 0 ? c.messages : [makeWelcome(projectCode)];
  });
  const [config, setConfig] = useState<AgentConfig>(() => loadAgentConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [win, setWin] = useState<WinRect>(loadWindow);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** 当前 messages 属于哪个项目的存储 key（用于切换项目时加载对应记录、避免把旧记录写到新项目） */
  const loadedKeyRef = useRef(chatKey);

  const configured = isAgentConfigured(config);
  const embeddingInfo = describeEmbeddingSource();

  // 知识索引按当前项目统计；对话推进后重新计算（智能体可能写入了档案）
  const stats = useMemo(
    () => knowledgeStats(projectCode ?? undefined),
    [projectCode, messages.length, aiOpen],
  );
  const findings = useMemo(
    () => runInspection(projectCode ?? undefined),
    [projectCode, tab, messages.length, aiOpen],
  );

  // 切换项目：中止当前回答，加载该项目的对话记录（没有记录则显示该项目的欢迎语）
  useEffect(() => {
    if (loadedKeyRef.current === chatKey) return;
    loadedKeyRef.current = chatKey;
    abortRef.current?.abort();
    setThinking(false);
    const c = loadChat(chatKey);
    setTab(c.tab);
    setMessages(c.messages.length > 0 ? c.messages : [makeWelcome(projectCode)]);
  }, [chatKey, projectCode]);

  // 新消息滚动到底部
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  // 持久化对话（按项目分桶；切换项目的首帧不写入，避免把上一个项目的记录写进新项目）
  useEffect(() => {
    if (loadedKeyRef.current !== chatKey) return;
    try {
      const trimmed = messages.slice(-40).map((m) => ({ ...m, text: m.text.slice(0, 6000) }));
      localStorage.setItem(chatKey, JSON.stringify({ messages: trimmed, tab }));
    } catch {
      // 存储不可用时忽略
    }
  }, [messages, tab, chatKey]);

  // 持久化窗口位置与大小（拖动结束后防抖写入）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(WIN_KEY, JSON.stringify(win));
      } catch {
        // ignore
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [win]);

  // 视口变化时把窗口拉回可见区域
  useEffect(() => {
    const onResize = () => {
      setWin((cur) => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const maxW = Math.max(300, vw - 16);
        const w = Math.min(cur.w, maxW);
        const h = Math.min(cur.h, Math.max(320, vh - 16));
        const p = clampPos(cur.x, cur.y, w, h);
        return { ...cur, w, h, x: p.x, y: p.y };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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
    toast.success(`已打开：${link.label}`, { description: '助手窗口保持打开，可继续追问' });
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
    setMessages([makeWelcome(projectCode)]);
    setInput('');
    setThinking(false);
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || thinking) return;
    setMessages((m) => [...m, { id: `u-${Date.now()}`, role: 'user', text: q, createdAt: Date.now() }]);
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setThinking(true);

    const cfg = loadAgentConfig();
    setConfig(cfg);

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
            text: `已为你打开「${nav.label}」页面（主内容区已切换，助手窗口保持打开）。配置大模型后我还能结合档案内容回答你的问题，并自动判断该去哪个页面。`,
            mode: 'navigate',
            links: [nav],
            createdAt: Date.now(),
          },
        ]);
        setThinking(false);
        navigate(nav.to);
        toast.success(`已为你打开：${nav.label}`, { description: '助手窗口保持打开，可继续追问' });
        return;
      }
      try {
        const result = await answerQuestionRag(q, projectCode ?? undefined);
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
            createdAt: Date.now(),
          },
        ]);
      } catch (e) {
        setMessages((m) => [
          ...m,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: '',
            mode: 'local',
            error: (e as Error).message || '本地检索失败',
            createdAt: Date.now(),
          },
        ]);
      } finally {
        setThinking(false);
      }
      return;
    }

    // ---------- 已配置大模型：真实 function-calling 智能体 ----------
    const history = messages
      .filter((m) => m.id !== 'welcome' && (m.role === 'user' || (m.role === 'assistant' && !!m.text && !m.error)))
      .slice(-10)
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.text }));

    const assistantId = `a-${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: assistantId, role: 'assistant', text: '', mode: 'agent', steps: [], createdAt: Date.now() },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await runAgent({
        config: cfg,
        history,
        userText: q,
        context: {
          currentProjectCode: projectCode,
          currentPath: pathname,
          navigate: (to: string) => navigate(to),
          autoNavigate: cfg.autoNavigate,
        },
        signal: controller.signal,
        onEvent: (e) => {
          if (e.type === 'tool_start' || e.type === 'tool_end') {
            setMessages((m) =>
              m.map((msg) => {
                if (msg.id !== assistantId) return msg;
                const steps = msg.steps ? [...msg.steps] : [];
                const i = steps.findIndex((s) => s.id === e.step.id);
                if (i >= 0) steps[i] = { ...e.step };
                else steps.push({ ...e.step });
                return { ...msg, steps };
              }),
            );
          }
        },
      });
      updateMessage(assistantId, {
        text: result.text,
        steps: result.steps.map((s) => ({ ...s })),
        links: result.links,
      });
      const navigated = result.steps.some((s) => s.name === 'open_page' && s.status === 'done' && s.link);
      if (navigated && cfg.autoNavigate) {
        const last = result.links[result.links.length - 1];
        toast.success(`已切换到：${last?.label ?? '目标页面'}`, { description: '主内容区已跳转，助手窗口保持打开可继续追问' });
      }
    } catch (e) {
      const err = e as Error;
      if (err.name === 'AbortError') {
        setMessages((m) =>
          m.map((msg) => (msg.id === assistantId ? { ...msg, text: msg.text || '已停止。', steps: msg.steps } : msg)),
        );
      } else {
        updateMessage(assistantId, { text: '', error: err.message || '调用模型失败' });
      }
    } finally {
      abortRef.current = null;
      setThinking(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  /** 按住窗口顶部拖动（按钮/输入框上的按下不触发拖动） */
  function startDrag(e: React.MouseEvent) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...win };
    const onMove = (ev: MouseEvent) => {
      const p = clampPos(origin.x + ev.clientX - startX, origin.y + ev.clientY - startY, origin.w, origin.h);
      setWin((cur) => ({ ...cur, x: p.x, y: p.y }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'move';
    document.body.style.userSelect = 'none';
  }

  /** 拖动右下角手柄调宽高 */
  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...win };
    const onMove = (ev: MouseEvent) => {
      const maxW = Math.max(MIN_W, Math.min(MAX_W, window.innerWidth - origin.x - 8));
      const maxH = Math.max(MIN_H, Math.min(MAX_H, window.innerHeight - origin.y - 8));
      const w = Math.min(Math.max(MIN_W, origin.w + ev.clientX - startX), maxW);
      const h = Math.min(Math.max(MIN_H, origin.h + ev.clientY - startY), maxH);
      setWin((cur) => ({ ...cur, w, h }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'nwse-resize';
    document.body.style.userSelect = 'none';
  }

  // 未打开时：只显示右下角悬浮入口，不占布局
  if (!aiOpen) {
    return (
      <button
        onClick={() => setAiOpen(true)}
        title="打开知识助手"
        className="fixed bottom-5 right-5 z-[60] inline-flex items-center gap-2 rounded-full border border-primary/30 bg-card px-4 py-2.5 text-[13px] font-medium text-primary shadow-popover transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-card"
      >
        <Sparkles className="h-4 w-4" /> 问助手
      </button>
    );
  }

  const waitingLast = thinking && messages[messages.length - 1]?.role === 'user';
  const isFreshChat = messages.length === 1 && messages[0]?.id === 'welcome';

  return (
    <>
      <section
        style={{ left: win.x, top: win.y, width: win.w, height: win.h }}
        className="fixed z-[60] flex flex-col overflow-hidden rounded-2xl border bg-card shadow-popover"
      >
        {/* 头部（可按住拖动） */}
        <header
          onMouseDown={startDrag}
          title="按住拖动窗口"
          className="shrink-0 cursor-move select-none border-b px-4 pb-2.5 pt-3"
        >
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
              <div className="truncate text-[11px] text-muted-foreground">
                {configured ? `${PROVIDERS[config.provider].label} · ${config.model}` : '本地检索 · 页面直达'}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <GripHorizontal className="mr-0.5 hidden h-3.5 w-3.5 text-muted-foreground/40 sm:block" />
              <button
                onClick={newChat}
                title="新对话（只清空当前项目的记录）"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setSettingsOpen(true)}
                title="智能体设置"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Settings2 className="h-3.5 w-3.5" />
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
            {/* 消息区 */}
            <div ref={listRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
              {messages.map((m) => {
                const waiting = m.role === 'assistant' && !m.text && !m.error && thinking;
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
                      {m.text && (
                        <div
                          className={cn(
                            'inline-block max-w-full rounded-xl px-3.5 py-2.5 text-left',
                            m.role === 'user'
                              ? 'bg-primary text-[13px] leading-6 text-primary-foreground'
                              : 'border bg-muted/30 text-foreground',
                          )}
                        >
                          {m.role === 'user' ? (
                            <span className="whitespace-pre-wrap">{m.text}</span>
                          ) : (
                            <MarkdownLite text={m.text} />
                          )}
                        </div>
                      )}

                      {/* 工具调用步骤条 */}
                      {m.steps && m.steps.length > 0 && (
                        <div className="mt-2 w-full space-y-1.5 rounded-xl border bg-card p-2.5">
                          <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            <Wrench className="h-3 w-3" /> 工具调用 · {m.steps.length} 步
                          </div>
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

                      {/* 落地页链接 */}
                      {m.links && m.links.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {m.links.map((l) => (
                            <button
                              key={l.to + l.label}
                              onClick={() => goLink(l)}
                              className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
                            >
                              <MapPin className="h-3 w-3" /> {l.label}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ))}
                        </div>
                      )}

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

                      {/* 错误提示 */}
                      {m.error && (
                        <div className="mt-2 w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                          <div className="font-medium">调用失败</div>
                          <div className="mt-1 whitespace-pre-wrap">{m.error}</div>
                          <button
                            onClick={() => setSettingsOpen(true)}
                            className="mt-2 inline-flex items-center gap-1 font-medium underline underline-offset-2"
                          >
                            <KeyRound className="h-3 w-3" /> 检查智能体设置
                          </button>
                        </div>
                      )}

                      {/* 消息操作 */}
                      {m.role === 'assistant' && m.text && !waiting && (
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                          <button
                            onClick={() => copyMessage(m)}
                            className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                          >
                            {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            {copiedId === m.id ? '已复制' : '复制'}
                          </button>
                          {m.mode === 'local' && <span>{m.note ?? '本地检索模式'}</span>}
                          {m.mode === 'agent' && <span>智能体回答 · 基于档案与工具结果</span>}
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
              className="flex shrink-0 items-end gap-2 border-t px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                ask(input);
              }}
            >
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
                    ask(input);
                  }
                }}
                placeholder="问业务、接口或变更…"
                title="Enter 发送，Shift+Enter 换行"
                className="max-h-[120px] min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-6 shadow-soft placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              />
              {thinking && configured ? (
                <Button type="button" size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={stop} title="停止">
                  <Square className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button type="submit" size="icon" className="h-10 w-10 shrink-0" disabled={!input.trim() || thinking} title="发送">
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </form>
          </>
        ) : (
          /* 巡检页签 */
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">
                  档案巡检{projectName ? ` · ${projectName}` : ''} · 发现 {findings.length} 项待完善
                </span><br />
                基于档案数据做确定性规则校验（不依赖大模型）：接口无变更记录、变更缺评审人、字段字典覆盖不足等。点"去处理"直达对应档案（助手窗口保持打开）。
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

        {/* 右下角：拖动调整窗口大小 */}
        <div
          onMouseDown={startResize}
          title="拖动调整窗口大小"
          className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize"
        >
          <span className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-muted-foreground/30" />
        </div>
      </section>

      <AgentSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        projectCode={projectCode}
        onChange={(c) => {
          setConfig(c);
          // 如果对话里只有欢迎语，切换配置后同步刷新欢迎语
          setMessages((m) => {
            if (m.length === 1 && m[0].id === 'welcome') {
              return [
                {
                  id: 'welcome',
                  role: 'assistant',
                  text: isAgentConfigured(c)
                    ? `已接入 ${PROVIDERS[c.provider].label}（${c.model}），可以调用工具查档案、读变更/接口/运维手册，也能直接把你带到目标页面。对话记录按项目分别保存。\n\n直接问，或点下面的示例问题。`
                    : `已切回本地检索模式，${projectName ? `「${projectName}」` : '全部项目'}已索引 ${stats.total} 条追溯档案。可以直接问业务逻辑/接口规则，或说"打开 XX 页面"跳转。`,
                },
              ];
            }
            return m;
          });
        }}
      />
    </>
  );
}
