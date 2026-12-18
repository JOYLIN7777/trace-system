import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search, ChevronRight, AlertTriangle, Plus, Trash2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChangeDetail } from '@/components/features/ChangeDetail';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editBucket } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { cn, formatDateTime } from '@/lib/utils';
import type { ChangeRecord, ChangeStatus, ChangeType } from '@/types';

const typeVariant: Record<ChangeType, 'default' | 'success' | 'warning' | 'destructive' | 'secondary'> = {
  新增: 'success', 修改: 'default', 删除: 'destructive', 修复: 'warning', 重构: 'secondary', 配置: 'secondary',
};
const statusVariant: Record<ChangeStatus, 'success' | 'warning' | 'default' | 'secondary'> = {
  已发布: 'success', 待评审: 'warning', 草稿: 'secondary', 废弃: 'default',
};
const CHANGE_TYPES: ChangeType[] = ['新增', '修改', '删除', '修复', '重构', '配置'];
const CHANGE_STATUSES: ChangeStatus[] = ['草稿', '待评审', '已发布', '废弃'];

interface ChangeDraft {
  changeNo: string;
  summary: string;
  changeType: ChangeType;
  reason: string;
  source: string;
  requester: string;
  author: string;
  reviewer: string;
  commitHash: string;
  branch: string;
  affectedApis: string;
  breaking: boolean;
  notes: string;
  status: ChangeStatus;
}

const emptyDraft = (): ChangeDraft => ({
  changeNo: '', summary: '', changeType: '修改', reason: '', source: '',
  requester: '', author: '', reviewer: '', commitHash: '', branch: '',
  affectedApis: '', breaking: false, notes: '', status: '草稿',
});

/** 变更记录页：按类型筛选 + 搜索 + 点击查看变更详情与代码对比（?open=变更编号 自动打开） */
export default function ProjectChanges() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [kw, setKw] = useState('');
  const [type, setType] = useState('all');
  const [limit, setLimit] = useState(30);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ChangeDraft>(emptyDraft);

  // 筛选条件变化时重置分页
  useEffect(() => {
    setLimit(30);
  }, [kw, type]);

  // 档案被管理员编辑后广播刷新事件，重新拉取 scope
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function patchDraft(patch: Partial<ChangeDraft>) {
    setDraft((d) => ({ ...d, ...patch }));
  }

  function openCreate() {
    setDraft(emptyDraft());
    setCreating(true);
  }

  async function saveChange() {
    if (!code) return;
    const required = ['changeNo', 'summary', 'reason', 'requester', 'author', 'commitHash', 'branch'] as const;
    if (required.some((k) => !draft[k].trim())) return;
    setSaving(true);
    try {
      const newRecord: ChangeRecord = {
        id: Date.now(),
        projectCode: code,
        changeNo: draft.changeNo.trim(),
        summary: draft.summary.trim(),
        changeType: draft.changeType,
        reason: draft.reason.trim(),
        source: draft.source.trim(),
        requester: draft.requester.trim(),
        author: draft.author.trim(),
        reviewer: draft.reviewer.trim() || undefined,
        commitHash: draft.commitHash.trim(),
        branch: draft.branch.trim(),
        status: draft.status,
        affectedApis: draft.affectedApis.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        breaking: draft.breaking,
        notes: draft.notes.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      await editBucket(code, 'changes', (arr) => [...(arr as ChangeRecord[]), newRecord], '变更记录已新增');
      setCreating(false);
    } finally {
      setSaving(false);
    }
  }

  async function deleteChange(id: number, changeNo: string) {
    if (!code || !window.confirm('确定删除这条变更记录？')) return;
    setSaving(true);
    try {
      await editBucket(code, 'changes', (arr) => (arr as ChangeRecord[]).filter((c) => c.id !== id), '变更记录已删除');
      // 若当前打开的正是被删记录，清掉 ?open= 以免指向不存在的变更
      if (searchParams.get('open') === changeNo) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('open');
          next.delete('tab');
          return next;
        });
      }
    } finally {
      setSaving(false);
    }
  }

  if (!scope || !code) {
    return (
      <Card className="p-10 text-center text-sm text-muted-foreground">
        项目不存在或已下线
        <button onClick={() => navigate('/')} className="ml-2 text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const open = searchParams.get('open') ?? '';
  const target = open
    ? scope.changes.find((c) => c.changeNo === open || String(c.id) === open) ?? null
    : null;

  const types = Array.from(new Set(scope.changes.map((c) => c.changeType)));
  const q = kw.trim().toLowerCase();
  const list = [...scope.changes]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((c) => {
      const hay = `${c.changeNo}${c.summary}${c.reason}${c.notes ?? ''}${c.source}${c.requester}${c.author}${c.commitHash}${c.affectedApis.join(' ')}`.toLowerCase();
      return (!q || hay.includes(q)) && (type === 'all' || c.changeType === type);
    });

  return (
    <WikiPage
      eyebrow="业务"
      title="变更记录"
      lead="每条变更都记下：为什么改、谁提出的、谁改的、改了哪些接口和页面、commit 锚点、代码对比、注意事项与踩过的坑。"
      meta={
        <>
          <span>共 {scope.changes.length} 条变更</span>
          <span>按时间倒序</span>
        </>
      }
    >
      {/* 筛选 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="搜编号、标题、原因、责任人…"
            className="h-9 rounded-lg pl-8 text-[13px]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setType('all')}
            className={cn(
              'rounded-full px-3 py-1 text-xs transition-colors',
              type === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            全部 {scope.changes.length}
          </button>
          {types.map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={cn(
                'rounded-full px-3 py-1 text-xs transition-colors',
                type === t ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
        {canEdit() && (
          <Button size="sm" className="ml-auto h-9 gap-1" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" /> 新增变更
          </Button>
        )}
      </div>

      <div className="text-xs text-muted-foreground">
        匹配 {list.length} 条 · 已显示 {Math.min(limit, list.length)} 条（按时间倒序）
      </div>

      {/* 列表 */}
      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">没有匹配的变更，换个关键词试试</Card>
      ) : (
        <div className="space-y-3">
          {list.slice(0, limit).map((c) => (
            <button
              key={c.id}
              onClick={() =>
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('open', c.changeNo);
                  // 从列表重新打开变更时回到默认页签（追溯信息）
                  next.delete('tab');
                  return next;
                })
              }
              className="group block w-full rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-card sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">{c.changeNo}</span>
                <Badge variant={typeVariant[c.changeType]} className="text-[10px]">{c.changeType}</Badge>
                <Badge variant={statusVariant[c.status]} className="text-[10px]">{c.status}</Badge>
                {c.breaking && (
                  <Badge variant="destructive" className="gap-1 text-[10px]">
                    <AlertTriangle className="h-2.5 w-2.5" /> 破坏性
                  </Badge>
                )}
                <span className="ml-auto hidden text-[11px] text-muted-foreground sm:block">{formatDateTime(c.createdAt)}</span>
                {canEdit() && (
                  <button
                    onClick={(e) => { e.stopPropagation(); void deleteChange(c.id, c.changeNo); }}
                    disabled={saving}
                    className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                    title="删除变更记录"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <h2 className="mt-2.5 text-[15px] font-semibold leading-6">{c.summary}</h2>
              <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{c.reason}</p>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-3 text-[11px] text-muted-foreground">
                <span>提出人：{c.requester}</span>
                <span>改动人：{c.author}</span>
                <span>评审人：{c.reviewer || '待指定'}</span>
                <span className="font-mono">commit {c.commitHash}</span>
                <span className="font-mono">分支 {c.branch}</span>
                <span className="ml-auto inline-flex items-center gap-1 font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
                  查看详情 <ChevronRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          ))}
          {list.length > limit && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setLimit((n) => n + 30)}
                className="rounded-full border bg-card px-4 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                加载更多（剩余 {list.length - limit} 条）
              </button>
              <button
                onClick={() => setLimit(list.length)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                全部展开
              </button>
            </div>
          )}
        </div>
      )}

      <ChangeDetail
        record={target}
        projectCode={code}
        assistantSafe={searchParams.get('fromAssistant') === '1'}
        onDiffSaved={() => setVersion((v) => v + 1)}
        open={!!target}
        onOpenChange={(v) => {
          if (!v) {
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete('open');
              next.delete('tab');
              return next;
            });
          }
        }}
      />

      {/* 新增变更记录弹框（管理员） */}
      <Dialog open={creating} onOpenChange={(v) => !v && setCreating(false)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <DialogTitle>新增变更记录</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">变更编号 <span className="text-destructive">*</span></label>
                <Input value={draft.changeNo} onChange={(e) => patchDraft({ changeNo: e.target.value })} placeholder="如 CHG-2026-001" className="font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">变更类型 <span className="text-destructive">*</span></label>
                <select value={draft.changeType} onChange={(e) => patchDraft({ changeType: e.target.value as ChangeType })} className="w-full rounded-md border bg-background px-2 py-1.5 text-xs">
                  {CHANGE_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">变更标题 <span className="text-destructive">*</span></label>
              <Input value={draft.summary} onChange={(e) => patchDraft({ summary: e.target.value })} placeholder="一句话概括这次变更" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">变更原因 <span className="text-destructive">*</span></label>
              <textarea value={draft.reason} onChange={(e) => patchDraft({ reason: e.target.value })} rows={2} placeholder="为什么做这次变更" className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">提出人 <span className="text-destructive">*</span></label>
                <Input value={draft.requester} onChange={(e) => patchDraft({ requester: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">改动人 <span className="text-destructive">*</span></label>
                <Input value={draft.author} onChange={(e) => patchDraft({ author: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">评审人（可选）</label>
                <Input value={draft.reviewer} onChange={(e) => patchDraft({ reviewer: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">状态 <span className="text-destructive">*</span></label>
                <select value={draft.status} onChange={(e) => patchDraft({ status: e.target.value as ChangeStatus })} className="w-full rounded-md border bg-background px-2 py-1.5 text-xs">
                  {CHANGE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">commit hash <span className="text-destructive">*</span></label>
                <Input value={draft.commitHash} onChange={(e) => patchDraft({ commitHash: e.target.value })} className="font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">分支 <span className="text-destructive">*</span></label>
                <Input value={draft.branch} onChange={(e) => patchDraft({ branch: e.target.value })} className="font-mono" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">来源（可选）</label>
              <Input value={draft.source} onChange={(e) => patchDraft({ source: e.target.value })} placeholder="如 需求 / 缺陷 / 优化" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">受影响接口（可选，多个用逗号分隔）</label>
              <Input value={draft.affectedApis} onChange={(e) => patchDraft({ affectedApis: e.target.value })} className="font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">注意事项（可选）</label>
              <textarea value={draft.notes} onChange={(e) => patchDraft({ notes: e.target.value })} rows={2} className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={draft.breaking} onChange={(e) => patchDraft({ breaking: e.target.checked })} /> 破坏性变更
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => setCreating(false)}>取消</Button>
            <Button
              size="sm"
              disabled={saving || !draft.changeNo.trim() || !draft.summary.trim() || !draft.reason.trim() || !draft.requester.trim() || !draft.author.trim() || !draft.commitHash.trim() || !draft.branch.trim()}
              onClick={() => void saveChange()}
            >
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
