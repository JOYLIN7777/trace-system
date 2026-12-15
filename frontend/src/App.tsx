import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import ProjectList from '@/pages/ProjectList';
import ProjectOverview from '@/pages/ProjectOverview';
import ProjectGuide from '@/pages/ProjectGuide';
import ProjectGlossary from '@/pages/ProjectGlossary';
import ProjectFlows from '@/pages/ProjectFlows';
import ProjectInterfaces from '@/pages/ProjectInterfaces';
import ProjectChanges from '@/pages/ProjectChanges';
import ProjectArchitecture from '@/pages/ProjectArchitecture';
import ProjectSetup from '@/pages/ProjectSetup';
import ProjectOps from '@/pages/ProjectOps';

// 统一查询客户端：失败重试1次，不自动在窗口聚焦时刷新
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
  },
});

/**
 * 路由：项目优先 + 左侧页面树 + 每个主题独立成页（参考 DeepWiki / GitBook 的 wiki 版式）
 * /                              项目列表
 * /projects/:code                项目概览（默认页）
 * /projects/:code/guide          8步导读（含自测验收）
 * /projects/:code/glossary       术语表
 * /projects/:code/flows          业务链路
 * /projects/:code/interfaces     接口档案（?open=接口ID）
 * /projects/:code/changes        变更记录（?open=变更编号）
 * /projects/:code/architecture   系统架构（核心链路 / 技术分层 / 模块地图 / 架构决策 / 前端页面 / 数据表）
 * /projects/:code/setup          本地启动（启动步骤 / 外部依赖 / 访问入口）
 * /projects/:code/ops            运维手册（?open=手册ID）
 */
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<ProjectList />} />
            <Route path="projects/:code" element={<ProjectOverview />} />
            <Route path="projects/:code/guide" element={<ProjectGuide />} />
            <Route path="projects/:code/glossary" element={<ProjectGlossary />} />
            <Route path="projects/:code/flows" element={<ProjectFlows />} />
            <Route path="projects/:code/interfaces" element={<ProjectInterfaces />} />
            <Route path="projects/:code/changes" element={<ProjectChanges />} />
            <Route path="projects/:code/architecture" element={<ProjectArchitecture />} />
            <Route path="projects/:code/setup" element={<ProjectSetup />} />
            <Route path="projects/:code/ops" element={<ProjectOps />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
