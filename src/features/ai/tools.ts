import type { CheckIssue, CircuitDoc, Component, PinRef, Point, Rotation } from '../../model/types';
import type { PartDef, PinDef } from '../../parts/types';
import type { PinWorld } from '../../lib/geometry';
import type { ToolDefinition } from './client';
import { buildNetlist } from '../../lib/netlist';
import { runChecks } from '../../lib/checks';
import { getPart, partsForDomain, categoryOrderForDomain } from '../../parts/registry';
import { orthoRouteDirected, pinWorld } from '../../lib/geometry';
import { controlStateKey } from '../../lib/controlKeys';
import { domainMeta } from '../../model/domains';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { describeComponentState, interactiveSummary, KEYPAD_LABELS } from './formats';
import { assemble51 } from '../mcu/asm51';
import { assemble32 } from '../mcu/asm32';
import { toIntelHex } from '../mcu/hexWriter';
import { parseIntelHex } from '../../engines/mcs51/hex';
import { validateStm32Hex } from '../../engines/stm32/hex';
import { activeMcuStatus, sendSerialToMcu } from '../../engines/runtime';
import { logDesignChecks, pauseSimulationForErrors } from '../../lib/designChecks';
import {
  LOGIC_WINDOW,
  avg,
  buildScopeView,
  diff,
  resolveHistoryStart,
  scopeWindowCount,
  signalFreqDuty,
  vpp,
  vrms,
} from '../../lib/scope';
import {
  BLINK51_HEX,
  BLINK_STM32_HEX,
  KEYPAD_LCD51_HEX,
  TIMER51_HEX,
  UART51_HEX,
  UART_STM32_HEX,
} from '../../examples/firmware';

export interface ToolOutcome {
  ok: boolean;
  text: string;
  image?: string;
}

export const AI_TOOL_LABELS: Record<string, string> = {
  get_circuit: '读取电路',
  list_parts: '查询器件',
  place_component: '放置器件',
  move_component: '移动器件',
  rotate_component: '旋转器件',
  align_components: '对齐器件',
  distribute_components: '分布器件',
  delete_component: '删除器件',
  clear_circuit: '清空画布',
  connect_pins: '连接引脚',
  add_net_label: '添加网络标签',
  disconnect_net: '删除网络导线',
  set_param: '修改参数',
  set_switch: '切换开关/按键',
  press_key: '按矩阵键盘键',
  run_checks: '电气检查',
  sim_control: '控制仿真',
  sim_read: '读取仿真',
  sim_wait: '等待仿真',
  scope_control: '操作示波器',
  multimeter: '使用万用表',
  capture_circuit: '截取电路图',
  compile_firmware: '生成并烧录固件',
  flash_firmware: '烧录固件',
  serial_control: '串口面板控制',
  serial_send: '串口发送',
  serial_read: '读取串口',
  serial_test: '串口测试',
};

const ok = (text: string, image?: string): ToolOutcome => ({ ok: true, text, image });
const fail = (text: string): ToolOutcome => ({ ok: false, text: `错误：${text}` });
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const truncate = (text: string, max = 6000): string => (text.length > max ? `${text.slice(0, max)}\n…（已截断）` : text);

const circuit = () => {
  const doc = useCircuitStore.getState().doc;
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  return { doc, netlist, checks };
};

const pinLabel = (pin: PinDef): string => `${pin.number ?? pin.name}(${pin.name})`;

const interactiveHint = (comp: Component): string => {
  switch (comp.type) {
    case 'MATRIX_KEYPAD':
      return 'press_key(ref, key, pressed) 操作；键位 1 2 3 A / 4 5 6 B / 7 8 9 C / * 0 # D，也可用 r行c列 或 #序号';
    case 'DIP_SWITCH':
      return 'set_switch(ref, bit 1-8, value) 或 bits 8 位布尔数组/0-1 字符串';
    case 'SWITCH_SPDT':
      return 'set_switch(ref, value)：true=COM–C，false=COM–B';
    default:
      return 'set_switch(ref, value)';
  }
};

const refText = (doc: CircuitDoc, ref: PinRef): string => {
  const comp = doc.components.find((c) => c.id === ref.componentId);
  const part = comp ? getPart(comp.type) : undefined;
  const pin = part?.pins.find((p) => p.id === ref.pinId);
  return `${comp?.label ?? ref.componentId}.${pin ? pin.number ?? pin.name : ref.pinId}`;
};

const findComponent = (doc: CircuitDoc, ref: string): Component | undefined => {
  const key = ref.trim().toLowerCase();
  return (
    doc.components.find((c) => c.id.toLowerCase() === key) ??
    doc.components.find((c) => c.label.toLowerCase() === key)
  );
};

const findPin = (part: PartDef, query: string): PinDef | undefined => {
  const key = query.trim().toLowerCase();
  return (
    part.pins.find((p) => p.id.toLowerCase() === key) ??
    part.pins.find((p) => p.number?.toLowerCase() === key) ??
    part.pins.find((p) => p.name.toLowerCase() === key)
  );
};

type EndpointOk = { comp: Component; part: PartDef; pin: PinDef; world: PinWorld };
type Endpoint = EndpointOk | { error: string };

const endpoint = (doc: CircuitDoc, text: string): Endpoint => {
  const raw = text.trim();
  if (!raw.includes('.')) return { error: `端点「${raw}」应为「位号.引脚」。` };
  for (const comp of [...doc.components].sort((a, b) => b.label.length - a.label.length)) {
    const part = getPart(comp.type);
    if (!part || !raw.toLowerCase().startsWith(`${comp.label}.`.toLowerCase())) continue;
    const pin = findPin(part, raw.slice(comp.label.length + 1));
    if (!pin) return { error: `器件 ${comp.label} 找不到引脚「${raw.slice(comp.label.length + 1)}」。可用：${part.pins.map(pinLabel).slice(0, 20).join('、')}` };
    const world = pinWorld(comp, part, pin.id);
    if (!world) return { error: '无法计算引脚位置。' };
    return { comp, part, pin, world };
  }
  return { error: `找不到器件「${raw.split('.')[0]}」。当前位号：${doc.components.map((c) => c.label).join('、') || '空画布'}` };
};

const POWER_NET_LABELS = new Set(['VCC', 'VDD', '5V', '3V3', '3.3V', 'GND', 'VSS']);

const isPowerLabel = (label: string): boolean => POWER_NET_LABELS.has(label.trim().toUpperCase());

const normalizeNetLabel = (raw: string): string => raw.trim().replace(/\s+/g, '_').slice(0, 32);

const netLabelStubPoints = (world: PinWorld, label: string): Point[] => {
  const dir =
    world.dir === 'left'
      ? { x: -1, y: 0 }
      : world.dir === 'right'
        ? { x: 1, y: 0 }
        : world.dir === 'up'
          ? { x: 0, y: -1 }
          : { x: 0, y: 1 };
  const span = Math.max(34, Math.ceil((label.length * 4.2 + 12) / 2) * 2);
  return [
    { x: world.x, y: world.y },
    { x: world.x + dir.x * span, y: world.y + dir.y * span },
  ];
};

const nextNetLabel = (doc: CircuitDoc): string => {
  const used = new Set<string>();
  for (const wire of doc.wires) if (wire.netLabel) used.add(wire.netLabel);
  let index = 1;
  while (used.has(`NET${index}`)) index += 1;
  return `NET${index}`;
};

const uniqueSignalLabel = (doc: CircuitDoc, base: string): string => {
  const used = new Set<string>();
  for (const wire of doc.wires) if (wire.netLabel) used.add(wire.netLabel);
  for (const net of buildNetlist(doc, getPart).nets) used.add(net.name);
  const clean = base.replace(/[^A-Za-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'NET';
  const root = clean.slice(0, 28);
  let candidate = root;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${root}_${suffix}`;
    suffix += 1;
  }
  return candidate;
};

const endpointNet = (netlist: ReturnType<typeof circuit>['netlist'], ep: { comp: Component; pin: PinDef }) =>
  netlist.nets.find((net) => net.id === netlist.pinNet.get(`${ep.comp.id}:${ep.pin.id}`));

const endpointIsPower = (netlist: ReturnType<typeof circuit>['netlist'], ep: { comp: Component; pin: PinDef }): boolean => {
  if (isPowerLabel(ep.pin.name)) return true;
  return Boolean(endpointNet(netlist, ep)?.isPower);
};

const endpointRef = (ep: { comp: Component; pin: PinDef }): string => `${ep.comp.label}.${ep.pin.number ?? ep.pin.name}`;

interface LabelApplyResult {
  created: string[];
  renamed: string[];
  kept: string[];
  notes: string[];
}

const applyNetLabels = (endpoints: EndpointOk[], label: string): LabelApplyResult => {
  const store = useCircuitStore.getState();
  const { doc, netlist } = circuit();
  const result: LabelApplyResult = { created: [], renamed: [], kept: [], notes: [] };
  const pending: Array<{ from: PinRef; points: Point[]; netLabel: string }> = [];
  const patches: Array<{ id: string; label: string; points: Point[] }> = [];

  for (const ep of endpoints) {
    const pinRef: PinRef = { componentId: ep.comp.id, pinId: ep.pin.id };
    const ref = endpointRef(ep);
    const pinNet = endpointNet(netlist, ep);
    const ownStub = doc.wires.find(
      (wire) =>
        wire.from?.componentId === pinRef.componentId &&
        wire.from?.pinId === pinRef.pinId &&
        !wire.to &&
        !wire.join &&
        Boolean(wire.netLabel),
    );
    if (ownStub?.netLabel === label) {
      result.kept.push(`${ref} 已有标签 ${label}`);
      continue;
    }
    if (pinNet?.label === label) {
      result.kept.push(`${ref} 已属于网络 ${label}`);
      continue;
    }
    if (ownStub) {
      const stubNetId = netlist.wireNet.get(ownStub.id);
      const stubNet = stubNetId ? netlist.nets.find((net) => net.id === stubNetId) : undefined;
      if (!stubNet || stubNet.pins.length <= 1) {
        patches.push({ id: ownStub.id, label, points: netLabelStubPoints(ep.world, label) });
        result.renamed.push(`${ref}：${ownStub.netLabel} → ${label}`);
        continue;
      }
      result.notes.push(`${ref} 的原标签 ${ownStub.netLabel} 已连接其它引脚，保留原标签并新增 ${label}`);
    } else if (pinNet?.label && pinNet.label !== label) {
      result.notes.push(`${ref} 原网络标签 ${pinNet.label} 会与 ${label} 合并`);
    }
    pending.push({ from: pinRef, points: netLabelStubPoints(ep.world, label), netLabel: label });
    result.created.push(`${ref} ← ${label}`);
  }

  for (const patch of patches) store.patchWire(patch.id, { netLabel: patch.label, points: patch.points });
  if (pending.length > 0) store.addNetLabelStubs(pending);
  return result;
};

const checksText = (checks: CheckIssue[]): string => {
  if (checks.length === 0) return '尚未运行检查。';
  const rank: Record<CheckIssue['level'], number> = { error: 0, warn: 1, info: 2, pass: 3 };
  const counts = { error: 0, warn: 0, info: 0, pass: 0 };
  checks.forEach((c) => (counts[c.level] += 1));
  return [
    `检查汇总：${counts.error} error / ${counts.warn} warn / ${counts.info} info / ${counts.pass} pass`,
    ...[...checks]
      .sort((a, b) => rank[a.level] - rank[b.level])
      .slice(0, 24)
      .map((c) => `[${c.level.toUpperCase()}] ${c.title}${c.detail ? ` — ${c.detail}` : ''}`),
  ].join('\n');
};

const circuitText = (detail: 'brief' | 'full'): string => {
  const { doc, netlist, checks } = circuit();
  const sim = useSimStore.getState();
  const lines = [
    `工程：${doc.name}（${domainMeta(doc.domain).label} / ${doc.domain}）`,
    `视口：x=${Math.round(doc.viewport.x)} y=${Math.round(doc.viewport.y)} zoom=${doc.viewport.zoom.toFixed(2)}`,
    `器件 ${doc.components.length} · 导线 ${doc.wires.length} · 网络 ${netlist.nets.length}`,
    `仿真：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(3)}s · 事件=${sim.events}`,
    '',
    '[器件]',
  ];
  if (doc.components.length === 0) lines.push('（空画布）');
  else {
    for (const comp of doc.components.slice(0, 80)) {
      const part = getPart(comp.type);
      const params = Object.entries(comp.params).map(([k, v]) => `${k}=${v}`).join(' ');
      const state = interactiveSummary(comp);
      lines.push(`${comp.label} | ${comp.type} | ${part?.name ?? ''} | @(${Math.round(comp.x)},${Math.round(comp.y)}) rot=${comp.rot}${comp.mirror ? ' mirror' : ''}${params ? ` | ${params}` : ''}${state ? ` | 状态：${state}` : ''}`);
      if (detail === 'full' && part) lines.push(`  引脚：${part.pins.map(pinLabel).join('、')}`);
    }
  }
  const interactive = doc.components
    .map((comp) => {
      const state = interactiveSummary(comp);
      return state ? `${comp.label}（${comp.type}）：${state}｜${interactiveHint(comp)}` : '';
    })
    .filter(Boolean);
  if (interactive.length > 0) lines.push('', '[交互器件]', ...interactive);
  lines.push('', '[网络]');
  if (netlist.nets.length === 0) lines.push('（暂无网络）');
  else {
    for (const net of netlist.nets.slice(0, 80)) {
      lines.push(`NET ${net.name}${net.isPower ? '（电源）' : net.label ? '（网络标签）' : ''}：${net.pins.map((p) => refText(doc, p)).join(', ')}`);
    }
  }
  const netLabels = doc.wires
    .filter((wire) => wire.netLabel && (wire.from || wire.to))
    .map((wire) => {
      const pin = wire.from ?? wire.to;
      const comp = pin ? doc.components.find((c) => c.id === pin.componentId) : undefined;
      const part = comp ? getPart(comp.type) : undefined;
      const pinDef = part?.pins.find((p) => p.id === pin?.pinId);
      return `${wire.netLabel} ← ${comp?.label ?? '未知'}.${pinDef ? pinDef.number ?? pinDef.name : pin?.pinId ?? '?'}`;
    });
  if (netLabels.length > 0) {
    lines.push('', '[网络标签]', `${netLabels.slice(0, 48).join('、')}${netLabels.length > 48 ? ` 等 ${netLabels.length} 个` : ''}`);
  }
  lines.push('', '[悬空引脚]', netlist.unconnected.length === 0 ? '无' : `${netlist.unconnected.length} 个：${netlist.unconnected.slice(0, 24).map((p) => refText(doc, p)).join('、')}`);
  lines.push('', '[检查]', checksText(checks));
  return truncate(lines.join('\n'));
};

const listParts = (query: string): ToolOutcome => {
  const { doc } = circuit();
  const parts = partsForDomain(doc.domain);
  const key = query.trim().toLowerCase();
  const matched = parts.filter((part) =>
    !key
      ? true
      : [part.type, part.name, part.subtitle, part.category, part.description, ...(part.tags ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(key),
  );
  if (matched.length === 0) return ok(`当前${domainMeta(doc.domain).label}域没有匹配「${query}」的器件。`);
  const categoryOrder = categoryOrderForDomain(doc.domain);
  const order = (part: PartDef) => {
    const i = categoryOrder.indexOf(part.category);
    return i < 0 ? categoryOrder.length : i;
  };
  return ok(
    truncate(
      [...matched]
        .sort((a, b) => order(a) - order(b) || a.type.localeCompare(b.type))
        .slice(0, 50)
        .map((part) => `${part.type} | ${part.name} · ${part.subtitle} | 引脚：${part.pins.slice(0, 14).map(pinLabel).join(', ')}${part.params.length ? ` | 参数：${part.params.map((p) => p.key).join('、')}` : ''}`)
        .join('\n'),
    ),
  );
};

const placeComponent = (args: Record<string, unknown>): ToolOutcome => {
  const type = str(args.type).trim();
  const part = getPart(type);
  if (!part) return fail(`未知型号「${type}」，请先调用 list_parts。`);
  const store = useCircuitStore.getState();
  const doc = store.doc;
  if (part.domains !== 'all' && !part.domains.includes(doc.domain)) {
    return fail(`型号 ${type} 不适用于当前${domainMeta(doc.domain).label}域。`);
  }
  const x = num(args.x);
  const y = num(args.y);
  if (x === null || y === null) return fail('缺少坐标 x / y。');
  const ref = str(args.ref).trim();
  if (ref && doc.components.some((c) => c.label.toLowerCase() === ref.toLowerCase())) {
    return fail(`位号「${ref}」已存在。`);
  }
  const rotRaw = args.rot;
  const rot = rotRaw === undefined ? 0 : typeof rotRaw === 'string' ? Number(rotRaw) : num(rotRaw);
  if (rot === null || ![0, 90, 180, 270].includes(rot)) return fail('rot 只能是 0/90/180/270。');
  const mirror = args.mirror === undefined ? false : bool(args.mirror);
  if (mirror === null) return fail('mirror 必须是布尔值。');
  const params: Record<string, number | string> = { ...part.defaults };
  if (args.params && typeof args.params === 'object' && !Array.isArray(args.params)) {
    for (const [key, value] of Object.entries(args.params as Record<string, unknown>)) {
      const def = part.params.find((p) => p.key === key);
      if (!def) return fail(`器件 ${type} 没有参数「${key}」。`);
      if (def.type === 'number') {
        const numeric = typeof value === 'string' ? Number(value) : value;
        if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return fail(`参数 ${key} 需要数字。`);
        params[key] = numeric;
      } else params[key] = String(value);
    }
  }
  const id = store.addComponent(part.type, clamp(Math.round(x), 0, 6000), clamp(Math.round(y), 0, 6000), {
    ...(ref ? { label: ref } : {}),
    rot: rot as Rotation,
    mirror,
    params,
  });
  if (!id) return fail(`放置 ${type} 失败。`);
  const placed = useCircuitStore.getState().doc.components.find((c) => c.id === id);
  return ok(`已放置 ${placed?.label ?? ref ?? part.type}（${part.type}），位置 (${Math.round(x)},${Math.round(y)})。引脚：${part.pins.map(pinLabel).join('、')}`);
};

const moveComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  const x = num(args.x);
  const y = num(args.y);
  if (x === null || y === null) return fail('缺少坐标。');
  store.beginHistory();
  store.moveComponents([comp.id], Math.round(x - comp.x), Math.round(y - comp.y));
  return ok(`已把 ${comp.label} 移动到 (${Math.round(x)},${Math.round(y)})。`);
};

const rotateComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  const target = num(args.rot);
  if (target === null || ![0, 90, 180, 270].includes(target)) return fail('rot 只能是 0/90/180/270。');
  const delta = ((target - comp.rot) % 360 + 360) % 360;
  if (delta === 0) return ok(`${comp.label} 已经是 ${target}°。`);
  store.beginHistory();
  store.selectItems([comp.id], []);
  for (let i = 0; i < delta / 90; i += 1) store.rotateSelection();
  return ok(`已把 ${comp.label} 旋转到 ${target}°。`);
};

const deleteComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  store.beginHistory();
  store.selectItems([comp.id], []);
  store.deleteSelection();
  return ok(`已删除 ${comp.label} 及其相连导线。`);
};

const clearCircuit = (): ToolOutcome => {
  const store = useCircuitStore.getState();
  const doc = store.doc;
  if (doc.components.length === 0 && doc.wires.length === 0) return ok('画布已经是空的。');
  store.beginHistory();
  store.selectItems(doc.components.map((c) => c.id), doc.wires.map((w) => w.id));
  store.deleteSelection();
  return ok(`已清空画布（可撤销）：${doc.components.length} 个器件、${doc.wires.length} 根导线。`);
};

const resolveLayoutTargets = (
  args: Record<string, unknown>,
  minCount: number,
): { ids: string[]; error?: string } => {
  const store = useCircuitStore.getState();
  const doc = store.doc;
  const raw = Array.isArray(args.components)
    ? args.components.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  if (raw.length > 0) {
    const ids: string[] = [];
    for (const text of raw) {
      const comp = findComponent(doc, text);
      if (!comp) {
        return {
          ids: [],
          error: `找不到器件「${text}」。当前位号：${doc.components.map((c) => c.label).join('、') || '空画布'}`,
        };
      }
      if (!ids.includes(comp.id)) ids.push(comp.id);
    }
    if (ids.length < minCount) return { ids: [], error: `至少需要 ${minCount} 个不同器件。` };
    return { ids };
  }
  const selected = store.selection.components;
  if (selected.length < minCount) {
    return {
      ids: [],
      error: `当前只选中 ${selected.length} 个器件，至少需要 ${minCount} 个；请传入 components 位号数组，或在画布上多选后再调用。`,
    };
  }
  return { ids: [...selected] };
};

const ALIGN_TOOL_LABELS: Record<string, string> = {
  left: '左对齐',
  right: '右对齐',
  top: '顶部对齐',
  bottom: '底部对齐',
};

const DISTRIBUTE_TOOL_LABELS: Record<string, string> = {
  horizontal: '水平等距',
  vertical: '垂直等距',
};

const alignComponentsTool = (args: Record<string, unknown>): ToolOutcome => {
  const mode = str(args.mode).trim().toLowerCase();
  if (!['left', 'right', 'top', 'bottom'].includes(mode)) {
    return fail('mode 只能是 left / right / top / bottom。');
  }
  const resolved = resolveLayoutTargets(args, 2);
  if (resolved.error) return fail(resolved.error);
  const store = useCircuitStore.getState();
  const count = store.alignComponents(resolved.ids, mode as 'left' | 'right' | 'top' | 'bottom');
  const doc = useCircuitStore.getState().doc;
  const summary = resolved.ids
    .map((id) => doc.components.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => `${c.label}(${Math.round(c.x)},${Math.round(c.y)})`)
    .join('、');
  return ok(`已${ALIGN_TOOL_LABELS[mode]} ${count} 个器件：${summary}。相连导线已自动重新锚定，可用 capture_circuit 或 run_checks 复查布局。`);
};

const distributeComponentsTool = (args: Record<string, unknown>): ToolOutcome => {
  const mode = str(args.mode).trim().toLowerCase();
  if (!['horizontal', 'vertical'].includes(mode)) return fail('mode 只能是 horizontal / vertical。');
  const resolved = resolveLayoutTargets(args, 3);
  if (resolved.error) return fail(resolved.error);
  const store = useCircuitStore.getState();
  const moved = store.distributeComponents(resolved.ids, mode as 'horizontal' | 'vertical');
  const doc = useCircuitStore.getState().doc;
  const summary = resolved.ids
    .map((id) => doc.components.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => `${c.label}(${Math.round(c.x)},${Math.round(c.y)})`)
    .join('、');
  return ok(`已${DISTRIBUTE_TOOL_LABELS[mode]}排列 ${resolved.ids.length} 个器件（调整 ${moved} 个中间器件，首尾保持不动）：${summary}。相连导线已自动重新锚定。`);
};

const connectPins = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const { doc, netlist } = circuit();
  const fromText = str(args.from).trim();
  const toText = str(args.to).trim();
  const from = endpoint(doc, fromText);
  if ('error' in from) return fail(from.error);
  const to = endpoint(doc, toText);
  if ('error' in to) return fail(to.error);
  if (from.comp.id === to.comp.id && from.pin.id === to.pin.id) return fail('两端不能是同一个引脚。');
  const fromNetId = netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`);
  const toNetId = netlist.pinNet.get(`${to.comp.id}:${to.pin.id}`);
  if (fromNetId && fromNetId === toNetId) {
    return ok(`${fromText} 与 ${toText} 已同属网络 ${netlist.nets.find((n) => n.id === fromNetId)?.name ?? fromNetId}。`);
  }
  const fromNet = fromNetId ? netlist.nets.find((n) => n.id === fromNetId) : undefined;
  const toNet = toNetId ? netlist.nets.find((n) => n.id === toNetId) : undefined;

  const modeRaw = str(args.mode).trim().toLowerCase();
  if (modeRaw && modeRaw !== 'label' && modeRaw !== 'wire') {
    return fail('mode 只能是 label（默认，网络标签连接）或 wire（直接导线）。');
  }
  const explicitLabel = normalizeNetLabel(str(args.net_label));
  if (explicitLabel && isPowerLabel(explicitLabel)) {
    return fail(`网络标签「${explicitLabel}」与电源网络重名，不能用作信号标签；连接 VCC/GND/3V3 请直接用导线。`);
  }

  const powerConnection = endpointIsPower(netlist, from) || endpointIsPower(netlist, to);
  const mode = powerConnection ? 'wire' : modeRaw === 'wire' ? 'wire' : 'label';

  if (mode === 'wire') {
    if (powerConnection && explicitLabel) {
      return fail('连接电源网络不需要也不能附加信号网络标签，请去掉 net_label 后重试。');
    }
    const points = orthoRouteDirected(
      { x: from.world.x, y: from.world.y },
      { x: to.world.x, y: to.world.y },
      from.world.dir,
      to.world.dir,
    );
    store.addWire(
      { componentId: from.comp.id, pinId: from.pin.id },
      { componentId: to.comp.id, pinId: to.pin.id },
      points,
      explicitLabel || undefined,
    );
    const after = circuit();
    const net = after.netlist.nets.find((n) => n.id === after.netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`));
    return ok(
      `已用导线连接 ${endpointRef(from)} ↔ ${endpointRef(to)}${net ? `，网络 ${net.name}` : ''}。${
        powerConnection ? '（检测到电源网络，自动使用直接导线）' : ''
      }`,
    );
  }

  let label = explicitLabel;
  if (!label) label = fromNet?.label ?? toNet?.label ?? uniqueSignalLabel(doc, `${from.comp.label}_${from.pin.name}`);
  if (isPowerLabel(label)) {
    return fail(`网络标签「${label}」与电源网络重名，不能用作信号标签；请指定其它 net_label。`);
  }

  const applied = applyNetLabels([from, to], label);
  const after = circuit();
  const finalNetId = after.netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`);
  const finalNet = finalNetId ? after.netlist.nets.find((n) => n.id === finalNetId) : undefined;
  const parts = [`已用网络标签 ${label} 连接 ${endpointRef(from)} ↔ ${endpointRef(to)}（默认网络标签连接，无需绘制长导线）。`];
  if (finalNet) {
    parts.push(`网络 ${finalNet.name}：${finalNet.pins.map((p) => refText(after.doc, p)).join('、')}。`);
  }
  if (applied.created.length > 0) parts.push(`新建标签引出线：${applied.created.join('、')}。`);
  if (applied.renamed.length > 0) parts.push(`重命名标签：${applied.renamed.join('、')}。`);
  if (applied.kept.length > 0) parts.push(`复用已有标签：${applied.kept.join('、')}。`);
  if (applied.notes.length > 0) parts.push(`注意：${applied.notes.join('；')}。`);
  return ok(parts.join(' '));
};

const addNetLabelTool = (args: Record<string, unknown>): ToolOutcome => {
  const { doc, netlist } = circuit();
  const rawPins: string[] = [];
  if (args.pin !== undefined) rawPins.push(str(args.pin));
  if (Array.isArray(args.pins)) {
    for (const item of args.pins) if (typeof item === 'string') rawPins.push(item);
  }
  const texts = [...new Set(rawPins.map((text) => text.trim()).filter(Boolean))];
  if (texts.length === 0) return fail('需要 pin（格式「位号.引脚」）或 pins 数组。');
  const endpoints: EndpointOk[] = [];
  for (const text of texts) {
    const ep = endpoint(doc, text);
    if ('error' in ep) return fail(ep.error);
    if (endpointIsPower(netlist, ep)) {
      return fail(`${text} 属于电源网络（${ep.pin.name}），不能添加信号网络标签；连接电源请用 connect_pins 直接接到 VCC/GND。`);
    }
    endpoints.push(ep);
  }
  let label = normalizeNetLabel(str(args.label));
  const auto = !label;
  if (!label) label = nextNetLabel(doc);
  if (isPowerLabel(label)) {
    return fail(`网络标签「${label}」与电源网络重名，请改用其它名称（例如 VCC_CTRL、PWR_EN）或直接用导线连接电源。`);
  }

  const applied = applyNetLabels(endpoints, label);
  const after = circuit();
  const first = endpoints[0];
  const finalNetId = after.netlist.pinNet.get(`${first.comp.id}:${first.pin.id}`);
  const finalNet = finalNetId ? after.netlist.nets.find((n) => n.id === finalNetId) : undefined;
  const parts = [`已为 ${texts.join('、')} ${auto ? `自动添加/更新网络标签 ${label}` : `添加/更新网络标签 ${label}`}。`];
  if (finalNet) {
    parts.push(`网络 ${finalNet.name}：${finalNet.pins.map((p) => refText(after.doc, p)).join('、')}。`);
  }
  if (applied.created.length > 0) parts.push(`新建标签引出线：${applied.created.join('、')}。`);
  if (applied.renamed.length > 0) parts.push(`重命名标签：${applied.renamed.join('、')}。`);
  if (applied.kept.length > 0) parts.push(`已存在：${applied.kept.join('、')}。`);
  if (applied.notes.length > 0) parts.push(`注意：${applied.notes.join('；')}。`);
  return ok(parts.join(' '));
};

const disconnectNet = (args: Record<string, unknown>): ToolOutcome => {
  const name = str(args.net).trim();
  if (!name) return fail('需要网络名。');
  const store = useCircuitStore.getState();
  const { doc, netlist } = circuit();
  const net = netlist.nets.find((n) => n.name.toLowerCase() === name.toLowerCase());
  if (!net) return fail(`找不到网络「${name}」。`);
  const wires = doc.wires.filter((w) => netlist.wireNet.get(w.id) === net.id);
  if (wires.length === 0) return ok(`网络 ${net.name} 没有可删除的导线。`);
  store.beginHistory();
  store.selectItems([], wires.map((w) => w.id));
  store.deleteSelection();
  return ok(`已删除网络 ${net.name} 上的 ${wires.length} 根导线。`);
};

const setParam = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  const part = getPart(comp.type);
  const key = str(args.key).trim();
  const def = part?.params.find((p) => p.key === key);
  if (!part || !def) return fail(`器件没有参数「${key}」。`);
  if (def.type === 'number') {
    const numeric = typeof args.value === 'string' ? Number(args.value) : num(args.value);
    if (numeric === null || !Number.isFinite(numeric)) return fail(`参数 ${key} 需要数字。`);
    store.setParam(comp.id, key, numeric);
    return ok(`已把 ${comp.label}.${key} 设为 ${numeric}${def.unit ? ` ${def.unit}` : ''}。`);
  }
  store.setParam(comp.id, key, String(args.value ?? ''));
  return ok(`已把 ${comp.label}.${key} 设为 ${String(args.value ?? '')}。`);
};

const parseBool = (raw: unknown): boolean | null => {
  if (typeof raw === 'boolean') return raw;
  if (raw === 1 || raw === '1' || raw === 'true' || raw === 'on') return true;
  if (raw === 0 || raw === '0' || raw === 'false' || raw === 'off') return false;
  return null;
};

const setSwitch = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);

  if (comp.type === 'DIP_SWITCH') {
    const current = Array.isArray(comp.state?.bits) ? (comp.state.bits as boolean[]) : [];
    const bits = Array.from({ length: 8 }, (_, i) => Boolean(current[i]));
    if (args.bits !== undefined) {
      let next: boolean[] | null = null;
      if (Array.isArray(args.bits) && args.bits.length === 8) next = args.bits.map((v) => Boolean(v));
      else if (typeof args.bits === 'string' && /^[01]{8}$/.test(args.bits.trim())) {
        next = args.bits.trim().split('').map((c) => c === '1');
      }
      if (!next) return fail('bits 需要 8 个布尔值，或 8 位 0/1 字符串（第一位对应 OUT1）。');
      store.toggleState(comp.id, 'bits', next);
      return ok(`${comp.label} 拨码已设为 ${next.map((b) => (b ? '1' : '0')).join('')}（OUT1→OUT8）。`);
    }
    const bitRaw = typeof args.bit === 'string' ? Number(args.bit) : num(args.bit);
    if (bitRaw === null || !Number.isInteger(bitRaw) || bitRaw < 1 || bitRaw > 8) {
      return fail(`DIP_SWITCH 需要 bit（1–8，对应 OUT1–OUT8）或 bits（8 位布尔数组/0-1 字符串）。`);
    }
    const value = args.value === undefined ? true : parseBool(args.value);
    if (value === null) return fail('value 必须是布尔值。');
    bits[bitRaw - 1] = value;
    store.toggleState(comp.id, 'bits', bits);
    return ok(`${comp.label} 第 ${bitRaw} 位（OUT${bitRaw}）已拨到 ${value ? '1' : '0'}；当前 ${bits.map((b) => (b ? '1' : '0')).join('')}。`);
  }

  if (comp.type === 'SWITCH_SPDT') {
    const value = args.value === undefined ? true : parseBool(args.value);
    if (value === null) return fail('value 必须是布尔值。true 切到 COM–C，false 切到 COM–B。');
    store.setParam(comp.id, 'position', value ? 1 : 0);
    return ok(`${comp.label} 已切换到 COM–${value ? 'C' : 'B'}。`);
  }

  if (!['BUTTON', 'BUTTON_NC', 'SWITCH', 'LOGIC_SWITCH'].includes(comp.type)) {
    return fail(`${comp.label}（${comp.type}）不是可交互开关；4×4 矩阵键盘请用 press_key。`);
  }
  const value = args.value === undefined ? true : parseBool(args.value);
  if (value === null) return fail('value 必须是布尔值。');
  const key = controlStateKey(comp.type);
  store.toggleState(comp.id, key, value);
  return ok(`${comp.label} 已${value ? (comp.type === 'BUTTON' || comp.type === 'BUTTON_NC' ? '按下' : '闭合') : comp.type === 'BUTTON' || comp.type === 'BUTTON_NC' ? '松开' : '断开'}。`);
};

const resolveKeypadKey = (raw: string): number | null => {
  const text = raw.trim();
  if (!text) return null;
  const upper = text.toUpperCase();
  const labelIndex = KEYPAD_LABELS.findIndex((label) => label.toUpperCase() === upper);
  if (labelIndex >= 0) return labelIndex;
  const rc = /^R([1-4])C([1-4])$/i.exec(text);
  if (rc) return (Number(rc[1]) - 1) * 4 + (Number(rc[2]) - 1);
  const hash = /^#(\d{1,2})$/.exec(text);
  if (hash) {
    const index = Number(hash[1]);
    return index >= 0 && index <= 15 ? index : null;
  }
  if (/^\d{1,2}$/.test(text)) {
    const index = Number(text);
    return index >= 0 && index <= 15 ? index : null;
  }
  return null;
};

const pressKey = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  if (comp.type !== 'MATRIX_KEYPAD') {
    return fail(`${comp.label}（${comp.type}）不是 4×4 矩阵键盘；按键 / 开关 / 拨码请用 set_switch。`);
  }
  const rawKey = str(args.key);
  const index = resolveKeypadKey(rawKey);
  if (index === null) {
    return fail(`无法识别按键「${rawKey}」。可用键帽 0–9 / A–D / * / #，或 r行c列（如 r1c1），或 #序号（0–15）。`);
  }
  const pressed = args.pressed === undefined ? true : bool(args.pressed);
  if (pressed === null) return fail('pressed 必须是布尔值。');
  const current = Array.isArray(comp.state?.keys) ? (comp.state.keys as number[]) : [];
  const next = pressed
    ? [...new Set([...current, index])].sort((a, b) => a - b)
    : current.filter((key) => key !== index);
  store.toggleState(comp.id, 'keys', next);
  const pressedText = next.length > 0 ? next.map((i) => KEYPAD_LABELS[i] ?? String(i)).join(' ') : '无';
  return ok(
    `${comp.label} 按键「${KEYPAD_LABELS[index]}」已${pressed ? '按下' : '松开'}；当前按下的键：${pressedText}。${
      pressed ? '松开请再次调用 press_key 并传 pressed=false。' : ''
    }`,
  );
};

const runChecksTool = (): ToolOutcome => ok(checksText(circuit().checks));

const simControl = (args: Record<string, unknown>): ToolOutcome => {
  const action = str(args.action).trim().toLowerCase();
  if (!['start', 'pause', 'reset'].includes(action)) return fail('action 只能是 start/pause/reset。');
  const sim = useSimStore.getState();
  if (action === 'start') {
    sim.setRunning(true);
    sim.logLine('AI 助手启动仿真', 'ok');
    const errors = logDesignChecks(useCircuitStore.getState().doc, (text, level) =>
      useSimStore.getState().logLine(text, level),
    );
    if (pauseSimulationForErrors(errors)) {
      return fail(`设计检查发现 ${errors} 项错误，已自动暂停仿真并打开仿真日志，请先修复错误后再启动。`);
    }
    return ok('已启动仿真。可调用 sim_wait 等待，再用 sim_read、scope_control 或 multimeter 读取电平、波形与仪表数据。');
  }
  if (action === 'pause') {
    sim.setRunning(false);
    sim.logLine('AI 助手暂停仿真', 'info');
    return ok(`已暂停仿真（t=${sim.time.toFixed(3)}s）。`);
  }
  sim.reset();
  sim.logLine('AI 助手复位仿真', 'info');
  return ok('已复位仿真。');
};

const simSnapshot = (): string => {
  const sim = useSimStore.getState();
  const { doc, netlist } = circuit();
  const lines = [`仿真状态：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(4)}s · 事件=${sim.events}`];
  if (doc.domain === 'analog' || doc.domain === 'power') {
    if (sim.meters.nets.length) lines.push(`节点电压：${sim.meters.nets.slice(0, 10).map((n) => `${n.name}=${n.v.toFixed(3)}V`).join(' | ')}`);
    if (sim.meters.currents.length) lines.push(`支路电流：${sim.meters.currents.slice(0, 8).map((c) => `${c.label}=${c.a.toFixed(4)}A`).join(' | ')}`);
  }
  const levels = netlist.nets.filter((n) => !n.isPower).slice(0, 24).map((n) => `${n.name}=${String(sim.netLevels[n.name] ?? 'z').toUpperCase()}`);
  if (levels.length) lines.push(`网络电平：${levels.join(' | ')}`);
  const states = doc.components.map((c) => describeComponentState(doc, sim.pinLevels, c.id)).filter((s): s is string => Boolean(s));
  if (states.length) lines.push(`器件状态：${states.join('；')}`);
  for (const comp of doc.components) {
    const view = sim.peripherals[comp.id];
    if (view?.lcd) lines.push(`${comp.label} LCD：${view.lcd.lines.map((l) => l || '(空)').join(' / ')}`);
    if (view?.sevenseg4) lines.push(`${comp.label} 数码管：${view.sevenseg4.digits.map((d) => d.toString(16)).join(',')}`);
    if (view?.servo) lines.push(`${comp.label} 舵机：${view.servo.angle.toFixed(1)}°`);
  }
  const mcu = sim.mcu;
  if (mcu) lines.push(`MCU51：PC=0x${mcu.pc.toString(16)} A=0x${mcu.a.toString(16)} B=0x${mcu.b.toString(16)} SP=0x${mcu.sp.toString(16)} DPTR=0x${mcu.dptr.toString(16)} 周期=${mcu.cycles}`);
  const stm32 = sim.stm32;
  if (stm32) lines.push(`STM32：PC=0x${stm32.pc.toString(16)} SP=0x${stm32.sp.toString(16)} 指令数=${stm32.instCount}${stm32.error ? ` 错误=${stm32.error}` : ''}`);
  if (sim.frequencies.length) lines.push(`频率：${sim.frequencies.slice(0, 6).map((f) => `${f.name}=${f.hz.toFixed(1)}Hz`).join(' | ')}`);
  if (sim.serial) lines.push(`串口：${JSON.stringify(sim.serial.slice(-240))}`);
  if (sim.log.length) lines.push('最近日志：', ...sim.log.slice(-6).map((l) => `  [${l.level}] t=${l.t.toFixed(2)}s ${l.text}`));
  return truncate(lines.join('\n'));
};

const simWait = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  const raw = typeof args.ms === 'string' ? Number(args.ms) : num(args.ms);
  const ms = clamp(Math.round(raw ?? 1000), 100, 5000);
  if (!useSimStore.getState().running) return ok(`仿真未运行。\n${simSnapshot()}`);
  await new Promise((resolve) => setTimeout(resolve, ms));
  return ok(`已等待 ${ms} ms。\n${simSnapshot()}`);
};

const formatHzValue = (hz: number): string => {
  if (!Number.isFinite(hz) || hz <= 0) return '—';
  if (hz >= 1_000_000) return `${(hz / 1_000_000).toFixed(2)} MHz`;
  if (hz >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz.toFixed(hz < 10 ? 2 : 1)} Hz`;
};

const formatCurrentValue = (amps: number): string => {
  const abs = Math.abs(amps);
  if (abs >= 1) return `${amps.toFixed(3)} A`;
  if (abs >= 1e-3) return `${(amps * 1e3).toFixed(3)} mA`;
  if (abs >= 1e-6) return `${(amps * 1e6).toFixed(2)} µA`;
  return `${amps.toExponential(2)} A`;
};

const formatSpanTime = (seconds: number): string => {
  if (!Number.isFinite(seconds)) return '—';
  const abs = Math.abs(seconds);
  if (abs >= 1) return `${seconds.toFixed(2)} s`;
  if (abs >= 1e-3) return `${(seconds * 1e3).toFixed(2)} ms`;
  return `${(seconds * 1e6).toFixed(0)} µs`;
};

const decimate = (arr: number[], count: number): number[] => {
  if (arr.length <= count) return arr;
  const step = (arr.length - 1) / Math.max(1, count - 1);
  return Array.from({ length: count }, (_, i) => arr[Math.round(i * step)]);
};

const countTransitions = (samples: number[]): number => {
  let transitions = 0;
  for (let i = 1; i < samples.length; i += 1) {
    if ((samples[i] >= 0.5) !== (samples[i - 1] >= 0.5)) transitions += 1;
  }
  return transitions;
};

const scopeControlTool = (args: Record<string, unknown>): ToolOutcome => {
  const initialUi = useUiStore.getState();
  const s = num(args.time_zoom);
  if (args.time_zoom !== undefined) {
    if (s === null || ![1, 2, 4].includes(s)) return fail('time_zoom 只能是 1 / 2 / 4。');
    initialUi.setScopeTimeZoom(s);
  }
  if (args.amp_zoom !== undefined) {
    const v = num(args.amp_zoom);
    if (v === null || ![0.5, 1, 2].includes(v)) return fail('amp_zoom 只能是 0.5 / 1 / 2。');
    initialUi.setScopeAmpZoom(v);
  }
  if (args.trigger !== undefined) {
    const t = str(args.trigger).trim().toLowerCase();
    if (!['off', 'auto', 'rising', 'falling'].includes(t)) return fail('trigger 只能是 off / auto / rising / falling。');
    initialUi.setScopeTrigger(t as 'off' | 'auto' | 'rising' | 'falling');
  }
  if (args.trigger_level !== undefined) {
    const lv = num(args.trigger_level);
    if (lv === null || ![25, 50, 75].includes(lv)) return fail('trigger_level 只能是 25 / 50 / 75。');
    initialUi.setScopeTriggerLevel(lv);
  }
  if (args.clear_cursor === true) initialUi.setScopeCursor(null);
  if (args.cursor !== undefined && args.cursor !== null) {
    const cur = num(args.cursor);
    if (cur === null || cur < 0 || cur > 1) return fail('cursor 需为 0–1 的比例；清除游标请传 clear_cursor=true。');
    initialUi.setScopeCursor(cur);
  }

  const action = str(args.action).trim().toLowerCase() || 'read';
  if (!['read', 'open', 'config', 'history'].includes(action)) {
    return fail('action 只能是 read / open / config / history。');
  }
  const doc = useCircuitStore.getState().doc;
  const analogDomain = doc.domain === 'analog' || doc.domain === 'power';
  const prefix: string[] = [];
  if (action === 'open') {
    const ui = useUiStore.getState();
    ui.setDockTab(analogDomain ? 'scope' : 'logic');
    ui.togglePanel('dock', false);
    prefix.push(analogDomain ? '已打开底坞「示波器」面板。' : '已打开底坞「逻辑分析仪」面板。');
  }

  if (action === 'history') {
    const sim = useSimStore.getState();
    const ui = useUiStore.getState();
    const pct = num(args.history_percent);
    const back = num(args.back_samples);
    if (pct === null && back === null) return fail('action="history" 需要 history_percent（0–100）或 back_samples。');
    if (pct !== null && (pct < 0 || pct > 100)) return fail('history_percent 需在 0–100 之间（0 最早，100 最新）。');
    if (back !== null && back < 0) return fail('back_samples 需 ≥ 0。');
    if (analogDomain) {
      const total = sim.scope.ch1.length;
      if (total === 0) return fail('示波器尚无波形数据。请先 sim_control(start) 并 sim_wait 等待采样。');
      const count = scopeWindowCount(ui.scopeTimeZoom);
      const maxStart = Math.max(0, total - count);
      const rel = pct !== null ? Math.round((maxStart * pct) / 100) : Math.max(0, maxStart - Math.round(back ?? 0));
      const next = rel >= maxStart ? null : sim.scope.base + rel;
      ui.setScopeHistory(next);
      prefix.push(
        `已回看示波器历史窗口：起点 ${next === null ? '实时跟随' : `${rel}/${maxStart}`}（共 ${total} 点，单屏 ${count} 点）。`,
      );
    } else {
      const total = sim.waveforms.reduce((max, w) => Math.max(max, w.samples.length), 0);
      if (total === 0) return fail('逻辑分析仪尚无波形数据。请先 sim_control(start) 并 sim_wait 等待采样。');
      const maxStart = Math.max(0, total - LOGIC_WINDOW);
      const rel = pct !== null ? Math.round((maxStart * pct) / 100) : Math.max(0, maxStart - Math.round(back ?? 0));
      const next = rel >= maxStart ? null : sim.waveBase + rel;
      ui.setLogicHistory(next);
      prefix.push(
        `已回看逻辑分析仪历史窗口：起点 ${next === null ? '实时跟随' : `${rel}/${maxStart}`}（共 ${total} 点，单屏 ${LOGIC_WINDOW} 点）。`,
      );
    }
  }

  const sim = useSimStore.getState();
  const ui = useUiStore.getState();
  const lines: string[] = [...prefix];

  if (analogDomain) {
    const scope = sim.scope;
    const settings = `时基 ${ui.scopeTimeZoom}× · 幅度 ${ui.scopeAmpZoom}× · 触发 ${ui.scopeTrigger}@${ui.scopeTriggerLevel}%`;
    if (scope.ch1.length === 0) {
      lines.push(`示波器暂无波形（${doc.domain} 域）。${settings}。请先 sim_control(start) 并 sim_wait 等待 brownout 采样。`);
      return ok(lines.join('\n'));
    }
    const view = buildScopeView(scope, ui.scopeTimeZoom, ui.scopeTrigger, ui.scopeTriggerLevel, ui.scopeHistory);
    const dt = scope.timePerSample;
    const freq = signalFreqDuty(view.ch1, dt);
    const start = (scope.base + view.startRel) * dt;
    const end = start + view.count * dt;
    const latest1 = view.ch1[view.ch1.length - 1] ?? 0;
    const latest2 = view.ch2[view.ch2.length - 1] ?? 0;
    lines.push(`示波器 · ${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(4)}s · ${settings}`);
    lines.push(
      `窗口：${formatSpanTime(start)}–${formatSpanTime(end)}（历史起点 ${view.startRel}/${view.maxStart}，保留 ${scope.ch1.length} 点，每点 ${formatSpanTime(dt)}）`,
    );
    lines.push(`${scope.label1}：最新 ${latest1.toFixed(3)} V · Vpp ${vpp(view.ch1).toFixed(3)} V · Vavg ${avg(view.ch1).toFixed(3)} V · Vrms ${vrms(view.ch1).toFixed(3)} V`);
    lines.push(
      `${scope.label2}：最新 ${latest2.toFixed(3)} V · Vpp ${vpp(view.ch2).toFixed(3)} V · Vavg ${avg(view.ch2).toFixed(3)} V · Vrms ${vrms(view.ch2).toFixed(3)} V`,
    );
    lines.push(
      `测量：频率 ${formatHzValue(freq.hz)} · 占空比 ${freq.duty.toFixed(1)} % · CH1−CH2 Vpp ${vpp(diff(view.ch1, view.ch2)).toFixed(3)} V`,
    );
    if (ui.scopeCursor !== null && view.ch1.length > 1) {
      const idx = Math.min(view.ch1.length - 1, Math.max(0, Math.round(ui.scopeCursor * (view.ch1.length - 1))));
      lines.push(
        `游标：Δt=${(idx * dt * 1000).toFixed(3)} ms · CH1=${(view.ch1[idx] ?? 0).toFixed(3)} V · CH2=${(view.ch2[idx] ?? 0).toFixed(3)} V`,
      );
    }
    if (str(args.detail).trim().toLowerCase() === 'full') {
      lines.push(`CH1 波形（${view.ch1.length} 点抽取 24 点）：${decimate(view.ch1, 24).map((v) => v.toFixed(2)).join(', ')}`);
    }
    return ok(lines.join('\n'));
  }

  const waves = sim.waveforms;
  const waveTotal = waves.reduce((max, w) => Math.max(max, w.samples.length), 0);
  if (waveTotal === 0 && sim.frequencies.length === 0) {
    lines.push('逻辑分析仪暂无波形（数字 / 单片机域）。请先 sim_control(start) 并 sim_wait 等待采样。');
    return ok(lines.join('\n'));
  }
  const history = resolveHistoryStart(waveTotal, sim.waveBase, ui.logicHistory, LOGIC_WINDOW);
  const names = [...new Set([...waves.map((w) => w.name), ...sim.frequencies.map((f) => f.name)])].slice(0, 12);
  lines.push(
    `逻辑分析仪 · ${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(4)}s · 事件 ${sim.events} · 窗口 ${history.startRel}/${history.maxStart}（保留 ${waveTotal} 点，单屏 ${LOGIC_WINDOW} 点）`,
  );
  for (const name of names) {
    const level = sim.netLevels[name] ?? 'z';
    const hz = sim.frequencies.find((f) => f.name === name)?.hz ?? 0;
    const row = waves.find((w) => w.name === name);
    const samples = row ? row.samples.slice(history.startRel, history.startRel + LOGIC_WINDOW) : [];
    lines.push(
      `${name}=${String(level).toUpperCase()} · 频率 ${formatHzValue(hz)} · 窗口翻转 ${samples.length > 0 ? countTransitions(samples) : 0} 次`,
    );
  }
  if (str(args.detail).trim().toLowerCase() === 'full' && waves.length > 0) {
    const first = waves[0];
    const samples = first.samples.slice(history.startRel, history.startRel + LOGIC_WINDOW);
    lines.push(`${first.name} 采样（抽取 32 点）：${decimate(samples, 32).map((v) => Math.round(v * 10) / 10).join(',')}`);
  }
  return ok(lines.join('\n'));
};

const multimeterTool = (args: Record<string, unknown>): ToolOutcome => {
  const action = str(args.action).trim().toLowerCase() || 'read';
  if (!['read', 'open'].includes(action)) return fail('action 只能是 read 或 open。');
  const ui = useUiStore.getState();
  const doc = useCircuitStore.getState().doc;
  const lines: string[] = [];
  if (action === 'open') {
    ui.setDockTab('dmm');
    ui.togglePanel('dock', false);
    lines.push('已打开底坞「万用表」面板。');
  }
  if (doc.domain !== 'analog' && doc.domain !== 'power') {
    lines.push(`当前工程是${domainMeta(doc.domain).label}（${doc.domain}），万用表只用于模拟电路 / 电力电子工程；数字与单片机域请用 scope_control 读取逻辑分析仪或 sim_read。`);
    return ok(lines.join('\n'));
  }
  const sim = useSimStore.getState();
  const { nets, currents } = sim.meters;
  if (nets.length === 0 && currents.length === 0) {
    lines.push('万用表暂无读数：请先 sim_control(start) 运行仿真并 sim_wait 等待求解后再测。');
    return ok(lines.join('\n'));
  }
  let netName = '';
  const netArg = str(args.net).trim();
  if (netArg) {
    const matched = nets.find((n) => n.name.toLowerCase() === netArg.toLowerCase());
    if (!matched) return fail(`找不到测量网络「${netArg}」。可用节点：${nets.map((n) => n.name).join('、') || '无'}`);
    ui.setDmmNet(matched.name);
    netName = matched.name;
  } else if (ui.dmmNet && nets.some((n) => n.name === ui.dmmNet)) {
    netName = ui.dmmNet;
  } else {
    netName = nets[0]?.name ?? '';
  }
  let currentReading: { id: string; label: string; a: number } | undefined;
  const partArg = str(args.part).trim();
  if (partArg) {
    const key = partArg.toLowerCase();
    const matched = currents.find((c) => c.id.toLowerCase() === key || c.label.toLowerCase() === key);
    if (!matched) {
      return fail(`找不到测量器件「${partArg}」。可测器件：${currents.map((c) => `${c.label}(${c.id})`).join('、') || '无'}`);
    }
    ui.setDmmPart(matched.id);
    currentReading = matched;
  } else {
    currentReading = currents.find((c) => c.id === ui.dmmPart) ?? currents[0];
  }
  const netReading = nets.find((n) => n.name === netName) ?? nets[0];
  const simNow = useSimStore.getState();
  lines.push(`万用表 · ${simNow.running ? 'RUNNING' : 'PAUSED'} · t=${simNow.time.toFixed(4)}s`);
  if (netReading) lines.push(`电压档（DC，红表笔对 GND）：${netReading.name} = ${netReading.v.toFixed(3)} V`);
  else lines.push('电压档：暂无节点读数');
  if (currentReading) lines.push(`电流档（支路电流）：${currentReading.label} = ${formatCurrentValue(currentReading.a)}`);
  else lines.push('电流档：暂无可测支路');
  if (nets.length > 0) {
    lines.push(`节点电压：${nets.slice(0, 16).map((n) => `${n.name}=${n.v.toFixed(3)}V`).join(' | ')}${nets.length > 16 ? ` … 共 ${nets.length} 个` : ''}`);
  }
  if (currents.length > 0) {
    lines.push(`支路电流：${currents.slice(0, 12).map((c) => `${c.label}=${formatCurrentValue(c.a)}`).join(' | ')}${currents.length > 12 ? ` … 共 ${currents.length} 个` : ''}`);
  }
  return ok(lines.join('\n'));
};

const captureCircuit = async (): Promise<ToolOutcome> => {
  try {
    const { captureCircuitImage } = await import('./screenshot');
    const shot = await captureCircuitImage();
    return ok('已截取当前完整电路图并发送给模型，供检查器件重叠、间距与标签遮挡。', shot.dataUrl);
  } catch (error) {
    return fail(error instanceof Error ? error.message : '电路截图失败。');
  }
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type McuTarget = 'mcs51' | 'stm32';

const SAMPLE_FIRMWARES: Record<McuTarget, Record<string, { hex: string; label: string }>> = {
  mcs51: {
    'blink51.hex': { hex: BLINK51_HEX, label: 'P1.0 流水灯' },
    'timer51.hex': { hex: TIMER51_HEX, label: '定时器中断计数' },
    'uart51.hex': { hex: UART51_HEX, label: 'UART 收发回显' },
    'keypad_lcd51.hex': { hex: KEYPAD_LCD51_HEX, label: 'LCD1602 + 矩阵键盘' },
  },
  stm32: {
    'blink_stm32.hex': { hex: BLINK_STM32_HEX, label: 'PC13 LED 闪烁' },
    'uart_stm32.hex': { hex: UART_STM32_HEX, label: 'USART1 收发回显' },
  },
};

let lastCompiled: { target: McuTarget; name: string; hex: string } | null = null;

const mcuDomainOf = (): McuTarget | null => {
  const domain = useCircuitStore.getState().doc.domain;
  return domain === 'mcs51' || domain === 'stm32' ? domain : null;
};

const formatHexAddress = (value: number): string => `0x${value.toString(16).toUpperCase()}`;

const validateFirmwareHex = (target: McuTarget, hex: string) =>
  target === 'stm32' ? validateStm32Hex(hex) : parseIntelHex(hex);

const flashFirmwareHex = (target: McuTarget, name: string, hex: string): ToolOutcome => {
  const info = validateFirmwareHex(target, hex);
  if (info.errors.length > 0) return fail(`HEX 校验失败：${info.errors.slice(0, 4).join('；')}`);
  let crc = 0;
  for (let i = 0; i < hex.length; i += 1) crc = (crc + hex.charCodeAt(i)) >>> 0;
  useSimStore.getState().reset();
  useCircuitStore.getState().setFirmware({ name, hex, size: info.size, crc32: crc });
  useSimStore.getState().logLine(`AI 烧录固件：${name}（${info.size} B）`, 'ok');
  return ok(
    `已烧录 ${name}（${target === 'stm32' ? 'STM32' : '51'}）：${info.size} B，地址 ${formatHexAddress(info.minAddress)}–${formatHexAddress(info.maxAddress)}，校验和 0x${crc.toString(16).toUpperCase()}；仿真已复位，MCU 已加载新固件。`,
  );
};

const compileFirmwareTool = (args: Record<string, unknown>): ToolOutcome => {
  const doc = useCircuitStore.getState().doc;
  const targetRaw = str(args.target).trim().toLowerCase();
  const target = (targetRaw || doc.domain) as McuTarget;
  if (target !== 'mcs51' && target !== 'stm32') {
    return fail('target 只能是 mcs51 或 stm32，且当前工程需处于 51 / STM32 工作台。');
  }
  if (doc.domain !== target) {
    return fail(`当前工程域是 ${domainMeta(doc.domain).label}（${doc.domain}），请先切换到 ${target === 'stm32' ? 'STM32' : '51'} 工作台域，再生成该固件。`);
  }
  const source = str(args.source);
  if (!source.trim()) return fail('缺少汇编源码 source。');
  const name = str(args.name).trim() || (target === 'stm32' ? 'ai_firmware32.hex' : 'ai_firmware51.hex');
  const flash = args.flash === undefined ? true : bool(args.flash);
  if (flash === null) return fail('flash 必须是布尔值。');

  let hex = '';
  let literalCount = 0;
  try {
    if (target === 'mcs51') {
      const assembled = assemble51(source);
      if (assembled.image.length === 0) return fail('汇编结果为空，请检查源码是否只包含注释。');
      if (assembled.image.length > 0x10000) return fail(`51 代码 ${assembled.image.length} B 超过 64 KB 代码空间。`);
      hex = toIntelHex(0, assembled.image);
    } else {
      const assembled = assemble32(source);
      literalCount = assembled.literals;
      hex = toIntelHex(assembled.baseAddress, assembled.image);
    }
  } catch (error) {
    return fail(`汇编失败：${error instanceof Error ? error.message : String(error)}`);
  }

  const info = validateFirmwareHex(target, hex);
  if (info.errors.length > 0) return fail(`HEX 校验失败：${info.errors.slice(0, 4).join('；')}`);
  lastCompiled = { target, name, hex };
  const summary = `已汇编 ${target === 'stm32' ? 'STM32（Thumb-1）' : '8051'} 源码 → ${name}：${info.size} B，地址 ${formatHexAddress(info.minAddress)}–${formatHexAddress(info.maxAddress)}，HEX 校验通过${literalCount > 0 ? `（文字池 ${literalCount} 项）` : ''}。`;
  if (!flash) {
    return ok(`${summary}\n尚未烧录；可调用 flash_firmware（不传参数即烧录本次编译结果）写入芯片。`);
  }
  const flashed = flashFirmwareHex(target, name, hex);
  if (!flashed.ok) return flashed;
  return ok(`${summary}\n${flashed.text}\n可用 sim_control(start) / serial_test 运行并测试固件。`);
};

const flashFirmwareTool = (args: Record<string, unknown>): ToolOutcome => {
  const target = mcuDomainOf();
  if (!target) return fail('当前工程不是 51 或 STM32 工作台域，无法烧录固件。');
  const explicitHex = str(args.hex).trim();
  const sampleRaw = str(args.sample).trim().toLowerCase();
  const nameArg = str(args.name).trim();
  if (explicitHex) {
    if (!explicitHex.startsWith(':')) return fail('hex 必须是 Intel HEX 文本（每行以 : 开头）。');
    return flashFirmwareHex(target, nameArg || 'ai_firmware.hex', explicitHex.endsWith('\n') ? explicitHex : `${explicitHex}\n`);
  }
  if (sampleRaw) {
    const key = sampleRaw.endsWith('.hex') ? sampleRaw : `${sampleRaw}.hex`;
    const sample = SAMPLE_FIRMWARES[target][key];
    if (!sample) {
      return fail(`找不到示例固件「${sampleRaw}」。可用：${Object.keys(SAMPLE_FIRMWARES[target]).join('、')}；也可用 compile_firmware 生成。`);
    }
    return flashFirmwareHex(target, key, sample.hex);
  }
  if (lastCompiled && lastCompiled.target === target) {
    return flashFirmwareHex(target, nameArg || lastCompiled.name, lastCompiled.hex);
  }
  return fail(`未提供 hex / sample，也没有最近编译的 ${target} 固件。请先调用 compile_firmware，或传 sample（${Object.keys(SAMPLE_FIRMWARES[target]).join('、')}）。`);
};

const encodeSerialPayload = (
  data: string,
  encoding: string,
  lineEnding: string,
): { bytes: number[] } | { error: string } => {
  if (!['text', 'hex'].includes(encoding)) return { error: 'encoding 只能是 text 或 hex。' };
  if (!['none', 'lf', 'crlf'].includes(lineEnding)) return { error: 'line_ending 只能是 none / lf / crlf。' };
  const bytes: number[] = [];
  if (encoding === 'hex') {
    const clean = data.replace(/0x/gi, '').replace(/[^0-9a-fA-F]/g, '');
    if (clean.length === 0) return { error: 'hex 数据为空。' };
    if (clean.length % 2 !== 0) return { error: 'hex 数据长度必须为偶数个十六进制字符。' };
    for (let i = 0; i < clean.length; i += 2) bytes.push(Number.parseInt(clean.slice(i, i + 2), 16));
  } else {
    for (let i = 0; i < data.length; i += 1) bytes.push(data.charCodeAt(i) & 0xff);
  }
  if (lineEnding === 'lf') bytes.push(10);
  else if (lineEnding === 'crlf') bytes.push(13, 10);
  return { bytes };
};

const waitForMcuReady = async (timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  let status = activeMcuStatus();
  while (Date.now() < deadline && status.present && !status.ready) {
    await sleep(100);
    status = activeMcuStatus();
  }
  return activeMcuStatus();
};

const previewBytes = (bytes: number[]): string => {
  const text = bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : `.`)).join('');
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
};

const serialStatusText = (): string => {
  const doc = useCircuitStore.getState().doc;
  const sim = useSimStore.getState();
  const status = activeMcuStatus();
  if (!status.present) {
    return `工程域：${domainMeta(doc.domain).label}（${doc.domain}）；当前没有可用的 51 / STM32 内核（请确认画布上放置了 MCU51 或 STM32，并处于 51 / STM32 工作台）。`;
  }
  return [
    `工程域：${domainMeta(doc.domain).label}（${doc.domain}）`,
    `内核：${status.kind === 'stm32' ? 'STM32F103 WASM' : 'MCS-51'} · ${status.ready ? '就绪' : '加载中'}`,
    `串口：${status.kind === 'stm32' ? 'USART1' : 'UART'} · 9600 8N1 · 接收缓存 ${sim.serial.length} 字符 · RX 待读 ${status.rxPending} B`,
    `固件：${doc.firmware ? `${doc.firmware.name}（${doc.firmware.size} B）` : '未烧录（需先 compile_firmware 或 flash_firmware）'}`,
    `仿真：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(3)}s · 事件=${sim.events}`,
  ].join('\n');
};

const serialControlTool = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  const action = str(args.action).trim().toLowerCase() || 'status';
  const sim = useSimStore.getState();
  if (action === 'open') {
    const ui = useUiStore.getState();
    ui.setDockTab('serial');
    ui.togglePanel('dock', false);
    return ok(`已打开底坞「串口终端」面板（9600 8N1）。\n${serialStatusText()}`);
  }
  if (action === 'clear') {
    sim.clearSerial();
    return ok('已清空串口接收缓存。');
  }
  if (action === 'reset') {
    sim.reset();
    useSimStore.getState().logLine('AI 复位仿真（串口缓存已清空）', 'info');
    return ok('已复位仿真并清空串口缓存，MCU 回到固件入口。');
  }
  if (action === 'status') return ok(serialStatusText());
  return fail('action 只能是 open / clear / reset / status。');
};

const serialSendTool = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  if (!mcuDomainOf()) return fail('当前工程不是 51 / STM32 工作台域，没有可用的串口 MCU。');
  const data = str(args.data);
  if (data.length === 0) return fail('缺少要发送的 data。');
  const encoding = str(args.encoding).trim().toLowerCase() || 'text';
  const lineEnding = str(args.line_ending).trim().toLowerCase() || 'none';
  const payload = encodeSerialPayload(data, encoding, lineEnding);
  if ('error' in payload) return fail(payload.error);
  const status = await waitForMcuReady(1500);
  if (!status.present) return fail('找不到可用的 51 / STM32 内核，请确认画布上有 MCU51 或 STM32 器件。');
  if (!status.ready) return fail(status.kind === 'stm32' ? 'STM32 WASM 内核尚未就绪，请先启动仿真并等待加载完成。' : 'MCU 内核尚未就绪。');
  if (!sendSerialToMcu(String.fromCharCode(...payload.bytes))) return fail('串口发送失败：MCU 内核不可用。');
  const sim = useSimStore.getState();
  sim.logLine(`AI 串口发送 ${payload.bytes.length} B → ${previewBytes(payload.bytes)}`, 'info');
  const after = activeMcuStatus();
  return ok(
    `已发送 ${payload.bytes.length} 字节到 ${status.kind === 'stm32' ? 'USART1' : 'UART'}（9600 8N1）：${previewBytes(payload.bytes)}${sim.running ? '' : '。仿真当前暂停，字节已进入接收队列，启动仿真后固件才会处理'}。RX 待读 ${after.rxPending} B，可用 serial_read 等待并读取回显。`,
  );
};

const serialReadTool = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  const waitRaw = num(args.wait_ms);
  const waitMs = clamp(Math.round(waitRaw ?? 0), 0, 5000);
  if (waitMs > 0) await sleep(waitMs);
  const sim = useSimStore.getState();
  const doc = useCircuitStore.getState().doc;
  const full = sim.serial;
  const tailLimit = clamp(Math.round(num(args.tail) ?? 2000), 100, 8000);
  const shown = full.length > tailLimit ? full.slice(-tailLimit) : full;
  const clear = args.clear === true;
  if (clear) sim.clearSerial();
  const status = activeMcuStatus();
  const lines = [
    `串口接收缓存：${full.length} 字符${full.length > shown.length ? `（显示最后 ${shown.length} 字符）` : ''}`,
    `内容：${shown ? JSON.stringify(shown) : '（空）'}`,
    `仿真：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(3)}s · 固件：${doc.firmware?.name ?? '未烧录'}`,
    `MCU：${status.present ? `${status.kind === 'stm32' ? 'STM32' : '51'} ${status.ready ? '就绪' : '加载中'}` : '无'} · RX 待读 ${status.rxPending} B`,
  ];
  if (clear) lines.push('已清空串口接收缓存。');
  return ok(lines.join('\n'));
};

const serialTestTool = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  const target = mcuDomainOf();
  if (!target) return fail('当前工程不是 51 / STM32 工作台域，无法测试串口。');
  const doc = useCircuitStore.getState().doc;
  if (!doc.firmware) {
    return fail('尚未烧录固件。请先调用 compile_firmware 生成并烧录，或 flash_firmware 烧录示例 HEX，再运行串口测试。');
  }
  const sendRaw = args.send === undefined ? '' : str(args.send);
  const hasSend = sendRaw.length > 0;
  const encoding = str(args.encoding).trim().toLowerCase() || 'text';
  const lineEnding = str(args.line_ending).trim().toLowerCase() || 'none';
  let payloadBytes: number[] = [];
  if (hasSend) {
    const payload = encodeSerialPayload(sendRaw, encoding, lineEnding);
    if ('error' in payload) return fail(payload.error);
    payloadBytes = payload.bytes;
  }
  const expect = str(args.expect);
  const timeoutMs = clamp(Math.round(num(args.timeout_ms) ?? 1500), 100, 10000);
  const reset = args.reset === true;
  const clear = args.clear === undefined ? true : bool(args.clear) !== false;
  const preDelayArg = num(args.pre_delay_ms);
  const preDelay = clamp(Math.round(preDelayArg ?? (reset ? 250 : 120)), 0, 3000);

  const sim = useSimStore.getState();
  if (clear) sim.clearSerial();
  if (reset) {
    sim.reset();
    useSimStore.getState().logLine('AI 复位仿真以进行串口测试', 'info');
  }
  if (!useSimStore.getState().running) {
    useSimStore.getState().setRunning(true);
    useSimStore.getState().logLine('AI 启动仿真进行串口测试', 'ok');
  }

  const startedAt = Date.now();
  const ready = await waitForMcuReady(Math.min(2500, Math.max(800, timeoutMs)));
  if (!ready.present) return fail('找不到可用的 51 / STM32 内核，请确认画布上有 MCU51 或 STM32。');
  if (!ready.ready) return fail(ready.kind === 'stm32' ? 'STM32 WASM 内核加载超时，请稍后重试。' : 'MCU 内核尚未就绪。');
  if (preDelay > 0) await sleep(preDelay);

  if (hasSend) {
    const sendDeadline = Date.now() + Math.min(1500, timeoutMs);
    let sent = false;
    while (Date.now() <= sendDeadline) {
      if (sendSerialToMcu(String.fromCharCode(...payloadBytes))) {
        sent = true;
        break;
      }
      await sleep(80);
    }
    if (!sent) return fail('串口发送失败：MCU 内核未就绪或串口接收关闭（51 固件需置位 SCON.REN）。');
    useSimStore.getState().logLine(`AI 串口测试发送 ${payloadBytes.length} B → ${previewBytes(payloadBytes)}`, 'info');
  }

  const passes = (text: string): boolean => (expect ? text.includes(expect) : text.length > 0);
  let captured = useSimStore.getState().serial;
  if (!passes(captured)) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await sleep(80);
      captured = useSimStore.getState().serial;
      if (passes(captured)) break;
    }
  }
  const passed = passes(captured);
  const elapsed = Date.now() - startedAt;
  const after = activeMcuStatus();
  const simNow = useSimStore.getState();
  const shown = captured.length > 1500 ? captured.slice(-1500) : captured;
  const lines = [
    `${passed ? '串口测试通过' : '串口测试未通过（等待超时）'}：耗时 ${elapsed} ms。`,
    `发送：${hasSend ? JSON.stringify(sendRaw) + (lineEnding === 'none' ? '' : ` + ${lineEnding.toUpperCase()}`) : '无'}；期望：${expect ? JSON.stringify(expect) : '任意串口输出'}。`,
    `捕获输出（${captured.length} 字符）：${shown ? JSON.stringify(shown) : '（空）'}`,
    `仿真：${simNow.running ? 'RUNNING' : 'PAUSED'} · t=${simNow.time.toFixed(3)}s · 固件：${doc.firmware.name} · RX 待读 ${after.rxPending} B`,
  ];
  if (!passed) {
    lines.push('排查建议：确认固件已烧录且仿真在运行；51 需设置 SCON=0x50、TMOD=0x20、TH1=0xFD、TR1=1 并在收发后清 TI/RI；STM32 需使能 RCC APB2 的 USART1EN 与 GPIOA 并配置 BRR=0x341（9600@8MHz）。');
  }
  return passed ? ok(lines.join('\n')) : fail(lines.join('\n'));
};

export const AI_TOOLS: ToolDefinition[] = [
  { type: 'function', function: { name: 'get_circuit', description: '读取当前工程器件、网络、悬空引脚、检查结果与仿真状态。修改前必须先调用。', parameters: { type: 'object', properties: { detail: { type: 'string', enum: ['brief', 'full'] } } } } },
  { type: 'function', function: { name: 'list_parts', description: '列出当前仿真域可用器件型号、引脚与参数名。', parameters: { type: 'object', properties: { query: { type: 'string' } } } } },
  { type: 'function', function: { name: 'place_component', description: '在画布放置器件，坐标为像素，左上角原点。', parameters: { type: 'object', properties: { type: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, ref: { type: 'string' }, rot: { type: 'number', enum: [0, 90, 180, 270] }, mirror: { type: 'boolean' }, params: { type: 'object', additionalProperties: true } }, required: ['type', 'x', 'y'] } } },
  { type: 'function', function: { name: 'move_component', description: '移动器件，相连导线自动重新锚定。', parameters: { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['ref', 'x', 'y'] } } },
  { type: 'function', function: { name: 'rotate_component', description: '旋转器件到指定角度。', parameters: { type: 'object', properties: { ref: { type: 'string' }, rot: { type: 'number', enum: [0, 90, 180, 270] } }, required: ['ref', 'rot'] } } },
  {
    type: 'function',
    function: {
      name: 'align_components',
      description: '对齐多个器件（至少 2 个）：按选中器件包围盒的左/右/顶部/底部边缘对齐，保持另一个方向坐标不变，相连导线自动重新锚定并进入撤销栈。可用 components 传入位号数组；不传时使用画布当前选区。',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['left', 'right', 'top', 'bottom'] },
          components: { type: 'array', items: { type: 'string' } },
        },
        required: ['mode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'distribute_components',
      description: '等间距分布多个器件（至少 3 个）：horizontal 让中间器件在水平方向等间距排列，vertical 在垂直方向等间距排列；首尾器件保持不动，相连导线自动重新锚定并进入撤销栈。可用 components 传入位号数组；不传时使用画布当前选区。',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['horizontal', 'vertical'] },
          components: { type: 'array', items: { type: 'string' } },
        },
        required: ['mode'],
      },
    },
  },
  { type: 'function', function: { name: 'delete_component', description: '删除器件及其相连导线。', parameters: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] } } },
  { type: 'function', function: { name: 'clear_circuit', description: '清空画布（可撤销）。仅在用户要求从零设计时使用。', parameters: { type: 'object', properties: {} } } },
  {
    type: 'function',
    function: {
      name: 'connect_pins',
      description: '连接两个引脚，端点格式「位号.引脚」，如 U1.QA。默认 mode="label"：用同名网络标签连接——给两端引脚添加或复用带标签的短引出线，同名标签在网表中自动合并为同一网络，不画长导线；建议传入语义清晰的 net_label（如 CLK、D0、LED_A），省略时自动复用已有标签或生成名称。只有局部短连线、用户明确要求物理导线时才传 mode="wire" 直接绘制导线；连接 VCC/GND/3V3 等电源引脚会自动改用直接导线，且不能传 net_label。',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          net_label: { type: 'string' },
          mode: { type: 'string', enum: ['label', 'wire'] },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_net_label',
      description: '为引脚添加或更新网络标签（生成带标签的短引出线），同名标签在网表中自动合并为同一网络。pin 为「位号.引脚」；可用 pins 数组一次给多个引脚添加同一个标签；label 为网络名（省略时自动生成 NETn）；若引脚已有自己的标签引出线且只连接自身则直接改名，否则新增一条标签引出线以合并网络。电源引脚（VCC/GND/3V3）不能添加信号标签。',
      parameters: {
        type: 'object',
        properties: {
          pin: { type: 'string' },
          pins: { type: 'array', items: { type: 'string' } },
          label: { type: 'string' },
        },
      },
    },
  },
  { type: 'function', function: { name: 'disconnect_net', description: '删除某个网络上的全部导线。', parameters: { type: 'object', properties: { net: { type: 'string' } }, required: ['net'] } } },
  { type: 'function', function: { name: 'set_param', description: '修改器件参数，数字也以字符串传入。', parameters: { type: 'object', properties: { ref: { type: 'string' }, key: { type: 'string' }, value: { type: 'string' } }, required: ['ref', 'key', 'value'] } } },
  {
    type: 'function',
    function: {
      name: 'set_switch',
      description: '操作可交互开关：BUTTON/BUTTON_NC 按下或松开；SWITCH/LOGIC_SWITCH 闭合或断开；SWITCH_SPDT 切换 COM–B（value=false）或 COM–C（value=true）；DIP_SWITCH 用 bit（1–8，对应 OUT1–OUT8）加 value 拨动某一位，或传 bits（8 个布尔值/8 位 0-1 字符串）一次设置全部。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string' },
          value: { type: 'boolean' },
          bit: { type: 'number' },
          bits: { type: 'array', items: { type: 'boolean' } },
        },
        required: ['ref'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'press_key',
      description: '按下或松开 4×4 矩阵键盘（MATRIX_KEYPAD）上的按键。ref 为键盘位号；key 可填键帽 0–9 / A–D / * / #，或行列 r1c1–r4c4，或 #0–#15 序号；pressed 默认 true（按下），传 false 松开。键位排列：1 2 3 A / 4 5 6 B / 7 8 9 C / * 0 # D。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string' },
          key: { type: 'string' },
          pressed: { type: 'boolean' },
        },
        required: ['ref', 'key'],
      },
    },
  },
  { type: 'function', function: { name: 'run_checks', description: '运行电气检查。', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'sim_control', description: '控制仿真 start/pause/reset。', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'pause', 'reset'] } }, required: ['action'] } } },
  { type: 'function', function: { name: 'sim_read', description: '读取当前仿真快照。', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'sim_wait', description: '等待仿真推进后读取快照。', parameters: { type: 'object', properties: { ms: { type: 'number' } } } } },
  {
    type: 'function',
    function: {
      name: 'scope_control',
      description: '使用示波器（模拟/电力电子域）或逻辑分析仪（数字/51/STM32 域）并读取测量。action="read"（默认）返回当前窗口测量：示波器含 CH1/CH2 最新值、Vpp/Vavg/Vrms、频率、占空比、CH1−CH2 Vpp、时间窗与游标读数；逻辑分析仪含各信号电平、实测频率与窗口翻转次数。action="open" 打开对应底坞面板；action="config" 调整时基 time_zoom(1/2/4)、幅度 amp_zoom(0.5/1/2)、触发 trigger(off/auto/rising/falling)、触发电平 trigger_level(25/50/75)、游标 cursor(0–1 比例) 或 clear_cursor=true；action="history" 用 history_percent(0 最早–100 最新) 或 back_samples（距最新窗口的采样点数）回看历史波形。config 字段也可与 read/open 同时传入；detail="full" 附带降采样波形数据。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'open', 'config', 'history'] },
          time_zoom: { type: 'number', enum: [1, 2, 4] },
          amp_zoom: { type: 'number', enum: [0.5, 1, 2] },
          trigger: { type: 'string', enum: ['off', 'auto', 'rising', 'falling'] },
          trigger_level: { type: 'number', enum: [25, 50, 75] },
          cursor: { type: 'number' },
          clear_cursor: { type: 'boolean' },
          history_percent: { type: 'number' },
          back_samples: { type: 'number' },
          detail: { type: 'string', enum: ['summary', 'full'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'multimeter',
      description: '使用万用表（模拟电路 / 电力电子域）测量节点对 GND 的直流电压与器件支路电流。可传 net 选择网络名（如 VOUT），part 选择器件位号或标签（如 R1）测量其支路电流；action="open" 可同时打开底坞万用表面板，默认 action="read"。未传 net/part 时读取当前档位与全部主要读数。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'open'] },
          net: { type: 'string' },
          part: { type: 'string' },
        },
      },
    },
  },
  { type: 'function', function: { name: 'capture_circuit', description: '截取当前完整电路图并发送给模型（不在对话中显示图片，仅显示工具文字提示），用于检查布局美观、器件重叠与标签遮挡。支持图像理解的模型（如 deepseek-flash）可据此调整位置。', parameters: { type: 'object', properties: {} } } },
  {
    type: 'function',
    function: {
      name: 'compile_firmware',
      description: '把汇编源码汇编成 Intel HEX 并烧录到当前 51 / STM32 工程的 MCU（默认 flash=true，烧录后复位仿真）。51 汇编支持 MOV/ANL/ORL/SETB/CLR/JMP 等常用指令与 .ORG/.DB；SFR 用 P1/SCON/SBUF/TMOD/TH1/TL1/IE 等名称。STM32 使用 Thumb-1 子集：从 .org 0x08000000 开始，前两个字为 `.word 0x20005000` 与 `.word reset + 1`；支持 ldr rX, =常量/标签、ldr/str/ldrb/strb/ldrh/strh、movs/adds/subs/ands/orrs/eors/bics/mvns/muls/tst/cmp、lsls/lsrs/asrs、b/beq/bne/bl、bx lr、push/pop、adr、nop 与 .org/.align/.word/.byte/.ascii/.asciz/.space；16 位编码限低寄存器 r0–r7，常量自动放文字池。',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', enum: ['mcs51', 'stm32'] },
          source: { type: 'string' },
          name: { type: 'string' },
          flash: { type: 'boolean' },
        },
        required: ['source'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'flash_firmware',
      description: '把 Intel HEX 或内置示例烧录到当前 51 / STM32 工程的 MCU 并复位仿真。参数 hex 为 Intel HEX 文本；sample 可用示例：51 为 blink51.hex/timer51.hex/uart51.hex/keypad_lcd51.hex，STM32 为 blink_stm32.hex/uart_stm32.hex；都不传时烧录最近一次 compile_firmware 的结果。',
      parameters: {
        type: 'object',
        properties: { hex: { type: 'string' }, sample: { type: 'string' }, name: { type: 'string' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'serial_control',
      description: '控制串口终端与仿真状态：open 打开底坞串口面板，clear 清空接收缓存，reset 复位仿真并清空串口，status 查看内核/固件/串口/仿真状态。',
      parameters: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['open', 'clear', 'reset', 'status'] } },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'serial_send',
      description: '向 MCU 的串口（51 UART / STM32 USART1，固定 9600 8N1）发送数据。data 为文本或 hex 字节串；encoding 默认 text，可选 hex；line_ending 可选 none/lf/crlf。发送后可用 serial_read 读取回显。',
      parameters: {
        type: 'object',
        properties: {
          data: { type: 'string' },
          encoding: { type: 'string', enum: ['text', 'hex'] },
          line_ending: { type: 'string', enum: ['none', 'lf', 'crlf'] },
        },
        required: ['data'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'serial_read',
      description: '读取串口接收缓存并报告 MCU/仿真状态；可先等待 wait_ms 毫秒，或传 clear=true 读取后清空。',
      parameters: {
        type: 'object',
        properties: { wait_ms: { type: 'number' }, clear: { type: 'boolean' }, tail: { type: 'number' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'serial_test',
      description: '自动完成串口测试：启动或复位仿真、等待 MCU 就绪、发送数据并轮询接收缓存，检查是否出现 expect 文本（未传 expect 时以收到任意输出为通过）。适合验证 UART 回显、启动打印、波特率/固件修改效果。',
      parameters: {
        type: 'object',
        properties: {
          send: { type: 'string' },
          encoding: { type: 'string', enum: ['text', 'hex'] },
          line_ending: { type: 'string', enum: ['none', 'lf', 'crlf'] },
          expect: { type: 'string' },
          timeout_ms: { type: 'number' },
          reset: { type: 'boolean' },
          clear: { type: 'boolean' },
          pre_delay_ms: { type: 'number' },
        },
      },
    },
  },
];

export async function executeAiTool(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case 'get_circuit': return ok(circuitText(str(args.detail) === 'full' ? 'full' : 'brief'));
    case 'list_parts': return listParts(str(args.query));
    case 'place_component': return placeComponent(args);
    case 'move_component': return moveComponent(args);
    case 'rotate_component': return rotateComponent(args);
    case 'align_components': return alignComponentsTool(args);
    case 'distribute_components': return distributeComponentsTool(args);
    case 'delete_component': return deleteComponent(args);
    case 'clear_circuit': return clearCircuit();
    case 'connect_pins': return connectPins(args);
    case 'add_net_label': return addNetLabelTool(args);
    case 'disconnect_net': return disconnectNet(args);
    case 'set_param': return setParam(args);
    case 'set_switch': return setSwitch(args);
    case 'press_key': return pressKey(args);
    case 'run_checks': return runChecksTool();
    case 'sim_control': return simControl(args);
    case 'sim_read': return ok(simSnapshot());
    case 'sim_wait': return simWait(args);
    case 'scope_control': return scopeControlTool(args);
    case 'multimeter': return multimeterTool(args);
    case 'capture_circuit': return captureCircuit();
    case 'compile_firmware': return compileFirmwareTool(args);
    case 'flash_firmware': return flashFirmwareTool(args);
    case 'serial_control': return serialControlTool(args);
    case 'serial_send': return serialSendTool(args);
    case 'serial_read': return serialReadTool(args);
    case 'serial_test': return serialTestTool(args);
    default: return fail(`未知工具「${name}」。`);
  }
}
