import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, KeyRound, Users, ServerCog, UserCircle2, Bot, BarChart3 } from 'lucide-react';
import { getStoredUser, logout } from '@/lib/auth';
import { MaintenanceDialog, type MaintenanceTab } from '@/components/features/MaintenanceDialog';
import { cn } from '@/lib/utils';

/**
 * 顶栏用户菜单：当前账号、修改密码、用户管理（管理员）、系统维护（管理员含智能体设置）、退出登录。
 * 下拉面板用 Portal 挂到 body + fixed 定位，避免被顶栏 backdrop-blur 的层叠上下文或主内容区遮挡/裁切。
 */
export function UserMenu() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => getStoredUser());
  const [open, setOpen] = useState(false);
  const [maintOpen, setMaintOpen] = useState(false);
  const [maintTab, setMaintTab] = useState<MaintenanceTab>('account');
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 });

  useEffect(() => {
    setUser(getStoredUser());
  }, [maintOpen]);

  // 计算下拉位置（fixed，右对齐按钮右侧），滚动/缩放时跟随
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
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

  // 兼容历史缓存里 displayName 被存成字符串 "null" 的情况
  const cleanName = (v: unknown): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined' ? s : '';
  };
  const name = cleanName(user?.displayName) || cleanName(user?.username) || '未登录';
  const initial = name.slice(0, 1).toUpperCase();
  const isAdmin = user?.role === 'admin';

  return (
    <div className="relative">
      <button
        ref={btnRef}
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

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: pos.top, right: pos.right, zIndex: 200 }}
            className="w-56 overflow-hidden rounded-xl border bg-card p-1.5 shadow-popover"
          >
            <div className="border-b px-2.5 py-2">
              <div className="flex items-center gap-2">
                <UserCircle2 className="h-4 w-4 text-primary" />
                <span className="truncate text-[13px] font-semibold">{name}</span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="font-mono">@{user?.username}</span>
                <span>·</span>
                <span>{isAdmin ? '管理员' : '普通用户'}</span>
              </div>
            </div>
            <div className="py-1">
              <button
                onClick={() => openMaint('account')}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
              >
                <KeyRound className="h-3.5 w-3.5 text-muted-foreground" /> 修改密码
              </button>
              {isAdmin && (
                <>
                  <button
                    onClick={() => openMaint('users')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
                  >
                    <Users className="h-3.5 w-3.5 text-muted-foreground" /> 用户管理
                  </button>
                  <button
                    onClick={() => openMaint('agent')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
                  >
                    <Bot className="h-3.5 w-3.5 text-muted-foreground" /> 智能体设置
                  </button>
                  <button
                    onClick={() => openMaint('usage')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
                  >
                    <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" /> 用量统计
                  </button>
                  <button
                    onClick={() => openMaint('system')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted"
                  >
                    <ServerCog className="h-3.5 w-3.5 text-muted-foreground" /> 系统维护
                  </button>
                </>
              )}
            </div>
            <div className="border-t pt-1">
              <button
                onClick={() => void doLogout()}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-destructive transition-colors hover:bg-destructive/5"
              >
                <LogOut className="h-3.5 w-3.5" /> 退出登录
              </button>
            </div>
          </div>,
          document.body,
        )}

      <MaintenanceDialog open={maintOpen} onOpenChange={setMaintOpen} initialTab={maintTab} />
    </div>
  );
}
