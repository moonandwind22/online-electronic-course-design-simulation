// 手写 Thumb 汇编生成 STM32F103 的 USART1 回显固件。
// 运行时使用 HSI 8 MHz：先打印 "Hello STM32"，随后把 USART1 收到的字节原样回显。
// 该文件只生成 Intel HEX，不依赖 ARM 工具链。

const FLASH_BASE = 0x08000000;

function toIntelHex(base, bytes) {
  const upper = (base >>> 16) & 0xffff;
  const lower = base & 0xffff;
  const header = [0x02, 0x00, 0x00, 0x04, (upper >> 8) & 0xff, upper & 0xff];
  const headerSum = header.reduce((a, b) => a + b, 0) & 0xff;
  let out = `:${[...header, (0x100 - headerSum) & 0xff]
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('')}\n`;
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const addr = lower + i;
    const body = [chunk.length, (addr >> 8) & 0xff, addr & 0xff, 0, ...chunk];
    const sum = body.reduce((a, b) => a + b, 0) & 0xff;
    out += `:${[...body, (0x100 - sum) & 0xff].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')}\n`;
  }
  return `${out}:00000001FF\n`;
}

/** 生成 UART 回显固件镜像（从 Flash 基址开始）。 */
export function buildUartStm32Image() {
  const items = [];
  const labels = new Map();
  const literals = new Map();
  let addr = 8; // 前 8 字节为初始 SP 与 Reset_Handler 向量

  const label = (name) => labels.set(name, addr);
  const emit = (mn, ...args) => items.push({ addr, mn, args });
  const step = () => (addr += 2);
  const i = (mn, ...args) => {
    emit(mn, ...args);
    step();
  };
  const align4 = () => {
    while (addr % 4 !== 0) {
      items.push({ addr, mn: 'db', args: [0] });
      addr += 1;
    }
  };

  // --- 时钟与外设初始化（所有常量走 PC 相对文字池）---
  i('ldr_lit', 0, 'RCC');
  i('ldr_lit', 1, 'APB2');
  i('str_word', 1, 0, 0x18); // RCC_APB2ENR: IOPAEN | USART1EN
  i('ldr_lit', 0, 'GPIOA');
  i('ldr_lit', 1, 'CRH');
  i('str_word', 1, 0, 0x04); // PA9 = AF push-pull, PA10 = floating input
  i('ldr_lit', 4, 'USART1');
  i('ldr_lit', 1, 'BRR');
  i('str_word', 1, 4, 0x08); // 9600 @ HSI 8 MHz
  i('ldr_lit', 1, 'CR1');
  i('str_word', 1, 4, 0x0c); // UE | TE | RE
  i('adr', 5, 'MSG');

  // --- 打印 Hello STM32 ---
  label('PRINT');
  i('ldrb', 6, 5, 0);
  i('cmp_imm', 6, 0);
  i('beq', 'ECHO');
  label('PRINT_TXE');
  i('ldr_word', 7, 4, 0);
  i('movs', 0, 0x80);
  i('tst', 7, 0);
  i('beq', 'PRINT_TXE');
  i('strb', 6, 4, 0x04);
  i('adds_imm', 5, 1);
  i('b', 'PRINT');

  // --- USART1 接收并回显 ---
  label('ECHO');
  label('RXNE');
  i('ldr_word', 7, 4, 0);
  i('movs', 0, 0x20);
  i('tst', 7, 0);
  i('beq', 'RXNE');
  i('ldrb', 6, 4, 0x04);
  label('ECHO_TXE');
  i('ldr_word', 7, 4, 0);
  i('movs', 0, 0x80);
  i('tst', 7, 0);
  i('beq', 'ECHO_TXE');
  i('strb', 6, 4, 0x04);
  i('b', 'ECHO');

  align4();
  label('MSG');
  for (const byte of Buffer.from('Hello STM32\r\n\0', 'ascii')) {
    items.push({ addr, mn: 'db', args: [byte] });
    addr += 1;
  }
  align4();

  const values = {
    RCC: 0x40021000,
    APB2: 0x4004,
    GPIOA: 0x40010800,
    CRH: 0x444444b4,
    USART1: 0x40013800,
    BRR: 0x341,
    CR1: 0x200c,
  };
  for (const [key, value] of Object.entries(values)) {
    literals.set(key, addr);
    items.push({ addr, mn: 'word', args: [value] });
    addr += 4;
  }

  const image = new Uint8Array(addr);
  const view = new DataView(image.buffer);
  view.setUint32(0, 0x20005000, true);
  view.setUint32(4, FLASH_BASE + 8 + 1, true);
  for (const item of items) {
    if (item.mn === 'db') {
      image[item.addr] = item.args[0];
      continue;
    }
    if (item.mn === 'word') {
      view.setUint32(item.addr, item.args[0], true);
      continue;
    }
    const pcBase = (item.addr + 4) & ~3;
    let value = 0;
    switch (item.mn) {
      case 'ldr_lit':
        value = 0x4800 | (item.args[0] << 8) | ((literals.get(item.args[1]) - pcBase) / 4);
        break;
      case 'ldr_word':
        value = 0x6800 | ((item.args[2] / 4) << 6) | (item.args[1] << 3) | item.args[0];
        break;
      case 'str_word':
        value = 0x6000 | ((item.args[2] / 4) << 6) | (item.args[1] << 3) | item.args[0];
        break;
      case 'ldrb':
        value = 0x7800 | (item.args[2] << 6) | (item.args[1] << 3) | item.args[0];
        break;
      case 'strb':
        value = 0x7000 | (item.args[2] << 6) | (item.args[1] << 3) | item.args[0];
        break;
      case 'movs':
        value = 0x2000 | (item.args[0] << 8) | (item.args[1] & 0xff);
        break;
      case 'adds_imm':
        value = 0x3000 | (item.args[0] << 8) | (item.args[1] & 0xff);
        break;
      case 'cmp_imm':
        value = 0x2800 | (item.args[0] << 8) | (item.args[1] & 0xff);
        break;
      case 'tst':
        value = 0x4200 | (item.args[1] << 3) | item.args[0];
        break;
      case 'adr':
        value = 0xa000 | (item.args[0] << 8) | ((labels.get(item.args[1]) - pcBase) / 4);
        break;
      case 'b':
        value = 0xe000 | (((labels.get(item.args[0]) - (item.addr + 4)) >> 1) & 0x7ff);
        break;
      case 'beq':
        value = 0xd000 | (((labels.get(item.args[0]) - (item.addr + 4)) >> 1) & 0xff);
        break;
      default:
        throw new Error(`未知指令 ${item.mn}`);
    }
    view.setUint16(item.addr, value & 0xffff, true);
  }
  return image;
}

export function buildUartStm32Hex() {
  return toIntelHex(FLASH_BASE, buildUartStm32Image());
}
