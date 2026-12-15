import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 解析后的统一 diff 行 */
interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'hunk' | 'meta';
  text: string;
}

interface DiffFile {
  name: string;
  lines: DiffLine[];
  add: number;
  del: number;
}

/** 解析统一 diff 文本（git diff / GitHub patch 拼装结果），按文件拆分 */
export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  const open = (name: string): DiffFile => {
    const f: DiffFile = { name, lines: [], add: 0, del: 0 };
    files.push(f);
    return f;
  };
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith('diff --git ')) {
      const m = / b\/(.+)$/.exec(raw);
      cur = open(m ? m[1].replace(/^"|"$/g, '') : raw.slice(11).trim());
      continue;
    }
    if (!cur) {
      // 没有 diff --git 头时，用 --- / +++ 推断文件名
      if (raw.startsWith('+++ ')) {
        const name = raw.slice(4).replace(/^b\//, '').trim();
        cur = open(name === '/dev/null' ? '(未知文件)' : name);
      }
      continue;
    }
    if (raw.startsWith('--- ') || raw.startsWith('+++ ') || raw.startsWith('index ') || raw.startsWith('new file') || raw.startsWith('deleted file') || raw.startsWith('similarity') || raw.startsWith('rename ')) {
      // 文件头元信息不逐行展示
      continue;
    }
    if (raw.startsWith('@@')) {
      cur.lines.push({ kind: 'hunk', text: raw });
    } else if (raw.startsWith('+')) {
      cur.lines.push({ kind: 'add', text: raw });
      cur.add++;
    } else if (raw.startsWith('-')) {
      cur.lines.push({ kind: 'del', text: raw });
      cur.del++;
    } else if (raw.startsWith('\\')) {
      cur.lines.push({ kind: 'meta', text: raw });
    } else if (raw === '') {
      // 忽略文件之间的空行（上下文空行在 diff 里以单个空格开头）
    } else {
      cur.lines.push({ kind: 'ctx', text: raw });
    }
  }
  return files.filter((f) => f.lines.length > 0);
}

const LINE_CLASS: Record<DiffLine['kind'], string> = {
  add: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  del: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  hunk: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  ctx: 'text-foreground/80',
  meta: 'text-muted-foreground italic',
};

const MAX_LINES_PER_FILE = 500;

/** 统一 diff 展示：按文件分块、逐行红绿高亮、显示增删行数；文件较多/较大时自动截断并提示 */
export function UnifiedDiffView({ diff }: { diff: string }) {
  const files = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (files.length === 0) {
    return (
      <div className="rounded-md border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">
        diff 内容为空或格式无法解析
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {files.map((f, fi) => {
        const isCollapsed = !!collapsed[`${fi}`];
        const shown = isCollapsed ? [] : f.lines.slice(0, MAX_LINES_PER_FILE);
        const truncated = f.lines.length > MAX_LINES_PER_FILE;
        return (
          <div key={`${f.name}-${fi}`} className="overflow-hidden rounded-lg border bg-card">
            <button
              type="button"
              onClick={() => setCollapsed((c) => ({ ...c, [`${fi}`]: !c[`${fi}`] }))}
              className="flex w-full items-center gap-2 border-b bg-muted/30 px-3 py-2 text-left transition-colors hover:bg-muted/50"
            >
              {isCollapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] font-medium">{f.name}</span>
              {f.add > 0 && <span className="shrink-0 font-mono text-[11px] font-semibold text-emerald-600">+{f.add}</span>}
              {f.del > 0 && <span className="shrink-0 font-mono text-[11px] font-semibold text-rose-600">-{f.del}</span>}
            </button>
            {!isCollapsed && (
              <div className="overflow-x-auto">
                <pre className="min-w-max py-1 font-mono text-[11.5px] leading-[1.6]">
                  {shown.map((l, li) => (
                    <div key={li} className={cn('px-3 whitespace-pre', LINE_CLASS[l.kind])}>
                      {l.text || ' '}
                    </div>
                  ))}
                  {truncated && (
                    <div className="px-3 py-1.5 text-[11px] text-muted-foreground">
                      … 该文件 diff 共 {f.lines.length} 行，仅展示前 {MAX_LINES_PER_FILE} 行（完整内容可在源码仓库执行 git show 查看）
                    </div>
                  )}
                </pre>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
