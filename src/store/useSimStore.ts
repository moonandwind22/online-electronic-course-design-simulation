import { create } from 'zustand';
import type { LogicLevel, PeripheralView, Stm32View } from '../model/types';

export type { PeripheralView } from '../model/types';

export interface WaveSample {
  name: string;
  samples: number[];
}

export interface SimLogLine {
  t: number;
  level: 'info' | 'ok' | 'warn';
  text: string;
}

export interface McuView {
  componentId: string;
  pc: number;
  a: number;
  b: number;
  psw: number;
  sp: number;
  dptr: number;
  cycles: number;
  latches: number[];
  pins: number[];
  codeSize: number;
  unsupported: number[];
  sfr?: {
    tcon: number;
    tmod: number;
    scon: number;
    ie: number;
    ip: number;
    th0: number;
    tl0: number;
    th1: number;
    tl1: number;
  };
  interruptActive?: boolean;
  rxPending?: number;
}

export interface ScopeState {
  ch1: number[];
  ch2: number[];
  vmax: number;
  label1: string;
  label2: string;
  /** 每个采样点对应的仿真时间（秒）。 */
  timePerSample: number;
}

export interface MeterState {
  nets: Array<{ name: string; v: number }>;
  currents: Array<{ id: string; label: string; a: number }>;
}

const emptyScope = (): ScopeState => ({
  ch1: [],
  ch2: [],
  vmax: 12,
  label1: 'CH1 VOUT',
  label2: 'CH2 VIN',
  timePerSample: 1e-3,
});

const WAVE_LENGTH = 240;

interface SimState {
  running: boolean;
  speed: number;
  time: number;
  events: number;
  resetToken: number;
  nets: Array<{ name: string; level: LogicLevel }>;
  netLevels: Record<string, LogicLevel>;
  pinLevels: Record<string, LogicLevel>;
  buzzerFreqs: Record<string, number>;
  frequencies: Array<{ name: string; hz: number }>;
  waveforms: WaveSample[];
  scope: ScopeState;
  meters: MeterState;
  peripherals: Record<string, PeripheralView>;
  mcu: McuView | null;
  stm32: Stm32View | null;
  serial: string;
  log: SimLogLine[];
  setRunning: (running: boolean) => void;
  toggleRunning: () => void;
  setSpeed: (speed: number) => void;
  reset: () => void;
  applyTick: (payload: {
    time: number;
    events: number;
    nets: Array<{ name: string; level: LogicLevel }>;
    netLevels: Record<string, LogicLevel>;
    pinLevels: Record<string, LogicLevel>;
    waves: WaveSample[];
    peripherals?: Record<string, PeripheralView>;
  }) => void;
  /** 只刷新电平与统计，不动逻辑分析仪波形（用于按键等局部交互）。 */
  applyLevels: (payload: {
    time: number;
    events: number;
    nets: Array<{ name: string; level: LogicLevel }>;
    netLevels: Record<string, LogicLevel>;
    pinLevels: Record<string, LogicLevel>;
    peripherals?: Record<string, PeripheralView>;
  }) => void;
  appendScope: (
    ch1: number[],
    ch2: number[],
    vmax: number,
    labels?: [string, string],
    timePerSample?: number,
  ) => void;
  setPeripherals: (peripherals: Record<string, PeripheralView>) => void;
  setMeters: (meters: MeterState) => void;
  setBuzzerFreqs: (freqs: Record<string, number>) => void;
  setFrequencies: (frequencies: Array<{ name: string; hz: number }>) => void;
  advanceTime: (time: number) => void;
  setMcu: (mcu: McuView | null) => void;
  setStm32: (stm32: Stm32View | null) => void;
  appendSerial: (text: string) => void;
  clearSerial: () => void;
  logLine: (text: string, level?: SimLogLine['level'], t?: number) => void;
  clearLog: () => void;
}

export const useSimStore = create<SimState>()((set, get) => ({
  running: false,
  speed: 1,
  time: 0,
  events: 0,
  resetToken: 0,
  nets: [],
  netLevels: {},
  pinLevels: {},
  buzzerFreqs: {},
  frequencies: [],
  waveforms: [],
  scope: emptyScope(),
  meters: { nets: [], currents: [] },
  peripherals: {},
  mcu: null,
  stm32: null,
  serial: '',
  log: [],

  setRunning: (running) => set({ running }),
  toggleRunning: () => set((s) => ({ running: !s.running })),
  setSpeed: (speed) => set({ speed }),
  reset: () =>
    set((s) => ({
      running: false,
      time: 0,
      events: 0,
      resetToken: s.resetToken + 1,
      nets: [],
      netLevels: {},
      pinLevels: {},
      buzzerFreqs: {},
      frequencies: [],
      waveforms: [],
      scope: emptyScope(),
      meters: { nets: [], currents: [] },
      peripherals: {},
      mcu: null,
      stm32: null,
      serial: '',
    })),

  applyTick: ({ time, events, nets, netLevels, pinLevels, waves, peripherals }) => {
    const prev = get().waveforms;
    const waveforms = waves.map((w) => {
      const old = prev.find((p) => p.name === w.name);
      const samples = old ? [...old.samples, ...w.samples] : [...w.samples];
      return { name: w.name, samples: samples.slice(-WAVE_LENGTH) };
    });
    set({
      time,
      events,
      nets,
      netLevels,
      pinLevels,
      waveforms,
      ...(peripherals ? { peripherals } : {}),
    });
  },

  applyLevels: ({ time, events, nets, netLevels, pinLevels, peripherals }) => {
    set({
      time,
      events,
      nets,
      netLevels,
      pinLevels,
      ...(peripherals ? { peripherals } : {}),
    });
  },

  setPeripherals: (peripherals) => set({ peripherals }),
  setMeters: (meters) => set({ meters }),

  setBuzzerFreqs: (freqs) => set({ buzzerFreqs: freqs }),
  setFrequencies: (frequencies) => set({ frequencies }),

  appendScope: (ch1, ch2, vmax, labels, timePerSample) => {
    if (ch1.length === 0) return;
    const prev = get().scope;
    set({
      scope: {
        ch1: [...prev.ch1, ...ch1].slice(-WAVE_LENGTH),
        ch2: [...prev.ch2, ...ch2].slice(-WAVE_LENGTH),
        vmax: Math.max(vmax, 1),
        label1: labels?.[0] ?? prev.label1,
        label2: labels?.[1] ?? prev.label2,
        timePerSample: timePerSample ?? prev.timePerSample,
      },
    });
  },

  advanceTime: (time) => set({ time }),

  setMcu: (mcu) => set({ mcu }),
  setStm32: (stm32) => set({ stm32 }),

  appendSerial: (text) => set((s) => ({ serial: (s.serial + text).slice(-8000) })),
  clearSerial: () => set({ serial: '' }),

  logLine: (text, level = 'info', t) => {
    const time = t ?? get().time;
    set((s) => ({ log: [...s.log.slice(-199), { t: time, level, text }] }));
  },

  clearLog: () => set({ log: [] }),
}));
