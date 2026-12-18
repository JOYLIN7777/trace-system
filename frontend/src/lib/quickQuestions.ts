/**
 * 首屏推荐问题池：
 * - 结合当前页面与当前项目的真实档案（接口名、变更编号、业务链路、模块、源码主题）生成问题池；
 * - 首屏只展示一批（默认 4 条），点「换一批」按批次轮换，全部问题都来自真实项目数据，避免泛问。
 */
import { getAllProjects, getProjectScope } from '@/lib/project';
import { isAdmin } from '@/lib/auth';

export interface QuickQuestionCtx {
  projectCode: string | null;
  pageLabel: string;
  projectName: string | null;
}

/** 按页面类型的通用问题 */
const PAGE_BASE: Record<string, string[]> = {
  接口档案: ['当前页面的接口谁改过？', '这些接口关联哪些业务链路？', '打开最近一次变更', '有哪些接口是破坏性变更？'],
  变更记录: ['这条变更为什么改？', '它影响了哪些接口？', '对比最近两条变更的差异', '打开运维手册'],
  业务链路: ['这条链路经过哪些接口？', '最近一次变更是什么？', '打开接口档案', '项目有哪些核心业务链路？'],
  运维手册: ['回滚怎么做？', '生产发布流程是什么？', '巡检一下档案缺口', '有哪些高危运维手册？'],
  系统架构: ['这个项目分几层？', '有哪些核心模块？', '打开业务链路', '有哪些架构决策（ADR）？'],
  术语表: ['这个术语在哪些接口出现？', '打开 8 步导读', '项目有哪些核心术语？'],
  本地启动: ['本地怎么跑起来？', '依赖和账号有哪些？', '启动步骤有哪些？'],
  '8步导读': ['这个项目怎么上手？', '先看哪几块？', '最近改了什么？'],
  源码线索: ['项目是否涉及国密或加密？', '鉴权是怎么做的？', '用到了哪些中间件？', '外部集成了哪些系统？'],
  default: ['这个项目是做什么的？', '核心业务链路怎么跑？', '最近改了什么？', '有哪些接口？', '巡检一下档案缺口'],
};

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
 * 生成首屏推荐问题池（12~20 条左右）：
 * - 项目内：页面通用问题 + 基于真实接口 / 变更 / 业务链路 / 模块 / 源码主题的问题；
 * - 项目列表页：基于真实项目名的问题。
 */
export function buildQuickQuestionPool(ctx: QuickQuestionCtx): string[] {
  const base = [...(PAGE_BASE[ctx.pageLabel] ?? PAGE_BASE.default)].filter((q) => isAdmin() || !q.includes('巡检'));
  const p = ctx.projectName ? `「${ctx.projectName}」` : '这个项目';
  const out: string[] = [...base];

  if (!ctx.projectCode) {
    const projects = getAllProjects().slice(0, 6);
    projects.forEach((proj) => {
      out.push(`「${proj.projectName}」是做什么的？`);
    });
    return uniq(out);
  }

  const scope = getProjectScope(ctx.projectCode);
  if (!scope) return uniq(out);

  // 1) 接口：取前 3 个接口名生成真实问题（不直接展示用户看不懂的编号）
  scope.interfaces.slice(0, 3).forEach((a) => {
    const name = (a.name || '').trim();
    if (name) out.push(`接口「${name}」的业务规则和字段是什么？`);
  });
  if (scope.interfaces.length > 0) out.push('有哪些接口是破坏性变更？');

  // 2) 变更：最近 2 条变更编号
  const recentChanges = [...scope.changes].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || ''));
  recentChanges.slice(0, 2).forEach((c) => {
    const label = (c.summary || '').replace(/\s+/g, ' ').trim();
    if (label) out.push(`「${label.length > 18 ? `${label.slice(0, 18)}…` : label}」为什么改？`);
  });

  // 3) 业务链路：前 2 条链路名
  scope.flows.slice(0, 2).forEach((f) => {
    if (f.name) out.push(`「${f.name}」这条链路经过哪些接口？`);
  });

  // 4) 模块：前 2 个模块
  (scope.project.modules ?? []).slice(0, 2).forEach((m) => {
    if (m.name) out.push(`模块「${m.name}」有哪些接口？`);
  });

  // 5) 源码线索主题（去重取前 2 个）
  const topics = Array.from(new Set((scope.project.codeEvidence ?? []).map((e) => e.topic))).slice(0, 2);
  topics.forEach((t) => out.push(`源码线索「${t}」命中了哪些文件？`));

  // 6) 兜底：项目名问题
  out.push(`${p}是做什么的？`);

  return uniq(out);
}

/** 按批次从问题池取一批（每批 count 条，循环轮换） */
export function pickQuickQuestions(pool: string[], batch: number, count = 4): string[] {
  if (pool.length === 0) return [];
  if (pool.length <= count) return pool;
  const start = ((batch % pool.length) + pool.length) % pool.length;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(pool[(start + i) % pool.length]);
  return uniq(out);
}
