import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sparkles, Send, Bot, User, ArrowRight, Square, Check, Copy, X, MessageSquarePlus, Globe, Shuffle } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/ui';
import { runPlatformChat, type PlatformAction } from '@/lib/agent';
import { markAssistantNavigation } from '@/lib/assistantLayout';
import { buildQuickQuestionPool, pickQuickQuestions } from '@/lib/quickQuestions';
import { getProject } from '@/lib/project';
import { MarkdownLite } from '@/components/features/MarkdownLite';
import { cn } from '@/lib/utils';

/**
 * 知识助手薄壳：本系统不内置 Agent/LLM/会话/工具执行器。
 * 仅通过后端纯透传代理消费通用Agent平台 SSE，渲染文本与引用，并在收到 client.action 时真实跳转页面。
 */
interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: string;
  streaming?: boolean;
  actions?: PlatformAction[];
}

const AI_MIN_WIDTH = 320;
const AI_MAX_WIDTH = 860;
const AI_DEFAULT_WIDTH = 420;
const SESSION_KEY = 'trace-platform-session';

function readSession(projectCode: string | null): string | undefined {
  try {
    const map = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}') as Record<string, string>;
    return map[projectCode ?? 'global'];
  } catch { return undefined; }
}
function writeSession(projectCode: string | null, sid?: string) {
  try {
    const map = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}') as Record<string, string>;
    if (sid) map[projectCode ?? 'global'] = sid;
    else delete map[projectCode ?? 'global'];
    localStorage.setItem(SESSION_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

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
  const sub = pathname.slice(`/projects/${code}`.length);
  return PAGE_LABELS.find((p) => sub === p.suffix || sub.startsWith(`${p.suffix}/`))?.label ?? '项目概览';
}

function makeWelcome(code: string | null): UiMessage {
  const name = code ? getProject(code)?.projectName ?? code : '全部项目';
  return {
    id: 'welcome',
    role: 'assistant',
    text: `我是「${name}」的知识助手，由通用Agent平台统一编排。\n\n可以直接问业务、接口、变更与运维手册，也能说「打开 XX 页面」，我会带你跳转到对应页面。`,
  };
}

export function AiAssistant({ code: layoutCode }: { code?: string | null }) {
  const aiOpen = useUIStore((s) => s.aiOpen);
  const setAiOpen = useUIStore((s) => s.setAiOpen);
  const pendingQuestion = useUIStore((s) => s.pendingQuestion);
  const consumePendingQuestion = useUIStore((s) => s.consumePendingQuestion);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const projectCode = useMemo(() => {
    const m = pathname.match(/^\/projects\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : (layoutCode ?? null);
  }, [pathname, layoutCode]);
  const projectName = projectCode ? getProject(projectCode)?.projectName ?? projectCode : null;
  const pageLabel = pageLabelOf(pathname, projectCode);

  const [width, setWidth] = useState(AI_DEFAULT_WIDTH);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(() => [makeWelcome(projectCode)]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [quickBatch, setQuickBatch] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastAskRef = useRef<{ q: string; at: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const quickPool = useMemo(
    () => buildQuickQuestionPool({ projectCode, pageLabel, projectName }),
    [projectCode, pageLabel, projectName],
  );
  const quickQuestions = useMemo(() => pickQuickQuestions(quickPool, quickBatch, 4), [quickPool, quickBatch]);

  useEffect(() => {
    if (pathname === '/' && aiOpen) setAiOpen(false);
  }, [pathname, aiOpen, setAiOpen]);

  useEffect(() => {
    abortRef.current?.abort();
    setThinking(false);
    setMessages([makeWelcome(projectCode)]);
    setQuickBatch(0);
  }, [projectCode]);

  useEffect(() => {
    if (aiOpen) {
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, thinking, aiOpen]);

  useEffect(() => {
    if (!aiOpen || !pendingQuestion || thinking) return;
    consumePendingQuestion();
    void ask(pendingQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOpen, pendingQuestion, thinking]);

  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: MouseEvent) => {
      const maxW = Math.min(AI_MAX_WIDTH, Math.max(AI_MIN_WIDTH, window.innerWidth * 0.72));
      setWidth(Math.round(Math.max(AI_MIN_WIDTH, Math.min(maxW, startW - (ev.clientX - startX)))));
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function navigateTarget(target: string) {
    markAssistantNavigation();
    const to = target.includes('?') ? `${target}&fromAssistant=1` : `${target}?fromAssistant=1`;
    navigate(to);
    toast.success('已打开页面', { description: '助手面板保持打开，可继续追问' });
  }

  async function copyMessage(m: UiMessage) {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
    } catch { toast.error('复制失败，请手动选择文本复制'); }
  }

  function newChat() {
    abortRef.current?.abort();
    writeSession(projectCode, undefined);
    setThinking(false);
    setMessages([makeWelcome(projectCode)]);
    setInput('');
  }

  function updateMessage(id: string, patch: Partial<UiMessage>) {
    setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg)));
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || thinking) return;
    if (q.length > 2000) { toast.warning('问题长度不能超过 2000 字'); return; }
    // 1.5 秒内相同问题不重复发送（避免双击 / pendingQuestion 与输入框并发触发）
    const now = Date.now();
    if (lastAskRef.current && lastAskRef.current.q === q && now - lastAskRef.current.at < 1500) return;
    lastAskRef.current = { q, at: now };
    const userMsgId = `u-${Date.now()}`;
    const assistantId = `a-${Date.now() + 1}`;
    setMessages((m) => [
      ...m,
      { id: userMsgId, role: 'user', text: q },
      { id: assistantId, role: 'assistant', text: '', streaming: true },
    ]);
    setInput('');
    setThinking(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let streamText = '';
    let timer: number | null = null;
    const flush = () => { timer = null; updateMessage(assistantId, { text: streamText }); };
    try {
      const result = await runPlatformChat({
        input: q,
        sessionId: readSession(projectCode),
        projectCode: projectCode ?? undefined,
        signal: controller.signal,
        onDelta: (d) => {
          streamText += d;
          if (typeof requestAnimationFrame === 'function') {
            if (timer == null) timer = requestAnimationFrame(flush);
          } else { flush(); }
        },
        onAction: (a) => {
          if (a.type === 'open_page' && a.target) navigateTarget(a.target);
        },
      });
      if (timer != null) cancelAnimationFrame(timer);
      writeSession(projectCode, result.sessionId);
      updateMessage(assistantId, {
        text: /\[\[client_action\]\]/.test(streamText)
          ? streamText.replace(/\[\[client_action\]\][\s\S]*?\[\[\/client_action\]\]/g, '').trim()
          : streamText,
        actions: result.actions,
        streaming: false,
      });
    } catch (e) {
      if (timer != null) cancelAnimationFrame(timer);
      const err = e as Error;
      if (err.name === 'AbortError') {
        updateMessage(assistantId, { text: streamText || '已停止。', streaming: false });
      } else {
        updateMessage(assistantId, { text: streamText, error: err.message || '平台对话失败', streaming: false });
      }
    } finally {
      abortRef.current = null;
      setThinking(false);
    }
  }

  return (
    <aside
      data-assistant-panel
      className={cn('relative flex h-full shrink-0 flex-col overflow-hidden border-l bg-card', !aiOpen && 'hidden')}
      style={{ width }}
    >
      <div
        onMouseDown={startResize}
        onDoubleClick={() => setWidth(AI_DEFAULT_WIDTH)}
        title="拖动调整宽度，双击恢复默认"
        className="group absolute inset-y-0 left-0 z-20 w-2 cursor-col-resize"
      >
        <div className="mx-auto h-full w-[3px] bg-transparent transition-colors group-hover:bg-primary/50 group-active:bg-primary" />
      </div>

      <header className="shrink-0 border-b px-4 pb-2.5 pt-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 text-primary-foreground">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-semibold tracking-tight">知识助手</span>
              <Badge variant="default" className="px-1.5 py-0 text-[10px]">通用Agent平台</Badge>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button onClick={newChat} title="新对话" className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <MessageSquarePlus className="h-3.5 w-3.5" />
            </button>
            <button onClick={() => setAiOpen(false)} title="收起助手" className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <Globe className="h-3 w-3 shrink-0 text-primary" />
          <span className="truncate">{projectName ? `${projectName} · ` : ''}{pageLabel}</span>
        </div>
      </header>

      <div ref={listRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
        {messages.map((m) => (
          <div key={m.id} className={cn('flex gap-2.5', m.role === 'user' && 'flex-row-reverse')}>
            <div className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
              m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary')}>
              {m.role === 'user' ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
            </div>
            <div className={cn('min-w-0 flex-1', m.role === 'user' && 'flex flex-col items-end')}>
              {(m.text || m.streaming) && (
                <div className={cn('group inline-block max-w-full rounded-xl px-3.5 py-2.5 text-left',
                  m.role === 'user'
                    ? 'bg-primary text-[13px] leading-6 text-primary-foreground'
                    : 'border bg-muted/30 text-foreground')}>
                  {m.role === 'user' ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="whitespace-pre-wrap">{m.text}</span>
                      <button onClick={() => void copyMessage(m)} title="复制" className="opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100">
                        {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      </button>
                    </span>
                  ) : (
                    <>
                      {m.text && <MarkdownLite text={m.text} />}
                      {m.streaming && <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-primary/70 align-middle" />}
                    </>
                  )}
                </div>
              )}
              {m.error && (
                <div className="mt-2 w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                  <div className="font-medium">调用失败</div><div className="mt-1 whitespace-pre-wrap">{m.error}</div>
                </div>
              )}
              {m.role === 'assistant' && m.text && !m.streaming && (
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <button onClick={() => void copyMessage(m)} className="inline-flex items-center gap-1 transition-colors hover:text-foreground">
                    {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {copiedId === m.id ? '已复制' : '复制'}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        {messages.length === 1 && messages[0]?.id === 'welcome' && (
          <div className="pl-[38px]">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <Sparkles className="h-3 w-3 text-primary" /> 你可以这样问
              <button type="button" onClick={() => setQuickBatch((b) => b + 4)} disabled={quickPool.length <= 4 || thinking}
                className="ml-auto inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[10.5px] font-normal text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-40">
                <Shuffle className="h-3 w-3" /> 换一批
              </button>
            </div>
            <div className="grid gap-1.5">
              {quickQuestions.map((q) => (
                <button key={q} onClick={() => ask(q)} disabled={thinking}
                  className="group flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left text-[12px] leading-5 text-foreground/85 transition-all hover:border-primary/40 hover:bg-primary/[0.04] hover:text-primary disabled:opacity-50">
                  <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  <span className="min-w-0 flex-1">{q}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <form className="flex shrink-0 items-end gap-2 border-t px-4 py-3" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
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
              void ask(input);
            }
          }}
          placeholder="问业务、接口或变更…"
          title="Enter 发送，Shift+Enter 换行"
          className="max-h-[120px] min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-6 shadow-soft placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        />
        {thinking ? (
          <Button type="button" size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={() => abortRef.current?.abort()} title="停止">
            <Square className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Button type="submit" size="icon" className="h-10 w-10 shrink-0" disabled={!input.trim()} title="发送">
            <Send className="h-4 w-4" />
          </Button>
        )}
      </form>
    </aside>
  );
}
