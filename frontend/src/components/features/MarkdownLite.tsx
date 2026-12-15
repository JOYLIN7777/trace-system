import type { ReactNode } from 'react';

/** 行内格式：`code` 与 **加粗** */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('`')) {
      out.push(
        <code key={`${keyPrefix}-c${k++}`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.86em]">
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(
        <strong key={`${keyPrefix}-b${k++}`} className="font-semibold text-foreground">
          {tok.slice(2, -2)}
        </strong>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * 轻量 Markdown 渲染（助手回答用）：标题、无序/有序列表、代码块、行内代码、加粗、段落。
 * 不引第三方依赖，避免包体积膨胀。
 */
export function MarkdownLite({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (/^\s*```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-md border bg-muted/50 p-2.5 font-mono text-[11px] leading-5"
        >
          {buf.join('\n')}
        </pre>,
      );
      continue;
    }

    // 标题
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(
        <div key={key++} className={h[1].length <= 2 ? 'mt-2.5 text-[14px] font-semibold' : 'mt-2 text-[13px] font-semibold'}>
          {inline(h[2], `h${key}`)}
        </div>,
      );
      i++;
      continue;
    }

    // 无序列表
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="space-y-1">
          {items.map((it, j) => (
            <li key={j} className="flex gap-1.5">
              <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-primary" />
              <span className="min-w-0 flex-1">{inline(it, `u${key}-${j}`)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // 有序列表
    if (/^\s*\d+[.、)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.、)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="space-y-1">
          {items.map((it, j) => (
            <li key={j} className="flex gap-1.5">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                {j + 1}
              </span>
              <span className="min-w-0 flex-1">{inline(it, `o${key}-${j}`)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // 空行
    if (!line.trim()) {
      i++;
      continue;
    }

    // 普通段落（合并连续文本行）
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|\s*[-*•]\s+|\s*\d+[.、)]\s+)/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={key++} className="whitespace-pre-wrap">
        {inline(buf.join('\n'), `p${key}`)}
      </p>,
    );
  }

  return <div className="space-y-1.5 text-[13px] leading-6">{blocks.length > 0 ? blocks : text}</div>;
}
