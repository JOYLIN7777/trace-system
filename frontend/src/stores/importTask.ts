/**
 * 导入任务状态：让导入在弹框关闭/切Tab后继续，并在右下角显示进度。
 * 只存内存（刷新页面会丢，但导入的本体已落 localStorage，不丢数据）。
 */
import { create } from 'zustand';

export type ImportPhase = 'parsing' | 'enriching' | 'saving' | 'vectorizing' | 'done' | 'error';

export interface ImportTask {
  id: string;
  projectCode: string;
  projectName: string;
  phase: ImportPhase;
  progress: number;      // 0-100
  message: string;
  startedAt: number;
  finishedAt?: number;
  error?: string;
}

interface ImportTaskState {
  task: ImportTask | null;
  start: (input: { projectCode: string; projectName: string }) => string;
  update: (patch: Partial<ImportTask>) => void;
  finish: (ok: boolean, msg?: string) => void;
  dismiss: () => void;
}

export const useImportTaskStore = create<ImportTaskState>((set, get) => ({
  task: null,
  start: ({ projectCode, projectName }) => {
    const id = `imp-${Date.now()}`;
    set({
      task: {
        id,
        projectCode,
        projectName,
        phase: 'saving',
        progress: 10,
        message: '正在写入服务端数据库…',
        startedAt: Date.now(),
      },
    });
    return id;
  },
  update: (patch) => {
    const cur = get().task;
    if (!cur) return;
    set({ task: { ...cur, ...patch } });
  },
  finish: (ok, msg) => {
    const cur = get().task;
    if (!cur) return;
    set({
      task: {
        ...cur,
        phase: ok ? 'done' : 'error',
        progress: 100,
        message: msg ?? (ok ? '导入完成' : '导入失败'),
        error: ok ? undefined : msg,
        finishedAt: Date.now(),
      },
    });
  },
  dismiss: () => set({ task: null }),
}));
