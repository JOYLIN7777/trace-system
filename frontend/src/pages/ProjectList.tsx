import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, Layers3, Network, GitCommitHorizontal, BookOpenText, Workflow,
  Search, Plus, Trash2, FolderOpen, X, AlertTriangle, Github, RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { listProjectSummaries, type ProjectSummary } from '@/lib/project';
import {
  deleteProject, getDeletedBuiltinProjects, restoreBuiltinProjects,
} from '@/lib/projectStore';
import { invalidateKnowledgeIndex } from '@/lib/knowledge';
import { removeProjectRag } from '@/lib/rag';
import { CreateProjectDialog } from '@/components/features/CreateProjectDialog';
import { formatDateTime, cn } from '@/lib/utils';
import type { ArchiveStatus } from '@/types';

const statusVariant: Record<ArchiveStatus, 'success' | 'secondary' | 'warning'> = {
  使用中: 'success', 废弃: 'secondary', 待下线: 'warning',
};

type FilterKey = 'all' | 'custom' | ArchiveStatus;

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: '使用中', label: '使用中' },
  { key: '待下线', label: '待下线' },
  { key: '废弃', label: '废弃' },
  { key: 'custom', label: '自建项目' },
];

/** 项目列表：统一表格式列表（项目多时也能搜、能筛、能排序浏览），支持新建 / 导入 / 删除自建项目 */
export default function ProjectList() {
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'github' | 'local' | 'create' | 'import'>('github');
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);

  const summaries = useMemo(() => listProjectSummaries(), [version]);
  const deletedBuiltins = useMemo(() => getDeletedBuiltinProjects(), [version]);

  const totals = useMemo(
    () =>
      summaries.reduce(
        (acc, s) => ({
          interfaces: acc.interfaces + s.interfaceCount,
          changes: acc.changes + s.changeCount,
          flows: acc.flows + s.flowCount,
          runbooks: acc.runbooks + s.runbookCount,
        }),
        { interfaces: 0, changes: 0, flows: 0, runbooks: 0 },
      ),
    [summaries],
  );

  const visible = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return summaries.filter((s) => {
      if (filter === 'custom' && !s.custom) return false;
      if (filter !== 'all' && filter !== 'custom' && s.project.status !== filter) return false;
      if (!kw) return true;
      const p = s.project;
      return [p.projectCode, p.projectName, p.description, p.owner, ...p.techStack]
        .join(' ')
        .toLowerCase()
        .includes(kw);
    });
  }, [summaries, keyword, filter]);

  function openCreate(mode: 'github' | 'local' | 'create' | 'import') {
    setCreateMode(mode);
    setCreateOpen(true);
  }

  function confirmDelete() {
    if (!deleting) return;
    const code = deleting.project.projectCode;
    const name = deleting.project.projectName;
    const builtin = !deleting.custom;
    deleteProject(code);
    invalidateKnowledgeIndex();
    void removeProjectRag(code);
    setDeleting(null);
    setVersion((v) => v + 1);
    toast.success(`已删除项目：${name}`, {
      description: builtin ? '示例项目已从列表移除，可随时点「恢复示例项目」找回' : '自建/导入项目的档案已一并移除',
    });
  }

  function restoreBuiltin() {
    restoreBuiltinProjects();
    invalidateKnowledgeIndex();
    setVersion((v) => v + 1);
    toast.success('已恢复内置示例项目');
  }

  const hasFilter = keyword.trim().length > 0 || filter !== 'all';

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary/[0.05] via-background to-background">
      <div className="mx-auto max-w-6xl px-5 pb-16 pt-5 sm:px-8">
        {/* 顶栏 */}
        <header className="flex h-14 items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-soft">
              <Layers3 className="h-4 w-4" />
            </div>
            <span className="text-[15px] font-bold tracking-tight">全链路追溯</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => openCreate('local')}>
              <FolderOpen className="h-3.5 w-3.5" /> 本地文件夹导入
            </Button>
            <Button size="sm" onClick={() => openCreate('github')}>
              <Plus className="h-3.5 w-3.5" /> 新增项目
            </Button>
          </div>
        </header>

        {/* 标题 + 全局规模 */}
        <section className="pb-7 pt-8">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">
            在册项目
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            每个项目都是一本结构化 wiki：8 步导读、业务链路、接口档案、变更记录、系统架构与运维手册。
            点任意一行进入项目；项目变多时用下方搜索与筛选快速定位。
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <FolderOpen className="h-3.5 w-3.5 text-primary" /> {summaries.length} 个项目
            </span>
            <span className="inline-flex items-center gap-1.5"><Network className="h-3.5 w-3.5 text-sky-600" /> {totals.interfaces} 个接口档案</span>
            <span className="inline-flex items-center gap-1.5"><GitCommitHorizontal className="h-3.5 w-3.5 text-primary" /> {totals.changes} 条变更记录</span>
            <span className="inline-flex items-center gap-1.5"><Workflow className="h-3.5 w-3.5 text-emerald-600" /> {totals.flows} 条业务链路</span>
            <span className="inline-flex items-center gap-1.5"><BookOpenText className="h-3.5 w-3.5 text-rose-600" /> {totals.runbooks} 篇运维手册</span>
          </div>
        </section>

        {/* 搜索 + 筛选 */}
        <section className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜项目名称 / 编码 / 负责人 / 技术栈"
              className="h-9 pl-8 pr-8"
            />
            {keyword && (
              <button
                onClick={() => setKeyword('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title="清空"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((f) => {
              const count =
                f.key === 'all'
                  ? summaries.length
                  : f.key === 'custom'
                    ? summaries.filter((s) => s.custom).length
                    : summaries.filter((s) => s.project.status === f.key).length;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-colors',
                    filter === f.key
                      ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                      : 'bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground',
                  )}
                >
                  {f.label}
                  <span className="text-[10px] opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
          <span className="ml-auto flex items-center gap-2.5 text-xs text-muted-foreground">
            {deletedBuiltins.length > 0 && (
              <button
                onClick={restoreBuiltin}
                className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
                title={`恢复被删除的示例项目：${deletedBuiltins.map((p) => p.projectName).join('、')}`}
              >
                <RotateCcw className="h-3 w-3" /> 恢复示例项目（{deletedBuiltins.length}）
              </button>
            )}
            <span>显示 {visible.length} / {summaries.length} 个</span>
          </span>
        </section>

        {/* 统一列表 */}
        <section className="overflow-hidden rounded-xl border bg-card shadow-soft">
          {/* 表头（桌面端） */}
          <div className="hidden grid-cols-[minmax(0,1fr)_72px_84px_216px_150px_84px] items-center gap-3 border-b bg-muted/40 px-4 py-2.5 text-[11px] font-medium text-muted-foreground md:grid">
            <span>项目</span>
            <span>状态</span>
            <span>负责人</span>
            <span>档案规模</span>
            <span>最近变更</span>
            <span className="text-right">操作</span>
          </div>

          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <FolderOpen className="h-5 w-5" />
              </div>
              <div className="mt-3 text-sm font-medium">
                {summaries.length === 0 ? '还没有项目' : '没有匹配的项目'}
              </div>
              <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
                {summaries.length === 0
                  ? '点右上角「新建项目」开始登记第一个项目，或导入 JSON 档案包。'
                  : '换个关键词，或清除筛选条件再试。'}
              </p>
              {hasFilter && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setKeyword('');
                    setFilter('all');
                  }}
                >
                  清除筛选
                </Button>
              )}
              {summaries.length === 0 && deletedBuiltins.length > 0 && (
                <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={restoreBuiltin}>
                  <RotateCcw className="h-3.5 w-3.5" /> 恢复示例项目（{deletedBuiltins.length}）
                </Button>
              )}
            </div>
          ) : (
            <ul className="divide-y">
              {visible.map((s) => {
                const p = s.project;
                return (
                  <li key={p.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate(`/projects/${p.projectCode}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') navigate(`/projects/${p.projectCode}`);
                      }}
                      className="group grid cursor-pointer grid-cols-1 gap-3 px-4 py-3.5 transition-colors hover:bg-primary/[0.035] md:grid-cols-[minmax(0,1fr)_72px_84px_216px_150px_84px] md:items-center"
                    >
                      {/* 项目主体 */}
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-bold text-primary">
                          {p.projectName.slice(0, 1)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[15px] font-semibold leading-6 tracking-tight group-hover:text-primary">
                              {p.projectName}
                            </span>
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                              {p.projectCode}
                            </span>
                            {p.sourceType === 'github' && (
                              <Badge variant="outline" className="gap-0.5 px-1.5 py-0 text-[10px] font-normal">
                                <Github className="h-2.5 w-2.5" /> GitHub 导入
                              </Badge>
                            )}
                            {p.sourceType === 'local' && (
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">本地导入</Badge>
                            )}
                            {s.custom && p.sourceType !== 'github' && p.sourceType !== 'local' && (
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">自建</Badge>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-xs leading-5 text-muted-foreground">
                            {p.description || '暂无描述'}
                          </p>
                          {p.techStack.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {p.techStack.slice(0, 5).map((t) => (
                                <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{t}</span>
                              ))}
                              {p.techStack.length > 5 && (
                                <span className="text-[10px] text-muted-foreground">+{p.techStack.length - 5}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 状态 */}
                      <div className="flex items-center gap-2 md:block">
                        <span className="text-[11px] text-muted-foreground md:hidden">状态</span>
                        <Badge variant={statusVariant[p.status]} className="text-[10px]">{p.status}</Badge>
                      </div>

                      {/* 负责人 */}
                      <div className="flex items-center gap-2 text-xs md:block">
                        <span className="text-[11px] text-muted-foreground md:hidden">负责人</span>
                        <span className="truncate">{p.owner}</span>
                      </div>

                      {/* 规模 */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-baseline gap-1">
                          <b className="text-[13px] font-semibold tabular-nums text-foreground">{s.interfaceCount}</b>接口
                        </span>
                        <span className="inline-flex items-baseline gap-1">
                          <b className="text-[13px] font-semibold tabular-nums text-foreground">{s.changeCount}</b>变更
                        </span>
                        <span className="inline-flex items-baseline gap-1">
                          <b className="text-[13px] font-semibold tabular-nums text-foreground">{s.flowCount}</b>链路
                        </span>
                        <span className="inline-flex items-baseline gap-1">
                          <b className="text-[13px] font-semibold tabular-nums text-foreground">{s.runbookCount}</b>运维
                        </span>
                      </div>

                      {/* 最近变更 */}
                      <div className="min-w-0 text-[11px] text-muted-foreground">
                        {s.latestChange ? (
                          <>
                            <div className="truncate font-mono text-foreground/80">{s.latestChange.changeNo}</div>
                            <div className="mt-0.5 truncate">{formatDateTime(s.latestChange.createdAt).split(' ')[0]}</div>
                          </>
                        ) : (
                          <span className="text-muted-foreground/70">暂无变更</span>
                        )}
                      </div>

                      {/* 操作 */}
                      <div className="flex items-center gap-1.5 md:justify-end">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/projects/${p.projectCode}`);
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent bg-primary/10 px-2.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                        >
                          进入 <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleting(s);
                          }}
                          title="删除项目"
                          className="flex h-7 w-7 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/5 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-[11px] leading-5 text-muted-foreground">
          <span>
            全部项目（含内置示例 water-kb-rag）都支持删除：内置示例删除后可用上方「恢复示例项目」找回，自建/导入项目保存在本机浏览器（localStorage），删除后不可恢复。
          </span>
          <span className="flex items-center gap-3">
            <button onClick={() => openCreate('github')} className="font-medium text-primary hover:underline">GitHub 地址导入</button>
            <button onClick={() => openCreate('local')} className="font-medium text-primary hover:underline">本地文件夹导入</button>
            <button onClick={() => openCreate('create')} className="font-medium text-primary hover:underline">手动填写</button>
            <button onClick={() => openCreate('import')} className="font-medium text-primary hover:underline">导入 JSON</button>
          </span>
        </footer>
      </div>

      {/* 新建 / 导入对话框 */}
      <CreateProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        initialMode={createMode}
        onCreated={(code) => {
          setVersion((v) => v + 1);
          navigate(`/projects/${code}`);
        }}
      />

      {/* 删除确认 */}
      <Dialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-destructive" /> 删除项目
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              确定删除「{deleting?.project.projectName}」（{deleting?.project.projectCode}）吗？
              {deleting && !deleting.custom
                ? '这是内置示例项目：删除后会从列表移除并清空其档案，可随时点「恢复示例项目」找回。'
                : '该项目的项目信息与档案会从本机浏览器移除，操作不可撤销。'}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleting(null)}>取消</Button>
            <Button variant="destructive" onClick={confirmDelete}>
              <Trash2 className="h-3.5 w-3.5" /> 确认删除
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
