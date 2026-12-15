/**
 * 统一知识检索层：把项目档案/接口/变更/术语/模块/ADR/运维/字段/业务链路
 * 全部拆成可检索的知识单元，提供：
 *  1) searchKnowledge —— 关键词检索（中文bigram + 英文/编号分词 + 字段加权 + IDF + 片段）
 *  2) answerQuestion  —— 本地检索增强问答（抽取式回答 + 强制附引用，不编造）
 *  3) runInspection   —— 规则巡检（找出档案缺口，对应"巡检智能体"的离线版）
 *
 * 说明：该层是 AI 能力的"检索底座"。接入大模型后，answerQuestion 的检索结果
 * 可直接作为 Prompt 上下文交给 /api/ai/ask，前端交互与引用协议保持不变。
 */
import {
  projectArchives,
  interfaceArchives,
  changeRecords,
  opsRunbooks,
  businessFlows,
} from '@/api/mock';
import type { ChangeRecord, InterfaceArchive } from '@/types';
import { DEFAULT_PROJECT_CODE } from '@/lib/project';

export type KnowledgeType =
  | 'interface'
  | 'change'
  | 'term'
  | 'module'
  | 'adr'
  | 'runbook'
  | 'field'
  | 'flow'
  | 'project';

export interface KnowledgeItem {
  /** 全局唯一键：type:业务ID */
  key: string;
  /** 所属项目编码（用于项目内检索范围限定） */
  projectCode: string;
  type: KnowledgeType;
  /** 展示用业务编号，如 API-CHAT-001 / CHG-20261214-002 / ADR-0003 */
  code: string;
  title: string;
  subtitle: string;
  /** 可检索正文 */
  body: string;
  /** 高权重关键词（编号/路径/commit/别名），空格分隔 */
  keywords: string;
  /** 点击后跳转的深链，能自动打开对应详情 */
  route: string;
}

/** 各类型展示元信息（标签名与色系 class） */
export const KNOWLEDGE_TYPE_META: Record<KnowledgeType, { label: string; badge: string }> = {
  interface: { label: '接口', badge: 'bg-success/10 text-success' },
  change: { label: '变更', badge: 'bg-primary/10 text-primary' },
  term: { label: '术语', badge: 'bg-warning/10 text-warning' },
  module: { label: '模块', badge: 'bg-secondary text-secondary-foreground' },
  adr: { label: '架构决策', badge: 'bg-purple-500/10 text-purple-600' },
  runbook: { label: '运维', badge: 'bg-destructive/10 text-destructive' },
  field: { label: '字段', badge: 'bg-muted text-muted-foreground' },
  flow: { label: '业务链路', badge: 'bg-sky-500/10 text-sky-600' },
  project: { label: '项目', badge: 'bg-primary/10 text-primary' },
};

const project = projectArchives[0];

/** 构建全量知识索引（模块加载时执行一次） */
function buildKnowledgeIndex(): KnowledgeItem[] {
  const items: Array<Omit<KnowledgeItem, 'projectCode'>> = [];

  // 1) 项目级档案
  if (project) {
    const glossaryText = (project.glossary ?? []).map((g) => `${g.term}：${g.meaning}`).join('\n');
    const modulesText = (project.modules ?? []).map((m) => `${m.name}：${m.desc}（负责人${m.owner}）`).join('\n');
    const adrText = (project.adrs ?? []).map((a) => `${a.code} ${a.title}：决策${a.decision}；原因${a.reason}`).join('\n');
    items.push({
      key: `project:${project.projectCode}`,
      type: 'project',
      code: project.projectCode,
      title: project.projectName,
      subtitle: `${project.owner} · ${project.moduleCount}个模块 · ${project.status}`,
      body: [
        project.description,
        project.architecture ?? '',
        project.techStack.join(' '),
        (project.dependencies ?? []).join('\n'),
        (project.setupSteps ?? []).join('\n'),
        project.accessEntry ?? '',
        glossaryText,
        modulesText,
        adrText,
      ].join('\n'),
      keywords: `${project.projectCode} ${project.owner} ${project.techStack.join(' ')}`,
      route: `/projects/${project.projectCode}`,
    });

    // 2) 术语表
    (project.glossary ?? []).forEach((g) => {
      items.push({
        key: `term:${g.term}`,
        type: 'term',
        code: `TERM-${g.term}`,
        title: g.term,
        subtitle: `术语 · ${g.meaning}`,
        body: g.meaning,
        keywords: `术语 ${g.term}`,
        route: `/projects/${project.projectCode}/glossary`,
      });
    });

    // 3) 模块地图
    (project.modules ?? []).forEach((m) => {
      items.push({
        key: `module:${m.name}`,
        type: 'module',
        code: `MOD-${m.name}`,
        title: m.name,
        subtitle: `模块 · 负责人${m.owner}`,
        body: `${m.desc}。负责人：${m.owner}`,
        keywords: `模块 ${m.name} ${m.owner}`,
        route: `/projects/${project.projectCode}/architecture`,
      });
    });

    // 4) 架构决策 ADR
    (project.adrs ?? []).forEach((a) => {
      items.push({
        key: `adr:${a.code}`,
        type: 'adr',
        code: a.code,
        title: a.title,
        subtitle: `架构决策 · ${a.decision}`,
        body: `决策：${a.decision}\n原因：${a.reason}`,
        keywords: `${a.code} ADR 架构决策 ${a.title}`,
        route: `/projects/${project.projectCode}/adr`,
      });
    });
  }

  // 5) 接口档案
  interfaceArchives.forEach((a) => {
    items.push({
      key: `interface:${a.interfaceId}`,
      type: 'interface',
      code: a.interfaceId,
      title: a.name,
      subtitle: `${a.method} ${a.path} · ${a.module} · ${a.owner}`,
      body: [
        a.summary,
        a.detailRules,
        `调用：${a.calls.join('、')}`,
        `被调用：${a.calledBy.join('、')}`,
        `关联数据表：${a.relatedTables.join('、')}`,
        `状态：${a.status}；负责人：${a.owner}；所属模块：${a.module}`,
      ].join('\n'),
      keywords: `${a.interfaceId} ${a.path} ${a.method} ${a.module} ${a.name}`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/interfaces?open=${a.interfaceId}`,
    });
  });

  // 6) 变更记录
  changeRecords.forEach((c) => {
    items.push({
      key: `change:${c.changeNo}`,
      type: 'change',
      code: c.changeNo,
      title: c.summary,
      subtitle: `${c.changeType} · ${c.author} · ${c.status} · ${c.createdAt.slice(0, 10)}`,
      body: [
        `为什么改：${c.reason}`,
        `需求来源：${c.source}`,
        `需求提出人：${c.requester}`,
        `代码改动人：${c.author}`,
        `评审人：${c.reviewer || '待指定'}`,
        `Commit：${c.commitHash}（分支 ${c.branch}）`,
        `受影响接口：${c.affectedApis.join('、')}`,
        c.affectedPages?.length ? `受影响页面：${c.affectedPages.join('、')}` : '',
        c.breaking ? '破坏性变更' : '',
        c.notes ? `注意事项与已知坑：${c.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      keywords: `${c.changeNo} ${c.commitHash} ${c.branch} ${c.affectedApis.join(' ')} ${c.changeType}`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/changes?open=${c.changeNo}`,
    });
  });

  // 7) 运维手册
  opsRunbooks.forEach((r) => {
    items.push({
      key: `runbook:${r.id}`,
      type: 'runbook',
      code: `RUNBOOK-${r.id}`,
      title: r.title,
      subtitle: `运维手册 · ${r.category} · 严重度${r.severity} · ${r.owner}`,
      body: r.content,
      keywords: `运维手册 runbook ${r.category} ${r.title} ${r.severity}`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/ops?open=${r.id}`,
    });
  });

  // 8) 字段字典：遍历每个接口档案上的 fields
  interfaceArchives.forEach((a) => {
    (a.fields ?? []).forEach((f) => {
      items.push({
        key: `field:${a.interfaceId}:${f.name}`,
        type: 'field',
        code: `FIELD-${f.name}`,
        title: f.name,
        subtitle: `字段 · ${f.type} · ${f.required ? '必填' : '选填'} · ${a.name}`,
        body: `${f.description}（所属接口：${a.name} ${a.interfaceId}）`,
        keywords: `字段字典 参数 ${f.name} ${a.interfaceId} ${a.name}`,
        route: `/projects/${DEFAULT_PROJECT_CODE}/interfaces?open=${a.interfaceId}`,
      });
    });
  });

  // 9) 业务链路
  businessFlows.forEach((f) => {
    items.push({
      key: `flow:${f.id}`,
      type: 'flow',
      code: f.id,
      title: f.name,
      subtitle: `业务链路 · ${f.steps.length}个环节`,
      body: [
        f.summary,
        ...f.steps.map(
          (s) => `${s.label}：${s.desc}${s.interfaceId ? `（接口 ${s.interfaceId}）` : ''}${s.changeNo ? `（变更 ${s.changeNo}）` : ''}`,
        ),
      ].join('\n'),
      keywords: `${f.id} 业务链路 流程 链路 ${f.steps.map((s) => s.label).join(' ')}`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/flows`,
    });
  });

  return items.map((i) => ({ ...i, projectCode: DEFAULT_PROJECT_CODE }));
}

const INDEX: KnowledgeItem[] = buildKnowledgeIndex();

/** 停用词：问句里的虚词与高频疑问词，避免拉低检索精度 */
const STOP_WORDS = new Set([
  '为什么', '什么', '怎么', '哪些', '哪个', '哪里', '如何', '是否', '这个', '那个', '一下', '请问', '帮我',
  '看看', '查一下', '有关', '相关', '以及', '可以', '需要', '的话', '我们', '他们', '有没有', '是多少',
  '是什么', '是谁', '怎么改', '怎么用', '是什么原因', '为什么改', '吗', '呢', '的', '了', '和', '与', '及',
]);

/** 分词：英文/编号按词切分（并拆出编号分段），中文取整段 + 相邻二字bigram */
export function tokenize(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const m of lower.matchAll(/[a-z0-9][a-z0-9_\-./]*/g)) {
    const t = m[0];
    if (t.length >= 2) tokens.add(t);
    t.split(/[_\-./]/).forEach((seg) => {
      if (seg.length >= 2) tokens.add(seg);
    });
  }
  for (const m of lower.matchAll(/[\u4e00-\u9fa5]+/g)) {
    const seg = m[0];
    if (seg.length === 1) {
      tokens.add(seg);
      continue;
    }
    if (!STOP_WORDS.has(seg)) tokens.add(seg);
    for (let i = 0; i < seg.length - 1; i++) {
      const bi = seg.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) tokens.add(bi);
    }
  }
  return [...tokens];
}

/** 文档频率：用于IDF加权，让"接口"这类到处都有的词降权、"压缩"这类稀缺词升权 */
const DF = (() => {
  const df = new Map<string, number>();
  for (const item of INDEX) {
    const haystack = `${item.title} ${item.keywords} ${item.subtitle} ${item.body}`.toLowerCase();
    const seen = new Set(tokenize(haystack));
    seen.forEach((t) => df.set(t, (df.get(t) ?? 0) + 1));
  }
  return df;
})();

function idf(token: string): number {
  const df = DF.get(token) ?? 0;
  if (df === 0) return 0;
  return Math.log(1 + INDEX.length / (1 + df)) + 0.25;
}

export interface SearchHit extends KnowledgeItem {
  score: number;
  /** 命中的查询词（用于高亮，按长度降序） */
  matched: string[];
  /** 正文命中片段（无正文命中时取正文开头） */
  snippet: string;
}

/** 从正文截取命中片段，前后各留上下文 */
function buildSnippet(item: KnowledgeItem, matched: string[]): string {
  const body = item.body.replace(/\s+/g, ' ').trim();
  const lower = body.toLowerCase();
  const ordered = [...matched].sort((a, b) => b.length - a.length);
  let hitIndex = -1;
  let hitLen = 0;
  for (const t of ordered) {
    if (t.length < 2) continue;
    const idx = lower.indexOf(t.toLowerCase());
    if (idx >= 0) {
      hitIndex = idx;
      hitLen = t.length;
      break;
    }
  }
  if (hitIndex < 0) return body.length > 96 ? `${body.slice(0, 96)}…` : body;
  const start = Math.max(0, hitIndex - 36);
  const end = Math.min(body.length, hitIndex + hitLen + 72);
  return `${start > 0 ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`;
}

/**
 * 统一检索：字段加权（标题 > 编号/关键词 > 副标题 > 正文）+ IDF + 整句命中加分
 * @param query 用户输入
 * @param opts.type 限定类型（默认全类型）
 */
export function searchKnowledge(
  query: string,
  opts: { type?: KnowledgeType | 'all'; limit?: number; project?: string } = {},
): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = tokenize(q).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const { type = 'all', limit = 30, project } = opts;

  const hits: SearchHit[] = [];
  for (const item of INDEX) {
    if (type !== 'all' && item.type !== type) continue;
    if (project && item.projectCode !== project) continue;
    const title = item.title.toLowerCase();
    const subtitle = item.subtitle.toLowerCase();
    const keywords = item.keywords.toLowerCase();
    const body = item.body.toLowerCase();
    let score = 0;
    const matched = new Set<string>();

    // 整句命中：优先级最高
    if (title.includes(q)) {
      score += 20;
      matched.add(q);
    }
    if (keywords.includes(q)) {
      score += 16;
      matched.add(q);
    }
    if (body.includes(q)) {
      score += 7;
      matched.add(q);
    }

    for (const t of tokens) {
      const w = idf(t);
      if (w === 0) continue;
      let hit = false;
      if (title.includes(t)) {
        score += 11 * w;
        hit = true;
      }
      if (keywords.includes(t)) {
        score += 9 * w;
        hit = true;
      }
      if (subtitle.includes(t)) {
        score += 4 * w;
        hit = true;
      }
      if (body.includes(t)) {
        score += 2.6 * w;
        hit = true;
      }
      if (hit) matched.add(t);
    }

    if (score > 0) {
      const matchedList = [...matched].sort((a, b) => b.length - a.length);
      hits.push({ ...item, score, matched: matchedList, snippet: buildSnippet(item, matchedList) });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.title.length - b.title.length);
  return hits.slice(0, limit);
}

// ---------- 本地检索增强问答（抽取式，强制附引用） ----------

export interface AnswerCitation {
  key: string;
  type: KnowledgeType;
  code: string;
  label: string;
  route: string;
}

export interface AnswerResult {
  /** 主回答（来自档案原文的结构化抽取，不做无依据生成） */
  answer: string;
  /** 要点列表 */
  bullets: string[];
  /** 引用出处，可点击跳转 */
  citations: AnswerCitation[];
}

const changeByNo = new Map<string, ChangeRecord>(changeRecords.map((c) => [c.changeNo, c]));
const interfaceById = new Map<string, InterfaceArchive>(interfaceArchives.map((a) => [a.interfaceId, a]));

function toCitation(item: KnowledgeItem): AnswerCitation {
  return { key: item.key, type: item.type, code: item.code, label: item.title, route: item.route };
}

function answerFromItem(item: KnowledgeItem): AnswerResult {
  const citations = [toCitation(item)];
  switch (item.type) {
    case 'change': {
      const c = changeByNo.get(item.code);
      if (!c) break;
      return {
        answer: `变更 ${c.changeNo}「${c.summary}」\n\n为什么改：${c.reason}`,
        bullets: [
          `需求提出人：${c.requester}；代码改动人：${c.author}；评审人：${c.reviewer || '待指定'}`,
          `追溯锚点：commit ${c.commitHash}（分支 ${c.branch}）；状态：${c.status}`,
          c.notes ? `注意事项与已知坑：${c.notes}` : '暂未登记注意事项',
        ],
        citations,
      };
    }
    case 'interface': {
      const a = interfaceById.get(item.code);
      if (!a) break;
      return {
        answer: `${a.name}（${a.method} ${a.path}，${a.interfaceId}）\n\n${a.summary}`,
        bullets: [
          `业务规则：${a.detailRules}`,
          `调用了：${a.calls.join('、') || '无'}；被谁调用：${a.calledBy.join('、') || '无'}`,
          `关联数据表：${a.relatedTables.join('、') || '无'}；负责人：${a.owner}`,
        ],
        citations,
      };
    }
    case 'term':
      return {
        answer: `${item.title}：${item.body}`,
        bullets: ['术语解释来自项目档案「术语表」，可继续追问相关接口或变更。'],
        citations,
      };
    case 'adr':
      return {
        answer: `${item.code} ${item.title}`,
        bullets: item.body.split('\n'),
        citations,
      };
    case 'runbook':
      return {
        answer: `运维手册「${item.title}」：${item.subtitle.split(' · ')[1] ?? ''}`,
        bullets: item.body.split(/[；;]/).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        citations,
      };
    case 'flow':
      return {
        answer: `业务链路「${item.title}」`,
        bullets: item.body.split('\n').slice(1),
        citations,
      };
    case 'module':
      return { answer: `模块「${item.title}」：${item.body}`, bullets: [], citations };
    case 'field':
      return { answer: `字段 ${item.title}：${item.body}`, bullets: [], citations };
    default:
      break;
  }
  return { answer: `${item.title}：${item.body.slice(0, 160)}`, bullets: [], citations };
}

/**
 * 本地问答：先检索，再按命中类型做结构化抽取；命中不足时明确说"没找到"，绝不编造。
 */
export function answerQuestion(query: string): AnswerResult {
  const q = query.trim();
  if (!q) {
    return { answer: '请输入你想了解的业务逻辑、接口、变更或运维问题。', bullets: [], citations: [] };
  }
  const hits = searchKnowledge(q, { limit: 5 });
  if (hits.length === 0) {
    return {
      answer: `没有在追溯库中找到与「${q}」直接相关的内容。`,
      bullets: [
        '可以换一个更具体的词：接口名/接口ID、变更编号、commit hash、模块名、术语。',
        '试试搜：上下文压缩、流式问答、权限、RRF、回滚、限流。',
      ],
      citations: [],
    };
  }
  const primary = hits[0];
  const result = answerFromItem(primary);
  // 补充其他相关条目作为引用（最多4条），便于继续追溯
  const extra = hits
    .filter((h) => h.key !== primary.key)
    .slice(0, 3)
    .map(toCitation);
  return { ...result, citations: [...result.citations, ...extra] };
}

// ---------- 规则巡检（对应"巡检智能体"的离线可计算版） ----------

export interface InspectionFinding {
  id: string;
  level: 'warn' | 'info';
  title: string;
  detail: string;
  route?: string;
}

/** 基于档案数据的确定性巡检：找出缺变更、缺评审、缺字段字典等档案缺口 */
export function runInspection(): InspectionFinding[] {
  const findings: InspectionFinding[] = [];

  // 1) 有档案但没有任何变更记录的接口
  const apisWithoutChange = interfaceArchives.filter(
    (a) => !changeRecords.some((c) => c.affectedApis.includes(a.interfaceId)),
  );
  if (apisWithoutChange.length > 0) {
    findings.push({
      id: 'ins-api-no-change',
      level: 'info',
      title: `${apisWithoutChange.length}个接口档案没有关联任何变更记录`,
      detail: `${apisWithoutChange.map((a) => `${a.interfaceId} ${a.name}`).join('、')}。可能是确实未改动过，也可能是变更登记时漏填了受影响接口。`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/interfaces`,
    });
  }

  // 2) 缺少评审人的变更
  const changesWithoutReviewer = changeRecords.filter((c) => !c.reviewer);
  changesWithoutReviewer.forEach((c) => {
    findings.push({
      id: `ins-reviewer-${c.changeNo}`,
      level: 'warn',
      title: `变更 ${c.changeNo} 缺少评审人`,
      detail: `${c.summary}（${c.status}）。按生产机制，变更记录发布前必须有评审人把关。`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/changes?open=${c.changeNo}`,
    });
  });

  // 3) 缺少"注意事项"的变更
  const changesWithoutNotes = changeRecords.filter((c) => !c.notes);
  if (changesWithoutNotes.length > 0) {
    findings.push({
      id: 'ins-notes',
      level: 'info',
      title: `${changesWithoutNotes.length}条变更未登记注意事项与已知坑`,
      detail: changesWithoutNotes.map((c) => c.changeNo).join('、'),
      route: `/projects/${DEFAULT_PROJECT_CODE}/changes`,
    });
  }

  // 4) 字段字典覆盖不足
  const apisWithoutFields = interfaceArchives.filter((a) => (a.fields?.length ?? 0) === 0);
  if (apisWithoutFields.length > 0) {
    findings.push({
      id: 'ins-fields',
      level: 'info',
      title: `${apisWithoutFields.length}/${interfaceArchives.length}个接口还没有字段字典`,
      detail: `以下接口还没有字段字典：${apisWithoutFields.map((a) => a.interfaceId).join('、')}。建议从 DTO/OpenAPI 自动同步生成后人工补业务含义。`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/interfaces`,
    });
  }

  // 5) 变更未登记受影响页面
  const changesWithoutPages = changeRecords.filter((c) => !c.affectedPages || c.affectedPages.length === 0);
  if (changesWithoutPages.length > 0) {
    findings.push({
      id: 'ins-pages',
      level: 'info',
      title: `${changesWithoutPages.length}条变更未登记受影响页面`,
      detail: `受影响接口已登记，但前端页面维度缺失：${changesWithoutPages.map((c) => c.changeNo).join('、')}。接手前端排查时会缺一条线索。`,
      route: `/projects/${DEFAULT_PROJECT_CODE}/changes`,
    });
  }

  return findings;
}

/** 知识库规模统计（用于展示检索底座覆盖度） */
export function knowledgeStats(): { total: number; byType: Partial<Record<KnowledgeType, number>> } {
  const byType: Partial<Record<KnowledgeType, number>> = {};
  INDEX.forEach((i) => {
    byType[i.type] = (byType[i.type] ?? 0) + 1;
  });
  return { total: INDEX.length, byType };
}


// ---------- 问题追溯：用户提一个问题，快速回答"之前改过吗？相关业务逻辑是什么？" ----------

export interface TraceGroup {
  type: KnowledgeType;
  label: string;
  hits: SearchHit[];
}

export interface TraceResult {
  query: string;
  /** 一句话结论 */
  verdict: string;
  /** 是否找到相关变更 */
  hasChanges: boolean;
  /** 最近一次相关变更 */
  latestChange?: { changeNo: string; summary: string; author: string; date: string };
  groups: TraceGroup[];
}

/** 分组展示顺序：先回答"是否改过"，再回答"相关业务逻辑/链路/术语/运维" */
const TRACE_GROUP_ORDER: KnowledgeType[] = [
  'change', 'interface', 'flow', 'term', 'adr', 'module', 'runbook', 'field', 'project',
];

/**
 * 问题追溯：输入一句问题或业务关键词（如"上下文压缩为什么每轮触发"），
 * 返回：是否改过（相关变更+最近一次）+ 按类型分组的全部相关档案。
 */
export function traceQuestion(query: string, projectCode?: string): TraceResult {
  const q = query.trim();
  const hits = q ? searchKnowledge(q, { limit: 40, project: projectCode }) : [];

  const groups: TraceGroup[] = [];
  for (const type of TRACE_GROUP_ORDER) {
    const list = hits.filter((h) => h.type === type).slice(0, 6);
    if (list.length > 0) groups.push({ type, label: KNOWLEDGE_TYPE_META[type].label, hits: list });
  }

  const changeHits = hits.filter((h) => h.type === 'change');
  const relatedChanges = changeHits
    .map((h) => changeByNo.get(h.code))
    .filter((c): c is ChangeRecord => Boolean(c))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latestChange = relatedChanges[0];

  let verdict: string;
  if (!q) {
    verdict = '输入一个问题或业务关键词，看看它之前是否被改过、相关业务逻辑是什么。';
  } else if (latestChange) {
    verdict = `「${q}」相关变更共 ${relatedChanges.length} 条，最近一次是 ${latestChange.changeNo}（${latestChange.createdAt.slice(0, 10)}，${latestChange.author}）：${latestChange.summary}`;
  } else if (hits.length > 0) {
    verdict = `没有找到与「${q}」直接相关的变更记录；找到 ${hits.length} 条相关业务档案，建议从接口规则或业务链路入手确认是否从未改动过。`;
  } else {
    verdict = `没有找到与「${q}」相关的变更或业务档案。可以换一个更具体的词（接口名、功能名、报错现象、术语）再试。`;
  }

  return {
    query: q,
    verdict,
    hasChanges: relatedChanges.length > 0,
    latestChange: latestChange
      ? {
          changeNo: latestChange.changeNo,
          summary: latestChange.summary,
          author: latestChange.author,
          date: latestChange.createdAt.slice(0, 10),
        }
      : undefined,
    groups,
  };
}
