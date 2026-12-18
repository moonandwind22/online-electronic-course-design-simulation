import { create } from 'zustand';

export type DockTab = 'logic' | 'scope' | 'dmm' | 'serial' | 'firmware' | 'log' | 'netlist';
export type Theme = 'light' | 'dark';
export type PanelKey = 'palette' | 'inspector' | 'dock';
export type ScopeTrigger = 'off' | 'auto' | 'rising' | 'falling';

interface Toast {
  id: number;
  message: string;
  level: 'info' | 'ok' | 'warn' | 'error';
}

interface UiState {
  theme: Theme;
  paletteQuery: string;
  paletteCategory: string;
  inspectorTab: 'props' | 'pins' | 'checks';
  dockTab: DockTab;
  aiOpen: boolean;
  projectOpen: boolean;
  toast: Toast | null;
  shortcutsOpen: boolean;
  scopeTimeZoom: number;
  scopeAmpZoom: number;
  scopeTrigger: ScopeTrigger;
  scopeTriggerLevel: number;
  scopeCursor: number | null;
  /** 示波器历史窗口起点（绝对采样下标）；null 表示跟随最新波形。 */
  scopeHistory: number | null;
  /** 逻辑分析仪历史窗口起点（绝对采样下标）；null 表示跟随最新波形。 */
  logicHistory: number | null;
  /** 万用表当前选择的电压测量网络与电流测量器件。 */
  dmmNet: string;
  dmmPart: string;
  canvasSize: { width: number; height: number };
  panelSizes: Record<PanelKey, number>;
  panelCollapsed: Record<PanelKey, boolean>;
  drawer: PanelKey | null;
  heatmap: boolean;
  recentParts: string[];
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  setPaletteQuery: (q: string) => void;
  setPaletteCategory: (category: string) => void;
  setInspectorTab: (tab: 'props' | 'pins' | 'checks') => void;
  setDockTab: (tab: DockTab) => void;
  setAiOpen: (open: boolean) => void;
  setProjectOpen: (open: boolean) => void;
  showToast: (message: string, level?: Toast['level']) => void;
  setShortcutsOpen: (open: boolean) => void;
  setScopeTimeZoom: (zoom: number) => void;
  setScopeAmpZoom: (zoom: number) => void;
  setScopeTrigger: (trigger: ScopeTrigger) => void;
  setScopeTriggerLevel: (level: number) => void;
  setScopeCursor: (cursor: number | null) => void;
  setScopeHistory: (start: number | null) => void;
  setLogicHistory: (start: number | null) => void;
  setDmmNet: (net: string) => void;
  setDmmPart: (part: string) => void;
  setCanvasSize: (size: { width: number; height: number }) => void;
  setPanelSize: (panel: PanelKey, size: number) => void;
  togglePanel: (panel: PanelKey, collapsed?: boolean) => void;
  setDrawer: (panel: PanelKey | null) => void;
  toggleHeatmap: () => void;
  notePartUsed: (type: string) => void;
}

let toastSeq = 0;

const storedRecentParts = ((): string[] => {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem('ecs.recentParts') ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
})();

export const useUiStore = create<UiState>()((set) => ({
  theme: (typeof localStorage !== 'undefined' && localStorage.getItem('ecs.theme') === 'dark' ? 'dark' : 'light'),
  paletteQuery: '',
  paletteCategory: '全部',
  inspectorTab: 'props',
  dockTab: 'logic',
  aiOpen: false,
  projectOpen: false,
  toast: null,
  shortcutsOpen: false,
  scopeTimeZoom: 1,
  scopeAmpZoom: 1,
  scopeTrigger: 'auto',
  scopeTriggerLevel: 50,
  scopeCursor: null,
  scopeHistory: null,
  logicHistory: null,
  dmmNet: '',
  dmmPart: '',
  canvasSize: { width: 900, height: 560 },
  panelSizes: { palette: 264, inspector: 316, dock: 236 },
  panelCollapsed: { palette: false, inspector: false, dock: false },
  drawer: null,
  heatmap: false,
  recentParts: storedRecentParts,

  toggleTheme: () =>
    set((s) => {
      const theme = s.theme === 'light' ? 'dark' : 'light';
      if (typeof localStorage !== 'undefined') localStorage.setItem('ecs.theme', theme);
      return { theme };
    }),

  setTheme: (theme) => set({ theme }),
  setPaletteQuery: (paletteQuery) => set({ paletteQuery }),
  setPaletteCategory: (paletteCategory) => set({ paletteCategory }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setDockTab: (dockTab) => set({ dockTab }),
  setAiOpen: (aiOpen) => set({ aiOpen }),
  setProjectOpen: (projectOpen) => set({ projectOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setScopeTimeZoom: (scopeTimeZoom) => set({ scopeTimeZoom }),
  setScopeAmpZoom: (scopeAmpZoom) => set({ scopeAmpZoom }),
  setScopeTrigger: (scopeTrigger) => set({ scopeTrigger }),
  setScopeTriggerLevel: (scopeTriggerLevel) => set({ scopeTriggerLevel }),
  setScopeCursor: (scopeCursor) => set({ scopeCursor }),
  setScopeHistory: (scopeHistory) => set({ scopeHistory }),
  setLogicHistory: (logicHistory) => set({ logicHistory }),
  setDmmNet: (dmmNet) => set({ dmmNet }),
  setDmmPart: (dmmPart) => set({ dmmPart }),
  setCanvasSize: (canvasSize) => set({ canvasSize }),

  setPanelSize: (panel, size) =>
    set((s) => ({ panelSizes: { ...s.panelSizes, [panel]: size } })),

  togglePanel: (panel, collapsed) =>
    set((s) => ({
      panelCollapsed: {
        ...s.panelCollapsed,
        [panel]: collapsed === undefined ? !s.panelCollapsed[panel] : collapsed,
      },
    })),

  setDrawer: (drawer) => set({ drawer }),

  toggleHeatmap: () => set((s) => ({ heatmap: !s.heatmap })),

  notePartUsed: (type) =>
    set((s) => {
      const recentParts = [type, ...s.recentParts.filter((t) => t !== type)].slice(0, 8);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ecs.recentParts', JSON.stringify(recentParts));
      }
      return { recentParts };
    }),

  showToast: (message, level = 'info') => {
    toastSeq += 1;
    const toast = { id: toastSeq, message, level };
    set({ toast });
    setTimeout(() => {
      if (useUiStore.getState().toast?.id === toast.id) set({ toast: null });
    }, 2600);
  },
}));
