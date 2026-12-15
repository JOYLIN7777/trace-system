import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { ProjectHeader } from '@/components/layout/ProjectHeader';
import { AiAssistant } from '@/components/features/AiAssistant';
import { parseProjectCodeFromPath } from '@/lib/project';

/**
 * 应用外壳：
 * - 项目列表页（/）：主内容区 + 可停靠的知识助手
 * - 项目内页面（/projects/:code/...）：左侧页面树侧栏 + 顶栏（面包屑+搜索+问助手）+ 主内容区（含右侧本页目录）
 * - 知识助手是布局里的右侧常驻列（不是遮罩抽屉）：打开时主内容区自动让位，页面跳转时助手保持置顶可见
 */
export function AppShell() {
  const location = useLocation();
  const code = parseProjectCodeFromPath(location.pathname);

  if (!code) {
    return (
      <div className="flex min-h-screen bg-background">
        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
        <AiAssistant code={null} />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar code={code} />
      <div className="flex min-w-0 flex-1 flex-col">
        <ProjectHeader code={code} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-8">
          <Outlet />
        </main>
      </div>
      <AiAssistant code={code} />
    </div>
  );
}
