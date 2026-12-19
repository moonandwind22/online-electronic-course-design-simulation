import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  MousePointer2,
  GitBranch,
  RotateCw,
  FlipHorizontal,
  Trash2,
  Maximize,
  ZoomIn,
  ZoomOut,
  CircleDot,
  Flame,
  AlignStartVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
} from 'lucide-react';
import type { CircuitDoc, Component, NetlistResult, Point, Wire } from '../../model/types';
import type { PinDir } from '../../parts/types';
import { getPart } from '../../parts/registry';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { PartView } from './PartView';
import { computePopupStyle } from '../../components/PopupSelect';
import type { AlignMode, DistributeMode } from '../../lib/layoutOps';
import {
  pinWorld,
  orthoRouteDirected,
  advanceWireRoute,
  createWireRoute,
  finishWireRoute,
  previewWireRoute,
  worldDeltaToLocal,
  pointsToPath,
  boundsOf,
  rectsIntersect,
  polylineIntersectsRect,
  fitView,
  snap,
  nearestPointOnPolyline,
  polylineMidpoint,
  type RouteAxis,
} from '../../lib/geometry';
import {
  doglegWirePoints,
  isSegmentMovable,
  moveWireSegment,
  normalizeWirePoints,
} from '../../lib/wires';

interface CanvasProps {
  netlist: NetlistResult;
}

interface DragState {
  mode: 'pan' | 'move' | 'marquee';
  startClient: Point;
  startDoc: Point;
  lastDoc: Point;
  componentIds: string[];
  viewportStart: CircuitDoc['viewport'];
  moved: boolean;
  historyStarted: boolean;
}

const LEVEL_CLASS: Record<string, string> = { '0': 'low', '1': 'high', z: 'float', x: 'conflict' };

const ALIGN_LABELS: Record<AlignMode, string> = {
  left: '左对齐',
  right: '右对齐',
  top: '顶部对齐',
  bottom: '底部对齐',
};

const DISTRIBUTE_LABELS: Record<DistributeMode, string> = {
  horizontal: '水平等距',
  vertical: '垂直等距',
};

const ALIGN_OPTIONS = [
  { mode: 'left' as AlignMode, label: ALIGN_LABELS.left, icon: AlignStartVertical },
  { mode: 'right' as AlignMode, label: ALIGN_LABELS.right, icon: AlignEndVertical },
  { mode: 'top' as AlignMode, label: ALIGN_LABELS.top, icon: AlignStartHorizontal },
  { mode: 'bottom' as AlignMode, label: ALIGN_LABELS.bottom, icon: AlignEndHorizontal },
];

const DISTRIBUTE_OPTIONS = [
  { mode: 'horizontal' as DistributeMode, label: DISTRIBUTE_LABELS.horizontal, icon: AlignHorizontalSpaceBetween },
  { mode: 'vertical' as DistributeMode, label: DISTRIBUTE_LABELS.vertical, icon: AlignVerticalSpaceBetween },
];

export function Canvas({ netlist }: CanvasProps) {
  const doc = useCircuitStore((s) => s.doc);
  const selection = useCircuitStore((s) => s.selection);
  const textSelection = useCircuitStore((s) => s.textSelection);
  const tool = useCircuitStore((s) => s.tool);
  const setTool = useCircuitStore((s) => s.setTool);
  const setViewport = useCircuitStore((s) => s.setViewport);
  const selectComponent = useCircuitStore((s) => s.selectComponent);
  const selectText = useCircuitStore((s) => s.selectText);
  const moveTextOffset = useCircuitStore((s) => s.moveTextOffset);
  const selectWire = useCircuitStore((s) => s.selectWire);
  const clearSelection = useCircuitStore((s) => s.clearSelection);
  const selectComponents = useCircuitStore((s) => s.selectComponents);
  const selectItems = useCircuitStore((s) => s.selectItems);
  const moveComponents = useCircuitStore((s) => s.moveComponents);
  const beginHistory = useCircuitStore((s) => s.beginHistory);
  const addWire = useCircuitStore((s) => s.addWire);
  const addDanglingWire = useCircuitStore((s) => s.addDanglingWire);
  const addNetLabelStub = useCircuitStore((s) => s.addNetLabelStub);
  const addWireToWire = useCircuitStore((s) => s.addWireToWire);
  const updateWirePoints = useCircuitStore((s) => s.updateWirePoints);
  const patchWire = useCircuitStore((s) => s.patchWire);
  const deleteSelection = useCircuitStore((s) => s.deleteSelection);
  const rotateActiveSelection = useCircuitStore((s) => s.rotateActiveSelection);
  const mirrorSelection = useCircuitStore((s) => s.mirrorSelection);
  const alignSelection = useCircuitStore((s) => s.alignSelection);
  const distributeSelection = useCircuitStore((s) => s.distributeSelection);
  const touch = useCircuitStore((s) => s.touch);
  const toggleState = useCircuitStore((s) => s.toggleState);
  const addComponent = useCircuitStore((s) => s.addComponent);
  const pinLevels = useSimStore((s) => s.pinLevels);
  const netLevels = useSimStore((s) => s.netLevels);
  const meters = useSimStore((s) => s.meters);
  const showToast = useUiStore((s) => s.showToast);
  const setCanvasSize = useUiStore((s) => s.setCanvasSize);
  const heatmap = useUiStore((s) => s.heatmap);
  const toggleHeatmap = useUiStore((s) => s.toggleHeatmap);
  const notePartUsed = useUiStore((s) => s.notePartUsed);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [wireStart, setWireStart] = useState<{
    point: Point;
    points: Point[];
    axis: RouteAxis;
    componentId?: string;
    pinId?: string;
    dir?: PinDir;
    wireId?: string;
    end?: 'from' | 'to';
  } | null>(null);
  const [marquee, setMarquee] = useState<{ start: Point; current: Point } | null>(null);
  const [layoutMenu, setLayoutMenu] = useState<{
    kind: 'align' | 'distribute';
    style: CSSProperties;
  } | null>(null);
  const [hoverWireId, setHoverWireId] = useState<string | null>(null);
  const [wireLabelEdit, setWireLabelEdit] = useState<{
    wireId: string;
    x: number;
    y: number;
    draft: string;
  } | null>(null);
  const wireLabelCancelRef = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dragOver, setDragOver] = useState(false);
  const wireDragRef = useRef<{
    mode: 'segment' | 'straight';
    wireId: string;
    segmentIndex: number;
    startDoc: Point;
    originalPoints: Point[];
    startAnchored: boolean;
    endAnchored: boolean;
    moved: boolean;
    historyStarted: boolean;
  } | null>(null);
  const endpointDragRef = useRef<{
    wireId: string;
    end: 'from' | 'to';
    startDoc: Point;
    anchor: Point;
    anchorDir?: PinDir;
    freePoint: Point;
    moved: boolean;
    historyStarted: boolean;
  } | null>(null);
  const textDragRef = useRef<{
    componentId: string;
    kind: 'label' | 'value';
    startDoc: Point;
    startOffset: Point;
    moved: boolean;
    historyStarted: boolean;
  } | null>(null);
  const lastFitRef = useRef('');

  const vp = doc.viewport;
  const partMap = useMemo(() => new Map(doc.components.map((c) => [c.id, getPart(c.type)])), [doc.components]);

  useEffect(() => {
    if (tool !== 'wire') {
      setWireStart(null);
      setHoverWireId(null);
    }
  }, [tool]);

  const wireNet = useMemo(() => {
    const map = new Map<string, string>();
    for (const [wireId, netId] of netlist.wireNet) {
      const net = netlist.nets.find((n) => n.id === netId);
      if (net) map.set(wireId, net.name);
    }
    return map;
  }, [netlist]);

  const heatDomain = doc.domain === 'analog' || doc.domain === 'power';
  const heatByNet = useMemo(() => {
    const map = new Map<string, number>();
    for (const net of meters.nets) map.set(net.name, net.v);
    return map;
  }, [meters.nets]);
  const heatMax = useMemo(() => {
    let max = 1;
    for (const net of meters.nets) max = Math.max(max, Math.abs(net.v));
    return max;
  }, [meters.nets]);
  const heatColor = (voltage: number): string => {
    const t = Math.min(1, Math.max(0, Math.abs(voltage) / heatMax));
    return `hsl(${Math.round(210 * (1 - t))} 85% 52%)`;
  };

  const toDoc = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - vp.x) / vp.zoom,
        y: (clientY - rect.top - vp.y) / vp.zoom,
      };
    },
    [vp],
  );

  const fit = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const boxes = doc.components
      .map((c) => {
        const part = partMap.get(c.id);
        return part ? boundsOf(c, part) : null;
      })
      .filter((b): b is { x: number; y: number; width: number; height: number } => Boolean(b));
    setViewport(fitView(boxes, { width: rect.width, height: rect.height }));
  }, [doc.components, partMap, setViewport]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ width: rect.width, height: rect.height });
      setCanvasSize({ width: rect.width, height: rect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [setCanvasSize]);

  useEffect(() => {
    if (size.width === 0) return;
    if (lastFitRef.current === doc.id) return;
    lastFitRef.current = doc.id;
    fit();
  }, [doc.id, size.width, size.height, fit]);

  useEffect(() => {
    const onFit = () => fit();
    window.addEventListener('ecs:fit', onFit);
    return () => window.removeEventListener('ecs:fit', onFit);
  }, [fit]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const view = useCircuitStore.getState().doc.viewport;
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      const zoom = Math.min(2.5, Math.max(0.2, view.zoom * factor));
      setViewport({
        x: mx - (mx - view.x) * (zoom / view.zoom),
        y: my - (my - view.y) * (zoom / view.zoom),
        zoom,
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setViewport]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        setWireStart(null);
        setHoverWireId(null);
        setMarquee(null);
        dragRef.current = null;
        wireDragRef.current = null;
        endpointDragRef.current = null;
        textDragRef.current = null;
        setTool('select');
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [setTool]);

  useEffect(() => {
    if (!layoutMenu) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.canvas-toolbar') || target?.closest('.layout-action-menu')) return;
      setLayoutMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLayoutMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [layoutMenu]);

  useEffect(() => {
    const cancelWire = () => {
      setWireStart(null);
      setHoverWireId(null);
      dragRef.current = null;
      wireDragRef.current = null;
      endpointDragRef.current = null;
      textDragRef.current = null;
    };
    window.addEventListener('ecs:cancel-wire', cancelWire);
    return () => window.removeEventListener('ecs:cancel-wire', cancelWire);
  }, []);

  const zoomBy = (factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const zoom = Math.min(2.5, Math.max(0.2, vp.zoom * factor));
    setViewport({
      x: mx - (mx - vp.x) * (zoom / vp.zoom),
      y: my - (my - vp.y) * (zoom / vp.zoom),
      zoom,
    });
  };

  const applyAlign = (mode: AlignMode) => {
    const count = alignSelection(mode);
    setLayoutMenu(null);
    if (count > 0) {
      showToast(`已${ALIGN_LABELS[mode]} ${count} 个器件`, 'ok');
    } else {
      showToast('请先选择至少 2 个器件后再对齐', 'warn');
    }
  };

  const applyDistribute = (mode: DistributeMode) => {
    const count = distributeSelection(mode);
    setLayoutMenu(null);
    if (count > 0) {
      showToast(`已${DISTRIBUTE_LABELS[mode]} ${count} 个器件`, 'ok');
    } else {
      showToast('请先选择至少 3 个器件后再分布', 'warn');
    }
  };

  const openLayoutMenu = (kind: 'align' | 'distribute', button: HTMLButtonElement) => {
    if (layoutMenu?.kind === kind) {
      setLayoutMenu(null);
      return;
    }
    const rect = button.getBoundingClientRect();
    setLayoutMenu({
      kind,
      style: computePopupStyle(rect, {
        minWidth: kind === 'align' ? 164 : 176,
        maxHeight: 240,
        estimatedHeight: kind === 'align' ? 180 : 112,
      }),
    });
  };

  const startPan = (e: ReactPointerEvent) => {
    dragRef.current = {
      mode: 'pan',
      startClient: { x: e.clientX, y: e.clientY },
      startDoc: toDoc(e.clientX, e.clientY),
      lastDoc: toDoc(e.clientX, e.clientY),
      componentIds: [],
      viewportStart: { ...vp },
      moved: false,
      historyStarted: true,
    };
  };

  const endWiring = () => {
    setWireStart(null);
    setHoverWireId(null);
    setTool('select');
  };

  const handlePartPointerDown = (e: ReactPointerEvent, comp: Component) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if ((comp.type === 'SWITCH' || comp.type === 'LOGIC_SWITCH') && e.detail >= 2) {
      toggleState(comp.id, 'closed');
      return;
    }
    if ((comp.type === 'BUTTON' || comp.type === 'BUTTON_NC') && e.detail >= 2) {
      toggleState(comp.id, 'pressed');
      return;
    }
    let ids: string[];
    if (e.ctrlKey || e.metaKey) {
      selectComponent(comp.id, true);
      ids = [...selection.components, comp.id];
    } else if (selection.components.includes(comp.id)) {
      ids = selection.components;
      if (ids.length > 1) selectComponents(ids);
      else selectComponent(comp.id);
    } else {
      selectComponent(comp.id);
      ids = [comp.id];
    }
    const point = toDoc(e.clientX, e.clientY);
    dragRef.current = {
      mode: 'move',
      startClient: { x: e.clientX, y: e.clientY },
      startDoc: point,
      lastDoc: point,
      componentIds: ids,
      viewportStart: { ...vp },
      moved: false,
      historyStarted: false,
    };
  };

  const handleTextPointerDown = (
    e: ReactPointerEvent,
    comp: Component,
    kind: 'label' | 'value',
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectText(comp.id, kind);
    const offset = (kind === 'label' ? comp.labelOffset : comp.valueOffset) ?? { x: 0, y: 0 };
    textDragRef.current = {
      componentId: comp.id,
      kind,
      startDoc: toDoc(e.clientX, e.clientY),
      startOffset: { x: offset.x, y: offset.y },
      moved: false,
      historyStarted: false,
    };
  };

  const handlePinPointerDown = (e: ReactPointerEvent, comp: Component, pinId: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const part = partMap.get(comp.id);
    if (!part) return;
    const world = pinWorld(comp, part, pinId);
    if (!world) return;
    if (tool === 'netlabel') {
      const label = nextNetLabel();
      const dir =
        world.dir === 'left'
          ? { x: -1, y: 0 }
          : world.dir === 'right'
            ? { x: 1, y: 0 }
            : world.dir === 'up'
              ? { x: 0, y: -1 }
              : { x: 0, y: 1 };
      const span = Math.max(34, Math.ceil((label.length * 4.2 + 12) / 2) * 2);
      const start = { x: world.x, y: world.y };
      const end = { x: start.x + dir.x * span, y: start.y + dir.y * span };
      const wireId = addNetLabelStub({ componentId: comp.id, pinId }, [start, end], label);
      if (!wireId) return;
      const mid = polylineMidpoint([start, end]);
      setTool('select');
      openWireLabelEditor(wireId, mid.x, mid.y - 4, label);
      showToast('已新建网络标签，输入名称后回车', 'ok');
      return;
    }
    if (!wireStart) {
      const start = { x: world.x, y: world.y };
      setWireStart({ componentId: comp.id, pinId, point: start, ...createWireRoute(start), dir: world.dir });
      selectComponent(comp.id);
      setTool('wire');
      return;
    }
    if (wireStart.wireId && wireStart.end) {
      const wire = doc.wires.find((w) => w.id === wireStart.wireId);
      if (wire) {
        const route = finishWireRoute(
          { points: wireStart.points, axis: wireStart.axis },
          { x: world.x, y: world.y },
          wireStart.dir,
          world.dir,
        );
        const nextPoints =
          wireStart.end === 'to'
            ? [...wire.points, ...route.slice(1)]
            : [...route.slice().reverse(), ...wire.points.slice(1)];
        patchWire(
          wire.id,
          wireStart.end === 'to'
            ? { points: nextPoints, to: { componentId: comp.id, pinId } }
            : { points: nextPoints, from: { componentId: comp.id, pinId } },
        );
        showToast(`已连接 ${comp.label}.${pinId}`, 'ok');
      }
      endWiring();
      return;
    }
    if (!wireStart.componentId || !wireStart.pinId) {
      endWiring();
      return;
    }
    if (wireStart.componentId === comp.id && wireStart.pinId === pinId) {
      endWiring();
      return;
    }
    const points = finishWireRoute(
      { points: wireStart.points, axis: wireStart.axis },
      { x: world.x, y: world.y },
      wireStart.dir,
      world.dir,
    );
    addWire(
      { componentId: wireStart.componentId, pinId: wireStart.pinId },
      { componentId: comp.id, pinId },
      points,
    );
    endWiring();
    showToast(`已连接 ${wireStart.componentId} → ${comp.label}.${pinId}`, 'ok');
  };

  const openWireLabelEditor = (wireId: string, x: number, y: number, draft: string) => {
    wireLabelCancelRef.current = false;
    setWireLabelEdit({ wireId, x, y, draft });
  };

  const commitWireLabelEditor = () => {
    const edit = wireLabelEdit;
    if (!edit) return;
    const next = edit.draft.trim();
    patchWire(edit.wireId, { netLabel: next || undefined });
    setWireLabelEdit(null);
  };

  const nextNetLabel = (): string => {
    const used = new Set<string>();
    for (const wire of doc.wires) if (wire.netLabel) used.add(wire.netLabel);
    let index = 1;
    while (used.has(`NET${index}`)) index += 1;
    return `NET${index}`;
  };

  const handleWirePointerDown = (e: ReactPointerEvent, wire: Wire) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const point = toDoc(e.clientX, e.clientY);

    if (!wireStart && tool === 'netlabel') {
      const mid = polylineMidpoint(wire.points);
      setTool('select');
      openWireLabelEditor(wire.id, mid.x, mid.y - 4, wire.netLabel ?? '');
      return;
    }

    if (!wireStart && tool === 'wire') {
      const first = wire.points[0];
      const last = wire.points[wire.points.length - 1];
      const threshold = 9 / vp.zoom;
      if (first && !wire.from && Math.hypot(point.x - first.x, point.y - first.y) <= threshold) {
        setWireStart({ point: first, ...createWireRoute(first), wireId: wire.id, end: 'from' });
        selectWire(wire.id);
        setTool('wire');
        return;
      }
      if (last && !wire.to && !wire.join && Math.hypot(point.x - last.x, point.y - last.y) <= threshold) {
        setWireStart({ point: last, ...createWireRoute(last), wireId: wire.id, end: 'to' });
        selectWire(wire.id);
        setTool('wire');
        return;
      }
    }

    if (!wireStart && tool === 'select') {
      const first = wire.points[0];
      const last = wire.points[wire.points.length - 1];
      const threshold = 9 / vp.zoom;
      const nearStart = first && !wire.from && Math.hypot(point.x - first.x, point.y - first.y) <= threshold;
      const nearEnd =
        last && !wire.to && !wire.join && Math.hypot(point.x - last.x, point.y - last.y) <= threshold;
      if (nearStart || nearEnd) {
        const end: 'from' | 'to' = nearStart ? 'from' : 'to';
        const anchorRef = end === 'to' ? wire.from : wire.to;
        const anchorComp = anchorRef ? doc.components.find((c) => c.id === anchorRef.componentId) : undefined;
        const anchorPart = anchorComp ? partMap.get(anchorComp.id) : undefined;
        const anchorDir =
          anchorComp && anchorPart && anchorRef
            ? pinWorld(anchorComp, anchorPart, anchorRef.pinId)?.dir
            : undefined;
        selectWire(wire.id, e.ctrlKey || e.metaKey);
        endpointDragRef.current = {
          wireId: wire.id,
          end,
          startDoc: point,
          anchor: { ...(end === 'to' ? first : last) },
          anchorDir,
          freePoint: { ...(end === 'to' ? last : first) },
          moved: false,
          historyStarted: false,
        };
        return;
      }
    }

    if (wireStart) {
      if (!wireStart.componentId || !wireStart.pinId) return;
      const hit = nearestPointOnPolyline(wire.points, point);
      if (!hit) return;
      const startComp = doc.components.find((c) => c.id === wireStart.componentId);
      const startPart = startComp ? partMap.get(startComp.id) : undefined;
      const startWorld = startComp && startPart
        ? pinWorld(startComp, startPart, wireStart.pinId)
        : { ...wireStart.point, dir: undefined as PinDir | undefined };
      if (!startWorld) return;
      addWireToWire(
        { componentId: wireStart.componentId, pinId: wireStart.pinId },
        wire.id,
        finishWireRoute(
          { points: wireStart.points, axis: wireStart.axis },
          hit.point,
          wireStart.dir ?? startWorld.dir,
          null,
        ),
      );
      endWiring();
      showToast('已连接到导线上', 'ok');
      return;
    }

    const additiveSelect = e.ctrlKey || e.metaKey;
    if (tool === 'wire') {
      selectWire(wire.id, additiveSelect);
      return;
    }

    selectWire(wire.id, additiveSelect);
    if (additiveSelect) return;
    const hit = nearestPointOnPolyline(wire.points, point);
    if (!hit) return;
    if (wire.points.length === 2) {
      wireDragRef.current = {
        mode: 'straight',
        wireId: wire.id,
        segmentIndex: 0,
        startDoc: point,
        originalPoints: wire.points.map((p) => ({ ...p })),
        startAnchored: Boolean(wire.from),
        endAnchored: Boolean(wire.to || wire.join),
        moved: false,
        historyStarted: false,
      };
      return;
    }
    if (!isSegmentMovable(wire, hit.segmentIndex)) return;
    wireDragRef.current = {
      mode: 'segment',
      wireId: wire.id,
      segmentIndex: hit.segmentIndex,
      startDoc: point,
      originalPoints: wire.points.map((p) => ({ ...p })),
      startAnchored: Boolean(wire.from),
      endAnchored: Boolean(wire.to || wire.join),
      moved: false,
      historyStarted: false,
    };
  };

  const handleBackgroundDown = (e: ReactPointerEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (tool === 'netlabel') {
      showToast('点击引脚或已有导线添加网络标签', 'info');
      return;
    }
    if (wireStart) {
      const point = toDoc(e.clientX, e.clientY);
      if (wireStart.componentId && wireStart.pinId) {
        addDanglingWire(
          { componentId: wireStart.componentId, pinId: wireStart.pinId },
          finishWireRoute({ points: wireStart.points, axis: wireStart.axis }, point, wireStart.dir, null),
        );
        endWiring();
        return;
      }
      if (wireStart.wireId && wireStart.end) {
        const wire = doc.wires.find((w) => w.id === wireStart.wireId);
        if (wire) {
          const route = finishWireRoute(
            { points: wireStart.points, axis: wireStart.axis },
            point,
            wireStart.dir,
            null,
          );
          const nextPoints =
            wireStart.end === 'to'
              ? [...wire.points, ...route.slice(1)]
              : [...route.slice().reverse(), ...wire.points.slice(1)];
          patchWire(wire.id, { points: nextPoints });
        }
        endWiring();
        return;
      }
      endWiring();
      return;
    }
    const point = toDoc(e.clientX, e.clientY);
    clearSelection();
    setMarquee({ start: point, current: point });
    dragRef.current = {
      mode: 'marquee',
      startClient: { x: e.clientX, y: e.clientY },
      startDoc: point,
      lastDoc: point,
      componentIds: [],
      viewportStart: { ...vp },
      moved: false,
      historyStarted: true,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent) => {
    const point = toDoc(e.clientX, e.clientY);
    setCursor(point);
    const panDrag = dragRef.current;
    if (panDrag?.mode === 'pan') {
      const dx = e.clientX - panDrag.startClient.x;
      const dy = e.clientY - panDrag.startClient.y;
      setViewport({ ...panDrag.viewportStart, x: panDrag.viewportStart.x + dx, y: panDrag.viewportStart.y + dy });
      panDrag.moved = panDrag.moved || Math.abs(dx) + Math.abs(dy) > 3;
      return;
    }
    const textDrag = textDragRef.current;
    if (textDrag) {
      const dx = point.x - textDrag.startDoc.x;
      const dy = point.y - textDrag.startDoc.y;
      if (!textDrag.moved && Math.abs(dx) + Math.abs(dy) > 1.5) textDrag.moved = true;
      if (textDrag.moved) {
        if (!textDrag.historyStarted) {
          beginHistory();
          textDrag.historyStarted = true;
        }
        const comp = useCircuitStore.getState().doc.components.find((c) => c.id === textDrag.componentId);
        const local = comp ? worldDeltaToLocal(comp, dx, dy) : { x: dx, y: dy };
        moveTextOffset(textDrag.componentId, textDrag.kind, {
          x: textDrag.startOffset.x + local.x,
          y: textDrag.startOffset.y + local.y,
        });
      }
      return;
    }
    if (wireStart) {
      setWireStart((ws) => {
        if (!ws) return ws;
        const next = advanceWireRoute({ points: ws.points, axis: ws.axis }, point, 9 / vp.zoom);
        if (next.points === ws.points && next.axis === ws.axis) return ws;
        return { ...ws, points: next.points, axis: next.axis };
      });
      return;
    }
    const endpointDrag = endpointDragRef.current;
    if (endpointDrag) {
      const dx = point.x - endpointDrag.startDoc.x;
      const dy = point.y - endpointDrag.startDoc.y;
      if (!endpointDrag.moved && Math.abs(dx) + Math.abs(dy) > 1.5) endpointDrag.moved = true;
      if (endpointDrag.moved) {
        if (!endpointDrag.historyStarted) {
          beginHistory();
          endpointDrag.historyStarted = true;
        }
        const free = { x: snap(point.x, 1), y: snap(point.y, 1) };
        const points =
          endpointDrag.end === 'to'
            ? orthoRouteDirected(endpointDrag.anchor, free, endpointDrag.anchorDir, null)
            : orthoRouteDirected(free, endpointDrag.anchor, null, endpointDrag.anchorDir);
        updateWirePoints(endpointDrag.wireId, points);
      }
      return;
    }
    const wireDrag = wireDragRef.current;
    if (wireDrag) {
      const dx = point.x - wireDrag.startDoc.x;
      const dy = point.y - wireDrag.startDoc.y;
      if (!wireDrag.moved && Math.abs(dx) + Math.abs(dy) > 1.5) wireDrag.moved = true;
      if (wireDrag.moved) {
        if (!wireDrag.historyStarted) {
          beginHistory();
          wireDrag.historyStarted = true;
        }
        const next =
          wireDrag.mode === 'straight'
            ? doglegWirePoints(
                wireDrag.originalPoints[0],
                wireDrag.originalPoints[1],
                Math.round(dx),
                Math.round(dy),
              )
            : moveWireSegment(
                wireDrag.originalPoints,
                wireDrag.segmentIndex,
                Math.round(dx),
                Math.round(dy),
                wireDrag.startAnchored,
                wireDrag.endAnchored,
              );
        updateWirePoints(wireDrag.wireId, next);
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'move') {
      const dx = snap(point.x - drag.lastDoc.x, 1);
      const dy = snap(point.y - drag.lastDoc.y, 1);
      if (!drag.moved && Math.abs(point.x - drag.startDoc.x) + Math.abs(point.y - drag.startDoc.y) > 2) {
        drag.moved = true;
      }
      if (drag.moved) {
        if (!drag.historyStarted) {
          beginHistory();
          drag.historyStarted = true;
        }
        moveComponents(drag.componentIds, dx, dy);
        drag.lastDoc = point;
      }
      return;
    }
    if (drag.mode === 'marquee') {
      setMarquee({ start: drag.startDoc, current: point });
    }
  };

  const handlePointerUp = () => {
    const textDrag = textDragRef.current;
    textDragRef.current = null;
    if (textDrag) {
      if (textDrag.moved) touch();
      return;
    }
    const endpointDrag = endpointDragRef.current;
    endpointDragRef.current = null;
    if (endpointDrag) {
      if (endpointDrag.moved) {
        const live = useCircuitStore.getState().doc.wires.find((w) => w.id === endpointDrag.wireId);
        if (live) updateWirePoints(live.id, normalizeWirePoints(live.points));
        touch();
      } else {
        // 单击未连接的端点：从该点继续布线。
        setWireStart({
          point: endpointDrag.freePoint,
          ...createWireRoute(endpointDrag.freePoint),
          wireId: endpointDrag.wireId,
          end: endpointDrag.end,
        });
        setTool('wire');
      }
      return;
    }
    const wireDrag = wireDragRef.current;
    wireDragRef.current = null;
    if (wireDrag?.moved) {
      const live = useCircuitStore.getState().doc.wires.find((w) => w.id === wireDrag.wireId);
      if (live) updateWirePoints(live.id, normalizeWirePoints(live.points));
      touch();
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.mode === 'move' && drag.moved) touch();
    if (drag.mode === 'marquee' && marquee) {
      const x = Math.min(marquee.start.x, marquee.current.x);
      const y = Math.min(marquee.start.y, marquee.current.y);
      const width = Math.abs(marquee.current.x - marquee.start.x);
      const height = Math.abs(marquee.current.y - marquee.start.y);
      if (width > 4 || height > 4) {
        const rect = { x, y, width, height };
        const ids = doc.components
          .filter((c) => {
            const part = partMap.get(c.id);
            return part ? rectsIntersect(rect, boundsOf(c, part)) : false;
          })
          .map((c) => c.id);
        const wireIds = doc.wires
          .filter((w) => polylineIntersectsRect(w.points, rect))
          .map((w) => w.id);
        selectItems(ids, wireIds);
      }
      setMarquee(null);
    }
  };

  const cursorStyle =
    dragRef.current?.mode === 'pan'
      ? 'grabbing'
      : tool === 'wire' || tool === 'netlabel'
        ? 'crosshair'
        : 'default';

  const selectedOne = selection.components.length === 1 ? doc.components.find((c) => c.id === selection.components[0]) : null;
  const selectedPart = selectedOne ? partMap.get(selectedOne.id) : null;

  return (
    <div
      className={`canvas-surface ${dragOver ? 'is-drop-target' : ''}`}
      ref={containerRef}
      style={{
        backgroundSize: `${18 * vp.zoom}px ${18 * vp.zoom}px`,
        backgroundPosition: `${vp.x - 9}px ${vp.y - 9}px`,
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('application/x-ecs-part')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDragOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const type = event.dataTransfer.getData('application/x-ecs-part');
        const part = getPart(type);
        if (!part) return;
        const point = toDoc(event.clientX, event.clientY);
        const x = Math.round((point.x - part.width / 2) / 10) * 10;
        const y = Math.round((point.y - part.height / 2) / 10) * 10;
        const id = addComponent(type, x, y);
        if (id) {
          notePartUsed(type);
          showToast(`已放置 ${part.name}`, 'ok');
        }
      }}
    >
      <div className="canvas-vignette" />
      <svg
        ref={svgRef}
        className="schematic"
        style={{ cursor: cursorStyle }}
        onPointerDown={handleBackgroundDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <g transform={`translate(${vp.x} ${vp.y}) scale(${vp.zoom})`}>
          <g className="wire-layer">
            {doc.wires.map((wire) => {
              const netName = wireNet.get(wire.id);
              const level = netName ? netLevels[netName] : undefined;
              const levelClass = level === undefined ? 'none' : LEVEL_CLASS[String(level)] ?? 'float';
              const voltage = netName ? heatByNet.get(netName) : undefined;
              const heatOn = heatmap && heatDomain && voltage !== undefined;
              const isSelected = selection.wires.includes(wire.id);
              const path = pointsToPath(wire.points);
              const labelPoint = polylineMidpoint(wire.points);
              const labelX = labelPoint.x;
              const labelY = labelPoint.y - 4;
              const endpoint = wire.points[wire.points.length - 1];
              const connectable = Boolean(wireStart);
              return (
                <g
                  key={wire.id}
                  className={`wire-group ${isSelected ? 'is-selected' : ''} ${
                    hoverWireId === wire.id ? 'is-wire-target' : ''
                  }`}
                >
                  <path
                    d={path}
                    className={`wire-hit ${connectable ? 'is-connectable' : ''}`}
                    onPointerDown={(e) => handleWirePointerDown(e, wire)}
                    onDoubleClick={(e) => {
                      if (wireStart) return;
                      e.stopPropagation();
                      openWireLabelEditor(wire.id, labelX, labelY, wire.netLabel ?? '');
                    }}
                    onPointerEnter={() => {
                      if (connectable) setHoverWireId(wire.id);
                    }}
                    onPointerLeave={() => {
                      if (hoverWireId === wire.id) setHoverWireId(null);
                    }}
                  />
                  <path
                    d={path}
                    className={`wire wire--${levelClass}${heatOn ? ' wire--heat' : ''}`}
                    style={heatOn ? { stroke: heatColor(voltage ?? 0) } : undefined}
                  />
                  {wire.join && endpoint && (
                    <circle className="wire-junction" cx={endpoint.x} cy={endpoint.y} r={2.8} />
                  )}
                  {!wire.to && !wire.join && endpoint && (
                    <circle className="wire-dangling" cx={endpoint.x} cy={endpoint.y} r={3} />
                  )}
                  {!wire.from && wire.points[0] && (
                    <circle
                      className="wire-dangling"
                      cx={wire.points[0].x}
                      cy={wire.points[0].y}
                      r={3}
                    />
                  )}
                  {wire.netLabel && wireLabelEdit?.wireId !== wire.id && (
                    <text
                      className="wire-label"
                      x={labelX}
                      y={labelY}
                      textAnchor="middle"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (tool === 'netlabel') {
                          setTool('select');
                          openWireLabelEditor(wire.id, labelX, labelY, wire.netLabel ?? '');
                          return;
                        }
                        selectWire(wire.id);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        openWireLabelEditor(wire.id, labelX, labelY, wire.netLabel ?? '');
                      }}
                    >
                      {wire.netLabel}
                    </text>
                  )}
                </g>
              );
            })}
            {wireLabelEdit && (
              <foreignObject
                x={wireLabelEdit.x - 60}
                y={wireLabelEdit.y - 14}
                width={120}
                height={22}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="canvas-value-editor" onPointerDown={(e) => e.stopPropagation()}>
                  <input
                    className="canvas-value-input"
                    autoFocus
                    value={wireLabelEdit.draft}
                    placeholder="导线名称"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) =>
                      setWireLabelEdit((edit) => (edit ? { ...edit, draft: e.target.value } : edit))
                    }
                    onPointerDown={(e) => e.stopPropagation()}
                    onBlur={() => {
                      if (!wireLabelCancelRef.current) commitWireLabelEditor();
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') commitWireLabelEditor();
                      if (e.key === 'Escape') {
                        wireLabelCancelRef.current = true;
                        setWireLabelEdit(null);
                      }
                    }}
                  />
                </div>
              </foreignObject>
            )}
            {wireStart && cursor && (
              <path
                d={pointsToPath(previewWireRoute({ points: wireStart.points, axis: wireStart.axis }, cursor))}
                className="wire-preview"
              />
            )}
          </g>
          <g className="part-layer">
            {doc.components.map((comp) => {
              const part = partMap.get(comp.id);
              if (!part) return null;
              return (
                <PartView
                  key={comp.id}
                  comp={comp}
                  part={part}
                  selected={selection.components.includes(comp.id)}
                  selectedText={textSelection?.componentId === comp.id ? textSelection.kind : null}
                  pinLevels={pinLevels}
                  onPartPointerDown={handlePartPointerDown}
                  onPinPointerDown={handlePinPointerDown}
                  onTextPointerDown={handleTextPointerDown}
                />
              );
            })}
          </g>
          {marquee && (
            <rect
              x={Math.min(marquee.start.x, marquee.current.x)}
              y={Math.min(marquee.start.y, marquee.current.y)}
              width={Math.abs(marquee.current.x - marquee.start.x)}
              height={Math.abs(marquee.current.y - marquee.start.y)}
              className="marquee"
            />
          )}
        </g>
      </svg>

      <div className="canvas-toolbar">
        <button className={`tool-btn ${tool === 'select' ? 'is-active' : ''}`} onClick={() => setTool('select')} title="选择 (Esc)">
          <MousePointer2 className="icon" />
        </button>
        <button className={`tool-btn ${tool === 'wire' ? 'is-active' : ''}`} onClick={() => setTool('wire')} title="连线 (点击引脚)">
          <GitBranch className="icon" />
        </button>
        <button
          className={`tool-btn ${tool === 'netlabel' ? 'is-active' : ''}`}
          onClick={() => setTool(tool === 'netlabel' ? 'select' : 'netlabel')}
          title="新建网络标签（点击引脚或已有导线）"
          aria-label="新建网络标签"
        >
          <span className="tool-letter" aria-hidden="true">
            N
          </span>
        </button>
        <span className="tool-sep" />
        <button className="tool-btn" onClick={rotateActiveSelection} title="旋转选中 (R)">
          <RotateCw className="icon" />
        </button>
        <button className="tool-btn" onClick={mirrorSelection} title="镜像选中 (X)">
          <FlipHorizontal className="icon" />
        </button>
        <button className="tool-btn" onClick={deleteSelection} title="删除选中 (Delete)">
          <Trash2 className="icon" />
        </button>
        <span className="tool-sep" />
        {heatDomain && (
          <button
            className={`tool-btn ${heatmap ? 'is-active' : ''}`}
            onClick={toggleHeatmap}
            title="电压热力着色（0 V 蓝 → 最高电压红）"
          >
            <Flame className="icon" />
          </button>
        )}
        <button className="tool-btn" onClick={fit} title="适配视图 (F)">
          <Maximize className="icon" />
        </button>
        <button
          className={`tool-btn ${layoutMenu?.kind === 'align' ? 'is-active' : ''}`}
          onClick={(event) => openLayoutMenu('align', event.currentTarget)}
          title="对齐选中器件"
          aria-label="对齐选中器件"
          aria-haspopup="menu"
          aria-expanded={layoutMenu?.kind === 'align'}
        >
          <AlignStartVertical className="icon" />
        </button>
        <button
          className={`tool-btn ${layoutMenu?.kind === 'distribute' ? 'is-active' : ''}`}
          onClick={(event) => openLayoutMenu('distribute', event.currentTarget)}
          title="分布选中器件"
          aria-label="分布选中器件"
          aria-haspopup="menu"
          aria-expanded={layoutMenu?.kind === 'distribute'}
        >
          <AlignHorizontalSpaceAround className="icon" />
        </button>
      </div>

      {layoutMenu &&
        createPortal(
          <div
            className="model-picker-panel layout-action-menu"
            style={layoutMenu.style}
            role="menu"
            aria-label={layoutMenu.kind === 'align' ? '对齐方式' : '分布方式'}
          >
            <div className="model-picker-list">
              {layoutMenu.kind === 'align'
                ? ALIGN_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.mode}
                        type="button"
                        role="menuitem"
                        className="model-picker-option layout-action-item"
                        onClick={() => applyAlign(option.mode)}
                      >
                        <span className="layout-action-label">
                          <Icon className="icon" />
                          <span>{option.label}</span>
                        </span>
                      </button>
                    );
                  })
                : DISTRIBUTE_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.mode}
                        type="button"
                        role="menuitem"
                        className="model-picker-option layout-action-item"
                        onClick={() => applyDistribute(option.mode)}
                      >
                        <span className="layout-action-label">
                          <Icon className="icon" />
                          <span>{option.label}</span>
                        </span>
                      </button>
                    );
                  })}
            </div>
          </div>,
          document.body,
        )}

      <div className="canvas-status">
        <CircleDot className="icon" style={{ width: 12, height: 12 }} />
        {selectedOne && selectedPart
          ? `${selectedOne.label} · ${selectedPart.name}`
          : selection.wires.length > 0
            ? `已选导线 ${selection.wires.length} 段`
            : `${doc.components.length} 器件 · ${doc.wires.length} 导线`}
      </div>

      <div className="canvas-hint">
        {tool === 'netlabel'
          ? '点击引脚或已有导线添加网络标签，Esc 取消'
          : wireStart
          ? '点击引脚或导线完成连线，Esc 取消'
          : `从左侧拖入器件 · 点击引脚连线 · 空格旋转 · 中键拖拽平移 · 滚轮缩放${
              doc.components.some((c) => c.type === 'BUTTON' || c.type === 'SWITCH' || c.type === 'LOGIC_SWITCH')
                ? ' · 数字键 1–8 触发按键'
                : ''
            }`}
      </div>

      {heatmap && heatDomain && (
        <div className="heat-legend">
          <span>0 V</span>
          <span className="heat-legend-bar" />
          <span>{heatMax.toFixed(1)} V</span>
        </div>
      )}

      <div className="zoom-box">
        <button className="tool-btn" onClick={() => zoomBy(1 / 1.15)}>
          <ZoomOut className="icon" />
        </button>
        <span>{Math.round(vp.zoom * 100)}%</span>
        <button className="tool-btn" onClick={() => zoomBy(1.15)}>
          <ZoomIn className="icon" />
        </button>
      </div>
    </div>
  );
}
