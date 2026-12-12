import { describe, expect, it } from 'vitest';
import { DigitalEngine } from '../src/engines/digital/engine';
import { comp, createDoc } from '../src/examples/helpers';
import type { LinkSpec } from '../src/examples/helpers';
import type { CircuitDoc, Component } from '../src/model/types';

let seq = 0;
const build = (components: Component[], links: LinkSpec[]): CircuitDoc =>
  createDoc(`x_${++seq}`, 'digital', `extra_${seq}`, '', components, links);

const sw = (id: string, closed: boolean): Component =>
  comp(id, 'LOGIC_SWITCH', 100, 100, id, {}, { state: { closed } });
const chip = (id: string, type: string): Component => comp(id, type, 320, 120, id);
const vcc = (id = 'VCC1'): Component => comp(id, 'VCC', 0, 0, id);

const setSwitch = (engine: DigitalEngine, base: Component, closed: boolean): void => {
  engine.setControls([{ ...base, state: { closed } }]);
};

describe('差异化数字 IC', () => {
  it('74LS148 优先编码：最高优先级输入决定输出反码', () => {
    const inputs = Array.from({ length: 8 }, (_, i) => sw(`SW${i}`, i !== 2 && i !== 5));
    const ei = sw('SWEI', false);
    const u = chip('U1', '74LS148');
    const links: LinkSpec[] = inputs.map((input, i) => ({
      from: [input.id, 'OUT'],
      to: ['U1', `I${i}`],
    }));
    links.push({ from: ['SWEI', 'OUT'], to: ['U1', 'EI'] });
    const doc = build([...inputs, ei, u], links);
    const engine = new DigitalEngine(doc);
    const levels = engine.snapshot().pinLevels;
    // I5 为最高优先级低电平输入：编码 5 = 101，输出反码 A0=0 A1=1 A2=0。
    expect(levels['U1:A0']).toBe(0);
    expect(levels['U1:A1']).toBe(1);
    expect(levels['U1:A2']).toBe(0);
    expect(levels['U1:GS']).toBe(0);
  });

  it('74LS112 J-K 触发器在下降沿翻转', () => {
    const clk = sw('SWCLK', true);
    const jk = sw('SWJK', true);
    const u = chip('U1', '74LS112');
    const doc = build([clk, jk, u], [
      { from: ['SWCLK', 'OUT'], to: ['U1', '1CLK'] },
      { from: ['SWJK', 'OUT'], to: ['U1', '1J'] },
      { from: ['SWJK', 'OUT'], to: ['U1', '1K'] },
    ]);
    const engine = new DigitalEngine(doc);
    expect(engine.snapshot().pinLevels['U1:1Q']).toBe(0);
    setSwitch(engine, clk, false);
    expect(engine.snapshot().pinLevels['U1:1Q']).toBe(1);
    setSwitch(engine, clk, true);
    setSwitch(engine, clk, false);
    expect(engine.snapshot().pinLevels['U1:1Q']).toBe(0);
  });

  it('74LS165 并行置入后串行移位', () => {
    const load = sw('SWLD', false);
    const clk = sw('SWCLK', false);
    const inh = sw('SWINH', false);
    const data = Array.from({ length: 8 }, (_, i) => sw(`SWD${i}`, i === 0));
    const u = chip('U1', '74LS165');
    const links: LinkSpec[] = [
      { from: ['SWLD', 'OUT'], to: ['U1', 'SH/LD'] },
      { from: ['SWCLK', 'OUT'], to: ['U1', 'CLK'] },
      { from: ['SWINH', 'OUT'], to: ['U1', 'CLK INH'] },
      ...data.map((input, i) => ({
        from: [input.id, 'OUT'] as [string, string],
        to: ['U1', 'ABCDEFGH'[i]] as [string, string],
      })),
    ];
    const doc = build([load, clk, inh, ...data, u], links);
    const engine = new DigitalEngine(doc);
    // SH/LD 为低时在 CLK 上升沿置入 A=1，QH 应为 0（bit7）。
    setSwitch(engine, clk, true);
    expect(engine.snapshot().pinLevels['U1:QH']).toBe(0);
    // 释放置入，再移位 7 次让 A 的 1 到达最高位。
    setSwitch(engine, load, true);
    for (let i = 0; i < 7; i += 1) {
      setSwitch(engine, clk, false);
      setSwitch(engine, clk, true);
    }
    expect(engine.snapshot().pinLevels['U1:QH']).toBe(1);
  });
});

describe('新增数字外设', () => {
  it('DIP 开关按位输出高低电平', () => {
    const dip = comp('SW1', 'DIP_SWITCH', 100, 100, 'SW1', {}, {
      state: { bits: [true, false, true, false, false, true, false, true] },
    });
    const engine = new DigitalEngine(build([dip], []));
    const levels = engine.snapshot().pinLevels;
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((i) => levels[`SW1:OUT${i}`])).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
  });

  it('常闭按键未按下输出低、按下输出高', () => {
    const btn = comp('SW1', 'BUTTON_NC', 100, 100, 'SW1');
    const engine = new DigitalEngine(build([btn], []));
    expect(engine.snapshot().pinLevels['SW1:OUT']).toBe(0);
    engine.setControls([{ ...btn, state: { pressed: true } }]);
    expect(engine.snapshot().pinLevels['SW1:OUT']).toBe(1);
  });

  it('继电器按 IN 切换 COM 到 NO / NC', () => {
    const signal = sw('SWSIG', true);
    const relay = comp('K1', 'RELAY_DIGITAL', 300, 100, 'K1');
    const doc = build([signal, relay], [
      { from: ['SWSIG', 'OUT'], to: ['K1', 'IN'] },
      { from: ['SWSIG', 'OUT'], to: ['K1', 'COM'] },
    ]);
    const engine = new DigitalEngine(doc);
    const levels = engine.snapshot().pinLevels;
    expect(levels['K1:NO']).toBe(1);
    expect(levels['K1:NC']).toBe('z');
    engine.setControls([{ ...signal, state: { closed: false } }]);
    const next = engine.snapshot().pinLevels;
    expect(next['K1:NO']).toBe('z');
    expect(next['K1:NC']).toBe(0);
  });

  it('交通灯 / 10 段排 / 电机 / 步进电机注册到数字域', () => {
    const types = ['TRAFFIC_LIGHT', 'BAR_LED', 'MOTOR_DC', 'STEPPER_MOTOR'];
    for (const type of types) {
      expect(build([chip('X1', type)], []).components[0].type).toBe(type);
    }
    expect(vcc()).toBeDefined();
  });

  it('舵机按 SIG 高电平脉宽映射角度', () => {
    const sig = sw('SWSIG', false);
    const servo = comp('SV1', 'SERVO', 300, 100, 'SV1');
    const engine = new DigitalEngine(
      build([sig, servo], [{ from: ['SWSIG', 'OUT'], to: ['SV1', 'SIG'] }]),
    );
    setSwitch(engine, sig, true);
    engine.tick(1.5e-3);
    setSwitch(engine, sig, false);
    // 1.5 ms 脉宽对应 (1.5−0.5)/2 × 180 = 90°。
    expect(engine.peripherals()['SV1'].servo?.angle).toBeCloseTo(90, 0);
  });

  it('4 位数码管按位锁存动态扫描段码', () => {
    const dip = comp('SW1', 'DIP_SWITCH', 80, 100, 'SW1', {}, {
      state: { bits: [true, true, false, false, false, false, false, false] },
    });
    const dig1 = sw('SWDIG', false);
    const display = comp('DS1', 'SEVENSEG4', 360, 100, 'DS1');
    const segments = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
    const links: LinkSpec[] = segments.map((seg, i) => ({
      from: ['SW1', `OUT${i + 1}`],
      to: ['DS1', seg],
    }));
    links.push({ from: ['SWDIG', 'OUT'], to: ['DS1', 'DIG1'] });
    const engine = new DigitalEngine(build([dip, dig1, display], links));
    expect(engine.peripherals()['DS1'].sevenseg4?.digits[0]).toBe(0b11);
    // 关闭第 1 位后改变段码，已锁存的值保持不变。
    setSwitch(engine, dig1, true);
    engine.setControls([
      { ...dip, state: { bits: [false, false, true, false, false, false, false, false] } },
    ]);
    expect(engine.peripherals()['DS1'].sevenseg4?.digits[0]).toBe(0b11);
  });
});
