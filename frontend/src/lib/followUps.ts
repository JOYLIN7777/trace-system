/**
 * 回答结束后的「推荐追问」：根据提问、回答里出现的档案编号、本轮调用过的工具与当前页面，
 * 生成 3 条可点击的后续问题。纯前端规则生成，不额外调用大模型（不增加延迟与费用）。
 */
import type { ToolStep } from '@/lib/agent';

export interface FollowUpInput {
  question: string;
  answer: string;
  steps: ToolStep[];
  pageLabel: string;
}

const PAGE_FOLLOWUPS: Record<string, string[]> = {
  接口档案: ['这些接口最近做过哪些变更？', '这些接口关联哪些业务链路？', '打开最近一次变更'],
  变更记录: ['这条变更影响了哪些接口？', '这条变更有对应的运维手册吗？', '看看相关接口的代码'],
  业务链路: ['这条链路经过哪些接口？', '链路上的接口谁改过？', '打开接口档案'],
  运维手册: ['回滚步骤是什么？', '发布前要检查哪些配置？', '巡检一下档案缺口'],
  系统架构: ['有哪些核心模块？', '各模块对应哪些接口？', '打开业务链路'],
  术语表: ['这个术语在哪些接口出现？', '这个术语最近改过吗？', '打开8步导读'],
  本地启动: ['本地启动依赖哪些中间件？', '配置文件在哪里？', '打开系统架构'],
  源码线索: ['这些源码属于哪个模块？', '相关接口在哪里？', '查一下加密相关实现'],
  项目概览: ['这个项目有哪些核心模块？', '最近一次变更是什么？', '巡检一下档案缺口'],
  项目列表: ['有哪些项目可以分析？', '打开某个项目的概览', '巡检一下档案缺口'],
};

/**
 * 是否属于「明确指代上一轮」的追问：
 * 只有句首出现指代/延续词时才带入历史；像“为什么”“怎么”“影响”“关联”开头的独立问题
 * 不能算追问，否则会把上一轮的项目/模块串进本轮答案。
 */
export function isFollowUpQuestion(q: string): boolean {
  const s = q.trim();
  if (!s) return false;
  if (/^(继续|接着|然后呢|还有呢|那呢|再问一个|刚才那个|上面那个|前面那个)[？?！!。，,、]?/.test(s)) return true;
  return /^(它|他|她|这个|那个|该(模块|接口|变更|页面|项目|链路|手册)?|这(个|条|次|里)|那(个|条|次)|上面|刚才|前面)(的|在|有|是|能|会|改|影响|关联|怎么|为什么|哪些|谁|吗|？|\?|，|,|$)/.test(s);
}

function unique(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((s) => {
    const k = s.trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** 提取回答中真实提到的档案编号（最多各取 1 个，避免追问列表全是编号） */
function findIds(answer: string) {
  const chg = answer.match(/CHG-(?:r\d+|[A-Z0-9-]+)/i)?.[0] ?? '';
  const api = answer.match(/API-[A-Z0-9-]+/i)?.[0] ?? '';
  const adr = answer.match(/ADR-\d+/i)?.[0] ?? '';
  const fe = answer.match(/FE-\d+/i)?.[0] ?? '';
  return { chg, api, adr, fe };
}

/**
 * 生成推荐追问（最多 3 条）。优先基于本轮真实查到的对象，其次基于工具类型，最后回退到当前页面通用问题。
 */
export function suggestFollowUps(input: FollowUpInput): string[] {
  const { question, answer, steps, pageLabel } = input;
  // 回答里已经列了示例问题（欢迎语 / 首次引导）时不再叠一层推荐追问
  if (/请直接告诉我|你可以随时问我|你可以这样问/.test(answer)) return [];
  const names = new Set(steps.filter((s) => s.status === 'done').map((s) => s.name));
  const ids = findIds(answer);
  const out: string[] = [];

  if (ids.chg) out.push(`${ids.chg}影响了哪些接口？`, `${ids.chg}的代码改了什么？`);
  if (ids.api) out.push(`${ids.api}的业务规则是什么？`, `${ids.api}谁改过？`);
  if (ids.adr) out.push(`${ids.adr}当时为什么这么决策？`);
  if (ids.fe) out.push(`${ids.fe}调用了哪些后端接口？`);

  if (names.has('save_project_analysis')) out.push('还有哪些档案需要补全？', '巡检一下档案缺口');
  if (names.has('inspect_archive')) out.push('缺口最多的模块是哪个？', '帮我补全缺失的档案');
  if (names.has('search_code')) out.push('相关源码在哪些文件？', '查一下加密与签名相关实现');
  if (names.has('trace_question') || names.has('get_change_detail')) out.push('这些变更有对应的运维手册吗？');
  if (names.has('list_interfaces') || names.has('get_interface_detail')) out.push('这些接口最近做过哪些变更？');
  if (names.has('get_runbook')) out.push('回滚步骤是什么？');

  out.push(...(PAGE_FOLLOWUPS[pageLabel] ?? PAGE_FOLLOWUPS['项目概览']));
  const q = question.trim();
  return unique(out).filter((s) => s !== q && !q.includes(s)).slice(0, 3);
}
