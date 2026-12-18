/**
 * 交流源与 PWM 源改为上下引脚后，重绘它们的仿真符号并同步引脚契约。
 *
 * - `assets/simulation/basic/ac_src.svg`、`pwm_src.svg` 与 `public/simulation-assets/basic/` 副本
 * - `simulation/parts.json` 对应条目的 pins
 * - `manifest.json` 的 simulation_symbols 条目（pins / pin_count）
 * 用法：npx vite-node scripts/gen-source-symbols.mts
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPart } from '../src/parts/registry';
import type { PartDef, PinDef } from '../src/parts/types';

const INK = 'var(--eda-ink,currentColor)';
const MUTED = 'var(--eda-muted,#94A3B8)';
const PIN_LINE = 'var(--eda-pin-line,#94A3B8)';
const BODY = 'var(--eda-symbol-body,#FFFFFF)';
const ACCENT = 'var(--eda-accent,#F59E0B)';
const SOFT = 'var(--eda-soft,#F8FAFC)';

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const text = (
  x: number,
  y: number,
  value: string,
  size: number,
  fill: string,
  anchor: 'start' | 'middle' | 'end' = 'start',
  weight = 600,
): string =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${fill}" stroke="none" font-family="ui-monospace,monospace" font-size="${size}" font-weight="${weight}">${esc(value)}</text>`;

const pinGroup = (pin: PinDef): string => {
  const lead =
    pin.dir === 'up'
      ? `M${pin.x} ${pin.y}V${pin.y + 12}`
      : pin.dir === 'down'
        ? `M${pin.x} ${pin.y}V${pin.y - 12}`
        : pin.dir === 'left'
          ? `M${pin.x} ${pin.y}H${pin.x + 12}`
          : `M${pin.x} ${pin.y}H${pin.x - 12}`;
  return (
    `<g id="pin-${esc(pin.id)}" data-pin="${esc(pin.id)}" data-name="${esc(pin.name)}" data-kind="${pin.kind ?? 'passive'}" data-direction="${pin.kind ?? 'passive'}" data-x="${pin.x}" data-y="${pin.y}" data-dir="${pin.dir}">` +
    `<line x1="${pin.x}" y1="${pin.y}" x2="${pin.dir === 'up' ? pin.x : pin.dir === 'down' ? pin.x : pin.dir === 'left' ? pin.x + 12 : pin.x - 12}" y2="${pin.dir === 'up' ? pin.y + 12 : pin.dir === 'down' ? pin.y - 12 : pin.y}" stroke="${PIN_LINE}" stroke-width="1.25" class="pin-line"/>` +
    `<circle cx="${pin.x}" cy="${pin.y}" r="3.2" fill="${BODY}" stroke="${PIN_LINE}" stroke-width="1.05" class="pin-dot"/>` +
    `<title>${esc(pin.name)} · ${esc(pin.id)}</title></g>`
  );
};

const bodies: Record<string, (part: PartDef) => string> = {
  AC_SRC: () =>
    `<circle cx="42" cy="32" r="15" fill="none" stroke="${INK}" stroke-width="1.8"/>` +
    `<path d="M29 32q5-11 10 0t10 0t8 0" fill="none" stroke="${ACCENT}" stroke-width="1.6"/>` +
    text(56, 20, '+', 7, MUTED, 'middle') +
    text(28, 50, '−', 7, MUTED, 'middle') +
    text(8, 58, 'AC', 6, MUTED, 'start'),
  PWM_SRC: () =>
    `<rect x="12" y="8" width="80" height="50" rx="6" fill="${SOFT}" stroke="${INK}" stroke-width="1.6"/>` +
    `<path d="M20 44h12V22h14v22h14V22h14v22h10" fill="none" stroke="${ACCENT}" stroke-width="1.6"/>` +
    text(18, 54, 'PWM', 5.5, MUTED, 'start'),
};

const makeSvg = (part: PartDef): string => {
  const slug = part.type.toLowerCase();
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${part.width} ${part.height}" width="${part.width}" height="${part.height}" color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-labelledby="title-sim-${slug} desc-sim-${slug}" data-part-type="${esc(part.type)}" data-symbol="${esc(part.symbol)}" data-width="${part.width}" data-height="${part.height}">` +
    `<title id="title-sim-${slug}">${esc(part.name)} · 仿真符号</title>` +
    `<desc id="desc-sim-${slug}">${esc(part.description)} 引脚契约直接来自编辑器 PartDef。</desc>` +
    `<g id="symbol-body">${bodies[part.type](part)}</g>` +
    `<g id="pins">${part.pins.map(pinGroup).join('')}</g></svg>\n`
  );
};

const root = resolve(import.meta.dirname, '..');
const packSim = resolve(root, 'eda-component-svg-pack/assets/simulation/basic');
const publicSim = resolve(root, 'public/simulation-assets/basic');
const partsPath = resolve(root, 'eda-component-svg-pack/simulation/parts.json');
const manifestPath = resolve(root, 'eda-component-svg-pack/manifest.json');

const types = ['AC_SRC', 'PWM_SRC'];
const parts = types.map((type) => {
  const part = getPart(type);
  if (!part) throw new Error(`缺少器件 ${type}`);
  return part;
});

for (const part of parts) {
  const slug = part.type.toLowerCase();
  const file = resolve(packSim, `${slug}.svg`);
  writeFileSync(file, makeSvg(part), 'utf8');
  mkdirSync(publicSim, { recursive: true });
  copyFileSync(file, resolve(publicSim, `${slug}.svg`));
}

const contract = JSON.parse(readFileSync(partsPath, 'utf8')) as {
  parts: Array<Record<string, unknown>>;
};
for (const part of parts) {
  const index = contract.parts.findIndex((item) => item.type === part.type);
  if (index < 0) throw new Error(`parts.json 缺少 ${part.type}`);
  contract.parts[index] = {
    ...contract.parts[index],
    pins: part.pins,
    width: part.width,
    height: part.height,
  };
}
writeFileSync(partsPath, `${JSON.stringify(contract, null, 2)}\n`, 'utf8');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  simulation_symbols: Array<Record<string, unknown>>;
};
for (const part of parts) {
  const entry = manifest.simulation_symbols.find((item) => item.type === part.type);
  if (!entry) throw new Error(`manifest 缺少 ${part.type}`);
  entry.pins = part.pins;
  entry.pin_count = part.pins.length;
  entry.width = part.width;
  entry.height = part.height;
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({ updated: parts.map((part) => part.type) }, null, 2));
