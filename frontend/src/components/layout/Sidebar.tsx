import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ListOrdered, BookA, Workflow, Network, GitCommitHorizontal,
  Layers, Rocket, BookOpenText, Layers3, Code2,
  PanelLeftClose, PanelLeftOpen, FolderKanban, ChevronDown, Check, ScanSearch,
  type LucideIcon,
} from 'lucide-react';
import { useUIStore } from '@/stores/ui';
import { getProjectScope, listProjectSummaries } from '@/lib/project';
import { runInspection } from '@/lib/knowledge';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { cn } from '@/lib/utils';
import { isAdmin } from '@/lib/auth';

interface NavItem {
  /** 相对项目根路径的追加段，空串代表项目概览 */
  suffix: string;
  label: string;
  icon: LucideIcon;
  /** 右侧数量角标来源 */
  count?: 'interfaces' | 'changes' | 'runbooks' | 'glossary' | 'code' | 'inspect';
  /** 仅管理员可见 */
  adminOnly?: boolean;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: '开始',
    items: [
      { suffix: '', label: '项目概览', icon: LayoutDashboard },
      { suffix: '/guide', label: '8步导读', icon: ListOrdered },
      { suffix: '/glossary', label: '术语表', icon: BookA, count: 'glossary' },
    ],
  },
  {
    label: '业务',
    items: [
      { suffix: '/flows', label: '业务链路', icon: Workflow },
      { suffix: '/interfaces', label: '接口档案', icon: Network, count: 'interfaces' },
      { suffix: '/changes', label: '变更记录', icon: GitCommitHorizontal, count: 'changes' },
    ],
  },
  {
    label: '架构',
    items: [
      { suffix: '/architecture', label: '系统架构', icon: Layers },
      { suffix: '/code', label: '源码线索', icon: Code2, count: 'code' },
    ],
  },
  {
    label: '上手',
    items: [{ suffix: '/setup', label: '本地启动', icon: Rocket }],
  },
  {
    label: '运维',
    items: [
      { suffix: '/ops', label: '运维手册', icon: BookOpenText, count: 'runbooks' },
      { suffix: '/inspect', label: '档案巡检', icon: ScanSearch, count: 'inspect', adminOnly: true },
    ],
  },
];

/** 侧栏：项目内页面树（分组罗列全部主题，一次只进一个主题页）；项目列表页展示全部项目导航 */
export function Sidebar({ code }: { code: string | null }) {
  const navigate = useNavigate();
  const { sidebarCollapsed, toggleSidebar } = useUIStore();
  const [switching, setSwitching] = useState(false);
  const switchRef = useRef<HTMLDivElement>(null);
  const collapsed = sidebarCollapsed;

  // 项目切换浮层：点击外部 / Esc / 切换项目后关闭
  useEffect(() => {
    if (!switching) return;
    const onDown = (e: MouseEvent) => {
      if (switchRef.current && !switchRef.current.contains(e.target as Node)) setSwitching(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitching(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [switching]);
  useEffect(() => {
    setSwitching(false);
  }, [code]);

  const scope = code ? getProjectScope(code) : null;
  const admin = isAdmin();
  const [summaries, setSummaries] = useState(() => listProjectSummaries());
  // 项目新增/删除/导入后刷新左侧项目树，避免删除后仍显示旧项目
  useEffect(() => {
    const refresh = () => setSummaries(listProjectSummaries());
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    // 服务端同步可能从后台改数据，切回页面时也刷新一次
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const project = scope?.project;
  const base = code ? `/projects/${code}` : '';

  const countOf = (key?: NavItem['count']): number | undefined => {
    if (!key || !scope) return undefined;
    if (key === 'interfaces') return scope.interfaces.length;
    if (key === 'changes') return scope.changes.length;
    if (key === 'runbooks') return scope.runbooks.length;
    if (key === 'code') return project?.codeEvidence?.length ?? 0;
    if (key === 'inspect') return code ? runInspection(code).length : undefined;
    return project?.glossary?.length ?? 0;
  };

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r bg-card/60 transition-[width] duration-200',
        collapsed ? 'w-[64px]' : 'w-[248px]',
      )}
    >
      {/* 品牌 + 折叠 */}
      <div className={cn('flex items-center gap-2.5 py-4', collapsed ? 'justify-center px-2' : 'px-4')}>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-soft">
          <Layers3 className="h-4 w-4" />
        </div>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight">全链路追溯</span>
            <button
              onClick={toggleSidebar}
              className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="收起侧栏"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {collapsed && (
        <button
          onClick={toggleSidebar}
          className="mx-auto mb-2 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="展开侧栏"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      )}

      {/* 返回项目列表 */}
      <div className={cn(collapsed ? 'px-2' : 'px-3')}>
        <NavLink
          to="/"
          end
          title={collapsed ? '项目列表' : undefined}
          className={({ isActive }) =>
            cn(
              'flex h-9 items-center gap-2.5 rounded-lg text-[13px] transition-colors',
              collapsed ? 'justify-center px-0' : 'px-3',
              isActive ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )
          }
        >
          <FolderKanban className="h-4 w-4 shrink-0" />
          {!collapsed && <span className="flex-1 truncate">项目列表</span>}
        </NavLink>
      </div>

      {code ? (
        <>
          {/* 当前项目卡片（切换项目为右侧浮出浮层，不再把下方导航挤下去） */}
          {!collapsed && project && (
            <div ref={switchRef} className="relative mx-3 mt-3">
              <div className="rounded-xl border bg-background/80 p-3 shadow-soft">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-bold text-primary">
                    {project.projectName.slice(0, 1)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-5">{project.projectName}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      <span className="truncate font-mono text-[10px] text-muted-foreground">{project.projectCode}</span>
                    </div>
                  </div>
                  {summaries.length > 1 && (
                    <button
                      onClick={() => setSwitching((v) => !v)}
                      className={cn(
                        'inline-flex shrink-0 items-center rounded-md border bg-card p-1 transition-colors',
                        switching ? 'border-primary/50 text-primary' : 'text-muted-foreground hover:text-primary',
                      )}
                      title="切换项目"
                    >
                      <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', switching && 'rotate-180')} />
                    </button>
                  )}
                </div>
              </div>
              {switching && (
                <div className="absolute left-full top-0 z-[90] ml-2 w-60 rounded-xl border bg-card p-1.5 shadow-lg">
                  <div className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                    切换项目（{summaries.length}）
                  </div>
                  <div className="max-h-[260px] space-y-0.5 overflow-y-auto overscroll-contain">
                    {summaries.map((s) => {
                      const active = s.project.projectCode === code;
                      return (
                        <button
                          key={s.project.id}
                          onClick={() => {
                            setSwitching(false);
                            navigate(`/projects/${s.project.projectCode}`);
                          }}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors',
                            active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                        >
                          {active && <Check className="h-3 w-3 shrink-0" />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{s.project.projectName}</span>
                            <span className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground/80">
                              {s.project.projectCode} · {s.interfaceCount} 接口
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 页面树导航 */}
          <nav className={cn('mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4', collapsed ? 'px-2' : 'px-3')}>
            {NAV_GROUPS.map((group, gi) => (
              <div key={group.label} className={gi === 0 ? 'mt-2' : 'mt-5'}>
                {!collapsed && (
                  <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
                    {group.label}
                  </div>
                )}
                {collapsed && gi > 0 && <div className="mx-auto mb-2 h-px w-6 bg-border" />}
                <div className="space-y-1">
                  {group.items.filter((item) => !item.adminOnly || admin).map((item) => {
                    const Icon = item.icon;
                    const count = countOf(item.count);
                    return (
                      <NavLink
                        key={item.suffix}
                        to={`${base}${item.suffix}`}
                        end={item.suffix === ''}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            'group flex h-9 items-center gap-2.5 rounded-lg text-[13px] transition-colors',
                            collapsed ? 'justify-center px-0' : 'px-3',
                            isActive
                              ? 'bg-primary/10 font-medium text-primary'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                        {!collapsed && count !== undefined && (
                          <span className="text-[11px] tabular-nums text-muted-foreground/70">{count}</span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </>
      ) : (
        /* 项目列表页：左侧直接列出全部项目，和项目内页面同一套版式 */
        <nav className={cn('mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4', collapsed ? 'px-2' : 'px-3')}>
          {!collapsed && (
            <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
              全部项目（{summaries.length}）
            </div>
          )}
          <div className="space-y-1">
            {summaries.map((s) => (
              <button
                key={s.project.id}
                onClick={() => navigate(`/projects/${s.project.projectCode}`)}
                title={collapsed ? s.project.projectName : undefined}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg text-left text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                  collapsed ? 'justify-center px-0 py-2' : 'px-3 py-2',
                )}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[11px] font-bold text-primary">
                  {s.project.projectName.slice(0, 1)}
                </span>
                {!collapsed && (
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground/85">{s.project.projectName}</span>
                    <span className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground">
                      {s.interfaceCount} 接口 · {s.flowCount} 链路
                    </span>
                  </span>
                )}
              </button>
            ))}
          </div>
        </nav>
      )}
    </aside>
  );
}
