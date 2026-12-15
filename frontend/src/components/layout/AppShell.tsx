import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { ProjectHeader } from '@/components/layout/ProjectHeader';
import { AiAssistant } from '@/components/features/AiAssistant';
import { parseProjectCodeFromPath } from '@/lib/project';

/**
 * 应用外壳：
 * - 项目列表页（/）：主内容区 + 知识助手浮动窗口
 * - 项目内页面（/projects/:code/...）：左侧页面树侧栏 + 顶栏（面包屑+搜索+问助手）+ 主内容区（含右侧本页目录）
 * - 知识助手是可拖拽移动的浮动窗口（fixed 定位，不占布局），页面跳转时保持打开
 */
export function AppShell() {
  const location = useLocation();
  const code = parseProjectCodeFromPath(location.pathname);

  return (
    <div className="flex min-h-screen bg-background">
      {code && <Sidebar code={code} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {code && <ProjectHeader code={code} />}
        {code ? (
          <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-8">
            <Outlet />
          </main>
        ) : (
          <Outlet />
        )}
      </div>
      <AiAssistant code={code} />
    </div>
  );
}
