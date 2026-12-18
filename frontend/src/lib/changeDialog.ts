/**
 * 全局变更详情弹框：任意页面（如档案巡检「去处理」）可就地打开变更详情编辑，
 * 不跳转到变更记录页，底部页面保持不动。
 */
export const OPEN_CHANGE_EVENT = 'trace-open-change-dialog';

export interface ChangeDialogDetail {
  code: string;
  changeNo: string;
  /** 是否自动展开"编辑追溯信息"表单（档案巡检深链用） */
  edit?: boolean;
  /** 上一层返回按钮文案（如「返回环节详情」） */
  backLabel?: string;
}

export function openChangeDialog(code: string, changeNo: string, edit = false, backLabel?: string) {
  window.dispatchEvent(new CustomEvent<ChangeDialogDetail>(OPEN_CHANGE_EVENT, {
    detail: { code, changeNo, edit, backLabel },
  }));
}
