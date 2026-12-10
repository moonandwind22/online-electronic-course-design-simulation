export interface Stm32HexInfo {
  size: number;
  minAddress: number;
  maxAddress: number;
  errors: string[];
}

const FLASH_BASE = 0x08000000;
const FLASH_SIZE = 0x10000;
/** HEX 文本存 localStorage，限制 256 KB 避免超出浏览器配额。 */
const MAX_HEX_CHARS = 256 * 1024;

/** 校验 STM32 Intel HEX：支持 00/01/02/04/05 记录与 32 位地址。 */
export function validateStm32Hex(text: string): Stm32HexInfo {
  const errors: string[] = [];
  if (text.length > MAX_HEX_CHARS) {
    return {
      size: 0,
      minAddress: FLASH_BASE,
      maxAddress: FLASH_BASE,
      errors: [`HEX 文件 ${(text.length / 1024).toFixed(1)} KB，超过 256 KB 存储上限`],
    };
  }
  let base = 0;
  let minAddress = Number.POSITIVE_INFINITY;
  let maxAddress = -1;
  let size = 0;
  let eof = false;

  const lines = text.split(/\r?\n/);
  for (let lineNo = 0; lineNo < lines.length; lineNo += 1) {
    const line = lines[lineNo].trim();
    if (!line) continue;
    if (!line.startsWith(':')) {
      errors.push(`第 ${lineNo + 1} 行不是 Intel HEX 记录`);
      continue;
    }
    const raw = line.slice(1);
    if (raw.length < 10 || raw.length % 2 !== 0) {
      errors.push(`第 ${lineNo + 1} 行长度非法`);
      continue;
    }
    const bytes: number[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      const value = Number.parseInt(raw.slice(i, i + 2), 16);
      if (Number.isNaN(value)) {
        errors.push(`第 ${lineNo + 1} 行包含非十六进制字符`);
        break;
      }
      bytes.push(value);
    }
    if (bytes.length < 5) continue;
    const count = bytes[0];
    if (bytes.length !== count + 5) {
      errors.push(`第 ${lineNo + 1} 行长度与字节数不一致`);
      continue;
    }
    if (bytes.reduce((a, b) => a + b, 0) & 0xff) {
      errors.push(`第 ${lineNo + 1} 行校验和错误`);
      continue;
    }
    const address = (bytes[1] << 8) | bytes[2];
    const type = bytes[3];
    const data = bytes.slice(4, 4 + count);
    if (type === 0x00) {
      const start = (base + address) >>> 0;
      size += data.length;
      minAddress = Math.min(minAddress, start);
      maxAddress = Math.max(maxAddress, start + data.length - 1);
    } else if (type === 0x01) {
      eof = true;
      break;
    } else if (type === 0x02) {
      if (data.length < 2) errors.push(`第 ${lineNo + 1} 行扩展段地址长度不足`);
      else base = (((data[0] << 8) | data[1]) << 4) >>> 0;
    } else if (type === 0x04) {
      if (data.length < 2) errors.push(`第 ${lineNo + 1} 行扩展线性地址长度不足`);
      else base = (((data[0] << 8) | data[1]) << 16) >>> 0;
    } else if (type !== 0x03 && type !== 0x05) {
      errors.push(`第 ${lineNo + 1} 行使用未知记录类型 0x${type.toString(16)}`);
    }
  }

  if (!eof) errors.push('缺少 EOF 记录（:00000001FF）');
  if (maxAddress < 0) {
    errors.push('HEX 中没有数据记录');
    return { size: 0, minAddress: FLASH_BASE, maxAddress: FLASH_BASE, errors };
  }
  if (minAddress < FLASH_BASE || maxAddress >= FLASH_BASE + FLASH_SIZE) {
    errors.push('固件地址超出 STM32F103C8 的 64 KB Flash（0x08000000–0x0800FFFF）');
  }
  return { size, minAddress, maxAddress, errors };
}
