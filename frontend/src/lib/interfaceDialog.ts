/**
 * 跨页面打开接口详情：只弹框，不切换路由。
 * 接口档案页自身仍用 ?open= 定位，其他页面统一走这里。
 */
export const OPEN_INTERFACE_EVENT = 'trace-open-interface';

export interface InterfaceDialogDetail {
  code: string;
  interfaceId: string;
  backLabel?: string;
  /** 关闭弹框后要回到的上一层（如模块接口列表） */
  onClose?: () => void;
  /** 由智能助手发起：弹框左移、非模态，不遮挡聊天面板 */
  fromAssistant?: boolean;
  /** 初始页签（如字段字典缺口直达 fields） */
  tab?: string;
}

export function openInterfaceDialog(code: string, interfaceId: string, backLabel?: string, onClose?: () => void, fromAssistant = false, tab?: string) {
  window.dispatchEvent(new CustomEvent<InterfaceDialogDetail>(OPEN_INTERFACE_EVENT, {
    detail: { code, interfaceId, backLabel, onClose, fromAssistant, tab },
  }));
}

/** 把 /projects/:code/interfaces?open=ID 形式的链接转成弹框参数；不是这种链接返回 null */
export function parseInterfaceLink(to: string): InterfaceDialogDetail | null {
  const m = /^\/projects\/([^/?]+)\/interfaces\?([^#]*)/.exec(to);
  if (!m) return null;
  const params = new URLSearchParams(m[2]);
  const id = params.get('open');
  if (!id) return null;
  return { code: decodeURIComponent(m[1]), interfaceId: id, fromAssistant: params.get('fromAssistant') === '1' };
}
