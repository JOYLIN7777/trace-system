import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { ImportTaskToast } from '@/components/features/ImportTaskToast';
import { AppShell } from '@/components/layout/AppShell';
import Login from '@/pages/Login';
import ProjectList from '@/pages/ProjectList';
import ProjectOverview from '@/pages/ProjectOverview';
import ProjectGuide from '@/pages/ProjectGuide';
import ProjectGlossary from '@/pages/ProjectGlossary';
import ProjectFlows from '@/pages/ProjectFlows';
import ProjectInterfaces from '@/pages/ProjectInterfaces';
import ProjectChanges from '@/pages/ProjectChanges';
import ProjectArchitecture from '@/pages/ProjectArchitecture';
import ProjectCode from '@/pages/ProjectCode';
import ProjectSetup from '@/pages/ProjectSetup';
import ProjectOps from '@/pages/ProjectOps';
import ProjectInspect from '@/pages/ProjectInspect';
import { getToken } from '@/lib/auth';
import { canAccessProject } from '@/lib/projectAccess';
import { findProjectRaw } from '@/lib/projectStore';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

// 统一查询客户端：失败重试1次，不自动在窗口聚焦时刷新
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
  },
});

/** 登录守卫：未登录跳转登录页；令牌过期（接口返回 401）时自动回到登录页 */
function RequireAuth({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [authed, setAuthed] = useState(() => Boolean(getToken()));

  useEffect(() => {
    const onExpired = () => {
      setAuthed(false);
      navigate('/login', { replace: true });
    };
    window.addEventListener('trace-auth-expired', onExpired);
    return () => window.removeEventListener('trace-auth-expired', onExpired);
  }, [navigate]);

  if (!authed) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/** 项目访问守卫：没有权限的用户看不到项目内容 */
function RequireProject({ children }: { children: ReactNode }) {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const raw = findProjectRaw(code);
  if (raw && !canAccessProject(raw)) {
    return (
      <Card className="mx-auto mt-10 flex max-w-md flex-col items-center justify-center gap-3 p-10 text-center">
        <div className="text-base font-semibold">没有访问权限</div>
        <p className="text-sm text-muted-foreground">当前账号未被授权查看该项目，请联系管理员开通。</p>
        <Button variant="outline" size="sm" onClick={() => navigate('/')}>返回项目列表</Button>
      </Card>
    );
  }
  return <>{children}</>;
}

/** 已登录时访问登录页直接回首页 */
function LoginGate() {
  return getToken() ? <Navigate to="/" replace /> : <Login />;
}

/**
 * 路由：登录 + 统一版式（左侧页面树 + 顶栏 + 主内容区 + 右侧固定助手）
 * /login                         登录
 * /                              项目列表（在册项目总览，与项目内页面同一套版式）
 * /projects/:code                项目概览（默认页）
 * /projects/:code/guide          8步导读（含自测验收）
 * /projects/:code/glossary       术语表
 * /projects/:code/flows          业务链路
 * /projects/:code/interfaces     接口档案（?open=接口ID，居中弹框展示详情）
 * /projects/:code/changes        变更记录（?open=变更编号，居中弹框展示详情）
 * /projects/:code/architecture   系统架构（核心链路 / 技术分层 / 架构决策 / 前端页面 / 模块地图 / 数据表）
 * /projects/:code/code           源码线索（导入时扫描的代码证据：加密/国密/鉴权/中间件等）
 * /projects/:code/setup          本地启动（启动步骤 / 外部依赖 / 访问入口）
 * /projects/:code/ops            运维手册（?open=手册ID）
 * /projects/:code/inspect        档案巡检（体检缺口 / 一键补齐，管理员）
 */
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginGate />} />
          <Route
            element={
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            }
          >
            <Route index element={<ProjectList />} />
            <Route path="projects/:code" element={<RequireProject><ProjectOverview /></RequireProject>} />
            <Route path="projects/:code/guide" element={<RequireProject><ProjectGuide /></RequireProject>} />
            <Route path="projects/:code/glossary" element={<RequireProject><ProjectGlossary /></RequireProject>} />
            <Route path="projects/:code/flows" element={<RequireProject><ProjectFlows /></RequireProject>} />
            <Route path="projects/:code/interfaces" element={<RequireProject><ProjectInterfaces /></RequireProject>} />
            <Route path="projects/:code/changes" element={<RequireProject><ProjectChanges /></RequireProject>} />
            <Route path="projects/:code/architecture" element={<RequireProject><ProjectArchitecture /></RequireProject>} />
            <Route path="projects/:code/code" element={<RequireProject><ProjectCode /></RequireProject>} />
            <Route path="projects/:code/setup" element={<RequireProject><ProjectSetup /></RequireProject>} />
            <Route path="projects/:code/ops" element={<RequireProject><ProjectOps /></RequireProject>} />
            <Route path="projects/:code/inspect" element={<RequireProject><ProjectInspect /></RequireProject>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        {/* 导入进度浮窗必须在 Router 内（组件内部用 useNavigate 打开导入的项目） */}
        <ImportTaskToast />
      </BrowserRouter>
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
