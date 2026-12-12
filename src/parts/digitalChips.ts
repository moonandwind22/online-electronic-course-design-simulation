import type { Domain } from '../model/types';
import type { PinKind } from './types';

export interface ChipPin {
  id: string;
  name: string;
  kind: PinKind;
}

export type GateOp = 'and' | 'or' | 'nand' | 'nor' | 'xor' | 'xnor' | 'not' | 'buffer';

export interface GateSpec {
  op: GateOp;
  inputs: string[];
  output: string;
  oc?: boolean;
}

export interface BufferUnit {
  a: string;
  y: string;
  oe?: string;
  active?: 'low' | 'high';
  invert?: boolean;
}

export interface DffUnit {
  d: string;
  q: string;
  qn?: string;
  clk?: string;
  pre?: string;
  clr?: string;
}

export type ChipModelSpec =
  | { kind: 'gates'; gates: GateSpec[] }
  | { kind: 'buffers'; units: BufferUnit[] }
  | { kind: 'transceiver'; dir: string; oe: string; a: string[]; b: string[] }
  | {
      kind: 'dff';
      units: DffUnit[];
      clk?: string;
      pre?: string;
      clr?: string;
      edge: 'rising' | 'falling';
    }
  | {
      kind: 'jk';
      units: Array<{ j: string; k: string; clk: string; pre?: string; clr?: string; q: string; qn?: string }>;
      edge: 'rising' | 'falling';
    }
  | {
      kind: 'register';
      d: string[];
      q: string[];
      clk: string;
      clr?: string;
      oe?: string;
      clrActive?: 'low' | 'high';
      oeActive?: 'low' | 'high';
    }
  | { kind: 'latch'; d: string[]; q: string[]; le: string; oe?: string; oeActive?: 'low' | 'high' }
  | {
      kind: 'counter';
      bits: number;
      mod: number;
      clear: 'async' | 'sync';
      pins: {
        clk: string;
        clr: string;
        load: string;
        enp: string;
        ent: string;
        a: string[];
        q: string[];
        rco: string;
      };
    }
  | {
      kind: 'ripple';
      units: Array<{ clk: string; clr: string; q: string[]; mod?: number }>;
      edge: 'falling' | 'rising';
      clearActive: 'low' | 'high';
    }
  | { kind: 'shift164'; a: string; b: string; clk: string; clr: string; q: string[] }
  | {
      kind: 'shift595';
      ser: string;
      srclk: string;
      rclk: string;
      srclr: string;
      oe: string;
      q: string[];
      qh: string;
    }
  | {
      kind: 'decoder3to8';
      a: string;
      b: string;
      c: string;
      g1: string;
      g2a: string;
      g2b: string;
      y: string[];
    }
  | { kind: 'decoder2to4'; units: Array<{ a: string; b: string; g: string; y: string[] }> }
  | {
      kind: 'mux8';
      d: string[];
      a: string;
      b: string;
      c: string;
      g: string;
      y: string;
      w: string;
    }
  | {
      kind: 'bcd7';
      a: string;
      b: string;
      c: string;
      d: string;
      lt: string;
      bi: string;
      rbi: string;
      seg: string[];
      active: 'low' | 'high';
    }
  | { kind: 'adder4'; a: string[]; b: string[]; cin: string; s: string[]; cout: string }
  | {
      kind: 'comparator4';
      a: string[];
      b: string[];
      ilt: string;
      ieq: string;
      igt: string;
      olt: string;
      oeq: string;
      ogt: string;
    }
  | { kind: 'cd4017'; clk: string; clkEn: string; reset: string; q: string[]; cout: string }
  | {
      kind: 'priority8';
      inputs: string[];
      a: string;
      b: string;
      c: string;
      ei: string;
      gs: string;
      eo: string;
    }
  | {
      kind: 'mux4x2';
      selA: string;
      selB: string;
      units: Array<{ g: string; c: string[]; y: string }>;
    }
  | {
      kind: 'mux2x4';
      sel: string;
      oe: string;
      units: Array<{ a: string; b: string; y: string }>;
      invert?: boolean;
    }
  | {
      kind: 'bcdDec';
      a: string;
      b: string;
      c: string;
      d: string;
      y: string[];
    }
  | {
      kind: 'shift165';
      load: string;
      clk: string;
      clkInh: string;
      ser: string;
      d: string[];
      qh: string;
      qhn?: string;
    };

export interface DigitalChipSpec {
  type: string;
  name: string;
  subtitle: string;
  category: string;
  description: string;
  tags: string[];
  domains?: Domain[];
  left: ChipPin[];
  right: ChipPin[];
  model: ChipModelSpec;
}

const p = (id: string, name: string = id, kind: PinKind = 'passive'): ChipPin => ({ id, name, kind });
const inp = (id: string): ChipPin => p(id, id, 'input');
const out = (id: string): ChipPin => p(id, id, 'output');
const pw = (id: string): ChipPin => p(id, id, 'power');
const gate = (op: GateOp, inputs: string[], output: string, oc = false): GateSpec => ({
  op,
  inputs,
  output,
  oc,
});

const DOMAINS: Domain[] = ['digital', 'mcs51', 'stm32'];

// ---------- 通用门芯片构造 ----------

function quad2(
  type: string,
  name: string,
  subtitle: string,
  op: GateOp,
  oc = false,
  norPinout = false,
): DigitalChipSpec {
  const left: ChipPin[] = norPinout
    ? [
        out('1Y'), inp('1A'), inp('1B'),
        out('2Y'), inp('2A'), inp('2B'),
        pw('GND'),
      ]
    : [
        inp('1A'), inp('1B'), out('1Y'),
        inp('2A'), inp('2B'), out('2Y'),
        pw('GND'),
      ];
  const right: ChipPin[] = [
    pw('VCC'),
    inp('4B'), inp('4A'), out('4Y'),
    inp('3B'), inp('3A'), out('3Y'),
  ];
  return {
    type,
    name,
    subtitle,
    category: '逻辑门',
    description: `${subtitle}，四组二输入，标准 14 脚 DIP 封装。`,
    tags: ['gate', op, type.toLowerCase()],
    domains: DOMAINS,
    left,
    right,
    model: {
      kind: 'gates',
      gates: [
        gate(op, ['1A', '1B'], '1Y', oc),
        gate(op, ['2A', '2B'], '2Y', oc),
        gate(op, ['3A', '3B'], '3Y', oc),
        gate(op, ['4A', '4B'], '4Y', oc),
      ],
    },
  };
}

function hexInv(type: string, name: string, subtitle: string, oc = false): DigitalChipSpec {
  const gates: GateSpec[] = Array.from({ length: 6 }, (_, i) =>
    gate('not', [`${i + 1}A`], `${i + 1}Y`, oc),
  );
  return {
    type,
    name,
    subtitle,
    category: '逻辑门',
    description: `${subtitle}，六路反相器，标准 14 脚 DIP 封装。`,
    tags: ['gate', 'not', type.toLowerCase()],
    domains: DOMAINS,
    left: [inp('1A'), out('1Y'), inp('2A'), out('2Y'), inp('3A'), out('3Y'), pw('GND')],
    right: [pw('VCC'), inp('6A'), out('6Y'), inp('5A'), out('5Y'), inp('4A'), out('4Y')],
    model: { kind: 'gates', gates },
  };
}

function hexBuf(type: string, name: string, subtitle: string, oc = false): DigitalChipSpec {
  const gates: GateSpec[] = Array.from({ length: 6 }, (_, i) =>
    gate('buffer', [`${i + 1}A`], `${i + 1}Y`, oc),
  );
  return {
    type,
    name,
    subtitle,
    category: '逻辑门',
    description: `${subtitle}，六路同相缓冲器，标准 14 脚 DIP 封装。`,
    tags: ['buffer', type.toLowerCase()],
    domains: DOMAINS,
    left: [inp('1A'), out('1Y'), inp('2A'), out('2Y'), inp('3A'), out('3Y'), pw('GND')],
    right: [pw('VCC'), inp('6A'), out('6Y'), inp('5A'), out('5Y'), inp('4A'), out('4Y')],
    model: { kind: 'gates', gates },
  };
}

function triple3(type: string, name: string, subtitle: string, op: GateOp): DigitalChipSpec {
  return {
    type,
    name,
    subtitle,
    category: '逻辑门',
    description: `${subtitle}，三组三输入，标准 14 脚 DIP 封装。`,
    tags: ['gate', op, type.toLowerCase()],
    domains: DOMAINS,
    left: [inp('1A'), inp('1B'), inp('2A'), inp('2B'), inp('2C'), out('2Y'), pw('GND')],
    right: [pw('VCC'), inp('1C'), out('1Y'), inp('3C'), inp('3B'), inp('3A'), out('3Y')],
    model: {
      kind: 'gates',
      gates: [
        gate(op, ['1A', '1B', '1C'], '1Y'),
        gate(op, ['2A', '2B', '2C'], '2Y'),
        gate(op, ['3A', '3B', '3C'], '3Y'),
      ],
    },
  };
}

function dual4(type: string, name: string, subtitle: string, op: GateOp): DigitalChipSpec {
  return {
    type,
    name,
    subtitle,
    category: '逻辑门',
    description: `${subtitle}，两组四输入，标准 14 脚 DIP 封装。`,
    tags: ['gate', op, type.toLowerCase()],
    domains: DOMAINS,
    left: [
      inp('1A'), inp('1B'), p('NC3', 'NC'), inp('1C'), inp('1D'), out('1Y'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('2D'), inp('2C'), p('NC11', 'NC'), inp('2B'), inp('2A'), out('2Y'),
    ],
    model: {
      kind: 'gates',
      gates: [
        gate(op, ['1A', '1B', '1C', '1D'], '1Y'),
        gate(op, ['2A', '2B', '2C', '2D'], '2Y'),
      ],
    },
  };
}

const octalBufferPins = {
  left: [
    inp('1OE'), inp('1A1'), out('1Y1'), inp('1A2'), out('1Y2'),
    inp('1A3'), out('1Y3'), inp('1A4'), out('1Y4'), pw('GND'),
  ],
  right: [
    pw('VCC'), inp('2OE'), inp('2A1'), out('2Y1'), inp('2A2'),
    out('2Y2'), inp('2A3'), out('2Y3'), inp('2A4'), out('2Y4'),
  ],
};

// ---------- 芯片清单 ----------

export const DIGITAL_CHIPS: DigitalChipSpec[] = [
  // 门 / 缓冲
  quad2('74LS00', '74LS00', '四组二输入与非门', 'nand'),
  quad2('74LS03', '74LS03', '四组二输入与非门（开集）', 'nand', true),
  quad2('74LS08', '74LS08', '四组二输入与门', 'and'),
  quad2('74LS09', '74LS09', '四组二输入与门（开集）', 'and', true),
  quad2('74LS32', '74LS32', '四组二输入或门', 'or'),
  quad2('74LS37', '74LS37', '四组二输入与非缓冲器', 'nand'),
  quad2('74LS38', '74LS38', '四组二输入与非缓冲器（开集）', 'nand', true),
  quad2('74LS86', '74LS86', '四组二输入异或门', 'xor'),
  quad2('74LS132', '74LS132', '四组二输入施密特与非门', 'nand'),
  quad2('74LS136', '74LS136', '四组二输入异或门（开集）', 'xor', true),
  quad2('74LS266', '74LS266', '四组二输入同或门（开集）', 'xnor', true),
  quad2('74LS02', '74LS02', '四组二输入或非门', 'nor', false, true),
  quad2('74LS28', '74LS28', '四组二输入或非缓冲器', 'nor', false, true),
  quad2('74LS33', '74LS33', '四组二输入或非缓冲器（开集）', 'nor', true, true),
  hexInv('74LS04', '74LS04', '六路反相器'),
  hexInv('74LS05', '74LS05', '六路反相器（开集）', true),
  hexInv('74LS06', '74LS06', '六路高压反相器（开集）', true),
  hexBuf('74LS07', '74LS07', '六路同相缓冲器（开集）', true),
  hexInv('74HC14', '74HC14', '六路施密特反相器'),
  triple3('74LS10', '74LS10', '三组三输入与非门', 'nand'),
  triple3('74LS11', '74LS11', '三组三输入与门', 'and'),
  dual4('74LS20', '74LS20', '两组四输入与非门', 'nand'),
  dual4('74LS21', '74LS21', '两组四输入与门', 'and'),
  {
    type: '74LS30',
    name: '74LS30',
    subtitle: '8 输入与非门',
    category: '逻辑门',
    description: '单组八输入与非门，标准 14 脚 DIP 封装。',
    tags: ['gate', 'nand', '74ls30'],
    domains: DOMAINS,
    left: [inp('A'), inp('B'), inp('C'), inp('D'), inp('E'), inp('F'), pw('GND')],
    right: [pw('VCC'), p('NC13', 'NC'), inp('H'), inp('G'), p('NC10', 'NC'), p('NC9', 'NC'), out('Y')],
    model: { kind: 'gates', gates: [gate('nand', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 'Y')] },
  },
  {
    type: '74LS125',
    name: '74LS125',
    subtitle: '四路三态缓冲器（低有效）',
    category: '逻辑门',
    description: '四路三态缓冲器，输出使能低有效。',
    tags: ['buffer', 'tri-state', '74ls125'],
    domains: DOMAINS,
    left: [inp('1OE'), inp('1A'), out('1Y'), inp('2OE'), inp('2A'), out('2Y'), pw('GND')],
    right: [pw('VCC'), inp('4OE'), inp('4A'), out('4Y'), inp('3OE'), inp('3A'), out('3Y')],
    model: {
      kind: 'buffers',
      units: [
        { a: '1A', y: '1Y', oe: '1OE', active: 'low' },
        { a: '2A', y: '2Y', oe: '2OE', active: 'low' },
        { a: '3A', y: '3Y', oe: '3OE', active: 'low' },
        { a: '4A', y: '4Y', oe: '4OE', active: 'low' },
      ],
    },
  },
  {
    type: '74LS126',
    name: '74LS126',
    subtitle: '四路三态缓冲器（高有效）',
    category: '逻辑门',
    description: '四路三态缓冲器，输出使能高有效。',
    tags: ['buffer', 'tri-state', '74ls126'],
    domains: DOMAINS,
    left: [inp('1OE'), inp('1A'), out('1Y'), inp('2OE'), inp('2A'), out('2Y'), pw('GND')],
    right: [pw('VCC'), inp('4OE'), inp('4A'), out('4Y'), inp('3OE'), inp('3A'), out('3Y')],
    model: {
      kind: 'buffers',
      units: [
        { a: '1A', y: '1Y', oe: '1OE', active: 'high' },
        { a: '2A', y: '2Y', oe: '2OE', active: 'high' },
        { a: '3A', y: '3Y', oe: '3OE', active: 'high' },
        { a: '4A', y: '4Y', oe: '4OE', active: 'high' },
      ],
    },
  },
  {
    type: '74LS240',
    name: '74LS240',
    subtitle: '八路反相缓冲器（三态）',
    category: '逻辑门',
    description: '八路反相三态缓冲器，两组低有效输出使能。',
    tags: ['buffer', 'tri-state', '74ls240'],
    domains: DOMAINS,
    ...octalBufferPins,
    model: {
      kind: 'buffers',
      units: [
        ...[1, 2, 3, 4].map((i) => ({ a: `1A${i}`, y: `1Y${i}`, oe: '1OE', active: 'low' as const, invert: true })),
        ...[1, 2, 3, 4].map((i) => ({ a: `2A${i}`, y: `2Y${i}`, oe: '2OE', active: 'low' as const, invert: true })),
      ],
    },
  },
  {
    type: '74LS241',
    name: '74LS241',
    subtitle: '八路缓冲器（三态）',
    category: '逻辑门',
    description: '八路三态缓冲器，两组低有效输出使能。',
    tags: ['buffer', 'tri-state', '74ls241'],
    domains: DOMAINS,
    ...octalBufferPins,
    model: {
      kind: 'buffers',
      units: [
        ...[1, 2, 3, 4].map((i) => ({ a: `1A${i}`, y: `1Y${i}`, oe: '1OE', active: 'low' as const })),
        ...[1, 2, 3, 4].map((i) => ({ a: `2A${i}`, y: `2Y${i}`, oe: '2OE', active: 'low' as const })),
      ],
    },
  },
  {
    type: '74LS244',
    name: '74LS244',
    subtitle: '八路缓冲器（三态）',
    category: '逻辑门',
    description: '八路三态缓冲器，常用于地址/数据总线驱动。',
    tags: ['buffer', 'tri-state', '74ls244'],
    domains: DOMAINS,
    ...octalBufferPins,
    model: {
      kind: 'buffers',
      units: [
        ...[1, 2, 3, 4].map((i) => ({ a: `1A${i}`, y: `1Y${i}`, oe: '1OE', active: 'low' as const })),
        ...[1, 2, 3, 4].map((i) => ({ a: `2A${i}`, y: `2Y${i}`, oe: '2OE', active: 'low' as const })),
      ],
    },
  },
  {
    type: '74LS245',
    name: '74LS245',
    subtitle: '八路双向收发器',
    category: '逻辑门',
    description: '八路双向总线收发器，DIR 控制方向，OE 低有效。',
    tags: ['buffer', 'transceiver', '74ls245'],
    domains: DOMAINS,
    left: [
      inp('DIR'), p('A1', 'A1', 'bidir'), p('A2', 'A2', 'bidir'), p('A3', 'A3', 'bidir'),
      p('A4', 'A4', 'bidir'), p('A5', 'A5', 'bidir'), p('A6', 'A6', 'bidir'),
      p('A7', 'A7', 'bidir'), p('A8', 'A8', 'bidir'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('OE'), p('B1', 'B1', 'bidir'), p('B2', 'B2', 'bidir'),
      p('B3', 'B3', 'bidir'), p('B4', 'B4', 'bidir'), p('B5', 'B5', 'bidir'),
      p('B6', 'B6', 'bidir'), p('B7', 'B7', 'bidir'), p('B8', 'B8', 'bidir'),
    ],
    model: {
      kind: 'transceiver',
      dir: 'DIR',
      oe: 'OE',
      a: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'],
      b: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'],
    },
  },

  // 触发器 / 锁存器
  {
    type: '74LS74',
    name: '74LS74',
    subtitle: '双 D 触发器',
    category: '触发器',
    description: '双上升沿 D 触发器，异步置位/清零低有效。',
    tags: ['flip-flop', 'dff', '74ls74'],
    domains: DOMAINS,
    left: [inp('1CLR'), inp('1D'), inp('1CLK'), inp('1PRE'), out('1Q'), out('1QN'), pw('GND')],
    right: [pw('VCC'), inp('2CLR'), inp('2D'), inp('2CLK'), inp('2PRE'), out('2Q'), out('2QN')],
    model: {
      kind: 'dff',
      edge: 'rising',
      units: [
        { d: '1D', clk: '1CLK', pre: '1PRE', clr: '1CLR', q: '1Q', qn: '1QN' },
        { d: '2D', clk: '2CLK', pre: '2PRE', clr: '2CLR', q: '2Q', qn: '2QN' },
      ],
    },
  },
  {
    type: '74LS175',
    name: '74LS175',
    subtitle: '四 D 触发器（双轨输出）',
    category: '触发器',
    description: '四上升沿 D 触发器，公共时钟与异步清零（低有效）。',
    tags: ['flip-flop', 'dff', '74ls175'],
    domains: DOMAINS,
    left: [inp('CLR'), out('Q0'), out('Q0N'), inp('D0'), inp('D1'), out('Q1N'), out('Q1'), pw('GND')],
    right: [pw('VCC'), out('Q3'), out('Q3N'), inp('D3'), inp('D2'), out('Q2N'), out('Q2'), inp('CP')],
    model: {
      kind: 'dff',
      clk: 'CP',
      clr: 'CLR',
      edge: 'rising',
      units: [
        { d: 'D0', q: 'Q0', qn: 'Q0N' },
        { d: 'D1', q: 'Q1', qn: 'Q1N' },
        { d: 'D2', q: 'Q2', qn: 'Q2N' },
        { d: 'D3', q: 'Q3', qn: 'Q3N' },
      ],
    },
  },
  {
    type: '74LS273',
    name: '74LS273',
    subtitle: '八 D 触发器',
    category: '触发器',
    description: '八上升沿 D 触发器，公共时钟与异步清零（低有效）。',
    tags: ['flip-flop', 'register', '74ls273'],
    domains: DOMAINS,
    left: [
      inp('CLR'), out('1Q'), inp('1D'), out('2Q'), inp('2D'), out('3Q'),
      inp('3D'), out('4Q'), inp('4D'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('8D'), out('8Q'), inp('7D'), out('7Q'), inp('6D'),
      out('6Q'), inp('5D'), out('5Q'), inp('CLK'),
    ],
    model: {
      kind: 'register',
      d: ['1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D'],
      q: ['1Q', '2Q', '3Q', '4Q', '5Q', '6Q', '7Q', '8Q'],
      clk: 'CLK',
      clr: 'CLR',
      clrActive: 'low',
    },
  },
  {
    type: '74LS373',
    name: '74LS373',
    subtitle: '八 D 锁存器（三态）',
    category: '触发器',
    description: '八路透明 D 锁存器，LE 高电平透明，OE 低有效。',
    tags: ['latch', '74ls373'],
    domains: DOMAINS,
    left: [
      inp('OE'), out('1Q'), inp('1D'), out('2Q'), inp('2D'), out('3Q'),
      inp('3D'), out('4Q'), inp('4D'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('8D'), out('8Q'), inp('7D'), out('7Q'), inp('6D'),
      out('6Q'), inp('5D'), out('5Q'), inp('LE'),
    ],
    model: {
      kind: 'latch',
      d: ['1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D'],
      q: ['1Q', '2Q', '3Q', '4Q', '5Q', '6Q', '7Q', '8Q'],
      le: 'LE',
      oe: 'OE',
      oeActive: 'low',
    },
  },
  {
    type: '74LS374',
    name: '74LS374',
    subtitle: '八 D 触发器（三态）',
    category: '触发器',
    description: '八上升沿 D 触发器，三态输出，OE 低有效。',
    tags: ['register', '74ls374'],
    domains: DOMAINS,
    left: [
      inp('OE'), out('1Q'), inp('1D'), out('2Q'), inp('2D'), out('3Q'),
      inp('3D'), out('4Q'), inp('4D'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('8D'), out('8Q'), inp('7D'), out('7Q'), inp('6D'),
      out('6Q'), inp('5D'), out('5Q'), inp('CLK'),
    ],
    model: {
      kind: 'register',
      d: ['1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D'],
      q: ['1Q', '2Q', '3Q', '4Q', '5Q', '6Q', '7Q', '8Q'],
      clk: 'CLK',
      oe: 'OE',
      oeActive: 'low',
    },
  },

  // 计数器
  {
    type: '74LS160',
    name: '74LS160',
    subtitle: '同步十进制计数器',
    category: '计数器',
    description: '同步十进制计数器，异步清零、同步置数，RCO 进位输出。',
    tags: ['counter', 'decade', '74ls160'],
    domains: DOMAINS,
    left: [
      inp('CLR'), inp('CLK'), inp('A'), inp('B'), inp('C'), inp('D'), inp('ENP'), pw('GND'),
    ],
    right: [
      pw('VCC'), out('RCO'), out('QD'), out('QC'), out('QB'), out('QA'), inp('ENT'), inp('LOAD'),
    ],
    model: {
      kind: 'counter',
      bits: 4,
      mod: 10,
      clear: 'async',
      pins: {
        clk: 'CLK', clr: 'CLR', load: 'LOAD', enp: 'ENP', ent: 'ENT',
        a: ['A', 'B', 'C', 'D'], q: ['QA', 'QB', 'QC', 'QD'], rco: 'RCO',
      },
    },
  },
  {
    type: '74LS161',
    name: '74LS161',
    subtitle: '同步四位二进制计数器',
    category: '计数器',
    description: '4 位同步二进制计数器，异步清零 / 同步置数，QA 为最低位。',
    tags: ['counter', '74ls', '同步'],
    domains: DOMAINS,
    left: [
      inp('CLR'), inp('CLK'), inp('A'), inp('B'), inp('C'), inp('D'), inp('ENP'), pw('GND'),
    ],
    right: [
      pw('VCC'), out('RCO'), out('QD'), out('QC'), out('QB'), out('QA'), inp('ENT'), inp('LOAD'),
    ],
    model: {
      kind: 'counter',
      bits: 4,
      mod: 16,
      clear: 'async',
      pins: {
        clk: 'CLK', clr: 'CLR', load: 'LOAD', enp: 'ENP', ent: 'ENT',
        a: ['A', 'B', 'C', 'D'], q: ['QA', 'QB', 'QC', 'QD'], rco: 'RCO',
      },
    },
  },
  {
    type: '74LS162',
    name: '74LS162',
    subtitle: '同步十进制计数器（同步清零）',
    category: '计数器',
    description: '同步十进制计数器，同步清零、同步置数。',
    tags: ['counter', 'decade', '74ls162'],
    domains: DOMAINS,
    left: [
      inp('CLR'), inp('CLK'), inp('A'), inp('B'), inp('C'), inp('D'), inp('ENP'), pw('GND'),
    ],
    right: [
      pw('VCC'), out('RCO'), out('QD'), out('QC'), out('QB'), out('QA'), inp('ENT'), inp('LOAD'),
    ],
    model: {
      kind: 'counter',
      bits: 4,
      mod: 10,
      clear: 'sync',
      pins: {
        clk: 'CLK', clr: 'CLR', load: 'LOAD', enp: 'ENP', ent: 'ENT',
        a: ['A', 'B', 'C', 'D'], q: ['QA', 'QB', 'QC', 'QD'], rco: 'RCO',
      },
    },
  },
  {
    type: '74LS163',
    name: '74LS163',
    subtitle: '同步四位二进制计数器（同步清零）',
    category: '计数器',
    description: '4 位同步二进制计数器，同步清零、同步置数。',
    tags: ['counter', '74ls163'],
    domains: DOMAINS,
    left: [
      inp('CLR'), inp('CLK'), inp('A'), inp('B'), inp('C'), inp('D'), inp('ENP'), pw('GND'),
    ],
    right: [
      pw('VCC'), out('RCO'), out('QD'), out('QC'), out('QB'), out('QA'), inp('ENT'), inp('LOAD'),
    ],
    model: {
      kind: 'counter',
      bits: 4,
      mod: 16,
      clear: 'sync',
      pins: {
        clk: 'CLK', clr: 'CLR', load: 'LOAD', enp: 'ENP', ent: 'ENT',
        a: ['A', 'B', 'C', 'D'], q: ['QA', 'QB', 'QC', 'QD'], rco: 'RCO',
      },
    },
  },
  {
    type: '74LS393',
    name: '74LS393',
    subtitle: '双四位二进制计数器',
    category: '计数器',
    description: '双 4 位异步二进制计数器，下降沿触发，高电平清零。',
    tags: ['counter', 'ripple', '74ls393'],
    domains: DOMAINS,
    left: [inp('1CLK'), inp('1CLR'), out('1QA'), out('1QB'), out('1QC'), out('1QD'), pw('GND')],
    right: [pw('VCC'), inp('2CLK'), inp('2CLR'), out('2QA'), out('2QB'), out('2QC'), out('2QD')],
    model: {
      kind: 'ripple',
      edge: 'falling',
      clearActive: 'high',
      units: [
        { clk: '1CLK', clr: '1CLR', q: ['1QA', '1QB', '1QC', '1QD'] },
        { clk: '2CLK', clr: '2CLR', q: ['2QA', '2QB', '2QC', '2QD'] },
      ],
    },
  },
  {
    type: 'CD4017',
    name: 'CD4017',
    subtitle: '十进制计数/分配器',
    category: '计数器',
    description: '十进制计数器，十路译码输出，上升沿计数，复位高有效。',
    tags: ['counter', 'decade', 'cd4017'],
    domains: DOMAINS,
    left: [
      out('Q5'), out('Q1'), out('Q0'), out('Q2'), out('Q6'), out('Q7'), out('Q8'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('RST'), inp('CLK_EN'), inp('CLK'), out('CO'), out('Q3'), out('Q4'), out('Q9'),
    ],
    model: {
      kind: 'cd4017',
      clk: 'CLK',
      clkEn: 'CLK_EN',
      reset: 'RST',
      q: ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9'],
      cout: 'CO',
    },
  },

  // 移位寄存器
  {
    type: '74LS164',
    name: '74LS164',
    subtitle: '8 位串入并出移位寄存器',
    category: '移位寄存器',
    description: '8 位串行输入、并行输出移位寄存器，上升沿移位，低有效清零。',
    tags: ['shift', 'sipo', '74ls164'],
    domains: DOMAINS,
    left: [inp('A'), inp('B'), out('QA'), out('QB'), out('QC'), out('QD'), pw('GND')],
    right: [pw('VCC'), out('QE'), out('QF'), out('QG'), out('QH'), inp('CLR'), inp('CLK')],
    model: {
      kind: 'shift164',
      a: 'A',
      b: 'B',
      clk: 'CLK',
      clr: 'CLR',
      q: ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'],
    },
  },
  {
    type: '74HC595',
    name: '74HC595',
    subtitle: '8 位移位寄存器（带锁存）',
    category: '移位寄存器',
    description: '8 位串入并出移位寄存器，带输出锁存与三态控制。',
    tags: ['shift', '595', '74hc595'],
    domains: DOMAINS,
    left: [out('QB'), out('QC'), out('QD'), out('QE'), out('QF'), out('QG'), out('QH'), pw('GND')],
    right: [pw('VCC'), out('QA'), inp('SER'), inp('OE'), inp('RCLK'), inp('SRCLK'), inp('SRCLR'), out('QHp')],
    model: {
      kind: 'shift595',
      ser: 'SER',
      srclk: 'SRCLK',
      rclk: 'RCLK',
      srclr: 'SRCLR',
      oe: 'OE',
      q: ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'],
      qh: 'QHp',
    },
  },

  // 译码 / 选择
  {
    type: '74LS138',
    name: '74LS138',
    subtitle: '3 线-8 线译码器',
    category: '译码与选择',
    description: '3-8 译码器，输出低有效，G1 高有效，G2A/G2B 低有效。',
    tags: ['decoder', '138', '74ls138'],
    domains: DOMAINS,
    left: [inp('A'), inp('B'), inp('C'), inp('G2A'), inp('G2B'), inp('G1'), out('Y7'), pw('GND')],
    right: [pw('VCC'), out('Y6'), out('Y5'), out('Y4'), out('Y3'), out('Y2'), out('Y1'), out('Y0')],
    model: {
      kind: 'decoder3to8',
      a: 'A',
      b: 'B',
      c: 'C',
      g1: 'G1',
      g2a: 'G2A',
      g2b: 'G2B',
      y: ['Y0', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'Y7'],
    },
  },
  {
    type: '74LS139',
    name: '74LS139',
    subtitle: '双 2 线-4 线译码器',
    category: '译码与选择',
    description: '双 2-4 译码器，输出低有效，使能低有效。',
    tags: ['decoder', '139', '74ls139'],
    domains: DOMAINS,
    left: [inp('1G'), inp('1A'), inp('1B'), out('1Y0'), out('1Y1'), out('1Y2'), out('1Y3'), pw('GND')],
    right: [pw('VCC'), inp('2G'), inp('2A'), inp('2B'), out('2Y0'), out('2Y1'), out('2Y2'), out('2Y3')],
    model: {
      kind: 'decoder2to4',
      units: [
        { a: '1A', b: '1B', g: '1G', y: ['1Y0', '1Y1', '1Y2', '1Y3'] },
        { a: '2A', b: '2B', g: '2G', y: ['2Y0', '2Y1', '2Y2', '2Y3'] },
      ],
    },
  },
  {
    type: '74LS151',
    name: '74LS151',
    subtitle: '8 选 1 数据选择器',
    category: '译码与选择',
    description: '8 选 1 数据选择器，Y 原码输出、W 反码输出，G 低有效。',
    tags: ['mux', '151', '74ls151'],
    domains: DOMAINS,
    left: [
      inp('D0'), inp('D1'), inp('D2'), inp('D3'), inp('D4'), inp('D5'), inp('D6'), pw('GND'),
    ],
    right: [pw('VCC'), inp('G'), inp('C'), inp('B'), inp('A'), out('W'), out('Y'), inp('D7')],
    model: {
      kind: 'mux8',
      d: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'],
      a: 'A',
      b: 'B',
      c: 'C',
      g: 'G',
      y: 'Y',
      w: 'W',
    },
  },
  {
    type: '74LS47',
    name: '74LS47',
    subtitle: 'BCD-七段译码驱动器',
    category: '译码与选择',
    description: 'BCD 到七段译码器，输出低有效，可直接驱动共阳数码管。',
    tags: ['decoder', '74ls', '七段'],
    domains: DOMAINS,
    left: [inp('B'), inp('C'), inp('LT'), inp('BI'), inp('RBI'), inp('D'), inp('A'), pw('GND')],
    right: [pw('VCC'), out('f'), out('g'), out('a'), out('b'), out('c'), out('d'), out('e')],
    model: {
      kind: 'bcd7',
      a: 'A',
      b: 'B',
      c: 'C',
      d: 'D',
      lt: 'LT',
      bi: 'BI',
      rbi: 'RBI',
      seg: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      active: 'low',
    },
  },
  {
    type: '74LS48',
    name: '74LS48',
    subtitle: 'BCD-七段译码驱动器（高有效）',
    category: '译码与选择',
    description: 'BCD 到七段译码器，输出高有效，可驱动共阴数码管。',
    tags: ['decoder', '74ls48', '七段'],
    domains: DOMAINS,
    left: [inp('B'), inp('C'), inp('LT'), inp('BI'), inp('RBI'), inp('D'), inp('A'), pw('GND')],
    right: [pw('VCC'), out('f'), out('g'), out('a'), out('b'), out('c'), out('d'), out('e')],
    model: {
      kind: 'bcd7',
      a: 'A',
      b: 'B',
      c: 'C',
      d: 'D',
      lt: 'LT',
      bi: 'BI',
      rbi: 'RBI',
      seg: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      active: 'high',
    },
  },

  // 运算 / 比较
  {
    type: '74LS283',
    name: '74LS283',
    subtitle: '4 位二进制全加器',
    category: '运算与比较',
    description: '4 位二进制全加器，带进位输入与进位输出。',
    tags: ['adder', '283', '74ls283'],
    domains: DOMAINS,
    left: [inp('A1'), inp('B1'), inp('A2'), inp('B2'), inp('A3'), inp('B3'), inp('C0'), pw('GND')],
    right: [pw('VCC'), out('S0'), out('S1'), out('S2'), inp('B4'), inp('A4'), out('S3'), out('C4')],
    model: {
      kind: 'adder4',
      a: ['A1', 'A2', 'A3', 'A4'],
      b: ['B1', 'B2', 'B3', 'B4'],
      cin: 'C0',
      s: ['S0', 'S1', 'S2', 'S3'],
      cout: 'C4',
    },
  },
  {
    type: '74LS85',
    name: '74LS85',
    subtitle: '4 位数值比较器',
    category: '运算与比较',
    description: '4 位数值比较器，支持级联输入，输出 A>B、A=B、A<B。',
    tags: ['comparator', '85', '74ls85'],
    domains: DOMAINS,
    left: [inp('B3'), inp('ILT'), inp('IEQ'), inp('IGT'), out('OGT'), out('OEQ'), out('OLT'), pw('GND')],
    right: [pw('VCC'), inp('A3'), inp('B2'), inp('A2'), inp('A1'), inp('B1'), inp('A0'), inp('B0')],
    model: {
      kind: 'comparator4',
      a: ['A0', 'A1', 'A2', 'A3'],
      b: ['B0', 'B1', 'B2', 'B3'],
      ilt: 'ILT',
      ieq: 'IEQ',
      igt: 'IGT',
      olt: 'OLT',
      oeq: 'OEQ',
      ogt: 'OGT',
    },
  },

  // 高速 CMOS 兼容型号
  quad2('74HC00', '74HC00', '四组二输入与非门（CMOS）', 'nand'),
  quad2('74HC02', '74HC02', '四组二输入或非门（CMOS）', 'nor', false, true),
  quad2('74HC08', '74HC08', '四组二输入与门（CMOS）', 'and'),
  quad2('74HC32', '74HC32', '四组二输入或门（CMOS）', 'or'),
  quad2('74HC86', '74HC86', '四组二输入异或门（CMOS）', 'xor'),

  // 定时器
  {
    type: 'NE555',
    name: 'NE555',
    subtitle: '定时器',
    category: '逻辑门',
    description: 'NE555 定时器，DIP-8。数字域按无稳态拓扑输出方波，模拟域由 brownout NE555 模型仿真。',
    tags: ['timer', '555', 'ne555'],
    domains: DOMAINS,
    left: [pw('GND'), inp('TRIG'), out('OUT'), inp('RESET')],
    right: [pw('VCC'), p('DIS'), inp('THR'), inp('CTRL')],
    model: { kind: 'gates', gates: [] },
  },

  // —— 第二批：补齐 55 款以上可见数字 IC ——
  triple3('74LS27', '74LS27', '三组三输入或非门', 'nor'),
  {
    type: '74LS75',
    name: '74LS75',
    subtitle: '四位锁存器',
    category: '触发器',
    description: '四位双稳态锁存器：E 为高时透明，E 变低后保持数据，标准 16 脚 DIP。',
    tags: ['latch', '74ls75'],
    domains: DOMAINS,
    left: [out('1Q'), inp('1D'), inp('2D'), out('2Q'), inp('E'), pw('GND'), p('NC7', 'NC')],
    right: [pw('VCC'), out('4Q'), inp('4D'), inp('3D'), out('3Q'), p('NC14', 'NC'), p('NC15', 'NC')],
    model: { kind: 'latch', d: ['1D', '2D', '3D', '4D'], q: ['1Q', '2Q', '3Q', '4Q'], le: 'E' },
  },
  {
    type: '74LS173',
    name: '74LS173',
    subtitle: '四位三态寄存器',
    category: '触发器',
    description: '四位 D 型寄存器，上升沿写入，三态输出，异步主复位，标准 16 脚 DIP。',
    tags: ['register', '74ls173'],
    domains: DOMAINS,
    left: [
      out('1Q'), out('2Q'), inp('1D'), inp('2D'), inp('CLK'), inp('OE1'), inp('OE2'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('MR'), out('4Q'), out('3Q'), inp('4D'), inp('3D'), p('NC15', 'NC'), p('NC16', 'NC'),
    ],
    model: {
      kind: 'register',
      d: ['1D', '2D', '3D', '4D'],
      q: ['1Q', '2Q', '3Q', '4Q'],
      clk: 'CLK',
      clr: 'MR',
      oe: 'OE1',
      clrActive: 'low',
      oeActive: 'low',
    },
  },
  {
    type: '74LS573',
    name: '74LS573',
    subtitle: '八位透明锁存器',
    category: '触发器',
    description: '八位透明 D 锁存器，LE 高透明、低保持，OE 低有效，标准 20 脚 DIP。',
    tags: ['latch', 'octal', '74ls573'],
    domains: DOMAINS,
    left: [
      inp('D0'), inp('D1'), inp('D2'), inp('D3'), inp('D4'), inp('D5'), inp('D6'), inp('D7'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('LE'), inp('OE'), out('Q7'), out('Q6'), out('Q5'), out('Q4'), out('Q3'), out('Q2'), out('Q1'), out('Q0'),
    ],
    model: {
      kind: 'latch',
      d: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'],
      q: ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'],
      le: 'LE',
      oe: 'OE',
      oeActive: 'low',
    },
  },
  {
    type: '74LS574',
    name: '74LS574',
    subtitle: '八位 D 触发器',
    category: '触发器',
    description: '八位边沿触发 D 触发器，上升沿写入，三态输出，标准 20 脚 DIP。',
    tags: ['register', 'octal', '74ls574'],
    domains: DOMAINS,
    left: [
      inp('D0'), inp('D1'), inp('D2'), inp('D3'), inp('D4'), inp('D5'), inp('D6'), inp('D7'), pw('GND'),
    ],
    right: [
      pw('VCC'), inp('OE'), inp('CLK'), out('Q7'), out('Q6'), out('Q5'), out('Q4'), out('Q3'), out('Q2'), out('Q1'), out('Q0'),
    ],
    model: {
      kind: 'register',
      d: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'],
      q: ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7'],
      clk: 'CLK',
      oe: 'OE',
      oeActive: 'low',
    },
  },
  {
    type: '74LS93',
    name: '74LS93',
    subtitle: '四位二进制计数器',
    category: '计数器',
    description: '四位二进制纹波计数器，下降沿计数，CLR 高电平异步清零，标准 14 脚 DIP。',
    tags: ['counter', 'ripple', '74ls93'],
    domains: DOMAINS,
    left: [inp('CLK'), out('Q0'), out('Q1'), out('Q2'), out('Q3'), pw('GND')],
    right: [pw('VCC'), inp('CLR'), p('NC12', 'NC'), p('NC13', 'NC'), p('NC14', 'NC'), p('NC15', 'NC')],
    model: {
      kind: 'ripple',
      units: [{ clk: 'CLK', clr: 'CLR', q: ['Q0', 'Q1', 'Q2', 'Q3'] }],
      edge: 'falling',
      clearActive: 'high',
    },
  },
  {
    type: '74LS148',
    name: '74LS148',
    subtitle: '8 线－3 线优先编码器',
    category: '译码与选择',
    description: '八输入优先编码器：输入低有效，输出 A0–A2 为最高优先级输入编号的反码，GS/EO 级联输出。',
    tags: ['encoder', 'priority', '74ls148'],
    domains: DOMAINS,
    left: [
      inp('I0'), inp('I1'), inp('I2'), inp('I3'), inp('I4'), inp('I5'), inp('I6'), inp('I7'), pw('GND'),
    ],
    right: [pw('VCC'), out('EO'), out('GS'), out('A2'), out('A1'), out('A0'), inp('EI')],
    model: {
      kind: 'priority8',
      inputs: ['I0', 'I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7'],
      a: 'A0',
      b: 'A1',
      c: 'A2',
      ei: 'EI',
      gs: 'GS',
      eo: 'EO',
    },
  },
  {
    type: '74LS153',
    name: '74LS153',
    subtitle: '双 4 选 1 数据选择器',
    category: '译码与选择',
    description: '双四选一数据选择器，A/B 为公共地址，G 低有效，标准 16 脚 DIP。',
    tags: ['mux', '74ls153'],
    domains: DOMAINS,
    left: [inp('1G'), inp('1C0'), inp('1C1'), inp('1C2'), inp('1C3'), out('1Y'), pw('GND')],
    right: [
      pw('VCC'), out('2Y'), inp('2C3'), inp('2C2'), inp('2C1'), inp('2C0'), inp('2G'), inp('B'), inp('A'),
    ],
    model: {
      kind: 'mux4x2',
      selA: 'A',
      selB: 'B',
      units: [
        { g: '1G', c: ['1C0', '1C1', '1C2', '1C3'], y: '1Y' },
        { g: '2G', c: ['2C0', '2C1', '2C2', '2C3'], y: '2Y' },
      ],
    },
  },
  {
    type: '74LS157',
    name: '74LS157',
    subtitle: '四组 2 选 1 数据选择器',
    category: '译码与选择',
    description: '四组二选一数据选择器，S 选择 A/B，G 低有效，标准 16 脚 DIP。',
    tags: ['mux', '74ls157'],
    domains: DOMAINS,
    left: [inp('1A'), inp('1B'), out('1Y'), inp('2A'), inp('2B'), out('2Y'), pw('GND')],
    right: [
      pw('VCC'), out('4Y'), inp('4B'), inp('4A'), out('3Y'), inp('3B'), inp('3A'), inp('S'), inp('G'),
    ],
    model: {
      kind: 'mux2x4',
      sel: 'S',
      oe: 'G',
      units: [
        { a: '1A', b: '1B', y: '1Y' },
        { a: '2A', b: '2B', y: '2Y' },
        { a: '3A', b: '3B', y: '3Y' },
        { a: '4A', b: '4B', y: '4Y' },
      ],
    },
  },
  {
    type: '74LS112',
    name: '74LS112',
    subtitle: '双 J-K 负沿触发器',
    category: '触发器',
    description: '双 J-K 触发器，下降沿翻转，异步预置/清零低有效，标准 16 脚 DIP。',
    tags: ['flipflop', 'jk', '74ls112'],
    domains: DOMAINS,
    left: [
      inp('1CLK'), inp('1K'), inp('1J'), inp('1PRE'), inp('1CLR'), out('1Q'), out('1QN'), pw('GND'),
    ],
    right: [
      pw('VCC'), out('2QN'), out('2Q'), inp('2CLR'), inp('2PRE'), inp('2J'), inp('2K'), inp('2CLK'),
    ],
    model: {
      kind: 'jk',
      edge: 'falling',
      units: [
        { j: '1J', k: '1K', clk: '1CLK', pre: '1PRE', clr: '1CLR', q: '1Q', qn: '1QN' },
        { j: '2J', k: '2K', clk: '2CLK', pre: '2PRE', clr: '2CLR', q: '2Q', qn: '2QN' },
      ],
    },
  },
  {
    type: '74LS165',
    name: '74LS165',
    subtitle: '八位并行输入移位寄存器',
    category: '移位寄存器',
    description: '八位并行置入/串行输出移位寄存器，SH/LD 低有效置入，CLK INH 高禁止，标准 16 脚 DIP。',
    tags: ['shift', 'piso', '74ls165'],
    domains: DOMAINS,
    left: [
      inp('SH/LD'), inp('CLK'), inp('CLK INH'), inp('SER'), inp('A'), inp('B'), inp('C'), inp('D'), pw('GND'),
    ],
    right: [pw('VCC'), inp('H'), inp('G'), inp('F'), inp('E'), out('QH'), out('QHN'), p('NC15', 'NC')],
    model: {
      kind: 'shift165',
      load: 'SH/LD',
      clk: 'CLK',
      clkInh: 'CLK INH',
      ser: 'SER',
      d: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      qh: 'QH',
      qhn: 'QHN',
    },
  },
  quad2('CD4011', 'CD4011', '四组二输入与非门（CMOS）', 'nand'),
  {
    type: 'CD4013',
    name: 'CD4013',
    subtitle: '双 D 触发器（CMOS）',
    category: '触发器',
    description: '双 D 触发器，上升沿写入，SET/RESET 高有效，标准 14 脚 DIP。',
    tags: ['flipflop', 'cmos', 'cd4013'],
    domains: DOMAINS,
    left: [out('1Q'), out('1QN'), inp('1CLK'), inp('1D'), inp('1SET'), inp('1RESET'), pw('GND')],
    right: [pw('VCC'), inp('2RESET'), inp('2SET'), inp('2D'), inp('2CLK'), out('2QN'), out('2Q')],
    model: {
      kind: 'dff',
      edge: 'rising',
      units: [
        { d: '1D', q: '1Q', qn: '1QN', clk: '1CLK', pre: '1SET', clr: '1RESET' },
        { d: '2D', q: '2Q', qn: '2QN', clk: '2CLK', pre: '2SET', clr: '2RESET' },
      ],
    },
  },
  quad2('CD4030', 'CD4030', '四组二输入异或门（CMOS）', 'xor'),
  {
    type: '74LS90',
    name: '74LS90',
    subtitle: '十进制计数器',
    category: '计数器',
    description: '十进制纹波计数器（简化为单时钟四位输出），CLR 高电平清零，标准 14 脚 DIP。',
    tags: ['counter', 'decade', '74ls90'],
    domains: DOMAINS,
    left: [inp('CLK'), out('Q0'), out('Q1'), out('Q2'), out('Q3'), pw('GND')],
    right: [pw('VCC'), inp('CLR'), p('NC12', 'NC'), p('NC13', 'NC'), p('NC14', 'NC'), p('NC15', 'NC')],
    model: {
      kind: 'ripple',
      units: [{ clk: 'CLK', clr: 'CLR', q: ['Q0', 'Q1', 'Q2', 'Q3'], mod: 10 }],
      edge: 'falling',
      clearActive: 'high',
    },
  },
  {
    type: '74LS145',
    name: '74LS145',
    subtitle: 'BCD－十进制译码器',
    category: '译码与选择',
    description: 'BCD 到十进制译码器，输出低有效，可驱动数码管或继电器，标准 16 脚 DIP。',
    tags: ['decoder', 'bcd', '74ls145'],
    domains: DOMAINS,
    left: [inp('A'), inp('B'), inp('C'), inp('D'), pw('GND')],
    right: [
      pw('VCC'), out('0'), out('1'), out('2'), out('3'), out('4'),
      out('5'), out('6'), out('7'), out('8'), out('9'),
    ],
    model: {
      kind: 'bcdDec',
      a: 'A',
      b: 'B',
      c: 'C',
      d: 'D',
      y: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    },
  },
  {
    type: '74LS158',
    name: '74LS158',
    subtitle: '四组 2 选 1 反相输出',
    category: '译码与选择',
    description: '四组二选一数据选择器，输出为所选输入的反码，标准 16 脚 DIP。',
    tags: ['mux', 'invert', '74ls158'],
    domains: DOMAINS,
    left: [inp('1A'), inp('1B'), out('1Y'), inp('2A'), inp('2B'), out('2Y'), pw('GND')],
    right: [
      pw('VCC'), out('4Y'), inp('4B'), inp('4A'), out('3Y'), inp('3B'), inp('3A'), inp('S'), inp('G'),
    ],
    model: {
      kind: 'mux2x4',
      sel: 'S',
      oe: 'G',
      invert: true,
      units: [
        { a: '1A', b: '1B', y: '1Y' },
        { a: '2A', b: '2B', y: '2Y' },
        { a: '3A', b: '3B', y: '3Y' },
        { a: '4A', b: '4B', y: '4Y' },
      ],
    },
  },
  quad2('CD4001', 'CD4001', '四组二输入或非门（CMOS）', 'nor'),
  triple3('CD4023', 'CD4023', '三组三输入与非门（CMOS）', 'nand'),
  {
    type: '74LS166',
    name: '74LS166',
    subtitle: '八位并行输入移位寄存器',
    category: '移位寄存器',
    description: '八位并行置入/串行输出移位寄存器，SH/LD 低有效置入，CLK INH 高禁止，标准 16 脚 DIP。',
    tags: ['shift', 'piso', '74ls166'],
    domains: DOMAINS,
    left: [
      inp('SH/LD'), inp('CLK'), inp('CLK INH'), inp('SER'), inp('A'), inp('B'), inp('C'), inp('D'), pw('GND'),
    ],
    right: [pw('VCC'), inp('H'), inp('G'), inp('F'), inp('E'), out('QH'), p('NC14', 'NC'), p('NC15', 'NC')],
    model: {
      kind: 'shift165',
      load: 'SH/LD',
      clk: 'CLK',
      clkInh: 'CLK INH',
      ser: 'SER',
      d: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      qh: 'QH',
    },
  },
];
