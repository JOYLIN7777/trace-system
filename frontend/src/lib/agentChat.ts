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
  /** 分支会话：来源会话主键（普通会话为空） */
  parentSessionId?: number | null;
  /** 分支会话：从原会话哪条消息截断（空表示复制全部消息） */
  forkFromMessageId?: number | null;
  createTime?: string;
  updateTime?: string;
}

/** 消息附件（图片提问：压缩后的 data URL 或外链） */
export interface AgentMessageAttachment {
  url: string;
  name?: string;
  size?: number;
  type?: string;
}

export interface AgentChatMessageRecord {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  steps?: Array<Record<string, unknown>> | null;
  links?: Array<Record<string, unknown>> | null;
  citations?: Array<Record<string, unknown>> | null;
  /** 回答引用的源码出处（SourceCitation[]） */
  sourceRefs?: Array<Record<string, unknown>> | null;
  /** 用户消息附带的图片（AgentMessageAttachment[]） */
  attachments?: Array<Record<string, unknown>> | null;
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
  sourceRefs?: unknown;
  attachments?: unknown;
  suggestions?: string[];
  usage?: Record<string, unknown>;
  error?: string;
}

export interface AgentForkReq {
  /** 新会话标题（不传则「原标题（分支）」） */
  title?: string;
  /** 只复制 id <= 该值的消息（不传则复制全部消息） */
  upToMessageId?: number;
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

/** 会话分支（fork）：从原会话复制消息创建新会话（可只复制到某条消息之前） */
export async function forkAgentSession(id: number, opts: AgentForkReq = {}): Promise<AgentChatSession> {
  return agentFetch<AgentChatSession>(`/api/v1/agent/sessions/${id}/fork`, {
    method: 'POST',
    body: JSON.stringify(opts),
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
