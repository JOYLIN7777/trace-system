import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';

/** 本地启动：按顺序执行每一步，把项目从零跑起来 */
export default function ProjectSetup() {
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

  const steps = scope.project.setupSteps ?? [];

  return (
    <WikiPage
      eyebrow="上手"
      title="本地启动"
      lead="按顺序执行下面的步骤，就能在本机把项目跑起来。每步都是完整的一条动作，照着做即可。"
      meta={<span>共 {steps.length} 步</span>}
    >
      {steps.length === 0 ? (
        <WikiEmpty
          title="还没有填写本地启动步骤"
          hint="新建项目时可在表单里按「每行一步」填写，或导入 JSON 的 setupSteps 字段补充。"
        />
      ) : (
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={i} className="flex gap-4 rounded-xl border bg-card p-4 sm:p-5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[13px] font-bold text-primary">
                {i + 1}
              </span>
              <p className="min-w-0 flex-1 break-words pt-1 text-[14px] leading-7">{s}</p>
            </li>
          ))}
        </ol>
      )}

      <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-[13px] leading-6 text-muted-foreground">
        <span className="font-semibold text-foreground">注意：</span>
        API Key 与 JWT 密钥一律通过环境变量注入，不落文件、不进 Git；生产环境务必替换演示密码与内置 Demo 密钥。
      </div>
    </WikiPage>
  );
}
