import { create } from 'zustand';
import type { CircuitDoc, Component, Domain, PinRef, Point, Rotation, Wire } from '../model/types';
import { getPart } from '../parts/registry';
import { uid } from '../lib/id';
import {
  deleteDoc,
  exportDocJson,
  importDocJson,
  loadDocById,
  loadLastDoc,
  markLastDoc,
  normalizeImportedDoc,
  saveDocNow,
  scheduleSave,
} from '../lib/storage';
import { EXAMPLE_BUILDERS, blankDoc, findExample } from '../examples';
import { forceWireEndpoints, reanchorWires, syncJoinedWires } from '../lib/wires';
import {
  computeAlignMoves,
  computeDistributeMoves,
  type AlignMode,
  type ComponentMove,
  type DistributeMode,
} from '../lib/layoutOps';

export type Tool = 'select' | 'wire' | 'netlabel';

const HISTORY_LIMIT = 50;

const clone = (doc: CircuitDoc): CircuitDoc => structuredClone(doc);

/** 进程内剪贴板：只保存器件与两端都在选区内的导线。 */
let clipboard: { components: Component[]; wires: Wire[] } | null = null;

interface Selection {
  components: string[];
  wires: string[];
}

export interface TextSelection {
  componentId: string;
  kind: 'label' | 'value';
}

export interface AddComponentOptions {
  label?: string;
  rot?: Rotation;
  mirror?: boolean;
  params?: Record<string, number | string>;
}

interface CircuitState {
  doc: CircuitDoc;
  selection: Selection;
  textSelection: TextSelection | null;
  tool: Tool;
  past: CircuitDoc[];
  future: CircuitDoc[];
  loadDomain: (domain: Domain, doc?: CircuitDoc) => void;
  setDoc: (doc: CircuitDoc) => void;
  loadExample: (domain: Domain) => void;
  loadExampleDoc: (id: string) => boolean;
  createBlank: (domain: Domain) => void;
  renameProject: (name: string) => void;
  openProject: (id: string) => boolean;
  deleteProject: (id: string) => void;
  importProject: (text: string) => { ok: boolean; error?: string; id?: string; name?: string };
  exportProject: () => string;
  addComponent: (type: string, x: number, y: number, options?: AddComponentOptions) => string | null;
  updateComponent: (id: string, patch: Partial<CircuitDoc['components'][number]>) => void;
  setParam: (id: string, key: string, value: number | string) => void;
  renameComponent: (id: string, label: string) => void;
  toggleState: (id: string, key: string, value?: unknown) => void;
  beginHistory: () => void;
  applyLayoutMoves: (moves: ComponentMove[]) => void;
  moveComponents: (ids: string[], dx: number, dy: number) => void;
  /** 按包围盒对齐器件；少于 2 个返回 0。 */
  alignComponents: (ids: string[], mode: AlignMode) => number;
  alignSelection: (mode: AlignMode) => number;
  /** 按包围盒等距分布器件；少于 3 个返回 0。 */
  distributeComponents: (ids: string[], mode: DistributeMode) => number;
  distributeSelection: (mode: DistributeMode) => number;
  selectText: (componentId: string, kind: TextSelection['kind']) => void;
  moveTextOffset: (componentId: string, kind: TextSelection['kind'], offset: Point) => void;
  rotateText: (componentId: string, kind: TextSelection['kind']) => void;
  rotateActiveSelection: () => void;
  rotateSelection: () => void;
  mirrorSelection: () => void;
  deleteSelection: () => void;
  copySelection: () => number;
  pasteClipboard: () => number;
  addWire: (from: PinRef, to: PinRef, points: Point[], netLabel?: string) => void;
  addDanglingWire: (from: PinRef, points: Point[]) => void;
  addNetLabelStub: (from: PinRef, points: Point[], netLabel: string) => string | null;
  addNetLabelStubs: (entries: Array<{ from: PinRef; points: Point[]; netLabel: string }>) => string[];
  addWireToWire: (from: PinRef, targetWireId: string, points: Point[], netLabel?: string) => void;
  updateWirePoints: (id: string, points: Point[]) => void;
  patchWire: (id: string, patch: Partial<Pick<Wire, 'points' | 'from' | 'to' | 'join' | 'netLabel'>>) => void;
  setTool: (tool: Tool) => void;
  selectComponent: (id: string, additive?: boolean) => void;
  selectWire: (id: string, additive?: boolean) => void;
  selectComponents: (ids: string[]) => void;
  selectItems: (componentIds: string[], wireIds: string[]) => void;
  clearSelection: () => void;
  setViewport: (viewport: CircuitDoc['viewport']) => void;
  setFirmware: (firmware: CircuitDoc['firmware']) => void;
  undo: () => void;
  redo: () => void;
  touch: () => void;
}

const initialDoc = EXAMPLE_BUILDERS.digital();

export const useCircuitStore = create<CircuitState>()((set, get) => ({
  doc: initialDoc,
  selection: { components: [], wires: [] },
  textSelection: null,
  tool: 'select',
  past: [],
  future: [],

  loadDomain: (domain, doc) => {
    const next = doc ?? loadLastDoc(domain) ?? EXAMPLE_BUILDERS[domain]();
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    scheduleSave(next);
  },

  setDoc: (doc) => {
    set({ doc, past: [], future: [], selection: { components: [], wires: [] }, textSelection: null });
    scheduleSave(doc);
  },

  loadExample: (domain) => {
    const next = EXAMPLE_BUILDERS[domain]();
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    scheduleSave(next);
  },

  loadExampleDoc: (id) => {
    const entry = findExample(id);
    if (!entry) return false;
    const next = entry.build();
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    scheduleSave(next);
    return true;
  },

  createBlank: (domain) => {
    const next = blankDoc(domain);
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    scheduleSave(next);
  },

  renameProject: (name) => {
    const { doc } = get();
    const next = { ...doc, name, updatedAt: Date.now() };
    set({ doc: next });
    scheduleSave(next);
  },

  openProject: (id) => {
    const next = loadDocById(id);
    if (!next) return false;
    markLastDoc(next);
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    return true;
  },

  deleteProject: (id) => {
    deleteDoc(id);
    const current = get().doc;
    if (current.id === id) get().loadDomain(current.domain);
  },

  importProject: (text) => {
    const parsed = importDocJson(text);
    const next = parsed ? normalizeImportedDoc(parsed) : null;
    if (!next) {
      return { ok: false, error: 'JSON 不是有效工程（需要 domain、components、wires 字段）' };
    }
    saveDocNow(next);
    set({
      doc: next,
      selection: { components: [], wires: [] },
      textSelection: null,
      tool: 'select',
      past: [],
      future: [],
    });
    return { ok: true, id: next.id, name: next.name };
  },

  exportProject: () => exportDocJson(get().doc),

  addComponent: (type, x, y, options) => {
    const part = getPart(type);
    if (!part) return null;
    const { doc } = get();
    let index = 1;
    const labels = new Set(doc.components.map((c) => c.label));
    const customLabel = options?.label?.trim();
    if (!customLabel) {
      while (labels.has(`${part.prefix}${index}`)) index += 1;
    }
    const id = uid('cmp');
    const component = {
      id,
      type,
      x,
      y,
      rot: options?.rot ?? (0 as Rotation),
      mirror: options?.mirror ?? false,
      label: customLabel || `${part.prefix}${index}`,
      params: { ...part.defaults, ...(options?.params ?? {}) },
    };
    const next = {
      ...doc,
      components: [...doc.components, component],
      updatedAt: Date.now(),
    };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [id], wires: [] },
      textSelection: null,
    });
    scheduleSave(next);
    return id;
  },

  updateComponent: (id, patch) => {
    const { doc } = get();
    const next = {
      ...doc,
      components: doc.components.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  setParam: (id, key, value) => {
    const { doc } = get();
    const next = {
      ...doc,
      components: doc.components.map((c) =>
        c.id === id ? { ...c, params: { ...c.params, [key]: value } } : c,
      ),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  renameComponent: (id, label) => {
    const { doc } = get();
    const next = {
      ...doc,
      components: doc.components.map((c) => (c.id === id ? { ...c, label } : c)),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  toggleState: (id, key, value) => {
    const { doc } = get();
    const next = {
      ...doc,
      components: doc.components.map((c) => {
        if (c.id !== id) return c;
        const state = { ...(c.state ?? {}) };
        state[key] = value === undefined ? !state[key] : value;
        return { ...c, state };
      }),
      updatedAt: Date.now(),
    };
    set({ doc: next });
    scheduleSave(next);
  },

  beginHistory: () => {
    const { doc, past } = get();
    set({ past: [...past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
  },

  moveComponents: (ids, dx, dy) => {
    if (ids.length === 0 || (dx === 0 && dy === 0)) return;
    const { doc } = get();
    const moved = new Set(ids);
    const components = doc.components.map((c) =>
      moved.has(c.id) ? { ...c, x: Math.round(c.x + dx), y: Math.round(c.y + dy) } : c,
    );
    const wires = syncJoinedWires(reanchorWires(doc.wires, components, moved));
    const next = {
      ...doc,
      components,
      wires,
      updatedAt: Date.now(),
    };
    set({ doc: next });
    scheduleSave(next);
  },

  alignComponents: (ids, mode) => {
    const { doc } = get();
    const moves = computeAlignMoves(doc, ids, mode);
    if (moves.length === 0) return 0;
    get().applyLayoutMoves(moves);
    return moves.length;
  },

  alignSelection: (mode) => get().alignComponents(get().selection.components, mode),

  distributeComponents: (ids, mode) => {
    const { doc } = get();
    const moves = computeDistributeMoves(doc, ids, mode);
    if (moves.length === 0) return 0;
    get().applyLayoutMoves(moves);
    return moves.length;
  },

  distributeSelection: (mode) => get().distributeComponents(get().selection.components, mode),

  applyLayoutMoves: (moves: ComponentMove[]) => {
    const { doc } = get();
    const map = new Map(moves.map((move) => [move.id, move]));
    const moved = new Set(map.keys());
    const components = doc.components.map((comp) => {
      const move = map.get(comp.id);
      return move ? { ...comp, x: move.x, y: move.y } : comp;
    });
    const wires = syncJoinedWires(reanchorWires(doc.wires, components, moved));
    const next = { ...doc, components, wires, updatedAt: Date.now() };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  selectText: (componentId, kind) => {
    set({
      selection: { components: [componentId], wires: [] },
      textSelection: { componentId, kind },
    });
  },

  moveTextOffset: (componentId, kind, offset) => {
    const { doc } = get();
    const point = { x: Math.round(offset.x * 10) / 10, y: Math.round(offset.y * 10) / 10 };
    const next = {
      ...doc,
      components: doc.components.map((c) => {
        if (c.id !== componentId) return c;
        return kind === 'label' ? { ...c, labelOffset: point } : { ...c, valueOffset: point };
      }),
      updatedAt: Date.now(),
    };
    set({ doc: next });
    scheduleSave(next);
  },

  rotateText: (componentId, kind) => {
    const { doc } = get();
    const nextRot = (value: number | undefined) =>
      (((value ?? 0) + 90) % 360) as CircuitDoc['components'][number]['rot'];
    const next = {
      ...doc,
      components: doc.components.map((c) => {
        if (c.id !== componentId) return c;
        return kind === 'label'
          ? { ...c, labelRotation: nextRot(c.labelRotation) }
          : { ...c, valueRotation: nextRot(c.valueRotation) };
      }),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  rotateActiveSelection: () => {
    const { textSelection } = get();
    if (textSelection) {
      get().rotateText(textSelection.componentId, textSelection.kind);
      return;
    }
    get().rotateSelection();
  },

  rotateSelection: () => {
    const { doc, selection } = get();
    if (selection.components.length === 0) return;
    const moved = new Set(selection.components);
    const components = doc.components.map((c) =>
      moved.has(c.id)
        ? { ...c, rot: (((c.rot + 90) % 360) as CircuitDoc['components'][number]['rot']) }
        : c,
    );
    const next = {
      ...doc,
      components,
      wires: syncJoinedWires(reanchorWires(doc.wires, components, moved)),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  mirrorSelection: () => {
    const { doc, selection } = get();
    if (selection.components.length === 0) return;
    const moved = new Set(selection.components);
    const components = doc.components.map((c) =>
      moved.has(c.id) ? { ...c, mirror: !c.mirror } : c,
    );
    const next = {
      ...doc,
      components,
      wires: syncJoinedWires(reanchorWires(doc.wires, components, moved)),
      updatedAt: Date.now(),
    };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  deleteSelection: () => {
    const { doc, selection } = get();
    if (selection.components.length === 0 && selection.wires.length === 0) return;
    const comps = new Set(selection.components);
    const selectedWires = new Set(selection.wires);
    const removedWires = new Set(
      doc.wires
        .filter(
          (w) =>
            selectedWires.has(w.id) ||
            (w.from && comps.has(w.from.componentId)) ||
            (w.to && comps.has(w.to.componentId)),
        )
        .map((w) => w.id),
    );
    const next: CircuitDoc = {
      ...doc,
      components: doc.components.filter((c) => !comps.has(c.id)),
      wires: doc.wires
        .filter((w) => !removedWires.has(w.id))
        .map((w) => (w.join && removedWires.has(w.join.wireId) ? { ...w, join: undefined } : w)),
      updatedAt: Date.now(),
    };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [], wires: [] },
      textSelection: null,
    });
    scheduleSave(next);
  },

  copySelection: () => {
    const { doc, selection } = get();
    const ids = new Set(selection.components);
    if (ids.size === 0) {
      clipboard = null;
      return 0;
    }
    const components = doc.components
      .filter((c) => ids.has(c.id))
      .map((c) => structuredClone(c));
    const wires = doc.wires
      .filter((w) => {
        if (selection.wires.includes(w.id)) return true;
        const fromIn = w.from ? ids.has(w.from.componentId) : true;
        const toIn = w.to ? ids.has(w.to.componentId) : true;
        return Boolean(w.from || w.to) && fromIn && toIn;
      })
      .map((w) => structuredClone(w));
    clipboard = { components, wires };
    return components.length;
  },

  pasteClipboard: () => {
    if (!clipboard || clipboard.components.length === 0) return 0;
    const { doc } = get();
    const offset = 20;
    const labels = new Set(doc.components.map((c) => c.label));
    const idMap = new Map<string, string>();
    const components = clipboard.components.map((c) => {
      const id = uid('cmp');
      idMap.set(c.id, id);
      const prefix = getPart(c.type)?.prefix ?? 'X';
      let index = 1;
      while (labels.has(`${prefix}${index}`)) index += 1;
      const label = `${prefix}${index}`;
      labels.add(label);
      return {
        ...structuredClone(c),
        id,
        label,
        x: Math.round(c.x + offset),
        y: Math.round(c.y + offset),
      };
    });
    const wires: Wire[] = [];
    for (const wire of clipboard.wires) {
      const from = wire.from ? idMap.get(wire.from.componentId) : undefined;
      const to = wire.to ? idMap.get(wire.to.componentId) : undefined;
      if (wire.from && !from) continue;
      if (wire.to && !to) continue;
      wires.push({
        ...structuredClone(wire),
        id: uid('wire'),
        points: wire.points.map((p) => ({ x: p.x + offset, y: p.y + offset })),
        from: wire.from && from ? { componentId: from, pinId: wire.from.pinId } : undefined,
        to: wire.to && to ? { componentId: to, pinId: wire.to.pinId } : undefined,
        join: undefined,
      });
    }
    const next: CircuitDoc = {
      ...doc,
      components: [...doc.components, ...components],
      wires: [...doc.wires, ...wires],
      updatedAt: Date.now(),
    };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: components.map((c) => c.id), wires: [] },
      textSelection: null,
    });
    scheduleSave(next);
    return components.length;
  },

  addWire: (from, to, points, netLabel) => {
    const { doc } = get();
    if (from.componentId === to.componentId && from.pinId === to.pinId) return;
    const exists = doc.wires.some(
      (w) =>
        w.from &&
        w.to &&
        ((w.from.componentId === from.componentId &&
          w.from.pinId === from.pinId &&
          w.to.componentId === to.componentId &&
          w.to.pinId === to.pinId) ||
          (w.to.componentId === from.componentId &&
            w.to.pinId === from.pinId &&
            w.from.componentId === to.componentId &&
            w.from.pinId === to.pinId)),
    );
    if (exists) return;
    const wire: Wire = { id: uid('wire'), points, from, to, netLabel };
    const next = { ...doc, wires: [...doc.wires, wire], updatedAt: Date.now() };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [], wires: [wire.id] },
      textSelection: null,
    });
    scheduleSave(next);
  },

  addDanglingWire: (from, points) => {
    const { doc } = get();
    if (points.length < 2) return;
    const wire: Wire = { id: uid('wire'), points, from };
    const next = { ...doc, wires: [...doc.wires, wire], updatedAt: Date.now() };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [], wires: [wire.id] },
      textSelection: null,
    });
    scheduleSave(next);
  },

  addNetLabelStubs: (entries) => {
    const { doc } = get();
    const wires: Wire[] = entries
      .filter((entry) => entry.points.length >= 2 && entry.netLabel.trim())
      .map((entry) => ({
        id: uid('wire'),
        points: entry.points,
        from: entry.from,
        netLabel: entry.netLabel,
      }));
    if (wires.length === 0) return [];
    const next = { ...doc, wires: [...doc.wires, ...wires], updatedAt: Date.now() };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [], wires: wires.map((wire) => wire.id) },
      textSelection: null,
    });
    scheduleSave(next);
    return wires.map((wire) => wire.id);
  },

  addNetLabelStub: (from, points, netLabel) => {
    const ids = get().addNetLabelStubs([{ from, points, netLabel }]);
    return ids[0] ?? null;
  },

  addWireToWire: (from, targetWireId, points, netLabel) => {
    const { doc } = get();
    const target = doc.wires.find((w) => w.id === targetWireId);
    if (!target || points.length < 2) return;
    const exists = doc.wires.some(
      (w) =>
        w.join?.wireId === targetWireId &&
        w.from?.componentId === from.componentId &&
        w.from?.pinId === from.pinId,
    );
    if (exists) return;
    const draft: Wire = {
      id: '__new',
      points: points.map((p) => ({ ...p })),
      from,
      join: { wireId: targetWireId },
      netLabel,
    };
    const snapped = syncJoinedWires([...doc.wires, draft]).find((w) => w.id === '__new') ?? draft;
    const wire: Wire = {
      ...snapped,
      id: uid('wire'),
      points: forceWireEndpoints([snapped], doc.components)[0].points,
    };
    const next = { ...doc, wires: [...doc.wires, wire], updatedAt: Date.now() };
    set({
      doc: next,
      past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT),
      future: [],
      selection: { components: [], wires: [wire.id] },
      textSelection: null,
    });
    scheduleSave(next);
  },

  updateWirePoints: (id, points) => {
    const { doc } = get();
    const wire = doc.wires.find((w) => w.id === id);
    if (!wire || points.length < 2) return;
    const updated = forceWireEndpoints(
      [{ ...wire, points: points.map((p) => ({ ...p })) }],
      doc.components,
    )[0];
    let wires = syncJoinedWires(doc.wires.map((w) => (w.id === id ? updated : w)));
    wires = forceWireEndpoints(wires, doc.components);
    const next = { ...doc, wires, updatedAt: Date.now() };
    set({ doc: next });
    scheduleSave(next);
  },

  patchWire: (id, patch) => {
    const { doc } = get();
    const wire = doc.wires.find((w) => w.id === id);
    if (!wire) return;
    const merged = { ...wire, ...patch };
    const forced = forceWireEndpoints([merged], doc.components)[0];
    let wires = syncJoinedWires(doc.wires.map((w) => (w.id === id ? forced : w)));
    wires = forceWireEndpoints(wires, doc.components);
    const next = { ...doc, wires, updatedAt: Date.now() };
    set({ doc: next, past: [...get().past, clone(doc)].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave(next);
  },

  setTool: (tool) => set({ tool }),

  selectComponent: (id, additive = false) => {
    const { selection } = get();
    if (additive) {
      const exists = selection.components.includes(id);
      set({
        selection: {
          components: exists
            ? selection.components.filter((x) => x !== id)
            : [...selection.components, id],
          wires: [],
        },
        textSelection: null,
      });
    } else {
      set({ selection: { components: [id], wires: [] }, textSelection: null });
    }
  },

  selectWire: (id, additive = false) => {
    const { selection } = get();
    if (additive) {
      const exists = selection.wires.includes(id);
      set({
        selection: {
          components: [],
          wires: exists ? selection.wires.filter((x) => x !== id) : [...selection.wires, id],
        },
        textSelection: null,
      });
    } else {
      set({ selection: { components: [], wires: [id] }, textSelection: null });
    }
  },

  selectComponents: (ids) => set({ selection: { components: ids, wires: [] }, textSelection: null }),

  selectItems: (componentIds, wireIds) =>
    set({ selection: { components: componentIds, wires: wireIds }, textSelection: null }),

  clearSelection: () => set({ selection: { components: [], wires: [] }, textSelection: null }),

  setViewport: (viewport) => {
    const { doc } = get();
    const next = { ...doc, viewport };
    set({ doc: next });
    scheduleSave(next);
  },

  setFirmware: (firmware) => {
    const { doc } = get();
    const next = { ...doc, firmware, updatedAt: Date.now() };
    set({ doc: next });
    scheduleSave(next);
  },

  undo: () => {
    const { past, future, doc } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    set({
      doc: previous,
      past: past.slice(0, -1),
      future: [clone(doc), ...future].slice(0, HISTORY_LIMIT),
      selection: { components: [], wires: [] },
      textSelection: null,
    });
    scheduleSave(previous);
  },

  redo: () => {
    const { past, future, doc } = get();
    if (future.length === 0) return;
    const next = future[0];
    set({
      doc: next,
      past: [...past, clone(doc)].slice(-HISTORY_LIMIT),
      future: future.slice(1),
      selection: { components: [], wires: [] },
      textSelection: null,
    });
    scheduleSave(next);
  },

  touch: () => {
    const { doc } = get();
    const next = { ...doc, updatedAt: Date.now() };
    set({ doc: next });
    scheduleSave(next);
  },
}));
