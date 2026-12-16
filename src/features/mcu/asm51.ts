/**
 * 极简 8051 汇编器（浏览器端）：支持示例与 AI 固件常用的指令及 .ORG/.DB 伪指令。
 * 供 AI 固件工具与测试复用，不依赖 Node 环境。
 */

const SFR_NAMES: Record<string, number> = {
  P0: 0x80,
  SP: 0x81,
  DPL: 0x82,
  DPH: 0x83,
  TCON: 0x88,
  TMOD: 0x89,
  TL0: 0x8a,
  TL1: 0x8b,
  TH0: 0x8c,
  TH1: 0x8d,
  P1: 0x90,
  SCON: 0x98,
  SBUF: 0x99,
  P2: 0xa0,
  IE: 0xa8,
  P3: 0xb0,
  IP: 0xb8,
  PSW: 0xd0,
  ACC: 0xe0,
  B: 0xf0,
};

const BIT_NAMES: Record<string, number> = {
  IT0: 0x88,
  IE0: 0x89,
  IT1: 0x8a,
  IE1: 0x8b,
  TR0: 0x8c,
  TF0: 0x8d,
  TR1: 0x8e,
  TF1: 0x8f,
  RI: 0x98,
  TI: 0x99,
  EX0: 0xa8,
  ET0: 0xa9,
  EX1: 0xaa,
  ET1: 0xab,
  ES: 0xac,
  EA: 0xaf,
  CY: 0xd7,
  AC: 0xd6,
  F0: 0xd5,
  RS0: 0xd3,
  RS1: 0xd4,
  OV: 0xd2,
};
for (let bank = 0; bank < 4; bank += 1) {
  for (let bit = 0; bit < 8; bit += 1) {
    BIT_NAMES[`${bank * 8 + bit}`] = 0x20 + bank * 8 + bit;
  }
}
for (let port = 0; port < 4; port += 1) {
  for (let bit = 0; bit < 8; bit += 1) {
    BIT_NAMES[`P${port}.${bit}`] = 0x80 + port * 0x10 + bit;
  }
}
for (let bit = 0; bit < 8; bit += 1) BIT_NAMES[`ACC.${bit}`] = 0xe0 + bit;

const isReg = (t: string): boolean => /^R[0-7]$/.test(t);
const regNum = (t: string): number => Number(t[1]);
const isIndirect = (t: string): boolean => t === '@R0' || t === '@R1';
const indNum = (t: string): number => Number(t[2]);

function splitOps(text: string): string[] {
  if (!text.trim()) return [];
  return text.split(',').map((s) => s.trim());
}

function parseValue(token: string, labels: Map<string, number>, addr: number, pass: 1 | 2): number {
  const raw = token.trim();
  if (!raw) return 0;
  if (raw === '$') return addr;
  if (/^0x[0-9a-f]+$/i.test(raw)) return Number.parseInt(raw.slice(2), 16);
  if (/^[0-9a-f]+H$/i.test(raw)) return Number.parseInt(raw.slice(0, -1), 16);
  if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10);
  const upper = raw.toUpperCase();
  if (SFR_NAMES[upper] !== undefined) return SFR_NAMES[upper];
  if (BIT_NAMES[upper] !== undefined) return BIT_NAMES[upper];
  for (const [name, value] of labels) {
    if (name === raw || name.toUpperCase() === upper) return value;
  }
  if (pass === 1) return 0;
  throw new Error(`无法解析操作数：${token}`);
}

function imm(token: string, labels: Map<string, number>, addr: number, pass: 1 | 2): number {
  if (!token.startsWith('#')) throw new Error(`需要立即数：${token}`);
  return parseValue(token.slice(1), labels, addr, pass);
}

function rel(token: string, labels: Map<string, number>, addr: number, len: number, pass: 1 | 2): number {
  const target = parseValue(token, labels, addr, pass);
  const delta = target - (addr + len);
  if (pass === 1) return 0;
  if (delta < -128 || delta > 127) throw new Error(`相对跳转越界：${token} (${delta})`);
  return delta & 0xff;
}

const hi = (v: number): number => (v >> 8) & 0xff;
const lo = (v: number): number => v & 0xff;

function encode(
  mn: string,
  ops: string[],
  addr: number,
  labels: Map<string, number>,
  pass: 1 | 2,
): number[] {
  switch (mn) {
    case 'NOP':
      return [0x00];
    case 'RET':
      return [0x22];
    case 'RETI':
      return [0x32];
    case 'MUL':
      return [0xa4];
    case 'DIV':
      return [0x84];
    case 'DA':
      return [0xd4];
    case 'RR':
      return [0x03];
    case 'RL':
      return [0x23];
    case 'RRC':
      return [0x13];
    case 'RLC':
      return [0x33];
    case 'SWAP':
      return [0xc4];
    case 'MOV': {
      const [d, s] = ops;
      if (!d || !s) throw new Error('MOV 需要两个操作数');
      if (d === 'A') {
        if (s.startsWith('#')) return [0x74, imm(s, labels, addr, pass)];
        if (isReg(s)) return [0xe8 + regNum(s)];
        if (isIndirect(s)) return [0xe6 + indNum(s)];
        return [0xe5, parseValue(s, labels, addr, pass)];
      }
      if (d === 'DPTR' && s.startsWith('#')) {
        const v = imm(s, labels, addr, pass);
        return [0x90, hi(v), lo(v)];
      }
      if (d === 'C') return [0xa2, parseValue(s, labels, addr, pass)];
      if (s === 'C') return [0x92, parseValue(d, labels, addr, pass)];
      if (isReg(d)) {
        if (s === 'A') return [0xf8 + regNum(d)];
        if (s.startsWith('#')) return [0x78 + regNum(d), imm(s, labels, addr, pass)];
        return [0xa8 + regNum(d), parseValue(s, labels, addr, pass)];
      }
      if (isIndirect(d)) {
        if (s === 'A') return [0xf6 + indNum(d)];
        if (s.startsWith('#')) return [0x76 + indNum(d), imm(s, labels, addr, pass)];
        return [0xa6 + indNum(d), parseValue(s, labels, addr, pass)];
      }
      if (s === 'A') return [0xf5, parseValue(d, labels, addr, pass)];
      if (s.startsWith('#')) {
        return [0x75, parseValue(d, labels, addr, pass), imm(s, labels, addr, pass)];
      }
      if (isReg(s)) return [0x88 + regNum(s), parseValue(d, labels, addr, pass)];
      if (isIndirect(s)) return [0x86 + indNum(s), parseValue(d, labels, addr, pass)];
      return [0x85, parseValue(s, labels, addr, pass), parseValue(d, labels, addr, pass)];
    }
    case 'SETB':
      return ops[0] === 'C' ? [0xd3] : [0xd2, parseValue(ops[0], labels, addr, pass)];
    case 'CLR':
      return ops[0] === 'C' ? [0xc3] : [0xc2, parseValue(ops[0], labels, addr, pass)];
    case 'CPL':
      if (ops[0] === 'C') return [0xb3];
      if (ops[0] === 'A') return [0xf4];
      return [0xb2, parseValue(ops[0], labels, addr, pass)];
    case 'INC':
      if (ops[0] === 'A') return [0x04];
      if (ops[0] === 'DPTR') return [0xa3];
      if (isReg(ops[0])) return [0x08 + regNum(ops[0])];
      if (isIndirect(ops[0])) return [0x06 + indNum(ops[0])];
      return [0x05, parseValue(ops[0], labels, addr, pass)];
    case 'DEC':
      if (ops[0] === 'A') return [0x14];
      if (isReg(ops[0])) return [0x18 + regNum(ops[0])];
      if (isIndirect(ops[0])) return [0x16 + indNum(ops[0])];
      return [0x15, parseValue(ops[0], labels, addr, pass)];
    case 'ADD':
    case 'ADDC':
    case 'SUBB': {
      const table = {
        ADD: { imm: 0x24, dir: 0x25, ind: 0x26, reg: 0x28 },
        ADDC: { imm: 0x34, dir: 0x35, ind: 0x36, reg: 0x38 },
        SUBB: { imm: 0x94, dir: 0x95, ind: 0x96, reg: 0x98 },
      }[mn]!;
      if (ops[0] !== 'A') throw new Error(`${mn} 仅支持 A 目标`);
      const s = ops[1] ?? '';
      if (s.startsWith('#')) return [table.imm, imm(s, labels, addr, pass)];
      if (isReg(s)) return [table.reg + regNum(s)];
      if (isIndirect(s)) return [table.ind + indNum(s)];
      return [table.dir, parseValue(s, labels, addr, pass)];
    }
    case 'ANL':
    case 'ORL':
    case 'XRL': {
      const table = {
        ANL: { aImm: 0x54, aDir: 0x55, aInd: 0x56, aReg: 0x58, dirA: 0x52, dirImm: 0x53 },
        ORL: { aImm: 0x44, aDir: 0x45, aInd: 0x46, aReg: 0x48, dirA: 0x42, dirImm: 0x43 },
        XRL: { aImm: 0x64, aDir: 0x65, aInd: 0x66, aReg: 0x68, dirA: 0x62, dirImm: 0x63 },
      }[mn]!;
      if (ops[0] === 'A') {
        const s = ops[1] ?? '';
        if (s.startsWith('#')) return [table.aImm, imm(s, labels, addr, pass)];
        if (isReg(s)) return [table.aReg + regNum(s)];
        if (isIndirect(s)) return [table.aInd + indNum(s)];
        return [table.aDir, parseValue(s, labels, addr, pass)];
      }
      if (ops[0] === 'C') {
        const negate = (ops[1] ?? '').startsWith('/');
        const bit = parseValue(negate ? ops[1].slice(1) : ops[1], labels, addr, pass);
        if (mn === 'ORL') return [negate ? 0xa0 : 0x72, bit];
        if (mn === 'ANL') return [negate ? 0xb0 : 0x82, bit];
        throw new Error('XRL C,bit 不存在');
      }
      const s = ops[1] ?? '';
      if (s === 'A') return [table.dirA, parseValue(ops[0], labels, addr, pass)];
      if (s.startsWith('#')) {
        return [table.dirImm, parseValue(ops[0], labels, addr, pass), imm(s, labels, addr, pass)];
      }
      throw new Error(`${mn} 不支持的操作数组合`);
    }
    case 'JZ':
      return [0x60, rel(ops[0], labels, addr, 2, pass)];
    case 'JNZ':
      return [0x70, rel(ops[0], labels, addr, 2, pass)];
    case 'JC':
      return [0x40, rel(ops[0], labels, addr, 2, pass)];
    case 'JNC':
      return [0x50, rel(ops[0], labels, addr, 2, pass)];
    case 'JB':
      return [0x20, parseValue(ops[0], labels, addr, pass), rel(ops[1], labels, addr, 3, pass)];
    case 'JNB':
      return [0x30, parseValue(ops[0], labels, addr, pass), rel(ops[1], labels, addr, 3, pass)];
    case 'JBC':
      return [0x10, parseValue(ops[0], labels, addr, pass), rel(ops[1], labels, addr, 3, pass)];
    case 'SJMP':
      return [0x80, rel(ops[0], labels, addr, 2, pass)];
    case 'LJMP':
      return [0x02, hi(parseValue(ops[0], labels, addr, pass)), lo(parseValue(ops[0], labels, addr, pass))];
    case 'LCALL':
      return [0x12, hi(parseValue(ops[0], labels, addr, pass)), lo(parseValue(ops[0], labels, addr, pass))];
    case 'DJNZ':
      if (isReg(ops[0])) return [0xd8 + regNum(ops[0]), rel(ops[1], labels, addr, 2, pass)];
      return [0xd5, parseValue(ops[0], labels, addr, pass), rel(ops[1], labels, addr, 3, pass)];
    case 'CJNE': {
      const [a, b, target] = ops;
      if (a === 'A' && b.startsWith('#')) {
        return [0xb4, imm(b, labels, addr, pass), rel(target, labels, addr, 3, pass)];
      }
      if (a === 'A') {
        return [0xb5, parseValue(b, labels, addr, pass), rel(target, labels, addr, 3, pass)];
      }
      if (isIndirect(a) && b.startsWith('#')) {
        return [0xb6 + indNum(a), imm(b, labels, addr, pass), rel(target, labels, addr, 3, pass)];
      }
      if (isReg(a) && b.startsWith('#')) {
        return [0xb8 + regNum(a), imm(b, labels, addr, pass), rel(target, labels, addr, 3, pass)];
      }
      throw new Error('CJNE 仅支持 A/#、A/direct、@Ri/#、Rn/#');
    }
    case 'PUSH':
      return [0xc0, parseValue(ops[0], labels, addr, pass)];
    case 'POP':
      return [0xd0, parseValue(ops[0], labels, addr, pass)];
    case 'MOVC':
      if (ops[1] === '@A+DPTR') return [0x93];
      if (ops[1] === '@A+PC') return [0x83];
      throw new Error('MOVC 仅支持 @A+DPTR / @A+PC');
    case 'MOVX':
      if (ops[0] === 'A' && ops[1] === '@DPTR') return [0xe0];
      if (ops[0] === '@DPTR' && ops[1] === 'A') return [0xf0];
      if (ops[0] === 'A' && isIndirect(ops[1])) return [0xe2 + indNum(ops[1])];
      if (isIndirect(ops[0]) && ops[1] === 'A') return [0xf2 + indNum(ops[0])];
      throw new Error('MOVX 操作数非法');
    case 'JMP':
      return [0x73];
    default:
      throw new Error(`暂不支持的指令：${mn}`);
  }
}

function parseDb(rest: string, labels: Map<string, number>, addr: number, pass: 1 | 2): number[] {
  const bytes: number[] = [];
  let i = 0;
  while (i < rest.length) {
    while (i < rest.length && (rest[i] === ' ' || rest[i] === '\t' || rest[i] === ',')) i += 1;
    if (i >= rest.length) break;
    if (rest[i] === '"') {
      i += 1;
      while (i < rest.length && rest[i] !== '"') {
        bytes.push(rest.charCodeAt(i) & 0xff);
        i += 1;
      }
      if (i >= rest.length) throw new Error('字符串缺少结束引号');
      i += 1;
    } else {
      let end = i;
      while (end < rest.length && rest[end] !== ',') end += 1;
      bytes.push(parseValue(rest.slice(i, end).trim(), labels, addr, pass) & 0xff);
      i = end;
    }
  }
  return bytes;
}

export interface Assemble51Result {
  image: Uint8Array;
  baseAddress: number;
  size: number;
  labels: Record<string, number>;
}

/** 汇编 8051 源码，返回从地址 0 开始的镜像。 */
export function assemble51(source: string): Assemble51Result {
  const lines = source.split(/\r?\n/);
  const labels = new Map<string, number>();

  const runPass = (pass: 1 | 2): Array<{ addr: number; bytes: number[] }> => {
    let pc = 0;
    const emitted: Array<{ addr: number; bytes: number[] }> = [];
    for (const rawLine of lines) {
      let line = rawLine;
      const comment = line.indexOf(';');
      if (comment >= 0) line = line.slice(0, comment);
      line = line.trim();
      if (!line) continue;

      let labelMatch = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
      while (labelMatch) {
        if (pass === 1) {
          if (labels.has(labelMatch[1])) throw new Error(`重复标签：${labelMatch[1]}`);
          labels.set(labelMatch[1], pc);
        }
        line = labelMatch[2].trim();
        labelMatch = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
      }
      if (!line) continue;

      if (/^\.ORG\b/i.test(line)) {
        pc = parseValue(line.replace(/^\.ORG\s+/i, '').trim(), labels, pc, pass);
        continue;
      }
      if (/^\.DB\b/i.test(line)) {
        const bytes = parseDb(line.replace(/^\.DB\s+/i, ''), labels, pc, pass);
        if (pass === 2) emitted.push({ addr: pc, bytes });
        pc += bytes.length;
        continue;
      }

      const match = line.match(/^([A-Za-z]+)\s*(.*)$/);
      if (!match) throw new Error(`无法识别：${line}`);
      const mn = match[1].toUpperCase();
      const ops = splitOps(match[2]);
      const bytes = encode(mn, ops, pc, labels, pass);
      if (pass === 2) emitted.push({ addr: pc, bytes });
      pc += bytes.length;
    }
    return emitted;
  };

  runPass(1);
  const emitted = runPass(2);
  let size = 0;
  for (const item of emitted) size = Math.max(size, item.addr + item.bytes.length);
  const image = new Uint8Array(size);
  for (const item of emitted) image.set(item.bytes, item.addr);
  return { image, baseAddress: 0, size, labels: Object.fromEntries(labels) };
}
