import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { KeyRound, Plug } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';

/** 依赖与账号：外部依赖清单 + 账号与权限入口 */
export default function ProjectDeps() {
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

  const deps = scope.project.dependencies ?? [];

  return (
    <WikiPage
      eyebrow="上手"
      title="依赖与账号"
      lead="项目依赖了哪些外部服务、账号从哪里申请、权限怎么控制——上线或本地联调前先把这些准备好。"
      meta={<span>{deps.length} 项外部依赖</span>}
      toc={[
        { id: 'deps', label: '外部依赖' },
        { id: 'access', label: '账号与权限' },
      ]}
    >
      <WikiSection id="deps" title="外部依赖" hint="缺任何一项都跑不起来">
        {deps.length === 0 ? (
          <WikiEmpty
            title="还没有登记外部依赖"
            hint="新建项目时可按「每行一项」填写依赖与账号，或导入 JSON 的 dependencies 字段补充。"
          />
        ) : (
          <div className="space-y-2.5">
            {deps.map((d) => (
              <div key={d} className="flex items-start gap-3 rounded-xl border bg-card p-4">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Plug className="h-3.5 w-3.5" />
                </span>
                <p className="min-w-0 flex-1 text-[13px] leading-6">{d}</p>
              </div>
            ))}
          </div>
        )}
      </WikiSection>

      <WikiSection id="access" title="账号与权限" hint="演示账号与生产注意事项">
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
            <KeyRound className="h-3.5 w-3.5" />
          </span>
          <p className="min-w-0 flex-1 text-[14px] leading-7">
            {scope.project.accessEntry || '还没有登记访问入口与账号信息，可在新建项目时填写，或导入 JSON 的 accessEntry 字段补充。'}
          </p>
        </div>
      </WikiSection>
    </WikiPage>
  );
}
