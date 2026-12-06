import { SimEngine } from 'brownout';
import type { CircuitDoc } from '../../model/types';
import { buildNetlist } from '../../lib/netlist';
import { getPart } from '../../parts/registry';

interface DeviceSpec {
  kind: string;
  pins: Record<string, string>;
  /** 部分 brownout 模型按引脚顺序判断极性（电压源 pos 必须在前）。 */
  pinOrder?: string[];
  params: (comp: CircuitDoc['components'][number]) => Record<string, number | string>;
}

const SPECS: Record<string, DeviceSpec> = {
  RESISTOR: {
    kind: 'resistor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({ resistance: Math.max(0.1, Number(c.params.resistance ?? 1000)) }),
  },
  CAPACITOR: {
    kind: 'capacitor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      capacitance: Math.max(1e-12, Number(c.params.capacitance ?? 10) * 1e-6),
      esr: Math.max(0, Number(c.params.esr ?? 0.05)),
      leakageResistance: 1e9,
      style: 'ceramic',
    }),
  },
  ELECTROLYTIC: {
    kind: 'capacitor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      capacitance: Math.max(1e-12, Number(c.params.capacitance ?? 470) * 1e-6),
      esr: Math.max(0, Number(c.params.esr ?? 0.05)),
      leakageResistance: 1e7,
      style: 'electrolytic',
    }),
  },
  INDUCTOR: {
    kind: 'inductor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      inductance: Math.max(1e-9, Number(c.params.inductance ?? 220) * 1e-6),
      dcr: Math.max(0, Number(c.params.dcr ?? 0.05)),
      coreLossResistance: 1e6,
    }),
  },
  NMOS_POWER: {
    kind: 'nmos',
    pins: { D: 'd', G: 'g', S: 's' },
    pinOrder: ['D', 'G', 'S'],
    params: (c) => ({
      vto: Number(c.params.vto ?? 2.5),
      k: Number(c.params.k ?? 8),
      lambda: 0.01,
      bodyDiodeVf: Number(c.params.bodyDiodeVf ?? 0.8),
    }),
  },
  PMOS_POWER: {
    kind: 'pmos',
    pins: { D: 'd', G: 'g', S: 's' },
    pinOrder: ['D', 'G', 'S'],
    params: (c) => ({
      vto: Number(c.params.vto ?? 2.5),
      k: Number(c.params.k ?? 8),
      lambda: 0.01,
      bodyDiodeVf: Number(c.params.bodyDiodeVf ?? 0.8),
    }),
  },
  IGBT: {
    kind: 'nmos',
    pins: { C: 'd', G: 'g', E: 's' },
    pinOrder: ['C', 'G', 'E'],
    params: (c) => ({
      vto: Number(c.params.vto ?? 3),
      k: Number(c.params.k ?? 8),
      lambda: 0.01,
      bodyDiodeVf: Number(c.params.bodyDiodeVf ?? 1.2),
    }),
  },
  SCR: {
    kind: 'scr',
    pins: { A: 'a', K: 'k', G: 'g' },
    pinOrder: ['A', 'K', 'G'],
    params: (c) => ({
      vgt: Number(c.params.vgt ?? 0.8),
      igt: Math.max(1e-6, Number(c.params.igt ?? 5) * 1e-3),
      ih: Math.max(1e-6, Number(c.params.ih ?? 5) * 1e-3),
      vtm: Number(c.params.vtm ?? 1.2),
      ron: Number(c.params.ron ?? 0.1),
    }),
  },
  FAST_DIODE: {
    kind: 'diode',
    pins: { A: 'a', K: 'k' },
    params: (c) => ({ vf: Number(c.params.vf ?? 0.4) }),
  },
  PWM_SRC: {
    kind: 'pulse_source',
    pins: { pos: 'pos', neg: 'neg' },
    pinOrder: ['pos', 'neg'],
    params: (c) => {
      const period = Math.max(1e-9, Number(c.params.period ?? 50) * 1e-6);
      const duty = Math.min(100, Math.max(0, Number(c.params.duty ?? 50))) / 100;
      return {
        v1: Number(c.params.v1 ?? 0),
        v2: Number(c.params.v2 ?? 10),
        td: Math.max(0, Number(c.params.delay ?? 0) * 1e-6),
        tr: Math.max(1e-9, period / 500),
        tf: Math.max(1e-9, period / 500),
        pw: Math.max(1e-9, duty * period),
        per: period,
      };
    },
  },
  AC_SRC: {
    kind: 'signal_gen',
    pins: { pos: 'pos', neg: 'neg' },
    pinOrder: ['pos', 'neg'],
    params: (c) => ({
      waveform: 'sine',
      amplitude: Number(c.params.amplitude ?? 12),
      offset: Number(c.params.offset ?? 0),
      frequency: Math.max(1e-6, Number(c.params.frequency ?? 50)),
      rSource: 0.01,
    }),
  },
  POWER_LOAD: {
    kind: 'inductor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      inductance: Math.max(1e-9, Number(c.params.inductance ?? 1) * 1e-3),
      dcr: Math.max(0.01, Number(c.params.resistance ?? 10)),
      coreLossResistance: 1e6,
    }),
  },
  RC_SNUBBER: {
    kind: 'capacitor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      capacitance: Math.max(1e-15, Number(c.params.capacitance ?? 10) * 1e-9),
      esr: Math.max(0.01, Number(c.params.resistance ?? 10)),
      leakageResistance: 1e9,
      style: 'ceramic',
    }),
  },
  GATE_RES: {
    kind: 'resistor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({ resistance: Math.max(0.1, Number(c.params.resistance ?? 10)) }),
  },
  VSRC: {
    kind: 'voltage_source',
    pins: { pos: 'pos', neg: 'neg' },
    pinOrder: ['pos', 'neg'],
    params: (c) => ({ voltage: Number(c.params.voltage ?? 12) }),
  },
  LED: {
    kind: 'led',
    pins: { A: 'a', K: 'k' },
    params: (c) => {
      const colors: Record<string, string> = { red: 'red', green: 'green', amber: 'amber', blue: 'blue' };
      const color = colors[String(c.params.color)] ?? 'red';
      return { color, iRated: 0.02 };
    },
  },
  DIODE: {
    kind: 'diode',
    pins: { A: 'a', K: 'k' },
    params: (c) => ({ vf: Number(c.params.vf ?? 0.7) }),
  },
  SWITCH: {
    kind: 'switch',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({ closed: c.state?.closed ? 1 : 0 }),
  },
};

export interface AnalogBuildResult {
  circuit: {
    components: Array<{
      id: string;
      kind: string;
      position: { x: number; y: number };
      rotation: number;
      pins: Array<{ id: string }>;
      params: Record<string, number | string>;
      catalogUid?: string;
    }>;
    wires: Array<{ from_component: string; from_pin: string; to_component: string; to_pin: string }>;
  };
  measurement: { componentId: string; pinId: string; netName: string } | null;
  source: { componentId: string; pinId: string; netName: string } | null;
  supported: string[];
}

export function buildAnalogCircuit(doc: CircuitDoc): AnalogBuildResult {
  const netlist = buildNetlist(doc, getPart);
  const components: AnalogBuildResult['circuit']['components'] = [];
  const pinAlias = new Map<string, string>();
  const supported = new Set<string>();

  for (const comp of doc.components) {
    const spec = SPECS[comp.type];
    const part = getPart(comp.type);
    if (!spec || !part) continue;
    const order = spec.pinOrder ?? part.pins.map((p) => p.id);
    components.push({
      id: comp.id,
      kind: spec.kind,
      position: { x: comp.x, y: comp.y },
      rotation: comp.rot,
      pins: order.map((id) => ({ id: spec.pins[id] ?? id })),
      params: spec.params(comp),
      // 电力电子负载电阻按功率负载处理，不套用 1/4 W 器件失效模型。
      ...(doc.domain === 'power' && comp.type === 'RESISTOR' ? { catalogUid: 'ecs-power-load' } : {}),
    });
    for (const p of part.pins) pinAlias.set(`${comp.id}:${p.id}`, spec.pins[p.id] ?? p.id);
    supported.add(comp.id);
  }

  const wires: AnalogBuildResult['circuit']['wires'] = [];
  for (const net of netlist.nets) {
    const pins = net.pins.filter((p) => supported.has(p.componentId)).map((p) => ({
      componentId: p.componentId,
      pinId: pinAlias.get(`${p.componentId}:${p.pinId}`) ?? p.pinId,
    }));
    for (let i = 1; i < pins.length; i += 1) {
      wires.push({
        from_component: pins[i - 1].componentId,
        from_pin: pins[i - 1].pinId,
        to_component: pins[i].componentId,
        to_pin: pins[i].pinId,
      });
    }
  }

  const pickPin = (netName: string): AnalogBuildResult['measurement'] => {
    const net = netlist.nets.find((n) => n.name === netName);
    if (!net) return null;
    for (const p of net.pins) {
      if (!supported.has(p.componentId)) continue;
      return {
        componentId: p.componentId,
        pinId: pinAlias.get(`${p.componentId}:${p.pinId}`) ?? p.pinId,
        netName,
      };
    }
    return null;
  };
  const probe = (names: string[]): AnalogBuildResult['measurement'] => {
    for (const name of names) {
      const hit = pickPin(name);
      if (hit) return hit;
    }
    return null;
  };

  return {
    circuit: { components, wires },
    measurement: probe(['VOUT', 'OUT', 'CH1']),
    source: probe(['VIN', 'VOUT_B', 'CH2', 'IN']),
    supported: [...supported],
  };
}

const DEFAULT_STEP = 2e-5;
const DEFAULT_WINDOW = 0.1;
const DEFAULT_FRAME_STEPS = 1200;

export interface AnalogConfig {
  step: number;
  window: number;
  frameSteps: number;
  sampleInterval: number;
}

export class AnalogEngine {
  private engine = new SimEngine();
  private build: AnalogBuildResult;
  private measureNet: string | null = null;
  private sourceNet: string | null = null;
  private measureName: string;
  private sourceName: string;
  private time = 0;
  private vmax = 1;
  private pendingCh1: number[] = [];
  private pendingCh2: number[] = [];
  private nextSampleAt = 0;
  readonly config: AnalogConfig;

  constructor(doc: CircuitDoc) {
    const fallbackStep = doc.domain === 'power' ? 2e-6 : DEFAULT_STEP;
    const fallbackWindow = doc.domain === 'power' ? 4e-3 : DEFAULT_WINDOW;
    const fallbackFrames = doc.domain === 'power' ? 2000 : DEFAULT_FRAME_STEPS;
    const step = Math.max(1e-7, doc.sim?.step ?? fallbackStep);
    const window = Math.max(step * 8, doc.sim?.window ?? fallbackWindow);
    this.config = {
      step,
      window,
      frameSteps: Math.max(1, Math.min(6000, doc.sim?.frameSteps ?? fallbackFrames)),
      sampleInterval: Math.max(step, window / 240),
    };

    this.build = buildAnalogCircuit(doc);
    this.measureName = this.build.measurement?.netName ?? 'VOUT';
    this.sourceName = this.build.source?.netName ?? 'VIN';
    this.engine.setIntegrationMethod('trap');
    this.engine.load(this.build.circuit);
    if (this.build.measurement) {
      this.measureNet =
        this.engine.getNetIdForPin(this.build.measurement.componentId, this.build.measurement.pinId) ?? null;
    }
    if (this.build.source) {
      this.sourceNet =
        this.engine.getNetIdForPin(this.build.source.componentId, this.build.source.pinId) ?? null;
    }
    this.sampleVoltages();
  }

  reset(): void {
    this.engine.coldLoad(this.build.circuit);
    this.time = 0;
    this.vmax = 1;
    this.nextSampleAt = 0;
    this.pendingCh1 = [];
    this.pendingCh2 = [];
    this.sampleVoltages();
  }

  /** 按固定步长推进 n 步，并按示波器时间窗抽取采样点。 */
  tickSteps(count: number): void {
    const h = this.config.step;
    for (let i = 0; i < count; i += 1) {
      this.engine.step(h);
      this.time += h;
      if (this.time + 1e-15 >= this.nextSampleAt) {
        this.nextSampleAt += this.config.sampleInterval;
        const { vout, vin } = this.sampleVoltages();
        this.pendingCh1.push(vout);
        this.pendingCh2.push(vin);
      }
    }
  }

  tick(dtSeconds: number): void {
    const total = Math.max(0, Math.min(0.5, dtSeconds));
    const steps = Math.max(1, Math.min(6000, Math.ceil(total / this.config.step)));
    this.tickSteps(steps);
  }

  /** 取走自上次调用以来的示波器采样点。 */
  takeSamples(): { ch1: number[]; ch2: number[] } {
    const ch1 = this.pendingCh1;
    const ch2 = this.pendingCh2;
    this.pendingCh1 = [];
    this.pendingCh2 = [];
    return { ch1, ch2 };
  }

  voltage(netId: string | null): number {
    if (!netId) return 0;
    const v = this.engine.netV[netId];
    return Number.isFinite(v) ? v : 0;
  }

  sampleVoltages(): { vout: number; vin: number } {
    const vout = this.voltage(this.measureNet);
    const vin = this.voltage(this.sourceNet);
    this.vmax = Math.max(this.vmax, Math.abs(vout), Math.abs(vin), 1);
    return { vout, vin };
  }

  get elapsed(): number {
    return this.time;
  }

  get maxVoltage(): number {
    return this.vmax;
  }

  get label1(): string {
    return this.measureName === 'VOUT' ? 'CH1 VOUT' : `CH1 ${this.measureName}`;
  }

  get label2(): string {
    return this.sourceName === 'VIN' ? 'CH2 VIN' : `CH2 ${this.sourceName}`;
  }

  get measureVoltage(): number {
    return this.voltage(this.measureNet);
  }

  get sourceVoltage(): number {
    return this.voltage(this.sourceNet);
  }

  failures(): string[] {
    return Object.values(this.engine.getFailures())
      .map((f) => f.message)
      .slice(0, 3);
  }
}
