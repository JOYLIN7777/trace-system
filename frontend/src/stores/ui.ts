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
  /** 导读步骤完成记录：key 为 guideSteps.id */
  guideDone: Record<string, boolean>;
  toggleGuideDone: (id: string) => void;
  resetGuide: () => void;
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
      toggleGuideDone: (id) =>
        set((s) => ({ guideDone: { ...s.guideDone, [id]: !s.guideDone[id] } })),
      resetGuide: () => set({ guideDone: {} }),
    }),
    {
      name: 'trace-ui',
      // 只持久化"用户偏好与学习进度"，弹窗开关不落盘（刷新后不自动弹出）
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, guideDone: s.guideDone }),
    },
  ),
);
