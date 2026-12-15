import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, GitCommitHorizontal, Network, Scale } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';

/** 自测验收：题目 + 答案 + 依据 全部直接罗列，依据可点直达对应档案 */
export default function ProjectSelfcheck() {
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

  const { selfChecks } = scope;
  const base = `/projects/${code}`;

  /** 依据编号 → 对应页面 */
  function refTarget(ref: string): string {
    if (ref.startsWith('CHG-')) return `${base}/changes?open=${encodeURIComponent(ref)}`;
    if (ref.startsWith('API-')) return `${base}/interfaces?open=${encodeURIComponent(ref)}`;
    if (ref.startsWith('ADR-')) return `${base}/adr`;
    return base;
  }

  return (
    <WikiPage
      eyebrow="上手"
      title="自测验收"
      lead="看完导读后，不看资料回答下面这些问题。答不上来就点「依据」回到对应档案重读，全部答得上就说明你可以独立接手了。"
      meta={<span>{selfChecks.length} 道题</span>}
    >
      {selfChecks.length === 0 ? (
        <WikiEmpty
          title="该项目还没有自测题"
          hint="自测题目前来自内置样例项目；自建项目可以先按「8 步导读」逐页阅读，后续接入服务端后支持按项目档案自动出题。"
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
                <h2 className="text-[15px] font-semibold leading-6">{item.question}</h2>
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
                          onClick={() => navigate(refTarget(ref))}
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
    </WikiPage>
  );
}
