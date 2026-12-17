/**
 * 项目上下文：追溯系统以「项目」为第一层入口。
 * 项目只来自用户新建/导入的真实项目（见 projectStore.ts）。
 * 进入某个项目后，所有档案/搜索/导读都限定在该项目范围内。
 */
import { getAllProjects, getUserProjects, getUserArchive } from '@/lib/projectStore';

export { getAllProjects, getUserProjects };
export {
  deleteProject, restoreBuiltinProjects, getDeletedBuiltinProjects,
  isBuiltinProject, updateProject, builtinProjectCodes,
} from '@/lib/projectStore';
import type {
  ProjectArchive,
  InterfaceArchive,
  ChangeRecord,
  OpsRunbook,
  BusinessFlow,
  GuideStep,
  SelfCheckItem,
  DataTableArchive,
} from '@/types';

/** 兜底项目：当前用户第一个真实项目；没有导入任何项目时为空 */
export const DEFAULT_PROJECT_CODE = getUserProjects()[0]?.projectCode ?? '';

/** 项目内路由前缀，如 /projects/water-kb-rag */
export function projectBase(code: string): string {
  return `/projects/${code}`;
}

export function getProject(code: string | undefined): ProjectArchive | null {
  if (!code) return null;
  return getAllProjects().find((p) => p.projectCode === code) ?? null;
}

export interface ProjectScope {
  project: ProjectArchive;
  interfaces: InterfaceArchive[];
  changes: ChangeRecord[];
  runbooks: OpsRunbook[];
  flows: BusinessFlow[];
  guideSteps: GuideStep[];
  selfChecks: SelfCheckItem[];
  tables: DataTableArchive[];
}

/**
 * 按项目自身数据生成一套通用 8 步导读，保证每个项目都能按同样顺序读完，而不是显示空白。
 */
function buildGenericGuide(project: ProjectArchive, scope: Omit<ProjectScope, 'guideSteps' | 'selfChecks'>): GuideStep[] {
  const base = `/projects/${project.projectCode}`;
  const { interfaces, changes, runbooks, flows, tables } = scope;
  const modules = project.modules ?? [];
  const glossary = project.glossary ?? [];
  const adrs = project.adrs ?? [];

  const listOrTodo = (arr: string[], todo: string) => (arr.length > 0 ? arr : [todo]);

  return [
    {
      id: 'g1',
      title: '看项目全貌',
      goal: '知道这个项目解决什么问题、用什么技术栈、规模多大。',
      minutes: 2,
      actions: [{ label: '打开项目概览', to: base }],
      keyPoints: [
        project.description || '项目描述还没填写，可以在新建/导入时补充',
        `技术栈：${project.techStack.length > 0 ? project.techStack.join(' / ') : '未填写'}`,
        `已登记 ${interfaces.length} 个接口、${changes.length} 条变更、${flows.length} 条业务链路`,
      ],
    },
    {
      id: 'g2',
      title: '走一遍核心业务链路',
      goal: '搞清楚这个项目的核心业务各自经过哪些环节。',
      minutes: 3,
      actions: [{ label: '打开业务链路', to: `${base}/flows` }],
      keyPoints: listOrTodo(
        flows.map((f) => `${f.name}：${f.summary || `${f.steps.length} 个环节`}`),
        '还没有登记业务链路，后续补充后这里会列出',
      ),
    },
    {
      id: 'g3',
      title: '读懂架构与关键决策',
      goal: '知道系统怎么分层、为什么这么选型。',
      minutes: 3,
      actions: [{ label: '打开系统架构', to: `${base}/architecture` }],
      keyPoints: listOrTodo(
        adrs.map((a) => `${a.code}：${a.title}`),
        '还没有登记架构决策（ADR），可在导入 JSON 或让助手分析补全',
      ),
    },
    {
      id: 'g4',
      title: '查术语表，扫清黑话',
      goal: '看到项目里的专有名词不再发懵。',
      minutes: 2,
      actions: [{ label: '打开术语表', to: `${base}/glossary` }],
      keyPoints: listOrTodo(
        glossary.slice(0, 4).map((g) => `${g.term}：${g.meaning}`),
        '还没有登记术语，后续补充后这里会列出',
      ),
    },
    {
      id: 'g5',
      title: '精读核心接口档案',
      goal: '随机点开一个接口，能说清它干什么、关联谁、有哪些业务规则。',
      minutes: 5,
      actions: [{ label: '打开接口档案', to: `${base}/interfaces` }],
      keyPoints: listOrTodo(
        interfaces.slice(0, 4).map((a) => `${a.interfaceId} ${a.name}：${a.summary}`),
        '还没有登记接口档案，后续补充后这里会列出',
      ),
    },
    {
      id: 'g6',
      title: '复现一次历史变更',
      goal: '挑一条已发布变更，看懂改动的前因后果与踩过的坑。',
      minutes: 5,
      actions: [{ label: '打开变更记录', to: `${base}/changes` }],
      keyPoints: listOrTodo(
        [...changes]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 3)
          .map((c) => `${c.changeNo}：${c.summary}`),
        '还没有登记变更记录，后续补充后这里会列出',
      ),
    },
    {
      id: 'g7',
      title: '过一遍运维手册',
      goal: '掌握发布、监控、故障处理与备份恢复。',
      minutes: 3,
      actions: [{ label: '打开运维手册', to: `${base}/ops` }],
      keyPoints: [
        `已登记 ${runbooks.length} 篇运维手册`,
        `已登记 ${modules.length} 个模块、${tables.length} 张数据表`,
      ],
    },
    {
      id: 'g8',
      title: '把项目在本地跑起来',
      goal: '按启动步骤在本机跑通，知道依赖、端口与访问入口。',
      minutes: 3,
      actions: [{ label: '打开本地启动', to: `${base}/setup` }],
      keyPoints: [
        ...(project.setupSteps && project.setupSteps.length > 0
          ? project.setupSteps.slice(0, 3)
          : ['还没有填写启动步骤，可在本地启动页查看依赖与访问入口']),
        `外部依赖：${(project.dependencies ?? []).length > 0 ? (project.dependencies ?? []).slice(0, 4).join('、') : '未登记'}`,
        `访问入口：${project.accessEntry || '未登记'}`,
      ],
    },
  ];
}

/** 取某个项目范围内的全部档案；项目不存在返回 null */
export function getProjectScope(code: string | undefined): ProjectScope | null {
  const project = getProject(code);
  if (!project) return null;
  const projectCode = project.projectCode;
  const archive = getUserArchive(projectCode);
  // 旧版导入器把页面清单 / 模块接口清单伪装成业务链路，环节之间没有业务先后关系；
  // 已入库的这类链路在展示层过滤掉，避免继续误导。
  // 判定不只看 id 前缀（不同版本导入的假链路 id 格式各异），更看内容特征：
  //   - 名称形如 "xxx 业务链路"，但环节全是前端页面(FE-)、没有真实接口或数据表支撑
  //   - 环节说明以"页面/"开头（直接抄路由），没有描述业务动作
  const legacyFlow = /^(flow-group-|flow-page-|flow-mod-)/;
  const isFakeFlow = (f: BusinessFlow): boolean => {
    if (legacyFlow.test(f.id)) return true;
    const steps = f.steps ?? [];
    if (steps.length === 0) return true;
    // 全部环节都是前端页面引用 → 本质是页面清单，不是业务链路
    const allFrontend = steps.every((s) => !s.interfaceId || s.interfaceId.startsWith('FE-'));
    if (allFrontend && steps.length >= 2) return true;
    // 环节说明全是"页面/..."这种路由摘录，缺少业务动作描述
    const routeOnlyDesc = steps.filter((s) => /^(页面|页面路径|路由)\s*[\/:]/.test((s.desc ?? '').trim())).length;
    if (routeOnlyDesc >= Math.ceil(steps.length / 2)) return true;
    return false;
  };
  const realFlows = archive.flows.filter((f) => !isFakeFlow(f));
  // 架构链路来自真实技术结构（前端 → 网关 → 服务 → 存储），作为可信链路优先展示
  const chainFlows: BusinessFlow[] = (project.chains ?? []).map((chain, i) => ({
    id: chain.id || `chain-${i + 1}`,
    projectCode,
    name: chain.name,
    summary: chain.desc || '',
    steps: (chain.steps ?? []).map((label) => ({ label: String(label), desc: '' })),
  }));
  const baseScope = {
    project,
    interfaces: archive.interfaces,
    changes: archive.changes,
    runbooks: archive.runbooks,
    flows: [...chainFlows, ...realFlows],
    tables: project.dataTables ?? [],
  };

  return {
    ...baseScope,
    guideSteps: buildGenericGuide(project, baseScope),
    selfChecks: project.selfChecks ?? [],
  };
}

export interface ProjectSummary {
  project: ProjectArchive;
  interfaceCount: number;
  changeCount: number;
  runbookCount: number;
  flowCount: number;
  latestChange?: ChangeRecord;
  /** 是否为用户自建/导入项目 */
  custom: boolean;
}

/** 项目列表页用：每个项目 + 规模统计 + 最近变更 */
export function listProjectSummaries(): ProjectSummary[] {
  const userCodes = new Set(getUserProjects().map((p) => p.projectCode));
  return getAllProjects().map((project) => {
    const scope = getProjectScope(project.projectCode);
    const sorted = [...(scope?.changes ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      project,
      interfaceCount: scope?.interfaces.length ?? 0,
      changeCount: scope?.changes.length ?? 0,
      runbookCount: scope?.runbooks.length ?? 0,
      flowCount: scope?.flows.length ?? 0,
      latestChange: sorted[0],
      custom: userCodes.has(project.projectCode),
    };
  });
}

/** 从 pathname 解析当前所在项目编码（/projects/:code/...） */
export function parseProjectCodeFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/projects\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
