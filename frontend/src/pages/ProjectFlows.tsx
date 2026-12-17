import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronRight, GitCommitHorizontal, Network, Workflow } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { PageShotGallery } from '@/components/features/PageShotGallery';
import { getProjectScope } from '@/lib/project';
import { formatDateTime, cn } from '@/lib/utils';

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
  const scope = useMemo(() => getProjectScope(code), [code]);
  const [active, setActive] = useState<string | null>(null);
  const openFlow = searchParams.get('open') ?? '';

  // 从智能助手/检索结果带 ?open=链路ID 进入时，滚动定位到该链路
  useEffect(() => {
    if (!openFlow) return;
    const timer = window.setTimeout(() => {
      document.getElementById(`flow-${openFlow}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [openFlow]);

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
      { id: 'flow-screenshots', label: '页面截图' },
    ],
    [flows],
  );

  return (
    <WikiPage
      eyebrow="业务"
      title="业务链路"
      lead="只展示可信链路：架构链路来自真实技术结构，业务流程链路由人工或助手基于档案定义；旧的“页面清单伪装成链路”已隐藏。点任一环节展开说明与关联档案。"
      meta={<span>{flows.length} 条链路</span>}
      toc={toc}
    >
      {flows.length === 0 ? (
        <WikiEmpty
          title="还没有登记业务链路"
          hint="该项目暂未定义可信的业务流程链路。可以让智能助手基于真实接口与变更档案生成，或手工补充；仅按页面路径分组的清单不会被当作链路展示。"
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
                            const isActive = active === key;
                            return (
                              <button
                                key={key}
                                onClick={() => setActive(isActive ? null : key)}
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

                {/* 下钻层：默认折叠，点节点才展开 */}
                <div className="border-t px-5 py-3">
                  {active && active.startsWith(`${flow.id}-`) ? (
                    (() => {
                      const index = Number(active.slice(flow.id.length + 1));
                      const step = flow.steps[index];
                      if (!step) return null;
                      return (
                        <div className="rounded-xl border bg-muted/30 p-4">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="font-mono text-[11px] font-semibold text-primary">环节 {index + 1} / {total}</span>
                            <span className="text-[13px] font-medium">{step.label}</span>
                            <button
                              onClick={() => setActive(null)}
                              className="ml-auto text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              收起
                            </button>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-[13px] leading-6 text-muted-foreground">
                            {step.desc || '该环节暂未登记详细说明。'}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {step.interfaceId && !step.interfaceId.startsWith('FE-') && (
                              <button
                                onClick={() => navigate(`${base}/interfaces?open=${encodeURIComponent(step.interfaceId!)}`, { state: { backOnClose: true, backLabel: '返回业务链路' } })}
                                className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-2 py-1 font-mono text-[11px] text-sky-700 transition-colors hover:bg-sky-500/10"
                              >
                                <Network className="h-3 w-3" /> 查看接口档案 {step.interfaceId}
                              </button>
                            )}
                            {step.changeNo && (
                              <button
                                onClick={() => navigate(`${base}/changes?open=${encodeURIComponent(step.changeNo!)}`, { state: { backOnClose: true, backLabel: '返回业务链路' } })}
                                className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2 py-1 font-mono text-[11px] text-primary transition-colors hover:bg-primary/10"
                              >
                                <GitCommitHorizontal className="h-3 w-3" /> 查看变更记录 {step.changeNo}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Workflow className="h-3.5 w-3.5" /> 点击上方任一环节，查看说明与关联档案
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <section id="flow-screenshots" className="scroll-mt-24 rounded-2xl border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold">业务功能页面截图</h2>
          <span className="text-[11px] text-muted-foreground">进入各业务页面后自动抓取，点缩略图看大图</span>
        </div>
        <PageShotGallery projectCode={code} />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
        <div className="text-[13px] text-muted-foreground">链路里的每个环节都能在接口档案里查到业务规则与字段字典。</div>
        <button
          onClick={() => navigate(`${base}/interfaces`)}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          打开接口档案 <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </WikiPage>
  );
}
