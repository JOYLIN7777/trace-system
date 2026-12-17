/**
 * 智能体会话与消息服务端接口：
 * 会话与消息持久化在数据库（agent_chat_session / agent_chat_message），
 * 按「登录用户 + 项目编码」隔离，服务端为唯一数据源。
 */
import { agentFetch } from '@/lib/agentApi';

export interface AgentChatSession {
  id: number;
  projectCode: string;
  title: string;
  createTime?: string;
  updateTime?: string;
}

export interface AgentChatMessageRecord {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  steps?: Array<Record<string, unknown>> | null;
  links?: Array<Record<string, unknown>> | null;
  citations?: Array<Record<string, unknown>> | null;
  suggestions?: string[] | null;
  usage?: Record<string, unknown> | null;
  error?: string | null;
  createdAt?: number;
}

export interface AgentMessageSaveReq {
  role: 'user' | 'assistant';
  content: string;
  steps?: unknown;
  links?: unknown;
  citations?: unknown;
  suggestions?: string[];
  usage?: Record<string, unknown>;
  error?: string;
}

/** 当前用户在某项目下的会话列表（最近更新在前） */
export async function listAgentSessions(projectCode: string): Promise<AgentChatSession[]> {
  const qs = `?projectCode=${encodeURIComponent(projectCode || '')}`;
  const list = await agentFetch<AgentChatSession[]>(`/api/v1/agent/sessions${qs}`);
  return Array.isArray(list) ? list : [];
}

/** 新建会话 */
export async function createAgentSession(projectCode: string, title: string): Promise<AgentChatSession> {
  return agentFetch<AgentChatSession>('/api/v1/agent/sessions', {
    method: 'POST',
    body: JSON.stringify({ projectCode: projectCode || '', title }),
  });
}

/** 重命名会话 */
export async function renameAgentSession(id: number, title: string): Promise<AgentChatSession> {
  return agentFetch<AgentChatSession>(`/api/v1/agent/sessions/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ title }),
  });
}

/** 删除会话及其消息 */
export async function deleteAgentSession(id: number): Promise<void> {
  await agentFetch<void>(`/api/v1/agent/sessions/${id}`, { method: 'DELETE' });
}

/** 删除当前用户在某项目下的全部会话（删除项目时清理） */
export async function deleteAgentSessionsByProject(projectCode: string): Promise<void> {
  const qs = `?projectCode=${encodeURIComponent(projectCode || '')}`;
  await agentFetch<void>(`/api/v1/agent/sessions${qs}`, { method: 'DELETE' });
}

/** 会话消息列表 */
export async function listAgentMessages(sessionId: number): Promise<AgentChatMessageRecord[]> {
  const list = await agentFetch<AgentChatMessageRecord[]>(`/api/v1/agent/sessions/${sessionId}/messages`);
  return Array.isArray(list) ? list : [];
}

/** 保存一条消息 */
export async function saveAgentMessage(sessionId: number, req: AgentMessageSaveReq): Promise<AgentChatMessageRecord> {
  return agentFetch<AgentChatMessageRecord>(`/api/v1/agent/sessions/${sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify(req),
  });
}
