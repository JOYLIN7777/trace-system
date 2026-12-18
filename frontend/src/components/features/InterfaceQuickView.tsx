import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { InterfaceDetail } from '@/components/features/InterfaceDetail';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { getProjectScope } from '@/lib/project';
import { OPEN_INTERFACE_EVENT, type InterfaceDialogDetail } from '@/lib/interfaceDialog';

/**
 * 全局接口详情弹框：任意页面点接口都能就地查看，不跳到接口档案页。
 * 挂载在 AppShell，接口档案页自身的 ?open= 行为不受影响。
 */
export function InterfaceQuickView() {
  const location = useLocation();
  const [target, setTarget] = useState<InterfaceDialogDetail | null>(null);
  const [nonce, setNonce] = useState(0);
  const locKeyRef = useRef(`${location.pathname}${location.search}`);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<InterfaceDialogDetail>).detail;
      setTarget((prev) => (
        prev && prev.code === detail.code && prev.interfaceId === detail.interfaceId ? null : detail
      ));
      setNonce((n) => n + 1);
    };
    window.addEventListener(OPEN_INTERFACE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_INTERFACE_EVENT, onOpen);
  }, []);

  // 页面发生跳转（如点击助手「参考出处」）时关闭当前弹框，避免旧弹框留在新页面上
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
    return scope?.interfaces.find((a) => a.interfaceId === target.interfaceId) ?? null;
  }, [target]);

  if (!target) return null;
  const close = () => {
    target?.onClose?.();
    setTarget(null);
  };

  if (!record) {
    return (
      <Dialog open onOpenChange={(v) => !v && close()} modal={!target.fromAssistant}>
        <DialogContent assistantSafe={!!target.fromAssistant} className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">没有找到接口 {target.interfaceId}</DialogTitle>
            <DialogDescription className="text-xs">这条引用可能来自旧档案，重新导入项目后可刷新接口清单。</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <InterfaceDetail
      key={nonce}
      record={record}
      fieldDict={[]}
      open
      onOpenChange={(v) => !v && close()}
      projectCode={target.code}
      syncTabToUrl={false}
      backLabel={target.backLabel}
      onBack={close}
      assistantSafe={!!target.fromAssistant}
      initialTab={target.tab}
    />
  );
}
