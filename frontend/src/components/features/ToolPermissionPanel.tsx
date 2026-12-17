import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, Loader2, RefreshCw, Save, ShieldCheck, TriangleAlert, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  fetchToolPermissionMatrix,
  type AgentToolPermissionInfo,
} from '@/lib/agentApi';
import { updateToolPermissions } from '@/lib/toolPermissions';
import { cn } from '@/lib/utils';

interface PermRow {
  name: string;
  label: string;
  write: boolean;
  user: boolean;
  admin: boolean;
}

function toRows(list: AgentToolPermissionInfo[]): PermRow[] {
  return list
    .filter((r) => r && r.name)
    .map((r) => ({
      name: r.name,
      label: r.label || r.name,
      write: !!r.write,
      user: typeof r.user === 'boolean' ? r.user : Array.isArray(r.roles) && r.roles.includes('user'),
      admin: typeof r.admin === 'boolean' ? r.admin : Array.isArray(r.roles) && r.roles.includes('admin'),
    }));
}

function ToggleCell({
  checked,
  disabled,
  onChange,
  title,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  title: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-6 w-11 items-center rounded-full border px-0.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'border-primary bg-primary' : 'border-input bg-muted',
      )}
    >
      <span
        className={cn(
          'flex h-4.5 w-4.5 items-center justify-center rounded-full bg-card shadow-sm transition-transform',
          checked ? 'translate-x-5 text-primary' : 'translate-x-0 text-muted-foreground',
        )}
        style={{ height: 18, width: 18 }}
      >
        {checked && <Check className="h-3 w-3" />}
      </span>
    </button>
  );
}

/**
 * 工具权限矩阵（管理员）：
 * 角色 × 工具是否允许调用，统一由服务端数据库 role_tool_permission 驱动；
 * 保存后前端过滤与后端兜底过滤立即使用新矩阵。
 */
export function ToolPermissionPanel() {
  const [rows, setRows] = useState<PermRow[]>([]);
  const [savedRows, setSavedRows] = useState<PermRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchToolPermissionMatrix();
      const next = toRows(list);
      setRows(next);
      setSavedRows(next);
    } catch (e) {
      setError((e as Error).message || '加载权限矩阵失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => JSON.stringify(rows) !== JSON.stringify(savedRows), [rows, savedRows]);

  function patch(name: string, key: 'user' | 'admin', value: boolean) {
    setRows((prev) => prev.map((r) => (r.name === name ? { ...r, [key]: value } : r)));
  }

  function setColumn(key: 'user' | 'admin', value: boolean) {
    setRows((prev) => prev.map((r) => ({ ...r, [key]: value })));
  }

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const list = await updateToolPermissions(rows.map((r) => ({ name: r.name, user: r.user, admin: r.admin })));
      const next = toRows(list);
      setRows(next);
      setSavedRows(next);
      toast.success('工具权限已保存，立即对所有用户生效');
    } catch (e) {
      toast.error(`保存失败：${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  const userCount = rows.filter((r) => r.user).length;
  const adminCount = rows.filter((r) => r.admin).length;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
        <span>
          智能体工具权限统一在此维护：按角色控制每个工具能否被调用，保存在服务端数据库，所有端口与用户共用同一份。
          保存后立即生效——前端只把有权限的工具发给模型，后端转发上游前再按同一矩阵兜底过滤，未知工具一律拒绝。
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
            <Users className="h-3.5 w-3.5" /> 权限矩阵（{rows.length} 个工具）
            <span className="ml-1 font-normal">普通用户可用 {userCount} 项 · 管理员可用 {adminCount} 项</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void load()}
              disabled={loading || saving}
              className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} /> 重新加载
            </button>
          </div>
        </div>

        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> 加载中…
          </div>
        ) : error && rows.length === 0 ? (
          <div className="flex items-center justify-between gap-2 px-4 py-6 text-xs text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" className="h-7" onClick={() => void load()}>重试</Button>
          </div>
        ) : (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b bg-muted/10 text-[11px] text-muted-foreground">
                <th className="px-4 py-2 text-left font-medium">工具</th>
                <th className="w-28 px-3 py-2 text-center font-medium">
                  <button
                    type="button"
                    onClick={() => setColumn('user', userCount < rows.length)}
                    title={userCount < rows.length ? '全部允许普通用户' : '全部禁止普通用户'}
                    className="hover:text-foreground hover:underline"
                  >
                    普通用户
                  </button>
                </th>
                <th className="w-28 px-3 py-2 text-center font-medium">
                  <button
                    type="button"
                    onClick={() => setColumn('admin', adminCount < rows.length)}
                    title={adminCount < rows.length ? '全部允许管理员' : '全部禁止管理员'}
                    className="hover:text-foreground hover:underline"
                  >
                    管理员
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.name} className={cn(!r.user && !r.admin && 'bg-muted/20')}>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{r.label}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{r.name}</span>
                      {r.write && (
                        <Badge variant="outline" className="border-warning/40 px-1.5 py-0 text-[10px] text-warning">
                          <TriangleAlert className="mr-0.5 h-2.5 w-2.5" /> 写入类
                        </Badge>
                      )}
                      {!r.user && !r.admin && <span className="text-[10px] text-muted-foreground">已对全部角色禁用</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <ToggleCell
                      checked={r.user}
                      disabled={saving}
                      onChange={(v) => patch(r.name, 'user', v)}
                      title={`${r.label}：${r.user ? '普通用户可用' : '普通用户不可用'}`}
                    />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <ToggleCell
                      checked={r.admin}
                      disabled={saving}
                      onChange={(v) => patch(r.name, 'admin', v)}
                      title={`${r.label}：${r.admin ? '管理员可用' : '管理员不可用'}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] leading-5 text-muted-foreground">
          写入类工具（如「写入项目档案」）执行时仍会弹出二次确认；关闭某角色后，该角色的助手将不再看到对应工具。
        </span>
        <div className="flex items-center gap-2">
          {dirty && (
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              disabled={saving}
              onClick={() => setRows(savedRows)}
            >
              放弃修改
            </Button>
          )}
          <Button size="sm" className="h-8 gap-1.5" disabled={saving || !dirty || rows.length === 0} onClick={() => void save()}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} 保存权限
          </Button>
        </div>
      </div>
    </div>
  );
}
