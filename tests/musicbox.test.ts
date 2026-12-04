import { describe, expect, it } from 'vitest';
import { buildDigitalMusicBoxExample } from '../src/examples';
import { buildNetlist } from '../src/lib/netlist';
import { getPart } from '../src/parts/registry';
import { DigitalEngine } from '../src/engines/digital/engine';

/** K1–K8 对应的八度音高（Hz），主音由 NE555 定在 4.8 kHz。 */
const NOTE_BY_KEY: Array<[string, number]> = [
  ['K1', 4800],
  ['K2', 2400],
  ['K3', 1200],
  ['K4', 600],
  ['K5', 300],
  ['K6', 150],
  ['K7', 75],
  ['K8', 37.5],
];

const buttons = (doc: ReturnType<typeof buildDigitalMusicBoxExample>) =>
  doc.components.filter((c) => c.type === 'BUTTON');

describe('555 八音琴 · 网表', () => {
  it('电源、按键与蜂鸣器网络齐全且无电源短路', () => {
    const doc = buildDigitalMusicBoxExample();
    const netlist = buildNetlist(doc, getPart);
    const names = netlist.nets.map((n) => n.name);

    expect(names).toContain('VCC');
    expect(names).toContain('GND');
    expect(names).toContain('CLK_MAIN');
    expect(names).toContain('TONE');
    expect(doc.components.filter((c) => c.type === 'BUTTON')).toHaveLength(8);

    // 任何网络都不能同时出现 VCC 与 GND 引脚
    for (const net of netlist.nets) {
      const pinNames = net.pins.map((p) => {
        const comp = doc.components.find((c) => c.id === p.componentId);
        const part = comp ? getPart(comp.type) : undefined;
        return part?.pins.find((x) => x.id === p.pinId)?.name.toUpperCase() ?? '';
      });
      const hasVcc = pinNames.some((n) => n === 'VCC' || n === 'VDD');
      const hasGnd = pinNames.some((n) => n === 'GND' || n === 'VSS');
      expect(hasVcc && hasGnd, `网络 ${net.name} 不能短路电源`).toBe(false);
    }
  });
});

describe('555 八音琴 · 发声', () => {
  it('按住每个按键都能在蜂鸣器上得到对应八度音，松开静音', () => {
    const doc = buildDigitalMusicBoxExample();
    const engine = new DigitalEngine(doc);
    const keys = buttons(doc);

    const press = (keyId: string | null) => {
      engine.setControls(
        keys.map((c) => ({ ...c, state: { pressed: c.id === keyId } })),
      );
    };
    const run = (seconds: number) => {
      const steps = Math.ceil(seconds / 0.02);
      for (let i = 0; i < steps; i += 1) engine.tick(0.02);
    };

    run(0.3);
    // 未按键：三态输出全部高阻，蜂鸣器没有频率
    expect(engine.netFrequencyAt('BZ1', 'IN')).toBe(0);

    for (const [keyId, hz] of NOTE_BY_KEY) {
      press(keyId);
      run(0.6);
      const measured = engine.netFrequencyAt('BZ1', 'IN');
      expect(measured, `${keyId} 目标 ${hz} Hz`).toBeGreaterThan(hz * 0.9);
      expect(measured, `${keyId} 目标 ${hz} Hz`).toBeLessThan(hz * 1.1);
    }

    press(null);
    run(2.5);
    expect(engine.netFrequencyAt('BZ1', 'IN')).toBe(0);
  });
});
