/**
 * 档案巡检「一键补齐」：
 * 只基于档案里已有的真实数据（模块 / 接口 / 数据表 / 技术栈 / 依赖 / 变更 / 启动步骤）生成草稿，
 * 不编造业务事实；每条草稿都会标注"自动生成/待确认"，管理员预览确认后写入本地档案并立即推送服务端数据库。
 * 属于写操作，仅管理员可用（页面与调用处均校验）。
 */
import type {
  BusinessFlow, InterfaceArchive, OpsRunbook, ProjectArchive, SelfCheckItem,
} from '@/types';
import { getProject, getProjectScope, type ProjectScope } from '@/lib/project';
import { getUserArchive, saveUserArchive, updateProject, type UserArchive } from '@/lib/projectStore';
import { flushNow } from '@/lib/sync';

/** 可自动补齐的档案缺口类型 */
export type FixKind =
  | 'description'
  | 'architecture'
  | 'glossary'
  | 'setupSteps'
  | 'flows'
  | 'runbooks'
  | 'selfChecks';

export const FIX_META: Record<FixKind, { label: string; desc: string }> = {
  description: { label: '项目描述', desc: '按项目名、技术栈、模块与数据表数量生成一句话描述草稿' },
  architecture: { label: '架构说明', desc: '按技术栈、模块、数据表与外部依赖生成架构说明草稿' },
  glossary: { label: '术语表', desc: '从模块、数据表与业务链路中提取术语及含义' },
  setupSteps: { label: '本地启动步骤', desc: '按技术栈、数据库配置与访问入口生成启动步骤草稿' },
  flows: { label: '业务链路', desc: '按后端模块把接口串成链路草稿，环节顺序待人工确认' },
  runbooks: { label: '运维手册', desc: '按启动步骤、依赖与访问入口生成部署/故障/发布三篇手册草稿' },
  selfChecks: { label: '自测题', desc: '围绕核心接口、最近变更、模块、链路与运维手册生成自测题并附依据编号' },
};

const AUTO_TAG = '【按档案数据自动生成，请人工确认后使用】';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function stackText(p: ProjectArchive): string {
  const list = (p.techStack ?? []).filter(Boolean);
  return list.length > 0 ? list.slice(0, 6).join(' + ') : '未登记技术栈';
}

function moduleNames(p: ProjectArchive, limit = 6): string[] {
  return (p.modules ?? []).slice(0, limit).map((m) => m.name.replace(/\s*模块$/, ''));
}

/** 真实业务链路（过滤旧版导入器生成的假链路：页面清单 / 模块接口清单） */
export function realBusinessFlows(flows: BusinessFlow[]): BusinessFlow[] {
  return (flows ?? []).filter((f) => {
    if (/^(flow-group-|flow-page-|flow-mod-)/.test(f.id)) return false;
    const steps = f.steps ?? [];
    if (steps.length === 0) return false;
    const allFrontend = steps.every((s) => !s.interfaceId || s.interfaceId.startsWith('FE-'));
    if (allFrontend && steps.length >= 2) return false;
    const routeOnlyDesc = steps.filter((s) => /^(页面|页面路径|路由)\s*[\/:]/.test((s.desc ?? '').trim())).length;
    if (routeOnlyDesc >= Math.ceil(steps.length / 2)) return false;
    return true;
  });
}

export function genDescription(p: ProjectArchive, scope: ProjectScope): string {
  const mods = p.modules ?? [];
  const deps = (p.dependencies ?? []).slice(0, 3);
  const parts = [
    `「${p.projectName}」是一个基于${stackText(p)}的系统`,
    mods.length > 0 ? `包含${mods.length}个模块（${moduleNames(p, 4).join('、')}${mods.length > 4 ? ' 等' : ''}）` : '',
    `已登记${scope.interfaces.length}个接口、${scope.tables.length}张数据表`,
    deps.length > 0 ? `主要外部依赖：${deps.join('、')}` : '',
  ].filter(Boolean);
  return parts.join('，') + '。';
}

export function genArchitecture(p: ProjectArchive, scope: ProjectScope): string {
  const mods = p.modules ?? [];
  const chains = (p.chains ?? []).map((c) => `${c.name}：${(c.steps ?? []).join(' → ')}`).filter(Boolean);
  const lines = [
    AUTO_TAG,
    `技术栈：${stackText(p)}。`,
    mods.length > 0 ? `模块划分：共${mods.length}个模块，包括${mods.slice(0, 8).map((m) => `${m.name}${m.desc ? `（${m.desc}）` : ''}`).join('、')}${mods.length > 8 ? ' 等' : ''}。` : '',
    `数据与接口：${scope.interfaces.length}个接口、${scope.tables.length}张数据表${p.dataTables && p.dataTables.length > 0 ? `（如${p.dataTables.slice(0, 5).map((t) => t.name).join('、')}）` : ''}。`,
    chains.length > 0 ? `调用链路：${chains.slice(0, 3).join('；')}。` : '',
    (p.dependencies ?? []).length > 0 ? `外部依赖：${(p.dependencies ?? []).slice(0, 8).join('、')}${(p.dependencies ?? []).length > 8 ? ' 等' : ''}。` : '',
    p.accessEntry ? `访问入口：${p.accessEntry}。` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

export function genGlossary(p: ProjectArchive, scope: ProjectScope): Array<{ term: string; meaning: string }> {
  const out: Array<{ term: string; meaning: string }> = [];
  const seen = new Set<string>();
  const add = (term: string, meaning: string) => {
    const t = term.trim();
    if (!t || t.length > 30 || seen.has(t)) return;
    seen.add(t);
    out.push({ term: t, meaning: meaning.trim() || '见项目档案' });
  };
  for (const m of p.modules ?? []) {
    add(m.name.replace(/\s*模块$/, ''), m.desc || `项目模块「${m.name}」`);
  }
  for (const t of p.dataTables ?? []) {
    add(t.name, t.desc || `数据表 ${t.name}${t.module ? `，归属「${t.module}」` : ''}`);
  }
  for (const f of scope.flows) {
    add(f.name.replace(/\s*链路$/, ''), f.summary || `业务链路「${f.name}」`);
  }
  for (const tech of p.techStack ?? []) {
    add(tech, `技术栈组件：${tech}`);
  }
  return out.slice(0, 40);
}

export function genSetupSteps(p: ProjectArchive): string[] {
  const stack = (p.techStack ?? []).join(' ').toLowerCase();
  const steps: string[] = [AUTO_TAG];
  if (/maven|java|spring/.test(stack)) {
    steps.push('后端：在项目根目录执行 mvn -DskipTests package 构建，再执行 java -jar 或 mvn spring-boot:run 启动服务');
  } else if (/node|nest|express|koa|python|django|flask|go/.test(stack)) {
    steps.push('后端：在项目根目录安装依赖后按构建文件启动服务（npm run start / python app.py / go run 等）');
  }
  if (/vue|react|angular|vite|前端|typescript/.test(stack)) {
    steps.push('前端：进入前端工程目录执行 npm install 安装依赖，再执行 npm run dev 或 npm run serve 启动开发服务');
  }
  if (p.dbConfig) {
    const db = p.dbConfig.dbName || p.dbConfig.dbType || '数据库';
    steps.push(`数据库：按架构页的数据库配置连接${db}（配置来源 ${p.dbConfig.sourceFile || 'application.yml'}），首次启动前先初始化表结构`);
  }
  steps.push(`确认外部依赖已就绪：${(p.dependencies ?? []).slice(0, 6).join('、') || '见依赖清单'}`);
  steps.push(`启动后访问：${p.accessEntry || '前端开发服务地址或后端 Swagger 页面'}`);
  return steps;
}

export function genRunbooks(p: ProjectArchive, scope: ProjectScope): OpsRunbook[] {
  const steps = (p.setupSteps && p.setupSteps.length > 0 ? p.setupSteps : genSetupSteps(p)).filter((s) => s !== AUTO_TAG);
  const stepsText = steps.map((s, i) => `${i + 1}. ${s}`).join('\n') || '1. 见 README 或构建文件';
  const deps = (p.dependencies ?? []).slice(0, 10).join('、') || '见 pom.xml / package.json';
  const entry = p.accessEntry || '见 README / 启动日志';
  const updatedAt = today();
  return [
    {
      id: 1,
      projectCode: p.projectCode,
      title: '本地启动与部署',
      category: '部署',
      content: [AUTO_TAG, '', '## 启动步骤', stepsText, '', '## 依赖', deps, '', '## 访问入口', entry].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt,
    },
    {
      id: 2,
      projectCode: p.projectCode,
      title: '服务健康检查与日志排查',
      category: '故障',
      content: [
        AUTO_TAG,
        '',
        '## 检查顺序',
        `1. 访问入口是否可打开：${entry}`,
        `2. 后端服务是否存活：已登记 ${scope.interfaces.length} 个接口，可先用健康检查接口或 Swagger 页面确认`,
        '3. 查看启动日志：确认端口是否被占用、数据库/中间件连接是否成功',
        '4. 前端报错时：对照接口路径与后端 Controller 路径是否一致（注意 /api 前缀）',
      ].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt,
    },
    {
      id: 3,
      projectCode: p.projectCode,
      title: '发布与回滚注意事项',
      category: '部署',
      content: [
        AUTO_TAG,
        '',
        '## 发布前',
        '1. 后端执行 mvn -DskipTests package 生成可执行 jar（如为 Maven 项目）',
        '2. 前端执行 npm run build 生成静态资源（如为 Node 前端项目）',
        '3. 记录本次发布版本号与 commit，便于回滚',
        '',
        '## 回滚',
        '保留上一版本的构建产物与配置，出现问题时回退到上一版本并重启服务。',
      ].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt,
    },
  ];
}

export function genFlows(p: ProjectArchive, scope: ProjectScope): BusinessFlow[] {
  const byModule = new Map<string, InterfaceArchive[]>();
  for (const a of scope.interfaces) {
    if (a.interfaceId.startsWith('FE-')) continue;
    const mod = a.module || '未分组';
    const arr = byModule.get(mod) ?? [];
    arr.push(a);
    byModule.set(mod, arr);
  }
  const flows: BusinessFlow[] = Array.from(byModule.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 10)
    .map(([mod, apis], i) => ({
      id: `flow-auto-${i + 1}`,
      projectCode: p.projectCode,
      name: `${mod.replace(/\s*模块$/, '')}接口链路`,
      summary: `按后端模块「${mod}」的${apis.length}个接口自动聚合（草稿：环节顺序待按真实业务确认）`,
      steps: apis.slice(0, 8).map((a) => ({
        label: a.name,
        desc: `${a.method} ${a.path}：${a.summary || '暂无说明'}`,
        interfaceId: a.interfaceId,
      })),
    }))
    .filter((f) => f.steps.length > 0);
  return flows;
}

export function genSelfChecks(p: ProjectArchive, scope: ProjectScope): SelfCheckItem[] {
  const items: SelfCheckItem[] = [];
  const push = (question: string, answer: string, refs: string[] = []) => {
    if (!question || !answer) return;
    items.push({ id: `sc-${items.length + 1}`, question, answer, refs });
  };

  // 1) 核心接口：优先字段字典最完整、且被变更引用过的接口
  const coreApi = [...scope.interfaces]
    .filter((a) => !a.interfaceId.startsWith('FE-'))
    .sort((a, b) => {
      const score = (x: InterfaceArchive) => (x.fields?.length ?? 0) + (scope.changes.some((c) => c.affectedApis.includes(x.interfaceId)) ? 20 : 0);
      return score(b) - score(a);
    })[0];
  if (coreApi) {
    push(
      `接口「${coreApi.name}」（${coreApi.interfaceId}）的请求路径与请求方法是什么？属于哪个模块？`,
      `${coreApi.method} ${coreApi.path}，属于「${coreApi.module || '未分组'}」模块；作用：${coreApi.summary || '暂无说明'}`,
      [coreApi.interfaceId],
    );
  }

  // 2) 最近一条变更
  const latest = [...scope.changes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (latest) {
    push(
      `最近一次变更（${latest.changeNo}）改了什么？评审人是谁？`,
      `${latest.summary}${latest.reviewer ? `；评审人：${latest.reviewer}` : '；档案未登记评审人'}${latest.notes ? `；注意事项：${latest.notes}` : ''}`,
      [latest.changeNo],
    );
  }

  // 3) 模块划分
  if ((p.modules ?? []).length > 0) {
    const mods = p.modules ?? [];
    push(
      `「${p.projectName}」主要包含哪些模块？`,
      `共${mods.length}个模块：${mods.slice(0, 8).map((m) => m.name).join('、')}${mods.length > 8 ? ' 等' : ''}`,
      [],
    );
  }

  // 4) 业务链路
  const flow = realBusinessFlows(scope.flows).find((f) => f.steps.length >= 2);
  if (flow) {
    push(
      `业务链路「${flow.name}」包含哪些环节？`,
      `${flow.summary || flow.name}：${flow.steps.map((s) => s.label).join(' → ')}`,
      flow.steps.map((s) => s.interfaceId).filter((x): x is string => !!x).slice(0, 4),
    );
  }

  // 5) 运维手册
  if (scope.runbooks.length > 0) {
    const rb = scope.runbooks[0];
    push(
      `遇到发布/启动问题时先看哪篇运维手册？核心步骤是什么？`,
      `「${rb.title}」（${rb.category}类，负责人${rb.owner || '未登记'}）：${rb.content.replace(/\s+/g, ' ').slice(0, 160)}…`,
      [],
    );
  }

  return items;
}

export interface FixPreviewItem {
  kind: FixKind;
  label: string;
  desc: string;
  /** 将写入的内容摘要（每项一行） */
  lines: string[];
}

/** 某项目当前可自动补齐的项与预览（不写任何数据） */
export function planInspectionFixes(code: string): FixPreviewItem[] {
  const p = getProject(code);
  const scope = getProjectScope(code);
  if (!p || !scope) return [];
  const archive = getUserArchive(code);
  const out: FixPreviewItem[] = [];

  if (!(p.description ?? '').trim()) {
    out.push({ kind: 'description', ...FIX_META.description, lines: [genDescription(p, scope)] });
  }
  if (!(p.architecture ?? '').trim()) {
    out.push({ kind: 'architecture', ...FIX_META.architecture, lines: genArchitecture(p, scope).split('\n').slice(1) });
  }
  if ((p.glossary ?? []).length === 0) {
    const g = genGlossary(p, scope);
    if (g.length > 0) {
      out.push({ kind: 'glossary', ...FIX_META.glossary, lines: [`共 ${g.length} 条：`, ...g.slice(0, 8).map((x) => `${x.term}：${x.meaning}`), ...(g.length > 8 ? [`…其余 ${g.length - 8} 条`] : [])] });
    }
  }
  if ((p.setupSteps ?? []).filter((s) => s.trim()).length === 0) {
    out.push({ kind: 'setupSteps', ...FIX_META.setupSteps, lines: genSetupSteps(p).filter((s) => s !== AUTO_TAG) });
  }
  if (realBusinessFlows(archive.flows).length === 0) {
    const flows = genFlows(p, scope);
    if (flows.length > 0) {
      out.push({ kind: 'flows', ...FIX_META.flows, lines: flows.map((f) => `${f.name}（${f.steps.length} 个环节：${f.steps.slice(0, 4).map((s) => s.label).join(' → ')}${f.steps.length > 4 ? ' …' : ''}）`) });
    }
  }
  if (scope.runbooks.length === 0) {
    const rbs = genRunbooks(p, scope);
    out.push({ kind: 'runbooks', ...FIX_META.runbooks, lines: rbs.map((r) => `${r.title}（${r.category}类）`) });
  }
  if ((p.selfChecks ?? []).length === 0) {
    const sc = genSelfChecks(p, scope);
    if (sc.length > 0) {
      out.push({ kind: 'selfChecks', ...FIX_META.selfChecks, lines: sc.map((x, i) => `${i + 1}. ${x.question}`) });
    }
  }
  return out;
}

export interface ApplyFixesResult {
  applied: string[];
  /** 是否已确认写入服务端数据库 */
  synced: boolean;
  message: string;
}

/**
 * 执行一键补齐：写入本地档案后立即推送服务端数据库并回读校验。
 * 调用前需确认当前用户是管理员。
 */
export async function applyInspectionFixes(code: string, kinds: FixKind[]): Promise<ApplyFixesResult> {
  const p = getProject(code);
  const scope = getProjectScope(code);
  if (!p || !scope) throw new Error('项目不存在或已下线');
  if (kinds.length === 0) return { applied: [], synced: true, message: '没有选择要补齐的项' };

  const archive = getUserArchive(code);
  const patch: Partial<ProjectArchive> = {};
  const archivePatch: Partial<UserArchive> = {};
  const applied: string[] = [];

  for (const kind of kinds) {
    if (kind === 'description' && !(p.description ?? '').trim()) {
      patch.description = genDescription(p, scope);
      applied.push('项目描述');
    } else if (kind === 'architecture' && !(p.architecture ?? '').trim()) {
      patch.architecture = genArchitecture(p, scope);
      applied.push('架构说明');
    } else if (kind === 'glossary' && (p.glossary ?? []).length === 0) {
      const g = genGlossary(p, scope);
      if (g.length > 0) {
        patch.glossary = g;
        applied.push(`术语表 ${g.length} 条`);
      }
    } else if (kind === 'setupSteps' && (p.setupSteps ?? []).filter((s) => s.trim()).length === 0) {
      patch.setupSteps = genSetupSteps(p);
      applied.push('启动步骤');
    } else if (kind === 'flows' && realBusinessFlows(archive.flows).length === 0) {
      const flows = genFlows(p, scope);
      if (flows.length > 0) {
        archivePatch.flows = flows;
        applied.push(`业务链路 ${flows.length} 条`);
      }
    } else if (kind === 'runbooks' && scope.runbooks.length === 0) {
      const rbs = genRunbooks(p, scope);
      archivePatch.runbooks = rbs;
      applied.push(`运维手册 ${rbs.length} 篇`);
    } else if (kind === 'selfChecks' && (p.selfChecks ?? []).length === 0) {
      const sc = genSelfChecks(p, scope);
      if (sc.length > 0) {
        patch.selfChecks = sc;
        applied.push(`自测题 ${sc.length} 道`);
      }
    }
  }

  if (applied.length === 0) {
    return { applied: [], synced: true, message: '所选项目前已不需要补齐（可能已被补全）' };
  }

  if (Object.keys(patch).length > 0) updateProject(code, patch);
  if (Object.keys(archivePatch).length > 0) saveUserArchive(code, archivePatch);

  const res = await flushNow(['trace-user-projects', 'trace-user-archives']);
  if (res.ok) {
    return { applied, synced: true, message: `已补齐并写入服务端数据库：${applied.join('、')}` };
  }
  return {
    applied,
    synced: false,
    message: `已写入本地缓存（${applied.join('、')}），但同步服务端失败：${res.error ?? '后端不可用，稍后会自动重试'}`,
  };
}
