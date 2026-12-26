/**
 * 推荐追问标记块清理工具：推荐追问只渲染平台 follow_ups 事件下发的内容，
 * 这里仅保留正文标记清洗，不再提供页面固定池兜底。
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
