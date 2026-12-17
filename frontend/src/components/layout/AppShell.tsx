import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { ProjectHeader } from '@/components/layout/ProjectHeader';
import { AiAssistant } from '@/components/features/AiAssistant';
import { parseProjectCodeFromPath } from '@/lib/project';
import { capturePageShot, getPageShot, pageTitleOf } from '@/lib/pageShots';
import { useUIStore } from '@/stores/ui';
import { cn } from '@/lib/utils';

/**
 * 应用外壳（统一版式）：
 * - 左侧：页面树侧栏（项目内为项目导航；项目列表页为全部项目导航）
 * - 中间：顶栏（面包屑 + 搜索 + 问助手 + 用户菜单）+ 主内容区（独立滚动，overscroll-contain）
 * - 右侧：知识助手固定面板（打开时占据右侧列，页面内容被压缩向左挤，左侧栏自动收起）
 * 滚动只作用于鼠标所在区域：主内容区 / 助手面板 / 弹框内容各自独立滚动，不互相穿透。
 */

function getPageShotSafe(code: string, route: string) {
  try {
    return getPageShot(code, route);
  } catch {
    return null;
  }
}

async function capturePageShotSafe(code: string, route: string, el: HTMLElement) {
  try {
    await capturePageShot(code, route, el, pageTitleOf(route));
  } catch {
    // 截图失败不影响页面使用
  }
}

export function AppShell() {
  const location = useLocation();
  const code = parseProjectCodeFromPath(location.pathname);
  const aiOpen = useUIStore((s) => s.aiOpen);
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed);
  /** 打开助手前侧栏的折叠状态：打开助手时自动收起左侧栏，关闭助手时恢复 */
  const prevCollapsedRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (aiOpen) {
      if (prevCollapsedRef.current === null) {
        prevCollapsedRef.current = sidebarCollapsed;
        if (!sidebarCollapsed) setSidebarCollapsed(true);
      }
    } else if (prevCollapsedRef.current !== null) {
      if (!prevCollapsedRef.current) setSidebarCollapsed(false);
      prevCollapsedRef.current = null;
    }
    // 仅在助手开关变化时触发；不监听 sidebarCollapsed，避免用户手动展开侧栏时被强行收起
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOpen]);

  // 切换项目/页面时主内容区回到顶部
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  // 自动抓取业务功能页面截图：同一路由 7 天内已有截图则不重复抓取
  useEffect(() => {
    if (!code || !location.pathname.startsWith('/projects/')) return;
    const existing = getPageShotSafe(code, location.pathname);
    if (existing && Date.now() - new Date(existing.capturedAt).getTime() < 7 * 24 * 3600 * 1000) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const el = mainRef.current;
      if (cancelled || !el || el.clientWidth < 100) return;
      void capturePageShotSafe(code, location.pathname, el);
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, location.pathname]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Sidebar code={code} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ProjectHeader code={code} />
        <div className="flex min-h-0 flex-1">
          <main
            ref={mainRef}
            className="min-w-0 flex-1 overflow-y-auto overscroll-contain scroll-smooth"
          >
            <div
              className={cn(
                'mx-auto w-full',
                aiOpen ? 'max-w-none px-4 py-5 sm:px-5' : 'max-w-6xl px-5 py-7 sm:px-8',
              )}
            >
              <Outlet />
            </div>
          </main>
          {/* 助手始终挂载（收起时 hidden），正在进行的回答不会因收起/展开而中断 */}
          <AiAssistant code={code} />
        </div>
      </div>
    </div>
  );
}
