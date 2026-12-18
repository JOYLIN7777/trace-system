/** 助手展开时，详情弹框左移并让出右侧聊天区；助手每次进入都是默认宽度 420 */
const DEFAULT_WIDTH = 420;
/** 助手弹框最大宽度上限：按左侧内容区宽度的 72% 自适应，宽屏不超过 760px */
const MAX_DIALOG_WIDTH = 760;
const DIALOG_WIDTH_RATIO = 0.72;

export function assistantPanelWidth(): number {
  return DEFAULT_WIDTH;
}

/**
 * 助手打开时弹框的定位：在「左侧内容区」内居中，且宽度绝不越过助手边界。
 * 之前的固定 shift = width/2 在助手被拉宽（如 800px）时会让 1024px 弹框压到聊天面板。
 * 这里精确计算可用宽度并按需压缩弹框，保证右边缘始终留出 16px 安全间距。
 */
export function assistantDialogGeometry(width = assistantPanelWidth()): { left: string; maxWidth: string } {
  if (typeof window === 'undefined') return { left: '50%', maxWidth: 'calc(100vw - 2rem)' };
  const vw = window.innerWidth;
  const gap = 16;
  const availW = Math.max(320, vw - width - gap); // 左侧内容区可用宽度
  // 适当比例：内容区 72%，宽屏封顶 760px，避免弹框铺满整个左侧区域
  const dialogW = Math.min(MAX_DIALOG_WIDTH, Math.max(360, Math.round(availW * DIALOG_WIDTH_RATIO)));
  // 弹框中心 = 内容区中心（从屏幕左边缘算），配合 tailwind 的 -translate-x-1/2
  const center = availW / 2 + gap / 2;
  return {
    left: `${Math.round(center)}px`,
    maxWidth: `${dialogW}px`,
  };
}

/** 遮罩只盖住左侧内容区并做背景模糊，右侧聊天面板保持可点击可滚动 */
export function assistantOverlayStyle(width = assistantPanelWidth()) {
  return {
    right: `${width}px`,
    pointerEvents: 'none' as const,
    background: 'rgba(2, 6, 23, 0.28)',
    backdropFilter: 'blur(4px)',
    WebkitBackdropFilter: 'blur(4px)',
  };
}

/**
 * 助手发起跳转时打标记：URL 参数 (?fromAssistant=1) 在页面内部 setSearchParams（关弹框/切页签）时容易被清掉，
 * 用 sessionStorage 兜底，保证从助手点开的详情弹框始终避让聊天面板。
 */
const ASSISTANT_NAV_KEY = 'trace-assistant-nav';
export function markAssistantNavigation() {
  try { sessionStorage.setItem(ASSISTANT_NAV_KEY, String(Date.now())); } catch { /* ignore */ }
}
/** 读取并消费标记（一次跳转只生效一次，避免影响之后手动打开的弹框） */
export function consumeAssistantNavigation(): boolean {
  try {
    const v = sessionStorage.getItem(ASSISTANT_NAV_KEY);
    if (!v) return false;
    sessionStorage.removeItem(ASSISTANT_NAV_KEY);
    // 30 秒内的跳转才算，避免陈旧标记
    return Date.now() - Number(v) < 30_000;
  } catch {
    return false;
  }
}
