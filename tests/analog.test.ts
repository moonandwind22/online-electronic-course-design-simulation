import { describe, expect, it } from 'vitest';
import {
  buildAnalogBridgeExample,
  buildAnalogCommonEmitterExample,
  buildAnalogExample,
  buildAnalogNe555Example,
  buildAnalogOpAmpExample,
} from '../src/examples';
import { comp, createDoc } from '../src/examples/helpers';
import { AnalogEngine, buildAnalogCircuit } from '../src/engines/analog/engine';
import type { CircuitDoc, Wire } from '../src/model/types';

const netMap = (engine: AnalogEngine): Record<string, number> =>
  Object.fromEntries(engine.netVoltages().map((n) => [n.name, n.v]));

const stubWire = (id: string, componentId: string, pinId: string, netLabel: string): Wire => ({
  id,
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
  from: { componentId, pinId },
  netLabel,
});

describe('brownout 模拟引擎 RC 阶跃', () => {
  it('映射器件与 VOUT 测量网络', () => {
    const build = buildAnalogCircuit(buildAnalogExample());
    expect(build.circuit.components.length).toBeGreaterThanOrEqual(3);
    expect(build.circuit.wires.length).toBeGreaterThanOrEqual(3);
    expect(build.measurement?.netName).toBe('VOUT');
  });

  it('1τ ≈ 6.32V，10τ 接近 12V', () => {
    const engine = new AnalogEngine(buildAnalogExample());
    engine.tick(0.01);
    const tau = engine.sampleVoltages();
    console.log(`[analog] t=10ms vout=${tau.vout.toFixed(3)}V（理论 7.586V）`);
    expect(tau.vout).toBeGreaterThan(6.9);
    expect(tau.vout).toBeLessThan(8.1);

    engine.tick(0.09);
    const settled = engine.sampleVoltages();
    console.log(`[analog] t=100ms vout=${settled.vout.toFixed(3)}V（理论 11.999V）`);
    expect(settled.vout).toBeGreaterThan(11.5);
    expect(settled.vout).toBeLessThan(12.2);
  });
});

describe('模电模板 · 器件与仪表闭环', () => {
  it('共射放大电路建立分压偏置工作点', () => {
    const engine = new AnalogEngine(buildAnalogCommonEmitterExample());
    engine.tick(0.05);
    const nets = netMap(engine);
    console.log(
      `[analog ce] VB=${nets.VB?.toFixed(3)} VE=${nets.VE?.toFixed(3)} VOUT=${nets.VOUT?.toFixed(3)} VCE=${(nets.VOUT - nets.VE).toFixed(3)}`,
    );
    expect(nets.VB).toBeGreaterThan(1.7);
    expect(nets.VB).toBeLessThan(2.6);
    expect(nets.VE).toBeGreaterThan(1.0);
    expect(nets.VE).toBeLessThan(2.0);
    expect(nets.VOUT).toBeGreaterThan(3.5);
    expect(nets.VOUT).toBeLessThan(7.5);
    expect(nets.VOUT - nets.VE).toBeGreaterThan(2);
  });

  it('LM358 同相放大器输出约 5V', () => {
    const engine = new AnalogEngine(buildAnalogOpAmpExample());
    engine.tick(0.002);
    const nets = netMap(engine);
    console.log(`[analog opamp] VIN=${nets.VIN?.toFixed(3)} VOUT=${nets.VOUT?.toFixed(3)}`);
    expect(nets.VOUT).toBeGreaterThan(4.5);
    expect(nets.VOUT).toBeLessThan(5.5);
  });

  it('桥式整流 + 电容滤波输出约 10V', () => {
    const engine = new AnalogEngine(buildAnalogBridgeExample());
    engine.tickSteps(8_000);
    let sum = 0;
    const count = 2_000;
    for (let i = 0; i < count; i += 1) {
      engine.tickSteps(1);
      sum += engine.measureVoltage;
    }
    const vavg = sum / count;
    console.log(`[analog bridge] Vavg=${vavg.toFixed(3)} V`);
    expect(vavg).toBeGreaterThan(8.5);
    expect(vavg).toBeLessThan(11.5);
  });

  it('NE555 多谐振荡输出高低电平翻转', () => {
    const engine = new AnalogEngine(buildAnalogNe555Example());
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 400; i += 1) {
      engine.tick(2e-5);
      const v = netMap(engine).VOUT ?? 0;
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    console.log(`[analog ne555] VOUT min=${min.toFixed(3)} max=${max.toFixed(3)}`);
    expect(max).toBeGreaterThan(3.5);
    expect(min).toBeLessThan(1.5);
  });
});

describe('模拟器件映射与稳压器件', () => {
  it('新增模拟器件映射到对应 brownout 模型，桥堆展开为四只二极管', () => {
    const components = [
      comp('Q1', 'NPN', 0, 0, 'Q1'),
      comp('Q2', 'PNP', 0, 0, 'Q2'),
      comp('DZ', 'ZENER', 0, 0, 'DZ'),
      comp('U1', 'OPAMP', 0, 0, 'U1'),
      comp('U2', 'COMPARATOR', 0, 0, 'U2'),
      comp('U3', 'NE555', 0, 0, 'U3'),
      comp('REG', 'REG_7805', 0, 0, 'REG'),
      comp('BR', 'BRIDGE', 0, 0, 'BR'),
      comp('BT', 'BATTERY', 0, 0, 'BT'),
      comp('VG', 'SIGNAL_SRC', 0, 0, 'VG'),
      comp('K1', 'RELAY', 0, 0, 'K1'),
      comp('SW', 'SWITCH_SPDT', 0, 0, 'SW'),
      comp('F1', 'FUSE', 0, 0, 'F1'),
      comp('RT', 'THERMISTOR', 0, 0, 'RT'),
      comp('RL', 'LDR', 0, 0, 'RL'),
      comp('M1', 'DC_MOTOR', 0, 0, 'M1'),
      comp('LA', 'LAMP', 0, 0, 'LA'),
    ];
    const build = buildAnalogCircuit(createDoc('map', 'analog', '映射', '', components, []));
    const kind = (id: string) => build.circuit.components.find((c) => c.id === id)?.kind;
    expect(kind('Q1')).toBe('bjt_npn');
    expect(kind('Q2')).toBe('bjt_pnp');
    expect(kind('DZ')).toBe('zener_diode');
    expect(kind('U1')).toBe('lm358');
    expect(kind('U2')).toBe('lm393');
    expect(kind('U3')).toBe('ne555');
    expect(kind('REG')).toBe('linear_reg');
    expect(kind('BT')).toBe('battery_pack');
    expect(kind('VG')).toBe('signal_gen');
    expect(kind('K1')).toBe('relay');
    expect(kind('SW')).toBe('spdt_switch');
    expect(kind('F1')).toBe('fuse');
    expect(kind('RT')).toBe('thermistor');
    expect(kind('RL')).toBe('ldr');
    expect(kind('M1')).toBe('dc_motor');
    expect(kind('LA')).toBe('resistor');
    expect(build.circuit.components.filter((c) => c.id.startsWith('BR:'))).toHaveLength(4);
  });

  it('7805 输出 5V，5.1V 稳压管完成钳位', () => {
    const components = [
      comp('V1', 'VSRC', 0, 0, 'V1', { voltage: 12 }),
      comp('U1', 'REG_7805', 0, 0, 'U1', { vout: 5 }),
      comp('R1', 'RESISTOR', 0, 0, 'R1', { resistance: 100 }),
      comp('R2', 'RESISTOR', 0, 0, 'R2', { resistance: 1000 }),
      comp('DZ', 'ZENER', 0, 0, 'DZ', { vz: 5.1 }),
    ];
    const doc: CircuitDoc = createDoc('reg', 'analog', '稳压', '', components, []);
    doc.wires = [
      stubWire('w1', 'V1', 'pos', 'VCC'),
      stubWire('w2', 'V1', 'neg', 'GND'),
      stubWire('w3', 'U1', 'IN', 'VCC'),
      stubWire('w4', 'U1', 'GND', 'GND'),
      stubWire('w5', 'U1', 'OUT', 'VOUT'),
      stubWire('w6', 'R1', '1', 'VOUT'),
      stubWire('w7', 'R1', '2', 'GND'),
      stubWire('w8', 'R2', '1', 'VCC'),
      stubWire('w9', 'R2', '2', 'VZ'),
      stubWire('w10', 'DZ', 'A', 'GND'),
      stubWire('w11', 'DZ', 'K', 'VZ'),
    ];
    doc.sim = { step: 2e-5, window: 1e-3, frameSteps: 400 };
    const engine = new AnalogEngine(doc);
    engine.tick(0.01);
    const nets = netMap(engine);
    console.log(`[analog reg] VOUT=${nets.VOUT?.toFixed(3)} VZ=${nets.VZ?.toFixed(3)}`);
    expect(nets.VOUT).toBeGreaterThan(4.7);
    expect(nets.VOUT).toBeLessThan(5.3);
    expect(nets.VZ).toBeGreaterThan(4.6);
    expect(nets.VZ).toBeLessThan(5.6);
  });

  it('电池模型带内阻输出约 9V', () => {
    const doc: CircuitDoc = createDoc(
      'battery',
      'analog',
      '电池',
      '',
      [
        comp('BT1', 'BATTERY', 0, 0, 'BT1', { voltage: 9 }),
        comp('R1', 'RESISTOR', 0, 0, 'R1', { resistance: 1000 }),
      ],
      [],
    );
    doc.wires = [
      stubWire('b1', 'BT1', 'pos', 'VBAT'),
      stubWire('b2', 'BT1', 'neg', 'GND'),
      stubWire('b3', 'R1', '1', 'VBAT'),
      stubWire('b4', 'R1', '2', 'GND'),
    ];
    const engine = new AnalogEngine(doc);
    engine.tick(0.001);
    const nets = netMap(engine);
    console.log(`[analog battery] VBAT=${nets.VBAT?.toFixed(3)}`);
    expect(nets.VBAT).toBeGreaterThan(8.5);
    expect(nets.VBAT).toBeLessThan(9.1);
  });
});
