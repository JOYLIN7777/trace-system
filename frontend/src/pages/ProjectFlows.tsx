import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, GitCommitHorizontal, Network, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editBucket } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { openInterfaceDialog } from '@/lib/interfaceDialog';
import { openChangeDialog } from '@/lib/changeDialog';
import { formatDateTime, cn } from '@/lib/utils';
import type { BusinessFlow } from '@/types';

/** 从环节名推断阶段标签，只用于快速定位，不改变档案本身 */
export function inferStage(label: string, index: number, total: number): string {
  if (index === 0) return '触发';
  if (index === total - 1) return '输出';
  if (/鉴权|权限|校验|登录|认证|身份/.test(label)) return '校验';
  if (/检索|查询|解析|抽取|切片|向量|召回|过滤/.test(label)) return '检索';
  if (/存储|写入|落库|缓存|索引|同步/.test(label)) return '存储';
  if (/生成|回答|响应|返回|展示|输出/.test(label)) return '生成';
  return '处理';
}

const STAGE_ORDER = ['触发', '校验', '检索', '处理', '存储', '生成', '输出'];

/** 把环节按阶段归组，保留原始先后序号，形成「阶段 → 环节」两层结构 */
export function groupByStage(
  steps: Array<{ label: string; desc: string; interfaceId?: string; changeNo?: string }>,
): Array<{ stage: string; items: Array<{ step: (typeof steps)[number]; index: number }> }> {
  const groups = new Map<string, Array<{ step: (typeof steps)[number]; index: number }>>();
  steps.forEach((step, index) => {
    const stage = inferStage(step.label, index, steps.length);
    const arr = groups.get(stage) ?? [];
    arr.push({ step, index });
    groups.set(stage, arr);
  });
  return STAGE_ORDER
    .filter((s) => groups.has(s))
    .map((stage) => ({ stage, items: groups.get(stage)! }));
}

/** 业务链路：概览 → 阶段分组的层级树 → 点击下钻详情 */
export default function ProjectFlows() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [activeStep, setActiveStep] = useState<{ flow: BusinessFlow; index: number } | null>(null);
  const [editing, setEditing] = useState<BusinessFlow | 'new' | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    name: '',
    summary: '',
    steps: [{ label: '', desc: '', interfaceId: '', changeNo: '' }] as Array<{ label: string; desc: string; interfaceId: string; changeNo: string }>,
  });
  const openFlow = searchParams.get('open') ?? '';

  // 从智能助手/检索结果带 ?open=链路ID 进入时，滚动定位到该链路
  useEffect(() => {
    if (!openFlow) return;
    const timer = window.setTimeout(() => {
      document.getElementById(`flow-${openFlow}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [openFlow]);

  // 档案被管理员编辑后广播刷新事件，重新拉取 scope
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor(flow?: BusinessFlow) {
    if (flow) {
      setEditing(flow);
      setDraft({
        name: flow.name,
        summary: flow.summary,
        steps: flow.steps.length
          ? flow.steps.map((s) => ({ label: s.label, desc: s.desc, interfaceId: s.interfaceId ?? '', changeNo: s.changeNo ?? '' }))
          : [{ label: '', desc: '', interfaceId: '', changeNo: '' }],
      });
    } else {
      setEditing('new');
      setDraft({ name: '', summary: '', steps: [{ label: '', desc: '', interfaceId: '', changeNo: '' }] });
    }
  }

  async function saveFlow() {
    if (!code || !draft.name.trim() || !draft.steps.some((s) => s.label.trim())) return;
    setSaving(true);
    try {
      await editBucket(code, 'flows', (arr) => {
        const list = arr as BusinessFlow[];
        const steps = draft.steps
          .filter((s) => s.label.trim())
          .map((s) => ({
            label: s.label.trim(),
            desc: s.desc.trim(),
            interfaceId: s.interfaceId.trim() || undefined,
            changeNo: s.changeNo.trim() || undefined,
          }));
        if (editing === 'new') {
          return [...list, { id: `flow-${Date.now()}`, projectCode: code, name: draft.name.trim(), summary: draft.summary.trim(), steps }];
        }
        const cur = editing as BusinessFlow;
        return list.map((f) => f.id === cur.id
          ? { ...f, name: draft.name.trim(), summary: draft.summary.trim(), steps } : f);
      }, '业务链路已保存');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteFlow(id: string) {
    if (!code || !window.confirm('确定删除这条业务链路？')) return;
    setSaving(true);
    try {
      await editBucket(code, 'flows', (arr) => (arr as BusinessFlow[]).filter((f) => f.id !== id), '业务链路已删除');
      setActiveStep(null);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  function patchStep(index: number, patch: Partial<{ label: string; desc: string; interfaceId: string; changeNo: string }>) {
    setDraft((d) => ({ ...d, steps: d.steps.map((s, i) => i === index ? { ...s, ...patch } : s) }));
  }

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const { flows, changes } = scope;
  const base = `/projects/${code}`;
  const toc = useMemo(
    () => [
      ...flows.map((flow, fi) => ({
        id: `flow-${flow.id}`,
        label: `${String(fi + 1).padStart(2, '0')} ${flow.name}`,
      })),
    ],
    [flows],
  );

  return (
    <WikiPage
      eyebrow="业务"
      title="业务链路"
      lead="按环节查看业务怎么一步步跑通，点任一环节展开说明与关联档案。"
      meta={<span>{flows.length} 条链路</span>}
      toc={toc}
    >
      {canEdit() && (
        <div className="mb-4 flex justify-end">
          <Button size="sm" className="h-8 gap-1" onClick={() => openEditor()}>
            <Plus className="h-3.5 w-3.5" /> 新增链路
          </Button>
        </div>
      )}
      {flows.length === 0 ? (
        <WikiEmpty
          title="还没有登记业务链路"
          hint="暂未登记业务流程链路，可让智能助手基于接口与变更档案生成。"
        />
      ) : (
        <div className="space-y-6">
          {flows.map((flow, fi) => {
            const total = flow.steps.length;
            const changeDates = flow.steps
              .map((s) => s.changeNo)
              .filter((no): no is string => !!no)
              .map((no) => changes.find((c) => c.changeNo === no)?.createdAt)
              .filter((d): d is string => !!d)
              .sort();
            const latest = changeDates[changeDates.length - 1];
            const entry = flow.steps[0]?.interfaceId;
            const exit = flow.steps[total - 1]?.interfaceId;

            return (
              <section key={flow.id} id={`flow-${flow.id}`} className="scroll-mt-24 overflow-hidden rounded-2xl border bg-card">
                {/* 概览层：一句话讲清 */}
                <div className="border-b bg-muted/20 px-5 py-4">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      链路 {String(fi + 1).padStart(2, '0')}
                    </span>
                    <h2 className="text-[15px] font-semibold">{flow.name}</h2>
                    <span className="text-[11px] text-muted-foreground">{total} 个环节</span>
                    {canEdit() && (
                      <span className="ml-auto inline-flex items-center gap-1">
                        <button
                          onClick={() => openEditor(flow)}
                          className="rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                          title="编辑链路"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => void deleteFlow(flow.id)}
                          disabled={saving}
                          className="rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                          title="删除链路"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-[13px] leading-6 text-muted-foreground">{flow.summary}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    {entry && <span>入口 <code className="font-mono text-foreground/80">{entry}</code></span>}
                    {exit && exit !== entry && <span>出口 <code className="font-mono text-foreground/80">{exit}</code></span>}
                    {latest && <span>最近变更 {formatDateTime(latest)}</span>}
                  </div>
                </div>

                {/* 主干层：阶段 → 环节的层级树 */}
                <div className="px-5 py-4">
                  <div className="space-y-3">
                    {groupByStage(flow.steps).map((group, gi, groups) => (
                      <div key={group.stage} className="relative pl-5">
                        {/* 层级竖线：阶段之间的父子脉络 */}
                        {gi < groups.length - 1 && <span className="absolute left-[7px] top-5 bottom-[-12px] w-px bg-border" />}
                        <span className="absolute left-[3px] top-[7px] h-2 w-2 rounded-full border border-primary/50 bg-card" />
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{group.stage}</span>
                          <span className="text-[11px] text-muted-foreground">{group.items.length} 个环节</span>
                        </div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {group.items.map(({ step, index }) => {
                            const key = `${flow.id}-${index}`;
                            const isActive = activeStep?.flow.id === flow.id && activeStep?.index === index;
                            return (
                              <button
                                key={key}
                                onClick={() => setActiveStep({ flow, index })}
                                className={cn(
                                  'rounded-xl border p-3 text-left transition-colors',
                                  isActive
                                    ? 'border-primary/60 bg-primary/[0.06]'
                                    : 'border-border bg-card hover:border-primary/40 hover:bg-primary/[0.03]',
                                )}
                                title="点击查看环节详情"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                                    {index + 1}
                                  </span>
                                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
                                </div>
                                <div className="mt-2 line-clamp-2 min-h-[38px] text-[13px] font-medium leading-[19px]">{step.label}</div>
                                <div className="mt-1.5 line-clamp-2 min-h-[32px] text-[11px] leading-4 text-muted-foreground">
                                  {step.desc || '点击查看详情'}
                                </div>
                                <div className="mt-2 flex flex-wrap gap-1">
                                  {step.interfaceId && (
                                    <span className="truncate rounded border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] text-sky-700">
                                      {step.interfaceId}
                                    </span>
                                  )}
                                  {step.changeNo && (
                                    <span className="truncate rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                                      {step.changeNo}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

              </section>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
        <div className="text-[13px] text-muted-foreground">链路里的每个环节都能在接口档案里查到业务规则与字段字典。</div>
        <button
          onClick={() => navigate(`${base}/interfaces`)}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          打开接口档案 <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {/* 环节详情弹框 */}
      <Dialog open={!!activeStep} onOpenChange={(v) => !v && setActiveStep(null)}>
        <DialogContent className="max-h-[82vh] overflow-y-auto sm:max-w-lg">
          {activeStep && (() => {
            const step = activeStep.flow.steps[activeStep.index];
            if (!step) return null;
            return (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2 pr-8">
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      环节 {activeStep.index + 1} / {activeStep.flow.steps.length}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{activeStep.flow.name}</span>
                    <span className="inline-flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={activeStep.index <= 0}
                        onClick={() => setActiveStep({ flow: activeStep.flow, index: activeStep.index - 1 })}
                        className="inline-flex h-7 items-center gap-0.5 rounded-md border bg-card px-2 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3 w-3" /> 上一环节
                      </button>
                      <button
                        type="button"
                        disabled={activeStep.index >= activeStep.flow.steps.length - 1}
                        onClick={() => setActiveStep({ flow: activeStep.flow, index: activeStep.index + 1 })}
                        className="inline-flex h-7 items-center gap-0.5 rounded-md border bg-card px-2 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        下一环节 <ChevronRight className="h-3 w-3" />
                      </button>
                    </span>
                  </div>
                  <DialogTitle className="text-base leading-snug">{step.label}</DialogTitle>
                  <DialogDescription className="sr-only">环节详情</DialogDescription>
                </DialogHeader>
                <p className="mt-3 whitespace-pre-wrap text-[13px] leading-6 text-muted-foreground">
                  {step.desc || '该环节暂未登记详细说明。'}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {step.interfaceId && !step.interfaceId.startsWith('FE-') && (
                    <button
                      onClick={() => {
                        if (code) openInterfaceDialog(code, step.interfaceId!, '返回环节详情');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-2 py-1 font-mono text-[11px] text-sky-700 transition-colors hover:bg-sky-500/10"
                    >
                      <Network className="h-3 w-3" /> 查看接口档案 {step.interfaceId}
                    </button>
                  )}
                  {step.changeNo && (
                    <button
                      onClick={() => {
                        if (code) openChangeDialog(code, step.changeNo!, false, '返回环节详情');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2 py-1 font-mono text-[11px] text-primary transition-colors hover:bg-primary/10"
                    >
                      <GitCommitHorizontal className="h-3 w-3" /> 查看变更记录 {step.changeNo}
                    </button>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* 新增/编辑链路弹框（管理员） */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <DialogTitle>{editing === 'new' ? '新增业务链路' : '编辑业务链路'}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div>
              <label className="mb-1 block text-xs font-medium">链路名称</label>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="如：文档问答主链路" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">一句话说明</label>
              <textarea
                value={draft.summary}
                onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                rows={2}
                placeholder="用一句话讲清这条链路做什么"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">环节（按顺序）</label>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-[11px]"
                  onClick={() => setDraft((d) => ({ ...d, steps: [...d.steps, { label: '', desc: '', interfaceId: '', changeNo: '' }] }))}
                >
                  <Plus className="h-3 w-3" /> 添加环节
                </Button>
              </div>
              {draft.steps.map((s, i) => (
                <div key={i} className="space-y-2 rounded-lg border bg-muted/20 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-primary">环节 {i + 1}</span>
                    <button
                      onClick={() => setDraft((d) => ({ ...d, steps: d.steps.filter((_, j) => j !== i) }))}
                      className="text-[11px] text-muted-foreground hover:text-destructive"
                    >
                      删除环节
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <Input value={s.label} onChange={(e) => patchStep(i, { label: e.target.value })} placeholder="环节名称" className="h-8 text-xs" />
                    <Input value={s.interfaceId} onChange={(e) => patchStep(i, { interfaceId: e.target.value })} placeholder="关联接口ID" className="h-8 font-mono text-xs" />
                    <Input value={s.changeNo} onChange={(e) => patchStep(i, { changeNo: e.target.value })} placeholder="关联变更号" className="h-8 font-mono text-xs" />
                  </div>
                  <Input value={s.desc} onChange={(e) => patchStep(i, { desc: e.target.value })} placeholder="环节说明：做什么、产出什么" className="h-8 text-xs" />
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>取消</Button>
            <Button
              size="sm"
              disabled={saving || !draft.name.trim() || !draft.steps.some((s) => s.label.trim())}
              onClick={() => void saveFlow()}
            >
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
