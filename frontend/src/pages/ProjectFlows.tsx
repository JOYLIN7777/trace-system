import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, GitCommitHorizontal, Network } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { cn } from '@/lib/utils';

/** 业务链路：把分散的接口串成"一条业务怎么跑通"，步骤纵向编号罗列 */
export default function ProjectFlows() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const scope = useMemo(() => getProjectScope(code), [code]);

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const { flows } = scope;
  const base = `/projects/${code}`;
  /** 右侧快速跳转栏：每条链路一个锚点（多条/长链路时方便定位） */
  const toc = useMemo(
    () =>
      flows.map((flow, fi) => ({
        id: `flow-${flow.id}`,
        label: `${String(fi + 1).padStart(2, '0')} ${flow.name}`,
      })),
    [flows],
  );

  return (
    <WikiPage
      eyebrow="业务"
      title="业务链路"
      lead="把分散的接口串成一条完整的业务：每一步做什么、产出什么，点带编号的标签可直达对应接口档案或变更记录。"
      meta={<span>{flows.length} 条链路</span>}
      toc={toc}
    >
      {flows.length === 0 ? (
        <WikiEmpty
          title="还没有登记业务链路"
          hint="业务链路把分散的接口串成一条完整业务；后续补充链路档案后，这里会按环节编号逐条列出。"
        />
      ) : (
      <div className="space-y-5">
        {flows.map((flow, fi) => (
          <div key={flow.id} id={`flow-${flow.id}`} className="scroll-mt-24 overflow-hidden rounded-2xl border bg-card">
            {/* 链路头 */}
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b bg-muted/20 px-5 py-4">
              <span className="mt-0.5 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                链路 {String(fi + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="text-[15px] font-semibold">{flow.name}</h2>
                  <span className="text-[11px] text-muted-foreground">{flow.steps.length} 个环节</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{flow.summary}</p>
              </div>
            </div>

            {/* 步骤纵向编号 */}
            <ol className="px-5 py-4">
              {flow.steps.map((step, i) => {
                const isLast = i === flow.steps.length - 1;
                return (
                  <li key={i} className={cn('relative flex gap-4', !isLast && 'pb-4')}>
                    {!isLast && <span className="absolute left-[13px] top-8 bottom-0 w-px bg-border" />}
                    <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border bg-card text-[11px] font-semibold text-primary">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium leading-6">{step.label}</span>
                        {step.interfaceId && (
                          <button
                            onClick={() => navigate(`${base}/interfaces?open=${encodeURIComponent(step.interfaceId!)}`)}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 transition-colors hover:bg-sky-500/10"
                            title="查看接口档案"
                          >
                            <Network className="h-2.5 w-2.5" /> {step.interfaceId}
                          </button>
                        )}
                        {step.changeNo && (
                          <button
                            onClick={() => navigate(`${base}/changes?open=${encodeURIComponent(step.changeNo!)}`)}
                            className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary transition-colors hover:bg-primary/10"
                            title="查看变更记录"
                          >
                            <GitCommitHorizontal className="h-2.5 w-2.5" /> {step.changeNo}
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{step.desc}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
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
    </WikiPage>
  );
}
