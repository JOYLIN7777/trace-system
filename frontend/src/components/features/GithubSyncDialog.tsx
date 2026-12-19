import { useEffect, useState } from 'react';
import { Github, RefreshCw, Save, Trash2, Loader2, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { isAdmin } from '@/lib/auth';
import { formatDateTime } from '@/lib/utils';
import {
  deleteGithubConfig, getGithubConfig, listGithubLogs, saveGithubConfig, syncProjectGithub,
  type GithubSyncConfig, type GithubSyncLog, type GithubSyncResult,
} from '@/lib/githubSync';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectCode: string;
  projectName: string;
  sourceUrl?: string;
}

/** 从项目来源地址推断 owner/repo，省去用户重复填写 */
function guessRepo(url?: string): string {
  if (!url) return '';
  const m = url.match(/github\.com\/([\w.-]+\/[\w.-]+)/i);
  if (m) return m[1].replace(/\.git$/, '');
  return '';
}

/** 已有项目的 GitHub 重新同步：配置 + 手动触发 + 轮询状态 + 同步历史 */
export function GithubSyncDialog({ open, onOpenChange, projectCode, projectName, sourceUrl }: Props) {
  const admin = isAdmin();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [token, setToken] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [config, setConfig] = useState<GithubSyncConfig | null>(null);
  const [logs, setLogs] = useState<GithubSyncLog[]>([]);
  const [result, setResult] = useState<GithubSyncResult | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setResult(null);
    setLoading(true);
    void (async () => {
      try {
        const [cfg, history] = await Promise.all([
          getGithubConfig(projectCode),
          listGithubLogs(projectCode, 10),
        ]);
        if (!alive) return;
        setConfig(cfg);
        setRepo(cfg?.repo ?? guessRepo(sourceUrl));
        setBranch(cfg?.branch ?? 'main');
        setEnabled(cfg?.enabled ?? true);
        setToken('');
        setLogs(history);
      } catch (e) {
        if (alive) toast.error((e as Error).message || '加载同步配置失败');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [open, projectCode, sourceUrl]);

  async function save() {
    if (!repo.trim()) {
      toast.error('请填写仓库地址，格式 owner/repo');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveGithubConfig(projectCode, {
        repo: repo.trim(),
        branch: branch.trim() || 'main',
        token: token.trim() || undefined,
        enabled,
      });
      setConfig(saved);
      setToken('');
      toast.success('同步配置已保存', {
        description: enabled ? '后端将每 2 分钟自动检查新提交' : '自动轮询已关闭，可随时手动同步',
      });
    } catch (e) {
      toast.error((e as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    try {
      await deleteGithubConfig(projectCode);
      setConfig(null);
      setToken('');
      toast.success('已删除同步配置，定时轮询不再检查该项目');
    } catch (e) {
      toast.error((e as Error).message || '删除失败');
    } finally {
      setSaving(false);
    }
  }

  async function sync() {
    setSyncing(true);
    setResult(null);
    try {
      const r = await syncProjectGithub(projectCode);
      setResult(r);
      const history = await listGithubLogs(projectCode, 10).catch(() => []);
      setLogs(history);
      setConfig(await getGithubConfig(projectCode).catch(() => config));
      toast.success(r.message, {
        description: r.newCommits > 0 ? `新增 ${r.newCommits} 条提交，档案与向量索引已更新` : '已是最新，没有新提交',
      });
    } catch (e) {
      toast.error((e as Error).message || '同步失败');
      const [cfg, history] = await Promise.all([
        getGithubConfig(projectCode).catch(() => null),
        listGithubLogs(projectCode, 10).catch(() => []),
      ]);
      if (cfg) setConfig(cfg);
      setLogs(history);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Github className="h-4 w-4" /> GitHub 重新同步 · {projectName}
          </DialogTitle>
          <DialogDescription>
            按提交哈希增量拉取新提交，追加到该项目变更记录并重建向量索引；已同步过的提交不会重复登记。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">仓库配置</h3>
              {config?.lastSyncStatus && (
                <Badge
                  variant={
                    config.lastSyncStatus === 'SUCCESS'
                      ? 'success'
                      : config.lastSyncStatus === 'LIMITED'
                        ? 'warning'
                        : 'destructive'
                  }
                  className="text-[10px]"
                >
                  {config.lastSyncStatus === 'SUCCESS'
                    ? '上次成功'
                    : config.lastSyncStatus === 'LIMITED'
                      ? '限流等待中'
                      : '上次失败'}
                </Badge>
              )}
            </div>
            {loading ? (
              <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在读取配置…
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium">仓库 <span className="font-normal text-muted-foreground">owner/repo</span></span>
                    <Input value={repo} onChange={(e) => setRepo(e.target.value)} disabled={!admin || saving} placeholder="owner/repo" />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium">分支</span>
                    <Input value={branch} onChange={(e) => setBranch(e.target.value)} disabled={!admin || saving} placeholder="main" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="mb-1 block font-medium">
                    GitHub Token
                    <span className="ml-1 font-normal text-muted-foreground">
                      {config?.hasToken ? `已配置 ${config.tokenMasked}，留空表示不修改；公开仓库可留空` : '选填；私有仓库或触发限流时填写，加密存库'}
                    </span>
                  </span>
                  <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} disabled={!admin || saving} placeholder="ghp_…" />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    disabled={!admin || saving}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span>启用后端定时轮询（每 2 分钟检查一次新提交）</span>
                </label>
                {config?.lastSyncMessage && (
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {config.lastSyncStatus === 'SUCCESS'
                      ? <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      : config.lastSyncStatus === 'LIMITED'
                        ? <Clock className="h-3 w-3 text-warning" />
                        : <AlertCircle className="h-3 w-3 text-destructive" />}
                    最近同步：{config.lastSyncMessage}
                    {config.lastSyncAt ? ` · ${formatDateTime(new Date(config.lastSyncAt))}` : ''}
                  </p>
                )}
                {!admin && (
                  <p className="text-[11px] text-muted-foreground">只有管理员可以修改或删除同步配置；同步操作所有登录用户都可执行。</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {admin && (
                    <>
                      <Button size="sm" onClick={() => void save()} disabled={saving || syncing}>
                        <Save className="mr-1 h-3.5 w-3.5" /> 保存配置
                      </Button>
                      {config && (
                        <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={saving || syncing}>
                          <Trash2 className="mr-1 h-3.5 w-3.5" /> 删除配置
                        </Button>
                      )}
                    </>
                  )}
                  <Button size="sm" variant="outline" onClick={() => void sync()} disabled={syncing || !config}>
                    {syncing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
                    {syncing ? '正在同步…' : '立即重新同步'}
                  </Button>
                  {!config && <span className="text-[11px] text-muted-foreground">先保存配置，再手动同步或等待定时轮询</span>}
                </div>
              </>
            )}
          </section>

          {result && (
            <section className="rounded-lg border bg-primary/[0.03] p-4">
              <h3 className="text-sm font-semibold">本次同步结果</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {result.message} · 项目现有 {result.totalChanges} 条变更记录
              </p>
              {result.added.length > 0 && (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[11px]">
                  {result.added.map((c) => (
                    <li key={c.changeNo} className="flex gap-2">
                      <span className="shrink-0 font-mono text-primary">{c.changeNo}</span>
                      <span className="truncate">{c.summary}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="rounded-lg border p-4">
            <h3 className="mb-2 text-sm font-semibold">同步历史</h3>
            {logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">暂无同步记录</p>
            ) : (
              <ul className="max-h-48 space-y-1.5 overflow-y-auto text-[11px]">
                {logs.map((l, i) => (
                  <li key={`${l.createTime}-${i}`} className="flex items-start gap-2">
                    <span className={l.status === 'SUCCESS' ? 'text-emerald-600' : l.status === 'LIMITED' ? 'text-warning' : 'text-destructive'}>
                      ●
                    </span>
                    <span className="w-32 shrink-0 text-muted-foreground">{formatDateTime(new Date(l.createTime))}</span>
                    <span className="w-12 shrink-0">{l.triggerType === 'POLL' ? '定时' : '手动'}</span>
                    <span className="min-w-0 flex-1 truncate">{l.message}{l.newCommits > 0 ? `（${l.newCommits} 条）` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
