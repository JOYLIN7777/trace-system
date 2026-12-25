/**
 * 向量 RAG（检索增强生成）前端接入：
 *  - 把当前项目/全部项目的知识单元（接口/变更/业务链路/术语/ADR/运维/前端页面/模块/项目）分块，
 *    调用后端 /api/v1/rag/ingest 写入 pgvector 向量库；
 *  - 问答与智能体检索时调用 /api/v1/rag/search 做语义召回，再与关键词检索结果融合（混合检索）；
 *  - Embedding 配置优先用「向量检索」独立配置（trace-rag-config），留空则复用智能体模型服务商
 *    （DashScope / OpenAI / 混元支持 /embeddings；DeepSeek 不支持，需要单独配置）。
 *  - 未配置 Embedding 或后端不可用时自动降级为纯关键词检索，不阻塞原有功能。
 */
import {
  getKnowledgeItems, searchKnowledge, answerQuestion, answerFromKnowledgeItem,
  type KnowledgeItem, type KnowledgeType, type SearchHit, type AnswerResult, type AnswerCitation,
} from '@/lib/knowledge';
import { loadAgentConfig, type AgentProvider } from '@/lib/agent';
import { getAllProjects } from '@/lib/projectStore';
import { authHeaders } from '@/lib/auth';
import type { CodeEvidence } from '@/types';

// ---------- 配置 ----------

export interface RagEmbeddingConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  dimensions: number;
}

export interface RagUserConfig {
  /** 独立向量服务商：dashscope / openai / hunyuan / custom */
  provider: 'dashscope' | 'openai' | 'hunyuan' | 'custom';
  apiKey: string;
  baseUrl: string;
  model: string;
}

const RAG_CONFIG_KEY = 'trace-rag-config';
const RAG_STATUS_KEY = 'trace-rag-status';

export const RAG_PROVIDERS: Record<RagUserConfig['provider'], { label: string; baseUrl: string; model: string }> = {
  dashscope: {
    label: '通义千问 DashScope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'text-embedding-v3',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'text-embedding-3-small',
  },
  hunyuan: {
    label: '腾讯混元',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    model: 'hunyuan-embedding',
  },
  custom: {
    label: '自定义（OpenAI 兼容）',
    baseUrl: '',
    model: 'text-embedding-v3',
  },
};

export const DEFAULT_RAG_USER_CONFIG: RagUserConfig = {
  provider: 'dashscope',
  apiKey: '',
  baseUrl: '',
  model: '',
};

export function loadRagUserConfig(): RagUserConfig {
  try {
    const raw = localStorage.getItem(RAG_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_RAG_USER_CONFIG };
    return { ...DEFAULT_RAG_USER_CONFIG, ...(JSON.parse(raw) as Partial<RagUserConfig>) };
  } catch {
    return { ...DEFAULT_RAG_USER_CONFIG };
  }
}

export function saveRagUserConfig(cfg: RagUserConfig) {
  try {
    localStorage.setItem(RAG_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

/** 当前生效的向量模型配置来源说明 */
export function describeEmbeddingSource(): { configured: boolean; source: 'custom' | 'agent' | 'none'; label: string } {
  const user = loadRagUserConfig();
  if (user.apiKey.trim()) {
    const p = RAG_PROVIDERS[user.provider] ?? RAG_PROVIDERS.dashscope;
    const baseUrl = user.baseUrl.trim() || p.baseUrl;
    const model = user.model.trim() || p.model;
    return { configured: Boolean(baseUrl), source: 'custom', label: `独立配置 · ${model}` };
  }
  const agent = loadAgentConfig();
  if (!agent.hasApiKey) return { configured: false, source: 'none', label: '未配置' };
  if (agent.provider === 'deepseek') {
    return { configured: false, source: 'none', label: 'DeepSeek 不支持向量化，请单独配置 Embedding' };
  }
  if (agent.provider === 'custom') {
    const baseUrl = (agent.baseUrl ?? '').trim();
    if (!baseUrl) return { configured: false, source: 'none', label: '未配置' };
    return { configured: true, source: 'agent', label: `复用自定义服务商 · ${RAG_PROVIDERS.custom.model}` };
  }
  const preset = RAG_PROVIDERS[agent.provider as Exclude<AgentProvider, 'deepseek' | 'custom'>];
  if (!preset) return { configured: false, source: 'none', label: '未配置' };
  return { configured: true, source: 'agent', label: `复用 ${preset.label} · ${preset.model}` };
}

/** 当前对话模型是否可以复用其 API Key 做向量检索（Key 在后端，由后端自动回退） */
export function canReuseAgentKey(agent: ReturnType<typeof loadAgentConfig>): boolean {
  return Boolean(agent.hasApiKey && agent.provider !== 'deepseek');
}

/**
 * 按给定的智能体配置 + 向量独立配置解析 Embedding 配置（供设置弹窗未保存时预览/测试）：
 * 独立配置了 Key 时返回完整配置；否则返回 null，由后端回退复用模型配置的 Key 或环境变量。
 */
export function resolveEmbeddingConfigFrom(agent: ReturnType<typeof loadAgentConfig>, user: RagUserConfig): RagEmbeddingConfig | null {
  if (user.apiKey.trim()) {
    const p = RAG_PROVIDERS[user.provider] ?? RAG_PROVIDERS.dashscope;
    const baseUrl = user.baseUrl.trim() || p.baseUrl;
    const model = user.model.trim() || p.model;
    if (!baseUrl || !model) return null;
    return { apiKey: user.apiKey.trim(), baseUrl, model, dimensions: 1024 };
  }
  void agent;
  return null;
}

/** 解析实际发给后端的 Embedding 配置；未独立配置返回 null（后端自动回退） */
export function resolveEmbeddingConfig(): RagEmbeddingConfig | null {
  return resolveEmbeddingConfigFrom(loadAgentConfig(), loadRagUserConfig());
}

// ---------- 后端接口 ----------

interface ApiResult<T> {
  code: number;
  message: string;
  data: T;
}

export interface RagChunk {
  sourceType: string;
  sourceId: string;
  title: string;
  content: string;
  route: string;
  chunkIndex: number;
}

export interface RagSearchHit {
  projectCode: string;
  sourceType: string;
  sourceId: string;
  title: string;
  content: string;
  route: string;
  score: number;
}

export interface RagSearchResp {
  hits: RagSearchHit[];
  model: string;
  dimensions: number;
}

export interface RagIngestResp {
  projectCode: string;
  chunks: number;
  model: string;
  dimensions: number;
  /** 复用已有向量的分块数（内容未变化，后端跳过 Embedding） */
  reused?: number;
  /** 本次新调用 Embedding 向量化的分块数 */
  embedded?: number;
}

/** 单批提交的分块数：分批写入避免超大请求体长时间阻塞页面，同时让每批都能复用前一批落库的向量 */
const INGEST_BATCH_SIZE = 120;

function ragChunkKey(c: RagChunk): string {
  return `${c.sourceType}|${c.sourceId}|${c.chunkIndex}`;
}

export interface RagSyncProgress {
  done: number;
  total: number;
  reused: number;
  embedded: number;
}

export interface RagStats {
  total: number;
  projects: Array<{ projectCode: string; chunks: number; updatedAt: string | null }>;
  embeddingConfigured: boolean;
  model: string | null;
  dimensions: number;
}

async function ragFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api/v1/rag${path}`, {
    ...init,
    headers: authHeaders({ 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) }),
  });
  const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
  if (res.status === 401 || json?.code === 401) {
    window.dispatchEvent(new CustomEvent('trace-auth-expired'));
  }
  if (!res.ok || !json || json.code !== 200) {
    throw new Error(json?.message || `请求失败（HTTP ${res.status}）`);
  }
  return json.data;
}

function requireEmbedding(): RagEmbeddingConfig | null {
  const cfg = resolveEmbeddingConfig();
  if (cfg) return cfg;
  // 未单独配置 Embedding 时，后端会回退复用智能体模型配置的 Key（非 deepseek 服务商）或环境变量
  const agent = loadAgentConfig();
  if (canReuseAgentKey(agent)) return null;
  throw new Error('未配置向量模型（Embedding）：请在智能体设置的「向量检索」里填写 API Key，或使用非 DeepSeek 的对话模型自动复用其 Key');
}

export async function ragStats(projectCode?: string): Promise<RagStats> {
  const qs = projectCode ? `?projectCode=${encodeURIComponent(projectCode)}` : '';
  return ragFetch<RagStats>(`/stats${qs}`);
}

export async function ragTest(cfg?: RagEmbeddingConfig): Promise<{ ok: boolean; model: string; dimensions: number; latencyMs: number }> {
  return ragFetch('/test', {
    method: 'POST',
    body: JSON.stringify(cfg ?? resolveEmbeddingConfig() ?? {}),
  });
}

export async function ragDeleteProject(projectCode: string): Promise<void> {
  await ragFetch(`/project/${encodeURIComponent(projectCode)}`, { method: 'DELETE' });
}

// ---------- 分块与同步 ----------

/** 参与向量化的知识类型（字段类已包含在接口正文里，不单独分块，避免索引过大） */
const RAG_TYPES: KnowledgeType[] = ['project', 'interface', 'change', 'flow', 'term', 'adr', 'runbook', 'page', 'module', 'code', 'table'];

/** 把若干行文本装进不超过 maxLen 字的多个块（首行是块头，每块都带块头） */
function packLines(header: string, lines: string[], maxLen = 3800): string[] {
  const out: string[] = [];
  let cur = header;
  for (const line of lines) {
    if (cur.length + line.length + 1 > maxLen && cur !== header) {
      out.push(cur);
      cur = header;
    }
    cur += '\n' + line;
  }
  out.push(cur);
  return out;
}

/**
 * 源码线索切块：按「主题 + 文件」聚合，每个文件一个块（超长按行续块，chunkIndex 递增）。
 * sourceId 仍指向该主题的源码线索知识条目（code:项目:主题），保证语义命中能映射回知识条目与代码页深链。
 */
function buildCodeChunks(projectCode?: string): RagChunk[] {
  const out: RagChunk[] = [];
  const projects = getAllProjects().filter((p) => !projectCode || p.projectCode === projectCode);
  for (const p of projects) {
    const code = p.projectCode;
    const byTopic = new Map<string, Map<string, CodeEvidence[]>>();
    for (const ev of p.codeEvidence ?? []) {
      const topic = ev.topic || '其他';
      const file = ev.file || '未知文件';
      const fm = byTopic.get(topic) ?? new Map<string, CodeEvidence[]>();
      const arr = fm.get(file) ?? [];
      arr.push(ev);
      fm.set(file, arr);
      byTopic.set(topic, fm);
    }
    for (const [topic, fm] of byTopic.entries()) {
      let chunkIndex = 0;
      const route = `/projects/${code}/code?topic=${encodeURIComponent(topic)}`;
      for (const [file, list] of fm.entries()) {
        const sorted = [...list].sort((a, b) => a.line - b.line);
        const header = `项目：${p.projectName}（${code}）· 源码线索 · 主题：${topic} · 文件：${file} · 命中 ${sorted.length} 处`;
        const lines = sorted.map((e) => `L${e.line} [${e.term}] ${e.snippet}`);
        for (const content of packLines(header, lines)) {
          out.push({
            sourceType: 'code',
            sourceId: `code:${code}:${topic}`,
            title: `${topic} · ${file}`,
            content: content.slice(0, 4000),
            route,
            chunkIndex: chunkIndex++,
          });
        }
      }
    }
  }
  return out;
}

/**
 * 把知识单元转成向量分块（单块正文截断到 4000 字）：
 * 普通知识单元一条一块；源码线索改为按「主题 + 文件」切块，便于语义检索定位到具体文件与行号。
 */
export function buildRagChunks(projectCode?: string): RagChunk[] {
  const chunks: RagChunk[] = getKnowledgeItems(projectCode)
    .filter((i) => RAG_TYPES.includes(i.type) && i.type !== 'code')
    .map((i) => ({
      sourceType: i.type,
      sourceId: i.key,
      title: i.title,
      content: [i.subtitle, i.body].filter(Boolean).join('\n').slice(0, 4000),
      route: i.route,
      chunkIndex: 0,
    }));
  chunks.push(...buildCodeChunks(projectCode));
  return chunks;
}

export interface RagProjectStatus {
  chunks: number;
  updatedAt: number;
  model?: string;
}

export function loadRagStatus(): Record<string, RagProjectStatus> {
  try {
    const raw = localStorage.getItem(RAG_STATUS_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? (obj as Record<string, RagProjectStatus>) : {};
  } catch {
    return {};
  }
}

function saveRagStatus(map: Record<string, RagProjectStatus>) {
  try {
    localStorage.setItem(RAG_STATUS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * 同步单个项目的向量索引（增量 + 分批）：
 *  - 按每批 INGEST_BATCH_SIZE 个分块提交，后端按内容哈希复用未变化分块的已有向量，只对新增/变化分块调用 Embedding；
 *  - 每批写入后让出主线程，页面保持可响应；
 *  - 最后一批携带全量分块键，由后端清理已不存在的旧分块。
 */
export async function syncProjectRag(
  projectCode: string,
  onProgress?: (p: RagSyncProgress) => void,
): Promise<RagIngestResp> {
  const embedding = requireEmbedding();
  const chunks = buildRagChunks(projectCode);
  if (chunks.length === 0) {
    throw new Error('该项目暂无可向量化的知识档案');
  }
  const keepKeys = chunks.map(ragChunkKey);
  const totalBatches = Math.ceil(chunks.length / INGEST_BATCH_SIZE);
  let reused = 0;
  let embedded = 0;
  let done = 0;
  let model = '';
  let dimensions = 0;
  for (let b = 0; b < totalBatches; b++) {
    const batch = chunks.slice(b * INGEST_BATCH_SIZE, (b + 1) * INGEST_BATCH_SIZE);
    const isLast = b === totalBatches - 1;
    const resp = await ragFetch<RagIngestResp>('/ingest', {
      method: 'POST',
      body: JSON.stringify({
        projectCode,
        chunks: batch,
        embedding,
        append: true,
        prune: isLast,
        keepKeys: isLast ? keepKeys : undefined,
      }),
    });
    reused += resp.reused ?? 0;
    embedded += resp.embedded ?? 0;
    model = resp.model;
    dimensions = resp.dimensions;
    done += batch.length;
    onProgress?.({ done, total: chunks.length, reused: resp.reused ?? 0, embedded: resp.embedded ?? 0 });
    // 让出主线程，避免连续同步阻塞页面交互
    await new Promise((r) => setTimeout(r, 0));
  }
  const result: RagIngestResp = { projectCode, chunks: chunks.length, model, dimensions, reused, embedded };
  const status = loadRagStatus();
  status[projectCode] = { chunks: result.chunks, updatedAt: Date.now(), model: result.model };
  saveRagStatus(status);
  return result;
}

/** 同步全部项目的向量索引（逐项目增量同步，项目之间让出主线程） */
export async function syncAllRag(
  onProgress?: (done: number, total: number, projectCode: string, detail?: string) => void,
): Promise<{ projects: number; chunks: number; failed: Array<{ projectCode: string; error: string }> }> {
  requireEmbedding();
  const projects = getAllProjects();
  let chunks = 0;
  const failed: Array<{ projectCode: string; error: string }> = [];
  for (let i = 0; i < projects.length; i++) {
    const code = projects[i].projectCode;
    onProgress?.(i, projects.length, code);
    try {
      const r = await syncProjectRag(code, (p) => {
        onProgress?.(i, projects.length, code, `分块 ${p.done}/${p.total}（复用 ${p.reused}，新向量化 ${p.embedded}）`);
      });
      chunks += r.chunks;
    } catch (e) {
      failed.push({ projectCode: code, error: (e as Error).message });
    }
    // 项目之间让出主线程，保持界面可响应
    await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(projects.length, projects.length, '');
  return { projects: projects.length - failed.length, chunks, failed };
}

/** 清理项目向量索引（删除项目时调用，失败忽略） */
export async function removeProjectRag(projectCode: string): Promise<void> {
  try {
    await ragDeleteProject(projectCode);
  } catch {
    // 后端不可用或未构建过索引时忽略
  }
  const status = loadRagStatus();
  if (status[projectCode]) {
    delete status[projectCode];
    saveRagStatus(status);
  }
}

// ---------- 语义检索与混合检索 ----------

async function semanticSearch(
  query: string,
  opts: { projectCode?: string; sourceTypes?: string[]; topK?: number },
): Promise<RagSearchHit[]> {
  const embedding = requireEmbedding();
  const resp = await ragFetch<RagSearchResp>('/search', {
    method: 'POST',
    body: JSON.stringify({
      query,
      projectCode: opts.projectCode,
      sourceTypes: opts.sourceTypes && opts.sourceTypes.length > 0 ? opts.sourceTypes : undefined,
      topK: opts.topK ?? 8,
      embedding,
    }),
  });
  return resp.hits ?? [];
}

export interface HybridSearchResult {
  hits: SearchHit[];
  /** 本次结果是否融合了向量语义召回 */
  semantic: boolean;
  /** 本次结果是否包含结构化精确命中（编号/路径/文件/标识符） */
  structured?: boolean;
  /** 向量检索失败原因（降级为关键词检索时给出，不阻塞主流程） */
  error?: string;
}

export interface StructuredHit {
  item: KnowledgeItem;
  /** 命中原因（如：编号 CHG-20261214-002、路径 /a/b、文件 Xxx.java） */
  reason: string;
  boost: number;
}

const STOP_IDENT = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'http', 'https', 'json', 'null', 'true', 'false',
  'const', 'return', 'class', 'public', 'private', 'void', 'string', 'number', 'boolean', 'function',
]);

/** 从查询里抽取结构化线索：接口路径 / 业务编号 / 文件名 / 代码标识符 */
export function extractStructuredClues(query: string): { paths: string[]; codes: string[]; files: string[]; idents: string[] } {
  const paths = Array.from(new Set((query.match(/(?:^|[\s"'(（，,：:])(\/[A-Za-z0-9_\-{}/.]+)/g) ?? [])
    .map((m) => m.replace(/^[\s"'(（，,：:]+/, ''))
    .filter((x) => x.length >= 2 && x !== '/' && !/^\/(?:projects|api\/v1)(?:\/|$)/.test(x))));
  const codes = Array.from(new Set((query.match(/\b(?:API|CHG|ADR|CODE)-[A-Za-z0-9_-]+\b/gi) ?? []).map((x) => x.toUpperCase())));
  const files = Array.from(new Set(query.match(/[A-Za-z0-9_./-]+\.(?:java|kt|ts|tsx|js|jsx|vue|xml|yml|yaml|sql|py|go|json|properties)\b/gi) ?? []));
  const idents = Array.from(new Set((query.match(/[A-Za-z_][A-Za-z0-9_]{3,}/g) ?? [])
    .filter((w) => !STOP_IDENT.has(w.toLowerCase()) && !codes.includes(w.toUpperCase()) && !files.includes(w))));
  return { paths, codes, files, idents };
}

/**
 * 结构化精确命中（第一路检索，不依赖分词与向量）：
 * 查询里出现接口编号（API-xxx）/ 变更编号（CHG-xxx）/ 接口路径（/a/b）/ 文件名（Xxx.java）/ 代码标识符时，
 * 直接按档案字段精确匹配并给出高权重，解决"编号、路径、方法名查不到或排不到前面"的问题。
 */
export function structuredSearch(
  query: string,
  opts: { type?: KnowledgeType | 'all'; limit?: number; project?: string } = {},
): StructuredHit[] {
  const { type = 'all', limit = 10, project } = opts;
  const clues = extractStructuredClues(query);
  if (clues.paths.length === 0 && clues.codes.length === 0 && clues.files.length === 0 && clues.idents.length === 0) return [];
  const items = getKnowledgeItems(project);
  const out: StructuredHit[] = [];
  for (const item of items) {
    if (type !== 'all' && item.type !== type) continue;
    if (project && item.projectCode !== project) continue;
    let boost = 0;
    const reasons: string[] = [];
    const codeUpper = (item.code || '').toUpperCase();
    const kwLower = item.keywords.toLowerCase();
    const titleLower = item.title.toLowerCase();
    const bodyLower = item.body.toLowerCase();
    for (const c of clues.codes) {
      if (codeUpper === c) {
        boost += 100;
        reasons.push(`编号 ${c}`);
      } else if (codeUpper.startsWith(c) || item.keywords.toUpperCase().includes(c)) {
        boost += 60;
        reasons.push(`编号 ${c}`);
      }
    }
    for (const p of clues.paths) {
      const apiPath = (item.apiPath || '').toLowerCase();
      const pl = p.toLowerCase();
      if (apiPath && (apiPath === pl || apiPath.endsWith(pl) || pl.endsWith(apiPath))) {
        boost += 70;
        reasons.push(`路径 ${p}`);
      } else if (item.type === 'page' && bodyLower.includes(pl)) {
        boost += 30;
        reasons.push(`页面调用 ${p}`);
      }
    }
    for (const f of clues.files) {
      const fl = f.toLowerCase();
      const base = fl.split('/').pop() || fl;
      if (bodyLower.includes(fl) || kwLower.includes(fl) || (base.length >= 5 && bodyLower.includes(base))) {
        boost += item.type === 'code' ? 60 : 45;
        reasons.push(`文件 ${f}`);
      }
    }
    for (const id of clues.idents) {
      const il = id.toLowerCase();
      if (kwLower.includes(il) || titleLower.includes(il)) {
        boost += 28;
        reasons.push(`标识符 ${id}`);
      } else if (bodyLower.includes(il)) {
        boost += 10;
      }
    }
    if (boost > 0) out.push({ item, reason: Array.from(new Set(reasons)).join('、'), boost });
  }
  return out.sort((a, b) => b.boost - a.boost).slice(0, limit);
}

/**
 * 三路混合检索：
 *  1) 结构化精确命中（编号 / 路径 / 文件名 / 标识符，最高权重）；
 *  2) 关键词检索（中文分词 + 字段加权 + IDF）；
 *  3) 向量语义检索（pgvector 相似度，叠加加分）。
 * 三路结果按知识条目合并累加分数后排序；未配置 Embedding 或后端不可用时自动降级为前两路。
 */
export async function hybridSearch(
  query: string,
  opts: { type?: KnowledgeType | 'all'; limit?: number; project?: string } = {},
): Promise<HybridSearchResult> {
  const { type = 'all', limit = 10, project } = opts;
  const kw = searchKnowledge(query, { type, limit: limit * 2, project });
  const exact = structuredSearch(query, { type, limit, project });
  const structured = exact.length > 0;

  const merged = new Map<string, SearchHit>();
  for (const h of kw) merged.set(h.key, { ...h });
  for (const eh of exact) {
    const reasons = eh.reason ? eh.reason.split('、').filter(Boolean) : [];
    const cur = merged.get(eh.item.key);
    if (cur) {
      cur.score += eh.boost;
      cur.matched = Array.from(new Set([...(cur.matched ?? []), ...reasons]));
    } else {
      merged.set(eh.item.key, {
        ...eh.item,
        score: eh.boost,
        matched: reasons,
        snippet: eh.item.body.replace(/\s+/g, ' ').slice(0, 150),
      });
    }
  }
  const finalize = (): SearchHit[] => [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit);

  if (!resolveEmbeddingConfig()) {
    return { hits: finalize(), semantic: false, structured };
  }
  try {
    const sourceTypes = type === 'all' ? undefined : [type];
    let semHits = await semanticSearch(query, { projectCode: project, sourceTypes, topK: Math.min(20, limit) });
    if (semHits.length === 0 && project) {
      semHits = await semanticSearch(query, { sourceTypes, topK: Math.min(20, limit) });
    }
    if (semHits.length === 0) {
      return { hits: finalize(), semantic: true, structured };
    }
    const byKey = new Map(getKnowledgeItems().map((i) => [i.key, i]));
    for (const sh of semHits) {
      const item = byKey.get(sh.sourceId);
      if (!item) continue;
      if (type !== 'all' && item.type !== type) continue;
      const sim = Math.max(0, Math.min(1, sh.score ?? 0));
      const cur = merged.get(item.key);
      if (cur) {
        cur.score += sim * 40;
      } else {
        merged.set(item.key, {
          ...item,
          score: sim * 40,
          matched: [],
          snippet: (sh.content || item.body).replace(/\s+/g, ' ').slice(0, 150),
        });
      }
    }
    return { hits: finalize(), semantic: true, structured };
  } catch (e) {
    return { hits: finalize(), semantic: false, structured, error: (e as Error).message };
  }
}

export interface RagAnswerResult extends AnswerResult {
  /** 是否用到了向量语义召回 */
  semantic?: boolean;
  /** 回答模式说明（展示在消息下方） */
  note?: string;
}

function toCitationOf(item: KnowledgeItem): AnswerCitation {
  return { key: item.key, type: item.type, code: item.code, label: item.title, route: item.route };
}

/**
 * 本地问答（向量 RAG 增强）：
 * 1) 先跑关键词抽取式问答；
 * 2) 配置了 Embedding 时再做向量语义检索：关键词没命中时直接用语义 Top1 生成带出处回答；
 *    关键词命中时把语义相关条目补充为额外出处，相似度高且不是同一条时加一条"语义相关"要点；
 * 3) 向量检索失败/未配置时静默降级为纯关键词问答。
 */
export async function answerQuestionRag(query: string, projectCode?: string): Promise<RagAnswerResult> {
  const kw = answerQuestion(query, projectCode);
  // 结构化精确命中（编号/路径/文件/标识符）：关键词没命中时直接用它兜底，命中时补充出处
  const exact = structuredSearch(query, { limit: 4, project: projectCode });
  const kwEmpty0 = kw.citations.length === 0 || kw.answer.startsWith('没有在追溯库中找到');
  let baseResult: RagAnswerResult = kw;
  if (exact.length > 0) {
    const have = new Set(kw.citations.map((c) => c.key));
    const extra = exact.filter((e) => !have.has(e.item.key)).slice(0, 3).map((e) => toCitationOf(e.item));
    if (kwEmpty0) {
      const top = exact[0];
      const base = answerFromKnowledgeItem(top.item);
      baseResult = {
        ...base,
        citations: [...base.citations, ...exact.slice(1, 4).map((e) => toCitationOf(e.item))],
        note: `结构化精确命中：${top.reason || '编号/路径/文件名'}`,
      };
    } else if (extra.length > 0) {
      baseResult = {
        ...kw,
        citations: [...kw.citations, ...extra],
        note: '关键词 + 结构化精确命中',
      };
    }
  }
  if (!resolveEmbeddingConfig()) return baseResult;
  const kwRes = baseResult;
  try {
    // 严格项目隔离：传入项目编码时绝不跨项目兜底
    const semHits = await semanticSearch(query, { projectCode, topK: 5 });
    if (semHits.length === 0) return kwRes;
    const byKey = new Map(getKnowledgeItems().map((i) => [i.key, i]));
    const mapped = semHits
      .map((h) => ({ hit: h, item: byKey.get(h.sourceId) }))
      .filter((x): x is { hit: RagSearchHit; item: KnowledgeItem } => Boolean(x.item));
    if (mapped.length === 0) return kwRes;

    const top = mapped[0];
    const kwEmpty = kwRes.citations.length === 0 || kwRes.answer.startsWith('没有在追溯库中找到');
    if (kwEmpty) {
      const base = answerFromKnowledgeItem(top.item);
      const extra = mapped.slice(1, 4).map((x) => toCitationOf(x.item));
      return {
        ...base,
        answer: base.answer,
        citations: [...base.citations, ...extra],
        semantic: true,
        note: `向量语义检索命中 · 相似度 ${Math.round((top.hit.score ?? 0) * 100)}%`,
      };
    }

    const have = new Set(kwRes.citations.map((c) => c.key));
    const extraItems = mapped.map((x) => x.item).filter((it) => !have.has(it.key));
    const extraCitations = extraItems.slice(0, 3).map(toCitationOf);
    const bullets = [...(kwRes.bullets ?? [])];
    if (top.item.key !== kwRes.citations[0]?.key && (top.hit.score ?? 0) >= 0.55) {
      bullets.push(`语义相关：${top.item.title}（${top.item.subtitle}，相似度 ${Math.round((top.hit.score ?? 0) * 100)}%）`);
    }
    return {
      ...kwRes,
      bullets,
      citations: [...kwRes.citations, ...extraCitations],
      semantic: extraCitations.length > 0 || bullets.length > (kwRes.bullets?.length ?? 0),
      note: extraCitations.length > 0 ? '关键词 + 向量语义混合检索' : '关键词检索（向量未发现更多相关）',
    };
  } catch {
    return kwRes;
  }
}
