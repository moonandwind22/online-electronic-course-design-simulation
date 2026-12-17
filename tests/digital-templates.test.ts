import { describe, expect, it } from 'vitest';
import { DigitalEngine } from '../src/engines/digital/engine';
import {
  buildDigital138Example,
  buildDigitalGatesExample,
  buildDigitalQuizExample,
  buildDigitalTrafficExample,
} from '../src/examples';

const levels = (engine: DigitalEngine) => engine.snapshot().pinLevels;

describe('数电模板闭环', () => {
  it('74LS00 基本门：两个输入都为高时 LED 熄灭', () => {
    const engine = new DigitalEngine(buildDigitalGatesExample());
    expect(engine.snapshot().netLevels.A).toBe(0);
    expect(engine.snapshot().netLevels.B).toBe(0);
    expect(engine.snapshot().netLevels.Y).toBe(1);
    engine.setControls([
      { id: 'SW1', type: 'LOGIC_SWITCH', x: 120, y: 180, rot: 0, mirror: false, label: 'SW1', params: {}, state: { closed: true } },
      { id: 'SW2', type: 'LOGIC_SWITCH', x: 120, y: 280, rot: 0, mirror: false, label: 'SW2', params: {}, state: { closed: true } },
    ]);
    expect(engine.snapshot().netLevels.Y).toBe(0);
  });

  it('74LS138 译码：地址 5 只把 Y5 拉低', () => {
    const engine = new DigitalEngine(buildDigital138Example());
    engine.setControls([
      { id: 'SWA', type: 'LOGIC_SWITCH', x: 0, y: 0, rot: 0, mirror: false, label: 'SWA', params: {}, state: { closed: true } },
      { id: 'SWB', type: 'LOGIC_SWITCH', x: 0, y: 0, rot: 0, mirror: false, label: 'SWB', params: {}, state: { closed: false } },
      { id: 'SWC', type: 'LOGIC_SWITCH', x: 0, y: 0, rot: 0, mirror: false, label: 'SWC', params: {}, state: { closed: true } },
    ]);
    const lv = engine.snapshot().netLevels;
    expect(lv.Y5).toBe(0);
    for (const i of [0, 1, 2, 3, 4, 6, 7]) expect(lv[`Y${i}`]).toBe(1);
  });

  it('交通灯模板使用交通灯元器件并在 6 秒内依次点亮红黄绿', () => {
    const doc = buildDigitalTrafficExample();
    expect(doc.components.some((c) => c.type === 'TRAFFIC_LIGHT')).toBe(true);
    const engine = new DigitalEngine(doc);
    const seen = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      engine.tick(0.5);
      const pins = engine.snapshot().pinLevels;
      for (const lamp of ['R', 'Y', 'G']) {
        if (pins[`TL1:${lamp}`] === 1) seen.add(lamp);
      }
    }
    expect(seen.has('R')).toBe(true);
    expect(seen.has('Y')).toBe(true);
    expect(seen.has('G')).toBe(true);
  });

  it('抢答器：按下 2 号键，数码管译码为 2', () => {
    const engine = new DigitalEngine(buildDigitalQuizExample());
    engine.setControls([
      { id: 'SB1', type: 'BUTTON', x: 0, y: 0, rot: 0, mirror: false, label: 'SB1', params: {}, state: { pressed: false } },
      { id: 'SB2', type: 'BUTTON', x: 0, y: 0, rot: 0, mirror: false, label: 'SB2', params: {}, state: { pressed: true } },
      { id: 'SB3', type: 'BUTTON', x: 0, y: 0, rot: 0, mirror: false, label: 'SB3', params: {}, state: { pressed: false } },
      { id: 'SB4', type: 'BUTTON', x: 0, y: 0, rot: 0, mirror: false, label: 'SB4', params: {}, state: { pressed: false } },
    ]);
    const lv = levels(engine);
    expect(lv['U4:A']).toBe(0);
    expect(lv['U4:B']).toBe(1);
    expect(lv['U4:C']).toBe(0);
    // 共阳数码管：数字 2 点亮 a/b/d/e/g，c/f 熄灭。
    expect(lv['DS1:a']).toBe(0);
    expect(lv['DS1:c']).toBe(1);
    expect(engine.snapshot().netLevels.GS).toBe(0);
  });
});
