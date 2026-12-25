/**
 * 回答结束后的推荐追问：优先用模型输出的【推荐追问】标记块，缺失时按当前页面用固定池兜底。
 */
export const FOLLOWUP_BEGIN = '【推荐追问】';
export const FOLLOWUP_END = '【推荐追问结束】';

/** 剥掉正文里的推荐追问标记块（流式过程中也隐藏未到齐的半成品标记） */
export function stripFollowUpBlock(text: string): string {
  let s = String(text || '').replace(/【推荐追问\s*(开始|结束)?】/g, (m) => m.replace(/\s+/g, ''));
  s = s.replace(/【推荐追问开始】/g, FOLLOWUP_BEGIN);
  const begin = s.lastIndexOf(FOLLOWUP_BEGIN);
  if (begin < 0) return stripPartialMarker(s);
  const end = s.indexOf(FOLLOWUP_END, begin + FOLLOWUP_BEGIN.length);
  if (end < 0) return s.slice(0, begin).trim();
  return (s.slice(0, begin) + s.slice(end + FOLLOWUP_END.length)).trim();
}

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
  项目列表: [],
};

/** 按当前页面兜底生成推荐追问（最多 3 条） */
export function suggestFollowUps(pageLabel?: string): string[] {
  const pool = pageLabel ? PAGE_FOLLOWUPS[pageLabel] ?? [] : [];
  return pool.slice(0, 3);
}
