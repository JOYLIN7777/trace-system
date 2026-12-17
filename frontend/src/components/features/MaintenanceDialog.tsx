import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  KeyRound, Users, ServerCog, Loader2, Plus, Trash2, RefreshCw, ShieldCheck,
  Database, RotateCcw, Save, UserCog, CheckCircle2, AlertTriangle, Bot, BarChart3,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  getStoredUser, fetchMe, changePassword, listUsers, createUser, updateUser, deleteUser,
  type AuthUser,
} from '@/lib/auth';
import { getSyncState, hydrateFromServer } from '@/lib/sync';
import { ragStats, syncAllRag, describeEmbeddingSource, type RagStats } from '@/lib/rag';
import { loadAgentConfig } from '@/lib/agent';
import { AgentSettingsForm } from '@/components/features/AgentSettingsDialog';
import { AgentUsagePanel } from '@/components/features/AgentUsagePanel';
import { ToolPermissionPanel } from '@/components/features/ToolPermissionPanel';
import { cn } from '@/lib/utils';

export type MaintenanceTab = 'account' | 'users' | 'agent' | 'perms' | 'usage' | 'system';

/** 系统维护与账号设置：修改密码、用户管理（管理员）、智能体设置（管理员）、权限管理（管理员）、用量统计（管理员）、系统状态（管理员） */
export function MaintenanceDialog({
  open,
  onOpenChange,
  initialTab = 'account',
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialTab?: MaintenanceTab;
}) {
  const [tab, setTab] = useState<MaintenanceTab>(initialTab);
  const [me, setMe] = useState<AuthUser | null>(() => getStoredUser());

  // 修改密码
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // 用户管理
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserPwd, setNewUserPwd] = useState('');
  const [newRole, setNewRole] = useState<'user' | 'admin'>('user');
  const [creating, setCreating] = useState(false);
  const [rowBusy, setRowBusy] = useState<number | null>(null);
  const [resetFor, setResetFor] = useState<number | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [deleteFor, setDeleteFor] = useState<number | null>(null);

  // 系统状态
  const [stats, setStats] = useState<RagStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  const isAdmin = me?.role === 'admin';

  // 非管理员不能停留在管理员页签（用户管理/智能体设置/系统状态）
  useEffect(() => {
    if (open && !isAdmin && tab !== 'account') setTab('account');
  }, [open, isAdmin, tab]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setOldPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setResetFor(null);
    setDeleteFor(null);
    setMe(getStoredUser());
    void fetchMe().then(setMe).catch(() => {});
  }, [open, initialTab]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      setUsers(await listUsers());
    } catch (e) {
      toast.error(`加载用户失败：${(e as Error).message}`);
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      setStats(await ragStats());
    } catch {
      setStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (tab === 'users' && isAdmin) void loadUsers();
    if (tab === 'system') void loadStats();
  }, [open, tab, isAdmin, loadUsers, loadStats]);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (pwdBusy) return;
    if (!oldPwd || !newPwd) {
      toast.error('请填写原密码与新密码');
      return;
    }
    if (newPwd.length < 6) {
      toast.error('新密码至少 6 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setPwdBusy(true);
    try {
      await changePassword(oldPwd, newPwd);
      toast.success('密码已修改，下次登录请使用新密码');
      setOldPwd('');
      setNewPwd('');
      setConfirmPwd('');
    } catch (e) {
      toast.error((e as Error).message || '修改密码失败');
    } finally {
      setPwdBusy(false);
    }
  }

  async function submitCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    const username = newUsername.trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(username)) {
      toast.error('用户名只能包含字母、数字、下划线、短横线，长度 2~32 位');
      return;
    }
    if (newUserPwd.length < 6) {
      toast.error('初始密码至少 6 位');
      return;
    }
    setCreating(true);
    try {
      await createUser({
        username,
        password: newUserPwd,
        displayName: newDisplayName.trim() || username,
        role: newRole,
        status: '启用',
      });
      toast.success(`已创建用户：${username}`);
      setNewUsername('');
      setNewDisplayName('');
      setNewUserPwd('');
      setNewRole('user');
      await loadUsers();
    } catch (err) {
      toast.error((err as Error).message || '创建用户失败');
    } finally {
      setCreating(false);
    }
  }

  async function patchUser(u: AuthUser, patch: { displayName?: string; role?: 'admin' | 'user'; status?: '启用' | '停用'; password?: string }) {
    setRowBusy(u.id);
    try {
      await updateUser(u.id, patch);
      toast.success(`已更新用户：${u.username}`);
      setResetFor(null);
      setResetPwd('');
      await loadUsers();
    } catch (err) {
      toast.error((err as Error).message || '更新用户失败');
    } finally {
      setRowBusy(null);
    }
  }

  async function removeUser(u: AuthUser) {
    setRowBusy(u.id);
    try {
      await deleteUser(u.id);
      toast.success(`已删除用户：${u.username}`);
      setDeleteFor(null);
      await loadUsers();
    } catch (err) {
      toast.error((err as Error).message || '删除用户失败');
    } finally {
      setRowBusy(null);
    }
  }

  async function runSyncAll() {
    setSyncingAll(true);
    setSyncProgress('准备同步…');
    try {
      const r = await syncAllRag((done, total, name, detail) =>
        setSyncProgress(detail ? `正在同步 ${done + 1}/${total}：${name} · ${detail}` : `正在同步 ${done + 1}/${total}：${name}`));
      toast.success(`向量索引同步完成：${r.projects} 个项目 / ${r.chunks} 个分块`, {
        description: r.failed.length > 0 ? `${r.failed.length} 个项目失败（可能未配置 Embedding 或后端不可用）` : '全部成功',
      });
      await loadStats();
    } catch (e) {
      toast.error(`同步失败：${(e as Error).message}`);
    } finally {
      setSyncingAll(false);
      setSyncProgress('');
    }
  }

  async function runPullSync() {
    setSyncBusy(true);
    try {
      await hydrateFromServer();
      toast.success(getSyncState() === 'online' ? '已与服务端同步数据' : '后端不可用，当前为本地模式');
    } finally {
      setSyncBusy(false);
    }
  }

  const embeddingInfo = describeEmbeddingSource();
  const syncState = getSyncState();

  const tabs: Array<{ key: MaintenanceTab; label: string; icon: typeof KeyRound; hidden?: boolean }> = [
    { key: 'account', label: '账号安全', icon: KeyRound },
    { key: 'users', label: '用户管理', icon: Users, hidden: !isAdmin },
    { key: 'agent', label: '智能体设置', icon: Bot, hidden: !isAdmin },
    { key: 'perms', label: '权限管理', icon: ShieldCheck, hidden: !isAdmin },
    { key: 'usage', label: '用量统计', icon: BarChart3, hidden: !isAdmin },
    { key: 'system', label: '系统状态', icon: ServerCog, hidden: !isAdmin },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        {/* 标题栏固定不动，仅下方内容区滚动 */}
        <DialogHeader className="shrink-0 border-b bg-card px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <UserCog className="h-4 w-4 text-primary" /> 系统维护
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            管理登录账号、修改密码，查看数据同步与向量库状态。当前登录：{me?.displayName || me?.username || '—'}
            {me && (
              <Badge variant={isAdmin ? 'default' : 'secondary'} className="ml-2 px-1.5 py-0 text-[10px]">
                {isAdmin ? '管理员' : '普通用户'}
              </Badge>
            )}
          </DialogDescription>
        </DialogHeader>

        {/* 页签固定在标题栏下方，不随内容滚动 */}
        <div className="flex shrink-0 gap-1 border-b bg-card px-6 py-3">
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-lg bg-muted p-1">
            {tabs.filter((t) => !t.hidden).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-2 text-[12px] font-medium transition-colors',
                    tab === t.key ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6 pt-4">
          {/* 账号安全 */}
          {tab === 'account' && (
            <div className="space-y-5">
              <div className="grid gap-3 rounded-xl border bg-muted/20 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-muted-foreground">用户名</div>
                  <div className="mt-1 font-mono text-[13px] font-medium">{me?.username ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">显示名称</div>
                  <div className="mt-1 text-[13px] font-medium">{me?.displayName ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[11px] text-muted-foreground">角色</div>
                  <div className="mt-1 text-[13px] font-medium">{isAdmin ? '管理员（可维护用户与系统设置）' : '普通用户'}</div>
                </div>
              </div>

              <form onSubmit={submitPassword} className="space-y-4 rounded-xl border p-4">
                <div className="flex items-center gap-2 text-[14px] font-semibold">
                  <KeyRound className="h-4 w-4 text-primary" /> 修改登录密码
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="pwd-old">原密码</label>
                    <Input id="pwd-old" type="password" value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} autoComplete="current-password" className="h-9 text-[13px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="pwd-new">新密码</label>
                    <Input id="pwd-new" type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} autoComplete="new-password" placeholder="至少 6 位" className="h-9 text-[13px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="pwd-confirm">确认新密码</label>
                    <Input id="pwd-confirm" type="password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} autoComplete="new-password" className="h-9 text-[13px]" />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] leading-5 text-muted-foreground">修改后请使用新密码重新登录（当前登录态保持有效）。</span>
                  <Button type="submit" size="sm" disabled={pwdBusy} className="shrink-0 gap-1.5">
                    {pwdBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} 保存新密码
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* 用户管理 */}
          {tab === 'users' && isAdmin && (
            <div className="space-y-5">
              <form onSubmit={submitCreateUser} className="space-y-3 rounded-xl border bg-muted/20 p-4">
                <div className="flex items-center gap-2 text-[14px] font-semibold">
                  <Plus className="h-4 w-4 text-primary" /> 新增用户
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="nu-name">用户名</label>
                    <Input id="nu-name" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="字母/数字/_/-，2~32位" className="h-9 text-[13px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="nu-display">显示名称</label>
                    <Input id="nu-display" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} placeholder="如 张三" className="h-9 text-[13px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="nu-pwd">初始密码</label>
                    <Input id="nu-pwd" type="password" value={newUserPwd} onChange={(e) => setNewUserPwd(e.target.value)} autoComplete="new-password" placeholder="至少 6 位" className="h-9 text-[13px]" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[12px] text-muted-foreground" htmlFor="nu-role">角色</label>
                    <select
                      id="nu-role"
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as 'user' | 'admin')}
                      className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-[13px] shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="user">普通用户（使用业务功能）</option>
                      <option value="admin">管理员（可维护用户与系统设置）</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={creating} className="gap-1.5">
                    {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} 创建用户
                  </Button>
                </div>
              </form>

              <div className="overflow-hidden rounded-xl border">
                <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5">
                  <span className="text-[12px] font-medium text-muted-foreground">全部账号（{users.length}）</span>
                  <button onClick={() => void loadUsers()} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                    <RefreshCw className={cn('h-3 w-3', usersLoading && 'animate-spin')} /> 刷新
                  </button>
                </div>
                {usersLoading && users.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> 加载中…
                  </div>
                ) : (
                  <ul className="divide-y">
                    {users.map((u) => {
                      const isSelf = u.id === me?.id;
                      return (
                        <li key={u.id} className="space-y-2.5 px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[12px] font-bold text-primary">
                              {(u.displayName || u.username).slice(0, 1)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-semibold">{u.displayName || u.username}</span>
                                <span className="font-mono text-[11px] text-muted-foreground">@{u.username}</span>
                                {isSelf && <Badge variant="outline" className="px-1.5 py-0 text-[10px]">当前登录</Badge>}
                                <Badge variant={u.role === 'admin' ? 'default' : 'secondary'} className="px-1.5 py-0 text-[10px]">
                                  {u.role === 'admin' ? '管理员' : '普通用户'}
                                </Badge>
                                <Badge variant={u.status === '启用' ? 'success' : 'destructive'} className="px-1.5 py-0 text-[10px]">
                                  {u.status}
                                </Badge>
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">创建于 {u.createTime ?? '—'}</div>
                            </div>

                            <div className="ml-auto flex flex-wrap items-center gap-1.5">
                              <select
                                value={u.role}
                                disabled={rowBusy === u.id}
                                onChange={(e) => void patchUser(u, { role: e.target.value as 'admin' | 'user' })}
                                className="h-7 rounded-md border border-input bg-card px-2 text-[11px]"
                                title="修改角色"
                              >
                                <option value="user">普通用户</option>
                                <option value="admin">管理员</option>
                              </select>
                              <button
                                disabled={rowBusy === u.id}
                                onClick={() => void patchUser(u, { status: u.status === '启用' ? '停用' : '启用' })}
                                className={cn(
                                  'h-7 rounded-md border px-2 text-[11px] transition-colors',
                                  u.status === '启用'
                                    ? 'border-destructive/30 text-destructive hover:bg-destructive/5'
                                    : 'border-success/40 text-success hover:bg-success/5',
                                )}
                                title={u.status === '启用' ? '停用账号' : '启用账号'}
                              >
                                {u.status === '启用' ? '停用' : '启用'}
                              </button>
                              <button
                                disabled={rowBusy === u.id}
                                onClick={() => {
                                  setResetFor(resetFor === u.id ? null : u.id);
                                  setResetPwd('');
                                  setDeleteFor(null);
                                }}
                                className="h-7 rounded-md border px-2 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                              >
                                重置密码
                              </button>
                              <button
                                disabled={rowBusy === u.id || isSelf}
                                onClick={() => {
                                  if (deleteFor === u.id) void removeUser(u);
                                  else {
                                    setDeleteFor(u.id);
                                    setResetFor(null);
                                  }
                                }}
                                title={isSelf ? '不能删除当前登录账号' : '删除用户'}
                                className={cn(
                                  'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                                  deleteFor === u.id
                                    ? 'border-destructive bg-destructive text-destructive-foreground'
                                    : 'text-muted-foreground hover:border-destructive/40 hover:text-destructive',
                                )}
                              >
                                <Trash2 className="h-3 w-3" /> {deleteFor === u.id ? '确认删除' : '删除'}
                              </button>
                            </div>
                          </div>

                          {resetFor === u.id && (
                            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                              <span className="text-[11px] text-muted-foreground">为 {u.username} 设置新密码：</span>
                              <Input
                                type="password"
                                value={resetPwd}
                                onChange={(e) => setResetPwd(e.target.value)}
                                placeholder="至少 6 位"
                                className="h-8 w-44 text-[12px]"
                              />
                              <Button
                                size="sm"
                                className="h-8"
                                disabled={rowBusy === u.id || resetPwd.length < 6}
                                onClick={() => void patchUser(u, { password: resetPwd })}
                              >
                                确认重置
                              </Button>
                              <button onClick={() => setResetFor(null)} className="text-[11px] text-muted-foreground hover:text-foreground">取消</button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <p className="text-[11px] leading-5 text-muted-foreground">
                说明：停用账号后该用户已签发的令牌立即失效；系统始终保留至少一个启用状态的管理员。
              </p>
            </div>
          )}

          {/* 智能体设置（仅管理员） */}
          {tab === 'agent' && isAdmin && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
                <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  模型配置（服务商、模型名称、API Key 加密保存）与向量检索（RAG）由管理员在此统一维护，保存在服务端数据库，所有登录用户共用；
                  普通用户无法修改，助手回答与语义检索直接使用这里的配置，已启用的模型可在助手头部切换。
                </span>
              </div>
              <AgentSettingsForm
                config={loadAgentConfig()}
                projectCode={null}
                saveLabel="保存并生效"
                onSaved={() => {
                  toast.success('智能体设置已保存，所有用户立即生效');
                }}
              />
            </div>
          )}

          {/* 权限管理（仅管理员） */}
          {tab === 'perms' && isAdmin && <ToolPermissionPanel />}

          {/* 用量统计（仅管理员） */}
          {tab === 'usage' && isAdmin && <AgentUsagePanel />}

          {/* 系统状态 */}
          {tab === 'system' && isAdmin && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border p-4">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <RotateCcw className="h-3.5 w-3.5 text-primary" /> 数据同步（服务端存储）
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-[12px]">
                    {syncState === 'online' ? (
                      <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> 已连接服务端数据库，项目/档案/配置/对话已持久化保存</>
                    ) : (
                      <><AlertTriangle className="h-3.5 w-3.5 text-warning" /> {syncState === 'offline' ? '服务端数据库暂不可用，当前写入本机缓存并自动重试' : '尚未同步'}</>
                    )}
                  </div>
                  <Button variant="outline" size="sm" className="mt-3 h-8 gap-1.5" disabled={syncBusy} onClick={() => void runPullSync()}>
                    {syncBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} 立即与服务端同步
                  </Button>
                </div>

                <div className="rounded-xl border p-4">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <Database className="h-3.5 w-3.5 text-primary" /> 向量检索（RAG）
                  </div>
                  <div className="mt-2 space-y-1 text-[12px] leading-5 text-muted-foreground">
                    <div>
                      Embedding：{embeddingInfo.configured ? <span className="text-foreground">{embeddingInfo.label}</span> : '未配置（请管理员在「智能体设置 → 向量检索」中填写）'}
                    </div>
                    <div>
                      向量库：{statsLoading ? '加载中…' : stats ? `${stats.total} 个分块，覆盖 ${stats.projects.length} 个项目` : '后端不可用'}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={statsLoading} onClick={() => void loadStats()}>
                      <RefreshCw className={cn('h-3.5 w-3.5', statsLoading && 'animate-spin')} /> 刷新统计
                    </Button>
                    <Button size="sm" className="h-8 gap-1.5" disabled={syncingAll} onClick={() => void runSyncAll()}>
                      {syncingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} 同步全部项目向量
                    </Button>
                  </div>
                  {syncProgress && <div className="mt-2 text-[11px] text-muted-foreground">{syncProgress}</div>}
                </div>
              </div>

              <div className="rounded-xl border border-dashed bg-muted/20 p-4 text-[11px] leading-5 text-muted-foreground">
                维护提示：
                <br />1. 项目、档案、模型配置与助手对话保存在服务端数据库（user_data_store 表），登录同一账号的不同端口/浏览器自动共享；本机浏览器仅作离线缓存，导入/创建项目时会立即写入数据库并提示结果；
                <br />2. 向量索引需要先在「智能体设置 → 向量检索」配置 Embedding 模型，再点「同步全部项目向量」；同步为增量模式，内容未变化的分块会复用已有向量；
                <br />3. 默认管理员账号 admin 的初始密码由部署时的环境变量 AUTH_DEFAULT_ADMIN_PASSWORD 决定（见 docker-compose.yml / 部署文档），请登录后尽快在「账号安全」中修改。
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
