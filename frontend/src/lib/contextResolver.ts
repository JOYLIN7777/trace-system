/**
 * 多轮对话上下文消解（参考 water-kb-rag 的 ConversationContextResolver）：
 * 把「继续 / 展开 / 有哪些 / 怎么对接」这类极短或省略主语的追问，
 * 用上一轮议题改写/补全，避免拿两三个字去检索或提问导致答非所问。
 * 长句、独立完整的问题不触发，保持「新问题不带上一轮上下文」的严格隔离。
 */

/** 极短句阈值：不超过 6 个字的问题不可能独立表达完整业务意图 */
const ULTRA_SHORT = 6;

/** 省略主语的追问：只有疑问方向，没有说明在问什么对象 */
const ELLIPTICAL = /^(怎么|如何|为什么|为何|哪些|什么|哪个|哪几|有什么|有哪些|有无|能否|可不可以|具体|详细|还有|那么|然后|接着|再)/;

/** 列举型提问：需要宽召回，避免只拿到一条就下结论 */
const ENUMERATION = /有哪些|有什么|哪些|分别|各自|全部|所有|列出|列举|对应的?(入参|出参|参数|字段|接口)|几个接口|多少个接口|都是什么|是什么/;

function normalize(s: string): string {
  return s.trim().replace(/[。！!？?，,、~\s]/g, '').toLowerCase();
}

/** 该问题是否需要借助上一轮上下文才能理解 */
export function needsContext(question: string): boolean {
  if (!question) return false;
  const q = normalize(question);
  if (!q) return false;
  if (q.length <= ULTRA_SHORT) return true;
  return q.length <= 18 && ELLIPTICAL.test(q);
}

/** 是否为省略主语的追问（如「怎么对接」「有什么用」「有哪些」） */
export function isEllipticalFollowUp(question: string): boolean {
  if (!question) return false;
  const q = normalize(question);
  if (!q || q.length > 18) return false;
  return ELLIPTICAL.test(q);
}

/** 是否为列举型提问 */
export function isEnumerationQuestion(question: string): boolean {
  return Boolean(question) && ENUMERATION.test(question);
}

/** 取历史里最后一条用户提问（限长 80 字） */
export function lastUserTopic(history: Array<{ role: string; content: string }>): string | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === 'user' && m.content && m.content.trim()) {
      const t = m.content.trim().replace(/\s+/g, ' ');
      return t.length > 80 ? t.slice(0, 80) : t;
    }
  }
  return null;
}

/**
 * 用上一轮议题补全追问的检索词：检索词 =「上一轮议题 + 当前追问」。
 * 当前问题已包含议题或议题已包含当前问题时原样返回。
 */
export function augmentQuery(question: string, history: Array<{ role: string; content: string }>): string {
  const topic = lastUserTopic(history);
  if (!topic || !question) return question;
  const q = question.trim();
  if (topic.includes(q) || q.includes(topic)) return question;
  const t = topic.length > 40 ? topic.slice(0, 40) : topic;
  return `${t} ${q}`;
}
