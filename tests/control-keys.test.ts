import { describe, expect, it } from 'vitest';
import { controlIndexFromCode, controlStateKey, controlTargets } from '../src/lib/controlKeys';
import type { Component } from '../src/model/types';

const part = (id: string, type: string, x: number, y: number): Component => ({
  id,
  type,
  x,
  y,
  rot: 0,
  mirror: false,
  label: id,
  params: {},
});

describe('数字键控制映射', () => {
  it('Digit1–8 / Numpad1–8 映射到 0–7，其它按键忽略', () => {
    expect(controlIndexFromCode('Digit1')).toBe(0);
    expect(controlIndexFromCode('Digit8')).toBe(7);
    expect(controlIndexFromCode('Numpad3')).toBe(2);
    expect(controlIndexFromCode('Digit9')).toBeNull();
    expect(controlIndexFromCode('Digit0')).toBeNull();
    expect(controlIndexFromCode('KeyA')).toBeNull();
    expect(controlIndexFromCode('Space')).toBeNull();
  });

  it('按键/开关按画布位置排序，最多取 8 个', () => {
    const components = [
      part('K2', 'BUTTON', 0, 100),
      part('K1', 'BUTTON', 0, 60),
      part('SW1', 'SWITCH', 0, 20),
      part('LS1', 'LOGIC_SWITCH', 0, 40),
      part('R1', 'RESISTOR', 0, 10),
      ...Array.from({ length: 6 }, (_, i) => part(`X${i}`, 'BUTTON', 0, 200 + i * 10)),
    ];
    const ids = controlTargets(components).map((c) => c.id);
    expect(ids.slice(0, 4)).toEqual(['SW1', 'LS1', 'K1', 'K2']);
    expect(ids).toHaveLength(8);
    expect(ids).not.toContain('R1');
  });

  it('BUTTON 用 pressed，开关类用 closed', () => {
    expect(controlStateKey('BUTTON')).toBe('pressed');
    expect(controlStateKey('SWITCH')).toBe('closed');
    expect(controlStateKey('LOGIC_SWITCH')).toBe('closed');
  });
});
