/**
 * 回答结束后的「推荐追问」：根据提问、回答里出现的档案编号、本轮调用过的工具与当前页面，
 * 生成 3 条可点击的后续问题。纯前端规则生成，不额外调用大模型（不增加延迟与费用）。
 */
import type { ToolStep } from '@/lib/agent';
import { isAdmin } from '@/lib/auth';
import { getProjectScope } from '@/lib/project';

/** 推荐追问专用标记（与提示词保持一致） */
export const FOLLOWUP_BEGIN = '【推荐追问】';
export const FOLLOWUP_END = '【推荐追问结束】';

/** 剥掉正文里的推荐追问标记块（流式过程中也会隐藏尚未到齐的半成品标记） */
export function stripFollowUpBlock(text: string): string {
  let s = String(text || '').replace(/【推荐追问\s*(开始|结束)?】/g, (m) => m.replace(/\s+/g, ''));
  s = s.replace(/【推荐追问开始】/g, FOLLOWUP_BEGIN);
  const begin = s.lastIndexOf(FOLLOWUP_BEGIN);
  if (begin < 0) return stripPartialMarker(s);
  const end = s.indexOf(FOLLOWUP_END, begin + FOLLOWUP_BEGIN.length);
  // 结束标记还没流式到齐：正文只取标记块之前的部分
  if (end < 0) return s.slice(0, begin).trim();
  return (s.slice(0, begin) + s.slice(end + FOLLOWUP_END.length)).trim();
}

/** 隐藏流式逐字到达时未凑齐的标记前缀（如「【推荐追」），避免闪出无意义文本 */
function stripPartialMarker(s: string): string {
  for (let len = 2; len <= 7 && len <= s.length; len++) {
    const tail = s.slice(s.length - len);
    if (tail.startsWith('【推') && (FOLLOWUP_BEGIN.startsWith(tail) || FOLLOWUP_END.startsWith(tail))) {
      return s.slice(0, s.length - len).replace(/\s+$/, '');
    }
  }
  return s;
}

/** 从标记块解析推荐追问（只认专用标记，不猜正文问句） */
export function parseFollowUps(text: string): string[] {
  const s = String(text || '');
  const begin = s.lastIndexOf(FOLLOWUP_BEGIN);
  if (begin < 0) return [];
  const end = s.indexOf(FOLLOWUP_END, begin + FOLLOWUP_BEGIN.length);
  if (end < 0) return [];
  const out: string[] = [];
  for (const line of s.slice(begin + FOLLOWUP_BEGIN.length, end).split(/\r?\n/)) {
    let q = line.trim().replace(/^[-–—•*·\d一二三四五六七八九十、.\s]+/, '').trim();
    if (!q || q.length > 60) continue;
    if (!/[？?]$/.test(q)) q += '？';
    if (!out.includes(q)) out.push(q);
    if (out.length >= 3) break;
  }
  return out;
}

export interface FollowUpInput {
  question: string;
  answer: string;
  steps: ToolStep[];
  pageLabel: string;
  /** 当前项目编码：用于把 CHG-/API- 编号替换成用户看得懂的变更摘要 / 接口名称 */
  projectCode?: string;
  /** 当前上下文里真实存在的项目名（用于生成具体可点的追问，避免"某个"这种泛指） */
  projectNames?: string[];
}

function shortenLabel(text: string, max = 18): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** 把追问文本里的 CHG-/API-/ADR- 编号替换成可读的变更摘要 / 接口名称 / 决策标题 */
export function humanizeFollowUpText(text: string, projectCode?: string): string {
  const scope = projectCode ? getProjectScope(projectCode) : null;
  if (!scope) return text;
  let out = String(text || '');
  out = out.replace(/CHG-[A-Za-z0-9-]+/g, (no) => {
    const c = scope.changes.find((x) => x.changeNo.toLowerCase() === no.toLowerCase());
    return c ? `「${shortenLabel(c.summary)}」` : '这次变更';
  });
  out = out.replace(/API-[A-Za-z0-9-]+/g, (id) => {
    const a = scope.interfaces.find((x) => x.interfaceId.toLowerCase() === id.toLowerCase());
    return a ? `「${shortenLabel(a.name || '这个接口')}」` : '这个接口';
  });
  out = out.replace(/ADR-\d+/gi, (code) => {
    const adr = (scope.project.adrs ?? []).find((x) => x.code.toLowerCase() === code.toLowerCase());
    return adr ? `「${shortenLabel(adr.title)}」` : '这条架构决策';
  });
  return out.replace(/「「/g, '「').replace(/」」/g, '」');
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
  // 项目列表的泛指问题不使用；实际追问由 suggestFollowUps 按真实项目名生成
  项目列表: [],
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
  const { question, answer, steps, pageLabel, projectCode, projectNames = [] } = input;
  const scope = projectCode ? getProjectScope(projectCode) : null;
  const changeLabel = (no: string): string => {
    const c = scope?.changes.find((x) => x.changeNo.toLowerCase() === no.toLowerCase());
    return c?.summary ? shortenLabel(c.summary) : '';
  };
  const interfaceLabel = (id: string): string => {
    const a = scope?.interfaces.find((x) => x.interfaceId.toLowerCase() === id.toLowerCase());
    return a?.name ? shortenLabel(a.name, 16) : '';
  };
  const adrLabel = (code: string): string => {
    const adr = (scope?.project.adrs ?? []).find((x) => x.code.toLowerCase() === code.toLowerCase());
    return adr?.title ? shortenLabel(adr.title, 16) : '';
  };
  // 回答里已经列了示例问题（欢迎语 / 首次引导）时不再叠一层推荐追问
  if (/请直接告诉我|你可以随时问我|你可以这样问/.test(answer)) return [];
  const names = new Set(steps.filter((s) => s.status === 'done').map((s) => s.name));
  const ids = findIds(answer);
  const out: string[] = [];

  if (ids.chg) {
    const label = changeLabel(ids.chg);
    if (label) out.push(`「${label}」改了什么？`, `「${label}」影响了哪些接口？`);
    else out.push('这次变更改了什么？', '这次变更影响了哪些接口？');
  }
  if (ids.api) {
    const label = interfaceLabel(ids.api);
    if (label) out.push(`「${label}」的业务规则是什么？`, `「${label}」谁改过？`);
    else out.push('这个接口的业务规则是什么？', '这个接口谁改过？');
  }
  if (ids.adr) {
    const label = adrLabel(ids.adr);
    out.push(label ? `「${label}」当时为什么这么决策？` : '这条架构决策当时为什么这么定？');
  }
  if (ids.fe) out.push('这个页面调用了哪些后端接口？');

  if (names.has('save_project_analysis')) out.push('还有哪些档案需要补全？', ...(isAdmin() ? ['巡检一下档案缺口'] : []));
  if (names.has('inspect_archive')) out.push('缺口最多的模块是哪个？', '帮我补全缺失的档案');
  if (names.has('search_code')) out.push('相关源码在哪些文件？', '查一下加密与签名相关实现');
  if (names.has('trace_question') || names.has('get_change_detail')) out.push('这些变更有对应的运维手册吗？');
  if (names.has('list_interfaces') || names.has('get_interface_detail')) out.push('这些接口最近做过哪些变更？');
  if (names.has('get_runbook')) out.push('回滚步骤是什么？');

  // 项目列表上下文：用回答里真实出现的项目名生成具体追问，禁止"某个"这类泛指
  if (pageLabel === '项目列表') {
    const namesInAnswer = projectNames.filter((n) => n && answer.includes(n));
    const candidates = namesInAnswer.length > 0 ? namesInAnswer : projectNames;
    candidates.slice(0, 2).forEach((name) => {
      out.push(`${name}有哪些接口？`, `${name}最近改了什么？`);
    });
  }

  const pageQuestions = (PAGE_FOLLOWUPS[pageLabel] ?? PAGE_FOLLOWUPS['项目概览']).filter((q) => isAdmin() || !q.includes('巡检'));
  out.push(...pageQuestions);
  const q = question.trim();
  return unique(out).filter((s) => s !== q && !q.includes(s)).slice(0, 2);
}
