import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, MessageCircleQuestion, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { WikiPage, WikiEmpty } from '@/components/wiki/WikiPage';
import { useUIStore } from '@/stores/ui';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';

/** 术语表：把项目里反复出现的黑话逐条解释清楚，可一键交给助手查相关 */
export default function ProjectGlossary() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const askAssistant = useUIStore((s) => s.askAssistant);
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState({ term: '', meaning: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor(idx?: number) {
    const list = scope?.project.glossary ?? [];
    if (typeof idx === 'number') {
      setEditing(idx);
      setDraft({ term: list[idx].term, meaning: list[idx].meaning });
    } else {
      setEditing('new');
      setDraft({ term: '', meaning: '' });
    }
  }

  async function saveEntry() {
    if (!code || !draft.term.trim()) return;
    setSaving(true);
    try {
      await editProject(code, (cur) => {
        const list = cur.glossary ?? [];
        const entry = { term: draft.term.trim(), meaning: draft.meaning };
        if (editing === 'new') return { glossary: [...list, entry] };
        return { glossary: list.map((g, i) => (i === editing ? entry : g)) };
      }, '术语已保存');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry(idx: number) {
    if (!code || !window.confirm('确定删除这条术语？')) return;
    setSaving(true);
    try {
      await editProject(code, (cur) => ({
        glossary: (cur.glossary ?? []).filter((_, i) => i !== idx),
      }), '术语已删除');
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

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
      {canEdit() && (
        <div className="mb-4 flex justify-end">
          <Button size="sm" className="h-8 gap-1 text-[11px]" onClick={() => openEditor()}>
            <Plus className="h-3 w-3" /> 新增术语
          </Button>
        </div>
      )}

      {glossary.length === 0 ? (
        <WikiEmpty
          title="还没有登记术语"
          hint="新建项目时可按「术语 | 含义」逐行填写，或导入 JSON 的 glossary 字段补充；管理员也可点上方「新增术语」。"
        />
      ) : (
      <div className="grid gap-3 sm:grid-cols-2">
        {glossary.map((g, idx) => (
          <div key={`${g.term}-${idx}`} className="group rounded-xl border bg-card p-4 transition-colors hover:border-primary/30">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-semibold tracking-tight">{g.term}</h3>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => askAssistant(`术语「${g.term}」是什么意思？在哪些接口或变更里出现过？`)}
                  title="交给知识助手查相关接口与变更"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground opacity-0 transition-all hover:bg-primary/5 hover:text-primary group-hover:opacity-100"
                >
                  <MessageCircleQuestion className="h-3 w-3" /> 问助手
                </button>
                {canEdit() && (
                  <>
                    <button
                      onClick={() => openEditor(idx)}
                      title="编辑术语"
                      className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void deleteEntry(idx)}
                      title="删除术语"
                      className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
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

      {/* 新增/编辑术语弹框（管理员） */}
      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? '新增术语' : '编辑术语'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div>
              <label className="mb-1 block text-xs font-medium">术语</label>
              <Input
                value={draft.term}
                onChange={(e) => setDraft({ ...draft, term: e.target.value })}
                placeholder="如：向量检索"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">含义</label>
              <textarea
                value={draft.meaning}
                onChange={(e) => setDraft({ ...draft, meaning: e.target.value })}
                rows={5}
                placeholder="这个术语在项目里指的是什么"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs leading-6"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>取消</Button>
            <Button size="sm" disabled={saving || !draft.term.trim()} onClick={() => void saveEntry()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
