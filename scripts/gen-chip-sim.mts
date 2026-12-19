/**
 * 按既有芯片仿真符号规范重绘缺少引脚名称的芯片符号。
 *
 * 规范来源：`assets/simulation/chips/74ls00.svg`（body/notch/chip-type/chip-model + 引脚编号与名称）。
 * 仅处理当前缺少 `class="pin-name"` 的芯片文件，其余符号保持不变。
 * 用法：npx vite-node scripts/gen-chip-sim.mts
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PARTS } from '../src/parts/registry';
import type { PartDef, PinDef } from '../src/parts/types';

const INK = 'var(--eda-ink,currentColor)';
const MUTED = 'var(--eda-muted,#94A3B8)';
const PIN_LINE = 'var(--eda-pin-line,#94A3B8)';
const BODY = 'var(--eda-symbol-body,#FFFFFF)';
const FONT = 'ui-monospace,SFMono-Regular,Consolas,monospace';

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const num = (value: number): string => String(Number(value.toFixed(2)));

const text = (
  x: number,
  y: number,
  value: string,
  size: number,
  fill: string,
  anchor: 'start' | 'middle' | 'end',
  weight: number,
  cls: string,
): string =>
  `<text x="${num(x)}" y="${num(y)}" text-anchor="${anchor}" fill="${fill}" stroke="none" font-family="${FONT}" font-size="${size}" font-weight="${weight}" class="${cls}">${esc(value)}</text>`;

const pinGroup = (part: PartDef, pin: PinDef): string => {
  const width = part.width;
  const right = pin.dir === 'right';
  const leadTo = right ? width - 25 : 25;
  const numberX = right ? width - 9 : 9;
  const nameX = right ? width - 33 : 33;
  const anchor = right ? 'end' : 'start';
  return (
    `<g id="pin-${esc(pin.id)}" data-pin="${esc(pin.id)}" data-name="${esc(pin.name)}" data-kind="${pin.kind ?? 'passive'}" data-direction="${pin.kind ?? 'passive'}" data-x="${pin.x}" data-y="${pin.y}" data-dir="${pin.dir}"${pin.number ? ` data-number="${esc(pin.number)}"` : ''}>` +
    `<line x1="${pin.x}" y1="${pin.y}" x2="${leadTo}" y2="${pin.y}" stroke="${PIN_LINE}" stroke-width="1.25" class="pin-line"/>` +
    `<circle cx="${pin.x}" cy="${pin.y}" r="3.2" fill="${BODY}" stroke="${PIN_LINE}" stroke-width="1.05" class="pin-dot"/>` +
    (pin.number ? text(numberX, pin.y - 5, pin.number, 5.5, MUTED, anchor, 500, 'pin-number') : '') +
    text(nameX, pin.y + 2.6, pin.name, 6.5, INK, anchor, 600, 'pin-name') +
    `<title>${esc(part.type)}.${esc(pin.id)} · ${esc(pin.name)}</title></g>`
  );
};

const makeSvg = (part: PartDef): string => {
  const { width: w, height: h } = part;
  const slug = part.type.toLowerCase();
  const leads = part.pins
    .map((pin) => {
      const x2 = pin.dir === 'right' ? w - 25 : 25;
      return `<line x1="${pin.x}" y1="${pin.y}" x2="${x2}" y2="${pin.y}" stroke="${PIN_LINE}" stroke-width="1.25"/>`;
    })
    .join('');
  // 引脚起点较高（如 TO-220、桥堆）时，把型号与副标题移到本体中部，避免压住引脚名。
  const firstPinY = Math.min(...part.pins.map((pin) => pin.y));
  const centered = firstPinY < 40;
  const titleY = centered ? h / 2 - 4 : 24;
  const modelY = centered ? h / 2 + 6 : 34;
  // LM317 名称较长，缩小字号避免超出本体边框。
  const longTitle = part.type === 'LM317';
  const body =
    `<rect x="25" y="10" width="${w - 50}" height="${h - 20}" rx="9" fill="${BODY}" stroke="${INK}" stroke-width="1.5" class="chip-body"/>` +
    `<path d="M${w / 2 - 7} 10a7 7 0 0 0 14 0" fill="none" stroke="${INK}" stroke-width="1.3" class="chip-notch"/>` +
    text(w / 2, titleY, part.name, longTitle ? 6.2 : centered ? 8 : 8.5, INK, 'middle', 700, 'chip-type') +
    text(w / 2, modelY, part.subtitle, longTitle ? 4.2 : 4.6, MUTED, 'middle', 600, 'chip-model') +
    leads;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-labelledby="title-sim-${slug} desc-sim-${slug}" data-part-type="${esc(part.type)}" data-symbol="${esc(part.symbol)}" data-width="${w}" data-height="${h}">` +
    `<title id="title-sim-${slug}">${esc(part.name)} · 仿真符号</title>` +
    `<desc id="desc-sim-${slug}">${esc(part.description)} 引脚契约直接来自编辑器 PartDef。</desc>` +
    `<g id="symbol-body">${body}</g><g id="pins">${part.pins.map((pin) => pinGroup(part, pin)).join('')}</g></svg>\n`
  );
};

const root = resolve(import.meta.dirname, '..');
const packSim = resolve(root, 'eda-component-svg-pack/assets/simulation/chips');
const publicSim = resolve(root, 'public/simulation-assets/chips');
const partsPath = resolve(root, 'eda-component-svg-pack/simulation/parts.json');
const manifestPath = resolve(root, 'eda-component-svg-pack/manifest.json');

const chips = PARTS.filter((part) => part.symbol === 'chip');
const rebuilt: string[] = [];
for (const part of chips) {
  const file = resolve(packSim, `${part.type.toLowerCase()}.svg`);
  const existing = readFileSync(file, 'utf8');
  const missingPinName = !existing.includes('class="pin-name"');
  // 引脚编号补齐后也要重绘，避免大封装/符号缺数字标号。
  const missingNumber = part.pins.some(
    (pin) => pin.number && !existing.includes(`data-pin="${pin.id}" data-name="`) === false && pin.number && !new RegExp(`id="pin-${pin.id}"[^>]*data-number="${pin.number}"`).test(existing),
  );
  if (!missingPinName && !missingNumber) continue;
  writeFileSync(file, makeSvg(part), 'utf8');
  mkdirSync(dirname(resolve(publicSim, `${part.type.toLowerCase()}.svg`)), { recursive: true });
  copyFileSync(file, resolve(publicSim, `${part.type.toLowerCase()}.svg`));
  rebuilt.push(part.type);
}

// 引脚编号/坐标变更后同步契约（幂等）。
const contract = JSON.parse(readFileSync(partsPath, 'utf8')) as { parts: Array<Record<string, unknown>> };
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  simulation_symbols: Array<Record<string, unknown>>;
};
for (const part of chips) {
  const entry = contract.parts.find((item) => item.type === part.type);
  if (entry) {
    entry.pins = part.pins;
    entry.width = part.width;
    entry.height = part.height;
  }
  const symbol = manifest.simulation_symbols.find((item) => item.type === part.type);
  if (symbol) {
    symbol.pins = part.pins;
    symbol.pin_count = part.pins.length;
  }
}
writeFileSync(partsPath, `${JSON.stringify(contract, null, 2)}\n`, 'utf8');
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({ rebuilt }, null, 2));
