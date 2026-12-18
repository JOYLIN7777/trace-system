import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { ProjectHeader } from '@/components/layout/ProjectHeader';
import { AiAssistant } from '@/components/features/AiAssistant';
import { InterfaceQuickView } from '@/components/features/InterfaceQuickView';
import { DataTableManager } from '@/components/features/DataTableManager';
import { parseProjectCodeFromPath } from '@/lib/project';
import { getToken } from '@/lib/auth';
import { pollServerUpdates } from '@/lib/sync';
import { applyPolledArchives } from '@/lib/githubSync';
import { useUIStore } from '@/stores/ui';
import { cn } from '@/lib/utils';

/**
 * 应用外壳（统一版式）：
 * - 左侧：页面树侧栏（项目内为项目导航；项目列表页为全部项目导航）
 * - 中间：顶栏（面包屑 + 搜索 + 问助手 + 用户菜单）+ 主内容区（独立滚动，overscroll-contain）
 * - 右侧：知识助手固定面板（打开时占据右侧列，页面内容被压缩向左挤，左侧栏自动收起）
 * 滚动只作用于鼠标所在区域：主内容区 / 助手面板 / 弹框内容各自独立滚动，不互相穿透。
 */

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

  // 低频检查服务端（后端 GitHub 定时轮询写入的新提交）：只拉变化键，本地有未落库修改时跳过
  useEffect(() => {
    let alive = true;
    let running = false;
    const check = async () => {
      if (!alive || running || !getToken()) return;
      running = true;
      try {
        const changes = await pollServerUpdates();
        if (!alive) return;
        for (const item of changes) {
          if (item.key === 'trace-user-archives') {
            await applyPolledArchives(item.previous, item.current);
          }
        }
      } catch {
        // 后端不可用时静默降级，不影响本地使用
      } finally {
        running = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 60000);
    window.addEventListener('focus', check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, []);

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
          <InterfaceQuickView />
          <DataTableManager code={code} />
        </div>
      </div>
    </div>
  );
}
