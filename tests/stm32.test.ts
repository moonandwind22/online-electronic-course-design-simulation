import { describe, expect, it } from 'vitest';
import { buildStm32Example, buildStm32UartExample } from '../src/examples';
import { DigitalEngine } from '../src/engines/digital/engine';
import { validateStm32Hex } from '../src/engines/stm32/hex';
import { UART_STM32_HEX } from '../src/examples/firmware';

describe('STM32F103 WASM 内核', () => {
  it('烧录 blink_stm32.hex 后 PC13 翻转', async () => {
    const engine = new DigitalEngine(buildStm32Example());
    await engine.whenStm32Ready();
    const snapshot = engine.stm32Snapshot();
    expect(snapshot?.ready).toBe(true);
    expect(snapshot?.pc ?? 0).toBeGreaterThanOrEqual(0x08000000);

    const levels = new Set<number>();
    for (let i = 0; i < 160; i += 1) {
      engine.tick(0.001);
      const level = engine.stm32Snapshot()?.gpio.PC13 ?? 0;
      levels.add(level);
    }
    console.log('[stm32 blink] PC13 电平集合', [...levels], 'inst', engine.stm32Snapshot()?.instCount);
    expect(levels.size).toBeGreaterThan(1);
    const systick = engine.stm32Snapshot()?.systick;
    console.log('[stm32 systick]', systick);
    expect(systick).toBeDefined();
    expect(systick?.ctrl ?? 0).toBeGreaterThanOrEqual(0);
    engine.dispose();
  }, 30000);

  it('UART 固件先打印 Hello，再回显终端输入', async () => {
    const engine = new DigitalEngine(buildStm32UartExample());
    await engine.whenStm32Ready();
    engine.tick(0.02);
    const boot = String.fromCharCode(...engine.takeSerial());
    console.log('[stm32 uart] boot =', JSON.stringify(boot));
    expect(boot).toContain('Hello STM32');

    for (const ch of 'Hi') engine.receiveSerial('MCU1', ch.charCodeAt(0));
    engine.tick(0.02);
    const echo = String.fromCharCode(...engine.takeSerial());
    console.log('[stm32 uart] echo =', JSON.stringify(echo));
    expect(echo).toContain('Hi');
    engine.dispose();
  }, 30000);

  it('HEX 校验接受 0x08000000 地址并拒绝超 Flash 地址', () => {
    const info = validateStm32Hex(UART_STM32_HEX);
    expect(info.errors).toEqual([]);
    expect(info.minAddress).toBe(0x08000000);
    expect(info.size).toBeGreaterThan(0);
    expect(info.maxAddress).toBeLessThan(0x08010000);

    const bad = UART_STM32_HEX.replace(':020000040800F2', ':020000040900F1');
    expect(validateStm32Hex(bad).errors.length).toBeGreaterThan(0);

    expect(validateStm32Hex('A'.repeat(256 * 1024 + 1)).errors[0]).toContain('256 KB');
  });
});
