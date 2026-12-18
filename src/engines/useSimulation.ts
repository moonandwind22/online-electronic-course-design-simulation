import { useEffect, useMemo, useRef } from 'react';
import { DigitalEngine } from './digital/engine';
import type { AnalogEngine } from './analog/engine';
import type { LogicLevel } from '../model/types';
import { useCircuitStore } from '../store/useCircuitStore';
import { useSimStore } from '../store/useSimStore';
import { useUiStore } from '../store/useUiStore';
import { setActiveDigitalEngine } from './runtime';

const toWaveValue = (level: LogicLevel): number => (level === 1 ? 1 : level === 0 ? 0 : 0.5);

type EngineKind = 'digital' | 'analog' | null;

export function useSimulation(): void {
  const doc = useCircuitStore((s) => s.doc);
  const running = useSimStore((s) => s.running);
  const speed = useSimStore((s) => s.speed);
  const resetToken = useSimStore((s) => s.resetToken);
  const engineRef = useRef<DigitalEngine | AnalogEngine | null>(null);
  const kindRef = useRef<EngineKind>(null);
  const lastCountRef = useRef<number | null>(null);
  const analogFailureRef = useRef<string>('');
  const stm32ErrorRef = useRef<string>('');

  const signature = useMemo(() => {
    // 模拟域的开关状态由 brownout load() 静态读取，必须参与重建；数字域则增量同步。
    const stateful = doc.domain === 'analog' || doc.domain === 'power';
    return JSON.stringify({
      domain: doc.domain,
      components: doc.components.map((c) => [c.id, c.type, c.params, stateful ? c.state : undefined]),
      wires: doc.wires.map((w) => [w.id, w.from, w.to, w.netLabel]),
      firmware: doc.firmware?.hex ?? '',
      sim: doc.sim ?? null,
    });
  }, [doc]);

  const controlSignature = useMemo(
    () =>
      JSON.stringify(
        doc.components
          .filter(
            (c) =>
              c.type === 'SWITCH' ||
              c.type === 'LOGIC_SWITCH' ||
              c.type === 'BUTTON' ||
              c.type === 'BUTTON_NC' ||
              c.type === 'DIP_SWITCH' ||
              c.type === 'MATRIX_KEYPAD',
          )
          .map((c) => [c.id, c.state]),
      ),
    [doc],
  );

  useEffect(() => {
    const sim = useSimStore.getState();
    sim.reset();
    useUiStore.getState().setScopeHistory(null);
    useUiStore.getState().setLogicHistory(null);
    lastCountRef.current = null;
    analogFailureRef.current = '';
    stm32ErrorRef.current = '';
    let cancelled = false;

    if (doc.domain === 'analog' || doc.domain === 'power') {
      kindRef.current = 'analog';
      engineRef.current = null;
      setActiveDigitalEngine(null);
      // brownout 较大，按需动态加载，保持首屏包体在目标范围内。
      void import('./analog/engine').then(({ AnalogEngine }) => {
        if (cancelled) return;
        const analog = new AnalogEngine(doc);
        engineRef.current = analog;
        useSimStore.getState().setMeters({
          nets: analog.netVoltages(),
          currents: analog.elementCurrents(),
        });
      });
      return () => {
        cancelled = true;
      };
    }

    if (doc.domain !== 'digital' && doc.domain !== 'mcs51' && doc.domain !== 'stm32') {
      kindRef.current = null;
      engineRef.current = null;
      setActiveDigitalEngine(null);
      return;
    }

    kindRef.current = 'digital';
    const engine = new DigitalEngine(doc);
    engineRef.current = engine;
    setActiveDigitalEngine(engine);
    const snap = engine.snapshot();
    sim.applyTick({
      time: snap.time,
      events: snap.events,
      nets: snap.nets,
      netLevels: snap.netLevels,
      pinLevels: snap.pinLevels,
      waves: [],
      peripherals: engine.peripherals(),
    });
    sim.setStm32(engine.stm32Snapshot());
    return () => {
      engine.dispose();
      setActiveDigitalEngine(null);
    };
  }, [signature]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.reset();
    useUiStore.getState().setScopeHistory(null);
    useUiStore.getState().setLogicHistory(null);
    lastCountRef.current = null;
    if (kindRef.current === 'digital') {
      const digital = engine as DigitalEngine;
      const snap = digital.snapshot();
      useSimStore.getState().applyTick({
        time: snap.time,
        events: snap.events,
        nets: snap.nets,
        netLevels: snap.netLevels,
        pinLevels: snap.pinLevels,
        waves: [],
        peripherals: digital.peripherals(),
      });
      useSimStore.getState().setStm32(digital.stm32Snapshot());
    } else if (kindRef.current === 'analog') {
      const analog = engine as AnalogEngine;
      useSimStore.getState().setMeters({
        nets: analog.netVoltages(),
        currents: analog.elementCurrents(),
      });
    }
  }, [resetToken]);

  // 开关/按键状态变化时增量同步到已有引擎，不重建电路、不清零仿真时间。
  useEffect(() => {
    if (kindRef.current !== 'digital') return;
    const engine = engineRef.current as DigitalEngine | null;
    if (!engine) return;
    engine.setControls(useCircuitStore.getState().doc.components);
    const snap = engine.snapshot();
    useSimStore.getState().applyLevels({
      time: snap.time,
      events: snap.events,
      nets: snap.nets,
      netLevels: snap.netLevels,
      pinLevels: snap.pinLevels,
      peripherals: engine.peripherals(),
    });
    useSimStore.getState().setStm32(engine.stm32Snapshot());
  }, [controlSignature]);

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let lastPush = 0;
    let lastMeterPush = 0;

    const loop = (now: number) => {
      const dtReal = Math.min(0.1, (now - last) / 1000);
      last = now;
      const engine = engineRef.current;
      if (!engine) {
        raf = requestAnimationFrame(loop);
        return;
      }

      if (kindRef.current === 'analog') {
        const analog = engine as AnalogEngine;
        const steps = Math.max(1, Math.min(6000, Math.round(analog.config.frameSteps * speed)));
        analog.tickSteps(steps);
        const samples = analog.takeSamples();
        useSimStore
          .getState()
          .appendScope(samples.ch1, samples.ch2, analog.maxVoltage, [analog.label1, analog.label2], analog.config.sampleInterval);
        useSimStore.getState().advanceTime(analog.elapsed);

        if (now - lastMeterPush > 100) {
          lastMeterPush = now;
          useSimStore.getState().setMeters({
            nets: analog.netVoltages(),
            currents: analog.elementCurrents(),
          });
        }

        const failures = analog.failures();
        const failureText = failures.join('；');
        if (failureText && failureText !== analogFailureRef.current) {
          analogFailureRef.current = failureText;
          useSimStore.getState().logLine(`模拟求解告警：${failureText}`, 'warn', analog.elapsed);
        } else if (!failureText) {
          analogFailureRef.current = '';
        }
        raf = requestAnimationFrame(loop);
        return;
      }

      const digital = engine as DigitalEngine;
      const steps = Math.max(1, Math.ceil((dtReal * speed) / 0.02));
      const stepDt = (dtReal * speed) / steps;
      for (let i = 0; i < steps; i += 1) digital.tick(stepDt);

      if (now - lastPush > 60) {
        lastPush = now;
        const snap = digital.snapshot();
        const signals = digital.signalNets(8);
        const waves = signals.map((name) => ({
          name,
          samples: [toWaveValue(digital.netLevelByName(name))],
        }));
        useSimStore.getState().applyTick({
          time: snap.time,
          events: snap.events,
          nets: snap.nets,
          netLevels: snap.netLevels,
          pinLevels: snap.pinLevels,
          waves,
          peripherals: digital.peripherals(),
        });

        const buzzerFreqs: Record<string, number> = {};
        for (const comp of useCircuitStore.getState().doc.components) {
          if (comp.type === 'PASSIVE_BUZZER') {
            buzzerFreqs[comp.id] = digital.netFrequencyAt(comp.id, 'IN');
          }
        }
        useSimStore.getState().setBuzzerFreqs(buzzerFreqs);
        useSimStore.getState().setFrequencies(
          signals.map((name) => ({ name, hz: digital.netFrequencyByName(name) })),
        );

        const mcu = digital.mcuSnapshot();
        if (mcu) {
          useSimStore.getState().setMcu({
            componentId: mcu.componentId,
            pc: mcu.state.pc,
            a: mcu.state.a,
            b: mcu.state.b,
            psw: mcu.state.psw,
            sp: mcu.state.sp,
            dptr: mcu.state.dptr,
            cycles: mcu.state.cycles,
            latches: mcu.state.latches,
            pins: mcu.state.pins,
            codeSize: mcu.state.codeSize,
            unsupported: mcu.state.unsupported,
            sfr: mcu.state.sfr,
            interruptActive: mcu.state.interruptActive,
            rxPending: mcu.state.rxPending,
          });
        }
        const stm32 = digital.stm32Snapshot();
        if (stm32) {
          useSimStore.getState().setStm32(stm32);
          if (stm32.error && stm32.error !== stm32ErrorRef.current) {
            stm32ErrorRef.current = stm32.error;
            useSimStore.getState().logLine(`STM32 内核：${stm32.error}`, 'warn', snap.time);
          }
        }
        const tx = digital.takeSerial();
        if (tx.length > 0) {
          useSimStore.getState().appendSerial(String.fromCharCode(...tx));
        }

        const counter = doc.components.find((c) => c.type === '74LS161');
        if (counter) {
          const bit = (pin: string) => (snap.pinLevels[`${counter.id}:${pin}`] === 1 ? 1 : 0);
          const value = bit('QA') | (bit('QB') << 1) | (bit('QC') << 2) | (bit('QD') << 3);
          if (value !== lastCountRef.current) {
            lastCountRef.current = value;
            useSimStore.getState().logLine(`${counter.label} 计数值 = ${value}`, 'ok', snap.time);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, speed, doc]);
}
