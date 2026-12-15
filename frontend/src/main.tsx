import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { hydrateFromServer } from './lib/sync';
import { getToken } from './lib/auth';

/** 已登录时先从后端拉取已同步的项目/档案/模型配置/对话（后端不可用时自动降级为纯本地），再渲染页面 */
async function boot() {
  if (getToken()) {
    try {
      await hydrateFromServer();
    } catch {
      // 同步失败不阻塞页面
    }
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void boot();
