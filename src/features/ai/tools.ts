import type { CheckIssue, CircuitDoc, Component, NetlistResult, PinRef, Rotation } from '../../model/types';
import type { PartDef, PinDef } from '../../parts/types';
import type { PinWorld } from '../../lib/geometry';
import type { ToolDefinition } from './client';
import { buildNetlist } from '../../lib/netlist';
import { runChecks } from '../../lib/checks';
import { getPart, partsForDomain, CATEGORY_ORDER } from '../../parts/registry';
import { orthoRouteDirected, pinWorld } from '../../lib/geometry';
import { controlStateKey } from '../../lib/controlKeys';
import { domainMeta } from '../../model/domains';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { describeComponentState } from './formats';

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
  delete_component: '删除器件',
  clear_circuit: '清空画布',
  connect_pins: '连接引脚',
  disconnect_net: '删除网络导线',
  set_param: '修改参数',
  set_switch: '切换开关',
  run_checks: '电气检查',
  sim_control: '控制仿真',
  sim_read: '读取仿真',
  sim_wait: '等待仿真',
  capture_circuit: '截取电路图',
};

const ok = (text: string, image?: string): ToolOutcome => ({ ok: true, text, image });
const fail = (text: string): ToolOutcome => ({ ok: false, text: `错误：${text}` });

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');
const asBoolean = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const truncate = (text: string, max = 6000): string =>
  text.length > max ? `${text.slice(0, max)}\n…（内容已截断）` : text;

const currentCircuit = (): { doc: CircuitDoc; netlist: NetlistResult; checks: CheckIssue[] } => {
  const doc = useCircuitStore.getState().doc;
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  return { doc, netlist, checks };
};

const pinLabel = (pin: PinDef): string => `${pin.number ?? pin.name}(${pin.name})`;

const refText = (doc: CircuitDoc, ref: PinRef): string => {
  const comp = doc.components.find((c) => c.id === ref.componentId);
  const part = comp ? getPart(comp.type) : undefined;
  const pin = part?.pins.find((p) => p.id === ref.pinId);
  return `${comp?.label ?? ref.componentId}.${pin ? pin.number ?? pin.name : ref.pinId}`;
};

const findComponent = (doc: CircuitDoc, ref: string): Component | undefined => {
  const key = ref.trim().toLowerCase();
  if (!key) return undefined;
  return (
    doc.components.find((c) => c.id.toLowerCase() === key) ??
    doc.components.find((c) => c.label.toLowerCase() === key)
  );
};

const findPin = (part: PartDef, query: string): PinDef | undefined => {
  const key = query.trim().toLowerCase();
  if (!key) return undefined;
  return (
    part.pins.find((p) => p.id.toLowerCase() === key) ??
    part.pins.find((p) => p.number?.toLowerCase() === key) ??
    part.pins.find((p) => p.name.toLowerCase() === key) ??
    part.pins.find((p) => `${(p.number ?? '').toLowerCase()}${p.name.toLowerCase()}` === key)
  );
};

type Endpoint =
  | { comp: Component; part: PartDef; pin: PinDef; world: PinWorld }
  | { error: string };

const resolveEndpoint = (doc: CircuitDoc, text: string): Endpoint => {
  const raw = text.trim();
  if (!raw.includes('.')) return { error: `端点「${raw}」格式不正确，应为「位号.引脚」，例如 U1.QA。` };
  const labels = doc.components
    .map((c) => ({ comp: c, part: getPart(c.type) }))
    .filter((x): x is { comp: Component; part: PartDef } => Boolean(x.part))
    .sort((a, b) => b.comp.label.length - a.comp.label.length);
  for (const { comp, part } of labels) {
    const prefix = `${comp.label}.`.toLowerCase();
    if (!raw.toLowerCase().startsWith(prefix)) continue;
    const pinQuery = raw.slice(comp.label.length + 1);
    const pin = findPin(part, pinQuery);
    if (!pin) {
      return {
        error: `器件 ${comp.label} 上找不到引脚「${pinQuery}」。可用引脚：${part.pins
          .map(pinLabel)
          .slice(0, 24)
          .join('、')}`,
      };
    }
    const world = pinWorld(comp, part, pin.id);
    if (!world) return { error: `无法计算 ${comp.label}.${pin.name} 的位置。` };
    return { comp, part, pin, world };
  }
  return {
    error: `找不到器件「${raw.split('.')[0]}」。当前位号：${doc.components.map((c) => c.label).join('、') || '（空画布）'}。`,
  };
};

const formatChecks = (checks: CheckIssue[]): string => {
  if (checks.length === 0) return '尚未运行检查。';
  const rank: Record<CheckIssue['level'], number> = { error: 0, warn: 1, info: 2, pass: 3 };
  const sorted = [...checks].sort((a, b) => rank[a.level] - rank[b.level]);
  const counts = { error: 0, warn: 0, info: 0, pass: 0 };
  for (const issue of checks) counts[issue.level] += 1;
  return [
    `检查汇总：${counts.error} error / ${counts.warn} warn / ${counts.info} info / ${counts.pass} pass`,
    ...sorted
      .slice(0, 24)
      .map((c) => `[${c.level.toUpperCase()}] ${c.title}${c.detail ? ` — ${c.detail}` : ''}`),
  ].join('\n');
};

const formatCircuit = (detail: 'brief' | 'full'): string => {
  const { doc, netlist, checks } = currentCircuit();
  const meta = domainMeta(doc.domain);
  const lines: string[] = [];
  lines.push(`工程：${doc.name}（${meta.label} / ${doc.domain}）`);
  lines.push(`视口：x=${Math.round(doc.viewport.x)} y=${Math.round(doc.viewport.y)} zoom=${doc.viewport.zoom.toFixed(2)}`);
  lines.push(`器件 ${doc.components.length} · 导线 ${doc.wires.length} · 网络 ${netlist.nets.length}`);
  const sim = useSimStore.getState();
  lines.push(`仿真：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(3)}s · 事件=${sim.events}`);
  if (doc.firmware) lines.push(`固件：${doc.firmware.name}（${doc.firmware.size} B）`);
  else if (doc.components.some((c) => c.type === 'MCU51' || c.type === 'STM32')) lines.push('固件：未烧录');

  lines.push('');
  lines.push('[器件]');
  if (doc.components.length === 0) {
    lines.push('（空画布）');
  } else {
    for (const comp of doc.components.slice(0, 80)) {
      const part = getPart(comp.type);
      const params = Object.entries(comp.params)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ');
      lines.push(
        `${comp.label} | ${comp.type} | ${part?.name ?? ''} ${part?.subtitle ?? ''} | @(${Math.round(comp.x)},${Math.round(comp.y)}) rot=${comp.rot}${
          comp.mirror ? ' mirror' : ''
        }${params ? ` | ${params}` : ''}`,
      );
      if (detail === 'full' && part) {
        lines.push(`  引脚：${part.pins.map(pinLabel).join('、')}`);
      }
    }
    if (doc.components.length > 80) lines.push(`… 其余 ${doc.components.length - 80} 个器件省略`);
  }

  lines.push('');
  lines.push('[网络]');
  if (netlist.nets.length === 0) {
    lines.push('（暂无网络）');
  } else {
    for (const net of netlist.nets.slice(0, 80)) {
      lines.push(
        `NET ${net.name}${net.isPower ? '（电源）' : ''}：${net.pins.map((p) => refText(doc, p)).join(', ')}`,
      );
    }
    if (netlist.nets.length > 80) lines.push(`… 其余 ${netlist.nets.length - 80} 个网络省略`);
  }

  lines.push('');
  lines.push('[悬空引脚]');
  if (netlist.unconnected.length === 0) {
    lines.push('无');
  } else {
    lines.push(
      `${netlist.unconnected.length} 个：${netlist.unconnected.slice(0, 24).map((p) => refText(doc, p)).join('、')}${
        netlist.unconnected.length > 24 ? ' 等' : ''
      }`,
    );
  }

  lines.push('');
  lines.push('[检查]');
  lines.push(formatChecks(checks));
  return truncate(lines.join('\n'));
};

const listParts = (query: string): ToolOutcome => {
  const { doc } = currentCircuit();
  const parts = partsForDomain(doc.domain);
  const key = query.trim().toLowerCase();
  const matched = parts.filter((part) => {
    if (!key) return true;
    const haystack = [
      part.type,
      part.name,
      part.subtitle,
      part.category,
      part.description,
      ...(part.tags ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(key);
  });
  if (matched.length === 0) {
    return ok(`当前${domainMeta(doc.domain).label}域没有匹配「${query}」的器件。可用型号示例：${parts.slice(0, 16).map((p) => p.type).join('、')}`);
  }
  const order = (part: PartDef): number => {
    const index = CATEGORY_ORDER.indexOf(part.category);
    return index < 0 ? CATEGORY_ORDER.length : index;
  };
  const sorted = [...matched].sort((a, b) => order(a) - order(b) || a.type.localeCompare(b.type));
  const lines = sorted.slice(0, 50).map((part) => {
    const pins = part.pins.slice(0, 14).map(pinLabel).join(', ');
    const pinText = part.pins.length > 14 ? `${pins} …（共 ${part.pins.length} 脚）` : pins;
    const paramText = part.params.length > 0 ? ` | 参数：${part.params.map((p) => p.key).join('、')}` : '';
    return `${part.type} | ${part.name} · ${part.subtitle} | 引脚：${pinText}${paramText}`;
  });
  return ok(
    truncate(
      `当前域：${domainMeta(doc.domain).label}（${doc.domain}），匹配 ${matched.length} 个型号${
        matched.length > 50 ? '，仅列出前 50 个' : ''
      }：\n${lines.join('\n')}`,
    ),
  );
};

const placeComponent = (args: Record<string, unknown>): ToolOutcome => {
  const type = asString(args.type).trim();
  if (!type) return fail('缺少参数 type。先调用 list_parts 查询可用型号。');
  const part = getPart(type);
  if (!part) return fail(`未知型号「${type}」。请调用 list_parts 查询当前域可用型号，type 必须精确匹配。`);
  const store = useCircuitStore.getState();
  const doc = store.doc;
  if (part.domains !== 'all' && !part.domains.includes(doc.domain)) {
    return fail(
      `型号 ${type} 不适用于当前${domainMeta(doc.domain).label}域。可切换到对应仿真域，或改用 list_parts 返回的型号。`,
    );
  }
  const x = asNumber(args.x);
  const y = asNumber(args.y);
  if (x === null || y === null) return fail('缺少有效的坐标 x / y（数字，单位像素）。');
  const ref = asString(args.ref).trim();
  if (ref && doc.components.some((c) => c.label.toLowerCase() === ref.toLowerCase())) {
    return fail(`位号「${ref}」已存在，请换一个或省略 ref 自动分配。`);
  }
  const rotRaw = args.rot;
  const rot = rotRaw === undefined ? 0 : typeof rotRaw === 'string' ? Number(rotRaw) : asNumber(rotRaw);
  if (rot === null || ![0, 90, 180, 270].includes(rot)) return fail('rot 只能是 0 / 90 / 180 / 270。');
  const mirror = args.mirror === undefined ? false : asBoolean(args.mirror);
  if (mirror === null) return fail('mirror 必须是布尔值。');

  const params: Record<string, number | string> = { ...part.defaults };
  if (args.params !== undefined && args.params !== null) {
    if (typeof args.params !== 'object' || Array.isArray(args.params)) return fail('params 必须是对象。');
    for (const [key, value] of Object.entries(args.params as Record<string, unknown>)) {
      const def = part.params.find((p) => p.key === key);
      if (!def) {
        return fail(`器件 ${type} 没有参数「${key}」。可用参数：${part.params.map((p) => p.key).join('、') || '无'}。`);
      }
      if (def.type === 'number') {
        const numeric = typeof value === 'string' ? Number(value) : value;
        if (typeof numeric !== 'number' || !Number.isFinite(numeric)) {
          return fail(`参数 ${key} 需要数字。`);
        }
        params[key] = numeric;
      } else {
        params[key] = String(value);
      }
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
  return ok(
    [
      `已放置 ${placed?.label ?? ref ?? part.type}（${part.type} · ${part.name} ${part.subtitle}），位置 (${Math.round(x)},${Math.round(y)})，旋转 ${rot}°${mirror ? '，镜像' : ''}。`,
      `引脚：${part.pins.map(pinLabel).join('、')}`,
      '下一步：用 connect_pins 连接引脚，端点格式为「位号.引脚」。',
    ].join('\n'),
  );
};

const moveComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, asString(args.ref));
  if (!comp) return fail(`找不到位号「${asString(args.ref)}」。`);
  const x = asNumber(args.x);
  const y = asNumber(args.y);
  if (x === null || y === null) return fail('缺少有效坐标 x / y。');
  store.beginHistory();
  store.moveComponents([comp.id], Math.round(x - comp.x), Math.round(y - comp.y));
  return ok(`已把 ${comp.label} 移动到 (${Math.round(x)},${Math.round(y)})，相连导线已重新锚定。`);
};

const rotateComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, asString(args.ref));
  if (!comp) return fail(`找不到位号「${asString(args.ref)}」。`);
  const target = asNumber(args.rot);
  if (target === null || ![0, 90, 180, 270].includes(target)) return fail('rot 只能是 0 / 90 / 180 / 270。');
  const delta = ((target - comp.rot) % 360 + 360) % 360;
  if (delta === 0) return ok(`${comp.label} 已经是 ${target}°。`);
  if (delta % 90 !== 0) return fail('旋转角度必须是 90° 的整数倍。');
  store.beginHistory();
  store.selectItems([comp.id], []);
  for (let i = 0; i < delta / 90; i += 1) store.rotateSelection();
  return ok(`已把 ${comp.label} 从 ${comp.rot}° 旋转到 ${target}°。`);
};

const deleteComponent = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, asString(args.ref));
  if (!comp) return fail(`找不到位号「${asString(args.ref)}」。`);
  store.beginHistory();
  store.selectItems([comp.id], []);
  store.deleteSelection();
  return ok(`已删除 ${comp.label}（${comp.type}）及其相连导线。`);
};

const clearCircuit = (): ToolOutcome => {
  const store = useCircuitStore.getState();
  const doc = store.doc;
  if (doc.components.length === 0 && doc.wires.length === 0) return ok('画布已经是空的。');
  store.beginHistory();
  store.selectItems(
    doc.components.map((c) => c.id),
    doc.wires.map((w) => w.id),
  );
  store.deleteSelection();
  return ok(`已清空画布：移除 ${doc.components.length} 个器件与 ${doc.wires.length} 根导线（可撤销）。`);
};

const connectPins = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const { doc, netlist } = currentCircuit();
  const fromText = asString(args.from).trim();
  const toText = asString(args.to).trim();
  if (!fromText || !toText) return fail('需要 from 与 to 两个端点，例如 "U1.QA"、"R1.2"。');
  const from = resolveEndpoint(doc, fromText);
  if ('error' in from) return fail(from.error);
  const to = resolveEndpoint(doc, toText);
  if ('error' in to) return fail(to.error);
  if (from.comp.id === to.comp.id && from.pin.id === to.pin.id) return fail('两端不能是同一个引脚。');

  const fromNet = netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`);
  const toNet = netlist.pinNet.get(`${to.comp.id}:${to.pin.id}`);
  if (fromNet && fromNet === toNet) {
    const net = netlist.nets.find((n) => n.id === fromNet);
    return ok(`${fromText} 与 ${toText} 已经同属网络 ${net?.name ?? fromNet}，无需重复连接。`);
  }

  const points = orthoRouteDirected(
    { x: from.world.x, y: from.world.y },
    { x: to.world.x, y: to.world.y },
    from.world.dir,
    to.world.dir,
  );
  const netLabel = asString(args.net_label).trim();
  store.addWire(
    { componentId: from.comp.id, pinId: from.pin.id },
    { componentId: to.comp.id, pinId: to.pin.id },
    points,
    netLabel || undefined,
  );

  const after = currentCircuit();
  const netId = after.netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`);
  const net = after.netlist.nets.find((n) => n.id === netId);
  return ok(
    `已连接 ${from.comp.label}.${from.pin.number ?? from.pin.name} → ${to.comp.label}.${to.pin.number ?? to.pin.name}${
      net ? `，网络 ${net.name}` : ''
    }。导线点数 ${points.length}。`,
  );
};

const disconnectNet = (args: Record<string, unknown>): ToolOutcome => {
  const name = asString(args.net).trim();
  if (!name) return fail('需要网络名，例如 N1、VCC。');
  const store = useCircuitStore.getState();
  const { doc, netlist } = currentCircuit();
  const net =
    netlist.nets.find((n) => n.name.toLowerCase() === name.toLowerCase()) ??
    netlist.nets.find((n) => n.name.toLowerCase().startsWith(name.toLowerCase()));
  if (!net) {
    return fail(`找不到网络「${name}」。当前网络：${netlist.nets.map((n) => n.name).join('、') || '无'}。`);
  }
  const wires = doc.wires.filter((w) => netlist.wireNet.get(w.id) === net.id);
  if (wires.length === 0) return ok(`网络 ${net.name} 没有可删除的导线（可能由电源别名或标签合并）。`);
  store.beginHistory();
  store.selectItems([], wires.map((w) => w.id));
  store.deleteSelection();
  return ok(`已删除网络 ${net.name} 上的 ${wires.length} 根导线。`);
};

const setParam = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, asString(args.ref));
  if (!comp) return fail(`找不到位号「${asString(args.ref)}」。`);
  const part = getPart(comp.type);
  if (!part) return fail(`未知器件型号 ${comp.type}。`);
  const key = asString(args.key).trim();
  const def = part.params.find((p) => p.key === key);
  if (!def) {
    return fail(`器件 ${comp.label}（${part.type}）没有参数「${key}」。可用参数：${part.params.map((p) => p.key).join('、') || '无'}。`);
  }
  let value: number | string;
  if (def.type === 'number') {
    const numeric = typeof args.value === 'string' ? Number(args.value) : asNumber(args.value);
    if (numeric === null || !Number.isFinite(numeric)) {
      return fail(`参数 ${key} 需要数字。`);
    }
    value = numeric;
  } else {
    value = String(args.value ?? '');
  }
  store.setParam(comp.id, key, value);
  return ok(`已把 ${comp.label}.${key} 设为 ${value}${def.unit ? ` ${def.unit}` : ''}。`);
};

const setSwitch = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, asString(args.ref));
  if (!comp) return fail(`找不到位号「${asString(args.ref)}」。`);
  const supported = ['BUTTON', 'BUTTON_NC', 'SWITCH', 'LOGIC_SWITCH'];
  if (!supported.includes(comp.type)) {
    return fail(`${comp.label}（${comp.type}）不是可交互开关。支持：${supported.join('、')}。`);
  }
  const key = controlStateKey(comp.type);
  const value = args.value === undefined ? true : asBoolean(args.value);
  if (value === null) return fail('value 必须是布尔值。');
  store.toggleState(comp.id, key, value);
  return ok(
    `${comp.label} 已${value ? '按下/闭合' : '松开/断开'}（${key}=${value}）。${
      comp.type === 'BUTTON' ? '按键按下时输出低电平。' : ''
    }`,
  );
};

const runChecksTool = (): ToolOutcome => {
  const { checks } = currentCircuit();
  return ok(formatChecks(checks));
};

const simControl = (args: Record<string, unknown>): ToolOutcome => {
  const action = asString(args.action).trim().toLowerCase();
  if (!['start', 'pause', 'reset'].includes(action)) return fail('action 只能是 start / pause / reset。');
  const sim = useSimStore.getState();
  const doc = useCircuitStore.getState().doc;
  if (action === 'start') {
    sim.setRunning(true);
    sim.logLine('AI 助手启动仿真', 'ok');
    const needsFirmware =
      (doc.domain === 'mcs51' || doc.domain === 'stm32') &&
      !doc.firmware &&
      doc.components.some((c) => c.type === 'MCU51' || c.type === 'STM32');
    return ok(
      `已启动仿真。${needsFirmware ? '注意：单片机尚未烧录固件，内核不会执行用户程序；请提示用户先载入 Intel HEX。' : '可调用 sim_wait 等待一段时间后读取真实电平。'}`,
    );
  }
  if (action === 'pause') {
    sim.setRunning(false);
    sim.logLine('AI 助手暂停仿真', 'info');
    return ok(`已暂停仿真（t=${sim.time.toFixed(3)}s，事件 ${sim.events}）。`);
  }
  sim.reset();
  sim.logLine('AI 助手复位仿真', 'info');
  return ok('已复位仿真：时间、电平与仪表数据已清空。');
};

const formatSimSnapshot = (): string => {
  const sim = useSimStore.getState();
  const { doc, netlist } = currentCircuit();
  const lines: string[] = [];
  lines.push(`仿真状态：${sim.running ? 'RUNNING' : 'PAUSED'} · t=${sim.time.toFixed(4)}s · 事件=${sim.events}`);
  if (doc.domain === 'analog' || doc.domain === 'power') {
    const volts = sim.meters.nets.slice(0, 10).map((n) => `${n.name}=${n.v.toFixed(3)}V`);
    const amps = sim.meters.currents.slice(0, 8).map((c) => `${c.label}=${c.a.toFixed(4)}A`);
    if (volts.length > 0) lines.push(`节点电压：${volts.join(' | ')}`);
    if (amps.length > 0) lines.push(`支路电流：${amps.join(' | ')}`);
  }
  const levels = netlist.nets
    .filter((n) => !n.isPower)
    .slice(0, 24)
    .map((n) => `${n.name}=${String(sim.netLevels[n.name] ?? 'z').toUpperCase()}`);
  if (levels.length > 0) lines.push(`网络电平：${levels.join(' | ')}`);
  const states = doc.components
    .map((c) => describeComponentState(doc, sim.pinLevels, c.id))
    .filter((s): s is string => Boolean(s));
  if (states.length > 0) lines.push(`器件状态：${states.join('；')}`);

  for (const comp of doc.components) {
    const view = sim.peripherals[comp.id];
    if (!view) continue;
    if (view.lcd) {
      lines.push(
        `${comp.label} LCD1602：${view.lcd.lines.map((l) => l || '(空)').join(' / ')} 显示=${view.lcd.displayOn ? '开' : '关'}`,
      );
    }
    if (view.sevenseg4) {
      lines.push(`${comp.label} 4 位数码管段码：${view.sevenseg4.digits.map((d) => d.toString(16)).join(',')}`);
    }
    if (view.servo) lines.push(`${comp.label} 舵机角度：${view.servo.angle.toFixed(1)}°`);
  }

  const mcu = sim.mcu;
  if (mcu) {
    lines.push(
      `MCU51：PC=0x${mcu.pc.toString(16)} A=0x${mcu.a.toString(16)} B=0x${mcu.b.toString(16)} SP=0x${mcu.sp.toString(16)} DPTR=0x${mcu.dptr.toString(16)} 周期=${mcu.cycles}`,
    );
    if (mcu.sfr) lines.push(`SFR：TCON=0x${mcu.sfr.tcon.toString(16)} TMOD=0x${mcu.sfr.tmod.toString(16)} IE=0x${mcu.sfr.ie.toString(16)}`);
    lines.push(`P1 锁存=0x${(mcu.latches[1] ?? 0).toString(16)} P0 锁存=0x${(mcu.latches[0] ?? 0).toString(16)}`);
  }
  const stm32 = sim.stm32;
  if (stm32) {
    lines.push(`STM32：PC=0x${stm32.pc.toString(16)} SP=0x${stm32.sp.toString(16)} 指令数=${stm32.instCount}${stm32.error ? ` 错误=${stm32.error}` : ''}`);
    const gpio = Object.entries(stm32.gpio).slice(0, 12).map(([k, v]) => `${k}=${v}`);
    if (gpio.length > 0) lines.push(`GPIO：${gpio.join(' ')}`);
  }
  if (sim.frequencies.length > 0) {
    lines.push(`频率测量：${sim.frequencies.slice(0, 6).map((f) => `${f.name}=${f.hz.toFixed(1)}Hz`).join(' | ')}`);
  }
  if (sim.serial) lines.push(`串口输出（尾部）：${JSON.stringify(sim.serial.slice(-240))}`);
  if (sim.log.length > 0) {
    lines.push('最近日志：');
    for (const line of sim.log.slice(-6)) lines.push(`  [${line.level}] t=${line.t.toFixed(2)}s ${line.text}`);
  }
  return truncate(lines.join('\n'));
};

const simRead = (): ToolOutcome => ok(formatSimSnapshot());

const simWait = async (args: Record<string, unknown>): Promise<ToolOutcome> => {
  const rawMs = typeof args.ms === 'string' ? Number(args.ms) : asNumber(args.ms);
  const ms = clamp(Math.round(rawMs ?? 1000), 100, 5000);
  const running = useSimStore.getState().running;
  if (!running) {
    return ok('仿真当前未运行，等待期间电平不会变化。若要动态验证，请先调用 sim_control(start)。\n' + formatSimSnapshot());
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
  return ok(`已等待 ${ms} ms。\n${formatSimSnapshot()}`);
};

const captureCircuit = async (): Promise<ToolOutcome> => {
  try {
    const { captureCircuitImage } = await import('./screenshot');
    const shot = await captureCircuitImage();
    return ok(
      `已截取当前完整电路图（${shot.width}×${shot.height}），图片已自动加入对话。请结合截图检查器件是否重叠、间距是否均匀、标签是否遮挡，再决定是否移动器件。`,
      shot.dataUrl,
    );
  } catch (error) {
    return fail(error instanceof Error ? error.message : '电路截图失败。');
  }
};

export const AI_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_circuit',
      description:
        '读取当前工程的器件位号/型号/位置、网络连接、悬空引脚、电气检查结果与仿真状态。修改电路前必须先调用。',
      parameters: {
        type: 'object',
        properties: {
          detail: {
            type: 'string',
            enum: ['brief', 'full'],
            description: 'brief 为默认概要；full 额外返回每个器件的全部引脚。',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_parts',
      description:
        '列出当前仿真域可用器件型号、引脚与参数名。放置器件前若不确定 type 精确名称，必须先调用本工具。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '按型号/名称/功能过滤，如 "计数器"、"74LS161"、"电阻"、"LCD"。留空返回前 50 个。',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'place_component',
      description:
        '在画布放置一个器件，返回新位号。坐标为世界坐标（像素，左上角原点）。器件会叠加到现有电路上，不会清空画布。',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', description: '器件型号，必须与 list_parts 返回的 type 完全一致。' },
          x: { type: 'number', description: '左上角 x 坐标（像素）。' },
          y: { type: 'number', description: '左上角 y 坐标（像素）。' },
          ref: { type: 'string', description: '可选位号，如 U1；省略则自动分配。' },
          rot: { type: 'number', enum: [0, 90, 180, 270], description: '旋转角度，默认 0。' },
          mirror: { type: 'boolean', description: '是否水平镜像，默认 false。' },
          params: {
            type: 'object',
            additionalProperties: true,
            description: '参数覆盖，例如 {"resistance":220}；键名必须来自 list_parts 的参数列表。',
          },
        },
        required: ['type', 'x', 'y'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'move_component',
      description: '移动已有器件到新的世界坐标，相连导线会自动重新锚定。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: '器件位号，如 U1。' },
          x: { type: 'number', description: '新的左上角 x 坐标。' },
          y: { type: 'number', description: '新的左上角 y 坐标。' },
        },
        required: ['ref', 'x', 'y'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rotate_component',
      description: '把器件旋转到指定角度，相连导线会跟随重新锚定。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: '器件位号。' },
          rot: { type: 'number', enum: [0, 90, 180, 270], description: '目标角度。' },
        },
        required: ['ref', 'rot'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_component',
      description: '删除一个器件及其相连导线。仅在用户要求或元件确实多余时使用。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: '要删除的器件位号。' },
        },
        required: ['ref'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'clear_circuit',
      description: '清空当前画布上的全部器件与导线（可撤销）。仅在用户明确要求从零设计时使用。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connect_pins',
      description:
        '用正交导线连接两个引脚。端点格式为「位号.引脚」，引脚可填编号或名称，例如 "U1.QA"、"R1.1"、"MCU1.P1.0"。连接前请用 get_circuit 确认真实位号与引脚。',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: '起点，如 U1.QA。' },
          to: { type: 'string', description: '终点，如 U2.A。' },
          net_label: { type: 'string', description: '可选网络标签，相同标签的导线会合并为同一网络。' },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'disconnect_net',
      description: '删除某个网络上的全部导线，用于重新布线或修正错误。网络名必须来自 get_circuit。',
      parameters: {
        type: 'object',
        properties: {
          net: { type: 'string', description: '网络名，如 N1、VCC、CLK_MAIN。' },
        },
        required: ['net'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_param',
      description: '修改器件参数，例如电阻阻值、电容容值、电源电压、时钟频率。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: '器件位号。' },
          key: { type: 'string', description: '参数名，必须来自 list_parts 或 get_circuit。' },
          value: { type: 'string', description: '新的参数值（数字也以字符串传入，例如 "220"）。' },
        },
        required: ['ref', 'key', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_switch',
      description: '按下/松开按键，或闭合/断开开关，用于测试输入响应。',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: '开关或按键的位号。' },
          value: { type: 'boolean', description: 'true 表示按下/闭合，false 表示松开/断开。' },
        },
        required: ['ref', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_checks',
      description: '运行电气检查：电源与地、悬空输入、输出冲突、LED 限流、固件等。每次改线后都应调用。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sim_control',
      description: '控制仿真：start 启动、pause 暂停、reset 复位。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'pause', 'reset'], description: '仿真动作。' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sim_read',
      description: '读取当前仿真快照：时间、网络电平、器件状态、万用表电压电流、MCU 寄存器、串口与日志。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sim_wait',
      description: '等待一段真实时间让仿真推进，然后返回最新快照。仅在仿真已启动时有效。',
      parameters: {
        type: 'object',
        properties: {
          ms: { type: 'number', description: '等待毫秒数，100–5000，默认 1000。' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'capture_circuit',
      description:
        '截取当前完整电路图并自动加入对话。用于检查布局是否美观、器件是否重叠、标签是否遮挡；支持图像理解的模型（如 deepseek-flash）可据此调整器件位置。',
      parameters: { type: 'object', properties: {} },
    },
  },
];

export async function executeAiTool(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case 'get_circuit': {
      const detail = asString(args.detail) === 'full' ? 'full' : 'brief';
      return ok(formatCircuit(detail));
    }
    case 'list_parts':
      return listParts(asString(args.query));
    case 'place_component':
      return placeComponent(args);
    case 'move_component':
      return moveComponent(args);
    case 'rotate_component':
      return rotateComponent(args);
    case 'delete_component':
      return deleteComponent(args);
    case 'clear_circuit':
      return clearCircuit();
    case 'connect_pins':
      return connectPins(args);
    case 'disconnect_net':
      return disconnectNet(args);
    case 'set_param':
      return setParam(args);
    case 'set_switch':
      return setSwitch(args);
    case 'run_checks':
      return runChecksTool();
    case 'sim_control':
      return simControl(args);
    case 'sim_read':
      return simRead();
    case 'sim_wait':
      return simWait(args);
    case 'capture_circuit':
      return captureCircuit();
    default:
      return fail(`未知工具「${name}」。可用工具：${Object.keys(AI_TOOL_LABELS).join('、')}。`);
  }
}
