import { useEffect, useMemo } from 'react';
import type { CSSProperties } from 'react';
import {
  FolderOpen,
  Home,
  Keyboard,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useCircuitStore } from './store/useCircuitStore';
import { useSimStore } from './store/useSimStore';
import { useUiStore } from './store/useUiStore';
import { useSimulation } from './engines/useSimulation';
import { useBuzzerAudio } from './features/audio/useBuzzerAudio';
import { primeBuzzerAudio } from './features/audio/buzzerAudio';
import { DOMAINS, domainMeta } from './model/domains';
import { examplesForDomain } from './examples';
import { controlIndexFromCode, controlStateKey, controlTargets } from './lib/controlKeys';
import { loadIndex } from './lib/storage';
import { buildNetlist } from './lib/netlist';
import { runChecks } from './lib/checks';
import { getPart } from './parts/registry';
import { PalettePanel } from './features/palette/PalettePanel';
import { Canvas } from './features/editor/Canvas';
import { InspectorPanel } from './features/inspector/InspectorPanel';
import { DockPanel } from './features/dock/DockPanel';
import { AiAssistantDrawer } from './features/ai/AiAssistantDrawer';
import { AiRunningIndicator } from './features/ai/AiRunningIndicator';
import { ProjectLibrary } from './features/projects/ProjectLibrary';
import { ToastHost } from './components/Toast';
import { PopupSelect } from './components/PopupSelect';
import { ShortcutsModal } from './components/ShortcutsModal';
import { GuideOverlay } from './components/GuideOverlay';
import { PanelResizeHandles } from './features/layout/PanelResizeHandles';
import { logDesignChecks, pauseSimulationForErrors } from './lib/designChecks';
import { shortcutMatches } from './lib/shortcuts';

const SPEEDS = [0.1, 0.5, 1, 4];

/** 首页跳转参数只在模块初始化时读取一次，避免 StrictMode 二次执行时丢失 domain。 */
const BOOT_ROUTE = (() => {
  if (typeof window === 'undefined') {
    return { domain: undefined, blank: false, example: null, project: null, recent: false, hasParams: false };
  }
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('domain');
  return {
    domain: DOMAINS.find((d) => d.id === requested)?.id,
    blank: params.get('blank') === '1',
    example: params.get('example'),
    project: params.get('project'),
    recent: params.get('recent') === '1',
    hasParams:
      params.has('domain') ||
      params.has('blank') ||
      params.has('example') ||
      params.has('project') ||
      params.has('recent'),
  };
})();

let bootLoaded = false;

export default function App() {
  const doc = useCircuitStore((s) => s.doc);
  const loadDomain = useCircuitStore((s) => s.loadDomain);
  const loadExampleDoc = useCircuitStore((s) => s.loadExampleDoc);
  const createBlank = useCircuitStore((s) => s.createBlank);
  const renameProject = useCircuitStore((s) => s.renameProject);
  const running = useSimStore((s) => s.running);
  const speed = useSimStore((s) => s.speed);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const setAiOpen = useUiStore((s) => s.setAiOpen);
  const setProjectOpen = useUiStore((s) => s.setProjectOpen);
  const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
  const showToast = useUiStore((s) => s.showToast);
  const panelSizes = useUiStore((s) => s.panelSizes);
  const panelCollapsed = useUiStore((s) => s.panelCollapsed);
  const drawer = useUiStore((s) => s.drawer);
  const setDrawer = useUiStore((s) => s.setDrawer);
  const togglePanel = useUiStore((s) => s.togglePanel);

  useSimulation();
  useBuzzerAudio();

  const { netlist, checks } = useMemo(() => {
    const list = buildNetlist(doc, getPart);
    return { netlist: list, checks: runChecks(doc, list, getPart) };
  }, [doc]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    if (bootLoaded) return;
    bootLoaded = true;
    let bootProject = BOOT_ROUTE.project
      ? useCircuitStore.getState().openProject(BOOT_ROUTE.project)
      : false;
    if (BOOT_ROUTE.project && !bootProject) {
      showToast('未找到该工程，已打开默认工程', 'warn');
    }
    const bootExample =
      !bootProject && BOOT_ROUTE.example
        ? useCircuitStore.getState().loadExampleDoc(BOOT_ROUTE.example)
        : false;
    if (!bootProject && !bootExample && BOOT_ROUTE.recent) {
      const recent = loadIndex()
        .filter((meta) => meta && meta.id)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      for (const meta of recent) {
        if (useCircuitStore.getState().openProject(meta.id)) {
          bootProject = true;
          break;
        }
      }
    }
    if (!bootProject && !bootExample) {
      if (BOOT_ROUTE.blank) createBlank(BOOT_ROUTE.domain ?? 'digital');
      else loadDomain(BOOT_ROUTE.domain ?? 'digital');
    }
    if (BOOT_ROUTE.hasParams) {
      const url = new URL(window.location.href);
      url.searchParams.delete('domain');
      url.searchParams.delete('blank');
      url.searchParams.delete('example');
      url.searchParams.delete('project');
      url.searchParams.delete('recent');
      window.history.replaceState({}, '', url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        useUiStore.getState().setDrawer(null);
        window.dispatchEvent(new Event('ecs:cancel-wire'));
        useCircuitStore.getState().setTool('select');
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (typing) return;
      const shortcuts = useUiStore.getState().shortcuts;
      const circuit = useCircuitStore.getState();
      const toast = useUiStore.getState().showToast;
      if (shortcutMatches(e, 'undo', shortcuts)) {
        e.preventDefault();
        circuit.undo();
        return;
      }
      if (shortcutMatches(e, 'redo', shortcuts)) {
        e.preventDefault();
        circuit.redo();
        return;
      }
      if (shortcutMatches(e, 'copy', shortcuts)) {
        e.preventDefault();
        const count = circuit.copySelection();
        if (count > 0) toast(`已复制 ${count} 个器件`, 'ok');
        return;
      }
      if (shortcutMatches(e, 'paste', shortcuts)) {
        e.preventDefault();
        const count = circuit.pasteClipboard();
        if (count > 0) toast(`已粘贴 ${count} 个器件`, 'ok');
        return;
      }
      if (shortcutMatches(e, 'ai', shortcuts)) {
        e.preventDefault();
        useUiStore.getState().setProjectOpen(false);
        useUiStore.getState().setAiOpen(true);
        return;
      }
      if (shortcutMatches(e, 'delete', shortcuts)) {
        e.preventDefault();
        circuit.deleteSelection();
        return;
      }
      if (shortcutMatches(e, 'fit', shortcuts)) {
        e.preventDefault();
        window.dispatchEvent(new Event('ecs:fit'));
        return;
      }
      if (shortcutMatches(e, 'rotate', shortcuts)) {
        e.preventDefault();
        circuit.rotateActiveSelection();
        return;
      }
      if (shortcutMatches(e, 'mirror', shortcuts)) {
        e.preventDefault();
        circuit.mirrorSelection();
        return;
      }
      if (shortcutMatches(e, 'netlabel', shortcuts)) {
        e.preventDefault();
        circuit.setTool(circuit.tool === 'netlabel' ? 'select' : 'netlabel');
        return;
      }
      if (shortcutMatches(e, 'alignLeft', shortcuts)) {
        e.preventDefault();
        const count = circuit.alignSelection('left');
        toast(count > 0 ? `已左对齐 ${count} 个器件` : '请先选择至少 2 个器件后再对齐', count > 0 ? 'ok' : 'warn');
        return;
      }
      if (shortcutMatches(e, 'alignRight', shortcuts)) {
        e.preventDefault();
        const count = circuit.alignSelection('right');
        toast(count > 0 ? `已右对齐 ${count} 个器件` : '请先选择至少 2 个器件后再对齐', count > 0 ? 'ok' : 'warn');
        return;
      }
      if (shortcutMatches(e, 'alignTop', shortcuts)) {
        e.preventDefault();
        const count = circuit.alignSelection('top');
        toast(count > 0 ? `已顶部对齐 ${count} 个器件` : '请先选择至少 2 个器件后再对齐', count > 0 ? 'ok' : 'warn');
        return;
      }
      if (shortcutMatches(e, 'alignBottom', shortcuts)) {
        e.preventDefault();
        const count = circuit.alignSelection('bottom');
        toast(count > 0 ? `已底部对齐 ${count} 个器件` : '请先选择至少 2 个器件后再对齐', count > 0 ? 'ok' : 'warn');
        return;
      }
      if (shortcutMatches(e, 'distributeH', shortcuts)) {
        e.preventDefault();
        const count = circuit.distributeSelection('horizontal');
        toast(count > 0 ? `已水平等距 ${count} 个器件` : '请先选择至少 3 个器件后再分布', count > 0 ? 'ok' : 'warn');
        return;
      }
      if (shortcutMatches(e, 'distributeV', shortcuts)) {
        e.preventDefault();
        const count = circuit.distributeSelection('vertical');
        toast(count > 0 ? `已垂直等距 ${count} 个器件` : '请先选择至少 3 个器件后再分布', count > 0 ? 'ok' : 'warn');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    /** 数字键 1–8：按下闭合/按下画布上的按键，松开复原；同一时刻只触发一个键。 */
    const held = new Map<string, { id: string; key: 'pressed' | 'closed' }>();
    const setState = (id: string, key: 'pressed' | 'closed', value: boolean) => {
      useCircuitStore.getState().toggleState(id, key, value);
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const index = controlIndexFromCode(e.code);
      if (index === null) return;
      const comp = controlTargets(useCircuitStore.getState().doc.components)[index];
      if (!comp) return;
      for (const [code, item] of held) {
        if (code === e.code) continue;
        setState(item.id, item.key, false);
        held.delete(code);
      }
      const key = controlStateKey(comp.type);
      held.set(e.code, { id: comp.id, key });
      setState(comp.id, key, true);
    };
    const onUp = (e: KeyboardEvent) => {
      const item = held.get(e.code);
      if (!item) return;
      held.delete(e.code);
      setState(item.id, item.key, false);
    };
    const releaseAll = () => {
      for (const item of held.values()) setState(item.id, item.key, false);
      held.clear();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', releaseAll);
    };
  }, []);

  const toggleRun = () => {
    primeBuzzerAudio();
    const sim = useSimStore.getState();
    if (sim.running) {
      sim.setRunning(false);
      sim.logLine('仿真已暂停', 'info');
      return;
    }
    if ((doc.domain === 'mcs51' || doc.domain === 'stm32') && !doc.firmware) {
      showToast('请先在底坞“固件”面板烧录 Intel HEX', 'warn');
    }
    sim.setRunning(true);
    sim.logLine(
      doc.domain === 'digital'
        ? '仿真启动：数字引擎 · 事件驱动'
        : doc.domain === 'analog'
          ? '仿真启动：brownout · MNA 求解'
          : doc.domain === 'power'
            ? '仿真启动：brownout · 电力电子功率级'
            : doc.domain === 'stm32'
              ? '仿真启动：STM32F1 内核 · WASM @72 MHz'
              : '仿真启动：MCS-51 内核 · 12 MHz',
      'ok',
    );
    const errors = logDesignChecks(doc, (text, level) => useSimStore.getState().logLine(text, level));
    if (pauseSimulationForErrors(errors)) {
      showToast(`设计检查发现 ${errors} 项错误，已自动暂停仿真并打开仿真日志`, 'warn');
    }
  };

  const resetSim = () => {
    const sim = useSimStore.getState();
    sim.reset();
    sim.logLine('仿真已复位', 'info');
    showToast('仿真已复位', 'info');
  };

  const switchDomain = (domain: (typeof DOMAINS)[number]['id']) => {
    if (domain === doc.domain) return;
    useSimStore.getState().setRunning(false);
    loadDomain(domain);
    showToast(`已切换到${domainMeta(domain).label}`, 'info');
  };

  const shellClass = [
    'app-shell',
    panelCollapsed.palette ? 'is-palette-collapsed' : '',
    panelCollapsed.inspector ? 'is-inspector-collapsed' : '',
    panelCollapsed.dock ? 'is-dock-collapsed' : '',
    drawer ? `is-drawer-${drawer}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const shellStyle = {
    '--palette-w': `${panelSizes.palette}px`,
    '--inspector-w': `${panelSizes.inspector}px`,
    '--dock-h': `${panelSizes.dock}px`,
  } as CSSProperties;

  return (
    <main className={shellClass} style={shellStyle}>
      <header className="app-topbar">
        <a className="topbar-home" href="./hub.html" title="返回课设工作台主页">
          <span className="brand-mark">
            <svg className="brand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3.5 13.5h3.8l2-6.2 3.7 12 2.7-8.4 1.8 4.6h3" />
              <circle cx="3.5" cy="13.5" r="1.35" fill="currentColor" stroke="none" />
              <circle cx="20.5" cy="15.5" r="1.35" fill="currentColor" stroke="none" />
              <path d="M14.5 4.5h3.5l2.5 2.5v3.5" />
            </svg>
          </span>
          <span className="brand-word">课设工作台</span>
        </a>
        <span className="topbar-divider" />
        <div className="project-block">
          <input
            className="project-name-input"
            value={doc.name}
            onChange={(e) => renameProject(e.target.value)}
            aria-label="工程名称"
          />
          <span className="project-meta">
            {domainMeta(doc.domain).label} · {doc.components.length} 器件 · 自动保存
          </span>
        </div>
        <nav className="domain-tabs">
          {DOMAINS.map((d) => (
            <button
              key={d.id}
              className={`domain-tab ${d.id === doc.domain ? 'is-active' : ''}`}
              onClick={() => switchDomain(d.id)}
              title={d.description}
            >
              {d.short}
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <PopupSelect
            className="example-select"
            dense
            value={examplesForDomain(doc.domain).some((e) => e.id === doc.id) ? doc.id : '__blank__'}
            options={[
              { value: '__blank__', label: '空白画布' },
              ...examplesForDomain(doc.domain).map((entry) => ({ value: entry.id, label: entry.label })),
            ]}
            onChange={(id) => {
              useSimStore.getState().setRunning(false);
              if (id === '__blank__') {
                createBlank(doc.domain);
                showToast(`已新建空白画布（${domainMeta(doc.domain).label}）`, 'ok');
                return;
              }
              const entry = examplesForDomain(doc.domain).find((x) => x.id === id);
              if (loadExampleDoc(id)) showToast(`已载入示例：${entry?.label ?? id}`, 'ok');
            }}
            ariaLabel="示例工程与空白画布"
            title="切换示例工程或新建空白画布"
          />
          <span className="engine-chip">
            <span className={`dot ${running ? 'dot--live' : 'dot--low'}`} />
            {running ? '仿真运行中' : '已暂停'}
          </span>
          <button className={`btn ${running ? 'btn--accent' : 'btn--primary'} btn--sm`} onClick={toggleRun}>
            {running ? <Pause className="icon" /> : <Play className="icon" />}
            {running ? '暂停' : '运行'}
          </button>
          <button className="icon-btn" onClick={resetSim} title="复位仿真">
            <RotateCcw className="icon" />
          </button>
          <PopupSelect
            dense
            minPanelWidth={120}
            value={String(speed)}
            options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
            onChange={(value) => useSimStore.getState().setSpeed(Number(value))}
            ariaLabel="仿真速度"
            title="仿真速度"
          />
          <button
            className="icon-btn"
            onClick={() => {
              setAiOpen(false);
              setProjectOpen(true);
            }}
            title="工程库：新建 / 打开 / 导入导出 JSON"
          >
            <FolderOpen className="icon" />
          </button>
          <button
            className="btn btn--accent btn--sm"
            onClick={() => {
              setProjectOpen(false);
              setAiOpen(true);
            }}
            title="AI 助手：对话设计、自动布线、仿真验证 (Ctrl/Cmd+Shift+A)"
          >
            <Sparkles className="icon" />
            AI 助手
          </button>
          <button className="icon-btn" onClick={toggleTheme} title={theme === 'light' ? '切换深色主题' : '切换浅色主题'}>
            {theme === 'light' ? <Moon className="icon" /> : <Sun className="icon" />}
          </button>
          <button className="icon-btn" onClick={() => setShortcutsOpen(true)} title="快捷键">
            <Keyboard className="icon" />
          </button>
          <a className="icon-btn" href="./hub.html" title="返回课设工作台主页" aria-label="返回课设工作台主页">
            <Home className="icon" />
          </a>
        </div>
      </header>

      <PalettePanel />
      <section className="app-canvas">
        <Canvas netlist={netlist} />
      </section>
      <InspectorPanel netlist={netlist} checks={checks} />
      <DockPanel netlist={netlist} checks={checks} />
      <PanelResizeHandles />
      {drawer && <div className="drawer-scrim" onClick={() => setDrawer(null)} />}
      <div className="mobile-panel-buttons" role="toolbar" aria-label="面板">
        <button
          className="mpb mpb-palette"
          onClick={() => {
            togglePanel('palette', false);
            setDrawer(drawer === 'palette' ? null : 'palette');
          }}
          title="器件库"
        >
          <PanelLeft className="icon" /> 器件库
        </button>
        <button
          className="mpb mpb-inspector"
          onClick={() => {
            togglePanel('inspector', false);
            setDrawer(drawer === 'inspector' ? null : 'inspector');
          }}
          title="检查器"
        >
          <PanelRight className="icon" /> 检查器
        </button>
        <button
          className="mpb mpb-dock"
          onClick={() => {
            togglePanel('dock', false);
            setDrawer(drawer === 'dock' ? null : 'dock');
          }}
          title="底坞"
        >
          <PanelBottom className="icon" /> 底坞
        </button>
      </div>

      <footer className="app-statusbar">
        <div className="status-left">
          <span className={`dot ${running ? 'dot--live' : 'dot--low'}`} />
          <span>{domainMeta(doc.domain).engine}</span>
          <span>·</span>
          <span>{running ? 'RUNNING' : 'PAUSED'}</span>
        </div>
        <div className="status-right">
          <span>{doc.components.length} 器件</span>
          <span>{doc.wires.length} 导线</span>
          <span>{netlist.nets.length} 网络</span>
          <span>本地自动保存</span>
        </div>
      </footer>

      <AiAssistantDrawer netlist={netlist} checks={checks} />
      <AiRunningIndicator />
      <ProjectLibrary />
      <ShortcutsModal />
      <GuideOverlay />
      <ToastHost />
    </main>
  );
}
