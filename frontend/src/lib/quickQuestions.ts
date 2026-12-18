/**
 * 首屏推荐问题池：
 * - 优先结合当前页面与当前项目的真实档案（具体接口名称、变更摘要、业务链路、模块、运维手册、术语、架构决策、源码主题、数据表）生成精确问题；
 * - 不再使用「它 / 这条变更 / 这些接口」这类没有主语的泛问；
 * - 首屏展示一批（默认 4 条），点「换一批」整批切换，问题池尽量覆盖全部真实档案。
 */
import { getAllProjects, getProjectScope } from '@/lib/project';

export interface QuickQuestionCtx {
  projectCode: string | null;
  pageLabel: string;
  projectName: string | null;
}

/** 截断过长名称，保留可读主语 */
function cut(text: string, max = 18): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** 去重并保持顺序 */
function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of list) {
    const s = q.trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/**
 * 生成首屏推荐问题池：页面相关问题优先，再补充其它真实档案问题，保证「换一批」每次都是不同且具体的问题。
 */
export function buildQuickQuestionPool(ctx: QuickQuestionCtx): string[] {
  const out: string[] = [];
  const push = (q?: string) => {
    if (q && q.trim()) out.push(q.trim());
  };

  if (!ctx.projectCode) {
    const projects = getAllProjects().slice(0, 6);
    projects.forEach((p) => {
      push(`「${cut(p.projectName, 18)}」是做什么的？`);
      push(`「${cut(p.projectName, 18)}」有哪些核心模块？`);
    });
    return uniq(out);
  }

  const scope = getProjectScope(ctx.projectCode);
  if (!scope) return uniq(out);

  const { project, interfaces, changes, runbooks, flows, tables } = scope;
  const projectLabel = ctx.projectName ? `「${cut(ctx.projectName, 18)}」` : '这个项目';
  const modules = (project.modules ?? []).filter((m) => (m.name || '').trim());
  const glossary = (project.glossary ?? []).filter((g) => (g.term || '').trim());
  const adrs = (project.adrs ?? []).filter((a) => (a.title || '').trim());
  const topics = Array.from(new Set((project.codeEvidence ?? []).map((e) => e.topic))).filter(Boolean);
  const recentChanges = [...changes].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const namedInterfaces = interfaces.filter((a) => (a.name || '').trim());

  const changeQs = (n = 3): string[] => {
    const arr: string[] = [];
    recentChanges.slice(0, n).forEach((c) => {
      const label = cut(c.summary, 18);
      if (!label) return;
      arr.push(`「${label}」为什么改？`);
      arr.push(c.affectedApis?.length ? `「${label}」影响了哪些接口？` : `「${label}」的代码改了什么？`);
    });
    if (changes.some((c) => c.breaking)) arr.push('项目里有哪些破坏性变更？');
    return arr;
  };
  const ifaceQs = (n = 3): string[] => {
    const arr: string[] = [];
    namedInterfaces.slice(0, n).forEach((a) => {
      const name = cut(a.name, 16);
      arr.push(`接口「${name}」的业务规则是什么？`);
      arr.push(`接口「${name}」被哪些页面调用？`);
    });
    return arr;
  };
  const flowQs = (n = 2): string[] => flows.filter((f) => f.name).slice(0, n).map((f) => `「${cut(f.name, 16)}」链路经过哪些接口？`);
  const moduleQs = (n = 2): string[] => modules.slice(0, n).map((m) => `模块「${cut(m.name, 14)}」有哪些接口？`);
  const runbookQs = (n = 2): string[] => runbooks.filter((r) => r.title).slice(0, n).map((r) => `「${cut(r.title, 18)}」怎么处理？`);
  const glossaryQs = (n = 2): string[] => glossary.slice(0, n).map((g) => `「${cut(g.term, 14)}」是什么意思？`);
  const adrQs = (n = 2): string[] => adrs.slice(0, n).map((a) => `「${cut(a.title, 18)}」为什么这么决策？`);
  const codeQs = (n = 2): string[] => topics.slice(0, n).map((t) => `「${t}」相关源码在哪些文件？`);
  const tableQs = (n = 2): string[] => tables.filter((t) => t.name).slice(0, n).map((t) => `数据表「${cut(t.name, 16)}」有哪些字段？`);

  /** 各页面优先展示的精确问题类型 */
  const PAGE_ORDER: Record<string, Array<() => string[]>> = {
    接口档案: [() => ifaceQs(4), () => changeQs(2), () => moduleQs(2), () => flowQs(1), () => tableQs(1)],
    变更记录: [() => changeQs(4), () => ifaceQs(2), () => flowQs(1), () => moduleQs(1)],
    业务链路: [() => flowQs(3), () => ifaceQs(2), () => changeQs(2), () => moduleQs(1)],
    运维手册: [() => runbookQs(4), () => changeQs(2), () => ifaceQs(1)],
    系统架构: [() => moduleQs(3), () => adrQs(3), () => flowQs(1), () => ifaceQs(1)],
    术语表: [() => glossaryQs(4), () => ifaceQs(2), () => moduleQs(1)],
    本地启动: [() => ['启动步骤有哪些？', '依赖和账号有哪些？', '访问入口是什么？'], () => moduleQs(1), () => ifaceQs(1)],
    '8步导读': [() => [`${projectLabel}是做什么的？`], () => flowQs(2), () => changeQs(2), () => ifaceQs(2)],
    源码线索: [() => codeQs(4), () => ifaceQs(2), () => tableQs(1)],
    项目概览: [() => [`${projectLabel}是做什么的？`], () => moduleQs(2), () => flowQs(2), () => changeQs(2), () => ifaceQs(2)],
    default: [() => [`${projectLabel}是做什么的？`], () => moduleQs(2), () => ifaceQs(2), () => changeQs(2), () => flowQs(2)],
  };

  const builders = PAGE_ORDER[ctx.pageLabel] ?? PAGE_ORDER.default;
  builders.forEach((b) => b().forEach(push));
  // 补充其它真实档案问题，保证「换一批」每次都有新问题
  [ifaceQs, changeQs, flowQs, moduleQs, runbookQs, glossaryQs, adrQs, codeQs, tableQs].forEach((b) => b().forEach(push));

  // 档案数据很少时的兜底（仍避免无主语泛问）
  if (out.length < 8) {
    push(`${projectLabel}是做什么的？`);
    if (modules.length > 0) push('项目有哪些核心模块？');
    if (interfaces.length > 0) push('项目有哪些接口？');
    if (changes.length > 0) push('项目最近改了什么？');
  }

  return uniq(out);
}

/** 按批次从问题池取一批（每批 count 条，整批轮换不重叠） */
export function pickQuickQuestions(pool: string[], batch: number, count = 4): string[] {
  if (pool.length === 0) return [];
  if (pool.length <= count) return pool;
  const start = ((batch % pool.length) + pool.length) % pool.length;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(pool[(start + i) % pool.length]);
  return uniq(out);
}
