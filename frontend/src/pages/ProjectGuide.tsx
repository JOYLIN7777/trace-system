import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2, Circle, Clock, ArrowRight, RotateCcw,
  GitCommitHorizontal, Network, Scale, Pencil, Trash2, Plus, Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { useUIStore } from '@/stores/ui';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { cn } from '@/lib/utils';
import { openInterfaceDialog, parseInterfaceLink } from '@/lib/interfaceDialog';

/** 8步有序导读 + 自测验收（原「自测验收」页已合并到这里） */
export default function ProjectGuide() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { guideDone, toggleGuideDone, resetGuide } = useUIStore();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState({ question: '', answer: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor(idx?: number) {
    const list = scope?.selfChecks ?? [];
    if (typeof idx === 'number') {
      setEditing(idx);
      setDraft({ question: list[idx].question, answer: list[idx].answer });
    } else {
      setEditing('new');
      setDraft({ question: '', answer: '' });
    }
  }

  async function saveCheck() {
    if (!code || !draft.question.trim()) return;
    setSaving(true);
    try {
      await editProject(code, (cur) => {
        const list = cur.selfChecks ?? [];
        if (editing === 'new') {
          return { selfChecks: [...list, { id: `SC-${Date.now()}`, question: draft.question, answer: draft.answer }] };
        }
        return {
          selfChecks: list.map((it, i) => (i === editing ? { ...it, question: draft.question, answer: draft.answer } : it)),
        };
      }, '自检项已保存');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteCheck(idx: number) {
    if (!code || !window.confirm('确定删除这道自测题？')) return;
    setSaving(true);
    try {
      await editProject(code, (cur) => ({
        selfChecks: (cur.selfChecks ?? []).filter((_, i) => i !== idx),
      }), '自检项已删除');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <Button variant="outline" size="sm" className="gap-1" onClick={() => navigate('/')}>
          <ArrowRight className="h-3.5 w-3.5" /> 返回项目列表
        </Button>
      </Card>
    );
  }

  const { guideSteps, selfChecks } = scope;
  const base = `/projects/${code}`;
  const projectDone = guideDone[code] ?? {};
  const doneCount = guideSteps.filter((s) => projectDone[s.id]).length;
  const progress = guideSteps.length ? Math.round((doneCount / guideSteps.length) * 100) : 0;
  const totalMinutes = guideSteps.reduce((sum, s) => sum + s.minutes, 0);

  /** 种子数据里的项目前缀替换为当前项目前缀 */
  const fix = (to: string) => to.replace(/^\/projects\/[^/?#]+/, base);
  const go = (to: string) => {
    const detail = parseInterfaceLink(to);
    if (detail) {
      openInterfaceDialog(detail.code, detail.interfaceId);
      return;
    }
    navigate(to);
  };

  /** 自测题依据编号 → 对应页面 */
  function refTarget(ref: string): string {
    if (ref.startsWith('CHG-')) return `${base}/changes?open=${encodeURIComponent(ref)}`;
    if (ref.startsWith('API-')) return `${base}/interfaces?open=${encodeURIComponent(ref)}`;
    if (ref.startsWith('ADR-')) return `${base}/architecture#adrs`;
    return base;
  }

  return (
    <WikiPage
      eyebrow="开始"
      title="8步有序导读"
      lead="按顺序看完这8步，就能独立接手这个项目：先看全貌和业务链路，再看架构决策、术语与接口，然后复现一次变更、过一遍运维，最后做一遍自测验收。每一步都能直达对应的档案。"
      meta={
        <>
          <span>共 {guideSteps.length} 步</span>
          <span>约 {totalMinutes} 分钟</span>
          <span>本项目已完成 {doneCount}/{guideSteps.length}（{progress}%）</span>
          <span>{selfChecks.length} 道自测题</span>
        </>
      }
      toc={[
        { id: 'steps', label: '导读步骤' },
        { id: 'selfcheck', label: '自测验收' },
      ]}
    >
      {/* 进度条 */}
      <div className="rounded-xl border bg-card p-4">
        <div className="flex items-center gap-4">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <span className="shrink-0 text-xs font-medium tabular-nums text-primary">{doneCount}/{guideSteps.length}</span>
          {doneCount > 0 && (
            <button
              onClick={() => resetGuide(code)}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-primary"
            >
              <RotateCcw className="h-3 w-3" /> 重置进度
            </button>
          )}
        </div>
      </div>

      {/* 步骤时间线 */}
      <WikiSection id="steps" title="导读步骤" hint="按顺序阅读，读完一步勾一步">
        <ol className="space-y-0">
          {guideSteps.map((step, idx) => {
            const done = !!projectDone[step.id];
            const isLast = idx === guideSteps.length - 1;
            return (
              <li key={step.id} className={cn('relative flex gap-4', !isLast && 'pb-4')}>
                {!isLast && <span className="absolute left-[17px] top-10 bottom-0 w-px bg-border" />}
                <span
                  className={cn(
                    'relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold',
                    done
                      ? 'border-success bg-success/10 text-success'
                      : 'border-primary/30 bg-primary/5 text-primary',
                  )}
                >
                  {idx + 1}
                </span>

                <div className={cn('min-w-0 flex-1 rounded-xl border p-5 transition-colors', done ? 'border-success/30 bg-success/5' : 'bg-card')}>
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className={cn('text-[15px] font-semibold leading-6', done && 'text-muted-foreground line-through')}>
                          {step.title}
                        </h3>
                        <Badge variant="outline" className="gap-1 text-[10px] font-normal text-muted-foreground">
                          <Clock className="h-2.5 w-2.5" /> {step.minutes} 分钟
                        </Badge>
                      </div>
                      <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{step.goal}</p>
                    </div>
                    <button
                      onClick={() => toggleGuideDone(code, step.id)}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                        done
                          ? 'border-success/30 bg-success/10 text-success'
                          : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-primary',
                      )}
                    >
                      {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                      {done ? '已读' : '标记已读'}
                    </button>
                  </div>

                  <ul className="mt-3 space-y-1.5">
                    {step.keyPoints.map((p) => (
                      <li key={p} className="flex items-start gap-2 text-[13px] leading-6">
                        <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-primary" />
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-muted-foreground">去看：</span>
                    {step.actions.map((a) => (
                      <button
                        key={a.to}
                        onClick={() => go(fix(a.to))}
                        className="inline-flex items-center gap-1 rounded-lg border bg-card px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                      >
                        {a.label} <ArrowRight className="h-3 w-3" />
                      </button>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </WikiSection>

      {/* 自测验收 */}
      <WikiSection
        id="selfcheck"
        title="自测验收"
        hint={selfChecks.length > 0 ? `${selfChecks.length} 道题 · 不看资料答得上来就说明可以独立接手` : '该项目暂无自测题，可由管理员直接添加'}
        extra={canEdit() ? (
          <Button size="sm" className="h-7 gap-1 text-[11px]" onClick={() => openEditor()}>
            <Plus className="h-3 w-3" /> 编辑自检项
          </Button>
        ) : undefined}
      >
        {selfChecks.length === 0 ? (
          <WikiEmpty
            title="该项目还没有自测题"
            hint="管理员可点右上角「编辑自检项」新增题目（附答案与依据编号），或在「档案巡检 → 一键补齐」按真实档案自动生成。"
          />
        ) : (
          <ol className="space-y-4">
            {selfChecks.map((item, idx) => (
              <li key={item.id} className="rounded-2xl border bg-card p-5">
                <div className="flex gap-3.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[12px] font-bold text-primary">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-[15px] font-semibold leading-6">{item.question}</h3>
                      {canEdit() && (
                        <div className="flex shrink-0 gap-1">
                          <button
                            onClick={() => openEditor(idx)}
                            title="编辑自检项"
                            className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => void deleteCheck(idx)}
                            title="删除自检项"
                            className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="mt-3 rounded-xl border-l-[3px] border-primary/40 bg-muted/40 px-4 py-3 text-[13px] leading-7 text-muted-foreground">
                      {item.answer}
                    </div>
                    {item.refs && item.refs.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">依据：</span>
                        {item.refs.map((ref) => {
                          const isChange = ref.startsWith('CHG-');
                          const isApi = ref.startsWith('API-');
                          const Icon = isChange ? GitCommitHorizontal : isApi ? Network : Scale;
                          return (
                            <button
                              key={ref}
                              onClick={() => go(refTarget(ref))}
                              className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 font-mono text-[10px] font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                            >
                              <Icon className="h-2.5 w-2.5" /> {ref} <ArrowRight className="h-2.5 w-2.5" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </WikiSection>

      {/* 新增/编辑自检项弹框（管理员） */}
      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? '新增自检项' : '编辑自检项'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div>
              <label className="mb-1 block text-xs font-medium">问题</label>
              <Input
                value={draft.question}
                onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                placeholder="如：一次订单创建请求经过哪些模块？"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">答案</label>
              <textarea
                value={draft.answer}
                onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
                rows={8}
                placeholder="参考答案要点"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs leading-6"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" disabled={saving || !draft.question.trim()} onClick={() => void saveCheck()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
