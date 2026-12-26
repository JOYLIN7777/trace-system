import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * 轻量但完整的 Markdown 渲染（助手回答 / 运维手册 / 详情正文通用）：
 * 支持标题、段落（保留换行与 <br>）、粗体、斜体、删除线、行内代码、链接（外链新窗口 / 站内链接应用内跳转）、
 * 代码块、引用块（可嵌套列表）、无序/有序列表（按缩进嵌套）、GFM 表格、分割线。
 * 不引第三方依赖，避免包体积膨胀；全部输出 React 节点，天然防 XSS。
 */

/** 链接：外链新窗口打开；站内路径（/projects/...）走前端路由，不刷新页面 */
function MdLink({ href, children }: { href: string; children: ReactNode }) {
  const navigate = useNavigate();
  const cls = 'text-primary underline underline-offset-2 break-all';
  const isInternal = href.startsWith('/') && !href.startsWith('//');
  if (!isInternal) {
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" className={cls}>
        {children}
      </a>
    );
  }
  return (
    <a
      href={href}
      className={cls}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}

export interface PlatformCitationLike {
  title?: string;
  url?: string;
  snippet?: string;
}

interface CitationRenderOptions {
  citations?: Record<string, PlatformCitationLike>;
  onCitationClick?: (citationId: string) => void;
}

/** 行内格式：`code`、**加粗**、*斜体*、~~删除线~~、[文字](链接)、[cN] 引用角标、<br> 换行 */
function inline(text: string, keyPrefix: string, depth = 0, cite?: CitationRenderOptions): ReactNode[] {
  const out: ReactNode[] = [];
  // 先统一换行标签，便于后面按行拆分
  const normalized = text.replace(/<br\s*\/?>/gi, '\n');
  // 链接与行内代码排在引用角标前面：确保 `[c1]` 行内代码与 [c1](url) 链接不被误判为角标
  const re = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\[[^\]]+\]\([^)\s]+\)|\[([cC]\d+)\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  const pushPlain = (s: string) => {
    if (!s) return;
    const parts = s.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) out.push(<br key={`${keyPrefix}-br${k++}`} />);
      if (part) out.push(part);
    });
  };

  while ((m = re.exec(normalized))) {
    if (m.index > last) pushPlain(normalized.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('`')) {
      out.push(
        <code key={`${keyPrefix}-c${k++}`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.86em] break-all">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**') || tok.startsWith('__')) {
      const inner = tok.slice(2, -2);
      out.push(
        <strong key={`${keyPrefix}-b${k++}`} className="font-semibold text-foreground">
          {depth < 2 ? inline(inner, `${keyPrefix}-bi${k}`, depth + 1, cite) : inner}
        </strong>,
      );
    } else if (tok.startsWith('~~')) {
      out.push(
        <del key={`${keyPrefix}-s${k++}`} className="text-muted-foreground">
          {tok.slice(2, -2)}
        </del>,
      );
    } else if (/^\[[cC]\d+\]$/.test(tok)) {
      const cid = tok.slice(1, -1).toLowerCase();
      const citation = cite?.citations?.[cid];
      const onCitationClick = cite?.onCitationClick;
      if (citation && onCitationClick) {
        out.push(
          <button
            key={`${keyPrefix}-cite${k++}`}
            type="button"
            className="mx-0.5 inline-flex items-center rounded-md bg-primary/10 px-1 py-0.5 text-[10.5px] font-semibold leading-none text-primary hover:bg-primary/20 align-baseline"
            title={`参考来源：${citation.title || cid}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onCitationClick(cid);
            }}
          >
            {`[${cid.slice(1)}]`}
          </button>,
        );
      } else {
        // 未命中真实引用（如历史脏数据里的假 [c1]）时保持原样纯文本
        out.push(tok);
      }
    } else {
      // 链接 [文字](url)：外链新窗口，站内相对路径走应用内路由
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      if (lm) {
        out.push(
          <MdLink key={`${keyPrefix}-a${k++}`} href={lm[2]}>
            {depth < 2 ? inline(lm[1], `${keyPrefix}-li${k}`, depth + 1, cite) : lm[1]}
          </MdLink>,
        );
      } else {
        out.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < normalized.length) pushPlain(normalized.slice(last));
  return out;
}

/** 把 GFM 表格行拆成单元格（支持转义 \| 与行内代码中的 |） */
function splitTableRow(line: string): string[] {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') inCode = !inCode;
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function isTableStart(lines: string[], i: number): boolean {
  return lines[i].includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]);
}

function isBlockStart(line: string): boolean {
  return (
    /^\s*```/.test(line) ||
    /^#{1,4}\s+/.test(line) ||
    /^\s*>/.test(line) ||
    /^\s*([-*•]|\d+[.、)])\s+/.test(line) ||
    /^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)
  );
}

/** 解析列表（支持按缩进嵌套）；返回渲染节点与下一个待处理行号 */
function parseList(
  lines: string[],
  start: number,
  keyBase: string,
  depth: number,
  cite?: CitationRenderOptions,
): { node: ReactNode; next: number } {
  const first = lines[start];
  const indentOf = (s: string) => s.match(/^\s*/)?.[0].length ?? 0;
  const baseIndent = indentOf(first);
  const ordered = /^\s*\d+[.、)]\s+/.test(first);
  const itemRe = ordered ? /^(\s*)\d+[.、)]\s+(.*)$/ : /^(\s*)[-*•]\s+(.*)$/;
  const items: Array<{ text: string; children: ReactNode[] }> = [];
  let i = start;
  let idx = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // 空行后如果仍是同级列表项则继续，否则结束
      const nxt = lines[i + 1];
      if (nxt && itemRe.test(nxt) && indentOf(nxt) === baseIndent) {
        i++;
        continue;
      }
      break;
    }
    const m = itemRe.exec(line);
    if (!m) break;
    const ind = m[1].length;
    if (ind < baseIndent) break;
    if (ind > baseIndent) {
      // 不应发生（由上层处理嵌套），跳过避免死循环
      i++;
      continue;
    }
    const text = m[2];
    i++;
    // 收集子列表（缩进更深的连续列表项）
    const children: ReactNode[] = [];
    while (i < lines.length) {
      const l2 = lines[i];
      if (!l2.trim()) break;
      const l2Indent = indentOf(l2);
      if (l2Indent > baseIndent && /^\s*([-*•]|\d+[.、)])\s+/.test(l2)) {
        const sub = parseList(lines, i, `${keyBase}-${idx}-`, depth + 1, cite);
        children.push(sub.node);
        i = sub.next;
      } else if (l2Indent > baseIndent && !/^\s*([-*•]|\d+[.、)])\s+/.test(l2)) {
        // 列表项的续行：并入当前项文字
        items[items.length - 1] && (items[items.length - 1].text += `\n${l2.trim()}`);
        i++;
      } else {
        break;
      }
    }
    items.push({ text, children });
    idx++;
  }

  const node = ordered ? (
    <ol key={keyBase} className="my-1.5 space-y-1.5 pl-0.5">
      {items.map((it, j) => (
        <li key={j} className="flex gap-2.5">
          <span className="mt-[3px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold leading-none text-primary">
            {j + 1}
          </span>
          <span className="min-w-0 flex-1 leading-6">
            {inline(it.text, `${keyBase}-o${j}`, 0, cite)}
            {it.children}
          </span>
        </li>
      ))}
    </ol>
  ) : (
    <ul key={keyBase} className="my-1.5 space-y-1.5 pl-0.5">
      {items.map((it, j) => (
        <li key={j} className="flex gap-2.5">
          <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
          <span className="min-w-0 flex-1 leading-6">
            {inline(it.text, `${keyBase}-u${j}`, 0, cite)}
            {it.children}
          </span>
        </li>
      ))}
    </ul>
  );
  return { node, next: i };
}

function renderBlocks(lines: string[], keyPrefix: string, depth = 0, cite?: CitationRenderOptions): ReactNode[] {
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const nextKey = () => `${keyPrefix}-${key++}`;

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
          key={nextKey()}
          className="my-1.5 overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-[11px] leading-5"
        >
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // 分割线
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      blocks.push(<hr key={nextKey()} className="my-3 border-border" />);
      i++;
      continue;
    }

    // 标题
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const lvl = h[1].length;
      blocks.push(
        <div
          key={nextKey()}
          className={
            lvl <= 2
              ? 'mt-3 mb-1 text-[14px] font-semibold leading-6 tracking-tight first:mt-0'
              : 'mt-2.5 mb-1 text-[13px] font-semibold leading-6 first:mt-0'
          }
        >
          {inline(h[2].replace(/\s*#+\s*$/, ''), `h${key}`, 0, cite)}
        </div>,
      );
      i++;
      continue;
    }

    // 表格（GFM）
    if (isTableStart(lines, i)) {
      const header = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={nextKey()} className="my-2 overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-left text-[12px] leading-5">
            <thead className="bg-muted/60">
              <tr>
                {header.map((c, ci) => (
                  <th key={ci} className="border-b border-r px-2.5 py-2 font-semibold text-foreground last:border-r-0">
                    {inline(c, `th${key}-${ci}`, 0, cite)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r, ri) => (
                <tr key={ri} className="align-top">
                  {header.map((_, ci) => (
                    <td key={ci} className="border-r px-2.5 py-2 leading-5 last:border-r-0">
                      {inline(r[ci] ?? '', `td${key}-${ri}-${ci}`, 0, cite)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 引用块（> 开头，连续多行合并；块内支持列表与表格）
    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={nextKey()}
          className="my-1.5 rounded-r-lg border-l-[3px] border-primary/50 bg-primary/[0.04] px-3.5 py-2.5 text-foreground/90"
        >
          {depth < 2 ? renderBlocks(buf, `${keyPrefix}-q${key}`, depth + 1, cite) : <span>{buf.join('\n')}</span>}
        </blockquote>,
      );
      continue;
    }

    // 列表（无序 / 有序，支持嵌套）
    if (/^\s*([-*•]|\d+[.、)])\s+/.test(line)) {
      const res = parseList(lines, i, nextKey(), depth, cite);
      blocks.push(res.node);
      i = res.next;
      continue;
    }

    // 空行
    if (!line.trim()) {
      i++;
      continue;
    }

    // 普通段落（合并连续文本行；遇到任何块级语法或空行结束）
    const buf: string[] = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !isTableStart(lines, i)) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={nextKey()} className="my-1 leading-6 break-words">
        {inline(buf.join('\n'), `p${key}`, 0, cite)}
      </p>,
    );
  }
  return blocks;
}

/**
 * 轻量 Markdown 渲染组件。
 * 默认字号 13px、行高 1.65；外层间距统一由 space-y 控制，列表项之间留足间距避免挤在一起。
 */
export function MarkdownLite({
  text,
  className,
  citations,
  onCitationClick,
}: {
  text: string;
  className?: string;
  citations?: Record<string, PlatformCitationLike>;
  onCitationClick?: (citationId: string) => void;
}) {
  if (!text) return null;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const cite = citations || onCitationClick ? { citations, onCitationClick } : undefined;
  const blocks = renderBlocks(lines, 'md', 0, cite);
  return (
    <div className={className ?? 'space-y-1.5 text-[13px] leading-[1.65]'}>
      {blocks.length > 0 ? blocks : text}
    </div>
  );
}
