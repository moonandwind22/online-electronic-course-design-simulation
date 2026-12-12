import { describe, expect, it } from 'vitest';
import {
  buildPowerBoostExample,
  buildPowerBridgeExample,
  buildPowerBuckBoostExample,
  buildPowerExample,
  buildPowerHalfWaveExample,
  buildPowerInverterExample,
  buildPowerThreePhaseBridgeExample,
} from '../src/examples';
import { AnalogEngine } from '../src/engines/analog/engine';

const average = (values: number[]): number =>
  values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;

describe('电力电子拓扑 · brownout 功率级', () => {
  it('Buck 12V / 44% → 约 5V', () => {
    const engine = new AnalogEngine(buildPowerExample());
    engine.tickSteps(12_000);
    const vout = engine.measureVoltage;
    console.log('[buck] Vout =', vout.toFixed(3), 'V');
    expect(vout).toBeGreaterThan(4.5);
    expect(vout).toBeLessThan(5.5);
    expect(engine.failures()).toEqual([]);
    expect(engine.label1).toBe('CH1 VOUT');
  });

  it('Boost 5V / 50% → 约 9.5V', () => {
    const engine = new AnalogEngine(buildPowerBoostExample());
    engine.tickSteps(15_000);
    const vout = engine.measureVoltage;
    console.log('[boost] Vout =', vout.toFixed(3), 'V');
    expect(vout).toBeGreaterThan(8.5);
    expect(vout).toBeLessThan(10.5);
    expect(engine.failures()).toEqual([]);
  });

  it('单相半波整流 Vavg ≈ Vpk/π', () => {
    const engine = new AnalogEngine(buildPowerHalfWaveExample());
    engine.tickSteps(6_000);
    const samples: number[] = [];
    for (let i = 0; i < 4_000; i += 1) {
      engine.tickSteps(1);
      samples.push(engine.measureVoltage);
    }
    const vavg = average(samples);
    console.log('[halfwave] Vavg =', vavg.toFixed(3), 'V');
    expect(vavg).toBeGreaterThan(3.0);
    expect(vavg).toBeLessThan(4.1);
    expect(engine.failures()).toEqual([]);
  });

  it('单相桥式整流 + 电容滤波输出约 10V', () => {
    const engine = new AnalogEngine(buildPowerBridgeExample());
    engine.tickSteps(8_000);
    const samples: number[] = [];
    for (let i = 0; i < 4_000; i += 1) {
      engine.tickSteps(1);
      samples.push(engine.measureVoltage);
    }
    const vavg = average(samples);
    console.log('[bridge] Vavg =', vavg.toFixed(3), 'V');
    expect(vavg).toBeGreaterThan(8.5);
    expect(vavg).toBeLessThan(11.5);
    expect(engine.failures()).toEqual([]);
  });

  it('单相全桥逆变输出 ±12V 方波（CH1−CH2）', () => {
    const engine = new AnalogEngine(buildPowerInverterExample());
    engine.tickSteps(2_000);
    let max = -Infinity;
    let min = Infinity;
    for (let i = 0; i < 3_000; i += 1) {
      engine.tickSteps(1);
      const differential = engine.measureVoltage - engine.sourceVoltage;
      max = Math.max(max, differential);
      min = Math.min(min, differential);
    }
    console.log('[inverter] Vab min/max =', min.toFixed(2), max.toFixed(2));
    expect(max).toBeGreaterThan(8);
    expect(min).toBeLessThan(-8);
    expect(engine.failures()).toEqual([]);
  });

  it('Buck-Boost 5V / 70% → 约 −10V', () => {
    const engine = new AnalogEngine(buildPowerBuckBoostExample());
    engine.tickSteps(20_000);
    const vout = engine.measureVoltage;
    console.log('[buckboost] Vout =', vout.toFixed(3), 'V');
    expect(vout).toBeLessThan(-8.5);
    expect(vout).toBeGreaterThan(-14);
    expect(engine.failures()).toEqual([]);
  });

  it('三相桥式整流输出约 18V', () => {
    const engine = new AnalogEngine(buildPowerThreePhaseBridgeExample());
    engine.tickSteps(10_000);
    const samples: number[] = [];
    for (let i = 0; i < 4_000; i += 1) {
      engine.tickSteps(1);
      samples.push(engine.measureVoltage - engine.sourceVoltage);
    }
    const vavg = average(samples);
    console.log('[three-phase] Vavg =', vavg.toFixed(3), 'V');
    expect(vavg).toBeGreaterThan(13);
    expect(vavg).toBeLessThan(23);
    expect(engine.failures()).toEqual([]);
  });
});
