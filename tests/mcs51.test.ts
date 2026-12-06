import { describe, expect, it } from 'vitest';
import { Mcs51 } from '../src/engines/mcs51/cpu';
import { parseIntelHex } from '../src/engines/mcs51/hex';
import { BLINK51_HEX } from '../src/examples/firmware';

function program(entries: Array<[number, number[]]>): Uint8Array {
  const image = new Uint8Array(0x10000);
  for (const [addr, bytes] of entries) image.set(bytes, addr);
  return image;
}

function toHex(bytes: number[]): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const body = [chunk.length, (i >> 8) & 0xff, i & 0xff, 0x00, ...chunk];
    const sum = body.reduce((a, b) => a + b, 0) & 0xff;
    const hex = [...body, (0x100 - sum) & 0xff]
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join('');
    lines.push(`:${hex}`);
  }
  lines.push(':00000001FF');
  return lines.join('\n');
}

const runSteps = (cpu: Mcs51, steps: number) => {
  for (let i = 0; i < steps; i += 1) cpu.run(4);
};

describe('Intel HEX 解析', () => {
  it('解析 blink51.hex 并校验和', () => {
    const parsed = parseIntelHex(BLINK51_HEX);
    expect(parsed.errors).toEqual([]);
    expect(parsed.size).toBe(48);
    expect(parsed.maxAddress).toBe(0x2f);
    expect(parsed.bytes[0]).toBe(0x75);
    expect(parsed.bytes[1]).toBe(0x90);
  });
});

describe('MCS-51 指令集', () => {
  it('MOV / ADD / MUL / DA', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x75, 0x90, 0x00]], // MOV P1,#0
        [0x0003, [0x74, 0x09]], // MOV A,#9
        [0x0005, [0x24, 0x01]], // ADD A,#1
        [0x0007, [0xd4]], // DA A → 0x10
        [0x0008, [0x75, 0xf0, 0x03]], // MOV B,#3
        [0x000b, [0x74, 0x05]], // MOV A,#5
        [0x000d, [0xa4]], // MUL AB → 15
        [0x000e, [0x80, 0xfe]], // SJMP $
      ]),
    );
    runSteps(cpu, 10);
    const snap = cpu.snapshot();
    expect(snap.a).toBe(15);
    expect(snap.b).toBe(0);
    expect(snap.psw & 0x04).toBe(0);
  });

  it('LCALL / RET 与 DJNZ 循环', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x7f, 0x03]], // MOV R7,#3
        [0x0002, [0x12, 0x00, 0x10]], // LOOP: LCALL 0x0010
        [0x0005, [0xdf, 0xfb]], // DJNZ R7,LOOP
        [0x0007, [0x80, 0xfe]], // SJMP $
        [0x0010, [0x04]], // INC A
        [0x0011, [0x22]], // RET
      ]),
    );
    runSteps(cpu, 40);
    expect(cpu.snapshot().a).toBe(3);
  });

  it('位操作 SETB / CPL / CLR P1.0', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0xd2, 0x90]], // SETB P1.0
        [0x0002, [0xb2, 0x90]], // CPL P1.0
        [0x0004, [0xc2, 0x90]], // CLR P1.0
        [0x0006, [0xd2, 0x90]], // SETB P1.0
        [0x0008, [0x80, 0xfe]],
      ]),
    );
    runSteps(cpu, 6);
    expect(cpu.snapshot().latches[1] & 1).toBe(1);
  });

  it('端口读取反映外部引脚电平', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0xe5, 0x90]], // MOV A,P1
        [0x0002, [0x80, 0xfe]],
      ]),
    );
    cpu.setPortPins(1, 0xfe);
    runSteps(cpu, 2);
    expect(cpu.snapshot().a).toBe(0xfe);
  });

  it('定时器 0 溢出并进入中断', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x02, 0x00, 0x30]], // LJMP 0x0030
        [0x000b, [0xb2, 0x90, 0x32]], // CPL P1.0 ; RETI
        [0x0030, [0x75, 0x89, 0x01]], // MOV TMOD,#01
        [0x0033, [0x75, 0x8c, 0xff]], // MOV TH0,#FF
        [0x0036, [0x75, 0x8a, 0xf0]], // MOV TL0,#F0
        [0x0039, [0xd2, 0xa9]], // SETB ET0
        [0x003b, [0xd2, 0xaf]], // SETB EA
        [0x003d, [0xd2, 0x8c]], // SETB TR0
        [0x003f, [0x80, 0xfe]], // SJMP $
      ]),
    );
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      cpu.run(2);
      seen.add(cpu.snapshot().latches[1] & 1);
    }
    expect(seen.has(0)).toBe(true);
    expect(seen.has(1)).toBe(true);
  });

  it('UART 写 SBUF 产生发送字节与 TI', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x75, 0x99, 0x41]], // MOV SBUF,#'A'
        [0x0003, [0x80, 0xfe]],
      ]),
    );
    runSteps(cpu, 2);
    expect(cpu.takeTxBytes()).toEqual([0x41]);
    expect(cpu.snapshot().uartTx).toBe(0);
  });

  it('位寻址 00H–7FH 落在内部 RAM 20H–2FH', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0xd2, 0x00]], // SETB 00H → 20H.0
        [0x0002, [0xd2, 0x7f]], // SETB 7FH → 2FH.7
        [0x0004, [0xe5, 0x20]], // MOV A,20H
        [0x0006, [0xf5, 0x30]], // MOV 30H,A
        [0x0008, [0xe5, 0x2f]], // MOV A,2FH
        [0x000a, [0x80, 0xfe]],
      ]),
    );
    runSteps(cpu, 8);
    const snap = cpu.snapshot();
    expect(snap.a).toBe(0x80);
    // 位寻址区不能与 00H–0FH 的寄存器区混叠。
    expect(snap.psw & 0x80).toBe(0);
  });

  it('串口中断进入时保留 RI/TI，由软件清零', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x02, 0x00, 0x30]], // LJMP 0x0030
        // ISR：TI 仍为 1 则清零并发送一次 'B'，随后关闭串口中断。
        [0x0023, [0x30, 0x99, 0x05]], // JNB TI,EXIT
        [0x0026, [0xc2, 0x99]], // CLR TI
        [0x0028, [0x75, 0x99, 0x42]], // MOV SBUF,#'B'
        [0x002b, [0xc2, 0xac]], // CLR ES
        [0x002d, [0x32]], // EXIT: RETI
        [0x0030, [0x75, 0x98, 0x50]], // MOV SCON,#50H
        [0x0033, [0x75, 0xa8, 0x90]], // MOV IE,#90H（EA+ES）
        [0x0036, [0x75, 0x99, 0x41]], // MOV SBUF,#'A'
        [0x0039, [0x80, 0xfe]],
      ]),
    );
    cpu.run(40);
    expect(cpu.takeTxBytes()).toEqual([0x41, 0x42]);
  });
});

describe('定时器方式 3', () => {
  it('TH0 借 TR1 计数并置位 TF1', () => {
    const cpu = new Mcs51();
    cpu.loadBytes(
      program([
        [0x0000, [0x75, 0x89, 0x03]], // MOV TMOD,#03H
        [0x0003, [0x75, 0x8c, 0xff]], // MOV TH0,#FFH
        [0x0006, [0xd2, 0x8e]], // SETB TR1
        [0x0008, [0x80, 0xfe]], // SJMP $
      ]),
    );
    cpu.run(20);
    expect((cpu.snapshot().sfr.tcon & 0x80) !== 0).toBe(true);
  });
});

describe('MCS-51 指令集覆盖率', () => {
  it('除保留的 0xA5 外，所有定义的操作码都能执行', () => {
    const missing: string[] = [];
    for (let op = 0; op <= 0xff; op += 1) {
      if (op === 0xa5) continue;
      const cpu = new Mcs51();
      const code = new Uint8Array(0x10000);
      code[0] = op;
      cpu.loadBytes(code);
      cpu.run(1);
      if (cpu.snapshot().unsupported.includes(op)) missing.push(op.toString(16));
    }
    expect(missing).toEqual([]);
  });
});

describe('blink51 固件端到端', () => {
  it('运行后 P1.0 持续翻转', () => {
    const cpu = new Mcs51(BLINK51_HEX);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i += 1) {
      cpu.run(100_000);
      seen.add(cpu.snapshot().latches[1] & 1);
    }
    expect([...seen].sort()).toEqual([0, 1]);
    expect(cpu.snapshot().codeSize).toBe(48);
  });
});

describe('51 示例与数字引擎联动', () => {
  it('运行固件后 P1.0 与 LED 阳极网络同步翻转', async () => {
    const { DigitalEngine } = await import('../src/engines/digital/engine');
    const { buildMcs51Example } = await import('../src/examples');
    const engine = new DigitalEngine(buildMcs51Example());
    const port = new Set<string>();
    const led = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      engine.tick(0.05);
      const levels = engine.snapshot().pinLevels;
      port.add(String(levels['MCU1:P1.0']));
      led.add(String(levels['LED1:A']));
    }
    console.log('[mcu] P1.0 电平集合', [...port].join(','), 'LED A 电平集合', [...led].join(','));
    expect(port.has('0')).toBe(true);
    expect(port.has('1')).toBe(true);
    expect(led.has('0')).toBe(true);
    expect(led.has('1')).toBe(true);
    const mcu = engine.mcuSnapshot();
    expect(mcu?.state.codeSize).toBe(48);
    expect(mcu?.state.cycles ?? 0).toBeGreaterThan(1_000_000);
  });

  it('板卡未引出的 P2 高位按上拉读作 1', async () => {
    const { DigitalEngine } = await import('../src/engines/digital/engine');
    const { comp, createDoc } = await import('../src/examples/helpers');
    const doc = createDoc('p2', 'mcs51', 'p2', '', [comp('MCU1', 'MCU51', 0, 0, 'MCU1')], []);
    // MOV A,P2 ; MOV P1,A ; SJMP $
    doc.firmware = { name: 'p2.hex', hex: toHex([0xe5, 0xa0, 0xf5, 0x90, 0x80, 0xfe]), size: 6 };
    const engine = new DigitalEngine(doc);
    engine.tick(0.01);
    expect(engine.mcuSnapshot()?.state.pins[2]).toBe(0xff);
    const pins = engine.snapshot().pinLevels;
    for (let i = 0; i < 8; i += 1) expect(pins[`MCU1:P1.${i}`]).toBe(1);
  });

  it('帧内软件移位能被 74HC595 完整接收', async () => {
    const { DigitalEngine } = await import('../src/engines/digital/engine');
    const { comp, createDoc } = await import('../src/examples/helpers');
    // P1.0=SER、P1.1=SRCLK、P1.2=RCLK，逐位移入 0xA5 后锁存输出。
    const doc = createDoc(
      'mcs51-595',
      'mcs51',
      'mcs51-595',
      '',
      [
        comp('MCU1', 'MCU51', 0, 0, 'MCU1'),
        comp('U1', '74HC595', 400, 0, 'U1'),
        comp('VCC1', 'VCC', 600, 0, 'VCC1'),
        comp('GND1', 'GND', 600, 100, 'GND1'),
      ],
      [
        { from: ['MCU1', 'P1.0'], to: ['U1', 'SER'] },
        { from: ['MCU1', 'P1.1'], to: ['U1', 'SRCLK'] },
        { from: ['MCU1', 'P1.2'], to: ['U1', 'RCLK'] },
        { from: ['VCC1', '1'], to: ['U1', 'SRCLR'] },
        { from: ['GND1', '1'], to: ['U1', 'OE'] },
      ],
    );
    doc.firmware = {
      name: 'shift.hex',
      hex: toHex([
        0x74, 0xa5, // MOV A,#0A5H
        0x7f, 0x08, // MOV R7,#08H
        0xc2, 0x91, // CLR P1.1（SRCLK 先拉低，保证每次 SETB 都产生上升沿）
        0xc2, 0x92, // CLR P1.2（RCLK）
        0x33, // LOOP: RLC A
        0x92, 0x90, // MOV P1.0,C
        0xd2, 0x91, // SETB P1.1
        0xc2, 0x91, // CLR P1.1
        0xdf, 0xf7, // DJNZ R7,LOOP
        0xd2, 0x92, // SETB P1.2
        0x80, 0xfe, // SJMP $
      ]),
      size: 22,
    };
    const engine = new DigitalEngine(doc);
    engine.tick(0.02);
    const pins = engine.snapshot().pinLevels;
    const value = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].reduce(
      (acc, pin, i) => acc | ((pins[`U1:${pin}`] === 1 ? 1 : 0) << i),
      0,
    );
    expect(value).toBe(0xa5);
  });
});
