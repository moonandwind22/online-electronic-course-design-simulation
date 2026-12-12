import type {
  CircuitDoc,
  Component,
  LogicLevel,
  NetlistResult,
  PeripheralView,
  Stm32View,
} from '../../model/types';
import type { GPIOPin, STM32F1 } from 'stm32f1-emu';
import type { PartDef } from '../../parts/types';
import { buildNetlist } from '../../lib/netlist';
import { getPart } from '../../parts/registry';
import { Mcs51, type Mcs51Snapshot } from '../mcs51/cpu';
import { DIGITAL_CHIPS, type GateOp, type GateSpec } from '../../parts/digitalChips';
import { createModel, type ModelFn } from './models';
import { createPeripheralModel, lcdView } from './peripherals';
import { resolveDrivers, type Driver, type Strength } from './resolver';

interface ClockState {
  level: 0 | 1;
  half: number;
  nextEdge: number;
}

interface DeviceRuntime {
  comp: Component;
  part: PartDef;
  state: Record<string, any>;
  model: ModelFn | null;
  /** 纯组合门芯片走快速求值路径。 */
  gateSpecs?: GateSpec[];
  /** 引脚 → 网络名缓存，避免每次求值拼 key。 */
  pinNets: Record<string, string>;
}

const DRIVE_0: Driver = { level: 0, strength: 'strong' };
const DRIVE_1: Driver = { level: 1, strength: 'strong' };
const DRIVE_Z: Driver = { level: 'z', strength: 'strong' };

interface EngineSnapshot {
  pinLevels: Record<string, LogicLevel>;
  netLevels: Record<string, LogicLevel>;
  nets: Array<{ name: string; level: LogicLevel }>;
  time: number;
  events: number;
}

interface Stm32Binding {
  componentId: string;
  pinId: string;
  pinKey: string;
  port: 'A' | 'B' | 'C';
  num: number;
  pin: GPIOPin;
  unsubscribe: () => void;
}

interface Stm32Runtime {
  mcu: STM32F1;
  bindings: Stm32Binding[];
  tx: number[];
}

interface Stm32DebugRegisters {
  R0: number;
  R1: number;
  R2: number;
  R3: number;
  R4: number;
  R5: number;
  R6: number;
  R7: number;
  R8: number;
  R9: number;
  R10: number;
  R11: number;
  R12: number;
  SP: number;
  LR: number;
  PC: number;
  xPSR: number;
}

interface Stm32Emu {
  read32(addr: number): number;
  periphRead(addr: number, width?: number): number;
  getRegisters(): Stm32DebugRegisters;
  getInstCount(): number;
  rxPending(): number;
}

const MODEL_BY_TYPE = new Map<string, ModelFn>();
const GATES_BY_TYPE = new Map<string, GateSpec[]>();
for (const spec of DIGITAL_CHIPS) {
  MODEL_BY_TYPE.set(spec.type, createModel(spec.model));
  if (spec.model.kind === 'gates' && spec.model.gates.length > 0) {
    GATES_BY_TYPE.set(spec.type, spec.model.gates);
  }
}
// 画布上的简易逻辑门符号（引脚 A/B/Y），与 74LS 系列共用同一套门模型。
const SIMPLE_GATES: Record<string, GateOp> = {
  AND2: 'and',
  OR2: 'or',
  NOT: 'not',
  NAND2: 'nand',
  XOR2: 'xor',
  XNOR2: 'xnor',
};
for (const [type, op] of Object.entries(SIMPLE_GATES)) {
  const gates: GateSpec[] = [{ op, inputs: op === 'not' ? ['A'] : ['A', 'B'], output: 'Y' }];
  MODEL_BY_TYPE.set(type, createModel({ kind: 'gates', gates }));
  GATES_BY_TYPE.set(type, gates);
}

const MAX_SETTLE_PASSES = 80;
const MAX_EVENTS_PER_TICK = 20000;
/** 单帧内最多为 MCU 端口变化结算的次数，超出后合并到帧末结算。 */
const MAX_MCU_SETTLES = 128;
const MAX_WARNINGS = 32;
/** 频率测量窗口（秒）：只统计最近的边沿，换频后迅速收敛。 */
const FREQ_WINDOW = 0.4;

const key = (componentId: string, pinId: string) => `${componentId}:${pinId}`;

const TTL = (level: LogicLevel | undefined): 0 | 1 => (level === 0 ? 0 : 1);

const SOURCE_TYPES = new Set(['VCC', 'GND', 'CLOCK', 'LOGIC_SWITCH', 'BUTTON', 'SWITCH']);

export class DigitalEngine {
  private doc: CircuitDoc;
  private netlist: NetlistResult;
  private devices = new Map<string, DeviceRuntime>();
  private clocks = new Map<string, ClockState>();
  private mcus = new Map<string, Mcs51>();
  private stm32ComponentId: string | null = null;
  private stm32Runtime: Stm32Runtime | null = null;
  private stm32Out = new Map<string, LogicLevel>();
  private stm32Ready = false;
  private stm32Error: string | null = null;
  private stm32InitToken = 0;
  private stm32ReadyPromise: Promise<void> = Promise.resolve();
  private pinNetName = new Map<string, string>();
  private netComponents = new Map<string, Set<string>>();
  private drives = new Map<string, Driver>();
  private compDrives = new Map<string, Set<string>>();
  private netLevels = new Map<string, LogicLevel>();
  private netEdges = new Map<string, number[]>();
  private pinLevels: Record<string, LogicLevel> = {};
  private pinLevelsDirty = true;
  private dirty = new Set<string>();
  private time = 0;
  private events = 0;
  private warnings: string[] = [];

  constructor(doc: CircuitDoc) {
    this.doc = doc;
    this.netlist = buildNetlist(doc, getPart);
    for (const net of this.netlist.nets) {
      const comps = new Set<string>();
      for (const pin of net.pins) {
        this.pinNetName.set(key(pin.componentId, pin.pinId), net.name);
        comps.add(pin.componentId);
      }
      this.netComponents.set(net.name, comps);
    }
    for (const comp of doc.components) {
      const part = getPart(comp.type);
      if (!part) continue;
      const pinNets: Record<string, string> = {};
      for (const pin of part.pins) {
        const net = this.pinNetName.get(key(comp.id, pin.id));
        if (net) pinNets[pin.id] = net;
      }
      this.devices.set(comp.id, {
        comp,
        part,
        state: {},
        model: MODEL_BY_TYPE.get(comp.type) ?? createPeripheralModel(comp.type),
        gateSpecs: GATES_BY_TYPE.get(comp.type),
        pinNets,
      });
      if (comp.type === 'CLOCK') {
        const freq = Math.max(0.01, Number(comp.params.freq ?? 1));
        const half = 0.5 / freq;
        this.clocks.set(comp.id, { level: 0, half, nextEdge: half });
      }
      if (comp.type === 'MCU51') {
        this.mcus.set(comp.id, new Mcs51(doc.firmware?.hex ?? null));
      }
      if (comp.type === 'STM32') this.stm32ComponentId = comp.id;
    }
    this.setupNe555Clocks();
    this.primeSources();
    this.markAllDirty();
    this.settle();
    this.events = 0;
    if (this.stm32ComponentId) this.stm32ReadyPromise = this.initStm32();
  }

  /** 等待 STM32F1 WASM 内核完成加载（测试/调试使用）。 */
  whenStm32Ready(): Promise<void> {
    return this.stm32ReadyPromise;
  }

  private async initStm32(): Promise<void> {
    const componentId = this.stm32ComponentId;
    if (!componentId) return;
    const token = ++this.stm32InitToken;
    this.stm32Ready = false;
    this.stm32Error = null;
    this.stm32Out.clear();
    const hex = this.doc.firmware?.hex ?? '';
    if (!hex.trim()) {
      this.stm32Error = '未烧录固件';
      return;
    }
    try {
      const { STM32F1 } = await import('stm32f1-emu');
      if (token !== this.stm32InitToken) return;
      const mcu = await STM32F1.fromHex(hex, { chip: 'stm32f103c8' });
      if (token !== this.stm32InitToken) {
        mcu.close();
        return;
      }
      const rt: Stm32Runtime = { mcu, bindings: [], tx: [] };
      const component = this.devices.get(componentId);
      if (component) {
        for (const partPin of component.part.pins) {
          const match = /^P([ABC])(\d+)$/.exec(partPin.id);
          if (!match) continue;
          const port = match[1] as 'A' | 'B' | 'C';
          const num = Number(match[2]);
          const gpioPin = mcu.gpio.pin(port, num);
          const pinKey = key(componentId, partPin.id);
          const unsubscribe = gpioPin.on('change', (high) => {
            this.stm32Out.set(pinKey, high ? 1 : 0);
          });
          rt.bindings.push({
            componentId,
            pinId: partPin.id,
            pinKey,
            port,
            num,
            pin: gpioPin,
            unsubscribe,
          });
        }
      }
      mcu.usart1.onData = (byte) => {
        rt.tx.push(byte & 0xff);
      };
      this.stm32Runtime = rt;
      this.stm32Ready = true;
      this.applyStm32Outputs();
      this.dirty.add(componentId);
      this.settle();
      this.pinLevelsDirty = true;
    } catch (error) {
      this.stm32Error = error instanceof Error ? error.message : String(error);
      this.stm32Ready = false;
    }
  }

  /** 重新加载固件/复位 STM32 内核。 */
  private reloadStm32(): void {
    this.stm32Ready = false;
    this.stm32Out.clear();
    this.stm32Error = null;
    const old = this.stm32Runtime;
    this.stm32Runtime = null;
    if (old) {
      for (const binding of old.bindings) binding.unsubscribe();
      old.mcu.close();
    }
    if (this.stm32ComponentId) this.stm32ReadyPromise = this.initStm32();
  }

  private stm32PinIsOutput(binding: Stm32Binding): boolean {
    if (!this.stm32Runtime) return false;
    const base = binding.port === 'A' ? 0x40010800 : binding.port === 'B' ? 0x40010c00 : 0x40011000;
    try {
      const emu = (this.stm32Runtime.mcu as unknown as { _emu: Stm32Emu })._emu;
      const cr = emu.periphRead(base + (binding.num < 8 ? 0 : 4), 4) >>> 0;
      return ((cr >> ((binding.num % 8) * 4)) & 0x03) !== 0;
    } catch {
      return false;
    }
  }

  private applyStm32Outputs(): void {
    const rt = this.stm32Runtime;
    if (!rt) return;
    for (const binding of rt.bindings) {
      const level: LogicLevel = this.stm32PinIsOutput(binding) ? (binding.pin.read() ? 1 : 0) : 'z';
      this.stm32Out.set(binding.pinKey, level);
    }
    if (this.stm32ComponentId) this.dirty.add(this.stm32ComponentId);
  }

  private feedStm32Inputs(): void {
    const rt = this.stm32Runtime;
    const componentId = this.stm32ComponentId;
    if (!rt || !componentId) return;
    for (const binding of rt.bindings) {
      // 输出引脚由 MCU 自己驱动，不能再用外部输入覆盖其电平。
      if (this.stm32PinIsOutput(binding)) continue;
      // 只有外部强驱动（按键/门电路）才注入输入；悬空网络保持内部上下拉。
      const external = this.levelExcluding(componentId, binding.pinId);
      if (external === 'z' || external === 'x') continue;
      binding.pin.setInput(external === 1);
    }
  }

  /** NE555 无稳态：VCC—R1—DIS—R2—THR/TRIG—C—GND，输出方波。 */
  private setupNe555Clocks(): void {
    const vccNets = new Set<string>(['VCC', '3V3']);
    const gndNets = new Set<string>(['GND']);
    for (const comp of this.doc.components) {
      if (comp.type !== 'VCC' && comp.type !== 'GND') continue;
      const net = this.pinNetName.get(key(comp.id, '1'));
      if (!net) continue;
      (comp.type === 'VCC' ? vccNets : gndNets).add(net);
    }
    for (const comp of this.doc.components) {
      if (comp.type !== 'NE555') continue;
      const netOf = (pin: string) => this.pinNetName.get(key(comp.id, pin));
      const dis = netOf('DIS');
      const thr = netOf('THR');
      const trig = netOf('TRIG');
      if (!dis || !thr) continue;
      let r1 = 0;
      let r2 = 0;
      let c = 0;
      for (const rc of this.doc.components) {
        const p1 = this.pinNetName.get(key(rc.id, '1'));
        const p2 = this.pinNetName.get(key(rc.id, '2'));
        if (!p1 || !p2) continue;
        if (rc.type === 'RESISTOR') {
          const r = Number(rc.params.resistance ?? 0);
          if (r <= 0) continue;
          if ((vccNets.has(p1) && p2 === dis) || (vccNets.has(p2) && p1 === dis)) r1 = r;
          if ((p1 === dis && (p2 === thr || p2 === trig)) || (p2 === dis && (p1 === thr || p1 === trig))) r2 = r;
        }
        if (rc.type === 'CAPACITOR' || rc.type === 'ELECTROLYTIC') {
          if (
            ((p1 === thr || p1 === trig) && gndNets.has(p2)) ||
            ((p2 === thr || p2 === trig) && gndNets.has(p1))
          ) {
            c = Math.max(c, Number(rc.params.capacitance ?? 0) * 1e-6);
          }
        }
      }
      if (r1 > 0 && r2 > 0 && c > 0) {
        const freq = Math.min(1_000_000, Math.max(0.01, 1.44 / ((r1 + 2 * r2) * c)));
        const half = 0.5 / freq;
        this.clocks.set(comp.id, { level: 0, half, nextEdge: half });
      }
    }
  }

  reset(): void {
    this.time = 0;
    this.events = 0;
    this.warnings = [];
    this.pinLevelsDirty = true;
    this.drives.clear();
    this.compDrives.clear();
    this.netLevels.clear();
    this.netEdges.clear();
    for (const rt of this.devices.values()) rt.state = {};
    for (const [id, clock] of this.clocks) {
      void id;
      clock.level = 0;
      clock.nextEdge = clock.half;
    }
    for (const mcu of this.mcus.values()) mcu.reset();
    this.primeSources();
    this.markAllDirty();
    this.settle();
    this.events = 0;
    if (this.stm32ComponentId) this.reloadStm32();
  }

  /** 先让电源/时钟/开关建立网络电平，避免时序器件首次评估时把 Z 当成高电平。 */
  private primeSources(): void {
    for (const [id, rt] of this.devices) {
      if (SOURCE_TYPES.has(rt.comp.type)) this.evaluate(id);
    }
    this.syncNets();
  }

  tick(dt: number): void {
    if (dt <= 0) return;
    const target = this.time + dt;
    this.markAllDirty();
    this.settle();

    let guard = 0;
    while (this.time < target - 1e-12) {
      const next = this.nextClockEdge(target);
      if (next === null) {
        this.time = target;
        break;
      }
      this.time = Math.max(this.time, next);
      let toggled = false;
      for (const [id, clock] of this.clocks) {
        if (clock.nextEdge <= this.time + 1e-12) {
          clock.level = clock.level ? 0 : 1;
          clock.nextEdge += clock.half;
          // 只重算翻转的时钟，其余器件由网络变化在 delta 循环里被唤醒。
          this.dirty.add(id);
          toggled = true;
        }
      }
      if (!toggled) break;
      this.settle();
      guard += 1;
      if (guard > MAX_EVENTS_PER_TICK) {
        this.warn('时钟事件超出单帧预算，已跳到目标时刻（可能存在高频振荡）');
        this.time = target;
        break;
      }
    }
    this.time = target;

    // MCS-51：12 MHz 下 1 机器周期 = 1 µs；按本帧仿真时间推进 CPU。
    if (this.mcus.size > 0 && this.doc.firmware?.hex) {
      const cycles = Math.min(200_000, Math.floor(dt / 1e-6));
      if (cycles > 0) {
        for (const [id, mcu] of this.mcus) {
          const portBits = (prefix: string): number => {
            let mask = 0;
            for (let i = 0; i < 8; i += 1) {
              // 板卡未引出的引脚没有网络，levelOf 返回 Z，按准双向口上拉读作 1。
              const level = this.levelOf(id, `${prefix}.${i}`);
              if (level === 0) mask &= ~(1 << i);
              else mask |= 1 << i;
            }
            return mask;
          };
          const samplePins = (): void => {
            mcu.setPortPins(0, portBits('P0'));
            mcu.setPortPins(1, portBits('P1'));
            mcu.setPortPins(2, portBits('P2'));
            mcu.setPortPins(3, portBits('P3'));
          };
          let settles = 0;
          samplePins();
          // 端口锁存每变化一次就结算一次，片外逻辑才能看到帧内的脉冲；超出预算后合并到帧末。
          mcu.run(cycles, () => {
            if (settles >= MAX_MCU_SETTLES) return;
            settles += 1;
            this.dirty.add(id);
            this.settle();
            samplePins();
          });
          this.dirty.add(id);
          this.settle();
        }
      }
    }

    // STM32F103：按 72 MHz 指令预算推进 WASM 内核，再把 GPIO 输出同步回数字网络。
    if (this.stm32Runtime && this.stm32Ready && this.doc.firmware?.hex && this.stm32ComponentId) {
      const instructions = Math.min(4_000_000, Math.max(1, Math.round(dt * 72_000_000)));
      this.feedStm32Inputs();
      try {
        this.stm32Runtime.mcu.execute(instructions);
        this.applyStm32Outputs();
        this.dirty.add(this.stm32ComponentId);
        this.settle();
      } catch (error) {
        this.stm32Error = error instanceof Error ? error.message : String(error);
        this.stm32Ready = false;
        this.warn(`STM32 内核执行异常：${this.stm32Error}`);
      }
    }
    this.pinLevelsDirty = true;
  }

  private nextClockEdge(target: number): number | null {
    let next: number | null = null;
    for (const clock of this.clocks.values()) {
      if (clock.nextEdge <= target + 1e-12 && (next === null || clock.nextEdge < next)) {
        next = clock.nextEdge;
      }
    }
    return next;
  }

  private markAllDirty(): void {
    for (const id of this.devices.keys()) this.dirty.add(id);
  }

  private settle(): void {
    let pass = 0;
    while (this.dirty.size > 0 && pass < MAX_SETTLE_PASSES) {
      const batch = [...this.dirty];
      this.dirty.clear();
      for (const id of batch) this.evaluate(id);
      const changed = this.syncNets();
      if (changed.length > 0) {
        for (const net of changed) {
          for (const compId of this.netComponents.get(net) ?? []) this.dirty.add(compId);
        }
      }
      pass += 1;
    }
    if (this.dirty.size > 0) {
      this.warn('组合逻辑在 80 轮 delta 循环内未收敛，可能存在反馈振荡');
      this.dirty.clear();
    }
  }

  private evaluate(componentId: string): void {
    const rt = this.devices.get(componentId);
    if (!rt) return;

    // 纯组合门快速路径：直接查表求值，避免每次求值创建闭包与数组。
    if (rt.gateSpecs) {
      for (const gate of rt.gateSpecs) {
        let ones = 0;
        let count = 0;
        let first = 0;
        for (const pin of gate.inputs) {
          const net = rt.pinNets[pin];
          const level = net ? this.netLevels.get(net) ?? 'z' : 'z';
          const value = level === 0 ? 0 : 1;
          if (value === 1) ones += 1;
          first = value;
          count += 1;
        }
        let out: 0 | 1;
        switch (gate.op) {
          case 'and':
            out = ones === count ? 1 : 0;
            break;
          case 'nand':
            out = ones === count ? 0 : 1;
            break;
          case 'or':
            out = ones > 0 ? 1 : 0;
            break;
          case 'nor':
            out = ones > 0 ? 0 : 1;
            break;
          case 'xor':
            out = ones % 2 === 1 ? 1 : 0;
            break;
          case 'xnor':
            out = ones % 2 === 1 ? 0 : 1;
            break;
          case 'not':
            out = first === 1 ? 0 : 1;
            break;
          default:
            out = first === 1 ? 1 : 0;
        }
        const pinKey = key(componentId, gate.output);
        this.drives.set(pinKey, out === 0 ? DRIVE_0 : gate.oc ? DRIVE_Z : DRIVE_1);
      }
      return;
    }

    const previous = this.compDrives.get(componentId);
    const driven = previous ?? new Set<string>();
    if (previous) {
      for (const pinKey of previous) this.drives.delete(pinKey);
      previous.clear();
    } else {
      this.compDrives.set(componentId, driven);
    }

    const drive = (pinId: string, level: LogicLevel, strength: Strength = 'strong') => {
      const pinKey = key(componentId, pinId);
      this.drives.set(pinKey, { level, strength });
      driven.add(pinKey);
    };

    switch (rt.comp.type) {
      case 'VCC':
        drive('1', 1);
        return;
      case 'GND':
        drive('1', 0);
        return;
      case 'CLOCK': {
        const clock = this.clocks.get(componentId);
        if (clock) drive('OUT', clock.level);
        return;
      }
      case 'NE555': {
        const clock = this.clocks.get(componentId);
        if (clock) drive('OUT', clock.level);
        return;
      }
      case 'LOGIC_SWITCH':
        drive('OUT', rt.comp.state?.closed ? 1 : 0);
        return;
      case 'BUTTON':
        drive('OUT', rt.comp.state?.pressed ? 0 : 1);
        return;
      case 'BUTTON_NC':
        drive('OUT', rt.comp.state?.pressed ? 1 : 0);
        return;
      case 'DIP_SWITCH': {
        const bits = Array.isArray(rt.comp.state?.bits) ? (rt.comp.state.bits as boolean[]) : [];
        for (let i = 0; i < 8; i += 1) drive(`OUT${i + 1}`, bits[i] ? 1 : 0);
        return;
      }
      case 'RELAY_DIGITAL': {
        const on = TTL(this.levelOf(componentId, 'IN')) === 1;
        const com = this.levelExcluding(componentId, 'COM');
        if (on) {
          drive('NC', 'z');
          if (com !== 'z') drive('NO', com);
        } else {
          drive('NO', 'z');
          if (com !== 'z') drive('NC', com);
        }
        return;
      }
      case 'SWITCH': {
        // 断开时两侧悬空；闭合时按对侧电平短接，两侧电平冲突时由仲裁器给出 X。
        if (!rt.comp.state?.closed) {
          drive('1', 'z');
          drive('2', 'z');
          return;
        }
        const a = this.levelExcluding(componentId, '1');
        const b = this.levelExcluding(componentId, '2');
        if (a !== 'z') drive('2', a);
        if (b !== 'z') drive('1', b);
        return;
      }
      case 'BUZZER':
        rt.state.sounding = TTL(this.levelOf(componentId, 'IN')) === 1;
        return;
      case 'SERVO': {
        // 0.5–2.5 ms 高电平对应 0–180°，周期约 20 ms；忽略毛刺与超长脉冲。
        const st = rt.state;
        const sig = this.levelOf(componentId, 'SIG') === 1;
        const prev = st.prev as boolean | undefined;
        if (prev === false && sig) st.rise = this.time;
        if (prev === true && !sig && typeof st.rise === 'number') {
          const high = this.time - st.rise;
          if (high >= 3e-4 && high <= 3e-3) {
            st.angle = Math.min(180, Math.max(0, ((high - 5e-4) / 2e-3) * 180));
          }
        }
        st.prev = sig;
        return;
      }
      case 'SEVENSEG4': {
        // 共阴动态扫描：段码高有效，DIG1–DIG4 低有效；锁存每位最后写入的段码。
        const st = rt.state;
        if (!st.digits) st.digits = [0, 0, 0, 0];
        let mask = 0;
        ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].forEach((pinId, i) => {
          if (this.levelOf(componentId, pinId) === 1) mask |= 1 << i;
        });
        for (let i = 0; i < 4; i += 1) {
          if (this.levelOf(componentId, `DIG${i + 1}`) === 0) st.digits[i] = mask;
        }
        return;
      }
      case 'PROBE':
        rt.state.level = this.levelOf(componentId, 'IN');
        return;
      case 'RESISTOR': {
        // 数字域把限流/上拉电阻近似为单向弱连接：一侧有驱动、另一侧悬空时传递电平。
        const a = this.levelExcluding(componentId, '1');
        const b = this.levelExcluding(componentId, '2');
        if (a !== 'z' && b === 'z') drive('2', a, 'weak');
        if (b !== 'z' && a === 'z') drive('1', b, 'weak');
        return;
      }
      case 'MCU51': {
        const mcu = this.mcus.get(componentId);
        if (!mcu) return;
        // P0 开漏：锁存 1 释放为高阻，锁存 0 强下拉。
        // P1–P3 准双向：锁存 1 为弱上拉（约 50 kΩ），锁存 0 为强下拉。
        for (let port = 0; port < 4; port += 1) {
          const latch = mcu.portLatch(port);
          for (let i = 0; i < 8; i += 1) {
            const bit = (latch >> i) & 1;
            if (port === 0) drive(`P0.${i}`, bit === 1 ? 'z' : 0);
            else drive(`P${port}.${i}`, bit === 1 ? 1 : 0, bit === 1 ? 'weak' : 'strong');
          }
        }
        return;
      }
      case 'STM32': {
        const rt = this.stm32Runtime;
        if (!rt) return;
        for (const binding of rt.bindings) {
          const level = this.stm32Out.get(binding.pinKey);
          if (level === 0 || level === 1) drive(binding.pinId, level, 'strong');
        }
        return;
      }
      default:
        break;
    }

    if (!rt.model) return;
    rt.model({
      input: (pinId) => this.levelOf(componentId, pinId),
      drive,
      state: rt.state,
      compState: { ...rt.comp.params, ...(rt.comp.state ?? {}) },
    });
  }

  private levelOf(componentId: string, pinId: string): LogicLevel {
    const netName = this.pinNetName.get(key(componentId, pinId));
    return netName ? this.netLevels.get(netName) ?? 'z' : 'z';
  }

  /** 排除该器件自身驱动后的网络电平，用于电阻等无源器件的双向传递。 */
  private levelExcluding(componentId: string, pinId: string): LogicLevel {
    const netName = this.pinNetName.get(key(componentId, pinId));
    if (!netName) return 'z';
    const drivers: Driver[] = [];
    if (netName === 'VCC' || netName === '3V3') drivers.push({ level: 1, strength: 'strong' });
    if (netName === 'GND') drivers.push({ level: 0, strength: 'strong' });
    for (const [pinKey, driver] of this.drives) {
      if (pinKey.startsWith(`${componentId}:`)) continue;
      if (this.pinNetName.get(pinKey) === netName) drivers.push(driver);
    }
    return resolveDrivers(drivers);
  }

  private syncNets(): string[] {
    const changed: string[] = [];
    for (const net of this.netlist.nets) {
      const drivers: Driver[] = [];
      if (net.name === 'VCC' || net.name === '3V3') drivers.push({ level: 1, strength: 'strong' });
      if (net.name === 'GND') drivers.push({ level: 0, strength: 'strong' });
      for (const pin of net.pins) {
        const driver = this.drives.get(key(pin.componentId, pin.pinId));
        if (driver) drivers.push(driver);
      }
      const level = resolveDrivers(drivers);
      if (this.netLevels.get(net.name) !== level) {
        this.netLevels.set(net.name, level);
        this.pinLevelsDirty = true;
        this.events += 1;
        changed.push(net.name);
        const edges = this.netEdges.get(net.name) ?? [];
        const lastEdge = edges[edges.length - 1];
        if (lastEdge === undefined || this.time - lastEdge > 1e-12) edges.push(this.time);
        if (edges.length > 4096) edges.splice(0, edges.length - 4096);
        this.netEdges.set(net.name, edges);
      }
    }
    return changed;
  }

  private buildPinLevels(): void {
    const pinLevels: Record<string, LogicLevel> = {};
    for (const [pinKey, netName] of this.pinNetName) {
      pinLevels[pinKey] = this.netLevels.get(netName) ?? 'z';
    }
    for (const [componentId, rt] of this.devices) {
      for (const pin of rt.part.pins) {
        const pinKey = key(componentId, pin.id);
        if (pinKey in pinLevels) continue;
        // 未接线的输出引脚也要显示模型驱动电平（便于检查器/测试读取）。
        pinLevels[pinKey] = this.drives.get(pinKey)?.level ?? 'z';
      }
    }
    this.pinLevels = pinLevels;
  }

  snapshot(): EngineSnapshot {
    if (this.pinLevelsDirty) {
      this.buildPinLevels();
      this.pinLevelsDirty = false;
    }
    const nets = this.netlist.nets.map((n) => ({
      name: n.name,
      level: this.netLevels.get(n.name) ?? ('z' as LogicLevel),
    }));
    const netLevels: Record<string, LogicLevel> = {};
    for (const n of nets) netLevels[n.name] = n.level;
    return {
      pinLevels: this.pinLevels,
      netLevels,
      nets,
      time: this.time,
      events: this.events,
    };
  }

  signalNets(max = 8): string[] {
    const candidates = this.netlist.nets.filter((n) => !n.isPower).map((n) => n.name);
    const signal = candidates.filter((name) => (this.netLevels.get(name) ?? 'z') !== 'z');
    return (signal.length > 0 ? signal : candidates).slice(0, max);
  }

  netLevelByName(name: string): LogicLevel {
    return this.netLevels.get(name) ?? 'z';
  }

  /** 指定网络最近一段时间的方波频率（Hz），信号停止翻转后返回 0。 */
  netFrequencyByName(name: string): number {
    const edges = this.netEdges.get(name);
    if (!edges || edges.length < 3) return 0;
    const last = edges[edges.length - 1];
    // 只用最近 0.4 s 的边沿：换音/换频时旧边沿不会长期拉偏测量值。
    const cutoff = this.time - FREQ_WINDOW;
    let start = 0;
    while (start < edges.length - 1 && edges[start] < cutoff) start += 1;
    // 低频信号在窗口内不足 3 个边沿时，回退到最近 3 个边沿保证仍能测出周期。
    if (edges.length - start < 3) start = Math.max(0, edges.length - 3);
    const count = edges.length - start;
    if (count < 3) return 0;
    const span = last - edges[start];
    if (span <= 0) return 0;
    const hz = (count - 1) / (span * 2);
    if (this.time - last > Math.max(0.2, 4 / hz)) return 0;
    return hz;
  }

  /** 指定引脚所连网络最近 2 秒的方波频率（Hz）。 */
  netFrequencyAt(componentId: string, pinId: string): number {
    const net = this.pinNetName.get(key(componentId, pinId));
    return net ? this.netFrequencyByName(net) : 0;
  }

  getWarnings(): string[] {
    return [...this.warnings];
  }

  private warn(message: string): void {
    if (this.warnings.length >= MAX_WARNINGS) this.warnings.shift();
    this.warnings.push(message);
  }

  mcuSnapshot(): { componentId: string; state: Mcs51Snapshot } | null {
    for (const [id, mcu] of this.mcus) {
      return { componentId: id, state: mcu.snapshot() };
    }
    return null;
  }

  primaryMcuId(): string | null {
    const first = this.mcus.keys().next();
    if (!first.done) return first.value;
    return this.stm32ComponentId;
  }

  stm32Snapshot(): Stm32View | null {
    const componentId = this.stm32ComponentId;
    if (!componentId) return null;
    const base: Stm32View = {
      componentId,
      ready: false,
      pc: 0,
      sp: 0,
      lr: 0,
      xpsr: 0,
      regs: {} as Record<string, number>,
      instCount: 0,
      gpio: {} as Record<string, 0 | 1>,
      uartRxPending: 0,
    };
    if (this.stm32Error) base.error = this.stm32Error;
    const rt = this.stm32Runtime;
    if (!rt || !this.stm32Ready) return base;
    try {
      const emu = (rt.mcu as unknown as { _emu: Stm32Emu })._emu;
      const r = emu.getRegisters();
      const gpio: Record<string, 0 | 1> = {};
      for (const binding of rt.bindings) {
        gpio[binding.pinId] = binding.pin.read() ? 1 : 0;
      }
      const view: Stm32View = {
        ...base,
        ready: true,
        pc: r.PC >>> 0,
        sp: r.SP >>> 0,
        lr: r.LR >>> 0,
        xpsr: r.xPSR >>> 0,
        regs: {
          R0: r.R0,
          R1: r.R1,
          R2: r.R2,
          R3: r.R3,
          R4: r.R4,
          R5: r.R5,
          R6: r.R6,
          R7: r.R7,
          R8: r.R8,
          R9: r.R9,
          R10: r.R10,
          R11: r.R11,
          R12: r.R12,
        },
        instCount: emu.getInstCount(),
        gpio,
        uartRxPending: emu.rxPending(),
      };
      // SysTick 是调试可观测项，读取失败不应影响整份寄存器快照。
      try {
        view.systick = {
          ctrl: emu.periphRead(0xe000e010, 4) >>> 0,
          load: emu.periphRead(0xe000e014, 4) >>> 0,
          val: emu.periphRead(0xe000e018, 4) >>> 0,
          calib: emu.periphRead(0xe000e01c, 4) >>> 0,
        };
      } catch {
        // 忽略：部分内核版本未实现系统控制块读取。
      }
      return view;
    } catch {
      return base;
    }
  }

  /** 关闭 STM32 WASM 实例（切换工程/卸载引擎时调用）。 */
  dispose(): void {
    this.stm32InitToken += 1;
    const rt = this.stm32Runtime;
    this.stm32Runtime = null;
    this.stm32Ready = false;
    if (rt) {
      for (const binding of rt.bindings) binding.unsubscribe();
      rt.mcu.close();
    }
  }

  /** LCD 文本、键盘按键等外设可观测状态，供画布与检查器渲染。 */
  peripherals(): Record<string, PeripheralView> {
    const out: Record<string, PeripheralView> = {};
    for (const [id, rt] of this.devices) {
      if (rt.comp.type === 'LCD1602') {
        out[id] = { lcd: lcdView(rt.state) };
      } else if (rt.comp.type === 'MATRIX_KEYPAD') {
        const keys = Array.isArray(rt.comp.state?.keys) ? (rt.comp.state?.keys as number[]) : [];
        out[id] = { keypad: { keys } };
      } else if (rt.comp.type === 'SERVO') {
        out[id] = { servo: { angle: Number(rt.state.angle ?? 0) } };
      } else if (rt.comp.type === 'SEVENSEG4') {
        const digits = Array.isArray(rt.state.digits) ? (rt.state.digits as number[]) : [];
        out[id] = { sevenseg4: { digits: [0, 1, 2, 3].map((i) => Number(digits[i] ?? 0)) } };
      }
    }
    return out;
  }

  takeSerial(): number[] {
    const out: number[] = [];
    for (const mcu of this.mcus.values()) out.push(...mcu.takeTxBytes());
    if (this.stm32Runtime?.tx.length) {
      out.push(...this.stm32Runtime.tx);
      this.stm32Runtime.tx = [];
    }
    return out;
  }

  receiveSerial(componentId: string, byte: number): void {
    const mcu = this.mcus.get(componentId);
    if (mcu) {
      mcu.receiveByte(byte);
      return;
    }
    if (componentId === this.stm32ComponentId && this.stm32Runtime && this.stm32Ready) {
      this.stm32Runtime.mcu.usart1.send([byte & 0xff]);
    }
  }

  /** 运行中切换开关/按键，无需重建引擎。 */
  setControls(components: Component[]): void {
    for (const comp of components) {
      const rt = this.devices.get(comp.id);
      if (!rt) continue;
      rt.comp = { ...rt.comp, state: comp.state };
      this.dirty.add(comp.id);
    }
    this.settle();
    this.pinLevelsDirty = true;
  }
}
