import { describe, expect, it } from 'vitest';
// @ts-ignore 纯 ESM 脚本，无类型声明
import { assemble51 } from '../scripts/asm51.mjs';
import type { CircuitDoc } from '../src/model/types';
import { comp, createDoc, type LinkSpec } from '../src/examples/helpers';
import { buildMcs51LcdKeypadExample, buildMcs51TimerExample, buildMcs51UartExample } from '../src/examples';
import { DigitalEngine } from '../src/engines/digital/engine';

function toHex(bytes: number[]): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const body = [chunk.length, (i >> 8) & 0xff, i & 0xff, 0x00, ...chunk];
    const sum = body.reduce((a, b) => a + b, 0) & 0xff;
    const hex = [...body, (0x100 - sum) & 0xff].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
    lines.push(`:${hex}`);
  }
  lines.push(':00000001FF');
  return lines.join('\n');
}

function firmwareDoc(id: string, source: string, mode: string): CircuitDoc {
  const mcu = comp('MCU1', 'MCU51', 0, 0, 'MCU1');
  const lcd = comp('LCD1', 'LCD1602', 600, 0, 'LCD1', { mode });
  const links: LinkSpec[] = [
    { from: ['MCU1', 'P2.0'], to: ['LCD1', 'RS'] },
    { from: ['MCU1', 'P2.1'], to: ['LCD1', 'RW'] },
    { from: ['MCU1', 'P2.2'], to: ['LCD1', 'E'] },
    ...Array.from({ length: 8 }, (_, i) => ({ from: ['MCU1', `P0.${i}`] as [string, string], to: ['LCD1', `D${i}`] as [string, string] })),
  ];
  const doc = createDoc(id, 'mcs51', id, '', [mcu, lcd], links);
  const image = Array.from(assemble51(source) as Uint8Array);
  doc.firmware = { name: `${id}.hex`, hex: toHex(image), size: image.length };
  return doc;
}

const LCD_8BIT = `
.ORG 0x0000
MOV P2,#0FFH
MOV A,#38H
LCALL CMD
MOV A,#0CH
LCALL CMD
MOV A,#01H
LCALL CMD
MOV A,#06H
LCALL CMD
MOV A,#48H
LCALL DAT
MOV A,#69H
LCALL DAT
SJMP $
.ORG 0x0030
CMD:
  CLR P2.0
  CLR P2.1
  MOV P0,A
  SETB P2.2
  NOP
  CLR P2.2
  RET
.ORG 0x0040
DAT:
  SETB P2.0
  CLR P2.1
  MOV P0,A
  SETB P2.2
  NOP
  CLR P2.2
  RET
`;

const LCD_4BIT = `
.ORG 0x0000
MOV P2,#0FFH
MOV R0,#0
MOV A,#33H
LCALL WRITE4
MOV A,#32H
LCALL WRITE4
MOV A,#28H
LCALL WRITE4
MOV A,#0CH
LCALL WRITE4
MOV A,#01H
LCALL WRITE4
MOV A,#06H
LCALL WRITE4
MOV R0,#1
MOV A,#41H
LCALL WRITE4
SJMP $
.ORG 0x0040
WRITE4:
  MOV R2,A
  MOV A,R0
  JZ W_CMD
  SETB P2.0
  SJMP W_HI
W_CMD:
  CLR P2.0
W_HI:
  CLR P2.1
  MOV A,R2
  ANL A,#0F0H
  MOV P0,A
  SETB P2.2
  NOP
  CLR P2.2
  MOV A,R2
  SWAP A
  ANL A,#0F0H
  MOV P0,A
  SETB P2.2
  NOP
  CLR P2.2
  RET
`;

describe('LCD1602 HD44780', () => {
  it('8 位模式初始化并显示 Hi', () => {
    const doc = firmwareDoc('lcd8', LCD_8BIT, '8bit');
    const engine = new DigitalEngine(doc);
    for (let i = 0; i < 5; i += 1) engine.tick(0.002);
    const lcd = engine.peripherals().LCD1?.lcd;
    console.log('[lcd8]', lcd?.lines);
    expect(lcd?.lines[0].startsWith('Hi')).toBe(true);
    expect(lcd?.displayOn).toBe(true);
  });

  it('4 位模式（半字节时序）显示 A', () => {
    const doc = firmwareDoc('lcd4', LCD_4BIT, '4bit');
    const engine = new DigitalEngine(doc);
    for (let i = 0; i < 5; i += 1) engine.tick(0.002);
    const lcd = engine.peripherals().LCD4?.lcd ?? engine.peripherals().LCD1?.lcd;
    console.log('[lcd4]', lcd?.lines);
    expect(lcd?.lines[0].startsWith('A')).toBe(true);
  });
});

describe('51 外设联动', () => {
  it('定时器中断让 P1 口递增计数', () => {
    const engine = new DigitalEngine(buildMcs51TimerExample());
    const values = new Set<number>();
    for (let i = 0; i < 20; i += 1) {
      engine.tick(0.01);
      const snap = engine.mcuSnapshot();
      if (snap) values.add(snap.state.latches[1]);
    }
    console.log('[timer] P1 序列', [...values].slice(0, 8));
    expect(values.size).toBeGreaterThan(3);
  });

  it('UART 接收字节并通过中断回显', () => {
    const engine = new DigitalEngine(buildMcs51UartExample());
    for (let i = 0; i < 10; i += 1) engine.tick(0.002);
    const hello = String.fromCharCode(...engine.takeSerial());
    expect(hello).toContain('Hello 8051');

    for (const ch of 'Hi') engine.receiveSerial('MCU1', ch.charCodeAt(0));
    for (let i = 0; i < 10; i += 1) engine.tick(0.002);
    const echo = String.fromCharCode(...engine.takeSerial());
    console.log('[uart] echo =', JSON.stringify(echo));
    expect(echo).toContain('Hi');
  });

  it('P1 准双向口：外部按键可以把弱上拉拉低', () => {
    const mcu = comp('MCU1', 'MCU51', 0, 0, 'MCU1');
    const button = comp('SW1', 'BUTTON', 500, 0, 'SW1');
    button.state = { pressed: true };
    const doc = createDoc(
      'quasi',
      'mcs51',
      'quasi',
      '',
      [mcu, button],
      [{ from: ['MCU1', 'P1.0'], to: ['SW1', 'OUT'] }],
    );
    const image = Array.from(
      assemble51(`
.ORG 0x0000
MOV A,P1
MOV P2,A
SJMP $
`) as Uint8Array,
    );
    doc.firmware = { name: 'quasi.hex', hex: toHex(image), size: image.length };
    const engine = new DigitalEngine(doc);
    engine.tick(0.003);
    const pins = engine.snapshot().pinLevels;
    console.log('[quasi] P1.0 =', pins['MCU1:P1.0'], 'P2.0 =', pins['MCU1:P2.0']);
    expect(pins['MCU1:P2.0']).toBe(0);
  });

  it('P0 开漏：锁存 1 时引脚为高阻', () => {
    const mcu = comp('MCU1', 'MCU51', 0, 0, 'MCU1');
    const doc = createDoc('od', 'mcs51', 'od', '', [mcu], []);
    const image = Array.from(
      assemble51(`
.ORG 0x0000
MOV P0,#0FFH
SJMP $
`) as Uint8Array,
    );
    doc.firmware = { name: 'od.hex', hex: toHex(image), size: image.length };
    const engine = new DigitalEngine(doc);
    engine.tick(0.001);
    expect(engine.snapshot().pinLevels['MCU1:P0.0']).toBe('z');
  });

  it('INT0 下降沿触发外部中断并执行 ISR', () => {
    const mcu = comp('MCU1', 'MCU51', 0, 0, 'MCU1');
    const button = comp('SW1', 'BUTTON', 500, 0, 'SW1');
    const doc = createDoc(
      'int0',
      'mcs51',
      'int0',
      '',
      [mcu, button],
      [{ from: ['MCU1', 'P3.2'], to: ['SW1', 'OUT'] }],
    );
    const image = Array.from(
      assemble51(`
.ORG 0x0000
LJMP MAIN
.ORG 0x0003
CPL P1.0
RETI
.ORG 0x0040
MAIN:
  MOV TCON,#01H
  SETB EX0
  SETB EA
  SJMP $
`) as Uint8Array,
    );
    doc.firmware = { name: 'int0.hex', hex: toHex(image), size: image.length };
    const engine = new DigitalEngine(doc);
    engine.tick(0.002);
    expect((engine.mcuSnapshot()?.state.latches[1] ?? 0) & 1).toBe(1);
    engine.setControls([{ ...button, state: { pressed: true } }]);
    engine.tick(0.002);
    console.log('[int0] P1 锁存 =', (engine.mcuSnapshot()?.state.latches[1] ?? 0).toString(16));
    expect((engine.mcuSnapshot()?.state.latches[1] ?? 0) & 1).toBe(0);
  });

  it('LCD + 矩阵键盘示例：按键显示到第二行并串口回显', () => {
    const doc = buildMcs51LcdKeypadExample();
    const keypad = doc.components.find((c) => c.type === 'MATRIX_KEYPAD');
    if (keypad) keypad.state = { keys: [0] };
    const engine = new DigitalEngine(doc);
    for (let i = 0; i < 30; i += 1) engine.tick(0.005);
    const view = engine.peripherals();
    const lcd = Object.values(view).find((v) => v.lcd)?.lcd;
    console.log('[lcd-keypad]', lcd?.lines, 'serial=', String.fromCharCode(...engine.takeSerial()));
    expect(lcd?.lines[0]).toContain('51 KEYPAD');
    expect(lcd?.lines[1]).toContain('1');
  });
});
