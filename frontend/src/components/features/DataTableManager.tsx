import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Database, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getProjectScope } from '@/lib/project';
import { updateProject } from '@/lib/projectStore';
import { flushNow } from '@/lib/sync';
import { isAdmin } from '@/lib/auth';
import { dataTablesFromInspect, inspectDatabase, maskDbUrl } from '@/lib/dbInspect';
import {
  DATA_TABLES_CHANGED, OPEN_DB_SYNC_DIALOG, OPEN_TABLE_DIALOG,
} from '@/lib/dataTableDialog';
import type { DataTableArchive, ProjectDbEnv, TableFieldArchive } from '@/types';

/** 数据表档案的全局编辑/同步弹框：架构图与数据表档案页共用，不跳页面 */
export function DataTableManager({ code }: { code: string | null }) {
  const scope = getProjectScope(code ?? undefined);
  const project = scope?.project;
  const tables = scope?.tables ?? [];
  const dbConfig = project?.dbConfig;
  /** 导入时识别到的数据库环境；旧项目只有单份配置时按一个环境处理 */
  const dbEnvs: ProjectDbEnv[] = useMemo(() => (
    dbConfig?.envs?.length
      ? dbConfig.envs
      : dbConfig
        ? [{ name: dbConfig.activeEnv || '默认', url: dbConfig.url, username: dbConfig.username, password: dbConfig.password, schema: dbConfig.schema, sourceFile: dbConfig.sourceFile, dbName: dbConfig.dbName, dbType: dbConfig.dbType, note: dbConfig.note, syncedAt: dbConfig.syncedAt }]
        : []
  ), [dbConfig]);

  const [tableOpen, setTableOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<DataTableArchive | null>(null);
  const [tableDraft, setTableDraft] = useState<{ name: string; desc: string; module: string; owner: string; fields: TableFieldArchive[] }>(
    { name: '', desc: '', module: '', owner: '', fields: [] },
  );
  const [tableBusy, setTableBusy] = useState(false);

  const [dbOpen, setDbOpen] = useState(false);
  const [dbEnvName, setDbEnvName] = useState('');
  const [dbBusy, setDbBusy] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  useEffect(() => {
    const onTable = (e: Event) => {
      const name = (e as CustomEvent<string | undefined>).detail;
      const t = name ? tables.find((x) => x.name === name) : undefined;
      if (!t && name) return;
      if (!t && !isAdmin()) return;
      setEditingTable(t ?? null);
      setTableDraft({
        name: t?.name ?? '',
        desc: t?.desc ?? '',
        module: t?.module ?? '',
        owner: t?.owner ?? project?.owner ?? '',
        fields: (t?.fields ?? []).map((f) => ({ ...f })),
      });
      setTableOpen(true);
    };
    const onDb = () => {
      setDbEnvName(dbConfig?.activeEnv ?? dbEnvs[0]?.name ?? '');
      setDbError(null);
      setDbOpen(true);
    };
    window.addEventListener(OPEN_TABLE_DIALOG, onTable);
    window.addEventListener(OPEN_DB_SYNC_DIALOG, onDb);
    return () => {
      window.removeEventListener(OPEN_TABLE_DIALOG, onTable);
      window.removeEventListener(OPEN_DB_SYNC_DIALOG, onDb);
    };
  }, [tables, dbConfig, dbEnvs, project?.owner]);

  function updateField(idx: number, patch: Partial<TableFieldArchive>) {
    setTableDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    }));
  }

  async function saveTable() {
    const name = tableDraft.name.trim();
    if (!name) { toast.error('请填写表名'); return; }
    if (!isAdmin()) { toast.error('只有管理员可以编辑数据表'); return; }
    const fields: TableFieldArchive[] = tableDraft.fields
      .map((f) => ({ ...f, name: f.name.trim(), type: f.type.trim(), desc: (f.desc ?? '').trim() }))
      .filter((f) => !!f.name);
    const item: DataTableArchive = {
      name,
      desc: tableDraft.desc.trim(),
      module: tableDraft.module.trim(),
      owner: tableDraft.owner.trim(),
      source: 'manual',
      columns: fields.length || undefined,
      fields,
    };
    const next = editingTable
      ? tables.map((t) => (t.name === editingTable.name ? item : t))
      : [...tables, item];
    setTableBusy(true);
    try {
      updateProject(code!, { dataTables: next });
      await flushNow(['trace-user-projects']);
      window.dispatchEvent(new Event(DATA_TABLES_CHANGED));
      toast.success('数据表已保存到服务端数据库');
      setTableOpen(false);
    } catch {
      toast.error('已存本机，服务端同步稍后自动重试');
    } finally {
      setTableBusy(false);
    }
  }

  async function runDbSync() {
    const env = dbEnvs.find((e) => e.name === dbEnvName) ?? dbEnvs[0];
    if (!env) {
      setDbError('当前项目还没有数据库环境配置，请重新导入项目。');
      return;
    }
    setDbBusy(true);
    setDbError(null);
    const resp = await inspectDatabase({
      url: env.url,
      username: env.username,
      password: env.password,
      schema: env.schema,
    });
    setDbBusy(false);
    if (!resp.ok) {
      setDbError(resp.error || '连接数据库失败');
      return;
    }
    if (resp.tables.length === 0) {
      setDbError('没有读取到任何表，请确认库名或 schema');
      return;
    }
    const oldByName = new Map(tables.map((t) => [t.name, t]));
    const merged = dataTablesFromInspect(resp, project?.owner ?? '').map((t) => {
      const old = oldByName.get(t.name);
      if (!old) return t;
      const generic = !t.desc || t.desc.startsWith('数据库表（');
      return { ...t, desc: generic && old.desc ? old.desc : t.desc, module: old.module || t.module, owner: old.owner || t.owner };
    });
    const envLabel = env.name && env.name !== '默认' ? `${env.name} 环境` : '';
    const note = `已连接${envLabel}数据库 ${resp.dbName}（${resp.dbType}）读取 ${merged.length} 张真实表`;
    const now = new Date().toISOString();
    const baseEnv: ProjectDbEnv = {
      name: env.name,
      url: env.url,
      username: env.username,
      password: env.password,
      schema: env.schema,
      sourceFile: env.sourceFile,
    };
    const nextEnvs: ProjectDbEnv[] = dbEnvs.map((e) => (
      e.name === env.name
        ? { ...baseEnv, dbName: resp.dbName, dbType: resp.dbType, note, syncedAt: now }
        : e
    ));
    const saved = updateProject(code!, {
      dataTables: merged,
      dbConfig: {
        ...baseEnv,
        dbName: resp.dbName,
        dbType: resp.dbType,
        note,
        syncedAt: now,
        activeEnv: env.name,
        envs: nextEnvs,
      },
    });
    if (!saved) {
      setDbError('保存失败：项目不存在或已下线');
      return;
    }
    window.dispatchEvent(new Event(DATA_TABLES_CHANGED));
    setDbOpen(false);
    toast.success(note);
  }

  return (
    <>
      <Dialog open={tableOpen} onOpenChange={(v) => !tableBusy && setTableOpen(v)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b bg-card px-6 py-4">
            <DialogTitle className="flex items-center gap-2 text-[16px]">
              <Database className="h-4 w-4 text-primary" /> {editingTable ? `${editingTable.name} · 字段档案` : '新增数据表'}
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              {isAdmin()
                ? '这里修改的是系统内的字段档案，不会改动业务数据库的真实表结构。'
                : '只读查看表结构与字段说明；如需修改请联系管理员。'}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-6 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">表名</label>
                <Input value={tableDraft.name} disabled={!!editingTable || !isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, name: e.target.value })} placeholder="如 app_users" className="font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">说明</label>
                <Input value={tableDraft.desc} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, desc: e.target.value })} placeholder="表用途" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">所属模块</label>
                <Input value={tableDraft.module} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, module: e.target.value })} placeholder="如 权限模块" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">负责人</label>
                <Input value={tableDraft.owner} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, owner: e.target.value })} />
              </div>
            </div>
            <div className="rounded-lg border">
              <div className="border-b bg-muted/40 px-3 py-2 text-[11px] font-medium">字段明细（{tableDraft.fields.length}）</div>
              <table className="w-full text-left text-xs">
                <thead className="border-b text-[11px] text-muted-foreground">
                  <tr>
                    <th className="w-1/3 px-2 py-1.5 font-medium">字段</th>
                    <th className="w-1/3 px-2 py-1.5 font-medium">类型</th>
                    <th className="w-1/3 px-2 py-1.5 font-medium">描述</th>
                    <th className="w-14 px-2 py-1.5 font-medium">主键</th>
                    {isAdmin() && <th className="w-10 px-2 py-1.5" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {tableDraft.fields.map((f, i) => (
                    <tr key={i}>
                      <td className="px-2 py-1"><Input value={f.name} disabled={!isAdmin()} onChange={(e) => updateField(i, { name: e.target.value })} placeholder="字段名" className="h-8 font-mono text-[11px]" /></td>
                      <td className="px-2 py-1"><Input value={f.type} disabled={!isAdmin()} onChange={(e) => updateField(i, { type: e.target.value })} placeholder="类型" className="h-8 font-mono text-[11px]" /></td>
                      <td className="px-2 py-1"><Input value={f.desc ?? ''} disabled={!isAdmin()} onChange={(e) => updateField(i, { desc: e.target.value })} placeholder="说明" className="h-8 text-[11px]" /></td>
                      <td className="px-2 py-1 text-center">
                        <input type="checkbox" checked={!!f.primaryKey} disabled={!isAdmin()} onChange={(e) => updateField(i, { primaryKey: e.target.checked })} className="h-3.5 w-3.5 accent-primary" aria-label="主键" />
                      </td>
                      {isAdmin() && (
                        <td className="px-2 py-1 text-center">
                          <button onClick={() => setTableDraft((prev) => ({ ...prev, fields: prev.fields.filter((_, k) => k !== i) }))} title="删除字段" className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {tableDraft.fields.length === 0 && (
                    <tr><td colSpan={isAdmin() ? 5 : 4} className="px-3 py-6 text-center text-[11px] text-muted-foreground">还没有字段</td></tr>
                  )}
                </tbody>
              </table>
              {isAdmin() && (
                <div className="border-t p-2">
                  <Button variant="ghost" size="sm" onClick={() => setTableDraft((prev) => ({ ...prev, fields: [...prev.fields, { name: '', type: '', desc: '' }] }))}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> 添加字段
                  </Button>
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 border-t px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => setTableOpen(false)}>关闭</Button>
            {isAdmin() && (
              <Button size="sm" disabled={tableBusy} onClick={() => void saveTable()}>
                {tableBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                保存字段档案
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dbOpen} onOpenChange={(v) => !dbBusy && setDbOpen(v)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b bg-card px-6 py-4">
            <DialogTitle className="flex items-center gap-2 text-[16px]">
              <Database className="h-4 w-4 text-primary" /> 从数据库同步数据表
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              按导入时识别的数据库环境读取真实表清单与表注释。
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-6 py-4">
            {dbEnvs.length === 0 ? (
              <p className="rounded-md border bg-muted/30 px-3 py-4 text-center text-xs text-muted-foreground">
                当前项目还没有数据库环境配置，请重新导入项目。
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="text-xs font-medium">数据库环境</div>
                {dbEnvs.map((env) => {
                  const active = (dbEnvName || dbEnvs[0]?.name) === env.name;
                  return (
                    <button
                      key={env.name}
                      type="button"
                      disabled={dbBusy}
                      onClick={() => { setDbEnvName(env.name); setDbError(null); }}
                      className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${active ? 'border-primary bg-primary/5' : 'hover:border-primary/40'}`}
                    >
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${active ? 'border-primary' : 'border-muted-foreground/40'}`}>
                        {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium">{env.name}</span>
                        <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">{maskDbUrl(env.url)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {dbError && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">{dbError}</p>}
          </div>
          <div className="flex items-center justify-end gap-2 border-t px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => setDbOpen(false)}>取消</Button>
            <Button size="sm" disabled={dbBusy || dbEnvs.length === 0} onClick={() => void runDbSync()}>
              {dbBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
              同步
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
