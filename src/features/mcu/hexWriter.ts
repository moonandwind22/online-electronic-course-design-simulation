/** 把内存镜像编码为 Intel HEX（04 扩展线性地址 + 00 数据记录 + 01 EOF）。 */

function checksum(bytes: number[]): number {
  let sum = 0;
  for (const b of bytes) sum = (sum + b) & 0xff;
  return (0x100 - sum) & 0xff;
}

function record(type: number, addr: number, data: number[]): string {
  const bytes = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...data];
  const cs = checksum(bytes);
  return ':' + [...bytes, cs].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
}

export function toIntelHex(baseAddress: number, image: Uint8Array | number[], bytesPerRecord = 16): string {
  const bytes = Array.from(image);
  const lines: string[] = [];
  lines.push(record(0x04, 0, [(baseAddress >>> 24) & 0xff, (baseAddress >>> 16) & 0xff, 0, 0]));
  for (let offset = 0; offset < bytes.length; offset += bytesPerRecord) {
    const chunk = bytes.slice(offset, offset + bytesPerRecord);
    const addr = (baseAddress + offset) & 0xffff;
    lines.push(record(0x00, addr, chunk));
  }
  lines.push(':00000001FF');
  return lines.join('\n') + '\n';
}
