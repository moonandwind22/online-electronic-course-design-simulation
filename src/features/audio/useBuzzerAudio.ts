import { useEffect, useRef } from 'react';
import type { LogicLevel } from '../../model/types';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { getBuzzerAudioContext, primeBuzzerAudio } from './buzzerAudio';

interface ToneNode {
  osc: OscillatorNode;
  gain: GainNode;
  level?: LogicLevel;
  freq?: number;
}

let musicBoxWave: PeriodicWave | null = null;

/** 八音盒风格波形：基频 + 少量二/三次谐波与高频泛音。 */
function getMusicBoxWave(ctx: AudioContext): PeriodicWave {
  if (!musicBoxWave) {
    const count = 20;
    const real = new Float32Array(count);
    const imag = new Float32Array(count);
    const amps = [0, 1, 0.18, 0.48, 0.12, 0.3, 0.07, 0.2, 0.05, 0.13, 0.04, 0.09, 0.025, 0.06, 0.02, 0.04, 0.015, 0.03, 0.01, 0.02];
    for (let i = 1; i < count; i += 1) imag[i] = amps[i] ?? 0;
    musicBoxWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }
  return musicBoxWave;
}

/**
 * 蜂鸣器发声：
 * - 有源蜂鸣器：IN 为高时输出固定 2 kHz。
 * - 无源蜂鸣器：按输入方波频率发声，采用八音盒式泛音与拨弦包络；
 *   低于 20 Hz 时改为短促的边沿音粒。
 */
export function useBuzzerAudio(): void {
  const running = useSimStore((s) => s.running);
  const freqs = useSimStore((s) => s.buzzerFreqs);
  const pinLevels = useSimStore((s) => s.pinLevels);
  const components = useCircuitStore((s) => s.doc.components);
  const nodes = useRef(new Map<string, ToneNode>());

  useEffect(() => {
    if (!running) {
      const ctx = getBuzzerAudioContext();
      if (ctx) {
        for (const node of nodes.current.values()) {
          node.gain.gain.cancelScheduledValues(ctx.currentTime);
          node.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
          node.freq = undefined;
          node.level = undefined;
        }
      }
      return;
    }
    const ctx = primeBuzzerAudio();
    if (!ctx) return;

    const buzzers = components.filter((c) => c.type === 'BUZZER' || c.type === 'PASSIVE_BUZZER');
    const activeIds = new Set(buzzers.map((b) => b.id));

    for (const buzzer of buzzers) {
      let node = nodes.current.get(buzzer.id);
      if (!node) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0;
        if (buzzer.type === 'PASSIVE_BUZZER') {
          osc.setPeriodicWave(getMusicBoxWave(ctx));
        } else {
          osc.type = 'square';
          osc.frequency.value = 2000;
        }
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        node = { osc, gain };
        nodes.current.set(buzzer.id, node);
      }

      const now = ctx.currentTime;
      const level = pinLevels[`${buzzer.id}:IN`];
      if (buzzer.type === 'BUZZER') {
        const on = level === 1;
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setTargetAtTime(on ? 0.03 : 0, now, 0.01);
        if (on) node.osc.frequency.setTargetAtTime(2000, now, 0.01);
        node.level = level;
        continue;
      }

      const freq = freqs[buzzer.id] ?? 0;
      const audible = freq >= 20 && freq <= 20_000;
      if (audible) {
        const changed =
          node.freq === undefined || Math.abs(node.freq - freq) > Math.max(1, freq * 0.02);
        if (changed) {
          // 拨弦包络：快速起音后衰减到持续音，频率变化时重新触发。
          node.gain.gain.cancelScheduledValues(now);
          node.gain.gain.setValueAtTime(0.0001, now);
          node.gain.gain.exponentialRampToValueAtTime(0.075, now + 0.006);
          node.gain.gain.exponentialRampToValueAtTime(0.022, now + 0.55);
          node.osc.frequency.cancelScheduledValues(now);
          node.osc.frequency.setValueAtTime(freq, now);
          node.freq = freq;
        }
      } else {
        node.freq = undefined;
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setTargetAtTime(0, now, 0.01);
        if (level !== node.level) {
          if (node.level !== undefined) {
            // 低频方波：用短促的音粒模拟八音盒拨片。
            const click = ctx.createOscillator();
            const clickGain = ctx.createGain();
            click.setPeriodicWave(getMusicBoxWave(ctx));
            click.frequency.value = 1200;
            clickGain.gain.setValueAtTime(0.0001, now);
            clickGain.gain.exponentialRampToValueAtTime(0.055, now + 0.003);
            clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
            click.connect(clickGain);
            clickGain.connect(ctx.destination);
            click.start(now);
            click.stop(now + 0.18);
          }
          node.level = level;
        }
        continue;
      }
      node.level = level;
    }

    for (const [id, node] of nodes.current) {
      if (activeIds.has(id)) continue;
      node.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      node.osc.stop(ctx.currentTime + 0.05);
      nodes.current.delete(id);
    }
  }, [running, freqs, pinLevels, components]);

  useEffect(
    () => () => {
      for (const node of nodes.current.values()) {
        try {
          node.osc.stop();
        } catch {
          // 已停止的振荡器忽略
        }
      }
      nodes.current.clear();
    },
    [],
  );
}
