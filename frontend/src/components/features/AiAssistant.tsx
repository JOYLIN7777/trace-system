import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Sparkles, Send, Bot, User, ArrowRight, Square, Check, Copy, X, MessageSquarePlus,
  Globe, Shuffle, History, Plus, Loader2, ExternalLink, ImagePlus, Trash2, ThumbsUp, ThumbsDown, RotateCcw, Paperclip, FileText,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/ui';
import { regeneratePlatformRun, runPlatformChat, subscribePlatformPush, submitPlatformFeedback, uploadPlatformAttachment, decidePlatformApproval, type PlatformAction, type PlatformApprovalRequest, type PlatformCitation } from '@/lib/agent';
import { authHeaders } from '@/lib/auth';
import { markAssistantNavigation } from '@/lib/assistantLayout';
import { buildQuickQuestionPool, pickQuickQuestions } from '@/lib/quickQuestions';
import { getProject } from '@/lib/project';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { pullServerKey } from '@/lib/sync';
import { cleanAnswerText, cleanStreamPreview, resolveProjectPath, targetPageLabel } from '@/lib/assistantText';
import { executeAgentAction } from '@/lib/agentActions';
import { clearProjectSessions } from '@/lib/platformKb';
import { MarkdownLite } from '@/components/features/MarkdownLite';
import { cn } from '@/lib/utils';

/** 推荐追问只保留与当前项目相关的条目，避免串到其他项目。 */
function filterFollowUpsForProject(items: string[], projectCode: string | null): string[] {
  const cur = (projectCode || '').toLowerCase();
  return items.filter((s) => {
    const refs = s.match(/\b[a-z0-9]+(?:-[a-z0-9]+)+\b/g) || [];
    return refs.every((r) => !cur || r.toLowerCase() === cur || r.toLowerCase().startsWith(cur + '-'));
  }).slice(0, 3);
}

/**
 * 知识助手薄壳：本系统不内置 Agent/LLM/会话编排/工具执行器。
 * 通过后端纯透传代理消费通用Agent平台 SSE，渲染文本与引用，
 * 收到 client.action 时跳转到当前项目对应页面；会话历史与推荐追问来自平台。
 */
interface UiApprovalState extends PlatformApprovalRequest {
  status: 'pending' | 'submitting' | 'approved' | 'rejected' | 'error';
  error?: string;
}

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: string;
  streaming?: boolean;
  actions?: PlatformAction[];
  followUps?: string[];
  citations?: Record<string, PlatformCitation>;
  statusText?: string;
  approvals?: UiApprovalState[];
  images?: Array<{ data: string; mediaType: string }>;
  runId?: string;
  feedback?: 'up' | 'down';
  /** 平台 run.completed 下发的置信度等级与是否拒答（N-71） */
  confidenceLevel?: string;
  abstained?: boolean;
}

interface PendingImage {
  id: string;
  data: string;
  mediaType: string;
  previewUrl: string;
  name: string;
}

interface PendingFile {
  id: string;
  file: File;
  name: string;
  size: number;
}

const ALLOWED_DOC_EXT = new Set([
  'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'rtf',
  'txt', 'md', 'markdown', 'csv', 'json', 'log', 'xml', 'yaml', 'yml', 'html', 'htm',
]);
const MAX_DOC_COUNT = 3;
const MAX_DOC_BYTES = 2 * 1024 * 1024;

function makeSessionId(): string {
  const raw = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : `${Date.now()}${Math.random()}`;
  return `ses_${raw.replace(/-/g, '').slice(0, 32)}`;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_IMAGE_COUNT = 6;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const DIRECT_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1600;
let imageSeq = 0;

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

function bareBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return (idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl).replace(/\s/g, '');
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = url;
  });
}

/** 校验并读取单张图片：小图直接转裸 base64；>3MB 或边长 >1600 时用 canvas 等比缩放，失败回退原文件 */
async function processImageFile(file: File): Promise<PendingImage | null> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    toast.warning(`不支持的图片格式${file.name ? `（${file.name}）` : ''}，仅支持 PNG/JPG/WebP/GIF`);
    return null;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    toast.warning('单张图片不能超过 8MB');
    return null;
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadHtmlImage(objectUrl);
  } catch {
    img = null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }

  try {
    const width = img?.naturalWidth ?? 0;
    const height = img?.naturalHeight ?? 0;
    const needResize = file.size > DIRECT_IMAGE_BYTES || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE;
    const name = file.name || '粘贴图片';

    if (!needResize) {
      const data = bareBase64(await readBlobAsDataUrl(file));
      return {
        id: `img-${Date.now()}-${++imageSeq}`,
        data,
        mediaType: mime,
        previewUrl: `data:${mime};base64,${data}`,
        name,
      };
    }

    if (img && width > 0 && height > 0) {
      try {
        const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas 不可用');
        const outMime = mime === 'image/png' ? 'image/png' : 'image/jpeg';
        if (outMime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        let mediaType = outMime;
        let data = bareBase64(canvas.toDataURL(outMime, 0.85));
        // 极端情况下 PNG 仍偏大时改用 JPEG 重编码，保证 base64 体积远小于 8MB
        if (Math.ceil((data.length * 3) / 4) > MAX_IMAGE_BYTES * 0.9) {
          data = bareBase64(canvas.toDataURL('image/jpeg', 0.85));
          mediaType = 'image/jpeg';
        }
        if (!data) throw new Error('canvas 导出为空');
        return {
          id: `img-${Date.now()}-${++imageSeq}`,
          data,
          mediaType,
          previewUrl: `data:${mediaType};base64,${data}`,
          name,
        };
      } catch {
        // canvas 失败时回退原文件读取
      }
    }

    const data = bareBase64(await readBlobAsDataUrl(file));
    return {
      id: `img-${Date.now()}-${++imageSeq}`,
      data,
      mediaType: mime,
      previewUrl: `data:${mime};base64,${data}`,
      name,
    };
  } catch {
    toast.warning(`图片读取失败${file.name ? `（${file.name}）` : ''}，请换一张重试`);
    return null;
  }
}

interface PlatformSession {
  id: string;
  title?: string;
  updatedAt?: string;
  lastRunAt?: string;
  runCount?: number;
}

interface PlatformMessage {
  runId: string;
  status?: string;
  input?: string;
  output?: string;
  errorCode?: string;
  createdAt?: string;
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
  { suffix: '/inspect', label: '档案巡检' },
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
    text: `我是「${name}」的知识助手，由通用Agent平台统一编排。\n\n可以直接问业务、接口、变更、源码与运维手册，也能说「打开 XX 页面」，我会带你跳转到对应页面。`,
  };
}

function toolStatusText(name: string): string {
  if (name === 'kb_search') return '正在检索项目知识库…';
  if (name === 'trace_get_commit_detail') return '正在查询提交修改行…';
  if (name === 'trace_add_glossary_term') return '正在新增项目术语…';
  if (name === 'trace_update_glossary_term') return '正在修改项目术语…';
  if (name.startsWith('trace_')) return '正在查询业务档案…';
  return '正在调用工具…';
}

function approvalToolLabel(name: string): string {
  if (name === 'trace_add_glossary_term') return '新增项目术语';
  if (name === 'trace_update_glossary_term') return '修改项目术语';
  return name;
}

const WRITE_TOOL_NAMES = new Set(['trace_add_glossary_term', 'trace_update_glossary_term']);

/** 参考来源列表：优先按正文实际出现的 [cN] 顺序取真实引用；正文未标注时取前 5 条 */
function collectMessageCitations(text: string, citations?: Record<string, PlatformCitation>): PlatformCitation[] {
  if (!citations) return [];
  const out: PlatformCitation[] = [];
  const seen = new Set<string>();
  const re = /\[([cC]\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const cid = match[1].toLowerCase();
    if (seen.has(cid)) continue;
    const c = citations[cid];
    if (c) {
      seen.add(cid);
      out.push(c);
    }
  }
  if (out.length > 0) return out;
  for (const c of Object.values(citations)) {
    const key = (c.citationId || '').toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(c);
    }
    if (out.length >= 5) break;
  }
  return out;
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
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const pendingImagesRef = useRef<PendingImage[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const pendingFilesRef = useRef<PendingFile[]>([]);
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<UiMessage[]>(() => [makeWelcome(projectCode)]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [quickBatch, setQuickBatch] = useState(0);
  const [sessions, setSessions] = useState<PlatformSession[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>(() => readSession(projectCode));
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [detailCitation, setDetailCitation] = useState<PlatformCitation | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runSeqRef = useRef(0);
  const msgSeqRef = useRef(0);
  const sessionsSeqRef = useRef(0);
  const projectCodeRef = useRef<string | null>(projectCode);
  projectCodeRef.current = projectCode;
  const lastAskRef = useRef<{ q: string; at: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const quickPool = useMemo(
    () => buildQuickQuestionPool({ projectCode, pageLabel, projectName }),
    [projectCode, pageLabel, projectName],
  );
  const quickQuestions = useMemo(() => pickQuickQuestions(quickPool, quickBatch, 4), [quickPool, quickBatch]);

  useEffect(() => {
    if (pathname === '/' && aiOpen) setAiOpen(false);
  }, [pathname, aiOpen, setAiOpen]);

  // 初始挂载与切换子项目时：中断旧流、恢复当前子项目自己的 sessionId 并加载其会话内容
  useEffect(() => {
    projectCodeRef.current = projectCode;
    runSeqRef.current += 1;
    msgSeqRef.current += 1;
    sessionsSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setThinking(false);
    setQuickBatch(0);
    setHistoryOpen(false);
    setInput('');
    pendingImagesRef.current = [];
    setPendingImages([]);
    pendingFilesRef.current = [];
    setPendingFiles([]);
    setDetailCitation(null);
    setLoadingHistory(false);
    setSessions([]);
    const saved = readSession(projectCode);
    setSessionId(saved);
    if (saved) {
      setMessages([makeWelcome(projectCode)]);
      void loadSessionMessages(saved, { silent: true }).then((res) => {
        if ((res === 'invalid' || res === 'empty') && projectCodeRef.current === projectCode) {
          // 仅服务端明确判定无权/不存在（401/403/404）或会话已无任何消息时才清本地缓存；
          // 网络抖动/5xx 保留 sessionId 便于下次刷新恢复
          writeSession(projectCode, undefined);
          setSessionId((cur) => (cur === saved ? undefined : cur));
          setMessages((cur) => (cur.every((msg) => msg.id === 'welcome') ? [makeWelcome(projectCode)] : cur));
        }
      });
    } else {
      setMessages([makeWelcome(projectCode)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectCode]);

  useEffect(() => {
    return () => {
      runSeqRef.current += 1;
      msgSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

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

  /**
   * 把平台 open_page target（/interfaces、/overview 或完整 /projects/...）解析后跳转。
   * 同页同参时不 navigate、不弹 toast；跳转成功也不弹「已打开页面」toast。
   */
  function navigateTarget(target: string): 'navigated' | 'same-page' | 'invalid' {
    const raw = String(target || '').trim();
    if (!raw) return 'invalid';
    const resolved = resolveProjectPath(raw, projectCode);
    if (!resolved) {
      toast.info('请先进入具体项目后再打开页面');
      return 'invalid';
    }
    // 读 window.location 而非闭包快照，避免一次流式中连续多个 open_page 拿到过期 URL
    const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
    const normalizePath = (p: string) => safeDecode(p).replace(/\/+$/, '') || '/';
    const keyQuery = (sp: URLSearchParams) =>
      JSON.stringify(
        Array.from(sp.entries())
          .filter(([k]) => k !== 'fromAssistant')
          .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0]))),
      );
    const curPath = normalizePath(window.location.pathname);
    const targetPath = normalizePath(resolved.path);
    const curQuery = keyQuery(new URLSearchParams(window.location.search));
    const targetQuery = keyQuery(resolved.params);
    if (curPath === targetPath && curQuery === targetQuery) {
      return 'same-page';
    }

    const nextParams = new URLSearchParams(resolved.params);
    nextParams.set('fromAssistant', '1');
    markAssistantNavigation();
    navigate(`${resolved.path}?${nextParams.toString()}`);
    return 'navigated';
  }

  function openCitation(c: PlatformCitation) {
    setDetailCitation(c);
  }

  function openCitationSource(c: PlatformCitation) {
    const url = (c.url ?? '').trim();
    setDetailCitation(null);
    if (!url) return;
    if (/^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else if (url.startsWith('/')) {
      navigateTarget(url);
    }
  }

  function handleCitationClick(cid: string, m: UiMessage) {
    const c = m.citations?.[cid.toLowerCase()];
    if (c) openCitation(c);
  }

  async function copyMessage(m: UiMessage) {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
    } catch { toast.error('复制失败，请手动选择文本复制'); }
  }

  async function submitFeedback(m: UiMessage, rating: 'up' | 'down') {
    if (!m.runId) return;
    const cancel = m.feedback === rating;
    try {
      await submitPlatformFeedback(m.runId, cancel ? 0 : rating === 'up' ? 1 : -1);
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, feedback: cancel ? undefined : rating } : x)));
      toast.success(cancel ? '已取消评价' : '感谢反馈，已记录用于回答质量改进');
    } catch (e) {
      toast.error((e as Error).message || '提交反馈失败');
    }
  }

  /** N-71 重新生成：对某条已完成回答调用平台带约束重问（流式），用新回答替换该消息 */
  async function regenerateMessage(m: UiMessage) {
    if (!m.runId || thinking) return;
    const askProject = projectCode;
    const runSeq = ++runSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setHistoryOpen(false);
    setDetailCitation(null);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? {
      ...x,
      text: '',
      error: undefined,
      streaming: true,
      statusText: undefined,
      citations: undefined,
      actions: undefined,
      followUps: undefined,
      feedback: undefined,
      confidenceLevel: undefined,
      abstained: undefined,
    } : x)));
    setThinking(true);
    let streamText = '';
    let followUpsFromEvent: string[] = [];
    const citationsMap: Record<string, PlatformCitation> = {};
    let timer: number | null = null;
    const cancelTimer = () => {
      if (timer != null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(timer);
        timer = null;
      }
    };
    const flush = () => {
      timer = null;
      if (runSeqRef.current !== runSeq) return;
      updateMessage(m.id, { text: cleanStreamPreview(streamText) });
    };
    const sourceRunId = m.runId;
    try {
      const result = await regeneratePlatformRun(sourceRunId, {
        sessionId: sessionId ?? readSession(askProject),
        projectCode: askProject ?? undefined,
        signal: controller.signal,
        onSession: (sid) => {
          if (runSeqRef.current === runSeq && projectCodeRef.current === askProject) {
            setSessionId(sid);
            writeSession(askProject, sid);
          }
        },
        onDelta: (d) => {
          streamText += d;
          if (typeof requestAnimationFrame === 'function') {
            if (timer == null) timer = requestAnimationFrame(flush);
          } else {
            flush();
          }
        },
        onCitation: (c) => {
          if (!c?.citationId) return;
          citationsMap[c.citationId.toLowerCase()] = c;
          if (runSeqRef.current === runSeq) {
            updateMessage(m.id, { citations: { ...citationsMap } });
          }
        },
        onTool: (name, status) => {
          if (runSeqRef.current !== runSeq) return;
          handleToolEvent(m.id, name, status, streamText);
        },
        onApprovalRequired: (req) => {
          if (runSeqRef.current !== runSeq) return;
          appendApproval(m.id, req);
        },
        onFollowUps: (items) => { followUpsFromEvent = items; },
      });
      cancelTimer();
      const cleanText = cleanAnswerText(result.text);
      const uniqueFollowUps = filterFollowUpsForProject(
        Array.from(new Set(followUpsFromEvent.map((s) => s.trim()).filter(Boolean))), projectCode);
      if (runSeqRef.current === runSeq) {
        updateMessage(m.id, {
          text: cleanText || '这次没有生成有效回答，请稍后重试。',
          actions: result.actions,
          citations: Object.keys(citationsMap).length ? { ...citationsMap } : undefined,
          followUps: uniqueFollowUps.length ? uniqueFollowUps : undefined,
          statusText: undefined,
          streaming: false,
          runId: result.runId ?? sourceRunId,
          confidenceLevel: result.confidenceLevel,
          abstained: result.abstained,
        });
      }
    } catch (e) {
      cancelTimer();
      if (runSeqRef.current !== runSeq) return;
      const err = e as Error;
      if (err?.name === 'AbortError') {
        updateMessage(m.id, { text: cleanAnswerText(streamText) || '已停止。', statusText: undefined, streaming: false });
      } else {
        updateMessage(m.id, {
          text: cleanAnswerText(streamText),
          error: err?.message || '重新生成失败',
          statusText: undefined,
          streaming: false,
        });
      }
    } finally {
      cancelTimer();
      if (abortRef.current === controller) abortRef.current = null;
      if (runSeqRef.current === runSeq) setThinking(false);
    }
  }

  function newChat() {
    runSeqRef.current += 1;
    msgSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    writeSession(projectCode, undefined);
    setSessionId(undefined);
    setHistoryOpen(false);
    setThinking(false);
    setDetailCitation(null);
    setMessages([makeWelcome(projectCode)]);
    setInput('');
    pendingImagesRef.current = [];
    setPendingImages([]);
    pendingFilesRef.current = [];
    setPendingFiles([]);
  }

  /** 清空当前项目在平台的全部历史会话记录 */
  async function clearProjectHistory() {
    if (!projectCode) return;
    if (typeof window !== 'undefined' && !window.confirm('确认清空当前项目的全部历史会话记录？清空后不可恢复。')) return;
    try {
      await clearProjectSessions(projectCode);
      writeSession(projectCode, undefined);
      setSessionId(undefined);
      setSessions([]);
      setMessages([makeWelcome(projectCode)]);
      setHistoryOpen(false);
      toast.success('已清空当前项目的会话记录');
    } catch (e) {
      toast.error((e as Error).message || '清空会话记录失败');
    }
  }

  function addDocumentFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (files.length === 0) return;
    const next = [...pendingFilesRef.current];
    for (const file of files) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!ALLOWED_DOC_EXT.has(ext)) {
        toast.warning(`不支持的附件类型：${file.name}（支持 PDF/Word/PPT/Excel/RTF/文本）`);
        continue;
      }
      if (file.size > MAX_DOC_BYTES) {
        toast.warning(`附件 ${file.name} 超过 2MB 限制，请压缩或拆分后上传`);
        continue;
      }
      if (next.length >= MAX_DOC_COUNT) {
        toast.warning(`一次最多上传 ${MAX_DOC_COUNT} 个附件`);
        break;
      }
      if (next.some((x) => x.name === file.name && x.size === file.size)) continue;
      next.push({ id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, file, name: file.name, size: file.size });
    }
    pendingFilesRef.current = next;
    setPendingFiles(next);
  }

  function removePendingFile(id: string) {
    const next = pendingFilesRef.current.filter((f) => f.id !== id);
    pendingFilesRef.current = next;
    setPendingFiles(next);
  }

  async function addImageFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (files.length === 0) return;
    const available = MAX_IMAGE_COUNT - pendingImagesRef.current.length;
    if (available <= 0 || files.length > available) {
      toast.warning('一次最多上传 6 张图片');
    }
    if (available <= 0) return;
    const batch = files.slice(0, available);
    const processed = await Promise.all(batch.map((f) => processImageFile(f)));
    const next = [...pendingImagesRef.current];
    let overflow = false;
    for (const item of processed) {
      if (!item) continue;
      if (next.length >= MAX_IMAGE_COUNT) {
        overflow = true;
        break;
      }
      next.push(item);
    }
    if (overflow) toast.warning('一次最多上传 6 张图片');
    pendingImagesRef.current = next;
    setPendingImages(next);
  }

  function removePendingImage(id: string) {
    const next = pendingImagesRef.current.filter((img) => img.id !== id);
    pendingImagesRef.current = next;
    setPendingImages(next);
  }

  function updateMessage(id: string, patch: Partial<UiMessage>) {
    setMessages((m) => m.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg)));
  }

  function appendApproval(messageId: string, req: PlatformApprovalRequest) {
    setMessages((prev) => prev.map((msg) => {
      if (msg.id !== messageId) return msg;
      const cur = (msg.approvals ?? []).filter((a) => a.approvalId !== req.approvalId);
      return { ...msg, approvals: [...cur, { ...req, status: 'pending' as const }] };
    }));
  }

  function updateApproval(messageId: string, approvalId: string, patch: Partial<UiApprovalState>) {
    setMessages((prev) => prev.map((msg) => msg.id !== messageId ? msg : {
      ...msg,
      approvals: (msg.approvals ?? []).map((a) => a.approvalId === approvalId ? { ...a, ...patch } : a),
    }));
  }

  async function decideApproval(messageId: string, approvalId: string, approve: boolean) {
    updateApproval(messageId, approvalId, { status: 'submitting', error: undefined });
    try {
      await decidePlatformApproval(approvalId, approve);
      updateApproval(messageId, approvalId, { status: approve ? 'approved' : 'rejected' });
      toast.success(approve ? '已通过审批，操作继续执行…' : '已拒绝本次写操作');
    } catch (e) {
      const err = (e as Error).message || '审批操作失败';
      updateApproval(messageId, approvalId, { status: 'error', error: err });
      toast.error(err);
    }
  }

  function refreshProjectsAfterWrite() {
    void pullServerKey('trace-user-projects', true)
      .then((changed) => {
        if (changed) window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
      })
      .catch(() => { /* 拉取失败时由 AppShell 定时轮询兜底 */ });
  }

  function handleToolEvent(messageId: string, name: string, status: 'started' | 'ok' | 'failed', streamText: string) {
    if (status === 'started') {
      if (!streamText) updateMessage(messageId, { statusText: toolStatusText(name) });
      return;
    }
    updateMessage(messageId, { statusText: undefined });
    if (status === 'ok' && WRITE_TOOL_NAMES.has(name)) {
      refreshProjectsAfterWrite();
    }
  }

  async function loadSessions() {
    const reqProject = projectCode;
    const seq = ++sessionsSeqRef.current;
    const bizQuery = reqProject ? `&bizKey=${encodeURIComponent(reqProject)}` : '';
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/v1/platform/sessions?limit=50${bizQuery}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`加载会话失败（${res.status}）`);
      const json = await res.json();
      if (seq !== sessionsSeqRef.current || projectCodeRef.current !== reqProject) return;
      setSessions(Array.isArray(json?.data) ? json.data : []);
    } catch (e) {
      if (seq === sessionsSeqRef.current) toast.error((e as Error).message || '加载会话失败');
    } finally {
      if (seq === sessionsSeqRef.current) setLoadingHistory(false);
    }
  }

  async function toggleHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) await loadSessions();
  }

  async function loadSessionMessages(id: string, opts?: { silent?: boolean }): Promise<'ok' | 'empty' | 'invalid' | 'error' | 'stale'> {
    const reqProject = projectCode;
    const seq = ++msgSeqRef.current;
    const bizQuery = reqProject ? `&bizKey=${encodeURIComponent(reqProject)}` : '';
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/v1/platform/sessions/${encodeURIComponent(id)}/messages?limit=100${bizQuery}`, {
        headers: authHeaders(),
      });
      if (!res.ok) {
        const invalid = res.status === 401 || res.status === 403 || res.status === 404;
        if (!opts?.silent) {
          toast.error(invalid ? '无权访问该会话（可能属于其它项目）' : `加载会话失败（${res.status}）`);
        }
        return invalid ? 'invalid' : 'error';
      }
      const json = await res.json();
      if (seq !== msgSeqRef.current || projectCodeRef.current !== reqProject) return 'stale';
      const rows: PlatformMessage[] = Array.isArray(json?.data) ? json.data : [];
      if (rows.length === 0) {
        // 会话已被清空/删除：不清本地 sessionId 会一直指向失效会话，返回 empty 让挂载逻辑自愈
        setMessages([makeWelcome(reqProject)]);
        return 'empty';
      }
      const ui: UiMessage[] = [];
      rows.forEach((r, idx) => {
        const key = r.runId || String(idx);
        if (r.input) ui.push({ id: `u-${key}`, role: 'user', text: r.input });
        const text = cleanAnswerText(r.output || '');
        if (text) {
          ui.push({ id: `a-${key}`, role: 'assistant', text, runId: r.runId });
        } else if (r.status === 'FAILED' || (r.errorCode && !r.output)) {
          ui.push({ id: `a-${key}`, role: 'assistant', text: '', error: r.errorCode || '本次运行失败', runId: r.runId });
        } else {
          ui.push({ id: `a-${key}`, role: 'assistant', text: '（本轮为页面操作，未生成文字回复）', runId: r.runId });
        }
      });
      setSessionId(id);
      writeSession(reqProject, id);
      setMessages(ui.length ? ui : [makeWelcome(reqProject)]);
      return 'ok';
    } catch (e) {
      if (seq === msgSeqRef.current && projectCodeRef.current === reqProject && !opts?.silent) {
        toast.error((e as Error).message || '加载会话失败');
      }
      return 'error';
    } finally {
      if (seq === msgSeqRef.current) setLoadingHistory(false);
    }
  }

  async function openSession(id: string) {
    setHistoryOpen(false);
    runSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setThinking(false);
    setDetailCitation(null);
    const res = await loadSessionMessages(id);
    // 若因 403/404 失败（例如列表中混入其它项目会话），刷新当前项目会话列表
    if (res === 'invalid') await loadSessions();
  }

  async function ask(text: string, images: PendingImage[] = [], files: PendingFile[] = []) {
    const rawText = text.trim();
    const sendImages = images.slice(0, MAX_IMAGE_COUNT);
    const sendFiles = files.slice(0, MAX_DOC_COUNT);
    if ((!rawText && sendImages.length === 0 && sendFiles.length === 0) || thinking) return;
    if (rawText.length > 2000) { toast.warning('问题长度不能超过 2000 字'); return; }
    const q = rawText || (sendFiles.length > 0
      ? '请识别并总结附件内容'
      : '请识别并描述这张图片的内容');
    const uploadQ = sendFiles.length > 0
      ? `【已上传附件：${sendFiles.map((f) => f.name).join('、')}】\n${q}`
      : q;
    const platformImages = sendImages.map((img) => ({ data: img.data, mediaType: img.mediaType }));
    const dedupeKey = `${uploadQ}::${sendImages.map((img) => img.data.length).join(',')}::${sendFiles.map((f) => `${f.name}:${f.size}`).join(',')}`;
    // 1.5 秒内相同问题不重复发送（避免双击 / pendingQuestion 与输入框并发触发）
    const now = Date.now();
    if (lastAskRef.current && lastAskRef.current.q === dedupeKey && now - lastAskRef.current.at < 1500) return;
    lastAskRef.current = { q: dedupeKey, at: now };

    const askProject = projectCode;
    const runSeq = ++runSeqRef.current;
    msgSeqRef.current += 1;
    setHistoryOpen(false);
    setDetailCitation(null);

    const userMsgId = `u-${Date.now()}`;
    const assistantId = `a-${Date.now() + 1}`;
    setMessages((m) => [
      ...m,
      {
        id: userMsgId,
        role: 'user',
        text: rawText,
        ...(platformImages.length > 0 ? { images: platformImages } : {}),
      },
      { id: assistantId, role: 'assistant', text: '', streaming: true },
    ]);
    setInput('');
    if (sendImages.length > 0) {
      pendingImagesRef.current = [];
      setPendingImages([]);
    }
    if (sendFiles.length > 0) {
      pendingFilesRef.current = [];
      setPendingFiles([]);
    }
    setThinking(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let streamText = '';
    let followUpsFromEvent: string[] = [];
    let lastOpenNav: { target: string; outcome: 'navigated' | 'same-page' | 'invalid' } | undefined;
    let actionChain: Promise<void> = Promise.resolve();
    const enqueueAction = (a: PlatformAction) => {
      actionChain = actionChain.then(async () => {
        if (runSeqRef.current !== runSeq) return;
        if (a.type === 'open_page' && a.target) {
          const outcome = navigateTarget(a.target);
          lastOpenNav = { target: a.target, outcome };
          // 等路由切换与页面挂载完成后再执行后续只读动作（如 open_detail / switch_tab / scroll_to）
          await new Promise((resolve) => window.setTimeout(resolve, 420));
          return;
        }
        // 只读精细动作兜底：模型可能省略前置 open_page，若当前不在接口档案/运维手册页，先跳到对应页面再执行
        if (a.type === 'open_detail' || a.type === 'open_modal') {
          const path = window.location.pathname;
          const target = String(a.target || '');
          const onInterface = /\/interfaces\/?$/.test(path);
          const onOps = /\/ops\/?$/.test(path);
          if (!onInterface && !onOps) {
            const dest = /^runbook:|^\d+$/.test(target) ? '/ops' : '/interfaces';
            navigateTarget(dest);
            await new Promise((resolve) => window.setTimeout(resolve, 420));
          }
        }
        await executeAgentAction({ type: a.type, target: a.target, params: a.params ?? undefined });
        // 相邻只读动作之间留出 React 路由/状态提交时间（如 open_detail 后立刻 switch_tab/highlight）
        await new Promise((resolve) => window.setTimeout(resolve, 260));
      }).catch(() => {});
    };
    const citationsMap: Record<string, PlatformCitation> = {};
    let timer: number | null = null;

    const cancelTimer = () => {
      if (timer != null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(timer);
        timer = null;
      }
    };
    let slowTimer: number | null = null;
    let slowHintShown = false;
    const cancelSlowTimer = () => {
      if (slowTimer != null) {
        window.clearTimeout(slowTimer);
        slowTimer = null;
      }
    };
    const armSlowTimer = () => {
      cancelSlowTimer();
      if (typeof window === 'undefined') return;
      slowTimer = window.setTimeout(() => {
        if (runSeqRef.current !== runSeq) return;
        slowHintShown = true;
        updateMessage(assistantId, { statusText: '模型响应较慢，仍在生成中，请稍候…' });
      }, 12000);
    };
    const flush = () => {
      timer = null;
      if (runSeqRef.current !== runSeq) return;
      updateMessage(assistantId, { text: cleanStreamPreview(streamText) });
    };

    try {
      let currentSessionId: string | undefined = sessionId ?? readSession(askProject);
      if (sendFiles.length > 0) {
        if (!currentSessionId) {
          currentSessionId = makeSessionId();
          writeSession(askProject, currentSessionId);
          if (runSeqRef.current === runSeq && projectCodeRef.current === askProject) {
            setSessionId(currentSessionId);
          }
        }
        if (runSeqRef.current === runSeq) updateMessage(assistantId, { statusText: '正在解析附件…' });
        for (const f of sendFiles) {
          await uploadPlatformAttachment(currentSessionId, f.file);
        }
        if (runSeqRef.current === runSeq) updateMessage(assistantId, { statusText: undefined });
        // 附件上传耗时不计入模型慢响应提示，重新计时
        cancelSlowTimer();
      }
      let retriedBizKey = false;
      while (true) {
        try {
          armSlowTimer();
          const result = await runPlatformChat({
            input: uploadQ,
            sessionId: currentSessionId,
            projectCode: askProject ?? undefined,
            images: platformImages,
            signal: controller.signal,
            onSession: (sid) => {
              currentSessionId = sid;
              if (runSeqRef.current === runSeq && projectCodeRef.current === askProject) {
                setSessionId(sid);
                writeSession(askProject, sid);
              }
            },
            onDelta: (d) => {
              streamText += d;
              cancelSlowTimer();
              armSlowTimer();
              if (slowHintShown) {
                slowHintShown = false;
                if (runSeqRef.current === runSeq) updateMessage(assistantId, { statusText: undefined });
              }
              if (typeof requestAnimationFrame === 'function') {
                if (timer == null) timer = requestAnimationFrame(flush);
              } else {
                flush();
              }
            },
            onCitation: (c) => {
              if (!c?.citationId) return;
              citationsMap[c.citationId.toLowerCase()] = c;
              if (runSeqRef.current === runSeq) {
                updateMessage(assistantId, { citations: { ...citationsMap } });
              }
            },
            onTool: (name, status) => {
              if (runSeqRef.current !== runSeq) return;
              handleToolEvent(assistantId, name, status, streamText);
            },
            onApprovalRequired: (req) => {
              if (runSeqRef.current !== runSeq) return;
              appendApproval(assistantId, req);
            },
            onPlanStep: (p) => {
              if (runSeqRef.current !== runSeq || !p.title) return;
              if (p.status === 'RUNNING') {
                if (!streamText) updateMessage(assistantId, { statusText: `计划 ${p.index}/${p.total}：${p.title}` });
              }
            },
            onAction: (a) => {
              if (runSeqRef.current !== runSeq) return;
              enqueueAction(a);
            },
            onFollowUps: (items) => { followUpsFromEvent = items; },
          });
          cancelTimer();
          if (result.sessionId && runSeqRef.current === runSeq && projectCodeRef.current === askProject) {
            setSessionId(result.sessionId);
            writeSession(askProject, result.sessionId);
          }
          const cleanText = cleanAnswerText(result.text);
          let finalText = cleanText;
          if (!finalText) {
            const openActions = result.actions.filter((a) => a.type === 'open_page' && a.target);
            const lastOpen = lastOpenNav ?? (openActions.length
              ? { target: openActions[openActions.length - 1].target, outcome: 'navigated' as const }
              : undefined);
            if (lastOpen) {
              const label = targetPageLabel(lastOpen.target, askProject);
              if (lastOpen.outcome === 'same-page') {
                finalText = `当前已在「${label}」页面，你可以继续追问页面里的具体内容。`;
              } else if (lastOpen.outcome === 'navigated') {
                finalText = `已为你打开「${label}」页面，可继续告诉我你想了解的内容。`;
              } else {
                finalText = '请先进入具体项目后再打开对应页面。';
              }
            } else if (result.actions.length > 0) {
              finalText = '已为你执行对应操作，可继续告诉我你想了解的内容。';
            } else {
              finalText = '这次没有生成有效回答，可能是模型服务繁忙，请稍后重试。';
            }
          }
          const uniqueFollowUps = filterFollowUpsForProject(
        Array.from(new Set(followUpsFromEvent.map((s) => s.trim()).filter(Boolean))), projectCode);
          if (runSeqRef.current === runSeq) {
            updateMessage(assistantId, {
              text: finalText,
              actions: result.actions,
              citations: Object.keys(citationsMap).length ? { ...citationsMap } : undefined,
              followUps: uniqueFollowUps.length ? uniqueFollowUps : undefined,
              statusText: undefined,
              streaming: false,
              ...(result.runId ? { runId: result.runId } : {}),
              confidenceLevel: result.confidenceLevel,
              abstained: result.abstained,
            });
          }
          break;
        } catch (e) {
          cancelSlowTimer();
          slowHintShown = false;
          const err = e as Error;
          const msg = err?.message || '';
          const isBizKeyMismatch = msg.includes('bizKey不一致') || (msg.includes('bizKey') && msg.includes('不一致'));
          if (!retriedBizKey && currentSessionId && !controller.signal.aborted && isBizKeyMismatch) {
            // sessionId 绑定了其它项目（bizKey）：清掉当前项目的 sessionId 并不带 sessionId 重试一次
            retriedBizKey = true;
            currentSessionId = undefined;
            writeSession(askProject, undefined);
            if (runSeqRef.current === runSeq && projectCodeRef.current === askProject) {
              setSessionId(undefined);
            }
            cancelTimer();
            streamText = '';
            followUpsFromEvent = [];
            for (const k of Object.keys(citationsMap)) delete citationsMap[k];
            if (runSeqRef.current === runSeq) {
              updateMessage(assistantId, { text: '', citations: undefined, statusText: undefined });
            }
            continue;
          }
          cancelTimer();
          if (runSeqRef.current !== runSeq) break;
          if (err?.name === 'AbortError') {
            updateMessage(assistantId, { text: cleanAnswerText(streamText) || '已停止。', statusText: undefined, streaming: false });
          } else {
            updateMessage(assistantId, {
              text: cleanAnswerText(streamText),
              error: msg || '平台对话失败',
              statusText: undefined,
              streaming: false,
            });
          }
          break;
        }
      }
    } finally {
      cancelTimer();
      cancelSlowTimer();
      if (abortRef.current === controller) abortRef.current = null;
      if (runSeqRef.current === runSeq) setThinking(false);
    }
  }

  // 主动推送 SSE 消费：运行终态（含后台/其他标签页/异步任务）到达后刷新当前项目会话列表
  const pushRefreshTimerRef = useRef<number | null>(null);
  const loadSessionsRef = useRef<() => Promise<void>>(async () => {});
  loadSessionsRef.current = loadSessions;
  useEffect(() => {
    if (!aiOpen || !projectCode) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;
    const debouncedRefresh = () => {
      if (pushRefreshTimerRef.current != null) window.clearTimeout(pushRefreshTimerRef.current);
      pushRefreshTimerRef.current = window.setTimeout(() => {
        pushRefreshTimerRef.current = null;
        if (!stopped) void loadSessionsRef.current();
      }, 600);
    };
    const loop = async () => {
      if (stopped) return;
      controller = new AbortController();
      try {
        await subscribePlatformPush((msg) => {
          if (msg.status && msg.status !== 'RUNNING') debouncedRefresh();
        }, controller.signal);
      } catch {
        // 网络中断/切换项目时静默重连
      } finally {
        if (!stopped) retryTimer = window.setTimeout(() => void loop(), 3000);
      }
    };
    void loop();
    return () => {
      stopped = true;
      controller?.abort();
      if (retryTimer != null) window.clearTimeout(retryTimer);
      if (pushRefreshTimerRef.current != null) window.clearTimeout(pushRefreshTimerRef.current);
    };
  }, [aiOpen, projectCode]);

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
            <button onClick={() => void toggleHistory()} title="历史会话"
              className={cn('flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-muted hover:text-foreground',
                historyOpen ? 'bg-muted text-foreground' : 'text-muted-foreground')}>
              <History className="h-3.5 w-3.5" />
            </button>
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

      {historyOpen && (
        <div className="flex max-h-[55%] min-h-0 shrink-0 flex-col border-b bg-muted/20">
          <div className="flex shrink-0 items-center justify-between px-4 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <History className="h-3 w-3" /> 历史会话（{sessions.length}）
            </span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => void clearProjectHistory()} title="清空当前项目的平台会话记录"
                className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive">
                <Trash2 className="h-3 w-3" /> 清空
              </button>
              <button onClick={newChat} className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-primary transition-colors hover:border-primary/40 hover:bg-primary/5">
                <Plus className="h-3 w-3" /> 新对话
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2 pb-2">
            {loadingHistory && (
              <div className="flex items-center gap-1.5 px-2 py-2 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> 正在加载会话…
              </div>
            )}
            {!loadingHistory && sessions.length === 0 && (
              <div className="rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
                当前项目下还没有历史会话，直接提问即可创建。
              </div>
            )}
            {sessions.map((s) => (
              <button key={s.id} onClick={() => void openSession(s.id)}
                className={cn('flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors',
                  s.id === sessionId ? 'bg-primary/10 text-primary' : 'text-foreground/85 hover:bg-muted')}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.title || '未命名会话'}</span>
                  {s.updatedAt && <span className="block truncate text-[10px] text-muted-foreground">{String(s.updatedAt).slice(0, 19).replace('T', ' ')}</span>}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div ref={listRef} className={cn('min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4', historyOpen && 'hidden')}>
        {messages.map((m) => {
          const refs = m.role === 'assistant' && !m.streaming && m.text
            ? collectMessageCitations(m.text, m.citations)
            : [];
          return (
            <div key={m.id} className={cn('flex gap-2.5', m.role === 'user' && 'flex-row-reverse')}>
              <div className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary')}>
                {m.role === 'user' ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
              </div>
              <div className={cn('min-w-0 flex-1', m.role === 'user' && 'flex flex-col items-end')}>
                {(m.text || m.streaming || (m.role === 'user' && m.images && m.images.length > 0)) && (
                  <div className={cn('group block w-fit max-w-full rounded-xl px-3.5 py-2.5 text-left',
                    m.role === 'user'
                      ? 'bg-primary text-[13px] leading-6 text-primary-foreground'
                      : 'border bg-muted/30 text-foreground')}>
                    {m.role === 'user' ? (
                      <div>
                        {m.images && m.images.length > 0 && (
                          <div className="mb-1.5 grid grid-cols-3 gap-1.5">
                            {m.images.map((img, idx) => (
                              <img
                                key={`${m.id}-img-${idx}`}
                                src={`data:${img.mediaType};base64,${img.data}`}
                                alt="提问图片"
                                className="h-20 w-20 rounded bg-white/20 object-cover"
                              />
                            ))}
                          </div>
                        )}
                        {m.text && (
                          <span className="inline-flex items-center gap-2">
                            <span className="whitespace-pre-wrap">{m.text}</span>
                            <button onClick={() => void copyMessage(m)} title="复制" className="opacity-0 transition-opacity group-hover:opacity-70 hover:!opacity-100">
                              {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            </button>
                          </span>
                        )}
                      </div>
                    ) : (
                      <>
                        {m.streaming && !m.text ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="h-3 w-3 animate-spin" /> {m.statusText || '正在思考…'}
                          </span>
                        ) : (
                          <>
                            {m.text && (
                              <MarkdownLite
                                text={m.text}
                                citations={m.citations}
                                onCitationClick={(cid) => handleCitationClick(cid, m)}
                              />
                            )}
                            {m.streaming && m.text && (
                              <span className="ml-0.5 inline-block h-3 w-1 animate-pulse bg-primary/70 align-middle" />
                            )}
                            {m.streaming && m.text && m.statusText && (
                              <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" /> {m.statusText}
                              </div>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
                {m.role === 'assistant' && (m.approvals?.length ?? 0) > 0 && (
                  <div className="mt-2 w-full space-y-2">
                    {(m.approvals ?? []).map((a) => (
                      <div key={a.approvalId} className="rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">写操作待确认：{approvalToolLabel(a.toolName)}</span>
                          {a.status === 'pending' && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">等待审批</span>}
                          {a.status === 'submitting' && <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-amber-800"><Loader2 className="h-3 w-3 animate-spin" /> 提交中</span>}
                          {a.status === 'approved' && <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">已通过</span>}
                          {a.status === 'rejected' && <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">已拒绝</span>}
                          {a.status === 'error' && <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">审批失败</span>}
                        </div>
                        {a.argsPreview && (
                          <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white/80 px-2 py-1.5 text-[11px] leading-5 text-slate-700">{a.argsPreview}</pre>
                        )}
                        {a.status === 'pending' && (
                          <div className="mt-2 flex items-center gap-2">
                            <Button size="sm" className="h-7 text-[11px]"
                              onClick={() => void decideApproval(m.id, a.approvalId, true)}>
                              <Check className="mr-1 h-3 w-3" /> 通过并执行
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-[11px]"
                              onClick={() => void decideApproval(m.id, a.approvalId, false)}>
                              <X className="mr-1 h-3 w-3" /> 拒绝
                            </Button>
                          </div>
                        )}
                        {a.status === 'error' && a.error && <div className="mt-1.5 text-[11px] text-rose-700">{a.error}</div>}
                      </div>
                    ))}
                  </div>
                )}
                {m.error && (
                  <div className="mt-2 w-full rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                    <div className="font-medium">调用失败</div><div className="mt-1 whitespace-pre-wrap">{m.error}</div>
                  </div>
                )}
                {m.role === 'assistant' && m.text && !m.streaming && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <button onClick={() => void copyMessage(m)} className="inline-flex items-center gap-1 transition-colors hover:text-foreground">
                      {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedId === m.id ? '已复制' : '复制'}
                    </button>
                    {m.runId && (
                      <>
                        <button type="button" onClick={() => void regenerateMessage(m)} disabled={thinking}
                          title="基于本次运行的问题信号带约束重新生成回答"
                          className="inline-flex items-center gap-1 transition-colors hover:text-foreground disabled:opacity-40">
                          <RotateCcw className="h-3 w-3" /> 重新生成
                        </button>
                        <button type="button" onClick={() => void submitFeedback(m, 'up')} title="回答有帮助"
                          className={cn('inline-flex items-center gap-1 transition-colors hover:text-foreground', m.feedback === 'up' && 'text-emerald-600')}>
                          <ThumbsUp className="h-3 w-3" /> {m.feedback === 'up' ? '已好评' : '有用'}
                        </button>
                        <button type="button" onClick={() => void submitFeedback(m, 'down')} title="回答没帮助"
                          className={cn('inline-flex items-center gap-1 transition-colors hover:text-destructive', m.feedback === 'down' && 'text-destructive')}>
                          <ThumbsDown className="h-3 w-3" /> {m.feedback === 'down' ? '已差评' : '没用'}
                        </button>
                      </>
                    )}
                  </div>
                )}
                {refs.length > 0 && (
                  <div className="mt-2 w-full space-y-1">
                    <div className="text-[11px] font-medium text-muted-foreground">参考来源</div>
                    {refs.map((c) => (
                      <button
                        key={c.citationId}
                        type="button"
                        onClick={() => openCitation(c)}
                        title={c.title || c.citationId}
                        className="flex w-full items-start gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-semibold leading-none text-primary">
                              [{c.citationId.toLowerCase()}]
                            </span>
                            <span className="truncate text-[12px] font-semibold text-foreground">
                              {c.title || '未命名来源'}
                            </span>
                          </div>
                          {c.snippet && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted-foreground">{c.snippet}</p>
                          )}
                        </div>
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}
                {m.role === 'assistant' && m.followUps && m.followUps.length > 0 && !m.streaming && !m.error && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {m.followUps.slice(0, 3).map((s) => (
                      <button key={s} type="button" onClick={() => ask(s)} disabled={thinking}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary/85 transition-colors hover:text-primary disabled:opacity-50">
                        <ArrowRight className="h-2.5 w-2.5" /> {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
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

      {detailCitation && (
        <div className="absolute inset-x-3 bottom-16 z-30 rounded-xl border bg-card p-3.5 shadow-popover">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 text-[13px] font-semibold leading-5 text-foreground">
              {detailCitation.title || '参考来源'}
            </div>
            <button
              type="button"
              onClick={() => setDetailCitation(null)}
              title="关闭"
              className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-[12px] leading-5 text-foreground/85">
            {detailCitation.snippet || '该来源暂无更多摘要内容。'}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>引用编号：{detailCitation.citationId}</span>
            {detailCitation.url && (
              <button
                type="button"
                onClick={() => openCitationSource(detailCitation)}
                className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <ExternalLink className="h-3 w-3" /> 打开来源页面
              </button>
            )}
          </div>
        </div>
      )}

      <form className="flex shrink-0 flex-col gap-2 border-t px-4 py-3" onSubmit={(e) => { e.preventDefault(); void ask(input, pendingImages, pendingFiles); }}>
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pendingFiles.map((f) => (
              <div key={f.id} title={f.name}
                className="flex max-w-full items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-[11px] text-foreground/85">
                <FileText className="h-3 w-3 shrink-0 text-primary" />
                <span className="max-w-[150px] truncate">{f.name}</span>
                <span className="shrink-0 text-muted-foreground">{(f.size / 1024).toFixed(0)}KB</span>
                <button type="button" title="移除附件" onClick={() => removePendingFile(f.id)}
                  className="ml-0.5 shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive">
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        {pendingImages.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pendingImages.map((img) => (
              <div key={img.id} className="relative h-14 w-14 shrink-0">
                <img src={img.previewUrl} alt={img.name} title={img.name} className="h-14 w-14 rounded-md border object-cover" />
                <button
                  type="button"
                  title="移除图片"
                  onClick={() => removePendingImage(img.id)}
                  className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-foreground/80 text-background shadow transition-colors hover:bg-destructive"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            type="button"
            title="上传或粘贴图片"
            onClick={() => fileInputRef.current?.click()}
            disabled={thinking}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-input bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) void addImageFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            title="上传附件（PDF/Word/PPT/Excel/RTF/文本，单个≤2MB）"
            onClick={() => docInputRef.current?.click()}
            disabled={thinking}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-input bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.rtf,.txt,.md,.markdown,.csv,.json,.log,.xml,.yaml,.yml,.html,.htm"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) addDocumentFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <textarea
            ref={textareaRef}
            value={input}
            rows={1}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items || items.length === 0) return;
              const files: File[] = [];
              for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item && item.type.startsWith('image/')) {
                  const f = item.getAsFile();
                  if (f) files.push(f);
                }
              }
              if (files.length > 0) {
                e.preventDefault();
                void addImageFiles(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!input.trim() && pendingImages.length === 0 && pendingFiles.length === 0) return;
                void ask(input, pendingImages, pendingFiles);
              }
            }}
            placeholder="问业务、接口或变更，可上传图片或 PDF/Word/Excel 附件…"
            title="Enter 发送，Shift+Enter 换行，支持粘贴图片与上传附件"
            className="max-h-[120px] min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-6 shadow-soft placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          />
          {thinking ? (
            <Button type="button" size="icon" variant="outline" className="h-10 w-10 shrink-0" onClick={() => abortRef.current?.abort()} title="停止">
              <Square className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button type="submit" size="icon" className="h-10 w-10 shrink-0" disabled={!input.trim() && pendingImages.length === 0 && pendingFiles.length === 0} title="发送">
              <Send className="h-4 w-4" />
            </Button>
          )}
        </div>
      </form>
    </aside>
  );
}
