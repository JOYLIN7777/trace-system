import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ListOrdered, BookA, Workflow, Network, GitCommitHorizontal,
  Layers, Scale, Rocket, Plug, ListChecks, BookOpenText, Search, Layers3,
  PanelLeftClose, PanelLeftOpen, Sparkles, FolderKanban, ChevronDown, Check,
  type LucideIcon,
} from 'lucide-react';
import { useUIStore } from '@/stores/ui';
import { getProjectScope, listProjectSummaries } from '@/lib/project';
import { cn } from '@/lib/utils';

interface NavItem {
  /** 相对项目根路径的追加段，空串代表项目概览 */
  suffix: string;
  label: string;
  icon: LucideIcon;
  /** 右侧数量角标来源 */
  count?: 'interfaces' | 'changes' | 'runbooks' | 'glossary';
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
      { suffix: '/adr', label: '架构决策', icon: Scale },
    ],
  },
  {
    label: '上手',
    items: [
      { suffix: '/setup', label: '本地启动', icon: Rocket },
      { suffix: '/deps', label: '依赖与账号', icon: Plug },
      { suffix: '/selfcheck', label: '自测验收', icon: ListChecks },
    ],
  },
  {
    label: '运维',
    items: [{ suffix: '/ops', label: '运维手册', icon: BookOpenText, count: 'runbooks' }],
  },
  {
    label: '工具',
    items: [{ suffix: '/search', label: '问题搜索', icon: Search }],
  },
];

/** 侧栏：项目内页面树（分组罗列全部主题，一次只进一个主题页） */
export function Sidebar({ code }: { code: string }) {
  const navigate = useNavigate();
  const { sidebarCollapsed, toggleSidebar, aiOpen, setAiOpen } = useUIStore();
  const [switching, setSwitching] = useState(false);
  const collapsed = sidebarCollapsed;

  const scope = getProjectScope(code);
  const summaries = listProjectSummaries();
  const project = scope?.project;
  const base = `/projects/${code}`;

  const countOf = (key?: NavItem['count']): number | undefined => {
    if (!key || !scope) return undefined;
    if (key === 'interfaces') return scope.interfaces.length;
    if (key === 'changes') return scope.changes.length;
    if (key === 'runbooks') return scope.runbooks.length;
    return project?.glossary?.length ?? 0;
  };

  return (
    <aside
      className={cn(
        'sticky top-0 z-30 flex h-screen shrink-0 flex-col border-r bg-card/60 transition-[width] duration-200',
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

      {/* 当前项目卡片 */}
      {!collapsed && project && (
        <div className="mx-3 mt-3 rounded-xl border bg-background/80 p-3 shadow-soft">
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
                className="inline-flex shrink-0 items-center rounded-md border bg-card p-1 text-muted-foreground hover:text-primary"
                title="切换项目"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {switching && (
            <div className="mt-2 space-y-0.5 border-t pt-2">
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
                      'flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] transition-colors',
                      active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {active && <Check className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{s.project.projectName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 页面树导航 */}
      <nav className={cn('mt-2 flex-1 overflow-y-auto pb-3', collapsed ? 'px-2' : 'px-3')}>
        {NAV_GROUPS.map((group, gi) => (
          <div key={group.label} className={gi === 0 ? 'mt-2' : 'mt-4'}>
            {!collapsed && (
              <div className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/60">
                {group.label}
              </div>
            )}
            {collapsed && gi > 0 && <div className="mx-auto mb-2 h-px w-6 bg-border" />}
            <div className="space-y-0.5">
              {group.items.map((item) => {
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
                        'group flex h-8 items-center gap-2.5 rounded-lg text-[13px] transition-colors',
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

      {/* 底部：知识助手 */}
      <div className={cn('border-t py-2.5', collapsed ? 'px-2' : 'px-3')}>
        <button
          onClick={() => setAiOpen(!aiOpen)}
          title={aiOpen ? '收起知识助手' : '打开知识助手（右侧停靠，不遮挡页面）'}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg text-left transition-colors hover:bg-muted',
            collapsed ? 'justify-center py-2' : 'px-3 py-2',
          )}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-violet-500/15 to-primary/15 text-primary">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-5">知识助手</span>
              <span className="block text-[10px] leading-4 text-muted-foreground">
                {aiOpen ? '已打开 · 点击收起' : '右侧停靠 · 工具调用'}
              </span>
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
