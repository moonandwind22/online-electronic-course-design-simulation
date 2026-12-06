import type { PeripheralView } from '../../model/types';
import type { ModelFn } from './models';

const b = (level: unknown): 0 | 1 => (level === 0 ? 0 : 1);

interface LcdState {
  ddram: number[];
  addr: number;
  cgram: boolean;
  fourBit: boolean;
  nibbleHigh: number | null;
  displayOn: boolean;
  cursorOn: boolean;
  blinkOn: boolean;
  increment: boolean;
  prevE: 0 | 1;
  dirty: boolean;
}

const LCD_COLS = 16;

function initLcd(fourBit: boolean): LcdState {
  return {
    ddram: new Array(128).fill(0x20),
    addr: 0,
    cgram: false,
    fourBit,
    nibbleHigh: null,
    displayOn: true,
    cursorOn: false,
    blinkOn: false,
    increment: true,
    prevE: 0,
    dirty: true,
  };
}

function lcdCommand(st: LcdState, byte: number): void {
  if (byte & 0x80) {
    st.addr = byte & 0x7f;
    st.cgram = false;
    return;
  }
  if ((byte & 0x40) !== 0) {
    st.cgram = true;
    return;
  }
  if (byte & 0x20) {
    // Function set：总线宽度以器件参数（8 位/4 位）为准。
    // 4 位模式的标准初始化序列 0x33/0x32/0x28 会以半字节对到达，
    // 不能因为其中某个字节的 DL 位而中途切换总线宽度。
    return;
  }
  if (byte & 0x10) {
    // 光标/显示移位：教学模型仅保留入口，不影响 16×2 可视文本。
    st.dirty = true;
    return;
  }
  if (byte & 0x08) {
    // 显示控制：D=1 开显示，C=1 光标，B=1 闪烁。
    st.displayOn = (byte & 0x04) !== 0;
    st.cursorOn = (byte & 0x02) !== 0;
    st.blinkOn = (byte & 0x01) !== 0;
    st.dirty = true;
    return;
  }
  if (byte & 0x04) {
    // 输入模式：I/D 与 S。
    st.increment = (byte & 0x02) !== 0;
    return;
  }
  if (byte & 0x02) {
    st.addr = 0;
    st.dirty = true;
    return;
  }
  if (byte & 0x01) {
    st.ddram.fill(0x20);
    st.addr = 0;
    st.dirty = true;
  }
}

function lcdData(st: LcdState, byte: number): void {
  if (st.cgram) return;
  st.ddram[st.addr & 0x7f] = byte & 0xff;
  if (st.increment) {
    if (st.addr === 0x27) st.addr = 0x00;
    else if (st.addr === 0x67) st.addr = 0x40;
    else st.addr = (st.addr + 1) & 0x7f;
  } else if (st.addr === 0x00) {
    st.addr = 0x27;
  } else if (st.addr === 0x40) {
    st.addr = 0x67;
  } else {
    st.addr = (st.addr - 1) & 0x7f;
  }
  st.dirty = true;
}

/** HD44780 1602：RW 读忙固定返回 0，E 下降沿锁存命令/数据，支持 4/8 位模式。 */
export const lcd1602Model: ModelFn = (io) => {
  const mode = String(io.compState?.mode ?? '8bit');
  const st = (io.state.lcd as LcdState | undefined) ?? initLcd(mode === '4bit');
  io.state.lcd = st;

  const e = b(io.input('E'));
  const rw = b(io.input('RW'));
  if (rw === 1) {
    // E 高且 RW=1 时 LCD 驱动数据总线，忙标志与地址计数器按 0 返回。
    for (let i = 0; i < 8; i += 1) io.drive(`D${i}`, e === 1 ? 0 : 'z');
    st.prevE = e;
    return;
  }
  for (let i = 0; i < 8; i += 1) io.drive(`D${i}`, 'z');

  if (st.prevE === 1 && e === 0) {
    const rs = b(io.input('RS'));
    if (st.fourBit) {
      const nibble =
        (b(io.input('D4')) << 0) |
        (b(io.input('D5')) << 1) |
        (b(io.input('D6')) << 2) |
        (b(io.input('D7')) << 3);
      if (st.nibbleHigh === null) {
        st.nibbleHigh = nibble;
      } else {
        const byte = (st.nibbleHigh << 4) | nibble;
        st.nibbleHigh = null;
        if (rs) lcdData(st, byte);
        else lcdCommand(st, byte);
      }
    } else {
      let byte = 0;
      for (let i = 0; i < 8; i += 1) byte |= b(io.input(`D${i}`)) << i;
      if (rs) lcdData(st, byte);
      else lcdCommand(st, byte);
    }
  }
  st.prevE = e;
};

/** 4×4 矩阵键盘：按下的键把对应列拉低，行由 MCU 逐行扫描。 */
export const matrixKeypadModel: ModelFn = (io) => {
  const keys = Array.isArray(io.compState?.keys) ? (io.compState.keys as number[]) : [];
  for (let col = 0; col < 4; col += 1) {
    let low = false;
    for (let row = 0; row < 4; row += 1) {
      if (keys.includes(row * 4 + col) && b(io.input(`R${row + 1}`)) === 0) {
        low = true;
        break;
      }
    }
    io.drive(`C${col + 1}`, low ? 0 : 'z');
  }
};

export function createPeripheralModel(type: string): ModelFn | null {
  if (type === 'LCD1602') return lcd1602Model;
  if (type === 'MATRIX_KEYPAD') return matrixKeypadModel;
  return null;
}

export function lcdView(state: Record<string, any> | undefined): PeripheralView['lcd'] {
  const st = state?.lcd as LcdState | undefined;
  if (!st) return { lines: ['', ''], cursor: 0, displayOn: true };
  const readLine = (base: number): string => {
    let text = '';
    for (let i = 0; i < LCD_COLS; i += 1) {
      const code = st.ddram[(base + i) & 0x7f] ?? 0x20;
      text += code >= 0x20 && code !== 0x7f ? String.fromCharCode(code) : ' ';
    }
    return text;
  };
  return {
    lines: [readLine(0x00), readLine(0x40)],
    cursor: st.addr,
    displayOn: st.displayOn,
  };
}
