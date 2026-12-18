import type { ScopeTrigger } from '../store/useUiStore';

/** 示波器与逻辑分析仪单屏显示窗口的采样点数。 */
export const SCOPE_WINDOW = 240;
export const LOGIC_WINDOW = 240;
/** 保留的历史采样点数，供滑块回看之前产生的波形。 */
export const WAVE_HISTORY = 2400;

export const scopeWindowCount = (timeZoom: number): number =>
  Math.max(40, Math.round(SCOPE_WINDOW / Math.max(1, timeZoom)));

export interface HistoryResolution {
  /** 当前窗口起点在已保留数组中的相对下标。 */
  startRel: number;
  /** 滑块最大值（起点相对下标的范围）。 */
  maxStart: number;
  /** 实时窗口起点对应的绝对采样下标。 */
  liveStartAbs: number;
}

export function resolveHistoryStart(
  totalSamples: number,
  base: number,
  historyAbs: number | null,
  windowSize: number,
): HistoryResolution {
  const maxStart = Math.max(0, totalSamples - windowSize);
  const liveStartAbs = base + maxStart;
  const startRel = historyAbs === null ? maxStart : Math.min(maxStart, Math.max(0, historyAbs - base));
  return { startRel, maxStart, liveStartAbs };
}

export interface ScopeSource {
  ch1: number[];
  ch2: number[];
  vmax: number;
  base?: number;
}

export interface ScopeViewData {
  ch1: number[];
  ch2: number[];
  /** 历史窗口起点相对当前保留数组的下标（不因触发对齐而改变）。 */
  startRel: number;
  count: number;
  maxStart: number;
  liveStartAbs: number;
}

/** 按历史窗口截取波形，并按触发电平对齐边沿。 */
export function buildScopeView(
  scope: ScopeSource,
  timeZoom: number,
  trigger: ScopeTrigger,
  levelPct: number,
  historyAbs: number | null,
): ScopeViewData {
  const count = scopeWindowCount(timeZoom);
  const base = scope.base ?? 0;
  const { startRel, maxStart, liveStartAbs } = resolveHistoryStart(scope.ch1.length, base, historyAbs, count);
  let ch1 = scope.ch1.slice(startRel, startRel + count);
  let ch2 = scope.ch2.slice(startRel, startRel + ch1.length);
  if (trigger !== 'off' && ch1.length > 2) {
    const level = (scope.vmax * levelPct) / 100;
    let hit = -1;
    for (let i = ch1.length - 1; i > 0; i -= 1) {
      const prev = ch1[i - 1];
      const cur = ch1[i];
      const crossed = trigger === 'falling' ? prev > level && cur <= level : prev < level && cur >= level;
      if (crossed) {
        hit = i;
        break;
      }
    }
    if (hit > 0) {
      const lead = Math.round(count * 0.15);
      const begin = Math.max(0, hit - lead);
      ch1 = ch1.slice(begin);
      ch2 = ch2.slice(begin);
    }
  }
  return { ch1, ch2, startRel, count, maxStart, liveStartAbs };
}

export const vpp = (arr: number[]): number => {
  if (arr.length === 0) return 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of arr) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min;
};

export const avg = (arr: number[]): number => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

export const vrms = (arr: number[]): number =>
  arr.length > 0 ? Math.sqrt(arr.reduce((sum, v) => sum + v * v, 0) / arr.length) : 0;

export const diff = (a: number[], b: number[]): number[] => {
  const n = Math.min(a.length, b.length);
  return Array.from({ length: n }, (_, i) => a[i] - b[i]);
};

/** 过中点上升沿测频率，按高电平样本占比算占空比。 */
export function signalFreqDuty(arr: number[], dt: number): { hz: number; duty: number } {
  if (arr.length < 4 || dt <= 0) return { hz: 0, duty: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (const v of arr) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max - min < 1e-6) return { hz: 0, duty: max > 0 ? 100 : 0 };
  const level = (min + max) / 2;
  const rising: number[] = [];
  let high = 0;
  for (let i = 0; i < arr.length; i += 1) {
    if (arr[i] >= level) high += 1;
    if (i > 0 && arr[i - 1] < level && arr[i] >= level) rising.push(i);
  }
  let hz = 0;
  if (rising.length >= 2) {
    const period = (rising[rising.length - 1] - rising[0]) / (rising.length - 1);
    if (period > 0) hz = 1 / (period * dt);
  }
  return { hz, duty: (high / arr.length) * 100 };
}
