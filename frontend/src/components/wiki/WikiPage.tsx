import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/ui';

export interface TocItem {
  id: string;
  label: string;
}

/** 滚动监听：返回当前视口内的小节 id（用于右侧"本页目录"高亮） */
function useActiveSection(ids: string[], forcedId: string): string {
  const [active, setActive] = useState(ids[0] ?? '');
  useEffect(() => {
    if (ids.length === 0) return;
    const onScroll = () => {
      const tops = ids
        .map((id) => ({ id, top: document.getElementById(id)?.getBoundingClientRect().top ?? Infinity }))
        .filter((x) => Number.isFinite(x.top));
      if (tops.length === 0) return;
      // 章节带 scroll-mt-24（96px）。优先取顶部视口内最接近该偏移量的节；
      // 若所有节都在视口上方（滚到底），取最后一节。避免长章节时高亮停在上一节。
      const inView = tops.filter((x) => x.top >= 0 && x.top <= 220);
      if (inView.length > 0) {
        inView.sort((a, b) => Math.abs(a.top - 96) - Math.abs(b.top - 96));
        setActive(inView[0].id);
      } else {
        const last = tops.filter((x) => x.top < 0).pop();
        setActive(last?.id ?? tops[0].id);
      }
    };
    onScroll();
    // 主内容区是独立滚动容器（不是 window），用捕获阶段监听所有滚动事件
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [ids.join(',')]);
  return forcedId || active;
}

/**
 * Wiki 页面外壳：统一标题区 + 内容区 + 右侧"本页目录"（大纲，滚动高亮）
 * 参考 GitBook / DeepWiki / Docusaurus 的文档站版式：一次只读一个主题，页内可快速定位。
 */
export function WikiPage({
  eyebrow,
  title,
  lead,
  meta,
  toc = [],
  children,
}: {
  eyebrow?: string;
  title: string;
  lead?: string;
  meta?: ReactNode;
  toc?: TocItem[];
  children: ReactNode;
}) {
  // 点击目录时先锁定高亮，等平滑滚动结束后再交回滚动监听，避免停在上一节
  const [manualActive, setManualActive] = useState('');
  useEffect(() => {
    if (!manualActive) return;
    const timer = window.setTimeout(() => setManualActive(''), 900);
    return () => window.clearTimeout(timer);
  }, [manualActive]);
  const active = useActiveSection(toc.map((t) => t.id), manualActive);
  /** 助手打开时主内容区变窄：收紧目录列宽与间距，避免右侧大片空白 */
  const aiOpen = useUIStore((s) => s.aiOpen);

  return (
    <div data-agent-anchor="page-top">
      <header className="mb-8 border-b pb-6">
        {eyebrow && (
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</div>
        )}
        <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">{title}</h1>
        {lead && <p className="mt-3 max-w-3xl text-[15px] leading-7 text-muted-foreground">{lead}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
      </header>

      <div className={cn('flex', aiOpen ? 'gap-4' : 'gap-10')}>
        <div className={cn('min-w-0 flex-1', aiOpen ? 'space-y-8' : 'space-y-9')}>{children}</div>
        {toc.length > 0 && (
          <aside className={cn('hidden shrink-0 xl:block', aiOpen ? 'w-32' : 'w-44')}>
            <div className="sticky top-20">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">本页目录</div>
              <nav className="border-l">
                {toc.map((t) => (
                  <a
                    key={t.id}
                    href={`#${t.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      setManualActive(t.id);
                      document.getElementById(t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      history.replaceState(null, '', `#${t.id}`);
                    }}
                    className={cn(
                      '-ml-px block border-l-2 py-1.5 leading-5 transition-colors',
                      aiOpen ? 'pl-2.5 text-[12px]' : 'pl-3 text-[13px]',
                      active === t.id
                        ? 'border-primary font-medium text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t.label}
                  </a>
                ))}
              </nav>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** 空状态：新项目或该分类暂无档案时使用，避免出现空白页 */
export function WikiEmpty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-6 py-10 text-center">
      <div className="text-sm font-medium">{title}</div>
      {hint && <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** 页面内小节：统一锚点、标题、说明，配合右侧"本页目录"使用 */
export function WikiSection({
  id,
  title,
  hint,
  extra,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        {extra && <span className="ml-auto">{extra}</span>}
      </div>
      {children}
    </section>
  );
}
