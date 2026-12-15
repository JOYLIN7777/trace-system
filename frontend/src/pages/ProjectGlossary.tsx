import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, MessageCircleQuestion } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { useUIStore } from '@/stores/ui';
import { getProjectScope } from '@/lib/project';

/** 术语表：把项目里反复出现的黑话逐条解释清楚，可一键交给助手查相关 */
export default function ProjectGlossary() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const askAssistant = useUIStore((s) => s.askAssistant);
  const scope = useMemo(() => getProjectScope(code), [code]);

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const base = `/projects/${code}`;
  const glossary = scope.project.glossary ?? [];

  return (
    <WikiPage
      eyebrow="开始"
      title="术语表"
      lead="项目里会反复出现的黑话与专有名词，先把它们扫清，再看接口和变更会顺畅很多。点卡片右上角的「问助手」可以直接查它在项目里的所有出现位置。"
      meta={<span>{glossary.length} 条术语</span>}
    >
      {glossary.length === 0 ? (
        <WikiEmpty
          title="还没有登记术语"
          hint="新建项目时可按「术语 | 含义」逐行填写，或导入 JSON 的 glossary 字段补充。"
        />
      ) : (
      <div className="grid gap-3 sm:grid-cols-2">
        {glossary.map((g) => (
          <div key={g.term} className="group rounded-xl border bg-card p-4 transition-colors hover:border-primary/30">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-semibold tracking-tight">{g.term}</h3>
              <button
                onClick={() => askAssistant(`术语「${g.term}」是什么意思？在哪些接口或变更里出现过？`)}
                title="交给知识助手查相关接口与变更"
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-all hover:bg-primary/5 hover:text-primary group-hover:opacity-100"
              >
                <MessageCircleQuestion className="h-3 w-3" /> 问助手
              </button>
            </div>
            <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{g.meaning}</p>
          </div>
        ))}
      </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
        <div className="text-[13px] text-muted-foreground">术语看完了，按导读顺序继续往下读。</div>
        <button
          onClick={() => navigate(`${base}/guide`)}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          回到 8 步导读 <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </WikiPage>
  );
}
