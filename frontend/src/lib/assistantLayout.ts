/** 助手展开时，详情弹框左移并让出右侧聊天区；宽度与助手面板保持一致 */
const WIDTH_KEY = 'trace-ai-width';
const DEFAULT_WIDTH = 420;

export function assistantPanelWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    if (n >= 280 && n <= 800) return n;
  } catch {
    // ignore
  }
  return DEFAULT_WIDTH;
}

/** 弹框整体左移半个助手宽度，视觉上落在内容区中央 */
export function assistantDialogShift(width = assistantPanelWidth()): number {
  if (typeof window === 'undefined') return Math.round(width / 2);
  return Math.min(Math.round(width / 2) + 12, Math.max(0, (window.innerWidth - 640) / 2));
}

/** 遮罩只盖住左侧内容区，右侧聊天面板保持可点击 */
export function assistantOverlayStyle(width = assistantPanelWidth()) {
  return { right: `${width}px`, pointerEvents: 'none' as const, background: 'rgba(2, 6, 23, 0.25)' };
}
