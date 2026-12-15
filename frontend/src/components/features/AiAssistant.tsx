import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Sparkles, Send, Bot, User, AlertTriangle, Info, ShieldCheck, ArrowRight,
  MessageCircleQuestion, ScanSearch, Settings2, Square, Loader2, CheckCircle2,
  XCircle, MapPin, Wrench, KeyRound, PanelRightClose, MessageSquarePlus, Copy, Check,
  PanelRightOpen, Globe,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/ui';
import {
  answerQuestion, runInspection, KNOWLEDGE_TYPE_META, knowledgeStats,
  type AnswerCitation,
} from '@/lib/knowledge';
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
  error?: string;
  createdAt?: number;
}

const CHAT_KEY = 'trace-ai-chat-v1';
const WIDTH_KEY = 'trace-ai-width';
const MIN_WIDTH = 380;
const MAX_WIDTH = 760;

interface StoredChat {
  messages: UiMessage[];
  tab: 'ask' | 'inspect';
}

function loadChat(): StoredChat {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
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

function loadWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    if (Number.isFinite(n) && n >= MIN_WIDTH && n <= MAX_WIDTH) return n;
  } catch {
    // ignore
  }
  return 460;
}

/** 与顶栏一致的页面名称映射 */
const PAGE_LABELS: Array<{ suffix: string; label: string }> = [
  { suffix: '/guide', label: '8步导读' },
  { suffix: '/glossary', label: '术语表' },
  { suffix: '/flows', label: '业务链路' },
  { suffix: '/interfaces', label: '接口档案' },
  { suffix: '/changes', label: '变更记录' },
  { suffix: '/architecture', label: '系统架构' },
  { suffix: '/adr', label: '架构决策' },
  { suffix: '/setup', label: '本地启动' },
  { suffix: '/deps', label: '依赖与账号' },
  { suffix: '/selfcheck', label: '自测验收' },
  { suffix: '/ops', label: '运维手册' },
  { suffix: '/search', label: '问题搜索' },
];

function pageLabelOf(pathname: string, code: string | null): string {
  if (!code) return '项目列表';
  const base = `/projects/${code}`;
  const sub = pathname.slice(base.length);
  return PAGE_LABELS.find((p) => sub === p.suffix || sub.startsWith(`${p.suffix}/`))?.label ?? '项目概览';
}

/** 根据当前所在页面给出更贴切的快捷问题 */
function quickQuestionsFor(pageLabel: string): string[] {
  switch (pageLabel) {
    case '接口档案':
      return ['当前页面的接口谁改过？', '这个接口有哪些业务规则和字段？', '打开最近一次变更'];
    case '变更记录':
      return ['这条变更为什么改？', '它影响了哪些接口？', '打开运维手册'];
    case '业务链路':
      return ['这条链路经过哪些接口？', '打开流式问答的接口档案', '最近一次变更是什么'];
    case '运维手册':
      return ['回滚怎么做？', '生产发布流程是什么？', '巡检一下档案缺口'];
    case '系统架构':
      return ['这个项目分几层？', '有哪些核心链路？', '打开业务链路'];
    case '问题搜索':
      return ['上下文压缩为什么改？', '登录接口谁改过？', '流式问答接口怎么降级？'];
    default:
      return ['打开流式问答的接口档案', '带我去看最近一次变更', '上下文压缩为什么改？', '登录接口谁改过？', '巡检一下档案缺口'];
  }
}

/** 本地模式（未配置大模型）的页面跳转规则：关键词 → 页面 key */
const LOCAL_PAGE_RULES: Array<{ re: RegExp; page: string }> = [
  { re: /导读|上手步骤|新手|8\s*步/, page: 'guide' },
  { re: /术语/, page: 'glossary' },
  { re: /链路|业务流程|流程/, page: 'flows' },
  { re: /接口/, page: 'interfaces' },
  { re: /变更|改动|提交记录/, page: 'changes' },
  { re: /决策|adr/i, page: 'adr' },
  { re: /架构/, page: 'architecture' },
  { re: /启动|本地跑|怎么运行/, page: 'setup' },
  { re: /依赖|账号|环境变量/, page: 'deps' },
  { re: /自测|验收/, page: 'selfcheck' },
  { re: /运维|手册|回滚|发布/, page: 'ops' },
  { re: /问题搜索|搜索页/, page: 'search' },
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
 * 知识助手：停靠式常驻面板（不遮挡页面）。
 * - 打开时作为布局右侧一列，主内容区自动让位；跳转页面时助手保持可见、置顶不动，可一边看页面一边看回答
 * - 宽度可拖拽调节（380~760px），对话与宽度持久化在 localStorage
 * - 已配置大模型：真实 function-calling 智能体（工具调用 + 页面联动）；未配置：本地检索 + 本地跳转
 */
export function AiAssistant({ code: layoutCode }: { code?: string | null }) {
  const { aiOpen, setAiOpen } = useUIStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const initial = useMemo(loadChat, []);
  const [tab, setTab] = useState<'ask' | 'inspect'>(initial.tab);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(initial.messages);
  const [config, setConfig] = useState<AgentConfig>(() => loadAgentConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [width, setWidth] = useState(loadWidth);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const configured = isAgentConfigured(config);
  const stats = useMemo(() => knowledgeStats(), []);
  const findings = useMemo(() => runInspection(), []);

  /** 当前路由里的项目编码（不在项目内为 null） */
  const projectCode = useMemo(() => {
    const m = pathname.match(/^\/projects\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : (layoutCode ?? null);
  }, [pathname, layoutCode]);
  const projectName = projectCode ? getProject(projectCode)?.projectName ?? projectCode : null;
  const pageLabel = pageLabelOf(pathname, projectCode);
  const quickQuestions = useMemo(() => quickQuestionsFor(pageLabel), [pageLabel]);

  // 首次打开（无历史对话）时展示欢迎语
  useEffect(() => {
    if (aiOpen && messages.length === 0) {
      setMessages([
        {
          id: 'welcome',
          role: 'assistant',
          text: configured
            ? `我是项目知识助手，已接入 ${PROVIDERS[config.provider].label}（${config.model}）。\n\n我可以调用工具查档案、读变更/接口/运维手册，也能直接把你带到目标页面——**页面在主区切换，我一直在右侧陪你**。\n\n试试下面的问题，或直接问"上下文压缩为什么改？"。`
            : `我是项目知识助手，已索引 ${stats.total} 条追溯档案（接口/变更/业务链路/术语/ADR/运维/字段）。\n\n当前是**本地检索模式**：回答抽取自档案原文并附出处，也支持说"打开 XX 页面"直接跳转。\n\n点右上角齿轮接入大模型后，可升级为会调用工具的智能体。`,
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOpen, messages.length]);

  // 新消息滚动到底部
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  // 持久化对话
  useEffect(() => {
    try {
      const trimmed = messages.slice(-40).map((m) => ({ ...m, text: m.text.slice(0, 6000) }));
      localStorage.setItem(CHAT_KEY, JSON.stringify({ messages: trimmed, tab }));
    } catch {
      // 存储不可用时忽略
    }
  }, [messages, tab]);

  // 持久化面板宽度
  useEffect(() => {
    try {
      localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      // ignore
    }
  }, [width]);

  function updateMessage(id: string, patch: Partial<UiMessage>) {
    setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg)));
  }

  function goLink(link: { label: string; to: string }) {
    navigate(link.to);
    toast.success(`已打开：${link.label}`, { description: '助手保持打开，可继续追问' });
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
    setMessages([]);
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
            text: `已为你打开「${nav.label}」页面（主内容区已切换，我留在右侧）。配置大模型后我还能结合档案内容回答你的问题，并自动判断该去哪个页面。`,
            mode: 'navigate',
            links: [nav],
            createdAt: Date.now(),
          },
        ]);
        setThinking(false);
        navigate(nav.to);
        toast.success(`已为你打开：${nav.label}`, { description: '助手保持打开，可继续追问' });
        return;
      }
      window.setTimeout(() => {
        const result = answerQuestion(q);
        setMessages((m) => [
          ...m,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: result.answer,
            bullets: result.bullets,
            citations: result.citations,
            mode: 'local',
            createdAt: Date.now(),
          },
        ]);
        setThinking(false);
      }, 300);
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
      // 页面已由 open_page 工具在主内容区切换；助手保持打开，只提示一下
      const navigated = result.steps.some((s) => s.name === 'open_page' && s.status === 'done' && s.link);
      if (navigated && cfg.autoNavigate) {
        const last = result.links[result.links.length - 1];
        toast.success(`已切换到：${last?.label ?? '目标页面'}`, { description: '主内容区已跳转，助手保持打开可继续追问' });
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

  /** 拖拽面板左边缘调宽 */
  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      const w = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startW + (startX - ev.clientX)));
      setWidth(w);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  // 未打开时：只显示右下角悬浮入口，不占布局
  if (!aiOpen) {
    return (
      <button
        onClick={() => setAiOpen(true)}
        title="打开知识助手"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-card px-4 py-2.5 text-[13px] font-medium text-primary shadow-popover transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-card"
      >
        <Sparkles className="h-4 w-4" /> 问助手
      </button>
    );
  }

  const waitingLast = thinking && messages[messages.length - 1]?.role === 'user';

  return (
    <>
      <aside
        style={{ '--ai-w': `${width}px` } as CSSProperties}
        className="fixed inset-y-0 right-0 z-40 flex w-[min(460px,100vw)] shrink-0 flex-col border-l bg-card shadow-popover lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:w-[var(--ai-w)] lg:shadow-none"
      >
        {/* 拖拽调宽手柄（桌面端） */}
        <div
          onMouseDown={startResize}
          title="拖动调节宽度"
          className="absolute inset-y-0 left-0 hidden w-1.5 cursor-col-resize bg-transparent transition-colors hover:bg-primary/30 lg:block"
        />

        {/* 头部 */}
        <header className="shrink-0 border-b px-4 pb-2.5 pt-3.5">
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
            <div className="flex shrink-0 items-center gap-1">
              <button
                onClick={newChat}
                title="新对话"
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
                <PanelRightClose className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 页面上下文：助手一直知道你在看什么 */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex min-w-0 items-center gap-1">
              <Globe className="h-3 w-3 shrink-0 text-primary" />
              <span className="truncate">
                {projectName ? `${projectName} · ` : ''}
                {pageLabel}
              </span>
            </span>
            {configured && (
              <span className="ml-auto inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {config.autoNavigate ? '可自动跳转' : '仅给链接'}
              </span>
            )}
          </div>

          {/* 页签 */}
          <div className="mt-2.5 flex gap-1 rounded-md bg-muted p-1">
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
                          {m.mode === 'local' && <span>本地检索模式</span>}
                          {m.mode === 'agent' && <span>智能体回答 · 基于档案与工具结果</span>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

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

            {/* 快捷问题 */}
            <div className="flex shrink-0 flex-wrap gap-1.5 border-t px-4 pb-1 pt-3">
              {quickQuestions.map((q) => (
                <button
                  key={q}
                  onClick={() => ask(q)}
                  disabled={thinking}
                  className="rounded-full border bg-card px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* 输入区 */}
            <form
              className="flex shrink-0 items-end gap-2 p-4 pt-3"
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
                placeholder={
                  configured
                    ? `问业务/接口/变更，或说"带我去 XX 页面"…（Enter 发送，Shift+Enter 换行）`
                    : `问业务逻辑、接口规则，或说"打开 XX 页面"…（Enter 发送）`
                }
                className="max-h-[120px] min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-6 shadow-soft placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              />
              {thinking && configured ? (
                <Button type="button" size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={stop} title="停止">
                  <Square className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button type="submit" size="icon" className="h-10 w-10 shrink-0" disabled={!input.trim() || thinking}>
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </form>

            {/* 底部模式说明 */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 text-[11px] leading-relaxed text-muted-foreground">
              {configured ? (
                <>
                  <span>智能体模式：调用工具查档案；跳转页面时面板保持常驻。</span>
                  <button onClick={() => setSettingsOpen(true)} className="shrink-0 font-medium text-primary hover:underline">
                    设置
                  </button>
                </>
              ) : (
                <>
                  <span>本地检索模式：答案附出处，支持"打开 XX 页面"。</span>
                  <button onClick={() => setSettingsOpen(true)} className="shrink-0 font-medium text-primary hover:underline">
                    接入大模型
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          /* 巡检页签 */
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">档案巡检 · 发现 {findings.length} 项待完善</span><br />
                基于档案数据做确定性规则校验（不依赖大模型）：接口无变更记录、变更缺评审人、字段字典覆盖不足等。点"去处理"直达对应档案（助手保持打开）。
              </div>
            </div>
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
            <div className="mt-4 rounded-lg border border-dashed p-3 text-[11px] leading-relaxed text-muted-foreground">
              接入智能体后：直接问"巡检一下档案缺口"，模型会调用巡检工具汇总问题并给出处理建议，再按你的确认逐个带你跳转处理。
            </div>
          </div>
        )}
      </aside>

      <AgentSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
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
                    ? `已接入 ${PROVIDERS[c.provider].label}（${c.model}），可以调用工具查档案、读变更/接口/运维手册，也能直接把你带到目标页面——**页面在主区切换，我一直在右侧陪你**。\n\n试试"打开流式问答的接口档案"或"带我去看最近一次变更"。`
                    : `已切回本地检索模式，已索引 ${stats.total} 条追溯档案。可以直接问业务逻辑/接口规则，或说"打开 XX 页面"跳转。`,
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

/** 供其它页面复用的小图标按钮：展开/收起助手 */
export function AssistantToggleButton({ className }: { className?: string }) {
  const { aiOpen, setAiOpen } = useUIStore();
  return (
    <button
      onClick={() => setAiOpen(!aiOpen)}
      title={aiOpen ? '收起助手' : '打开助手'}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-[13px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary',
        className,
      )}
    >
      {aiOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
      {aiOpen ? '收起助手' : '问助手'}
    </button>
  );
}
