/** UI状态：只管界面态（侧栏折叠/全局搜索/AI助手/导读进度），不存服务端数据 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface UIState {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  aiOpen: boolean;
  setAiOpen: (open: boolean) => void;
  /** 顶栏搜索 / 页面按钮排队交给助手的提问（助手打开后自动发送并清空） */
  pendingQuestion: string | null;
  askAssistant: (question: string) => void;
  consumePendingQuestion: () => string | null;
  /** 导读步骤完成记录（按项目隔离）：项目编码 → 步骤 id → 是否已读 */
  guideDone: Record<string, Record<string, boolean>>;
  toggleGuideDone: (projectCode: string, id: string) => void;
  resetGuide: (projectCode: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      searchOpen: false,
      setSearchOpen: (searchOpen) => set({ searchOpen }),
      aiOpen: false,
      setAiOpen: (aiOpen) => set({ aiOpen }),
      pendingQuestion: null,
      askAssistant: (pendingQuestion) => set({ aiOpen: true, pendingQuestion }),
      consumePendingQuestion: () => {
        const q = get().pendingQuestion;
        if (q) set({ pendingQuestion: null });
        return q;
      },
      guideDone: {},
      toggleGuideDone: (projectCode, id) =>
        set((s) => {
          const cur = s.guideDone[projectCode] ?? {};
          return { guideDone: { ...s.guideDone, [projectCode]: { ...cur, [id]: !cur[id] } } };
        }),
      resetGuide: (projectCode) =>
        set((s) => {
          const next = { ...s.guideDone };
          delete next[projectCode];
          return { guideDone: next };
        }),
    }),
    {
      name: 'trace-ui',
      // 只持久化"用户偏好与学习进度"，弹窗开关不落盘（刷新后不自动弹出）
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, guideDone: s.guideDone }),
      // 兼容旧版本地记录（旧版 guideDone 是扁平的 步骤id→布尔，不分项目）：旧记录丢弃，避免串项目
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<UIState>;
        const raw = p.guideDone as unknown;
        let guideDone: Record<string, Record<string, boolean>> = {};
        if (raw && typeof raw === 'object') {
          const entries = Object.entries(raw as Record<string, unknown>);
          const legacy = entries.length > 0 && entries.every(([, v]) => typeof v === 'boolean');
          if (!legacy) {
            for (const [code, v] of entries) {
              if (v && typeof v === 'object') {
                const steps: Record<string, boolean> = {};
                for (const [k, b] of Object.entries(v as Record<string, unknown>)) {
                  if (typeof b === 'boolean') steps[k] = b;
                }
                if (Object.keys(steps).length > 0) guideDone[code] = steps;
              }
            }
          }
        }
        return { ...current, ...p, guideDone };
      },
    },
  ),
);
