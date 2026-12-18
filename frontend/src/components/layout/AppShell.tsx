import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { ProjectHeader } from '@/components/layout/ProjectHeader';
import { AiAssistant } from '@/components/features/AiAssistant';
import { InterfaceQuickView } from '@/components/features/InterfaceQuickView';
import { ChangeQuickView } from '@/components/features/ChangeQuickView';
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
 * - 右侧：知识助手固定面板（打开时占据右侧列，页面内容被压缩向左挤，左侧栏保持原状）
 * 滚动只作用于鼠标所在区域：主内容区 / 助手面板 / 弹框内容各自独立滚动，不互相穿透。
 */

export function AppShell() {
  const location = useLocation();
  const code = parseProjectCodeFromPath(location.pathname);
  const aiOpen = useUIStore((s) => s.aiOpen);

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
          <ChangeQuickView />
          <DataTableManager code={code} />
        </div>
      </div>
    </div>
  );
}
