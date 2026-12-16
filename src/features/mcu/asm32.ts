/**
 * 极简 Thumb-1（Cortex-M3 / STM32F103）汇编器：
 * 支持常用数据处理、内存访问、分支/调用、PUSH/POP 与 .org/.word/.hword/.byte/.ascii 伪指令。
 * 常量通过 `ldr rX, =值` 自动放入末尾文字池，方便 AI 生成可执行固件。
 */

const THUMB_BASE = 0x08000000;

export interface Assemble32Result {
  image: Uint8Array;
  baseAddress: number;
  size: number;
  labels: Record<string, number>;
  literals: number;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "'") {
      const end = expr.indexOf("'", i + 1);
      if (end < 0) throw new Error(`字符字面量缺少结束引号：${expr}`);
      const body = unescapeChar(expr.slice(i + 1, end));
      tokens.push({ type: 'num', value: body.charCodeAt(0) & 0xff });
      i = end + 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const hex = /^0x[0-9a-f]+/i.exec(expr.slice(i));
      if (hex) {
        tokens.push({ type: 'num', value: Number.parseInt(hex[0].slice(2), 16) });
        i += hex[0].length;
        continue;
      }
      const bin = /^0b[01]+/i.exec(expr.slice(i));
      if (bin) {
        tokens.push({ type: 'num', value: Number.parseInt(bin[0].slice(2), 2) });
        i += bin[0].length;
        continue;
      }
      const dec = /^\d+/.exec(expr.slice(i))!;
      tokens.push({ type: 'num', value: Number.parseInt(dec[0], 10) });
      i += dec[0].length;
      continue;
    }
    if (/[A-Za-z_.$]/.test(ch)) {
      const ident = /^[A-Za-z_.$][\w.$]*/.exec(expr.slice(i))!;
      tokens.push({ type: 'ident', name: ident[0] });
      i += ident[0].length;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<<' || two === '>>') {
      tokens.push({ type: 'op', op: two });
      i += 2;
      continue;
    }
    if ('+-*/%&|^~()'.includes(ch)) {
      tokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }
    throw new Error(`表达式包含无法识别的字符「${ch}」：${expr}`);
  }
  return tokens;
}

function unescapeChar(text: string): string {
  return text
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\0/g, '\0')
    .replace(/\\\\/g, '\\');
}

function evalExpr(
  expr: string,
  labels: Map<string, number>,
  pc: number,
  fnNames?: Map<string, number>,
): number {
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const eat = (op: string): boolean => {
    const t = peek();
    if (t && t.type === 'op' && t.op === op) {
      pos += 1;
      return true;
    }
    return false;
  };

  const primary = (): number => {
    const t = peek();
    if (!t) throw new Error(`表达式不完整：${expr}`);
    if (t.type === 'num') {
      pos += 1;
      return t.value;
    }
    if (t.type === 'ident') {
      pos += 1;
      if (t.name === '$' || t.name === '.') return pc;
      const exact = labels.get(t.name);
      if (exact !== undefined) return exact;
      if (fnNames?.has(t.name)) return fnNames.get(t.name)!;
      const upper = t.name.toUpperCase();
      for (const [name, value] of labels) {
        if (name.toUpperCase() === upper) return value;
      }
      throw new Error(`未定义的符号「${t.name}」`);
    }
    if (t.op === '(') {
      pos += 1;
      const v = parseOr();
      if (!eat(')')) throw new Error(`缺少右括号：${expr}`);
      return v;
    }
    if (t.op === '-' || t.op === '+' || t.op === '~') {
      pos += 1;
      const v = primary();
      if (t.op === '-') return -v;
      if (t.op === '~') return ~v;
      return v;
    }
    throw new Error(`表达式语法错误：${expr}`);
  };

  const parseMul = (): number => {
    let v = primary();
    for (;;) {
      if (eat('*')) v *= primary();
      else if (eat('/')) v = Math.trunc(v / primary());
      else if (eat('%')) v %= primary();
      else return v;
    }
  };
  const parseAdd = (): number => {
    let v = parseMul();
    for (;;) {
      if (eat('+')) v += parseMul();
      else if (eat('-')) v -= parseMul();
      else return v;
    }
  };
  const parseShift = (): number => {
    let v = parseAdd();
    for (;;) {
      if (eat('<<')) v = v << parseAdd();
      else if (eat('>>')) v = v >> parseAdd();
      else return v;
    }
  };
  const parseAnd = (): number => {
    let v = parseShift();
    while (eat('&')) v &= parseShift();
    return v;
  };
  const parseXor = (): number => {
    let v = parseAnd();
    while (eat('^')) v ^= parseAnd();
    return v;
  };
  const parseOr = (): number => {
    let v = parseXor();
    while (eat('|')) v |= parseXor();
    return v;
  };

  const value = parseOr();
  if (pos < tokens.length) throw new Error(`表达式多余内容：${expr}`);
  return value;
}

function splitTopLevel(text: string, delimiter = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') depth += 1;
    else if (ch === ']' || ch === ')' || ch === '}') depth -= 1;
    else if (ch === delimiter && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail || parts.length > 0) parts.push(tail);
  return parts.filter((p) => p.length > 0 || parts.length === 1);
}

function stripComment(line: string): string {
  let quote = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ';') return line.slice(0, i);
    if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

interface ParsedLine {
  lineNo: number;
  labels: string[];
  directive?: string;
  directiveArg?: string;
  mnemonic?: string;
  operandsText?: string;
  addr?: number;
}

type ByteItem = { kind: 'str'; text: string } | { kind: 'expr'; expr: string };

function parseByteItems(text: string): ByteItem[] {
  const items: ByteItem[] = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === ',')) i += 1;
    if (i >= text.length) break;
    if (text[i] === '"') {
      i += 1;
      let str = '';
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length) {
          str += text[i] + text[i + 1];
          i += 2;
        } else {
          str += text[i];
          i += 1;
        }
      }
      if (i >= text.length) throw new Error('字符串缺少结束引号');
      i += 1;
      items.push({ kind: 'str', text: unescapeChar(str) });
      continue;
    }
    let end = i;
    let depth = 0;
    let quote = '';
    while (end < text.length) {
      const ch = text[end];
      if (quote) {
        if (ch === quote && text[end - 1] !== '\\') quote = '';
        end += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        end += 1;
        continue;
      }
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      if (ch === ',' && depth === 0) break;
      end += 1;
    }
    const expr = text.slice(i, end).trim();
    if (expr) items.push({ kind: 'expr', expr });
    i = end + 1;
  }
  return items;
}

function byteItemsSize(items: ByteItem[]): number {
  let size = 0;
  for (const item of items) {
    if (item.kind === 'str') size += item.text.length;
    else {
      // 字符字面量按 1 字节计算，其余表达式也占 1 字节。
      size += 1;
    }
  }
  return size;
}

function parseStringLiteral(arg: string): string {
  const trimmed = arg.trim();
  const match = /^"([\s\S]*)"$/.exec(trimmed);
  if (!match) throw new Error(`需要字符串字面量：${arg}`);
  return unescapeChar(match[1].replace(/\\"/g, '"'));
}

function parseReg(text: string, lowOnly = true): number {
  const t = text.trim().toLowerCase();
  const special: Record<string, number> = { sp: 13, lr: 14, pc: 15 };
  let num = -1;
  if (special[t] !== undefined) num = special[t];
  else {
    const m = /^r(\d+)$/.exec(t);
    if (m) num = Number(m[1]);
  }
  if (num < 0 || num > 15) throw new Error(`无效寄存器：${text}`);
  if (lowOnly && num > 7) throw new Error(`该指令只支持低寄存器 r0–r7：${text}`);
  return num;
}

const isRegToken = (text: string): boolean => /^(r\d+|sp|lr|pc)$/i.test(text.trim());

function parseImmExpr(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('#')) throw new Error(`需要立即数 #值：${text}`);
  return trimmed.slice(1).trim();
}

interface MemOperand {
  rn: number;
  imm?: number;
  rm?: number;
}

function parseMemOperand(text: string, labels: Map<string, number>, addr: number): MemOperand {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    throw new Error(`内存操作数应写成 [rn] / [rn, #imm]：${text}`);
  }
  const inner = trimmed.slice(1, -1);
  const parts = splitTopLevel(inner);
  const rn = parseReg(parts[0] ?? '', true);
  if (parts.length === 1) return { rn };
  if (parts.length !== 2) throw new Error(`内存操作数格式错误：${text}`);
  const off = parts[1].trim();
  if (isRegToken(off)) return { rn, rm: parseReg(off, true) };
  if (off.startsWith('#')) return { rn, imm: evalExpr(off.slice(1), labels, addr) };
  return { rn, imm: evalExpr(off, labels, addr) };
}

const CONDITION_CODES: Record<string, number> = {
  eq: 0,
  ne: 1,
  cs: 2,
  hs: 2,
  cc: 3,
  lo: 3,
  mi: 4,
  pl: 5,
  vs: 6,
  vc: 7,
  hi: 8,
  ls: 9,
  ge: 10,
  lt: 11,
  gt: 12,
  le: 13,
};

const MANUAL_MNEMONICS = new Set([
  'nop', 'bx', 'bl', 'b', 'push', 'pop', 'mov', 'movs', 'add', 'adds', 'sub', 'subs',
  'lsl', 'lsls', 'lsr', 'lsrs', 'asr', 'asrs', 'and', 'ands', 'orr', 'orrs', 'eor', 'eors',
  'bic', 'bics', 'mvn', 'mvns', 'mul', 'muls', 'tst', 'cmp', 'cmn', 'ldr', 'str', 'ldrb', 'strb',
  'ldrh', 'strh', 'ldrsb', 'ldrsh', 'adr',
  ...Object.keys(CONDITION_CODES).map((code) => `b${code}`),
]);

interface EncodeContext {
  labels: Map<string, number>;
  pool: Map<string, number>;
}

function encodeInstruction(
  mnemonic: string,
  operandsText: string,
  addr: number,
  ctx: EncodeContext,
): number[] {
  const ops = splitTopLevel(operandsText);
  const { labels, pool } = ctx;
  const word16 = (w: number): number[] => [w & 0xff, (w >> 8) & 0xff];
  const evalOp = (expr: string): number => evalExpr(expr, labels, addr);

  const memTable = (
    kind: 'ldr' | 'str' | 'ldrb' | 'strb' | 'ldrh' | 'strh' | 'ldrsb' | 'ldrsh',
  ): { immBase?: number; regBase?: number; scale: number; immMax: number } => {
    switch (kind) {
      case 'ldr': return { immBase: 0x6800, regBase: 0x5800, scale: 4, immMax: 124 };
      case 'str': return { immBase: 0x6000, regBase: 0x5000, scale: 4, immMax: 124 };
      case 'ldrb': return { immBase: 0x7800, regBase: 0x5c00, scale: 1, immMax: 31 };
      case 'strb': return { immBase: 0x7000, regBase: 0x5400, scale: 1, immMax: 31 };
      case 'ldrh': return { immBase: 0x8800, regBase: 0x5a00, scale: 2, immMax: 62 };
      case 'strh': return { immBase: 0x8000, regBase: 0x5200, scale: 2, immMax: 62 };
      case 'ldrsb': return { regBase: 0x5600, scale: 1, immMax: 0 };
      case 'ldrsh': return { regBase: 0x5e00, scale: 1, immMax: 0 };
    }
  };

  switch (mnemonic) {
    case 'nop':
      return word16(0xbf00);
    case 'bx': {
      const rm = parseReg(ops[0] ?? 'lr', false);
      return word16(0x4700 | (rm << 3));
    }
    case 'bl': {
      const target = evalOp(ops[0] ?? '');
      const offset = target - (addr + 4);
      if (offset % 2 !== 0) throw new Error('BL 目标地址必须按 2 字节对齐');
      if (offset < -0x1000000 || offset > 0xfffffe) throw new Error('BL 跳转超出范围');
      const s = (offset >> 24) & 1;
      const i1 = (offset >> 23) & 1;
      const i2 = (offset >> 22) & 1;
      const j1 = (~(i1 ^ s)) & 1;
      const j2 = (~(i2 ^ s)) & 1;
      const imm10 = (offset >> 12) & 0x3ff;
      const imm11 = (offset >> 1) & 0x7ff;
      const hw1 = 0xf000 | (s << 10) | imm10;
      const hw2 = 0xd000 | (j1 << 13) | (j2 << 11) | imm11;
      return [...word16(hw1), ...word16(hw2)];
    }
    case 'b': {
      const target = evalOp(ops[0] ?? '');
      const delta = target - (addr + 4);
      if (delta % 2 !== 0) throw new Error('B 跳转目标未按 2 字节对齐');
      if (delta < -2048 || delta > 2046) throw new Error(`B 跳转超出范围（目标 0x${target.toString(16)}）`);
      return word16(0xe000 | ((delta >> 1) & 0x7ff));
    }
    case 'push':
    case 'pop': {
      const arg = (ops[0] ?? '').trim();
      if (!arg.startsWith('{') || !arg.endsWith('}')) throw new Error(`${mnemonic} 需要寄存器列表 {r0, lr}`);
      const regs = arg.slice(1, -1).split(',').map((r) => r.trim()).filter(Boolean);
      let mask = 0;
      let extra = 0;
      for (const reg of regs) {
        const num = parseReg(reg, false);
        if (num <= 7) mask |= 1 << num;
        else if (mnemonic === 'push' && num === 14) extra = 0x100;
        else if (mnemonic === 'pop' && num === 15) extra = 0x100;
        else throw new Error(`${mnemonic} 不支持寄存器 ${reg}`);
      }
      return word16((mnemonic === 'push' ? 0xb400 : 0xbc00) | extra | mask);
    }
    case 'mov':
    case 'movs': {
      const rd = parseReg(ops[0] ?? '', true);
      const src = (ops[1] ?? '').trim();
      if (isRegToken(src)) {
        const rm = parseReg(src, true);
        return word16((rm << 3) | rd); // lsls rd, rm, #0
      }
      const value = evalOp(parseImmExpr(src));
      if (value < 0 || value > 255) throw new Error(`MOV 立即数超出 0–255：${value}`);
      return word16(0x2000 | (rd << 8) | value);
    }
    case 'add':
    case 'adds':
    case 'sub':
    case 'subs': {
      const isSub = mnemonic.startsWith('sub');
      const list = mnemonic === 'add' || mnemonic === 'sub' ? ops : ops;
      const rd = parseReg(list[0] ?? '', true);
      if (list.length === 2) {
        const second = list[1].trim();
        if (isRegToken(second)) {
          const rm = parseReg(second, true);
          return word16((isSub ? 0x1a00 : 0x1800) | (rm << 6) | (rd << 3) | rd);
        }
        const imm = evalOp(parseImmExpr(second));
        if (imm < 0 || imm > 255) throw new Error(`${mnemonic.toUpperCase()} 立即数超出 0–255：${imm}`);
        return word16((isSub ? 0x3800 : 0x3000) | (rd << 8) | imm);
      }
      const rn = parseReg(list[1] ?? '', true);
      const third = (list[2] ?? '').trim();
      if (isRegToken(third)) {
        const rm = parseReg(third, true);
        return word16((isSub ? 0x1a00 : 0x1800) | (rm << 6) | (rn << 3) | rd);
      }
      const imm = evalOp(parseImmExpr(third));
      if (imm < 0 || imm > 7) throw new Error(`三位 ${mnemonic.toUpperCase()} 立即数超出 0–7：${imm}`);
      return word16((isSub ? 0x1e00 : 0x1c00) | (imm << 6) | (rn << 3) | rd);
    }
    case 'lsl':
    case 'lsls':
    case 'lsr':
    case 'lsrs':
    case 'asr':
    case 'asrs': {
      const kind = mnemonic.replace(/s$/, '');
      const baseImm = kind === 'lsl' ? 0x0000 : kind === 'lsr' ? 0x0800 : 0x1000;
      const baseReg = kind === 'lsl' ? 0x4080 : kind === 'lsr' ? 0x40c0 : 0x4100;
      const rd = parseReg(ops[0] ?? '', true);
      const second = (ops[1] ?? '').trim();
      if (ops.length >= 3) {
        const rm = parseReg(second, true);
        const imm = evalOp(parseImmExpr((ops[2] ?? '').trim()));
        if (imm < 1 || imm > 31) throw new Error(`${mnemonic.toUpperCase()} 移位量超出 1–31：${imm}`);
        return word16(baseImm | (imm << 6) | (rm << 3) | rd);
      }
      if (isRegToken(second)) {
        const rs = parseReg(second, true);
        return word16(baseReg | (rs << 3) | rd);
      }
      const imm = evalOp(parseImmExpr(second));
      if (imm < 1 || imm > 31) throw new Error(`${mnemonic.toUpperCase()} 移位量超出 1–31：${imm}`);
      return word16(baseImm | (imm << 6) | (rd << 3) | rd);
    }
    case 'and':
    case 'ands':
    case 'orr':
    case 'orrs':
    case 'eor':
    case 'eors':
    case 'bic':
    case 'bics':
    case 'mvn':
    case 'mvns':
    case 'mul':
    case 'muls': {
      const base = {
        and: 0x4000, orr: 0x4300, eor: 0x4040, bic: 0x4380, mvn: 0x43c0, mul: 0x4340,
      }[mnemonic.replace(/s$/, '')];
      const rd = parseReg(ops[0] ?? '', true);
      const rm = parseReg(ops[1] ?? '', true);
      return word16(base! | (rm << 3) | rd);
    }
    case 'tst': {
      const rn = parseReg(ops[0] ?? '', true);
      const rm = parseReg(ops[1] ?? '', true);
      return word16(0x4200 | (rm << 3) | rn);
    }
    case 'cmn': {
      const rn = parseReg(ops[0] ?? '', true);
      const rm = parseReg(ops[1] ?? '', true);
      return word16(0x42c0 | (rm << 3) | rn);
    }
    case 'cmp': {
      const rn = parseReg(ops[0] ?? '', true);
      const second = (ops[1] ?? '').trim();
      if (isRegToken(second)) {
        const rm = parseReg(second, true);
        return word16(0x4280 | (rm << 3) | rn);
      }
      const imm = evalOp(parseImmExpr(second));
      if (imm < 0 || imm > 255) throw new Error(`CMP 立即数超出 0–255：${imm}`);
      return word16(0x2800 | (rn << 8) | imm);
    }
    case 'adr': {
      const rd = parseReg(ops[0] ?? '', true);
      const target = evalOp(ops[1] ?? '');
      const base = (addr + 4) & ~3;
      const delta = target - base;
      if (delta < 0 || delta % 4 !== 0 || delta > 1020) {
        throw new Error(`ADR 目标超出范围（需在当前指令后 0–1020 字节且 4 字节对齐）：${ops[1] ?? ''}`);
      }
      return word16(0xa000 | (rd << 8) | (delta / 4));
    }
    case 'ldr':
    case 'str':
    case 'ldrb':
    case 'strb':
    case 'ldrh':
    case 'strh':
    case 'ldrsb':
    case 'ldrsh': {
      const rt = parseReg(ops[0] ?? '', true);
      const second = (ops[1] ?? '').trim();
      if (mnemonic === 'ldr' && second.startsWith('=')) {
        const key = second.slice(1).trim();
        const poolAddr = pool.get(key);
        if (poolAddr === undefined) throw new Error(`找不到文字池常量：${second}`);
        const base = (addr + 4) & ~3;
        const delta = poolAddr - base;
        if (delta < 0 || delta % 4 !== 0 || delta / 4 > 255) {
          throw new Error(`LDR 常量距离过远（${delta} 字节），请缩短代码或拆分固件`);
        }
        return word16(0x4800 | (rt << 8) | (delta / 4));
      }
      if (second.startsWith('=')) throw new Error(`只有 LDR 支持 =常量：${mnemonic}`);
      const mem = parseMemOperand(second, labels, addr);
      const table = memTable(mnemonic);
      if (mem.rm !== undefined) {
        if (table.regBase === undefined) throw new Error(`${mnemonic} 不支持寄存器偏移`);
        return word16(table.regBase | (mem.rm << 6) | (mem.rn << 3) | rt);
      }
      const imm = mem.imm ?? 0;
      if (table.immBase === undefined) throw new Error(`${mnemonic} 只支持 [rn, rm] 寄存器偏移`);
      if (imm < 0 || imm % table.scale !== 0 || imm > table.immMax) {
        throw new Error(`${mnemonic.toUpperCase()} 偏移需为 ${table.scale} 的倍数且不超过 ${table.immMax}：${imm}`);
      }
      return word16(table.immBase | ((imm / table.scale) << 6) | (mem.rn << 3) | rt);
    }
    default: {
      const condCode = mnemonic.startsWith('b') ? CONDITION_CODES[mnemonic.slice(1)] : undefined;
      if (condCode !== undefined) {
        const target = evalOp(ops[0] ?? '');
        const delta = target - (addr + 4);
        if (delta % 2 !== 0) throw new Error(`${mnemonic} 跳转目标未按 2 字节对齐`);
        if (delta < -256 || delta > 254) {
          throw new Error(`${mnemonic.toUpperCase()} 条件跳转超出范围（目标 0x${target.toString(16)}），可用 b 配合 cmp 改写`);
        }
        return word16(0xd000 | (condCode << 8) | ((delta >> 1) & 0xff));
      }
      throw new Error(`暂不支持的指令：${mnemonic}`);
    }
  }
}

export function assemble32(source: string): Assemble32Result {
  const rawLines = source.split(/\r?\n/);
  const parsed: ParsedLine[] = [];
  const labels = new Map<string, number>();
  const pool: Map<string, number> = new Map();
  const poolOrder: string[] = [];

  for (let index = 0; index < rawLines.length; index += 1) {
    let line = stripComment(rawLines[index]).trim();
    if (!line) continue;
    const lineLabels: string[] = [];
    let labelMatch = line.match(/^([A-Za-z_.][\w.$]*):\s*/);
    while (labelMatch) {
      lineLabels.push(labelMatch[1]);
      line = line.slice(labelMatch[0].length).trim();
      labelMatch = line ? /^([A-Za-z_.][\w.$]*):\s*/.exec(line) : null;
    }
    if (!line) {
      if (lineLabels.length > 0) parsed.push({ lineNo: index + 1, labels: lineLabels });
      continue;
    }
    if (line.startsWith('.')) {
      const m = /^(\.[A-Za-z]+)\s*(.*)$/.exec(line);
      if (!m) throw new Error(`第 ${index + 1} 行：无法识别的伪指令「${line}」`);
      parsed.push({ lineNo: index + 1, labels: lineLabels, directive: m[1].toLowerCase(), directiveArg: m[2].trim() });
      continue;
    }
    const m = /^([A-Za-z]+)\s*(.*)$/.exec(line);
    if (!m) throw new Error(`第 ${index + 1} 行：无法识别的指令「${line}」`);
    const mnemonic = m[1].toLowerCase();
    const baseMnemonic = mnemonic.length > 1 && mnemonic.endsWith('s') ? mnemonic.slice(0, -1) : mnemonic;
    if (!MANUAL_MNEMONICS.has(mnemonic) && !MANUAL_MNEMONICS.has(baseMnemonic)) {
      throw new Error(`第 ${index + 1} 行：暂不支持的指令「${m[1]}」`);
    }
    parsed.push({ lineNo: index + 1, labels: lineLabels, mnemonic, operandsText: m[2].trim() });
  }

  // Pass 1：分配地址与标签，收集文字池
  let pc = THUMB_BASE;
  let minAddr = Number.POSITIVE_INFINITY;
  let maxAddr = THUMB_BASE;
  const note = (addr: number, len: number) => {
    if (len <= 0) return;
    minAddr = Math.min(minAddr, addr);
    maxAddr = Math.max(maxAddr, addr + len);
  };

  for (const item of parsed) {
    for (const name of item.labels) {
      if (labels.has(name)) throw new Error(`第 ${item.lineNo} 行：重复标签「${name}」`);
      labels.set(name, pc);
    }
    item.addr = pc;
    if (item.directive) {
      const arg = item.directiveArg ?? '';
      switch (item.directive) {
        case '.org': {
          const target = evalExpr(arg, labels, pc);
          if (target < THUMB_BASE || target >= THUMB_BASE + 0x10000) {
            throw new Error(`.org 地址必须在 STM32F103C8 的 64 KB Flash 内（0x08000000–0x0800FFFF）：0x${target.toString(16)}`);
          }
          pc = target;
          item.addr = pc;
          break;
        }
        case '.align': {
          const n = Number(arg || '4');
          if (!Number.isInteger(n) || n <= 0 || (n & (n - 1)) !== 0) throw new Error(`.align 需要 2 的幂：${arg}`);
          const pad = (n - (pc % n)) % n;
          note(pc, pad);
          pc += pad;
          break;
        }
        case '.word':
        case '.long': {
          const count = splitTopLevel(arg).length;
          note(pc, 4 * count);
          pc += 4 * count;
          break;
        }
        case '.hword':
        case '.short': {
          const count = splitTopLevel(arg).length;
          note(pc, 2 * count);
          pc += 2 * count;
          break;
        }
        case '.byte':
        case '.db': {
          const size = byteItemsSize(parseByteItems(arg));
          note(pc, size);
          pc += size;
          break;
        }
        case '.ascii': {
          const size = parseStringLiteral(arg).length;
          note(pc, size);
          pc += size;
          break;
        }
        case '.asciz':
        case '.string': {
          const size = parseStringLiteral(arg).length + 1;
          note(pc, size);
          pc += size;
          break;
        }
        case '.space': {
          const size = evalExpr(arg || '0', labels, pc);
          if (size < 0) throw new Error('.space 大小不能为负');
          note(pc, size);
          pc += size;
          break;
        }
        case '.ltorg':
          break;
        default:
          throw new Error(`第 ${item.lineNo} 行：暂不支持的伪指令「${item.directive}」`);
      }
      continue;
    }
    if (item.mnemonic) {
      if (item.mnemonic === 'ldr') {
        const ops = splitTopLevel(item.operandsText ?? '');
        const second = (ops[1] ?? '').trim();
        if (second.startsWith('=')) {
          const key = second.slice(1).trim();
          if (!pool.has(key)) {
            poolOrder.push(key);
          }
        }
      }
      const size = item.mnemonic === 'bl' ? 4 : 2;
      note(pc, size);
      pc += size;
    }
  }

  // 文字池放在末尾并 4 字节对齐。
  if (poolOrder.length > 0) {
    const pad = (4 - (pc % 4)) % 4;
    if (pad > 0) {
      note(pc, pad);
      pc += pad;
    }
    for (const key of poolOrder) {
      if (!pool.has(key)) pool.set(key, pc);
      note(pc, 4);
      pc += 4;
    }
  }
  if (!Number.isFinite(minAddr)) minAddr = THUMB_BASE;

  // Pass 2：生成机器码
  const chunks: Array<{ addr: number; bytes: number[] }> = [];
  const emit = (addr: number, bytes: number[]) => chunks.push({ addr, bytes });

  for (const item of parsed) {
    const addr = item.addr ?? THUMB_BASE;
    if (item.directive) {
      const arg = item.directiveArg ?? '';
      switch (item.directive) {
        case '.align': {
          const n = Number(arg || '4');
          const pad = (n - (addr % n)) % n;
          if (pad > 0) emit(addr, Array.from({ length: pad }, () => 0));
          break;
        }
        case '.word':
        case '.long': {
          const bytes: number[] = [];
          for (const expr of splitTopLevel(arg)) {
            const v = evalExpr(expr, labels, addr) >>> 0;
            bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
          }
          emit(addr, bytes);
          break;
        }
        case '.hword':
        case '.short': {
          const bytes: number[] = [];
          for (const expr of splitTopLevel(arg)) {
            const v = evalExpr(expr, labels, addr) & 0xffff;
            bytes.push(v & 0xff, (v >> 8) & 0xff);
          }
          emit(addr, bytes);
          break;
        }
        case '.byte':
        case '.db': {
          const bytes: number[] = [];
          for (const part of parseByteItems(arg)) {
            if (part.kind === 'str') {
              for (const ch of part.text) bytes.push(ch.charCodeAt(0) & 0xff);
            } else {
              bytes.push(evalExpr(part.expr, labels, addr) & 0xff);
            }
          }
          emit(addr, bytes);
          break;
        }
        case '.ascii': {
          const text = parseStringLiteral(arg);
          emit(addr, Array.from(text, (ch) => ch.charCodeAt(0) & 0xff));
          break;
        }
        case '.asciz':
        case '.string': {
          const text = parseStringLiteral(arg);
          emit(addr, [...Array.from(text, (ch) => ch.charCodeAt(0) & 0xff), 0]);
          break;
        }
        case '.space': {
          const size = evalExpr(arg || '0', labels, addr);
          if (size > 0) emit(addr, Array.from({ length: size }, () => 0));
          break;
        }
        default:
          break;
      }
      continue;
    }
    if (item.mnemonic) {
      try {
        emit(addr, encodeInstruction(item.mnemonic, item.operandsText ?? '', addr, { labels, pool }));
      } catch (error) {
        throw new Error(`第 ${item.lineNo} 行（${item.mnemonic} ${item.operandsText ?? ''}）：${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  for (const [key, addr] of pool) {
    const v = evalExpr(key, labels, addr) >>> 0;
    emit(addr, [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
  }

  const end = Math.max(maxAddr, ...chunks.map((c) => c.addr + c.bytes.length), THUMB_BASE);
  const start = Math.min(minAddr, ...chunks.map((c) => c.addr), THUMB_BASE);
  const image = new Uint8Array(end - start);
  for (const chunk of chunks) {
    if (chunk.addr < start || chunk.addr + chunk.bytes.length > end) throw new Error('生成代码越界');
    image.set(chunk.bytes, chunk.addr - start);
  }

  return {
    image,
    baseAddress: start,
    size: image.length,
    labels: Object.fromEntries(labels),
    literals: pool.size,
  };
}
