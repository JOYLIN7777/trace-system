import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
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
            <Route path="projects/:code" element={<ProjectOverview />} />
            <Route path="projects/:code/guide" element={<ProjectGuide />} />
            <Route path="projects/:code/glossary" element={<ProjectGlossary />} />
            <Route path="projects/:code/flows" element={<ProjectFlows />} />
            <Route path="projects/:code/interfaces" element={<ProjectInterfaces />} />
            <Route path="projects/:code/changes" element={<ProjectChanges />} />
            <Route path="projects/:code/architecture" element={<ProjectArchitecture />} />
            <Route path="projects/:code/code" element={<ProjectCode />} />
            <Route path="projects/:code/setup" element={<ProjectSetup />} />
            <Route path="projects/:code/ops" element={<ProjectOps />} />
            <Route path="projects/:code/inspect" element={<ProjectInspect />} />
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
