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

type Endpoint = { comp: Component; part: PartDef; pin: PinDef; world: PinWorld } | { error: string };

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
      lines.push(`${comp.label} | ${comp.type} | ${part?.name ?? ''} | @(${Math.round(comp.x)},${Math.round(comp.y)}) rot=${comp.rot}${comp.mirror ? ' mirror' : ''}${params ? ` | ${params}` : ''}`);
      if (detail === 'full' && part) lines.push(`  引脚：${part.pins.map(pinLabel).join('、')}`);
    }
  }
  lines.push('', '[网络]');
  if (netlist.nets.length === 0) lines.push('（暂无网络）');
  else {
    for (const net of netlist.nets.slice(0, 80)) {
      lines.push(`NET ${net.name}${net.isPower ? '（电源）' : ''}：${net.pins.map((p) => refText(doc, p)).join(', ')}`);
    }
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
  const order = (part: PartDef) => {
    const i = CATEGORY_ORDER.indexOf(part.category);
    return i < 0 ? CATEGORY_ORDER.length : i;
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
  const fromNet = netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`);
  const toNet = netlist.pinNet.get(`${to.comp.id}:${to.pin.id}`);
  if (fromNet && fromNet === toNet) return ok(`${fromText} 与 ${toText} 已同属网络 ${netlist.nets.find((n) => n.id === fromNet)?.name ?? fromNet}。`);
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
    str(args.net_label).trim() || undefined,
  );
  const after = circuit();
  const net = after.netlist.nets.find((n) => n.id === after.netlist.pinNet.get(`${from.comp.id}:${from.pin.id}`));
  return ok(`已连接 ${from.comp.label}.${from.pin.number ?? from.pin.name} → ${to.comp.label}.${to.pin.number ?? to.pin.name}${net ? `，网络 ${net.name}` : ''}。`);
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

const setSwitch = (args: Record<string, unknown>): ToolOutcome => {
  const store = useCircuitStore.getState();
  const comp = findComponent(store.doc, str(args.ref));
  if (!comp) return fail(`找不到位号「${str(args.ref)}」。`);
  if (!['BUTTON', 'BUTTON_NC', 'SWITCH', 'LOGIC_SWITCH'].includes(comp.type)) {
    return fail(`${comp.label} 不是可交互开关。`);
  }
  const value = args.value === undefined ? true : bool(args.value);
  if (value === null) return fail('value 必须是布尔值。');
  const key = controlStateKey(comp.type);
  store.toggleState(comp.id, key, value);
  return ok(`${comp.label} 已${value ? '按下/闭合' : '松开/断开'}。`);
};

const runChecksTool = (): ToolOutcome => ok(checksText(circuit().checks));

const simControl = (args: Record<string, unknown>): ToolOutcome => {
  const action = str(args.action).trim().toLowerCase();
  if (!['start', 'pause', 'reset'].includes(action)) return fail('action 只能是 start/pause/reset。');
  const sim = useSimStore.getState();
  if (action === 'start') {
    sim.setRunning(true);
    sim.logLine('AI 助手启动仿真', 'ok');
    return ok('已启动仿真。可调用 sim_wait 等待并 sim_read 读取电平。');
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

const captureCircuit = async (): Promise<ToolOutcome> => {
  try {
    const { captureCircuitImage } = await import('./screenshot');
    const shot = await captureCircuitImage();
    return ok('已截取当前完整电路图并加入对话。请结合截图检查器件是否重叠、间距是否均匀、标签是否遮挡，再决定是否移动器件。', shot.dataUrl);
  } catch (error) {
    return fail(error instanceof Error ? error.message : '电路截图失败。');
  }
};

export const AI_TOOLS: ToolDefinition[] = [
  { type: 'function', function: { name: 'get_circuit', description: '读取当前工程器件、网络、悬空引脚、检查结果与仿真状态。修改前必须先调用。', parameters: { type: 'object', properties: { detail: { type: 'string', enum: ['brief', 'full'] } } } } },
  { type: 'function', function: { name: 'list_parts', description: '列出当前仿真域可用器件型号、引脚与参数名。', parameters: { type: 'object', properties: { query: { type: 'string' } } } } },
  { type: 'function', function: { name: 'place_component', description: '在画布放置器件，坐标为像素，左上角原点。', parameters: { type: 'object', properties: { type: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, ref: { type: 'string' }, rot: { type: 'number', enum: [0, 90, 180, 270] }, mirror: { type: 'boolean' }, params: { type: 'object', additionalProperties: true } }, required: ['type', 'x', 'y'] } } },
  { type: 'function', function: { name: 'move_component', description: '移动器件，相连导线自动重新锚定。', parameters: { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['ref', 'x', 'y'] } } },
  { type: 'function', function: { name: 'rotate_component', description: '旋转器件到指定角度。', parameters: { type: 'object', properties: { ref: { type: 'string' }, rot: { type: 'number', enum: [0, 90, 180, 270] } }, required: ['ref', 'rot'] } } },
  { type: 'function', function: { name: 'delete_component', description: '删除器件及其相连导线。', parameters: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] } } },
  { type: 'function', function: { name: 'clear_circuit', description: '清空画布（可撤销）。仅在用户要求从零设计时使用。', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'connect_pins', description: '连接两个引脚，端点格式「位号.引脚」，如 U1.QA。', parameters: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, net_label: { type: 'string' } }, required: ['from', 'to'] } } },
  { type: 'function', function: { name: 'disconnect_net', description: '删除某个网络上的全部导线。', parameters: { type: 'object', properties: { net: { type: 'string' } }, required: ['net'] } } },
  { type: 'function', function: { name: 'set_param', description: '修改器件参数，数字也以字符串传入。', parameters: { type: 'object', properties: { ref: { type: 'string' }, key: { type: 'string' }, value: { type: 'string' } }, required: ['ref', 'key', 'value'] } } },
  { type: 'function', function: { name: 'set_switch', description: '按下/松开按键或闭合/断开开关。', parameters: { type: 'object', properties: { ref: { type: 'string' }, value: { type: 'boolean' } }, required: ['ref', 'value'] } } },
  { type: 'function', function: { name: 'run_checks', description: '运行电气检查。', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'sim_control', description: '控制仿真 start/pause/reset。', parameters: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'pause', 'reset'] } }, required: ['action'] } } },
  { type: 'function', function: { name: 'sim_read', description: '读取当前仿真快照。', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'sim_wait', description: '等待仿真推进后读取快照。', parameters: { type: 'object', properties: { ms: { type: 'number' } } } } },
  { type: 'function', function: { name: 'capture_circuit', description: '截取当前完整电路图并自动加入对话，用于检查布局美观、器件重叠与标签遮挡。支持图像理解的模型（如 deepseek-flash）可据此调整位置。', parameters: { type: 'object', properties: {} } } },
];

export async function executeAiTool(name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case 'get_circuit': return ok(circuitText(str(args.detail) === 'full' ? 'full' : 'brief'));
    case 'list_parts': return listParts(str(args.query));
    case 'place_component': return placeComponent(args);
    case 'move_component': return moveComponent(args);
    case 'rotate_component': return rotateComponent(args);
    case 'delete_component': return deleteComponent(args);
    case 'clear_circuit': return clearCircuit();
    case 'connect_pins': return connectPins(args);
    case 'disconnect_net': return disconnectNet(args);
    case 'set_param': return setParam(args);
    case 'set_switch': return setSwitch(args);
    case 'run_checks': return runChecksTool();
    case 'sim_control': return simControl(args);
    case 'sim_read': return ok(simSnapshot());
    case 'sim_wait': return simWait(args);
    case 'capture_circuit': return captureCircuit();
    default: return fail(`未知工具「${name}」。`);
  }
}
