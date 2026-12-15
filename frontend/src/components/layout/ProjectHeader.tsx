import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Search, Sparkles, PanelRightClose } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/ui';
import { getProject } from '@/lib/project';

const PAGE_TITLE: Array<{ suffix: string; label: string }> = [
  { suffix: '/guide', label: '8步导读' },
  { suffix: '/glossary', label: '术语表' },
  { suffix: '/flows', label: '业务链路' },
  { suffix: '/interfaces', label: '接口档案' },
  { suffix: '/changes', label: '变更记录' },
  { suffix: '/architecture', label: '系统架构' },
  { suffix: '/adr', label: '架构决策' },
  { suffix: '/setup', label: '本地启动' },
  { suffix: '/deps', label: '依赖与账号' },
  { suffix: '/selfcheck', label: '自测验收' },
  { suffix: '/ops', label: '运维手册' },
  { suffix: '/search', label: '问题搜索' },
];

/** 项目内顶栏：面包屑 + 常驻搜索框 + 问助手入口 */
export function ProjectHeader({ code }: { code: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const aiOpen = useUIStore((s) => s.aiOpen);
  const setAiOpen = useUIStore((s) => s.setAiOpen);
  const project = getProject(code);

  const base = `/projects/${code}`;
  const subPath = location.pathname.slice(base.length);
  const currentLabel = PAGE_TITLE.find((p) => subPath === p.suffix || subPath.startsWith(`${p.suffix}/`))?.label ?? '项目概览';

  const urlQ = searchParams.get('q') ?? '';
  const [qInput, setQInput] = useState(urlQ);

  useEffect(() => {
    if (subPath === '/search') setQInput(urlQ);
  }, [urlQ, subPath]);

  function submit(value: string) {
    const v = value.trim();
    navigate(v ? `${base}/search?q=${encodeURIComponent(v)}` : `${base}/search`);
  }

  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
      <div className="flex h-14 items-center gap-3 px-5 sm:px-8">
        {/* 面包屑 */}
        <nav className="flex min-w-0 items-center gap-1 text-[13px]">
          <Link to="/" className="hidden shrink-0 text-muted-foreground transition-colors hover:text-primary sm:inline">
            项目列表
          </Link>
          <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/50 sm:inline" />
          <Link to={base} className="truncate text-muted-foreground transition-colors hover:text-primary">
            {project?.projectName ?? code}
          </Link>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
          <span className="shrink-0 font-medium text-foreground">{currentLabel}</span>
        </nav>

        {/* 搜索 + 问助手 */}
        <div className="ml-auto flex items-center gap-2">
          <form
            className="relative hidden w-64 sm:block md:w-80"
            onSubmit={(e) => {
              e.preventDefault();
              submit(qInput);
            }}
          >
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="搜问题、接口、变更…"
              className="h-9 rounded-full border-transparent bg-muted/60 pl-8 pr-10 text-[13px] shadow-none focus-visible:border-primary/40 focus-visible:bg-card"
            />
            <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border bg-card px-1 font-mono text-[10px] text-muted-foreground lg:block">
              ↵
            </kbd>
          </form>
          <Button
            size="sm"
            variant="outline"
            className="h-9 shrink-0 gap-1.5 rounded-full px-3.5 text-[13px]"
            onClick={() => setAiOpen(!aiOpen)}
            title={aiOpen ? '收起右侧知识助手' : '在右侧打开知识助手（不遮挡页面）'}
          >
            {aiOpen ? <PanelRightClose className="h-3.5 w-3.5 text-primary" /> : <Sparkles className="h-3.5 w-3.5 text-primary" />}
            {aiOpen ? '收起助手' : '问助手'}
          </Button>
        </div>
      </div>
    </header>
  );
}
