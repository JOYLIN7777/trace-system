import { ListOrdered, CircleDot, Info } from 'lucide-react';
import { MarkdownLite } from '@/components/features/MarkdownLite';

/**
 * 运维手册内容格式化：把长文本智能拆成结构化展示。
 * 解析规则：
 *  1. 以"1. xxx；2. xxx；"格式 → 编号步骤列表
 *  2. 以"；"分隔且含多个"：" → 键值对要点
 *  3. 其余 → 分句列表 + 补充说明
 * 真实场景后端应返回结构化steps字段，此处做展示层兜底解析。
 */
export function RunbookContent({ content }: { content: string }) {
  if (!content) return <p className="text-sm text-muted-foreground">暂无内容</p>;

  // 含 Markdown 语法（标题 / 表格 / 引用 / 粗体 / 代码块）时直接用通用 Markdown 渲染，避免被拆句规则打乱
  if (/(^|\n)\s*(#{1,4}\s|```|>|\|.+\|)|(\*\*[^*]+\*\*)/.test(content)) {
    return <MarkdownLite text={content} className="space-y-2.5 text-[13px] leading-7" />;
  }

  // 规则1：识别"1.xxx 2.xxx"编号步骤（支持中文/英文句点）
  const stepMatches = content.match(/\d+[.、．]\s*[^；;。]+/g);
  if (stepMatches && stepMatches.length >= 2) {
    const steps = stepMatches.map((s) => s.replace(/^\d+[.、．]\s*/, '').trim());
    // 末尾可能有一段补充说明（最后一个步骤之后、不在编号内的部分）
    const lastIdx = content.lastIndexOf(stepMatches[stepMatches.length - 1]);
    const tail = content.slice(lastIdx + stepMatches[stepMatches.length - 1].length).replace(/^[；;。，,]\s*/, '').trim();

    return (
      <div className="space-y-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ListOrdered className="h-4 w-4 text-primary" /> 操作步骤
        </div>
        <ol className="space-y-3">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-3 rounded-md border bg-card p-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{i + 1}</span>
              <p className="pt-0.5 text-sm leading-relaxed">{step}</p>
            </li>
          ))}
        </ol>
        {tail && (
          <div className="flex gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs leading-relaxed">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            <span>{tail}</span>
          </div>
        )}
      </div>
    );
  }

  // 规则2/3：按分号拆条目，每条再看是否"键：值"
  const segments = content
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    return <p className="text-sm leading-relaxed">{content}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <CircleDot className="h-4 w-4 text-primary" /> 关键要点
      </div>
      <ul className="space-y-2.5">
        {segments.map((seg, i) => {
          const colonIdx = seg.indexOf('：');
          if (colonIdx > 0) {
            const key = seg.slice(0, colonIdx).trim();
            const value = seg.slice(colonIdx + 1).trim();
            return (
              <li key={i} className="rounded-md border bg-card p-3">
                <div className="text-xs font-semibold text-primary">{key}</div>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{value}</p>
              </li>
            );
          }
          return (
            <li key={i} className="flex gap-2.5 rounded-md border bg-card p-3 text-sm leading-relaxed">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>{seg}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
