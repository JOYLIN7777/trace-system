import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, KeyRound, Users, ServerCog, UserCircle2 } from 'lucide-react';
import { getStoredUser, logout } from '@/lib/auth';
import { MaintenanceDialog, type MaintenanceTab } from '@/components/features/MaintenanceDialog';
import { cn } from '@/lib/utils';

/** 顶栏用户菜单：当前账号、修改密码、系统维护（管理员含用户管理）、退出登录 */
export function UserMenu() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => getStoredUser());
  const [open, setOpen] = useState(false);
  const [maintOpen, setMaintOpen] = useState(false);
  const [maintTab, setMaintTab] = useState<MaintenanceTab>('account');
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUser(getStoredUser());
  }, [maintOpen]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function openMaint(tab: MaintenanceTab) {
    setMaintTab(tab);
    setMaintOpen(true);
    setOpen(false);
  }

  async function doLogout() {
    setOpen(false);
    await logout();
    navigate('/login', { replace: true });
  }

  const name = user?.displayName || user?.username || '未登录';
  const initial = name.slice(0, 1).toUpperCase();

  return (
    <div ref={boxRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-full border bg-card pl-1.5 pr-2.5 text-[12px] shadow-soft transition-colors hover:border-primary/40"
        title="账号与系统维护"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
          {initial}
        </span>
        <span className="hidden max-w-[90px] truncate font-medium sm:inline">{name}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-[80] mt-2 w-56 overflow-hidden rounded-xl border bg-card p-1.5 shadow-popover">
          <div className="border-b px-2.5 py-2">
            <div className="flex items-center gap-2">
              <UserCircle2 className="h-4 w-4 text-primary" />
              <span className="truncate text-[13px] font-semibold">{name}</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="font-mono">@{user?.username}</span>
              <span>·</span>
              <span>{user?.role === 'admin' ? '管理员' : '普通用户'}</span>
            </div>
          </div>
          <div className="py-1">
            <button
              onClick={() => openMaint('account')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
            >
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" /> 修改密码
            </button>
            {user?.role === 'admin' && (
              <button
                onClick={() => openMaint('users')}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
              >
                <Users className="h-3.5 w-3.5 text-muted-foreground" /> 用户管理
              </button>
            )}
            <button
              onClick={() => openMaint('system')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
            >
              <ServerCog className="h-3.5 w-3.5 text-muted-foreground" /> 系统维护
            </button>
          </div>
          <div className="border-t pt-1">
            <button
              onClick={() => void doLogout()}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-destructive transition-colors hover:bg-destructive/5"
            >
              <LogOut className="h-3.5 w-3.5" /> 退出登录
            </button>
          </div>
        </div>
      )}

      <MaintenanceDialog open={maintOpen} onOpenChange={setMaintOpen} initialTab={maintTab} />
    </div>
  );
}
