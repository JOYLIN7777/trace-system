/**
 * 智能体工具层：每个工具都是"前端能真实执行的动作"——查知识库、读档案、打开页面。
 * 工具定义用 OpenAI function-calling 的 JSON Schema；执行结果回传给模型作为下一轮上下文。
 */
import { searchKnowledge, traceQuestion, runInspection, type KnowledgeType } from '@/lib/knowledge';
import { getAllProjects, getProjectScope, DEFAULT_PROJECT_CODE } from '@/lib/project';
import type { ProjectScope } from '@/lib/project';

/** 工具执行上下文：由页面注入（路由跳转 + 当前所在项目/路径） */
export interface ToolContext {
  currentProjectCode: string | null;
  currentPath: string;
  navigate: (to: string) => void;
  /** 是否允许工具自动跳转页面（用户可在智能体设置里关闭） */
  autoNavigate: boolean;
}

export interface ToolExecutionResult {
  /** 给模型看的执行结果（JSON 字符串） */
  content: string;
  /** 给用户看的动作摘要（显示在工具调用步骤条上） */
  summary: string;
  /** 可点击的落地页（用于在回答里给出引用按钮） */
  link?: { label: string; to: string };
  ok: boolean;
}

export const AGENT_PAGES: Array<{ key: string; label: string; suffix: string }> = [
  { key: 'overview', label: '项目概览', suffix: '' },
  { key: 'guide', label: '8步导读', suffix: '/guide' },
  { key: 'glossary', label: '术语表', suffix: '/glossary' },
  { key: 'flows', label: '业务链路', suffix: '/flows' },
  { key: 'interfaces', label: '接口档案', suffix: '/interfaces' },
  { key: 'changes', label: '变更记录', suffix: '/changes' },
  { key: 'architecture', label: '系统架构', suffix: '/architecture' },
  { key: 'adr', label: '架构决策', suffix: '/adr' },
  { key: 'setup', label: '本地启动', suffix: '/setup' },
  { key: 'deps', label: '依赖与账号', suffix: '/deps' },
  { key: 'selfcheck', label: '自测验收', suffix: '/selfcheck' },
  { key: 'ops', label: '运维手册', suffix: '/ops' },
  { key: 'search', label: '问题搜索', suffix: '/search' },
];

/** OpenAI function-calling 工具定义 */
export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: '列出系统里所有在册项目（编码、名称、描述、规模）。用户问"有哪些项目/系统"或不确定要查哪个项目时先调用。',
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
        'architecture 系统架构 / adr 架构决策 / setup 本地启动 / deps 依赖与账号 / selfcheck 自测验收 / ops 运维手册 / search 问题搜索。' +
        '要直接打开某条详情：interfaces 页传 open=接口ID（如 API-CHAT-001）；changes 页传 open=变更编号（如 CHG-20261214-002）；' +
        'ops 页传 open=手册ID（如 1）；search 页传 q=问题文本。',
      parameters: {
        type: 'object',
        properties: {
          projectCode: { type: 'string', description: '项目编码，不传则用当前所在项目' },
          page: { type: 'string', enum: AGENT_PAGES.map((p) => p.key) },
          open: { type: 'string', description: '要直接打开的档案编号（接口ID/变更编号/手册ID）' },
          q: { type: 'string', description: 'search 页的搜索问题' },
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
        '在项目知识库中检索（接口/变更/业务链路/术语/模块/ADR/运维/字段），返回命中列表：类型、编号、标题、摘要、可直接打开的页面地址。' +
        '回答任何与项目业务相关的问题前，先用它查证据。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词或问题' },
          projectCode: { type: 'string', description: '限定项目编码，不传用当前项目' },
          type: {
            type: 'string',
            enum: ['all', 'interface', 'change', 'term', 'module', 'adr', 'runbook', 'field', 'flow', 'project'],
            description: '限定知识类型，默认 all',
          },
          limit: { type: 'integer', description: '返回条数，默认 8' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_change_detail',
      description: '读取某条变更的完整档案：摘要、为什么改、需求来源、提出人、改动人、评审人、commit、分支、影响接口与页面、是否破坏性、注意事项。',
      parameters: {
        type: 'object',
        properties: { changeNo: { type: 'string', description: '变更编号，如 CHG-20261214-002' } },
        required: ['changeNo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_interface_detail',
      description: '读取某个接口的完整档案：一句话描述、详细业务规则、调用了谁、被谁调用、关联数据表、字段字典。',
      parameters: {
        type: 'object',
        properties: { interfaceId: { type: 'string', description: '接口ID，如 API-CHAT-001' } },
        required: ['interfaceId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_runbook',
      description: '读取运维手册全文（按手册ID或标题关键词）。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '手册ID，如 1' },
          keyword: { type: 'string', description: '按标题关键词查找，如"发布"' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_project_overview',
      description: '读取项目整体档案：描述、技术栈、模块清单、术语表、架构决策、本地启动步骤、外部依赖、账号入口、数据表。',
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
      description: '问题追溯：针对一个问题返回结论（之前是否改过、最近一次谁改的、相关业务逻辑分组）。适合回答"XX 之前改过吗/为什么改/谁改的"。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '用户的问题' },
          projectCode: { type: 'string', description: '项目编码，不传用当前项目' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'inspect_archive',
      description: '档案巡检：找出档案缺口（接口无变更记录、变更缺评审人、缺注意事项等），返回问题清单与处理入口。',
      parameters: {
        type: 'object',
        properties: { projectCode: { type: 'string', description: '项目编码，不传用当前项目' } },
        required: [],
      },
    },
  },
] as const;

function resolveProject(ctx: ToolContext, projectCode?: string): string {
  return projectCode?.trim() || ctx.currentProjectCode || DEFAULT_PROJECT_CODE;
}

/** 在项目范围内查找某条变更/接口/手册（不指定项目时遍历所有项目） */
function findInProject<T>(
  projectCode: string | null,
  pick: (scope: ProjectScope) => T | undefined,
): { item: T; projectCode: string } | null {
  const codes = projectCode ? [projectCode] : getAllProjects().map((p) => p.projectCode);
  for (const c of codes) {
    const scope = getProjectScope(c);
    if (!scope) continue;
    const item = pick(scope);
    if (item !== undefined) return { item, projectCode: c };
  }
  return null;
}

/** 执行一个工具调用 */
export function executeTool(name: string, rawArgs: Record<string, unknown>, ctx: ToolContext): ToolExecutionResult {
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
          interfaces: s?.interfaces.length ?? 0,
          changes: s?.changes.length ?? 0,
          flows: s?.flows.length ?? 0,
          openUrl: `/projects/${p.projectCode}`,
        };
      });
      return {
        ok: true,
        summary: `列出全部项目（${list.length} 个）`,
        content: JSON.stringify({ projects: list }),
      };
    }

    case 'open_page': {
      const pageKey = String(args.page ?? 'overview');
      const page = AGENT_PAGES.find((p) => p.key === pageKey) ?? AGENT_PAGES[0];
      const code = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode;
      if (!code) {
        return { ok: false, summary: '打开页面失败：缺少项目编码', content: JSON.stringify({ error: '缺少 projectCode，且当前不在任何项目内' }) };
      }
      if (!getProjectScope(code)) {
        return { ok: false, summary: `打开页面失败：项目 ${code} 不存在`, content: JSON.stringify({ error: `项目 ${code} 不存在` }) };
      }
      const params = new URLSearchParams();
      if (args.open) params.set('open', String(args.open));
      if (args.q) params.set('q', String(args.q));
      const qs = params.toString();
      const to = `/projects/${code}${page.suffix}${qs ? `?${qs}` : ''}`;

      if (ctx.autoNavigate) ctx.navigate(to);
      return {
        ok: true,
        summary: `${ctx.autoNavigate ? '已切换页面' : '已生成链接'}：${page.label}${args.open ? ` · ${args.open}` : ''}${args.q ? ` · 「${args.q}」` : ''}`,
        link: { label: `${page.label}${args.open ? ` ${args.open}` : ''}`, to },
        content: JSON.stringify({
          opened: to,
          autoNavigated: ctx.autoNavigate,
          message: ctx.autoNavigate ? '主内容区已切换到该页面，助手面板保持打开，用户能同时看到页面与你的回答。' : '未开启自动跳转，请在回答里给出链接让用户自己点。',
        }),
      };
    }

    case 'search_knowledge': {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, summary: '检索失败：缺少关键词', content: JSON.stringify({ error: 'query 不能为空' }) };
      const project = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode ?? undefined;
      const type = (args.type as KnowledgeType | 'all' | undefined) ?? 'all';
      const limit = typeof args.limit === 'number' ? Math.min(Math.max(args.limit, 1), 20) : 8;
      const hits = searchKnowledge(query, { type, limit, project });
      const items = hits.map((h) => ({
        type: h.type,
        code: h.code,
        title: h.title,
        subtitle: h.subtitle,
        snippet: h.snippet,
        route: h.route,
      }));
      return {
        ok: true,
        summary: `检索「${query}」命中 ${items.length} 条`,
        content: JSON.stringify({ query, project: project ?? '全部', total: items.length, hits: items }),
        link: project ? { label: '打开问题搜索', to: `/projects/${project}/search?q=${encodeURIComponent(query)}` } : undefined,
      };
    }

    case 'trace_question': {
      const query = String(args.query ?? '').trim();
      if (!query) return { ok: false, summary: '追溯失败：缺少问题', content: JSON.stringify({ error: 'query 不能为空' }) };
      const project = args.projectCode ? String(args.projectCode) : ctx.currentProjectCode ?? DEFAULT_PROJECT_CODE;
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
                changeNo: r.latestChange.changeNo,
                summary: r.latestChange.summary,
                author: r.latestChange.author,
                date: r.latestChange.date,
                openUrl: `/projects/${project}/changes?open=${r.latestChange.changeNo}`,
              }
            : null,
          groups: r.groups.map((g) => ({
            type: g.type,
            label: g.label,
            hits: g.hits.slice(0, 5).map((h) => ({ code: h.code, title: h.title, subtitle: h.subtitle, route: h.route })),
          })),
        }),
        link: r.latestChange
          ? { label: `查看变更 ${r.latestChange.changeNo}`, to: `/projects/${project}/changes?open=${r.latestChange.changeNo}` }
          : { label: '打开问题搜索', to: `/projects/${project}/search?q=${encodeURIComponent(query)}` },
      };
    }

    case 'get_change_detail': {
      const changeNo = String(args.changeNo ?? '').trim();
      const found = findInProject<ProjectScope['changes'][number]>(ctx.currentProjectCode, (s) =>
        s.changes.find((c) => c.changeNo === changeNo || c.commitHash === changeNo),
      );
      if (!found) {
        return { ok: false, summary: `未找到变更 ${changeNo}`, content: JSON.stringify({ error: `未找到变更 ${changeNo}` }) };
      }
      const c = found.item;
      const to = `/projects/${found.projectCode}/changes?open=${c.changeNo}`;
      return {
        ok: true,
        summary: `读取变更 ${c.changeNo}`,
        link: { label: `查看变更 ${c.changeNo}`, to },
        content: JSON.stringify({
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
          breaking: c.breaking,
          notes: c.notes ?? '',
          createdAt: c.createdAt,
          openUrl: to,
        }),
      };
    }

    case 'get_interface_detail': {
      const interfaceId = String(args.interfaceId ?? '').trim();
      const found = findInProject<ProjectScope['interfaces'][number]>(ctx.currentProjectCode, (s) =>
        s.interfaces.find((a) => a.interfaceId === interfaceId || a.name === interfaceId),
      );
      if (!found) {
        return { ok: false, summary: `未找到接口 ${interfaceId}`, content: JSON.stringify({ error: `未找到接口 ${interfaceId}` }) };
      }
      const a = found.item;
      const to = `/projects/${found.projectCode}/interfaces?open=${a.interfaceId}`;
      return {
        ok: true,
        summary: `读取接口 ${a.interfaceId} ${a.name}`,
        link: { label: `查看接口 ${a.interfaceId}`, to },
        content: JSON.stringify({
          interfaceId: a.interfaceId,
          name: a.name,
          method: a.method,
          path: a.path,
          module: a.module,
          summary: a.summary,
          detailRules: a.detailRules,
          calls: a.calls,
          calledBy: a.calledBy,
          relatedTables: a.relatedTables,
          fields: a.fields ?? [],
          owner: a.owner,
          status: a.status,
          updatedAt: a.updatedAt,
          openUrl: to,
        }),
      };
    }

    case 'get_runbook': {
      const id = args.id ? String(args.id) : '';
      const keyword = args.keyword ? String(args.keyword) : '';
      const found = findInProject<ProjectScope['runbooks'][number]>(ctx.currentProjectCode, (s) =>
        s.runbooks.find((r) => (id ? String(r.id) === id : r.title.includes(keyword) || r.content.includes(keyword))),
      );
      if (!found) {
        return { ok: false, summary: `未找到运维手册${id ? ` ${id}` : keyword ? `「${keyword}」` : ''}`, content: JSON.stringify({ error: '未找到对应运维手册' }) };
      }
      const r = found.item;
      const to = `/projects/${found.projectCode}/ops?open=${r.id}`;
      return {
        ok: true,
        summary: `读取运维手册：${r.title}`,
        link: { label: `查看手册：${r.title}`, to },
        content: JSON.stringify({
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
      if (!s) return { ok: false, summary: `未找到项目 ${code}`, content: JSON.stringify({ error: `未找到项目 ${code}` }) };
      const p = s.project;
      return {
        ok: true,
        summary: `读取项目档案：${p.projectName}`,
        link: { label: `打开项目概览：${p.projectName}`, to: `/projects/${p.projectCode}` },
        content: JSON.stringify({
          projectCode: p.projectCode,
          projectName: p.projectName,
          status: p.status,
          owner: p.owner,
          description: p.description,
          techStack: p.techStack,
          architecture: p.architecture ?? '',
          chains: p.chains ?? [],
          modules: p.modules ?? [],
          glossary: p.glossary ?? [],
          adrs: p.adrs ?? [],
          setupSteps: p.setupSteps ?? [],
          dependencies: p.dependencies ?? [],
          accessEntry: p.accessEntry ?? '',
          tables: s.tables,
          counts: {
            interfaces: s.interfaces.length,
            changes: s.changes.length,
            flows: s.flows.length,
            runbooks: s.runbooks.length,
          },
          openUrl: `/projects/${p.projectCode}`,
        }),
      };
    }

    case 'inspect_archive': {
      const findings = runInspection();
      return {
        ok: true,
        summary: `档案巡检：发现 ${findings.length} 项待完善`,
        content: JSON.stringify({ total: findings.length, findings }),
      };
    }

    default:
      return { ok: false, summary: `未知工具：${name}`, content: JSON.stringify({ error: `未知工具 ${name}` }) };
  }
}
