import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';

/** 架构决策（ADR）：每个关键选择都记下"决策是什么、为什么这么选" */
export default function ProjectAdr() {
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

  const adrs = scope.project.adrs ?? [];

  return (
    <WikiPage
      eyebrow="架构"
      title="架构决策"
      lead="记录项目里每个关键选择：当时选了什么、为什么这么选、放弃了什么替代方案。接手时先看这里，能避免把前人踩过的坑再踩一遍。"
      meta={<span>{adrs.length} 条决策</span>}
    >
      {adrs.length === 0 ? (
        <WikiEmpty
          title="还没有登记架构决策"
          hint="新建项目时可在表单里填写，或导入 JSON 的 adrs 字段（code / title / decision / reason）补充。"
        />
      ) : (
      <div className="space-y-4">
        {adrs.map((a) => (
          <article key={a.code} className="rounded-2xl border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-700">
                {a.code}
              </span>
              <h2 className="text-[16px] font-semibold leading-6 tracking-tight">{a.title}</h2>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-[56px_1fr] gap-3 sm:grid-cols-[64px_1fr]">
                <span className="pt-0.5 text-xs font-semibold text-muted-foreground">决策</span>
                <p className="text-[14px] leading-7">{a.decision}</p>
              </div>
              <div className="grid grid-cols-[56px_1fr] gap-3 sm:grid-cols-[64px_1fr]">
                <span className="pt-0.5 text-xs font-semibold text-muted-foreground">原因</span>
                <p className="text-[14px] leading-7 text-muted-foreground">{a.reason}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
      )}
    </WikiPage>
  );
}
