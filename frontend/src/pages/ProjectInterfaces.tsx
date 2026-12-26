import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search, ChevronRight, Pencil, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { InterfaceDetail } from '@/components/features/InterfaceDetail';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editBucket } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { flashHighlightElement, useAgentAction } from '@/lib/agentActions';
import { cn } from '@/lib/utils';
import type { InterfaceArchive, ArchiveStatus } from '@/types';

const methodColor: Record<string, string> = {
  GET: 'text-emerald-700 bg-emerald-500/10', POST: 'text-primary bg-primary/10',
  PUT: 'text-amber-700 bg-amber-500/10', DELETE: 'text-destructive bg-destructive/10',
  PATCH: 'text-amber-700 bg-amber-500/10',
};

/** 接口档案页：按模块筛选 + 搜索 + 点击查看接口详情（?open=接口ID 自动打开） */
export default function ProjectInterfaces() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [kw, setKw] = useState('');
  /** 模块筛选：支持从架构图等处带 ?module=xxx 进入，直接过滤到对应模块 */
  const [mod, setMod] = useState(() => searchParams.get('module') ?? 'all');
  const [limit, setLimit] = useState(40);
  /** 管理员编辑接口档案 */
  const [editing, setEditing] = useState<InterfaceArchive | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    name: '', summary: '', detailRules: '', module: '', owner: '',
    status: '使用中' as ArchiveStatus, relatedTables: '',
  });

  /** 模块下拉：按接口数从多到少排列，同时显示每个模块的接口数 */
  const moduleCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of scope?.interfaces ?? []) m.set(a.module, (m.get(a.module) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [scope]);
  const modules = useMemo(() => moduleCounts.map(([name]) => name), [moduleCounts]);

  // 只读页面精细动作：打开接口详情弹框 / 切换详情页签 / 关闭弹框（其他滚动、高亮走通用兜底）
  const interfaceAction = (target?: string): boolean => {
    const t = String(target || '').trim();
    if (!t || !scope) return false;
    const hit = scope.interfaces.find((a) => a.interfaceId === t || String(a.id) === t || a.name === t);
    if (!hit) return false;
    setMod('all');
    setKw('');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('open', hit.interfaceId);
      next.delete('tab');
      next.set('fromAssistant', '1');
      return next;
    });
    return true;
  };
  useAgentAction('open_detail', (a) => interfaceAction(a.target));
  useAgentAction('open_modal', (a) => interfaceAction(a.target));
  useAgentAction('close_modal', () => {
    if (!searchParams.get('open')) return false;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('open');
      next.delete('tab');
      return next;
    });
    return true;
  });
  useAgentAction('switch_tab', (a) => {
    const tab = String(a.target || '').trim();
    const currentOpen = searchParams.get('open') || new URLSearchParams(window.location.search).get('open');
    if (!currentOpen || !['business', 'relation', 'fields', 'changes'].includes(tab)) return false;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (tab === 'business') next.delete('tab');
      else next.set('tab', tab);
      return next;
    });
    return true;
  });
  useAgentAction('highlight', (a) => {
    const target = String(a.target || '').trim();
    if (!target || !scope) return false;
    const hit = scope.interfaces.find((x) => x.interfaceId === target || String(x.id) === target || x.name === target);
    if (!hit) return false;
    setMod('all');
    setKw(hit.interfaceId);
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-agent-highlight="${hit.interfaceId}"]`);
      if (el) flashHighlightElement(el);
    }, 180);
    return true;
  });

  useEffect(() => {
    const m = searchParams.get('module');
    if (m !== null) setMod(m);
  }, [searchParams]);

  useEffect(() => {
    setLimit(40);
  }, [kw, mod]);

  // 档案被编辑后刷新（侧栏/其他页面广播）
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor(a: InterfaceArchive) {
    setEditing(a);
    setDraft({
      name: a.name,
      summary: a.summary,
      detailRules: a.detailRules,
      module: a.module,
      owner: a.owner,
      status: a.status,
      relatedTables: a.relatedTables.join('、'),
    });
  }

  async function saveInterface() {
    if (!code || !editing || !draft.name.trim()) return;
    setSaving(true);
    try {
      const relatedTables = draft.relatedTables.split('、').map((s) => s.trim()).filter(Boolean);
      await editBucket(code, 'interfaces', (arr) => {
        const list = arr as InterfaceArchive[];
        return list.map((a) => a.id === editing.id
          ? { ...a, name: draft.name.trim(), summary: draft.summary, detailRules: draft.detailRules,
              module: draft.module.trim(), owner: draft.owner.trim(), status: draft.status,
              relatedTables, updatedAt: new Date().toISOString() }
          : a);
      }, '接口档案已保存');
      setEditing(null);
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
    ? scope.interfaces.find((a) => a.interfaceId === open || String(a.id) === open) ?? null
    : null;

  /** URL 里带了不存在的模块名时回退到"全部"，避免空列表 */
  const effectiveMod = mod === 'all' || modules.includes(mod) ? mod : 'all';

  const q = kw.trim().toLowerCase();
  const list = scope.interfaces.filter((a) => {
    const hay = `${a.interfaceId}${a.name}${a.path}${a.summary}${a.detailRules}${a.module}${a.owner}${a.relatedTables.join(' ')}`.toLowerCase();
    return (!q || hay.includes(q)) && (effectiveMod === 'all' || a.module === effectiveMod);
  });

  const selectMod = (m: string) => {
    setMod(m);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (m === 'all') next.delete('module');
        else next.set('module', m);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <WikiPage
      eyebrow="业务"
      title="接口档案"
      lead="每个接口记录：干什么、业务规则、调用了谁/被谁调用、关联数据表、字段字典。点任意一条查看详情。"
      meta={
        <>
          <span>共 {scope.interfaces.length} 个接口</span>
          <span>{modules.length} 个模块</span>
        </>
      }
    >
      {/* 筛选 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
        <div className="relative sm:w-80">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="搜接口名、ID、路径、规则…"
            className="h-9 rounded-lg pl-8 text-[13px]"
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs text-muted-foreground">模块</span>
          <Select
            value={effectiveMod}
            onChange={(e) => selectMod(e.target.value)}
            aria-label="按模块筛选"
            className="h-9 min-w-[200px] max-w-full text-[13px]"
          >
            <option value="all">全部模块（{scope.interfaces.length}）</option>
            {moduleCounts.map(([name, count]) => (
              <option key={name} value={name}>{name}（{count}）</option>
            ))}
          </Select>
          {effectiveMod !== 'all' && (
            <button
              onClick={() => selectMod('all')}
              className="shrink-0 text-xs text-muted-foreground transition-colors hover:text-primary"
            >
              清除
            </button>
          )}
        </div>
      </div>

      <div className="text-xs text-muted-foreground">
        匹配 {list.length} 个接口 · 已显示 {Math.min(limit, list.length)} 个
      </div>

      {/* 列表 */}
      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">没有匹配的接口，换个关键词试试</Card>
      ) : (
        <Card className="divide-y overflow-hidden rounded-xl p-0" data-agent-anchor="interfaces-list">
          {list.slice(0, limit).map((a) => (
            <div
              key={a.id}
              role="button"
              tabIndex={0}
              data-agent-highlight={a.interfaceId}
              data-agent-target={`interface:${a.interfaceId}`}
              onClick={() =>
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('open', a.interfaceId);
                  // 从列表重新打开接口时回到默认页签（业务说明）
                  next.delete('tab');
                  return next;
                })
              }
              className="group flex w-full cursor-pointer items-start gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/30"
            >
              <span className={cn('mt-0.5 w-[46px] shrink-0 rounded-md py-0.5 text-center font-mono text-[10px] font-bold', methodColor[a.method])}>
                {a.method}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-medium">{a.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{a.interfaceId}</span>
                  <Badge variant="outline" className="text-[10px] font-normal">{a.module}</Badge>
                </span>
                <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">{a.path}</span>
                <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{a.summary}</span>
              </span>
              {canEdit() && (
                <button
                  onClick={(e) => { e.stopPropagation(); openEditor(a); }}
                  className="mt-1 shrink-0 rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                  title="编辑接口"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </div>
          ))}
          {list.length > limit && (
            <div className="flex items-center justify-center gap-3 px-4 py-3">
              <button
                onClick={() => setLimit((n) => n + 40)}
                className="rounded-full border bg-card px-4 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                加载更多（剩余 {list.length - limit} 个）
              </button>
              <button
                onClick={() => setLimit(list.length)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                全部展开
              </button>
            </div>
          )}
        </Card>
      )}

      <InterfaceDetail
        record={target}
        projectCode={code}
        fieldDict={target?.fields ?? []}
        open={!!target}
        assistantSafe={searchParams.get('fromAssistant') === '1'}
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

      {/* 编辑接口档案弹框（管理员） */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <DialogTitle>编辑接口档案</DialogTitle>
            <DialogDescription>{editing?.interfaceId} · {editing?.path}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div>
              <label className="mb-1 block text-xs font-medium">接口名称</label>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">概述</label>
              <Input value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">业务规则 / 详细说明</label>
              <textarea value={draft.detailRules} onChange={(e) => setDraft({ ...draft, detailRules: e.target.value })} rows={6} placeholder="接口的业务规则、校验逻辑…" className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">所属模块</label>
                <Input value={draft.module} onChange={(e) => setDraft({ ...draft, module: e.target.value })} className="h-8 text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">负责人</label>
                <Input value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} className="h-8 text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">状态</label>
                <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as ArchiveStatus })} className="w-full rounded-md border bg-background px-2 py-1.5 text-xs">
                  {(['使用中', '废弃', '待下线'] as ArchiveStatus[]).map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">关联数据表（顿号分隔）</label>
                <Input value={draft.relatedTables} onChange={(e) => setDraft({ ...draft, relatedTables: e.target.value })} placeholder="如：user、order" className="h-8 text-xs" />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" disabled={saving || !draft.name.trim()} onClick={() => void saveInterface()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
