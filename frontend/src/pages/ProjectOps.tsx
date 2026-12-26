import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Database, Rocket, Activity, ChevronRight, Plus, Pencil, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { RunbookContent } from '@/components/features/RunbookContent';
import { MarkdownLite } from '@/components/features/MarkdownLite';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editBucket } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { useAgentAction } from '@/lib/agentActions';
import { cn, relativeTime } from '@/lib/utils';
import type { OpsRunbook } from '@/types';

const categoryIcon = { 部署: Rocket, 监控: Activity, 故障: AlertTriangle, 备份: Database } as const;
const severityVariant: Record<OpsRunbook['severity'], 'destructive' | 'warning' | 'secondary'> = {
  高: 'destructive', 中: 'warning', 低: 'secondary',
};
const CATEGORIES = ['部署', '监控', '故障', '备份'];

/** 运维手册页：按分类筛选 + 点击查看完整手册（?open=手册ID 自动打开） */
export default function ProjectOps() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fromAssistant = searchParams.get('fromAssistant') === '1';
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [cat, setCat] = useState('all');
  const [editing, setEditing] = useState<OpsRunbook | 'new' | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ title: '', category: '部署' as OpsRunbook['category'], severity: '中' as OpsRunbook['severity'], owner: '', content: '' });

  // 只读页面精细动作：打开运维手册详情 / 切换分类页签 / 关闭弹框
  const runbookAction = (target?: string): boolean => {
    const t = String(target || '').trim();
    if (!t || !scope) return false;
    const hit = scope.runbooks.find((r) => String(r.id) === t || r.title === t || `runbook:${r.id}` === t);
    if (!hit) return false;
    setCat('all');
    setSearchParams({ open: String(hit.id), fromAssistant: '1' });
    return true;
  };
  useAgentAction('open_detail', (a) => runbookAction(a.target));
  useAgentAction('open_modal', (a) => runbookAction(a.target));
  useAgentAction('close_modal', () => {
    if (!searchParams.get('open')) return false;
    setSearchParams({});
    return true;
  });
  useAgentAction('switch_tab', (a) => {
    const target = String(a.target || '').trim();
    if (!['all', ...CATEGORIES].includes(target)) return false;
    setCat(target);
    return true;
  });

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor(r?: OpsRunbook) {
    if (r) {
      setEditing(r);
      setDraft({ title: r.title, category: r.category, severity: r.severity, owner: r.owner, content: r.content });
    } else {
      setEditing('new');
      setDraft({ title: '', category: '部署', severity: '中', owner: '', content: '' });
    }
  }

  async function saveRunbook() {
    if (!code || !draft.title.trim() || !draft.content.trim()) return;
    setSaving(true);
    try {
      await editBucket(code, 'runbooks', (arr) => {
        const list = arr as OpsRunbook[];
        if (editing === 'new') {
          return [...list, { ...draft, id: Date.now(), updatedAt: new Date().toISOString() }];
        }
        return list.map((r) => r.id === (editing as OpsRunbook).id
          ? { ...r, ...draft, updatedAt: new Date().toISOString() } : r);
      }, '运维手册已保存');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteRunbook(id: number) {
    if (!code || !window.confirm('确定删除这篇运维手册？')) return;
    setSaving(true);
    try {
      await editBucket(code, 'runbooks', (arr) => (arr as OpsRunbook[]).filter((r) => r.id !== id), '运维手册已删除');
      setSearchParams({});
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
    ? scope.runbooks.find((r) => String(r.id) === open || r.title === open) ?? null
    : null;

  const list = scope.runbooks.filter((r) => cat === 'all' || r.category === cat);

  return (
    <WikiPage
      eyebrow="运维"
      title="运维手册"
      lead="部署发布、监控告警、故障处理、备份恢复的操作步骤与注意事项。出问题时先来这里按手册操作。"
      meta={<span>共 {scope.runbooks.length} 篇手册</span>}
    >
        <div className="flex flex-wrap items-center gap-1.5">
        {['all', ...CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cn(
              'rounded-full px-3 py-1 text-xs transition-colors',
              cat === c ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {c === 'all' ? `全部 ${scope.runbooks.length}` : c}
          </button>
        ))}
        {canEdit() && (
          <Button size="sm" className="ml-auto h-7 gap-1 text-[11px]" onClick={() => openEditor()}>
            <Plus className="h-3 w-3" /> 新增手册
          </Button>
        )}
      </div>

      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">该分类下暂无手册</Card>
      ) : (
        <div className="space-y-3" data-agent-anchor="ops-list">
          {list.map((r) => {
            const Icon = categoryIcon[r.category];
            return (
              <div
                key={r.id}
                role="button"
                tabIndex={0}
                data-agent-highlight={String(r.id)}
                data-agent-target={`runbook:${r.id}`}
                onClick={() => setSearchParams({ open: String(r.id) })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSearchParams({ open: String(r.id) }); }}
                className="group block w-full cursor-pointer rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-card sm:p-5"
              >
                <div className="flex items-start gap-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-semibold leading-6">{r.title}</h2>
                      <Badge variant="outline" className="text-[10px] font-normal">{r.category}</Badge>
                      <Badge variant={severityVariant[r.severity]} className="text-[10px]">严重度 {r.severity}</Badge>
                    </div>
                    {/* 预览按 Markdown 格式化渲染（标题/列表/粗体/表格），超出高度裁切并渐隐，避免把 ###、** 这类原始语法直接露出来 */}
                    <div className="relative mt-2 max-h-[76px] overflow-hidden text-[13px] leading-6 text-muted-foreground">
                      <div className="pointer-events-none">
                        <MarkdownLite text={r.content} className="space-y-1 text-[13px] leading-6 text-muted-foreground" />
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-card to-transparent" />
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground">
                      负责人 {r.owner} · 更新于 {relativeTime(r.updatedAt)}
                    </div>
                  </div>
                  {canEdit() && (
                    <button
                      onClick={(e) => { e.stopPropagation(); openEditor(r); }}
                      className="mt-1 shrink-0 rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                      title="编辑手册"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!target} onOpenChange={(v) => { if (!v) setSearchParams({}); }} modal={!fromAssistant}>
        <DialogContent assistantSafe={fromAssistant} className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <div className="mb-1.5 flex gap-2">
              {target && <Badge variant="outline">{target.category}</Badge>}
              {target && <Badge variant={severityVariant[target.severity]}>严重度 {target.severity}</Badge>}
            </div>
            <DialogTitle>{target?.title}</DialogTitle>
            <DialogDescription>负责人 {target?.owner}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
            <RunbookContent content={target?.content ?? ''} />
          </div>
          {canEdit() && target && (
            <div className="flex justify-end gap-2 border-t px-5 py-3">
              <Button size="sm" variant="outline" onClick={() => openEditor(target)}>编辑</Button>
              <Button size="sm" variant="destructive" disabled={saving} onClick={() => void deleteRunbook(target.id)}>删除</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 新增/编辑手册弹框（管理员） */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <DialogTitle>{editing === 'new' ? '新增运维手册' : '编辑运维手册'}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div>
              <label className="mb-1 block text-xs font-medium">标题</label>
              <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="如：生产发布回滚手册" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">分类</label>
                <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as OpsRunbook['category'] })} className="w-full rounded-md border bg-background px-2 py-1.5 text-xs">
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">严重度</label>
                <select value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value as OpsRunbook['severity'] })} className="w-full rounded-md border bg-background px-2 py-1.5 text-xs">
                  {['高', '中', '低'].map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">负责人</label>
                <Input value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} className="h-8 text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">正文（支持 Markdown）</label>
              <textarea value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} rows={14} placeholder="## 操作步骤&#10;1. …" className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" disabled={saving || !draft.title.trim() || !draft.content.trim()} onClick={() => void saveRunbook()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
