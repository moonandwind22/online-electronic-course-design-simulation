import type { Component } from '../model/types';

/** 数字键 1–8 可触发的交互器件，按画布从上到下、从左到右排序。 */
const CONTROL_TYPES = new Set(['BUTTON', 'BUTTON_NC', 'SWITCH', 'LOGIC_SWITCH']);

export const MAX_CONTROL_KEYS = 8;

export function controlStateKey(type: string): 'pressed' | 'closed' {
  return type === 'BUTTON' || type === 'BUTTON_NC' ? 'pressed' : 'closed';
}

export function controlTargets(components: Component[]): Component[] {
  return components
    .filter((c) => CONTROL_TYPES.has(c.type))
    .sort((a, b) => Math.round(a.y) - Math.round(b.y) || Math.round(a.x) - Math.round(b.x))
    .slice(0, MAX_CONTROL_KEYS);
}

/** Digit1…Digit8 / Numpad1…Numpad8 → 0–7，其它返回 null。 */
export function controlIndexFromCode(code: string): number | null {
  const match = /^(?:Digit|Numpad)([1-8])$/.exec(code);
  return match ? Number(match[1]) - 1 : null;
}
