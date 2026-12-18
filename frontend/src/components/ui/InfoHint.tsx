import * as Tooltip from '@radix-ui/react-tooltip';
import { HelpCircle } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * 小问号提示：把冗长的说明收进悬浮卡片，界面只保留简短标签。
 * 用法：<InfoHint>详细说明内容，可含 <strong> 等 JSX</InfoHint>
 */
export function InfoHint({ children, label = '查看说明' }: { children: ReactNode; label?: string }) {
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            aria-label={label}
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center align-middle text-muted-foreground/60 transition-colors hover:text-primary focus:outline-none focus-visible:text-primary"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            className="z-[80] max-w-sm rounded-lg border bg-popover px-3 py-2 text-[11px] leading-5 text-popover-foreground shadow-lg"
          >
            {children}
            <Tooltip.Arrow className="fill-popover" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
