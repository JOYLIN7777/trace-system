import * as React from 'react';
import { assistantDialogGeometry, assistantOverlayStyle, assistantPanelWidth, consumeAssistantNavigation } from '@/lib/assistantLayout';
import { useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 弹框层级：后打开的弹框永远盖住先打开的弹框，关闭后回到上一层 */
let dialogLayerSeed = 70;

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn('fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0', className)}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * 通用居中弹框（详情 / 设置 / 确认框统一使用）：
 * - 模态渲染全屏遮罩（z-[70]，盖住右侧固定助手面板 z-[60]），打开时锁定页面滚动；
 * - 点击遮罩或按 Esc 关闭（不再使用右侧抽屉，避免与右侧固定助手冲突）；
 * - 内容区自行设置 max-h + overflow-y-auto overscroll-contain，滚动不会穿透到页面。
 */
const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { assistantSafe?: boolean }
>(({ className, children, assistantSafe = false, style, ...props }, ref) => {
  // 助手发起的跳转用 sessionStorage 兜底：即使页面把 ?fromAssistant=1 清掉，弹框也能避让聊天面板
  const [fromAssistantNav] = useState(() => assistantSafe ? false : consumeAssistantNavigation());
  const [layer] = useState(() => ++dialogLayerSeed);
  const safe = assistantSafe || fromAssistantNav;
  const width = safe ? assistantPanelWidth() : 0;
  const geo = safe ? assistantDialogGeometry(width) : null;
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay
        className={cn('z-[70]', safe && 'backdrop-blur-none')}
        style={{ ...(safe ? assistantOverlayStyle(width) : {}), zIndex: layer }}
      />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'fixed left-1/2 top-1/2 z-[70] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-6 shadow-popover focus:outline-none',
          className,
        )}
        style={{ ...(style ?? {}), ...(geo ?? {}), zIndex: layer }}
        onInteractOutside={(e) => {
          // 助手发起的弹框：点击聊天面板或页面不关闭，只由关闭按钮 / 返回按钮关闭
          if (safe) e.preventDefault();
          props.onInteractOutside?.(e);
        }}
        {...props}
      >
        {children}
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring">
          <X className="h-4 w-4" />
          <span className="sr-only">关闭</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col space-y-1.5', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('text-lg font-semibold leading-none tracking-tight', className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription };
