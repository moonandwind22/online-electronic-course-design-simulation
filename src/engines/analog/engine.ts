import { SimEngine } from 'brownout';
import type { CircuitDoc } from '../../model/types';
import { buildNetlist } from '../../lib/netlist';
import { getPart } from '../../parts/registry';

interface DeviceSpec {
  kind: string;
  catalogUid?: string;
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
  TRANSFORMER: {
    kind: 'coupled_inductor',
    pins: { P1: 'a1', P2: 'b1', S1: 'a2', S2: 'b2' },
    pinOrder: ['P1', 'P2', 'S1', 'S2'],
    params: (c) => {
      const l1 = Math.max(1e-6, Number(c.params.primary ?? 100) * 1e-3);
      const ratio = Math.max(0.01, Number(c.params.ratio ?? 0.5));
      return {
        l1,
        l2: l1 * ratio * ratio,
        k: Math.min(0.999, Math.max(0.1, Number(c.params.coupling ?? 0.98))),
        dcr1: 0.5,
        dcr2: 0.5,
      };
    },
  },
  IDEAL_SWITCH: {
    kind: 'analog_switch',
    pins: { A: 'a', B: 'b', CTRL: 'ctrl' },
    pinOrder: ['A', 'B', 'CTRL'],
    params: (c) => ({
      ron: Math.max(1e-4, Number(c.params.ron ?? 0.05)),
      roff: Math.max(1, Number(c.params.roff ?? 1e6)),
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
  NPN: {
    kind: 'bjt_npn',
    catalogUid: 'bjt-npn',
    pins: { C: 'c', B: 'b', E: 'e' },
    pinOrder: ['C', 'B', 'E'],
    params: (c) => ({
      Is: 1e-14,
      betaF: Math.max(1, Number(c.params.beta ?? 100)),
      betaR: 1,
      nF: 1,
      nR: 1,
      earlyVoltage: 75,
    }),
  },
  PNP: {
    kind: 'bjt_pnp',
    catalogUid: 'bjt-pnp',
    pins: { C: 'c', B: 'b', E: 'e' },
    pinOrder: ['C', 'B', 'E'],
    params: (c) => ({
      Is: 1e-14,
      betaF: Math.max(1, Number(c.params.beta ?? 100)),
      betaR: 1,
      nF: 1,
      nR: 1,
      earlyVoltage: 100,
    }),
  },
  ZENER: {
    kind: 'zener_diode',
    catalogUid: 'diode-zener',
    pins: { A: 'a', K: 'k' },
    params: (c) => ({
      vf: Math.max(0.1, Number(c.params.vf ?? 0.7)),
      vz: Math.max(0.1, Number(c.params.vz ?? 5.1)),
      iRated: 0.1,
      iz_knee: 0.005,
    }),
  },
  OPAMP: {
    kind: 'lm358',
    catalogUid: 'lm358',
    pins: {
      '1': '1',
      '2': '2',
      '3': '3',
      '4': '4',
      '5': '5',
      '6': '6',
      '7': '7',
      '8': '8',
    },
    params: () => ({}),
  },
  COMPARATOR: {
    kind: 'lm393',
    catalogUid: 'lm393',
    pins: {
      '1': '1',
      '2': '2',
      '3': '3',
      '4': '4',
      '5': '5',
      '6': '6',
      '7': '7',
      '8': '8',
    },
    params: () => ({}),
  },
  NE555: {
    kind: 'ne555',
    catalogUid: 'ne555',
    pins: { GND: '1', TRIG: '2', OUT: '3', RESET: '4', CTRL: '5', THR: '6', DIS: '7', VCC: '8' },
    params: () => ({}),
  },
  REG_7805: {
    kind: 'linear_reg',
    catalogUid: 'reg-7805',
    pins: { IN: 'in', GND: 'gnd', OUT: 'out' },
    params: (c) => ({
      vout: Math.max(0.1, Number(c.params.vout ?? 5)),
      vdropout: 2,
      iLimit: Math.max(0.05, Number(c.params.iLimit ?? 1)),
    }),
  },
  LM317: {
    kind: 'lm317',
    pins: { IN: 'in', ADJ: 'adj', OUT: 'out' },
    pinOrder: ['IN', 'ADJ', 'OUT'],
    params: (c) => ({
      vref: 1.25,
      vdropout: Math.max(0.1, Number(c.params.vdropout ?? 2)),
      iLimit: Math.max(0.05, Number(c.params.iLimit ?? 1.5)),
    }),
  },
  BATTERY: {
    kind: 'battery_pack',
    pins: { pos: 'pos', neg: 'neg' },
    pinOrder: ['pos', 'neg'],
    params: (c) => ({
      voltage: Number(c.params.voltage ?? 9),
      rInternal: 0.5,
      capacityAh: 2,
      charge: 1,
    }),
  },
  SIGNAL_SRC: {
    kind: 'signal_gen',
    catalogUid: 'signal-gen',
    pins: { pos: 'pos', neg: 'neg' },
    pinOrder: ['pos', 'neg'],
    params: (c) => {
      const frequency = Math.max(1e-6, Number(c.params.frequency ?? 1000));
      const period = 1 / frequency;
      const duty = Math.min(100, Math.max(1, Number(c.params.duty ?? 50))) / 100;
      const waveform = String(c.params.waveform ?? 'sine');
      return {
        waveform,
        amplitude: Number(c.params.amplitude ?? 1),
        offset: Number(c.params.offset ?? 0),
        frequency,
        phaseDeg: 0,
        duty,
        delay: 0,
        tr: Math.max(1e-9, period / 500),
        tf: Math.max(1e-9, period / 500),
        pw: Math.max(1e-9, duty * period),
        per: period,
        seed: 1,
        rSource: 0.01,
        enabled: 1,
      };
    },
  },
  RELAY: {
    kind: 'relay',
    catalogUid: 'relay-spdt-5v',
    pins: { coilA: 'coil_a', coilB: 'coil_b', COM: 'com', NO: 'no', NC: 'nc' },
    params: (c) => {
      const vPull = Math.max(0.1, Number(c.params.vPull ?? 3.5));
      return {
        coilR: Math.max(1, Number(c.params.coilR ?? 70)),
        coilL: 0.05,
        vPull,
        vDrop: vPull * 0.4,
      };
    },
  },
  SWITCH_SPDT: {
    kind: 'spdt_switch',
    catalogUid: 'switch-spdt',
    pins: { COM: 'com', B: 'b', C: 'c' },
    params: (c) => ({ position: Number(c.params.position ?? 0) >= 1 ? 1 : 0 }),
  },
  FUSE: {
    kind: 'fuse',
    catalogUid: 'fuse',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      rNormal: 0.1,
      iRating: Math.max(0.01, Number(c.params.iRating ?? 1)),
    }),
  },
  THERMISTOR: {
    kind: 'thermistor',
    catalogUid: 'thermistor-ntc',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      rNominal: Math.max(1, Number(c.params.rNominal ?? 10000)),
      beta: Math.max(100, Number(c.params.beta ?? 3950)),
      dissipationFactor: 0.007,
      thermalTau: 15,
    }),
  },
  LDR: {
    kind: 'ldr',
    catalogUid: 'photoresistor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({
      rDark: Math.max(1, Number(c.params.rDark ?? 1e6)),
      rLight: Math.max(1, Number(c.params.rLight ?? 500)),
      r10: 15000,
      gamma: 0.7,
    }),
  },
  DC_MOTOR: {
    kind: 'dc_motor',
    catalogUid: 'dc-motor',
    pins: { M1: 'm1', M2: 'm2' },
    params: (c) => ({
      windingR: Math.max(0.1, Number(c.params.windingR ?? 5)),
      windingL: 0.002,
      Ke: 0.01,
      Kt: 0.01,
      inertia: 1e-5,
      friction: 1e-5,
      loadTorque: Number(c.params.loadTorque ?? 0),
    }),
  },
  LAMP: {
    kind: 'resistor',
    pins: { '1': 'a', '2': 'b' },
    params: (c) => ({ resistance: Math.max(0.1, Number(c.params.resistance ?? 120)) }),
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
  probes: Array<{ name: string; componentId: string; pinId: string }>;
  labels: Record<string, string>;
  externalIds: string[];
  supported: string[];
}

export function buildAnalogCircuit(doc: CircuitDoc): AnalogBuildResult {
  const netlist = buildNetlist(doc, getPart);
  const components: AnalogBuildResult['circuit']['components'] = [];
  const pinAlias = new Map<string, string>();
  const pinTargets = new Map<string, Array<{ componentId: string; pinId: string }>>();
  const labels: Record<string, string> = {};
  const externalIds: string[] = [];
  const supported = new Set<string>();

  const addTarget = (key: string, target: { componentId: string; pinId: string }) => {
    const list = pinTargets.get(key) ?? [];
    list.push(target);
    pinTargets.set(key, list);
  };

  for (const comp of doc.components) {
    const part = getPart(comp.type);
    if (!part) continue;

    // 桥式整流器没有单一 brownout 模型，展开成四个二极管器件。
    if (comp.type === 'BRIDGE') {
      const vf = Math.max(0.1, Number(comp.params.vf ?? 0.7));
      const diodes = [
        { id: `${comp.id}:D1`, a: 'AC1', k: 'DC+' },
        { id: `${comp.id}:D2`, a: 'DC-', k: 'AC1' },
        { id: `${comp.id}:D3`, a: 'AC2', k: 'DC+' },
        { id: `${comp.id}:D4`, a: 'DC-', k: 'AC2' },
      ];
      for (const d of diodes) {
        components.push({
          id: d.id,
          kind: 'diode',
          position: { x: comp.x, y: comp.y },
          rotation: comp.rot,
          pins: [{ id: 'a' }, { id: 'k' }],
          params: { vf },
        });
      }
      const internal: Record<string, Array<{ componentId: string; pinId: string }>> = {
        AC1: [
          { componentId: `${comp.id}:D1`, pinId: 'a' },
          { componentId: `${comp.id}:D2`, pinId: 'k' },
        ],
        AC2: [
          { componentId: `${comp.id}:D3`, pinId: 'a' },
          { componentId: `${comp.id}:D4`, pinId: 'k' },
        ],
        'DC+': [
          { componentId: `${comp.id}:D1`, pinId: 'k' },
          { componentId: `${comp.id}:D3`, pinId: 'k' },
        ],
        'DC-': [
          { componentId: `${comp.id}:D2`, pinId: 'a' },
          { componentId: `${comp.id}:D4`, pinId: 'a' },
        ],
      };
      for (const p of part.pins) {
        const targets = internal[p.id] ?? [];
        for (const target of targets) addTarget(`${comp.id}:${p.id}`, target);
        const first = targets[0];
        if (first) pinAlias.set(`${comp.id}:${p.id}`, first.pinId);
      }
      supported.add(comp.id);
      labels[comp.id] = comp.label;
      externalIds.push(comp.id);
      continue;
    }

    // 三相对称源没有单一 brownout 模型，展开成三个相位互差 120° 的正弦源。
    if (comp.type === 'AC_3PH') {
      const amplitude = Number(comp.params.amplitude ?? 12);
      const frequency = Math.max(1e-6, Number(comp.params.frequency ?? 50));
      const period = 1 / frequency;
      const phases = [0, 120, 240];
      const internal: Record<string, Array<{ componentId: string; pinId: string }>> = { N: [] };
      ['A', 'B', 'C'].forEach((pin, i) => {
        const id = `${comp.id}:${pin}`;
        components.push({
          id,
          kind: 'signal_gen',
          catalogUid: 'signal-gen',
          position: { x: comp.x, y: comp.y },
          rotation: comp.rot,
          pins: [{ id: 'pos' }, { id: 'neg' }],
          params: {
            waveform: 'sine',
            amplitude,
            offset: 0,
            frequency,
            phaseDeg: phases[i],
            duty: 0.5,
            delay: 0,
            tr: Math.max(1e-9, period / 500),
            tf: Math.max(1e-9, period / 500),
            pw: period / 2,
            per: period,
            seed: 1,
            rSource: 0.01,
            enabled: 1,
          },
        });
        internal[pin] = [{ componentId: id, pinId: 'pos' }];
        internal.N.push({ componentId: id, pinId: 'neg' });
      });
      for (const p of part.pins) {
        const targets = internal[p.id] ?? [];
        for (const target of targets) addTarget(`${comp.id}:${p.id}`, target);
        const first = targets[0];
        if (first) pinAlias.set(`${comp.id}:${p.id}`, first.pinId);
      }
      supported.add(comp.id);
      labels[comp.id] = comp.label;
      externalIds.push(comp.id);
      continue;
    }

    const spec = SPECS[comp.type];
    if (!spec) continue;
    const order = spec.pinOrder ?? part.pins.map((p) => p.id);
    const extra: { catalogUid?: string } = {};
    if (spec.catalogUid) extra.catalogUid = spec.catalogUid;
    // 电力电子负载电阻按功率负载处理，不套用 1/4 W 器件失效模型。
    if (doc.domain === 'power' && comp.type === 'RESISTOR') extra.catalogUid = 'ecs-power-load';
    components.push({
      id: comp.id,
      kind: spec.kind,
      position: { x: comp.x, y: comp.y },
      rotation: comp.rot,
      pins: order.map((id) => ({ id: spec.pins[id] ?? id })),
      params: spec.params(comp),
      ...extra,
    });
    for (const p of part.pins) pinAlias.set(`${comp.id}:${p.id}`, spec.pins[p.id] ?? p.id);
    supported.add(comp.id);
    labels[comp.id] = comp.label;
    externalIds.push(comp.id);
  }

  const wires: AnalogBuildResult['circuit']['wires'] = [];
  for (const net of netlist.nets) {
    const pins: Array<{ componentId: string; pinId: string }> = [];
    for (const p of net.pins) {
      if (!supported.has(p.componentId)) continue;
      const key = `${p.componentId}:${p.pinId}`;
      const targets = pinTargets.get(key);
      if (targets && targets.length > 0) pins.push(...targets);
      else pins.push({ componentId: p.componentId, pinId: pinAlias.get(key) ?? p.pinId });
    }
    for (let i = 1; i < pins.length; i += 1) {
      const a = pins[i - 1];
      const b = pins[i];
      if (a.componentId === b.componentId && a.pinId === b.pinId) continue;
      wires.push({
        from_component: a.componentId,
        from_pin: a.pinId,
        to_component: b.componentId,
        to_pin: b.pinId,
      });
    }
  }

  const resolvePin = (componentId: string, pinId: string): { componentId: string; pinId: string } => {
    const key = `${componentId}:${pinId}`;
    const target = pinTargets.get(key)?.[0];
    if (target) return target;
    return { componentId, pinId: pinAlias.get(key) ?? pinId };
  };

  const pickPin = (netName: string): AnalogBuildResult['measurement'] => {
    const net = netlist.nets.find((n) => n.name === netName);
    if (!net) return null;
    for (const p of net.pins) {
      if (!supported.has(p.componentId)) continue;
      const target = resolvePin(p.componentId, p.pinId);
      return { ...target, netName };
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

  const probes: AnalogBuildResult['probes'] = [];
  for (const net of netlist.nets) {
    for (const p of net.pins) {
      if (!supported.has(p.componentId)) continue;
      const target = resolvePin(p.componentId, p.pinId);
      probes.push({ name: net.name, componentId: target.componentId, pinId: target.pinId });
      break;
    }
  }

  return {
    circuit: { components, wires },
    measurement: probe(['VOUT', 'OUT', 'CH1']),
    source: probe(['VIN', 'VOUT_B', 'CH2', 'IN']),
    probes,
    labels,
    externalIds,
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
  private netIds: Array<{ name: string; netId: string | null }> = [];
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
    this.resolveNets();
    this.sampleVoltages();
  }

  private resolveNets(): void {
    this.netIds = this.build.probes.map((p) => ({
      name: p.name,
      netId: this.engine.getNetIdForPin(p.componentId, p.pinId) ?? null,
    }));
  }

  reset(): void {
    this.engine.coldLoad(this.build.circuit);
    this.time = 0;
    this.vmax = 1;
    this.nextSampleAt = 0;
    this.pendingCh1 = [];
    this.pendingCh2 = [];
    this.resolveNets();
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

  /** 所有已命名网络的瞬时电压，供万用表与节点电压列表使用。 */
  netVoltages(): Array<{ name: string; v: number }> {
    return this.netIds.map(({ name, netId }) => ({ name, v: this.voltage(netId) }));
  }

  /** 每个受支持器件的支路电流（A），供万用表电流档使用。 */
  elementCurrents(): Array<{ id: string; label: string; a: number }> {
    return this.build.externalIds.map((id) => ({
      id,
      label: this.build.labels[id] ?? id,
      a: Number(this.engine.elementI[id] ?? 0),
    }));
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
