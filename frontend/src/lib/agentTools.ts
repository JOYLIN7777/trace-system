/**
 * 智能体工具层：每个工具都是"前端能真实执行的动作"——查知识库、读档案、分析补全档案、打开页面。
 * 工具定义用 OpenAI function-calling 的 JSON Schema；执行结果回传给模型作为下一轮上下文。
 * 所有查询都基于「动态多项目知识索引」，因此本地导入 / GitHub 导入的项目同样可查。
 */
import {
  traceQuestion, runInspection, normalizeApiPath, type KnowledgeType,
} from '@/lib/knowledge';
import { hybridSearch } from '@/lib/rag';
import {
  getAllProjects, getProjectScope, getProject, type ProjectScope,
} from '@/lib/project';
import { saveUserArchive, updateProject } from '@/lib/projectStore';
import { isAdmin } from '@/lib/auth';
import { buildSourceRoute, dedupeSourceRefs, type SourceCitation } from '@/lib/sourceRefs';
import type { AdrItem, BusinessFlow, OpsRunbook } from '@/types';

/** 工具执行上下文：由页面注入（路由跳转 + 当前所在项目/路径） */
export interface ToolContext {
  currentProjectCode: string | null;
  currentPath: string;
  navigate: (to: string) => void;
  /** 是否允许工具自动跳转页面（用户可在智能体设置里关闭） */
  autoNavigate: boolean;
  /** 本次提问是否经过管理员二次确认并明确授权写入项目档案（默认 false） */
  allowWrite?: boolean;
}

export interface ToolExecutionResult {
  /** 给模型看的执行结果（JSON 字符串） */
  content: string;
  /** 给用户看的动作摘要（显示在工具调用步骤条上） */
  summary: string;
  /** 可点击的落地页（用于在回答里给出引用按钮） */
  link?: { label: string; to: string };
  /** 本次工具结果命中的源码出处（用于引用归因：回答里的文件:行号可点回源码行） */
  sources?: SourceCitation[];
  ok: boolean;
}

/** 截断过长名称，保持链接/摘要可读 */
function shortLabel(text: string, max = 16): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** 把 open 参数里的编号换成用户看得懂的变更摘要 / 接口名称 / 手册标题 / 链路名 / 决策标题 */
function readableLocator(code: string, pageKey: string, locator: string): string {
  if (!locator) return '';
  const scope = getProjectScope(code);
  if (!scope) return locator;
  if (pageKey === 'changes' || /^CHG-/i.test(locator)) {
    const c = scope.changes.find((x) => x.changeNo.toLowerCase() === locator.toLowerCase());
    if (c?.summary) return shortLabel(c.summary);
  }
  if (pageKey === 'interfaces' || /^API-/i.test(locator) || /^FE-/i.test(locator)) {
    const a = scope.interfaces.find((x) => x.interfaceId.toLowerCase() === locator.toLowerCase());
    if (a?.name) return shortLabel(a.name);
  }
  if (pageKey === 'ops') {
    const r = scope.runbooks.find((x) => String(x.id) === locator);
    if (r?.title) return shortLabel(r.title);
  }
  if (pageKey === 'flows') {
    const f = scope.flows.find((x) => x.id === locator);
    if (f?.name) return shortLabel(f.name);
  }
  if (pageKey === 'architecture' && /^ADR-/i.test(locator)) {
    const adr = (scope.project.adrs ?? []).find((x) => x.code.toLowerCase() === locator.toLowerCase());
    if (adr?.title) return shortLabel(adr.title);
  }
  if (pageKey === 'architecture') {
    const pg = (scope.project.frontendPages ?? []).find((x) => x.path === locator);
    if (pg?.name) return shortLabel(pg.name);
  }
  return locator;
}

/** 把 sourceFile 拆成 文件 + 行号（兼容 "src/X.java:42" 写法） */
function splitFileLine(raw: string): { file: string; line?: number } {
  const m = raw.trim().match(/^(.+?):(\d+)$/);
  return m ? { file: m[1], line: Number(m[2]) } : { file: raw.trim() };
}

/** 构造一条源码出处（自动生成源码线索页定位链接） */
function toSourceRef(
  projectCode: string,
  rawFile: string | undefined,
  opts: { line?: number; snippet?: string; term?: string; topic?: string } = {},
): SourceCitation | null {
  const raw = (rawFile ?? '').trim();
  if (!raw) return null;
  const parsed = splitFileLine(raw);
  const file = parsed.file;
  const line = opts.line ?? parsed.line;
  return {
    file,
    line,
    snippet: opts.snippet,
    term: opts.term,
    projectCode,
    route: buildSourceRoute(projectCode, { file, line, topic: opts.topic }),
  };
}

/** 批量构造并去重源码出处 */
function collectSources(
  projectCode: string,
  files: Array<{ file?: string; line?: number; snippet?: string; term?: string; topic?: string }>,
  limit = 16,
): SourceCitation[] {
  const list = files
    .map((f) => toSourceRef(projectCode, f.file, f))
    .filter((x): x is SourceCitation => x !== null);
  return dedupeSourceRefs(list, limit);
}

export const AGENT_PAGES: Array<{ key: string; label: string; suffix: string }> = [
  { key: 'overview', label: '项目概览', suffix: '' },
  { key: 'guide', label: '8步导读', suffix: '/guide' },
  { key: 'glossary', label: '术语表', suffix: '/glossary' },
  { key: 'flows', label: '业务链路', suffix: '/flows' },
  { key: 'interfaces', label: '接口档案', suffix: '/interfaces' },
  { key: 'changes', label: '变更记录', suffix: '/changes' },
  { key: 'architecture', label: '系统架构', suffix: '/architecture' },
  { key: 'code', label: '源码线索', suffix: '/code' },
  { key: 'setup', label: '本地启动', suffix: '/setup' },
  { key: 'ops', label: '运维手册', suffix: '/ops' },
];

/** 旧页面 key 兼容映射（模型可能按历史习惯传入） */
const PAGE_ALIAS: Record<string, string> = {
  adr: 'architecture',
  deps: 'setup',
  selfcheck: 'guide',
  search: 'overview',
};

/** OpenAI function-calling 工具定义 */
export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: '列出系统里所有在册项目（编码、名称、描述、来源、规模）。用户问"有哪些项目/系统"、不确定要查哪个项目，或当前项目查不到内容时先调用。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_page',
      description:
        '在界面上打开指定项目的指定页面并自动跳转浏览器（用户不知道页面在哪时直接用这个带过去）。' +
        'page 取值：overview 项目概览 / guide 8步导读 / glossary 术语表 / flows 业务链路 / interfaces 接口档案 / changes 变更记录 / ' +
        'architecture 系统架构（含架构决策与前端页面）/ code 源码线索 / setup 本地启动（含依赖与账号）/ ops 运维手册。' +
        '要直接打开某条详情：interfaces 页传 open=当前项目接口ID或 FE- 开头的前端调用编号；changes 页传 open=变更编号；ops 页传 open=手册ID；' +
        'code 源码线索页传 topic=主题（如 加密与签名 / 国密），直接定位到对应证据分组；flows 页传 open=链路ID，定位到该链路；architecture 页传 open=ADR编号或前端页面路径。' +
        '重要：从检索结果跳转时，务必带上 open 或 topic 定位到搜索命中的具体条目，不要只打开页面开头让用户自己找。',
      parameters: {
        type: 'object',
        properties: {
          projectCode: { type: 'string', description: '项目编码，不传则用当前所在项目' },
          page: { type: 'string', enum: AGENT_PAGES.map((p) => p.key) },
          open: { type: 'string', description: '要直接打开的档案编号（接口ID/变更编号/手册ID/链路ID/ADR编号）' },
          topic: { type: 'string', description: '源码线索主题，code 页用：国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成' },
        },
        required: ['page'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_knowledge',
      description:
        '在项目知识库中检索（接口/变更/业务链路/前端页面/术语/模块/ADR/运维/字段/源码线索/数据表），三路混合检索：结构化精确命中（接口编号/路径、变更编号、文件名、代码标识符）+ 关键词 + 向量语义，支持按接口路径、接口名、功能名、编号、文件名以及自然语言描述检索。' +
        '返回命中列表：类型、所属项目、编号、标题、摘要、可直接打开的页面地址。回答任何与项目业务相关的问题前，先用它查证据。严格限定当前项目，不会自动跨项目；用户明确点名其它项目时才可指定 projectCode。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词、问题或接口路径' },
          projectCode: { type: 'string', description: '限定项目编码，不传则严格限定当前项目，禁止自动跨项目' },
          type: {
            type: 'string',
            enum: ['all', 'interface', 'change', 'term', 'module', 'adr', 'runbook', 'field', 'flow', 'page', 'code', 'table', 'project'],
            description: '限定知识类型，默认 all',
          },
          limit: { type: 'integer', description: '返回条数，默认 10' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description:
        '在项目导入时扫描的源码线索中检索（命中的源码文件、行号与代码片段）。覆盖主题：国密（SM2/SM3/SM4/商用密码/密评等）、加密与签名、鉴权与安全、数据与中间件、外部集成；也支持按类名、文件路径、配置项、业务关键词匹配。' +
        '回答"项目是否涉及国密/加密/某技术/某中间件/安全实现"这类问题时，必须调用本工具（并配合 search_knowledge），禁止只看项目概览就断言"没有"。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词，如 国密、SM2、SM4、加密、鉴权、Redis、deepwater 等' },
          projectCode: { type: 'string', description: '项目编码，不传则严格限定当前项目，禁止自动跨项目' },
          topic: { type: 'string', description: '限定主题（国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成），可不传' },
          limit: { type: 'integer', description: '返回条数，默认 12，最大 30' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_interfaces',
      description: '列出某个项目的接口档案（可按模块或关键词过滤），返回接口编号、名称、方法、路径、模块、摘要、源码位置。适合回答"这个项目有哪些接口/某模块有哪些接口"。',
      parameters: {
        type: 'object',
        properties: {
          projectCode: { type: 'string', description: '项目编码，不传用当前项目' },
          module: { type: 'string', description: '按模块名过滤（模糊匹配）' },
          keyword: { type: 'string', description: '按路径/名称/摘要关键词过滤' },
          limit: { type: 'integer', description: '返回条数，默认 40，最大 100' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_interface_detail',
      description: '读取某个接口的完整档案：一句话描述、详细业务规则、字段字典、调用了谁、被谁调用（含前端页面）、关联数据表、源码位置。interfaceId 可以传接口编号、接口路径或接口名称。',
      parameters: {
        type: 'object',
        properties: {
          interfaceId: { type: 'string', description: '当前项目里的接口编号、接口路径或接口名称' },
          projectCode: { type: 'string', description: '项目编码，不传则严格限定当前项目，禁止自动跨项目' },
        },
        required: ['interfaceId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_change_detail',
      description: '读取某条变更的完整档案：摘要、为什么改、需求来源、提出人、改动人、评审人、commit、分支、影响接口与页面、改动文件、是否破坏性、注意事项。changeNo 可传变更编号、commit hash 或摘要关键词。',
      parameters: {
        type: 'object',
        properties: {
          changeNo: { type: 'string', description: '变更编号（如 CHG-20261214-002）、commit hash 或关键词' },
          projectCode: { type: 'string', description: '项目编码，不传则严格限定当前项目，禁止自动跨项目' },
        },
        required: ['changeNo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_runbook',
      description: '读取运维手册全文（按手册ID或标题/正文关键词），不传项目时只查当前项目，禁止自动跨项目。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '手册ID，如 1' },
          keyword: { type: 'string', description: '按标题或正文关键词查找，如"发布""回滚""健康检查"' },
          projectCode: { type: 'string', description: '项目编码，不传用当前项目' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_project_overview',
      description: '读取项目整体档案：描述、技术栈、模块清单、术语表、架构决策、架构说明与链路、前端页面、本地启动步骤、外部依赖、账号入口、数据表、档案规模。',
      parameters: {
        type: 'object',
        properties: { projectCode: { type: 'string', description: '项目编码，不传用当前项目' } },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trace_question',
      description: '问题追溯：针对一个问题返回结论（之前是否改过、最近一次谁改的、相关业务逻辑分组）。适合回答"XX 之前改过吗/为什么改/谁改的/相关业务逻辑是什么"。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '用户的问题' },
          projectCode: { type: 'string', description: '项目编码，不传则严格限定当前项目，禁止自动跨项目' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'inspect_archive',
      description: '档案巡检：找出档案缺口（无接口、接口无变更记录、变更缺评审人/注意事项、缺字段字典、缺业务链路/运维手册、缺项目描述/架构说明/术语表/启动步骤/架构决策/前端页面/数据表/源码线索/自测题等），返回问题清单、分类、可一键补齐标记与处理入口。',
      parameters: {
        type: 'object',
        properties: { projectCode: { type: 'string', description: '项目编码，不传则巡检当前项目（当前不在项目内则巡检全部项目）' } },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_project_analysis',
      description:
        '把分析结果写入项目档案（自动补全/更新）。仅在用户明确要求写入且已通过界面二次确认授权、当前账号为管理员时才可成功；禁止自行决定写入。' +
        '只传需要更新的字段；flows / runbooks 传入会替换该项目原有的业务链路 / 运维手册。',
      parameters: {
        type: 'object',
        properties: {
          projectCode: { type: 'string', description: '项目编码，不传用当前项目' },
          description: { type: 'string', description: '项目一句话描述' },
          architecture: { type: 'string', description: '架构说明' },
          accessEntry: { type: 'string', description: '访问入口' },
          dependencies: { type: 'array', items: { type: 'string' }, description: '外部依赖清单' },
          setupSteps: { type: 'array', items: { type: 'string' }, description: '本地启动步骤（一步一条）' },
          glossary: {
            type: 'array',
            items: {
              type: 'object',
              properties: { term: { type: 'string' }, meaning: { type: 'string' } },
              required: ['term', 'meaning'],
            },
            description: '术语表',
          },
          adrs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                code: { type: 'string' }, title: { type: 'string' }, decision: { type: 'string' }, reason: { type: 'string' },
              },
              required: ['code', 'title', 'decision', 'reason'],
            },
            description: '架构决策（ADR）',
          },
          flows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                summary: { type: 'string' },
                steps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' }, desc: { type: 'string' }, interfaceId: { type: 'string' },
                    },
                    required: ['label', 'desc'],
                  },
                },
              },
              required: ['name', 'summary', 'steps'],
            },
            description: '业务链路',
          },
          runbooks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                category: { type: 'string', enum: ['部署', '监控', '故障', '备份'] },
                content: { type: 'string' },
                severity: { type: 'string', enum: ['高', '中', '低'] },
                owner: { type: 'string' },
              },
              required: ['title', 'category', 'content'],
            },
            description: '运维手册',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compare_changes',
      description:
        '对比两条变更/两个版本的差异，回答"这两个提交差在哪/v2.2和v2.3有什么不同"。' +
        '返回双方摘要、改动人、时间、影响接口/页面、破坏性标识、改动文件与diff摘要，并给出差异要点。',
      parameters: {
        type: 'object',
        properties: {
          changeA: { type: 'string', description: '第一条变更编号或commit hash（如 CHG-20261214-002）' },
          changeB: { type: 'string', description: '第二条变更编号或commit hash' },
          projectCode: { type: 'string', description: '项目编码，不传则用当前项目' },
        },
        required: ['changeA', 'changeB'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline',
      description:
        '查看某个接口/页面/模块的变更演进时间线，回答"这个接口改过几次/谁改的/怎么演变的"。' +
        '按时间排序返回每次变更的编号、日期、摘要、改动人、破坏性标识，并统计总次数与破坏性次数。',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: '当前项目里的接口编号、接口路径、页面ID或模块名；留空则列出整个项目的变更时间线' },
          projectCode: { type: 'string', description: '项目编码，不传则用当前项目' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_usage',
      description:
        '反向引用分析：查某个接口被哪些前端页面、业务链路调用，以及哪些变更改过它。' +
        '回答"改这个接口会影响哪里/谁在用这个接口"，用于评估改动影响范围。',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: '接口ID、接口路径或接口名称' },
          projectCode: { type: 'string', description: '项目编码，不传则用当前项目' },
        },
        required: ['target'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'explain_error',
      description:
        '错误码定位：输入错误码或错误文案，返回含义、触发条件、关联接口与排查线索。' +
        '回答"40101是什么错误/这个报错怎么解决"。检索接口档案的错误码说明与业务规则。',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string', description: '错误码（如 40101）或错误文案片段' },
          projectCode: { type: 'string', description: '项目编码，不传则用当前项目' },
        },
        required: ['code'],
      },
    },
  },
] as const;

/** 严格项目隔离：只解析用户显式指定的项目或当前项目，不回退到其它项目 */
function resolveProject(ctx: ToolContext, projectCode?: string): string {
  return projectCode?.trim() || ctx.currentProjectCode || '';
}

/**
 * 严格项目隔离：只在用户显式指定的项目或当前项目内查找，绝不自动遍历其它项目。
 * 用户没有点名其他项目时，模型不得跨项目取证。
 */
function findInProject<T>(
  ctx: ToolContext,
  explicitProject: string | undefined,
  pick: (scope: ProjectScope) => T | undefined,
): { item: T; projectCode: string } | null {
  const code = explicitProject?.trim() || ctx.currentProjectCode;
  if (!code) return null;
  const scope = getProjectScope(code);
  if (!scope) return null;
  const item = pick(scope);
  return item === undefined ? null : { item, projectCode: code };
}

function findInterface(scope: ProjectScope, key: string) {
  const k = key.trim();
  const kl = k.toLowerCase();
  const norm = normalizeApiPath(k);
  const normOk = norm.length > 2;
  // 1) 编号 / 名称精确
  let hit = scope.interfaces.find((a) => a.interfaceId.toLowerCase() === kl || a.name.toLowerCase() === kl);
  if (hit) return hit;
  // 2) 路径精确
  if (normOk) {
    hit = scope.interfaces.find((a) => normalizeApiPath(a.path) === norm);
    if (hit) return hit;
  }
  // 3) 路径/名称包含
  hit = scope.interfaces.find((a) => {
    const ap = normalizeApiPath(a.path);
    return (
      a.path.toLowerCase().includes(kl) ||
      a.name.toLowerCase().includes(kl) ||
      (normOk && (ap.endsWith(norm) || norm.endsWith(ap))) ||
      a.interfaceId.toLowerCase().includes(kl)
    );
  });
  return hit;
}

function findChange(scope: ProjectScope, key: string) {
  const kl = key.trim().toLowerCase();
  let hit = scope.changes.find((c) => c.changeNo.toLowerCase() === kl || c.commitHash.toLowerCase() === kl);
  if (hit) return hit;
  return scope.changes.find(
    (c) => c.changeNo.toLowerCase().includes(kl) || c.commitHash.toLowerCase().startsWith(kl) || c.summary.toLowerCase().includes(kl),
  );
}

/** 执行一个工具调用（search_knowledge 会做向量语义召回，因此为异步） */
export async function executeTool(name: string, rawArgs: Record<string, unknown>, ctx: ToolContext): Promise<ToolExecutionResult> {
  const args = rawArgs ?? {};

  switch (name) {
    case 'list_projects': {
      const list = getAllProjects().map((p) => {
        const s = getProjectScope(p.projectCode);
        return {
          projectCode: p.projectCode,
          projectName: p.projectName,
          description: p.description,
          owner: p.owner,
          status: p.status,
          sourceType: p.sourceType ?? 'builtin',
          interfaces: s?.interfaces.length ?? 0,
          changes: s?.changes.length ?? 0,
          flows: s?.flows.length ?? 0,
          runbooks: s?.runbooks.length ?? 0,
          frontendPages: p.frontendPages?.length ?? 0,
          openUrl: `/projects/${p.projectCode}`,
        };
      });
      return {
        ok: true,
        summary: `列出全部项目（${list.length} 个）`,
        content: JSON.stringify({ currentProject: ctx.currentProjectCode, projects: list }),
      };
    }

    case 'open_page': {
      let pageKey = String(args.page ?? 'overview');
      if (PAGE_ALIAS[pageKey]) pageKey = PAGE_ALIAS[pageKey];
      const page = AGENT_PAGES.find((p) => p.key === pageKey) ?? AGENT_PAGES[0];
      const code = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode;
      if (!code) {
        return { ok: false, summary: '打开页面失败：缺少项目编码', content: JSON.stringify({ error: '缺少 projectCode，且当前不在任何项目内；可先调用 list_projects 获取项目编码' }) };
      }
      if (!getProjectScope(code)) {
        return { ok: false, summary: `打开页面失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      }
      const params = new URLSearchParams();
      if (args.open) params.set('open', String(args.open));
      // 源码线索页用 topic 直接定位到命中的证据分组
      const topic = args.topic ? String(args.topic) : '';
      if (topic) params.set('topic', topic);
      const qs = params.toString();
      const to = `/projects/${code}${page.suffix}${qs ? `?${qs}` : ''}`;

      if (ctx.autoNavigate) ctx.navigate(to);
      const locator = args.open ? String(args.open) : topic;
      const locatorLabel = locator ? readableLocator(code, page.key, locator) : '';
      return {
        ok: true,
        // 明确告诉模型是否真的跳转了：autoNavigate 关闭时只生成链接，禁止说"已打开"
        summary: ctx.autoNavigate
          ? `已在主内容区真实打开页面：${page.label}${locatorLabel ? ` · ${locatorLabel}` : ''}`
          : `仅生成了页面链接，未自动跳转（用户当前关闭了自动跳转）：${page.label}${locatorLabel ? ` · ${locatorLabel}` : ''}。回答里只能说"可打开此链接"，不得说"已打开"。`,
        link: { label: `${page.label}${locatorLabel ? `：${locatorLabel}` : ''}`, to },
        content: JSON.stringify({
          opened: to,
          autoNavigated: ctx.autoNavigate,
          message: ctx.autoNavigate ? '主内容区已切换到该页面，助手面板保持打开，用户能同时看到页面与你的回答。请在回答正文里完整回答用户的问题（如介绍项目内容），不要只写“已打开页面”。' : '未开启自动跳转，请在回答里给出链接让用户自己点。',
        }),
      };
    }

    case 'search_knowledge': {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, summary: '检索失败：缺少关键词', content: JSON.stringify({ error: 'query 不能为空' }) };
      const explicit = args.projectCode ? String(args.projectCode) : undefined;
      const project = explicit ?? ctx.currentProjectCode ?? undefined;
      if (!project) {
        return { ok: false, summary: '检索失败：请先进入某个项目或明确指定 projectCode', content: JSON.stringify({ error: '项目隔离限制：未指定项目时不允许跨项目检索' }) };
      }
      const type = (args.type as KnowledgeType | 'all' | undefined) ?? 'all';
      const limit = typeof args.limit === 'number' ? Math.min(Math.max(args.limit, 1), 20) : 10;
      const res = await hybridSearch(query, { type, limit, project });
      const hits = res.hits;
      const items = hits.map((h) => ({
        type: h.type,
        projectCode: h.projectCode,
        projectName: h.projectName,
        code: h.code,
        title: h.title,
        subtitle: h.subtitle,
        snippet: h.snippet,
        route: h.route,
      }));
      const tags: string[] = [];
      if (res.structured) tags.push('结构化精确命中');
      if (res.semantic) tags.push('向量语义');
      const semanticTag = tags.length > 0 ? `（三路检索：关键词+${tags.join('+')}）` : '（关键词检索）';
      return {
        ok: true,
        summary: `检索「${query}」命中 ${items.length} 条${semanticTag}（仅限 ${project}）`,
        content: JSON.stringify({
          query,
          project,
          isolation: 'strict',
          semantic: res.semantic,
          semanticError: res.error,
          total: items.length,
          hits: items,
        }),
        link: hits[0] && hits[0].type === 'interface'
          ? { label: `查看接口：${shortLabel(hits[0].title || hits[0].code)}`, to: hits[0].route }
          : undefined,
      };
    }

    case 'search_code': {
      const query = String(args.query ?? '').trim();
      const topicFilter = args.topic ? String(args.topic).trim() : '';
      if (!query && !topicFilter) {
        return { ok: false, summary: '源码检索失败：缺少关键词', content: JSON.stringify({ error: 'query 不能为空' }) };
      }
      const explicit = args.projectCode ? String(args.projectCode) : undefined;
      const limit = typeof args.limit === 'number' ? Math.min(Math.max(args.limit, 1), 30) : 12;
      const qLower = query.toLowerCase();
      const tokens = Array.from(new Set(qLower.split(/[\s,，、/|]+/).filter((t) => t.length >= 1)));

      const searchIn = (code: string) => {
        const proj = getProject(code);
        const evidence = proj?.codeEvidence ?? [];
        const scored = evidence
          .map((ev) => {
            const hay = `${ev.topic} ${ev.term} ${ev.file} ${ev.snippet}`.toLowerCase();
            let score = 0;
            if (qLower && hay.includes(qLower)) score += 10;
            tokens.forEach((t) => {
              if (hay.includes(t)) score += 3;
              if (ev.term.toLowerCase() === t || ev.topic.toLowerCase() === t) score += 6;
            });
            if (topicFilter && ev.topic === topicFilter) score += 8;
            return { ev, score };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);
        return { proj, scored };
      };

      const code = explicit?.trim() || ctx.currentProjectCode;
      if (!code) {
        return { ok: false, summary: '源码检索失败：请先进入项目或明确指定 projectCode', content: JSON.stringify({ error: '项目隔离限制：未指定项目时不跨项目检索源码' }) };
      }
      const { proj, scored } = searchIn(code);
      const hits = scored.slice(0, limit).map(({ ev }) => ({
        topic: ev.topic,
        term: ev.term,
        file: ev.file,
        line: ev.line,
        snippet: ev.snippet,
      }));
      const files = Array.from(new Set(hits.map((h) => h.file)));
      const topics = Array.from(new Set(hits.map((h) => h.topic)));
      const sources = collectSources(
        code,
        hits.map((h) => ({ file: h.file, line: h.line, snippet: h.snippet, term: h.term, topic: h.topic })),
        24,
      );
      if ((proj?.codeEvidence ?? []).length === 0) {
        return {
          ok: true,
          summary: `项目 ${code} 没有源码线索（需重新导入以扫描源码）`,
          content: JSON.stringify({
            projectCode: code,
            query,
            hits: [],
            note: '该项目档案里没有源码线索（可能是旧版本导入）；请重新导入本地文件夹/GitHub 项目以扫描源码关键词。',
          }),
        };
      }
      return {
        ok: true,
        summary: `源码检索「${query || topicFilter}」命中 ${hits.length} 处（${files.length} 个文件，仅限 ${code}）`,
        link: { label: `查看源码线索${topics[0] ? `：${topics[0]}` : ''}`, to: `/projects/${code}/code${topics[0] ? `?topic=${encodeURIComponent(topics[0])}` : ''}` },
        sources,
        content: JSON.stringify({
          projectCode: code,
          projectName: proj?.projectName,
          query,
          topic: topicFilter || undefined,
          isolation: 'strict',
          totalHits: scored.length,
          returned: hits.length,
          files,
          topics,
          hits,
          note: hits.length === 0 ? '未命中：可换更具体的关键词（SM2/SM4/国密/加密/鉴权/Redis 等），或确认项目已重新导入以生成源码线索。' : undefined,
        }),
      };
    }

    case 'list_interfaces': {
      const code = resolveProject(ctx, args.projectCode as string | undefined);
      const scope = getProjectScope(code);
      if (!scope) return { ok: false, summary: `未找到项目 ${code}`, content: JSON.stringify({ error: `未找到项目 ${code}，可用项目：${getAllProjects().map((p) => p.projectCode).join('、')}` }) };
      const moduleKw = args.module ? String(args.module).toLowerCase() : '';
      const kw = args.keyword ? String(args.keyword).toLowerCase() : '';
      const limit = typeof args.limit === 'number' ? Math.min(Math.max(args.limit, 1), 100) : 40;
      const all = scope.interfaces.filter((a) => {
        if (moduleKw && !a.module.toLowerCase().includes(moduleKw)) return false;
        if (kw && ![a.interfaceId, a.name, a.path, a.summary, a.module].join(' ').toLowerCase().includes(kw)) return false;
        return true;
      });
      const list = all.slice(0, limit).map((a) => ({
        interfaceId: a.interfaceId,
        name: a.name,
        method: a.method,
        path: a.path,
        module: a.module,
        summary: a.summary.slice(0, 100),
        sourceFile: a.sourceFile,
        openUrl: `/projects/${code}/interfaces?open=${encodeURIComponent(a.interfaceId)}`,
      }));
      const sources = collectSources(code, list.map((a) => ({ file: a.sourceFile })), 20);
      return {
        ok: true,
        summary: `列出项目 ${code} 的接口（匹配 ${all.length} 个，返回 ${list.length} 个）`,
        link: { label: '打开接口档案', to: `/projects/${code}/interfaces` },
        sources,
        content: JSON.stringify({ projectCode: code, total: all.length, returned: list.length, interfaces: list }),
      };
    }

    case 'get_interface_detail': {
      const key = String(args.interfaceId ?? '').trim();
      if (!key) return { ok: false, summary: '读取接口失败：缺少 interfaceId', content: JSON.stringify({ error: 'interfaceId 不能为空，可传接口编号、路径或名称' }) };
      const found = findInProject<ProjectScope['interfaces'][number]>(
        ctx,
        args.projectCode ? String(args.projectCode) : undefined,
        (s) => findInterface(s, key),
      );
      if (!found) {
        return { ok: false, summary: `未找到接口 ${key}`, content: JSON.stringify({ error: `未找到接口 ${key}`, hint: '可用 search_knowledge 或 list_interfaces 先查接口编号/路径' }) };
      }
      const a = found.item;
      const code = found.projectCode;
      const to = `/projects/${code}/interfaces?open=${encodeURIComponent(a.interfaceId)}`;
      const sources = collectSources(code, [{ file: a.sourceFile }], 4);
      return {
        ok: true,
        summary: `读取接口 ${a.name || a.interfaceId}`,
        link: { label: `查看接口：${shortLabel(a.name || a.interfaceId)}`, to },
        sources,
        content: JSON.stringify({
          projectCode: code,
          interfaceId: a.interfaceId,
          name: a.name,
          method: a.method,
          path: a.path,
          module: a.module,
          summary: a.summary,
          detailRules: a.detailRules,
          fields: a.fields ?? [],
          calls: a.calls,
          calledBy: a.calledBy,
          relatedTables: a.relatedTables,
          owner: a.owner,
          status: a.status,
          updatedAt: a.updatedAt,
          sourceFile: a.sourceFile,
          openUrl: to,
        }),
      };
    }

    case 'get_change_detail': {
      const key = String(args.changeNo ?? '').trim();
      if (!key) return { ok: false, summary: '读取变更失败：缺少 changeNo', content: JSON.stringify({ error: 'changeNo 不能为空，可传变更编号、commit hash 或关键词' }) };
      const found = findInProject<ProjectScope['changes'][number]>(
        ctx,
        args.projectCode ? String(args.projectCode) : undefined,
        (s) => findChange(s, key),
      );
      if (!found) {
        return { ok: false, summary: `未找到变更 ${key}`, content: JSON.stringify({ error: `未找到变更 ${key}` }) };
      }
      const c = found.item;
      const code = found.projectCode;
      const to = `/projects/${code}/changes?open=${encodeURIComponent(c.changeNo)}`;
      return {
        ok: true,
        summary: `读取变更「${shortLabel(c.summary, 20)}」`,
        link: { label: `查看变更：${shortLabel(c.summary, 20) || c.changeNo}`, to },
        content: JSON.stringify({
          projectCode: code,
          changeNo: c.changeNo,
          summary: c.summary,
          changeType: c.changeType,
          status: c.status,
          reason: c.reason,
          source: c.source,
          requester: c.requester,
          author: c.author,
          reviewer: c.reviewer || '待指定',
          commitHash: c.commitHash,
          branch: c.branch,
          affectedApis: c.affectedApis,
          affectedPages: c.affectedPages ?? [],
          changedFiles: (c.changedFiles ?? []).slice(0, 30),
          breaking: c.breaking,
          notes: c.notes ?? '',
          createdAt: c.createdAt,
          openUrl: to,
        }),
      };
    }

    case 'get_runbook': {
      const id = args.id ? String(args.id) : '';
      const keyword = args.keyword ? String(args.keyword) : '';
      if (!id && !keyword) return { ok: false, summary: '读取手册失败：缺少 id 或 keyword', content: JSON.stringify({ error: '请提供 id 或 keyword' }) };
      const found = findInProject<ProjectScope['runbooks'][number]>(
        ctx,
        args.projectCode ? String(args.projectCode) : undefined,
        (s) => s.runbooks.find((r) => (id ? String(r.id) === id : r.title.includes(keyword) || r.content.includes(keyword))),
      );
      if (!found) {
        return { ok: false, summary: `未找到运维手册${id ? ` ${id}` : keyword ? `「${keyword}」` : ''}`, content: JSON.stringify({ error: '未找到对应运维手册，可先用 search_knowledge 检索' }) };
      }
      const r = found.item;
      const code = found.projectCode;
      const to = `/projects/${code}/ops?open=${r.id}`;
      return {
        ok: true,
        summary: `读取运维手册：${r.title}`,
        link: { label: `查看手册：${r.title}`, to },
        content: JSON.stringify({
          projectCode: code,
          id: r.id,
          title: r.title,
          category: r.category,
          severity: r.severity,
          owner: r.owner,
          content: r.content,
          updatedAt: r.updatedAt,
          openUrl: to,
        }),
      };
    }

    case 'get_project_overview': {
      const code = resolveProject(ctx, args.projectCode as string | undefined);
      const s = getProjectScope(code);
      if (!s) return { ok: false, summary: `未找到项目 ${code}`, content: JSON.stringify({ error: `未找到项目 ${code}`, available: getAllProjects().map((p) => p.projectCode) }) };
      const p = s.project;
      const sources = collectSources(p.projectCode, (p.frontendPages ?? []).map((pg) => ({ file: pg.sourceFile })), 12);
      return {
        ok: true,
        summary: `读取项目档案：${p.projectName}`,
        link: { label: `打开项目概览：${p.projectName}`, to: `/projects/${p.projectCode}` },
        sources,
        content: JSON.stringify({
          projectCode: p.projectCode,
          projectName: p.projectName,
          status: p.status,
          owner: p.owner,
          description: p.description,
          sourceType: p.sourceType ?? 'builtin',
          techStack: p.techStack,
          architecture: p.architecture ?? '',
          chains: p.chains ?? [],
          modules: p.modules ?? [],
          glossary: p.glossary ?? [],
          adrs: p.adrs ?? [],
          setupSteps: p.setupSteps ?? [],
          dependencies: p.dependencies ?? [],
          accessEntry: p.accessEntry ?? '',
          frontendPages: (p.frontendPages ?? []).map((pg) => ({
            path: pg.path,
            name: pg.name,
            sourceFile: pg.sourceFile,
            apis: pg.apis.slice(0, 8).map((a) => `${a.method} ${a.path}${a.interfaceId ? ` → ${a.interfaceId}` : ''}`),
          })),
          tables: s.tables,
          codeEvidenceSummary: (() => {
            const ev = p.codeEvidence ?? [];
            if (ev.length === 0) return [];
            const map = new Map<string, { count: number; terms: Set<string>; files: Set<string> }>();
            ev.forEach((e) => {
              const st = map.get(e.topic) ?? { count: 0, terms: new Set<string>(), files: new Set<string>() };
              st.count++;
              st.terms.add(e.term);
              st.files.add(e.file);
              map.set(e.topic, st);
            });
            return Array.from(map.entries()).map(([topic, st]) => ({
              topic,
              count: st.count,
              terms: Array.from(st.terms).slice(0, 10),
              files: Array.from(st.files).slice(0, 6),
            }));
          })(),
          codeEvidenceNote: (p.codeEvidence ?? []).length > 0
            ? '以上为导入时源码扫描命中的线索摘要；查看具体文件/行号/片段请调用 search_code。'
            : '该项目没有源码线索（需重新导入本地文件夹/GitHub 项目以扫描源码）。',
          counts: {
            interfaces: s.interfaces.length,
            changes: s.changes.length,
            flows: s.flows.length,
            runbooks: s.runbooks.length,
            frontendPages: p.frontendPages?.length ?? 0,
          },
          openUrl: `/projects/${p.projectCode}`,
        }),
      };
    }

    case 'trace_question': {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, summary: '追溯失败：缺少问题', content: JSON.stringify({ error: 'query 不能为空' }) };
      const project = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode ?? undefined;
      const r = traceQuestion(query, project);
      return {
        ok: true,
        summary: `追溯「${query}」：${r.hasChanges ? '之前改过' : '未找到相关变更'}`,
        content: JSON.stringify({
          query,
          verdict: r.verdict,
          hasChanges: r.hasChanges,
          latestChange: r.latestChange
            ? {
                projectCode: r.latestChange.projectCode,
                changeNo: r.latestChange.changeNo,
                summary: r.latestChange.summary,
                author: r.latestChange.author,
                date: r.latestChange.date,
                openUrl: `/projects/${r.latestChange.projectCode ?? project ?? ''}/changes?open=${encodeURIComponent(r.latestChange.changeNo)}`,
              }
            : null,
          groups: r.groups.map((g) => ({
            type: g.type,
            label: g.label,
            hits: g.hits.slice(0, 5).map((h) => ({ projectCode: h.projectCode, code: h.code, title: h.title, subtitle: h.subtitle, route: h.route })),
          })),
        }),
        link: r.latestChange
          ? { label: `查看变更：${shortLabel(r.latestChange.summary || '', 20) || r.latestChange.changeNo}`, to: `/projects/${r.latestChange.projectCode ?? project ?? ''}/changes?open=${encodeURIComponent(r.latestChange.changeNo)}` }
          : undefined,
      };
    }

    case 'inspect_archive': {
      const project = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode ?? undefined;
      if (!project) {
        return { ok: false, summary: '巡检失败：请先进入项目或明确指定 projectCode', content: JSON.stringify({ error: '项目隔离限制：未指定项目时不巡检全部项目' }) };
      }
      const findings = runInspection(project);
      return {
        ok: true,
        summary: `档案巡检：发现 ${findings.length} 项待完善`,
        content: JSON.stringify({ project: project ?? '全部项目', total: findings.length, findings }),
      };
    }

    case 'save_project_analysis': {
      // 双重闸门：用户二次确认授权（本轮 allowWrite）+ 当前登录用户是管理员
      if (!ctx.allowWrite) {
        return { ok: false, summary: '写入被拒绝：需要用户二次确认授权', content: JSON.stringify({ error: '写入项目档案需要用户在提问时明确授权（二次确认）。请提示用户说“允许写入档案”或在确认弹窗中同意后重试；禁止自行写入。' }) };
      }
      if (!isAdmin()) {
        return { ok: false, summary: '写入被拒绝：当前账号无管理员权限', content: JSON.stringify({ error: '只有管理员可以授权智能体写入项目档案，请联系管理员。' }) };
      }
      const code = resolveProject(ctx, args.projectCode as string | undefined);
      const project = getProject(code);
      if (!project) {
        return { ok: false, summary: `写入失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      }
      const written: string[] = [];

      // 项目级字段
      const patch: Record<string, unknown> = {};
      if (typeof args.description === 'string' && args.description.trim()) {
        patch.description = args.description.trim();
        written.push('项目描述');
      }
      if (typeof args.architecture === 'string' && args.architecture.trim()) {
        patch.architecture = args.architecture.trim();
        written.push('架构说明');
      }
      if (typeof args.accessEntry === 'string' && args.accessEntry.trim()) {
        patch.accessEntry = args.accessEntry.trim();
        written.push('访问入口');
      }
      if (Array.isArray(args.dependencies)) {
        const deps = (args.dependencies as unknown[]).map((x) => String(x ?? '').trim()).filter(Boolean);
        if (deps.length > 0) {
          patch.dependencies = deps;
          written.push(`依赖（${deps.length} 项）`);
        }
      }
      if (Array.isArray(args.setupSteps)) {
        const steps = (args.setupSteps as unknown[]).map((x) => String(x ?? '').trim()).filter(Boolean);
        if (steps.length > 0) {
          patch.setupSteps = steps;
          written.push(`启动步骤（${steps.length} 步）`);
        }
      }
      if (Array.isArray(args.glossary)) {
        const glossary = (args.glossary as Array<Record<string, unknown>>)
          .map((g) => ({ term: String(g?.term ?? '').trim(), meaning: String(g?.meaning ?? '').trim() }))
          .filter((g) => g.term && g.meaning);
        if (glossary.length > 0) {
          patch.glossary = glossary;
          written.push(`术语（${glossary.length} 条）`);
        }
      }
      if (Array.isArray(args.adrs)) {
        const adrs: AdrItem[] = (args.adrs as Array<Record<string, unknown>>)
          .map((a, i) => ({
            code: String(a?.code ?? `ADR-${String(i + 1).padStart(3, '0')}`).trim(),
            title: String(a?.title ?? '').trim(),
            decision: String(a?.decision ?? '').trim(),
            reason: String(a?.reason ?? '').trim(),
          }))
          .filter((a) => a.title && a.decision);
        if (adrs.length > 0) {
          patch.adrs = adrs;
          written.push(`架构决策（${adrs.length} 条）`);
        }
      }
      if (Object.keys(patch).length > 0) {
        updateProject(code, patch);
      }

      // 档案分桶：业务链路 / 运维手册
      const archivePatch: { flows?: BusinessFlow[]; runbooks?: OpsRunbook[] } = {};
      if (Array.isArray(args.flows)) {
        const flows: BusinessFlow[] = (args.flows as Array<Record<string, unknown>>)
          .map((f, i) => ({
            id: String(f?.id ?? `flow-ai-${i + 1}`),
            projectCode: code,
            name: String(f?.name ?? '').trim(),
            summary: String(f?.summary ?? '').trim(),
            steps: (Array.isArray(f?.steps) ? (f.steps as Array<Record<string, unknown>>) : [])
              .map((s) => ({
                label: String(s?.label ?? '').trim(),
                desc: String(s?.desc ?? '').trim(),
                interfaceId: s?.interfaceId ? String(s.interfaceId) : undefined,
              }))
              .filter((s) => s.label),
          }))
          .filter((f) => f.name && f.steps.length > 0);
        if (flows.length > 0) {
          archivePatch.flows = flows;
          written.push(`业务链路（${flows.length} 条）`);
        }
      }
      if (Array.isArray(args.runbooks)) {
        const allowedCat = new Set(['部署', '监控', '故障', '备份']);
        const allowedSev = new Set(['高', '中', '低']);
        const now = new Date().toISOString().slice(0, 19);
        const runbooks: OpsRunbook[] = (args.runbooks as Array<Record<string, unknown>>)
          .map((r, i) => ({
            id: i + 1,
            projectCode: code,
            title: String(r?.title ?? '').trim(),
            category: (allowedCat.has(String(r?.category)) ? String(r.category) : '部署') as OpsRunbook['category'],
            content: String(r?.content ?? '').trim(),
            severity: (allowedSev.has(String(r?.severity)) ? String(r.severity) : '中') as OpsRunbook['severity'],
            owner: String(r?.owner ?? 'AI 分析').trim() || 'AI 分析',
            updatedAt: now,
          }))
          .filter((r) => r.title && r.content);
        if (runbooks.length > 0) {
          archivePatch.runbooks = runbooks;
          written.push(`运维手册（${runbooks.length} 篇）`);
        }
      }
      if (Object.keys(archivePatch).length > 0) {
        saveUserArchive(code, archivePatch);
      }

      if (written.length === 0) {
        return { ok: false, summary: '没有可写入的字段', content: JSON.stringify({ error: '未提供任何有效字段（description/glossary/dependencies/setupSteps/architecture/adrs/flows/runbooks 等）' }) };
      }
      return {
        ok: true,
        summary: `已写入项目档案：${written.join('、')}`,
        link: { label: `查看 ${project.projectName} 概览`, to: `/projects/${code}` },
        content: JSON.stringify({ projectCode: code, written, message: '已保存到服务端数据库档案，页面数据会在下次渲染时读取到最新内容。' }),
      };
    }

    // ---------- 对比 / 时间线 / 反向引用 / 错误码 ----------
    case 'compare_changes': {
      const code = resolveProject(ctx, args.projectCode ? String(args.projectCode) : undefined);
      if (!code) return { ok: false, summary: '对比失败：请先进入项目', content: JSON.stringify({ error: '缺少项目编码' }) };
      const scope = getProjectScope(code);
      if (!scope) return { ok: false, summary: `对比失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      const a = findChange(scope, String(args.changeA ?? ''));
      const b = findChange(scope, String(args.changeB ?? ''));
      if (!a || !b) {
        return { ok: false, summary: '对比失败：未找到变更', content: JSON.stringify({ error: `未找到变更：${!a ? args.changeA : ''} ${!b ? args.changeB : ''}` }) };
      }
      const brief = (c: typeof a) => ({
        changeNo: c.changeNo, summary: c.summary, changeType: c.changeType,
        date: c.createdAt, author: c.author, version: c.version,
        breaking: c.breaking, status: c.status,
        affectedApis: c.affectedApis, affectedPages: c.affectedPages ?? [],
        changedFiles: (c.changedFiles ?? []).slice(0, 20),
        commitHash: c.commitHash,
        notes: c.notes ?? '',
        openUrl: `/projects/${code}/changes?open=${encodeURIComponent(c.changeNo)}`,
      });
      const setA = new Set(a.affectedApis);
      const onlyA = a.affectedApis.filter((x) => !new Set(b.affectedApis).has(x));
      const onlyB = b.affectedApis.filter((x) => !setA.has(x));
      const diffs: string[] = [];
      if (a.changeType !== b.changeType) diffs.push(`变更类型：${a.changeType} → ${b.changeType}`);
      if (a.breaking !== b.breaking) diffs.push(`破坏性：${a.breaking ? '是' : '否'} → ${b.breaking ? '是' : '否'}`);
      if (a.author !== b.author) diffs.push(`改动人：${a.author} → ${b.author}`);
      if (onlyA.length) diffs.push(`仅 ${a.changeNo} 影响：${onlyA.join('、')}`);
      if (onlyB.length) diffs.push(`仅 ${b.changeNo} 影响：${onlyB.join('、')}`);
      if (a.version !== b.version) diffs.push(`版本：${a.version ?? '未指定'} → ${b.version ?? '未指定'}`);
      return {
        ok: true,
        summary: `已对比 ${a.changeNo} 与 ${b.changeNo}`,
        content: JSON.stringify({
          projectCode: code,
          a: brief(a), b: brief(b),
          commonApis: a.affectedApis.filter((x) => new Set(b.affectedApis).has(x)),
          onlyA, onlyB,
          diffHighlights: diffs.length > 0 ? diffs : ['两条变更的影响范围与关键属性基本一致'],
          note: '逐行 diff 见各变更的代码对比视图；此处为结构化摘要。',
        }),
        link: { label: `查看变更：${shortLabel(b.summary || '', 20) || b.changeNo}`, to: `/projects/${code}/changes?open=${encodeURIComponent(b.changeNo)}` },
      };
    }

    case 'timeline': {
      const code = resolveProject(ctx, args.projectCode ? String(args.projectCode) : undefined);
      if (!code) return { ok: false, summary: '时间线失败：请先进入项目', content: JSON.stringify({ error: '缺少项目编码' }) };
      const scope = getProjectScope(code);
      if (!scope) return { ok: false, summary: `时间线失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      const target = String(args.target ?? '').trim();
      let changes = [...scope.changes];
      let matchedInterface: string | undefined;
      if (target) {
        const iface = findInterface(scope, target);
        matchedInterface = iface?.interfaceId;
        const key = matchedInterface ?? target;
        changes = changes.filter((c) => c.affectedApis.some((x) => x === key || x.toLowerCase() === key.toLowerCase()));
        if (changes.length === 0) {
          // 退而求其次：按摘要关键词匹配
          changes = scope.changes.filter((c) => `${c.summary}${c.notes ?? ''}`.toLowerCase().includes(target.toLowerCase()));
        }
      }
      changes.sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || ''));
      const total = changes.length;
      const breaking = changes.filter((c) => c.breaking).length;
      const items = changes.slice(-30).map((c) => ({
        changeNo: c.changeNo, date: c.createdAt, summary: c.summary,
        author: c.author, changeType: c.changeType, breaking: c.breaking,
        version: c.version, commitHash: c.commitHash,
        openUrl: `/projects/${code}/changes?open=${encodeURIComponent(c.changeNo)}`,
      }));
      return {
        ok: true,
        summary: target ? `「${target}」共 ${total} 次变更（含 ${breaking} 次破坏性）` : `项目共 ${total} 次变更`,
        content: JSON.stringify({
          projectCode: code, target: target || null,
          matchedInterface: matchedInterface ?? null,
          total, breakingCount: breaking,
          timeline: items,
          truncated: total > items.length,
          hint: '按时间正序排列；破坏性变更需重点关注兼容性。',
        }),
        link: items.length > 0
          ? { label: `查看最近变更：${shortLabel(items[items.length - 1].summary || '', 20) || items[items.length - 1].changeNo}`, to: items[items.length - 1].openUrl }
          : undefined,
      };
    }

    case 'find_usage': {
      const code = resolveProject(ctx, args.projectCode ? String(args.projectCode) : undefined);
      if (!code) return { ok: false, summary: '反向引用失败：请先进入项目', content: JSON.stringify({ error: '缺少项目编码' }) };
      const scope = getProjectScope(code);
      if (!scope) return { ok: false, summary: `反向引用失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      const target = String(args.target ?? '').trim();
      if (!target) return { ok: false, summary: '反向引用失败：缺少接口', content: JSON.stringify({ error: 'target 不能为空' }) };
      const iface = findInterface(scope, target);
      if (!iface) return { ok: false, summary: `未找到接口「${target}」`, content: JSON.stringify({ error: `项目中未找到接口：${target}` }) };
      const key = iface.interfaceId;
      const pages = scope.project.frontendPages ?? [];
      const usedByPages = pages.filter((p) => (p.apis ?? []).some((a) => {
        const ap = normalizeApiPath(a.path);
        const ip = normalizeApiPath(iface.path);
        return ap === ip || (ip.length > 4 && (ap.includes(ip) || ip.includes(ap)));
      })).map((p) => ({ name: p.name, path: p.path, sourceFile: p.sourceFile }));
      const usedByFlows = scope.flows.filter((f) => f.steps.some((s) => s.interfaceId === key)).map((f) => ({
        id: f.id, name: f.name,
        openUrl: `/projects/${code}/flows?open=${encodeURIComponent(f.id)}`,
      }));
      const changedBy = scope.changes.filter((c) => c.affectedApis.includes(key)).map((c) => ({
        changeNo: c.changeNo, summary: c.summary, author: c.author, date: c.createdAt, breaking: c.breaking,
      }));
      const impact = usedByPages.length + usedByFlows.length;
      const sources = collectSources(code, usedByPages.map((p) => ({ file: p.sourceFile })), 12);
      return {
        ok: true,
        summary: `${key} 被 ${usedByPages.length} 个页面、${usedByFlows.length} 条链路引用，${changedBy.length} 次变更涉及`,
        sources,
        content: JSON.stringify({
          projectCode: code,
          interface: { interfaceId: key, name: iface.name, method: iface.method, path: iface.path },
          calledByDeclared: iface.calledBy ?? [],
          usedByPages, usedByFlows, changedBy,
          impactLevel: impact >= 5 ? '高' : impact >= 2 ? '中' : '低',
          note: '页面引用基于导入时扫描的 API 调用；如代码已更新请重新导入以刷新。',
          openUrl: `/projects/${code}/interfaces?open=${encodeURIComponent(key)}`,
        }),
        link: { label: `查看接口：${shortLabel(iface.name || key)}`, to: `/projects/${code}/interfaces?open=${encodeURIComponent(key)}` },
      };
    }

    case 'explain_error': {
      const code = resolveProject(ctx, args.projectCode ? String(args.projectCode) : undefined);
      if (!code) return { ok: false, summary: '错误码定位失败：请先进入项目', content: JSON.stringify({ error: '缺少项目编码' }) };
      const scope = getProjectScope(code);
      if (!scope) return { ok: false, summary: `错误码定位失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      const input = String(args.code ?? '').trim();
      if (!input) return { ok: false, summary: '错误码定位失败：缺少错误码', content: JSON.stringify({ error: 'code 不能为空' }) };
      const lower = input.toLowerCase();
      // 1) 接口字段字典里带错误码说明的（errorCodes 若存在），或业务规则里提到该错误码
      const hits = scope.interfaces.filter((a) => {
        const blob = `${a.summary}${a.detailRules}${JSON.stringify(a.fields ?? '')}`.toLowerCase();
        return blob.includes(lower);
      }).slice(0, 8).map((a) => ({
        interfaceId: a.interfaceId, name: a.name, method: a.method, path: a.path,
        ruleExcerpt: a.detailRules.slice(0, 300),
        sourceFile: a.sourceFile,
        openUrl: `/projects/${code}/interfaces?open=${encodeURIComponent(a.interfaceId)}`,
      }));
      // 2) 运维手册里的故障处置
      const runbooks = scope.runbooks.filter((r) => `${r.title}${r.content}`.toLowerCase().includes(lower)).slice(0, 5).map((r) => ({
        title: r.title, category: r.category, contentExcerpt: r.content.slice(0, 300),
      }));
      const ok = hits.length > 0 || runbooks.length > 0;
      const sources = collectSources(code, hits.map((h) => ({ file: h.sourceFile })), 8);
      return {
        ok: true,
        summary: ok ? `找到 ${hits.length} 个接口、${runbooks.length} 篇手册涉及「${input}」` : `未找到「${input}」的相关说明`,
        sources,
        content: JSON.stringify({
          projectCode: code, code: input,
          interfaces: hits, runbooks,
          hint: ok ? '结合接口业务规则与运维手册排查；未命中说明档案未收录该错误码。' : '档案中未收录该错误码，建议查看源码线索或联系接口负责人。',
        }),
        link: hits.length > 0 ? { label: `查看接口：${shortLabel(hits[0].name || hits[0].interfaceId)}`, to: hits[0].openUrl } : undefined,
      };
    }

    default:
      return { ok: false, summary: `未知工具：${name}`, content: JSON.stringify({ error: `未知工具 ${name}` }) };
  }
}
