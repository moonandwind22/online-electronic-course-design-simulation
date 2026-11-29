import { describe, expect, it } from 'vitest';
import type { CircuitDoc, Component, PinRef, Wire } from '../src/model/types';
import { DigitalEngine } from '../src/engines/digital/engine';

const comp = (id: string, type: string, params: Record<string, number | string> = {}): Component => ({
  id,
  type,
  x: 0,
  y: 0,
  rot: 0,
  mirror: false,
  label: id,
  params,
});

const wire = (id: string, from: PinRef, to: PinRef): Wire => ({
  id,
  from,
  to,
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
});

const pin = (componentId: string, pinId: string): PinRef => ({ componentId, pinId });

/** 用户快照中的 NE555 多谐振荡器：VCC—R1—DIS—R2—THR/TRIG—C—GND。 */
const astableDoc = (): CircuitDoc => {
  const components = [
    comp('PWR1', 'VCC'),
    comp('PWR3', 'GND'),
    comp('U1', 'NE555'),
    comp('R1', 'RESISTOR', { resistance: 1000 }),
    comp('R2', 'RESISTOR', { resistance: 80000 }),
    comp('C2', 'ELECTROLYTIC', { capacitance: 10 }),
    comp('Q1', 'NAND2'),
    comp('BZ2', 'PASSIVE_BUZZER'),
  ];
  const wires = [
    wire('w1', pin('PWR1', '1'), pin('U1', 'VCC')),
    wire('w2', pin('U1', 'VCC'), pin('U1', 'RESET')),
    wire('w3', pin('U1', 'VCC'), pin('R1', '1')),
    wire('w4', pin('R1', '2'), pin('U1', 'DIS')),
    wire('w5', pin('U1', 'DIS'), pin('R2', '1')),
    wire('w6', pin('R2', '2'), pin('U1', 'THR')),
    wire('w7', pin('U1', 'THR'), pin('U1', 'TRIG')),
    wire('w8', pin('U1', 'THR'), pin('C2', '1')),
    wire('w9', pin('PWR3', '1'), pin('U1', 'GND')),
    wire('w10', pin('U1', 'GND'), pin('C2', '2')),
    wire('w11', pin('U1', 'OUT'), pin('Q1', 'B')),
    wire('w12', pin('U1', 'VCC'), pin('Q1', 'A')),
    wire('w13', pin('Q1', 'Y'), pin('BZ2', 'IN')),
    wire('w14', pin('PWR3', '1'), pin('BZ2', 'GND')),
  ];
  return {
    id: 'ne555',
    name: 'NE555',
    domain: 'digital',
    description: '',
    components,
    wires,
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: 0,
    updatedAt: 0,
  };
};

describe('NE555 无稳态多谐振荡器', () => {
  it('按 1.44/((R1+2R2)C) 在 OUT 输出方波', () => {
    const engine = new DigitalEngine(astableDoc());
    const levels: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      engine.tick(0.01);
      levels.push(engine.snapshot().pinLevels['U1:OUT'] === 1 ? 1 : 0);
    }
    // 0.894 Hz，3 秒内应至少翻转 4 次
    const edges = levels.slice(1).filter((v, i) => v !== levels[i]).length;
    expect(edges).toBeGreaterThanOrEqual(4);
    expect(engine.netFrequencyAt('U1', 'OUT')).toBeGreaterThan(0.8);
    expect(engine.netFrequencyAt('U1', 'OUT')).toBeLessThan(1.0);
    // NAND2 反相后驱动无源蜂鸣器，也应检测到同样的方波频率
    expect(engine.netFrequencyAt('BZ2', 'IN')).toBeGreaterThan(0.8);
    expect(engine.netFrequencyAt('BZ2', 'IN')).toBeLessThan(1.0);
  });
});
