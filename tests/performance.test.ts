import { describe, expect, it } from 'vitest';
import { DigitalEngine } from '../src/engines/digital/engine';
import { comp, createDoc } from '../src/examples/helpers';
import type { LinkSpec } from '../src/examples/helpers';

describe('性能基准', () => {
  it('120 个数字器件、10 kHz 时钟下每帧仿真耗时低于 33 ms', () => {
    const clock = comp('CLK', 'CLOCK', 0, 0, 'CLK', { freq: 10000 });
    const chips = Array.from({ length: 120 }, (_, i) => comp(`U${i}`, '74LS00', 200 + i * 10, 100, `U${i}`));
    const links: LinkSpec[] = chips.map((chip) => ({
      from: ['CLK', 'OUT'],
      to: [chip.id, '1A'],
    }));
    const doc = createDoc('perf', 'digital', '120 器件性能基准', '', [clock, ...chips], links);
    const engine = new DigitalEngine(doc);

    const frames = 60;
    const start = performance.now();
    for (let i = 0; i < frames; i += 1) engine.tick(1 / 60);
    const elapsed = performance.now() - start;
    const perFrame = elapsed / frames;
    console.log(`[perf] 120 器件 · ${perFrame.toFixed(2)} ms/帧 · 总计 ${elapsed.toFixed(1)} ms`);
    expect(perFrame).toBeLessThan(33.3);
  }, 30000);
});
