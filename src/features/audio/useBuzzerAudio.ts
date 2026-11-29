import { useEffect, useRef } from 'react';
import type { LogicLevel } from '../../model/types';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { getBuzzerAudioContext, primeBuzzerAudio } from './buzzerAudio';

interface ToneNode {
  osc: OscillatorNode;
  gain: GainNode;
  level?: LogicLevel;
}

/**
 * 蜂鸣器发声：
 * - 有源蜂鸣器：IN 为高时输出固定 2 kHz。
 * - 无源蜂鸣器：按输入方波频率输出音调；低于 20 Hz 时改为边沿咔哒声。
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
          node.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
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
        osc.type = 'square';
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        node = { osc, gain };
        nodes.current.set(buzzer.id, node);
      }

      const level = pinLevels[`${buzzer.id}:IN`];
      if (buzzer.type === 'BUZZER') {
        const on = level === 1;
        node.gain.gain.setTargetAtTime(on ? 0.03 : 0, ctx.currentTime, 0.01);
        if (on) node.osc.frequency.setTargetAtTime(2000, ctx.currentTime, 0.01);
        continue;
      }

      const freq = freqs[buzzer.id] ?? 0;
      const audible = freq >= 20 && freq <= 20_000;
      node.gain.gain.setTargetAtTime(audible ? 0.04 : 0, ctx.currentTime, 0.01);
      if (audible) node.osc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.01);

      if (!audible && level !== node.level) {
        if (node.level !== undefined) {
          const click = ctx.createOscillator();
          const clickGain = ctx.createGain();
          click.type = 'square';
          click.frequency.value = 1200;
          clickGain.gain.setValueAtTime(0.025, ctx.currentTime);
          clickGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.02);
          click.connect(clickGain);
          clickGain.connect(ctx.destination);
          click.start();
          click.stop(ctx.currentTime + 0.03);
        }
        node.level = level;
      }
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
