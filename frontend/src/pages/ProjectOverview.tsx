import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight, Network, GitCommitHorizontal, Workflow, Boxes, BookOpenText, BookA,
  Compass, MessageCircleQuestion, ChevronRight, Layers, Monitor, Scale, Pencil, Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { WikiSection } from '@/components/wiki/WikiPage';
import { useUIStore } from '@/stores/ui';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { cn, formatDateTime } from '@/lib/utils';
import { isAdmin, listUsers, type AuthUser } from '@/lib/auth';
import type { ArchiveStatus, ChangeStatus, ChangeType } from '@/types';

const statusVariant: Record<ArchiveStatus, 'success' | 'secondary' | 'warning'> = {
  使用中: 'success', 废弃: 'secondary', 待下线: 'warning',
};
const STATUS_OPTIONS: ArchiveStatus[] = ['使用中', '废弃', '待下线'];
const changeTypeVariant: Record<ChangeType, 'default' | 'success' | 'warning' | 'destructive' | 'secondary'> = {
  新增: 'success', 修改: 'default', 删除: 'destructive', 修复: 'warning', 重构: 'secondary', 配置: 'secondary',
};
const changeStatusVariant: Record<ChangeStatus, 'success' | 'warning' | 'default' | 'secondary'> = {
  已发布: 'success', 待评审: 'warning', 草稿: 'secondary', 废弃: 'default',
};

/** 项目概览：一屏看懂"这是什么、规模多大、业务怎么跑、最近改了什么、从哪开始" */
export default function ProjectOverview() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const aiOpen = useUIStore((s) => s.aiOpen);
  const setAiOpen = useUIStore((s) => s.setAiOpen);
  const toggleAi = () => setAiOpen(!aiOpen);
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [editingInfo, setEditingInfo] = useState(false);
  const [infoDraft, setInfoDraft] = useState({
    description: '', owner: '', status: '使用中' as ArchiveStatus, architecture: '', members: [] as string[],
  });
  const [userOptions, setUserOptions] = useState<AuthUser[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditInfo() {
    if (!scope) return;
    setInfoDraft({
      description: scope.project.description,
      owner: scope.project.owner,
      status: scope.project.status,
      architecture: scope.project.architecture ?? '',
      members: [...(scope.project.members ?? [])],
    });
    setEditingInfo(true);
    if (isAdmin()) {
      listUsers()
        .then((list) => setUserOptions(list.filter((u) => u.role !== 'admin')))
        .catch(() => setUserOptions([]));
    }
  }

  async function saveInfo() {
    if (!code) return;
    setSaving(true);
    try {
      await editProject(code, () => ({
        description: infoDraft.description,
        owner: infoDraft.owner,
        status: infoDraft.status,
        architecture: infoDraft.architecture,
        members: infoDraft.members,
      }), '项目信息已保存');
      setEditingInfo(false);
    } finally {
      setSaving(false);
    }
  }

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <p className="text-sm text-muted-foreground">项目编码：{code}</p>
        <Button variant="outline" size="sm" className="gap-1" onClick={() => navigate('/')}>
          <ArrowRight className="h-3.5 w-3.5" /> 返回项目列表
        </Button>
      </Card>
    );
  }

  const { project, interfaces, changes, runbooks, flows, guideSteps, tables } = scope;
  const base = `/projects/${code}`;
  const recentChanges = [...changes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  const mainFlows = flows.slice(0, 2);
  const totalMinutes = guideSteps.reduce((sum, s) => sum + s.minutes, 0);

  const stats: Array<{ label: string; value: number; icon: typeof Network; to: string; tone: string }> = [
    { label: '接口档案', value: interfaces.length, icon: Network, to: `${base}/interfaces`, tone: 'bg-sky-500/10 text-sky-600' },
    { label: '变更记录', value: changes.length, icon: GitCommitHorizontal, to: `${base}/changes`, tone: 'bg-primary/10 text-primary' },
    { label: '业务链路', value: flows.length, icon: Workflow, to: `${base}/flows`, tone: 'bg-emerald-500/10 text-emerald-600' },
    { label: '前端页面', value: project.frontendPages?.length ?? 0, icon: Monitor, to: `${base}/architecture`, tone: 'bg-teal-500/10 text-teal-600' },
    { label: '模块', value: project.modules?.length ?? 0, icon: Boxes, to: `${base}/architecture`, tone: 'bg-violet-500/10 text-violet-600' },
    { label: '术语', value: project.glossary?.length ?? 0, icon: BookA, to: `${base}/glossary`, tone: 'bg-amber-500/10 text-amber-600' },
    { label: '架构决策', value: project.adrs?.length ?? 0, icon: Scale, to: `${base}/architecture`, tone: 'bg-fuchsia-500/10 text-fuchsia-600' },
    { label: '运维手册', value: runbooks.length, icon: BookOpenText, to: `${base}/ops`, tone: 'bg-rose-500/10 text-rose-600' },
  ];

  return (
    <div className="space-y-9">
      {/* Hero：是什么 */}
      <section className="relative overflow-hidden rounded-2xl border bg-card p-6 shadow-soft sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-40 h-48 w-48 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">
              {project.projectCode}
            </span>
            <Badge variant={statusVariant[project.status]} className="text-[10px]">{project.status}</Badge>
            <span className="text-muted-foreground">负责人 {project.owner}</span>
            <span className="text-muted-foreground/60">·</span>
            <span className="text-muted-foreground">{project.moduleCount} 个模块</span>
          </div>

          <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">{project.projectName}</h1>
          <p className="mt-3 max-w-3xl text-[15px] leading-7 text-muted-foreground">{project.description}</p>

          <div className="mt-5 flex flex-wrap gap-1.5">
            {project.techStack.map((t) => (
              <Badge key={t} variant="secondary" className="text-[11px] font-normal">{t}</Badge>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button className="h-9 gap-1.5 rounded-lg px-4 text-[13px]" onClick={() => navigate(`${base}/guide`)}>
              <Compass className="h-4 w-4" /> 开始8步导读
            </Button>
            <Button variant="outline" className="h-9 gap-1.5 rounded-lg px-4 text-[13px]" onClick={toggleAi}>
              <MessageCircleQuestion className="h-4 w-4" /> {aiOpen ? '收起助手' : '问助手'}
            </Button>
            {canEdit() && (
              <Button variant="outline" className="h-9 gap-1.5 rounded-lg px-4 text-[13px]" onClick={openEditInfo}>
                <Pencil className="h-4 w-4" /> 编辑项目信息
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* 关键数字 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.label}
              onClick={() => navigate(s.to)}
              className="group rounded-xl border bg-card p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card"
            >
              <div className="flex items-center justify-between">
                <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', s.tone)}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/40 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <div className="mt-2.5 text-[22px] font-bold leading-none tabular-nums">{s.value}</div>
              <div className="mt-1.5 text-[11px] text-muted-foreground">{s.label}</div>
            </button>
          );
        })}
      </div>

      {/* 核心业务链路 */}
      <WikiSection
        id="flows"
        title="核心业务链路"
        hint="一条业务怎么跑通：按步骤纵向排列"
        extra={
          <button onClick={() => navigate(`${base}/flows`)} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            全部 {flows.length} 条链路 <ArrowRight className="h-3 w-3" />
          </button>
        }
      >
        {mainFlows.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-muted/20 px-6 py-8 text-center text-xs leading-5 text-muted-foreground">
            还没有登记业务链路，后续补充后这里会展示核心链路预览。
          </div>
        ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {mainFlows.map((flow) => (
            <div key={flow.id} className="rounded-xl border bg-card p-5">
              <div className="flex items-baseline gap-2">
                <h3 className="text-[15px] font-semibold">{flow.name}</h3>
                <span className="text-[11px] text-muted-foreground">{flow.steps.length} 个环节</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{flow.summary}</p>
              <ol className="mt-4 space-y-3">
                {flow.steps.map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium leading-5">{step.label}</div>
                      <div className="mt-0.5 text-xs leading-5 text-muted-foreground">{step.desc}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        )}
      </WikiSection>

      {/* 最近变更 */}
      <WikiSection
        id="changes"
        title="最近变更"
        hint="每条都记录：为什么改、谁提的、谁改的、注意事项"
        extra={
          <button onClick={() => navigate(`${base}/changes`)} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            全部 {changes.length} 条变更 <ArrowRight className="h-3 w-3" />
          </button>
        }
      >
        {recentChanges.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-muted/20 px-6 py-8 text-center text-xs leading-5 text-muted-foreground">
            还没有登记变更记录，后续每次改动都会记录"为什么改、谁提的、谁改的、注意事项"。
          </div>
        ) : (
        <Card className="divide-y overflow-hidden p-0">
          {recentChanges.map((c) => (
            <button
              key={c.id}
              onClick={() => navigate(`${base}/changes?open=${encodeURIComponent(c.changeNo)}`)}
              className="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
            >
              <span className="hidden shrink-0 font-mono text-[11px] font-medium text-primary sm:block">{c.changeNo}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium leading-5">{c.summary}</span>
                  <Badge variant={changeTypeVariant[c.changeType]} className="text-[10px]">{c.changeType}</Badge>
                  <Badge variant={changeStatusVariant[c.status]} className="text-[10px]">{c.status}</Badge>
                </span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">{c.reason}</span>
              </span>
              <span className="hidden shrink-0 text-right text-[11px] text-muted-foreground md:block">
                <span className="block">{c.author}</span>
                <span className="block">{formatDateTime(c.createdAt).split(' ')[0]}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </button>
          ))}
        </Card>
        )}
      </WikiSection>

      {/* 从这里开始 */}
      <WikiSection id="start" title="从这里开始" hint="三条最常用的路径">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            {
              icon: Compass, title: '8步导读', desc: `约${totalMinutes}分钟，按顺序把项目从全貌读到验收`, onClick: () => navigate(`${base}/guide`),
              tone: 'bg-warning/10 text-warning',
            },
            {
              icon: MessageCircleQuestion,
              title: aiOpen ? '收起助手' : '问助手',
              desc: aiOpen ? '收起右侧知识助手，恢复完整内容区' : '打开知识助手，输入疑问句查是否改过、相关业务逻辑',
              onClick: toggleAi,
              tone: 'bg-primary/10 text-primary',
            },
            {
              icon: Layers, title: '系统架构', desc: `${project.modules?.length ?? 0}个模块、${tables.length}张数据表、${project.chains?.length ?? 0}条核心链路`, onClick: () => navigate(`${base}/architecture`),
              tone: 'bg-emerald-500/10 text-emerald-600',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                onClick={item.onClick}
                className="group rounded-xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card"
              >
                <div className="flex items-center gap-2.5">
                  <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', item.tone)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-[14px] font-semibold">{item.title}</span>
                  <ArrowRight className="ml-auto h-4 w-4 text-muted-foreground/40 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <p className="mt-2.5 text-xs leading-5 text-muted-foreground">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </WikiSection>

      {/* 编辑项目信息弹框 */}
      <Dialog open={editingInfo} onOpenChange={(v) => !v && setEditingInfo(false)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>编辑项目信息</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div>
              <label className="mb-1 block text-xs font-medium">项目描述</label>
              <textarea
                value={infoDraft.description}
                onChange={(e) => setInfoDraft({ ...infoDraft, description: e.target.value })}
                rows={4}
                placeholder="这个项目是做什么的"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs leading-6"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">负责人</label>
                <Input
                  value={infoDraft.owner}
                  onChange={(e) => setInfoDraft({ ...infoDraft, owner: e.target.value })}
                  placeholder="负责人"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">状态</label>
                <select
                  value={infoDraft.status}
                  onChange={(e) => setInfoDraft({ ...infoDraft, status: e.target.value as ArchiveStatus })}
                  className="w-full rounded-md border bg-background px-2 py-2 text-xs"
                >
                  {STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">架构说明</label>
              <textarea
                value={infoDraft.architecture}
                onChange={(e) => setInfoDraft({ ...infoDraft, architecture: e.target.value })}
                rows={3}
                placeholder="分层与核心链路说明"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs leading-6"
              />
            </div>
            {isAdmin() && (
              <div>
                <label className="mb-1 block text-xs font-medium">可访问用户</label>
                <p className="mb-1.5 text-[11px] text-muted-foreground">管理员始终可见；勾选的用户可以查看该项目。</p>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border p-2">
                  {userOptions.length === 0 ? (
                    <div className="py-2 text-center text-[11px] text-muted-foreground">暂无可分配的普通用户</div>
                  ) : (
                    userOptions.map((u) => (
                      <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={infoDraft.members.includes(u.username)}
                          onChange={(e) => setInfoDraft((prev) => ({
                            ...prev,
                            members: e.target.checked
                              ? [...prev.members, u.username]
                              : prev.members.filter((m) => m !== u.username),
                          }))}
                        />
                        <span>{u.displayName || u.username}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">{u.username}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => setEditingInfo(false)}>取消</Button>
            <Button size="sm" disabled={saving} onClick={() => void saveInfo()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
