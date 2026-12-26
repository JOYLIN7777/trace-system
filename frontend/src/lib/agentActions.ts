import { useEffect, useRef } from 'react';

/**
 * 只读页面精细动作协议（与平台 client.action 对应）：
 * - 业务页面通过 useAgentAction 注册只读动作处理器（打开详情/弹框、切换页签、滚动、高亮、聚焦）；
 * - 所有执行仅限只读，不提供任意 JS 执行、表单写入或提交能力；
 * - scroll_to / highlight / focus 在页面未注册处理器时走安全的 DOM 属性兜底（data-agent-anchor / data-agent-highlight / data-agent-target）。
 */
export interface AgentUiAction {
  type: string;
  target?: string;
  params?: Record<string, unknown> | null;
}

export type AgentActionOutcome = 'handled' | 'ignored' | 'not_found';
type AgentActionHandler = (action: AgentUiAction) => boolean | void | Promise<boolean | void>;

const READONLY_TYPES = new Set([
  'open_modal', 'close_modal', 'open_detail', 'switch_tab', 'scroll_to', 'highlight', 'focus',
]);
const handlers = new Map<string, Set<AgentActionHandler>>();

export function registerAgentAction(type: string, handler: AgentActionHandler): () => void {
  const key = type.toLowerCase();
  let set = handlers.get(key);
  if (!set) {
    set = new Set();
    handlers.set(key, set);
  }
  set.add(handler);
  return () => {
    set?.delete(handler);
    if (set && set.size === 0) handlers.delete(key);
  };
}

export function useAgentAction(type: string, handler: AgentActionHandler): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => registerAgentAction(type, (action) => ref.current(action)), [type]);
}

export function isReadonlyAgentAction(type: string): boolean {
  return READONLY_TYPES.has(String(type || '').toLowerCase());
}

function findByAgentAttr(target: string, attrs: string[]): HTMLElement | null {
  for (const attr of attrs) {
    const nodes = document.querySelectorAll<HTMLElement>(`[${attr}]`);
    for (const node of Array.from(nodes)) {
      if (node.getAttribute(attr) === target) return node;
    }
  }
  if (/^[A-Za-z][\w-]{0,63}$/.test(target)) {
    const byId = document.getElementById(target);
    if (byId) return byId;
  }
  return null;
}

export function flashHighlightElement(el: HTMLElement): void {
  flashHighlight(el);
}

function flashHighlight(el: HTMLElement): void {
  const prevOutline = el.style.outline;
  const prevOffset = el.style.outlineOffset;
  const prevShadow = el.style.boxShadow;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.style.transition = 'outline-color 0.2s ease, box-shadow 0.2s ease';
  el.style.outline = '3px solid rgb(37 99 235)';
  el.style.outlineOffset = '2px';
  el.style.boxShadow = '0 0 0 6px rgba(37, 99, 235, 0.18)';
  window.setTimeout(() => {
    el.style.outline = prevOutline;
    el.style.outlineOffset = prevOffset;
    el.style.boxShadow = prevShadow;
  }, 2600);
}

export async function executeAgentAction(action: AgentUiAction): Promise<AgentActionOutcome> {
  const type = String(action?.type || '').toLowerCase();
  if (!READONLY_TYPES.has(type)) return 'ignored';
  const target = String(action?.target || '').trim();
  const normalized: AgentUiAction = { type, target, params: action.params ?? null };
  const list = handlers.get(type);
  if (list) {
    for (const handler of Array.from(list)) {
      try {
        const ok = await handler(normalized);
        if (ok) return 'handled';
      } catch {
        // 单个页面处理器异常不影响兜底逻辑
      }
    }
  }
  if (type === 'scroll_to') {
    const el = target
      ? findByAgentAttr(target, ['data-agent-anchor', 'data-agent-target', 'data-agent-highlight'])
      : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return 'handled';
    }
    if (!target || target === 'top' || target === 'page-top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return 'handled';
    }
    return 'not_found';
  }
  if (type === 'highlight' && target) {
    const el = findByAgentAttr(target, ['data-agent-highlight', 'data-agent-target', 'data-agent-anchor']);
    if (el) {
      flashHighlight(el);
      return 'handled';
    }
    return 'not_found';
  }
  if (type === 'focus' && target) {
    const el = findByAgentAttr(target, ['data-agent-target', 'data-agent-highlight']);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus?.();
      flashHighlight(el);
      return 'handled';
    }
    return 'not_found';
  }
  return 'not_found';
}
