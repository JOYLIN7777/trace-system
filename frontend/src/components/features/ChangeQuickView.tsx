import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChangeDetail } from '@/components/features/ChangeDetail';
import { getProjectScope } from '@/lib/project';
import { OPEN_CHANGE_EVENT, type ChangeDialogDetail } from '@/lib/changeDialog';
import { toast } from 'sonner';

/**
 * 全局变更详情弹框：档案巡检等页面「去处理」时就地打开，底部页面不跳转。
 * 挂载在 AppShell，变更记录页自身的 ?open= 行为不受影响。
 */
export function ChangeQuickView() {
  const location = useLocation();
  const [target, setTarget] = useState<ChangeDialogDetail | null>(null);
  const [nonce, setNonce] = useState(0);
  const locKeyRef = useRef(`${location.pathname}${location.search}`);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<ChangeDialogDetail>).detail;
      setTarget((prev) => (
        prev && prev.code === detail.code && prev.changeNo === detail.changeNo ? null : detail
      ));
      setNonce((n) => n + 1);
    };
    window.addEventListener(OPEN_CHANGE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHANGE_EVENT, onOpen);
  }, []);

  // 页面发生跳转时关闭当前弹框，避免旧弹框留在新页面上
  useEffect(() => {
    const key = `${location.pathname}${location.search}`;
    if (locKeyRef.current !== key) {
      locKeyRef.current = key;
      setTarget(null);
    }
  }, [location.pathname, location.search]);

  const record = useMemo(() => {
    if (!target) return null;
    const scope = getProjectScope(target.code);
    return scope?.changes.find((c) => c.changeNo === target.changeNo) ?? null;
  }, [target]);

  if (!target) return null;
  const close = () => {
    setTarget(null);
  };

  if (!record) {
    toast.error(`没有找到变更 ${target.changeNo}`);
    setTarget(null);
    return null;
  }
  return (
    <ChangeDetail
      key={nonce}
      record={record}
      open
      onOpenChange={(v) => !v && close()}
      projectCode={target.code}
      forceEdit={target.edit}
      isolated
      backLabel={target.backLabel}
    />
  );
}
