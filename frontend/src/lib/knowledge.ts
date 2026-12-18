/**
 * 统一知识检索层（动态多项目索引）：
 * 把「全部项目」的档案（项目/接口/变更/术语/模块/ADR/运维/字段/业务链路/前端页面）
 * 实时构建成可检索的知识单元，提供：
 *  1) searchKnowledge —— 关键词 + 接口路径检索（中文bigram + 英文/编号/驼峰分词 + 字段加权 + IDF + 片段）
 *  2) answerQuestion  —— 本地检索增强问答（抽取式回答 + 强制附引用，不编造；支持当前项目优先、跨项目兜底）
 *  3) traceQuestion   —— 问题追溯（是否改过 / 最近一次谁改的 / 相关业务逻辑）
 *  4) runInspection   —— 规则巡检（找出档案缺口）
 *
 * 索引基于 localStorage 里的项目与档案实时重建（带签名缓存），
 * 因此本地导入 / GitHub 导入 / 智能体补全后的项目都能立刻被检索与问答命中。
 */
import { getAllProjects, getProjectScope, DEFAULT_PROJECT_CODE, type ProjectScope } from '@/lib/project';
import type { ChangeRecord, InterfaceArchive, OpsRunbook, BusinessFlow } from '@/types';
import { realBusinessFlows, type FixKind } from '@/lib/inspectionFix';

export type KnowledgeType =
  | 'interface'
  | 'change'
  | 'term'
  | 'module'
  | 'adr'
  | 'runbook'
  | 'field'
  | 'flow'
  | 'page'
  | 'code'
  | 'table'
  | 'project';

export interface KnowledgeItem {
  /** 全局唯一键：type:项目编码:业务ID */
  key: string;
  /** 所属项目编码（用于项目内检索范围限定） */
  projectCode: string;
  /** 所属项目名称（展示用） */
  projectName: string;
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
  /** 接口路径（用于按路径精确命中，如 /engineerScheduleRecord/list） */
  apiPath?: string;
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
  page: { label: '前端页面', badge: 'bg-teal-500/10 text-teal-700' },
  code: { label: '源码线索', badge: 'bg-indigo-500/10 text-indigo-600' },
  table: { label: '数据表', badge: 'bg-amber-500/10 text-amber-700' },
  project: { label: '项目', badge: 'bg-primary/10 text-primary' },
};

// ---------- 动态索引（带签名缓存） ----------

interface IndexBundle {
  sig: string;
  items: KnowledgeItem[];
  changes: Map<string, ChangeRecord>;
  interfaces: Map<string, InterfaceArchive>;
  runbooks: Map<string, OpsRunbook>;
  flows: Map<string, BusinessFlow>;
  projectNames: Map<string, string>;
}

const mapKey = (projectCode: string, id: string | number) => `${projectCode}::${id}`;

function storageSig(): string {
  try {
    return [
      localStorage.getItem('trace-user-projects') ?? '',
      localStorage.getItem('trace-user-archives') ?? '',
      localStorage.getItem('trace-deleted-projects') ?? '',
    ].join('\n');
  } catch {
    return '';
  }
}

function buildBundle(): IndexBundle {
  const items: KnowledgeItem[] = [];
  const changes = new Map<string, ChangeRecord>();
  const interfaces = new Map<string, InterfaceArchive>();
  const runbooks = new Map<string, OpsRunbook>();
  const flows = new Map<string, BusinessFlow>();
  const projectNames = new Map<string, string>();

  const projects = getAllProjects();
  for (const project of projects) {
    const scope: ProjectScope | null = getProjectScope(project.projectCode);
    if (!scope) continue;
    const code = project.projectCode;
    const pname = project.projectName;
    projectNames.set(code, pname);

    const push = (item: Omit<KnowledgeItem, 'projectCode' | 'projectName'>) => {
      items.push({ ...item, projectCode: code, projectName: pname });
    };

    // 1) 项目级档案
    const glossaryText = (project.glossary ?? []).map((g) => `${g.term}：${g.meaning}`).join('\n');
    const modulesText = (project.modules ?? []).map((m) => `${m.name}：${m.desc}（负责人${m.owner}）`).join('\n');
    const adrText = (project.adrs ?? []).map((a) => `${a.code} ${a.title}：决策${a.decision}；原因${a.reason}`).join('\n');
    const codeEvidence = project.codeEvidence ?? [];
    const codeTopicMap = new Map<string, { count: number; terms: Set<string>; files: Set<string> }>();
    for (const ev of codeEvidence) {
      const st = codeTopicMap.get(ev.topic) ?? { count: 0, terms: new Set<string>(), files: new Set<string>() };
      st.count++;
      st.terms.add(ev.term);
      st.files.add(ev.file);
      codeTopicMap.set(ev.topic, st);
    }
    const codeSummaryText = Array.from(codeTopicMap.entries())
      .map(([topic, st]) => `${topic}：${st.count} 处命中（${Array.from(st.terms).slice(0, 8).join('、')}），涉及 ${st.files.size} 个文件`)
      .join('\n');
    const codeTerms = Array.from(codeTopicMap.values()).flatMap((st) => Array.from(st.terms));
    push({
      key: `project:${code}`,
      type: 'project',
      code,
      title: pname,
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
        codeSummaryText ? `源码线索（导入时扫描源码命中）：\n${codeSummaryText}` : '',
      ].join('\n'),
      keywords: `${code} ${pname} ${project.owner} ${project.techStack.join(' ')} 源码线索 ${codeTerms.join(' ')}`,
      route: `/projects/${code}`,
    });

    // 2) 术语表
    (project.glossary ?? []).forEach((g) => {
      push({
        key: `term:${code}:${g.term}`,
        type: 'term',
        code: `TERM-${g.term}`,
        title: g.term,
        subtitle: `术语 · ${g.meaning}`,
        body: g.meaning,
        keywords: `术语 ${g.term}`,
        route: `/projects/${code}/glossary`,
      });
    });

    // 3) 模块地图
    (project.modules ?? []).forEach((m) => {
      push({
        key: `module:${code}:${m.name}`,
        type: 'module',
        code: `MOD-${m.name}`,
        title: m.name,
        subtitle: `模块 · 负责人${m.owner || '未指定'}`,
        body: `${m.desc}。负责人：${m.owner || '未指定'}`,
        keywords: `模块 ${m.name} ${m.owner}`,
        route: `/projects/${code}/architecture`,
      });
    });

    // 3.5) 数据表档案（让"某张表是做什么的"可以直接命中表档案并深链到架构页）
    scope.tables.forEach((t) => {
      const fieldsText = (t.fields ?? [])
        .map((f) => `${f.name}${f.type ? `(${f.type})` : ''}${f.desc ? ` ${f.desc}` : ''}`)
        .join('、');
      const relatedApis = scope.interfaces.filter((a) => a.relatedTables.includes(t.name)).map((a) => a.interfaceId);
      push({
        key: `table:${code}:${t.name}`,
        type: 'table',
        code: `TABLE-${t.name}`,
        title: t.name,
        subtitle: `数据表 · ${t.module || '未分组'}${t.desc ? ` · ${t.desc}` : ''}`,
        body: [
          `表名：${t.name}`,
          t.desc ? `说明：${t.desc}` : '',
          `所属模块：${t.module || '未分组'}`,
          `负责人：${t.owner || '未指定'}`,
          typeof t.columns === 'number' && t.columns > 0 ? `字段数：${t.columns}` : '',
          fieldsText ? `字段：${fieldsText}` : '',
          relatedApis.length > 0 ? `关联接口：${relatedApis.slice(0, 10).join('、')}` : '',
        ].filter(Boolean).join('\n'),
        keywords: `数据表 表 ${t.name} ${t.module} ${(t.fields ?? []).slice(0, 12).map((f) => f.name).join(' ')} ${relatedApis.join(' ')}`,
        route: `/projects/${code}/architecture?open=TABLE-${encodeURIComponent(t.name)}`,
      });
    });

    // 4) 架构决策 ADR（展示在系统架构页的架构决策小节）
    (project.adrs ?? []).forEach((a) => {
      push({
        key: `adr:${code}:${a.code}`,
        type: 'adr',
        code: a.code,
        title: a.title,
        subtitle: `架构决策 · ${a.decision}`,
        body: `决策：${a.decision}\n原因：${a.reason}`,
        keywords: `${a.code} ADR 架构决策 ${a.title}`,
        route: `/projects/${code}/architecture`,
      });
    });

    // 5) 接口档案
    scope.interfaces.forEach((a) => {
      interfaces.set(mapKey(code, a.interfaceId), a);
      const fieldsText = (a.fields ?? []).map((f) => `${f.name}(${f.type}${f.required ? '，必填' : '，选填'})`).join('、');
      push({
        key: `interface:${code}:${a.interfaceId}`,
        type: 'interface',
        code: a.interfaceId,
        title: a.name,
        subtitle: `${a.method} ${a.path} · ${a.module} · ${a.owner}`,
        body: [
          a.summary,
          a.detailRules,
          fieldsText ? `字段：${fieldsText}` : '',
          `调用：${a.calls.join('、') || '无'}`,
          `被调用：${a.calledBy.join('、') || '无'}`,
          `关联数据表：${a.relatedTables.join('、') || '无'}`,
          `状态：${a.status}；负责人：${a.owner}；所属模块：${a.module}`,
          a.sourceFile ? `源码位置：${a.sourceFile}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        keywords: `${a.interfaceId} ${a.path} ${a.method} ${a.module} ${a.name} ${a.sourceFile ?? ''}`,
        route: `/projects/${code}/interfaces?open=${encodeURIComponent(a.interfaceId)}`,
        apiPath: a.path,
      });

      // 字段字典
      (a.fields ?? []).forEach((f) => {
        push({
          key: `field:${code}:${a.interfaceId}:${f.name}`,
          type: 'field',
          code: `FIELD-${f.name}`,
          title: f.name,
          subtitle: `字段 · ${f.type} · ${f.required ? '必填' : '选填'} · ${a.name}`,
          body: `${f.description}（所属接口：${a.name} ${a.interfaceId}，${a.method} ${a.path}）`,
          keywords: `字段字典 参数 ${f.name} ${a.interfaceId} ${a.name} ${a.path}`,
          route: `/projects/${code}/interfaces?open=${encodeURIComponent(a.interfaceId)}`,
        });
      });
    });

    // 6) 变更记录
    scope.changes.forEach((c) => {
      changes.set(mapKey(code, c.changeNo), c);
      push({
        key: `change:${code}:${c.changeNo}`,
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
          `受影响接口：${c.affectedApis.join('、') || '未登记'}`,
          c.affectedPages?.length ? `受影响页面：${c.affectedPages.join('、')}` : '',
          c.changedFiles?.length ? `改动文件：${c.changedFiles.slice(0, 12).join('、')}` : '',
          c.breaking ? '破坏性变更' : '',
          c.notes ? `注意事项与已知坑：${c.notes}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        keywords: `${c.changeNo} ${c.commitHash} ${c.branch} ${c.affectedApis.join(' ')} ${c.changeType} ${c.author}`,
        route: `/projects/${code}/changes?open=${encodeURIComponent(c.changeNo)}`,
      });
    });

    // 7) 运维手册
    scope.runbooks.forEach((r) => {
      runbooks.set(mapKey(code, r.id), r);
      push({
        key: `runbook:${code}:${r.id}`,
        type: 'runbook',
        code: `RUNBOOK-${r.id}`,
        title: r.title,
        subtitle: `运维手册 · ${r.category} · 严重度${r.severity} · ${r.owner}`,
        body: r.content,
        keywords: `运维手册 runbook ${r.category} ${r.title} ${r.severity}`,
        route: `/projects/${code}/ops?open=${r.id}`,
      });
    });

    // 8) 业务链路
    scope.flows.forEach((f) => {
      flows.set(mapKey(code, f.id), f);
      push({
        key: `flow:${code}:${f.id}`,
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
        route: `/projects/${code}/flows`,
      });
    });

    // 9.5) 源码线索（导入时扫描源码得到的关键词命中证据，按主题聚合）
    codeTopicMap.forEach((st, topic) => {
      const list = codeEvidence.filter((e) => e.topic === topic);
      const files = Array.from(st.files);
      const terms = Array.from(st.terms);
      const lines = list.slice(0, 40).map((e) => `- ${e.file}:${e.line} [${e.term}] ${e.snippet}`);
      push({
        key: `code:${code}:${topic}`,
        type: 'code',
        code: `CODE-${topic}`,
        title: `${topic}（源码线索）`,
        subtitle: `源码线索 · ${list.length} 处命中 · ${files.length} 个文件 · ${terms.slice(0, 4).join('、')}`,
        body: [
          `主题：${topic}`,
          `命中词：${terms.join('、')}`,
          `涉及文件（${files.length} 个）：${files.slice(0, 12).join('、')}`,
          '代码片段：',
          ...lines,
        ].join('\n'),
        keywords: `源码线索 代码实现 ${topic} ${terms.join(' ')} ${files.slice(0, 6).join(' ')}`,
        route: `/projects/${code}/code?topic=${encodeURIComponent(topic)}`,
      });
    });

    // 9) 前端页面（导入解析出的路由页面及其 API 调用）
    (project.frontendPages ?? []).forEach((p) => {
      const apiText = p.apis
        .map((a) => `${a.method} ${a.path}${a.interfaceId ? `（接口 ${a.interfaceId}）` : ''}`)
        .join('；');
      push({
        key: `page:${code}:${p.path}`,
        type: 'page',
        code: `PAGE-${p.path}`,
        title: `${p.name || p.path}`,
        subtitle: `前端页面 · ${p.path} · ${p.apis.length} 个接口调用 · ${p.sourceFile}`,
        body: `页面路径：${p.path}\n源码文件：${p.sourceFile}\n调用接口：${apiText || '未解析到 API 调用'}`,
        keywords: `前端页面 路由 ${p.path} ${p.name} ${p.sourceFile} ${p.apis.map((a) => a.path).join(' ')}`,
        route: `/projects/${code}/architecture`,
      });
    });
  }

  return { sig: storageSig(), items, changes, interfaces, runbooks, flows, projectNames };
}

let cache: IndexBundle | null = null;

function getBundle(): IndexBundle {
  const sig = storageSig();
  if (!cache || cache.sig !== sig) {
    cache = buildBundle();
  }
  return cache;
}

/** 手动失效缓存（导入/删除/更新档案后调用，也可依赖签名自动失效） */
export function invalidateKnowledgeIndex() {
  cache = null;
}

/** 停用词：问句里的虚词与高频疑问词，避免拉低检索精度 */
const STOP_WORDS = new Set([
  '为什么', '什么', '怎么', '哪些', '哪个', '哪里', '如何', '是否', '这个', '那个', '一下', '请问', '帮我',
  '看看', '查一下', '有关', '相关', '以及', '可以', '需要', '的话', '我们', '他们', '有没有', '是多少',
  '是什么', '是谁', '怎么改', '怎么用', '是什么原因', '为什么改', '吗', '呢', '的', '了', '和', '与', '及',
]);

/** 分词：英文/编号按词切分（拆编号分段 + 驼峰），中文取整段 + 相邻二字bigram */
export function tokenize(text: string): string[] {
  const tokens = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z0-9][A-Za-z0-9_\-./]*/g)) {
    const raw = m[0];
    const lower = raw.toLowerCase();
    if (lower.length >= 2) tokens.add(lower);
    lower.split(/[_\-./]/).forEach((seg) => {
      if (seg.length >= 2) tokens.add(seg);
    });
    // 驼峰拆分：engineerScheduleRecord -> engineer / schedule / record
    raw.split(/(?=[A-Z])/).forEach((part) => {
      const p = part.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (p.length >= 2) tokens.add(p);
    });
  }
  const lowerAll = text.toLowerCase();
  for (const m of lowerAll.matchAll(/[\u4e00-\u9fa5]+/g)) {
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

/** 归一化接口路径：模板变量统一成 :p，去掉 query 与尾部斜杠 */
export function normalizeApiPath(p: string): string {
  let s = (p ?? '').trim();
  s = s.replace(/^https?:\/\/[^/]+/i, '');
  s = s.split('?')[0].split('#')[0];
  s = s.replace(/\$\{[^}]+\}|\{[^}]+\}/g, ':p');
  s = s.replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s.toLowerCase();
}

/** 从查询里抽出路径片段（如 /engineerScheduleRecord/list） */
function extractPathTokens(q: string): string[] {
  const out = new Set<string>();
  for (const m of q.matchAll(/\/[A-Za-z0-9_\-/{}$:.]+/g)) {
    const n = normalizeApiPath(m[0]);
    if (n.length >= 3) out.add(n);
  }
  return [...out];
}

/** 文档频率（IDF 加权） */
function buildDf(items: KnowledgeItem[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const item of items) {
    const haystack = `${item.title} ${item.keywords} ${item.subtitle} ${item.body}`;
    const seen = new Set(tokenize(haystack));
    seen.forEach((t) => df.set(t, (df.get(t) ?? 0) + 1));
  }
  return df;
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
 * 统一检索：字段加权（标题 > 编号/关键词 > 副标题 > 正文）+ 路径精确命中 + IDF + 整句命中加分
 * @param query 用户输入
 * @param opts.type 限定类型（默认全类型）
 * @param opts.project 限定项目编码（默认全部项目）
 */
export function searchKnowledge(
  query: string,
  opts: { type?: KnowledgeType | 'all'; limit?: number; project?: string } = {},
): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const bundle = getBundle();
  const tokens = tokenize(q).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const pathTokens = extractPathTokens(q);
  const { type = 'all', limit = 30, project } = opts;

  // 路径类查询（如 /engineerScheduleRecord/list）即使分词后为空也要能命中
  if (tokens.length === 0 && pathTokens.length === 0) return [];

  const df = buildDf(bundle.items);
  const total = bundle.items.length;
  const idf = (token: string): number => {
    const d = df.get(token) ?? 0;
    if (d === 0) return 0;
    return Math.log(1 + total / (1 + d)) + 0.25;
  };

  const hits: SearchHit[] = [];
  for (const item of bundle.items) {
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

    // 接口路径命中（精确 / 后缀匹配）
    if (item.apiPath) {
      const np = normalizeApiPath(item.apiPath);
      for (const pt of pathTokens) {
        if (np === pt) {
          score += 60;
          matched.add(pt);
        } else if (np.endsWith(pt) || pt.endsWith(np)) {
          score += 34;
          matched.add(pt);
        } else if (np.includes(pt) || pt.includes(np)) {
          score += 16;
          matched.add(pt);
        }
      }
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

function toCitation(item: KnowledgeItem): AnswerCitation {
  return { key: item.key, type: item.type, code: item.code, label: item.title, route: item.route };
}

function answerFromItem(item: KnowledgeItem): AnswerResult {
  const bundle = getBundle();
  const citations = [toCitation(item)];
  switch (item.type) {
    case 'change': {
      const c = bundle.changes.get(mapKey(item.projectCode, item.code));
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
      const a = bundle.interfaces.get(mapKey(item.projectCode, item.code));
      if (!a) break;
      const fields = a.fields ?? [];
      return {
        answer: `${a.name}（${a.method} ${a.path}，${a.interfaceId}）\n\n${a.summary}`,
        bullets: [
          `业务规则：${a.detailRules}`,
          fields.length > 0
            ? `字段（${fields.length} 个）：${fields
                .slice(0, 12)
                .map((f) => `${f.name}（${f.type}${f.required ? '，必填' : '，选填'}${f.description ? `，${f.description}` : ''}）`)
                .join('；')}${fields.length > 12 ? ` 等 ${fields.length} 个` : ''}`
            : '字段字典：暂未解析到字段',
          `调用了：${a.calls.join('、') || '无'}；被谁调用：${a.calledBy.join('、') || '无'}`,
          `关联数据表：${a.relatedTables.join('、') || '无'}；负责人：${a.owner}`,
          a.sourceFile ? `源码位置：${a.sourceFile}` : '',
        ].filter(Boolean),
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
        bullets: item.body.split(/[；;\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 6),
        citations,
      };
    case 'flow':
      return {
        answer: `业务链路「${item.title}」`,
        bullets: item.body.split('\n').slice(1),
        citations,
      };
    case 'page':
      return { answer: `前端页面 ${item.title}`, bullets: item.body.split('\n'), citations };
    case 'code': {
      const lines = item.body.split('\n');
      const snippets = lines.filter((l) => l.startsWith('- '));
      const meta = lines.filter((l) => l.startsWith('命中词：') || l.startsWith('涉及文件'));
      return {
        answer: `在源码中发现「${item.title.replace('（源码线索）', '')}」相关实现线索（${snippets.length} 处命中）：`,
        bullets: [...meta, ...snippets.slice(0, 12)],
        citations,
      };
    }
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
 * 本地问答：严格限定当前项目（未传 projectCode 时才检索全部项目），绝不自动跨项目兜底；
 * 按命中类型做结构化抽取；命中不足时明确说"没找到"，绝不编造。
 */
export function answerQuestion(query: string, projectCode?: string): AnswerResult {
  const q = query.trim();
  if (!q) {
    return { answer: '请输入你想了解的业务逻辑、接口、变更或运维问题。', bullets: [], citations: [] };
  }
  const hits = searchKnowledge(q, { limit: 5, project: projectCode });
  if (hits.length === 0) {
    return {
      answer: `没有在追溯库中找到与「${q}」直接相关的内容。`,
      bullets: [
        '可以换一个更具体的词：接口路径（如 /xxx/list）、接口名、变更编号、commit hash、模块名、术语。',
        '如果项目刚导入，可到「接口档案」页确认是否已解析出接口；也可以让我重新分析补全档案。',
      ],
      citations: [],
    };
  }
  const primary = hits[0];
  const result = answerFromItem(primary);
  const extra = hits
    .filter((h) => h.key !== primary.key)
    .slice(0, 3)
    .map(toCitation);
  return { ...result, citations: [...result.citations, ...extra] };
}

// ---------- 规则巡检 ----------

export interface InspectionFinding {
  id: string;
  level: 'warn' | 'info';
  title: string;
  detail: string;
  route?: string;
  /** 缺口分类（用于巡检页分组统计） */
  category: string;
  /** 可由「一键补齐」按档案数据自动生成的缺口类型 */
  fix?: FixKind;
}

/** 基于档案数据的确定性巡检：找出接口/变更/字段/业务链路/项目档案/源码线索等缺口（支持按项目巡检） */
export function runInspection(projectCode?: string): InspectionFinding[] {
  const findings: InspectionFinding[] = [];
  const projects = getAllProjects().filter((p) => !projectCode || p.projectCode === projectCode);

  for (const p of projects) {
    const code = p.projectCode;
    const scope = getProjectScope(code);
    if (!scope) continue;
    const base = `/projects/${code}`;
    const { interfaces, changes, runbooks, flows, tables } = scope;

    // ============ 接口与变更 ============
    if (interfaces.length === 0) {
      findings.push({
        id: `ins-no-api-${code}`,
        level: 'warn',
        category: '接口与变更',
        title: `「${p.projectName}」还没有解析出接口档案`,
        detail: '可以重新导入（本地文件夹 / GitHub 地址），或在助手面板让智能体分析项目并补全档案。',
        route: `${base}/interfaces`,
      });
    }

    // 1) 有档案但没有任何变更记录的接口
    const apisWithoutChange = interfaces.filter(
      (a) => !changes.some((c) => c.affectedApis.includes(a.interfaceId)),
    );
    const noChangeLinkAtAll = changes.length > 0 && changes.every((c) => !(c.affectedApis?.length > 0));
    if (apisWithoutChange.length > 0) {
      findings.push({
        id: `ins-api-no-change-${code}`,
        level: 'info',
        category: '接口与变更',
        title: noChangeLinkAtAll
          ? `「${p.projectName}」${changes.length}条变更都没有登记受影响接口`
          : `「${p.projectName}」${apisWithoutChange.length}个接口没有关联任何变更记录`,
        detail: noChangeLinkAtAll
          ? `已有 ${changes.length} 条变更记录，但都没有登记 affectedApis（受影响接口），因此全部 ${apisWithoutChange.length} 个接口都查不到关联变更。可在变更记录里补填受影响接口，或让智能体按变更摘要与提交文件补全关联。`
          : `${apisWithoutChange.slice(0, 10).map((a) => `${a.interfaceId} ${a.name}`).join('、')}${apisWithoutChange.length > 10 ? ` 等 ${apisWithoutChange.length} 个` : ''}。可能是确实未改动过，也可能是变更登记时漏填了受影响接口。`,
        route: changes.length > 0
          ? `${base}/changes?open=${encodeURIComponent(changes[0].changeNo)}&edit=1`
          : `${base}/changes`,
      });
    }

    // 2) 缺少评审人的变更（聚合为一条）
    const changesWithoutReviewer = changes.filter((c) => !c.reviewer);
    if (changesWithoutReviewer.length > 0) {
      findings.push({
        id: `ins-reviewer-${code}`,
        level: 'warn',
        category: '接口与变更',
        title: `「${p.projectName}」${changesWithoutReviewer.length}条变更缺少评审人`,
        detail: `${changesWithoutReviewer.slice(0, 8).map((c) => c.changeNo).join('、')}${changesWithoutReviewer.length > 8 ? ` 等 ${changesWithoutReviewer.length} 条` : ''}。按生产机制，变更发布前必须有评审人把关。`,
        route: `${base}/changes?open=${encodeURIComponent(changesWithoutReviewer[0].changeNo)}&edit=1`,
      });
    }

    // 3) 缺少"注意事项"的变更
    const changesWithoutNotes = changes.filter((c) => !c.notes);
    if (changesWithoutNotes.length > 0) {
      findings.push({
        id: `ins-notes-${code}`,
        level: 'info',
        category: '接口与变更',
        title: `「${p.projectName}」${changesWithoutNotes.length}条变更未登记注意事项与已知坑`,
        detail: changesWithoutNotes.slice(0, 10).map((c) => c.changeNo).join('、') + (changesWithoutNotes.length > 10 ? ' 等' : ''),
        route: `${base}/changes?open=${encodeURIComponent(changesWithoutNotes[0].changeNo)}&edit=1`,
      });
    }

    // ============ 字段字典 ============
    const apisWithoutFields = interfaces.filter((a) => (a.fields?.length ?? 0) === 0);
    if (apisWithoutFields.length > 0) {
      findings.push({
        id: `ins-fields-${code}`,
        level: 'info',
        category: '字段字典',
        title: `「${p.projectName}」${apisWithoutFields.length}/${interfaces.length}个接口还没有字段字典`,
        detail: `以下接口还没有字段字典：${apisWithoutFields.slice(0, 10).map((a) => a.interfaceId).join('、')}${apisWithoutFields.length > 10 ? ' 等' : ''}。`,
        route: `${base}/interfaces?open=${encodeURIComponent(apisWithoutFields[0].interfaceId)}&tab=fields`,
      });
    }

    // ============ 业务与运维 ============
    const bizFlows = realBusinessFlows(flows);
    if (bizFlows.length === 0) {
      const hasChain = flows.length > 0;
      findings.push({
        id: `ins-flows-${code}`,
        level: 'info',
        category: '业务与运维',
        title: hasChain
          ? `「${p.projectName}」只有架构链路，缺少按业务动作串联的业务链路`
          : `「${p.projectName}」还没有业务链路`,
        detail: hasChain
          ? '当前展示的是架构调用链路（前端 → 服务 → 存储），无法回答"一条业务怎么跑通"。可按后端模块把接口串成链路草稿，再人工确认业务顺序。'
          : '可按后端模块把接口串成链路草稿（需人工确认业务顺序），或让助手分析补全。',
        route: `${base}/flows`,
        fix: interfaces.length > 0 ? 'flows' : undefined,
      });
    }
    if (runbooks.length === 0) {
      findings.push({
        id: `ins-runbooks-${code}`,
        level: 'info',
        category: '业务与运维',
        title: `「${p.projectName}」还没有运维手册`,
        detail: '可按启动步骤、依赖与访问入口生成部署/故障/发布三篇基础手册草稿，也可让助手分析补全。',
        route: `${base}/ops`,
        fix: 'runbooks',
      });
    }

    // ============ 项目档案 ============
    if (!(p.description ?? '').trim()) {
      findings.push({
        id: `ins-desc-${code}`,
        level: 'warn',
        category: '项目档案',
        title: `「${p.projectName}」缺少项目描述`,
        detail: '项目描述会展示在项目列表与概览页，也会进入知识检索与智能体上下文。',
        route: base,
        fix: 'description',
      });
    }
    if (!(p.architecture ?? '').trim()) {
      findings.push({
        id: `ins-arch-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」缺少架构说明`,
        detail: '架构说明用于说明系统分层与关键设计，可按技术栈、模块与数据表自动生成草稿。',
        route: `${base}/architecture`,
        fix: 'architecture',
      });
    }
    if ((p.chains ?? []).length === 0) {
      findings.push({
        id: `ins-chains-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」还没有解析出架构调用链路`,
        detail: '架构页的「核心链路」来自导入时解析的前端 → 网关 → 服务 → 存储结构，缺失时架构图只有分层没有链路。',
        route: `${base}/architecture`,
      });
    }
    if ((p.glossary ?? []).length === 0) {
      findings.push({
        id: `ins-glossary-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」还没有术语表`,
        detail: '术语表帮助新人快速对齐领域名词；可从模块、数据表与业务链路中提取术语草稿。',
        route: `${base}/glossary`,
        fix: 'glossary',
      });
    }
    if ((p.adrs ?? []).length === 0) {
      findings.push({
        id: `ins-adr-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」还没有架构决策记录`,
        detail: '关键选型（为什么用这个框架/中间件/存储）没有沉淀，后续接手容易重复踩坑；可由智能体结合源码与依赖分析后补全。',
        route: `${base}/architecture`,
      });
    }
    if ((p.frontendPages ?? []).length === 0) {
      findings.push({
        id: `ins-pages-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」还没有前端页面档案`,
        detail: '前端页面档案记录页面路由与调用的后端接口，缺失时无法从页面直达接口；可重新导入或让智能体补全。',
        route: `${base}/architecture`,
      });
    }
    if (tables.length === 0) {
      findings.push({
        id: `ins-tables-${code}`,
        level: 'info',
        category: '项目档案',
        title: `「${p.projectName}」还没有数据表档案`,
        detail: '数据表档案用于接口 ↔ 数据表的追溯；可重新导入、在架构页从数据库同步表清单，或让智能体补全。',
        route: `${base}/architecture`,
      });
    }

    // ============ 源码线索 ============
    if ((p.codeEvidence ?? []).length === 0) {
      findings.push({
        id: `ins-code-${code}`,
        level: 'info',
        category: '源码线索',
        title: `「${p.projectName}」还没有源码线索`,
        detail: '源码线索记录加密/鉴权/数据源/中间件等在代码里的真实命中位置，缺失时"项目是否用到某技术"类问题无法给出代码级依据。',
        route: `${base}/code`,
      });
    }

    // ============ 上手与自测 ============
    if ((p.setupSteps ?? []).filter((s) => s.trim()).length === 0) {
      findings.push({
        id: `ins-setup-${code}`,
        level: 'info',
        category: '上手与自测',
        title: `「${p.projectName}」还没有本地启动步骤`,
        detail: '启动步骤是新人跑通项目的第一步；可按技术栈、数据库配置与访问入口生成草稿。',
        route: `${base}/setup`,
        fix: 'setupSteps',
      });
    }
    if ((p.selfChecks ?? []).length === 0) {
      const canGen = interfaces.length > 0 || changes.length > 0 || (p.modules ?? []).length > 0 || runbooks.length > 0;
      findings.push({
        id: `ins-selfcheck-${code}`,
        level: 'info',
        category: '上手与自测',
        title: `「${p.projectName}」还没有自测题`,
        detail: '自测题用于验收是否真的看懂：围绕核心接口、最近变更、模块划分、业务链路与运维手册生成，并附依据编号可点回档案。',
        route: `${base}/guide#selfcheck`,
        fix: canGen ? 'selfChecks' : undefined,
      });
    }
  }

  return findings;
}

/** 知识库规模统计（支持按项目统计） */
export function knowledgeStats(projectCode?: string): { total: number; byType: Partial<Record<KnowledgeType, number>> } {
  const bundle = getBundle();
  const byType: Partial<Record<KnowledgeType, number>> = {};
  let total = 0;
  bundle.items.forEach((i) => {
    if (projectCode && i.projectCode !== projectCode) return;
    total++;
    byType[i.type] = (byType[i.type] ?? 0) + 1;
  });
  return { total, byType };
}

/** 某项目当前是否有可检索的知识 */
export function projectKnowledgeCount(projectCode?: string | null): number {
  if (!projectCode) return getBundle().items.length;
  return getBundle().items.filter((i) => i.projectCode === projectCode).length;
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
  latestChange?: { changeNo: string; summary: string; author: string; date: string; projectCode?: string };
  groups: TraceGroup[];
}

/** 分组展示顺序：先回答"是否改过"，再回答"相关业务逻辑/链路/术语/运维" */
const TRACE_GROUP_ORDER: KnowledgeType[] = [
  'change', 'interface', 'code', 'page', 'flow', 'term', 'adr', 'module', 'runbook', 'field', 'project',
];

/**
 * 问题追溯：输入一句问题或业务关键词（如"上下文压缩为什么每轮触发"），
 * 返回：是否改过（相关变更+最近一次）+ 按类型分组的全部相关档案。
 */
export function traceQuestion(query: string, projectCode?: string): TraceResult {
  const q = query.trim();
  // 严格项目隔离：传入 projectCode 时绝不跨项目兜底，查不到就是查不到
  const hits = q ? searchKnowledge(q, { limit: 40, project: projectCode }) : [];

  const groups: TraceGroup[] = [];
  for (const type of TRACE_GROUP_ORDER) {
    const list = hits.filter((h) => h.type === type).slice(0, 6);
    if (list.length > 0) groups.push({ type, label: KNOWLEDGE_TYPE_META[type].label, hits: list });
  }

  const bundle = getBundle();
  const changeHits = hits.filter((h) => h.type === 'change');
  const relatedChanges = changeHits
    .map((h) => bundle.changes.get(mapKey(h.projectCode, h.code)))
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
    verdict = `没有找到与「${q}」相关的变更或业务档案。可以换一个更具体的词（接口路径、接口名、功能名、报错现象、术语）再试。`;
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
          projectCode: latestChange.projectCode,
        }
      : undefined,
    groups,
  };
}

/** 供默认项目回退使用（内置项目被删除时返回第一个可用项目） */
export function firstAvailableProjectCode(): string | undefined {
  return getAllProjects()[0]?.projectCode ?? DEFAULT_PROJECT_CODE;
}

/** 导出当前知识单元（供向量 RAG 分块使用） */
export function getKnowledgeItems(projectCode?: string): KnowledgeItem[] {
  const items = getBundle().items;
  return projectCode ? items.filter((i) => i.projectCode === projectCode) : items;
}

/** 按单个知识单元生成抽取式回答（供向量语义检索命中后复用） */
export function answerFromKnowledgeItem(item: KnowledgeItem): AnswerResult {
  return answerFromItem(item);
}
