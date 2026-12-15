import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers3, Lock, User, Loader2, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { login } from '@/lib/auth';
import { hydrateFromServer } from '@/lib/sync';
import { invalidateKnowledgeIndex } from '@/lib/knowledge';

/** 登录页：未登录时所有页面都会跳转到这里 */
export default function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = '登录 · 全链路追溯';
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    const u = username.trim();
    if (!u || !password) {
      setError('请输入用户名和密码');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await login(u, password);
      // 登录后立即从服务端拉取已同步的项目/档案/模型配置/对话
      try {
        await hydrateFromServer();
        invalidateKnowledgeIndex();
      } catch {
        // 同步失败不影响登录
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError((err as Error).message || '登录失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/[0.07] via-background to-background px-4 py-10">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border bg-card shadow-popover md:grid-cols-[1.05fr_1fr]">
        {/* 左侧品牌区 */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-primary to-primary/75 p-8 text-primary-foreground md:flex">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
          <div className="relative">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                <Layers3 className="h-5 w-5" />
              </div>
              <span className="text-[17px] font-bold tracking-tight">全链路追溯</span>
            </div>
            <h1 className="mt-10 text-[26px] font-bold leading-snug tracking-tight">
              代码与业务全记录，
              <br />
              接手就能快速上手。
            </h1>
            <p className="mt-4 max-w-xs text-[13px] leading-6 text-primary-foreground/80">
              项目档案、接口档案、变更记录、业务链路、系统架构与运维手册，配合知识助手与向量检索，把项目全周期的来龙去脉讲清楚。
            </p>
          </div>
          <div className="relative space-y-2.5 text-[12px] text-primary-foreground/85">
            <div className="flex items-center gap-2"><ShieldCheck className="h-3.5 w-3.5" /> 登录后按账号同步项目、档案与模型配置</div>
            <div className="flex items-center gap-2"><ShieldCheck className="h-3.5 w-3.5" /> 管理员可在「系统维护」里维护账号与权限</div>
          </div>
        </div>

        {/* 右侧表单区 */}
        <div className="p-7 sm:p-9">
          <div className="mb-6 md:hidden">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Layers3 className="h-4 w-4" />
              </div>
              <span className="text-[15px] font-bold">全链路追溯</span>
            </div>
          </div>
          <h2 className="text-[20px] font-bold tracking-tight">登录系统</h2>
          <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
            使用账号密码登录；首次部署默认管理员为 <span className="font-mono text-foreground">admin</span>，登录后请到「系统维护」修改密码。
          </p>

          <form className="mt-6 space-y-4" onSubmit={submit}>
            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-foreground" htmlFor="login-username">用户名</label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入用户名"
                  autoComplete="username"
                  autoFocus
                  className="h-10 pl-9 text-[13px]"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-foreground" htmlFor="login-password">密码</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  autoComplete="current-password"
                  className="h-10 pl-9 text-[13px]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] leading-5 text-destructive">
                {error}
              </div>
            )}

            <Button type="submit" disabled={loading} className="h-10 w-full gap-2 text-[14px]">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {loading ? '正在登录…' : '登录'}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <div className="mt-6 rounded-lg border border-dashed bg-muted/30 px-3.5 py-3 text-[11px] leading-5 text-muted-foreground">
            首次部署默认管理员账号：<span className="font-mono text-foreground">admin / admin123</span>（可通过环境变量
            <span className="font-mono text-foreground"> AUTH_DEFAULT_ADMIN_PASSWORD </span>修改初始密码）。
            普通账号由管理员在「系统维护 → 用户管理」中创建。
          </div>
        </div>
      </div>
    </div>
  );
}
