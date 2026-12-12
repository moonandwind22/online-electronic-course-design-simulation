/**
 * 为新增模拟器件生成仿真符号 SVG，并同步 parts.json / manifest.json 与运行副本。
 * 用法：npx vite-node scripts/gen-analog-assets.mts
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { PartDef, PinDef } from '../src/parts/types';
import { PARTS } from '../src/parts/registry';

const NEW_TYPES = new Set([
  'NPN',
  'PNP',
  'ZENER',
  'OPAMP',
  'COMPARATOR',
  'REG_7805',
  'BRIDGE',
  'BATTERY',
  'SIGNAL_SRC',
  'RELAY',
  'SWITCH_SPDT',
  'FUSE',
  'THERMISTOR',
  'LDR',
  'DC_MOTOR',
  'LAMP',
  '74LS148',
  '74LS112',
  '74LS165',
  'SERVO',
  'SEVENSEG4',
  'TRANSFORMER',
  'IDEAL_SWITCH',
  'AC_3PH',
  'LM317',
  'DIP_SWITCH',
  'BAR_LED',
  'RELAY_DIGITAL',
  'MOTOR_DC',
  'STEPPER_MOTOR',
  'TRAFFIC_LIGHT',
  'BUTTON_NC',
]);

const root = resolve(import.meta.dirname, '..');
const packSim = resolve(root, 'eda-component-svg-pack/assets/simulation');
const publicSim = resolve(root, 'public/simulation-assets');
const partsPath = resolve(root, 'eda-component-svg-pack/simulation/parts.json');
const manifestPath = resolve(root, 'eda-component-svg-pack/manifest.json');

const dirFor = (part: PartDef): 'chips' | 'basic' => (part.symbol === 'chip' ? 'chips' : 'basic');

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const pinLine = (pin: PinDef): string => {
  const lead = 12;
  const x2 = pin.dir === 'left' ? pin.x + lead : pin.dir === 'right' ? pin.x - lead : pin.x;
  const y2 = pin.dir === 'up' ? pin.y + lead : pin.dir === 'down' ? pin.y - lead : pin.y;
  return (
    `<g id="pin-${esc(pin.id)}" data-pin="${esc(pin.id)}" data-name="${esc(pin.name)}" ` +
    `data-kind="${pin.kind ?? 'passive'}" data-direction="${pin.kind ?? 'passive'}" ` +
    `data-x="${pin.x}" data-y="${pin.y}" data-dir="${pin.dir}">` +
    `<line x1="${pin.x}" y1="${pin.y}" x2="${x2}" y2="${y2}" stroke="var(--eda-pin-line,#94A3B8)" stroke-width="1.25" class="pin-line"/>` +
    `<circle cx="${pin.x}" cy="${pin.y}" r="3.2" fill="var(--eda-symbol-body,#FFFFFF)" stroke="var(--eda-pin-line,#94A3B8)" stroke-width="1.05" class="pin-dot"/>` +
    `<title>${esc(pin.name)} · ${esc(pin.id)}</title></g>`
  );
};

const bodyFor = (part: PartDef): string => {
  const { width: w, height: h } = part;
  const ink = 'var(--eda-ink,currentColor)';
  const body = 'var(--eda-symbol-body,#FFFFFF)';
  const stroke = `fill="none" stroke="${ink}" stroke-width="1.8"`;
  switch (part.symbol) {
    case 'chip': {
      const pins = part.pins;
      const leads = pins
        .map((p) => {
          const x2 = p.dir === 'left' ? 25 : p.dir === 'right' ? w - 25 : p.x;
          const y2 = p.dir === 'up' ? 10 : p.dir === 'down' ? h - 10 : p.y;
          return `<line x1="${p.x}" y1="${p.y}" x2="${x2}" y2="${y2}" stroke="var(--eda-pin-line,#94A3B8)" stroke-width="1.25"/>`;
        })
        .join('');
      return (
        `<rect x="25" y="10" width="${w - 50}" height="${h - 20}" rx="9" fill="${body}" stroke="${ink}" stroke-width="1.5" class="chip-body"/>` +
        `<path d="M${w / 2 - 7} 10a7 7 0 0 0 14 0" ${stroke} stroke-width="1.3" class="chip-notch"/>` +
        `<text x="${w / 2}" y="24" text-anchor="middle" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">${esc(part.name)}</text>` +
        leads
      );
    }
    case 'bjt': {
      const cy = h / 2;
      return (
        `<path d="M0 ${cy} H30" ${stroke} stroke-width="1.3"/>` +
        `<path d="M30 ${cy - 14} V${cy + 14}" ${stroke} stroke-width="2"/>` +
        `<path d="M30 ${cy - 6} L58 ${cy - 20} H${w}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M30 ${cy + 6} L58 ${cy + 20} H${w}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M44 ${cy + 12} L54 ${cy + 17} L46 ${cy + 21} Z" fill="${ink}"/>`
      );
    }
    case 'motor':
      return (
        `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 3}" ${stroke}/>` +
        `<text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="12">M</text>` +
        `<path d="M0 ${h / 2} H${w * 0.33}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w * 0.67} ${h / 2} H${w}" ${stroke} stroke-width="1.3"/>`
      );
    case 'diode':
      return (
        `<path d="M0 ${h / 2} H${w * 0.3}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w * 0.3} ${h / 2 - 10} L${w * 0.7} ${h / 2} L${w * 0.3} ${h / 2 + 10} Z" ${stroke}/>` +
        `<path d="M${w * 0.7} ${h / 2 - 10} V${h / 2 + 10}" ${stroke}/>` +
        `<path d="M${w * 0.7} ${h / 2} H${w}" ${stroke} stroke-width="1.3"/>`
      );
    case 'resistor':
      return (
        `<path d="M0 ${h / 2} H${w * 0.2}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w * 0.2} ${h / 2} l${w * 0.08} -8 l${w * 0.08} 16 l${w * 0.08} -16 l${w * 0.08} 16 l${w * 0.08} -16 l${w * 0.08} 16 l${w * 0.08} -8 H${w}" ${stroke}/>`
      );
    case 'source':
    case 'acsource': {
      const r = Math.min(w, h) / 2.6;
      const sign =
        part.symbol === 'source'
          ? `<path d="M${w / 2} ${h / 2 - 7} V${h / 2 + 7} M${w / 2 - 7} ${h / 2} H${w / 2 + 7}" ${stroke} stroke-width="1.3"/>`
          : `<path d="M${w / 2 - 10} ${h / 2} q3 -7 6 0 t6 0 t6 0" ${stroke} stroke-width="1.3"/>`;
      return (
        `<circle cx="${w / 2}" cy="${h / 2}" r="${r}" ${stroke}/>` +
        sign +
        `<path d="M0 ${h / 2} H${w / 2 - r}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w / 2 + r} ${h / 2} H${w}" ${stroke} stroke-width="1.3"/>`
      );
    }
    case 'switch':
      return (
        `<path d="M0 ${h / 2} H${w * 0.28}" ${stroke} stroke-width="1.3"/>` +
        `<circle cx="${w * 0.28}" cy="${h / 2}" r="3" fill="${ink}"/>` +
        `<circle cx="${w * 0.72}" cy="${h / 2}" r="3" fill="${ink}"/>` +
        `<path d="M${w * 0.28} ${h / 2} L${w * 0.62} ${h / 2 - 16}" ${stroke}/>` +
        `<path d="M${w * 0.72} ${h / 2} H${w}" ${stroke} stroke-width="1.3"/>`
      );
    case 'led':
      return (
        `<path d="M0 ${h / 2} H${w * 0.3}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w * 0.3} ${h / 2 - 10} L${w * 0.7} ${h / 2} L${w * 0.3} ${h / 2 + 10} Z" ${stroke}/>` +
        `<path d="M${w * 0.7} ${h / 2 - 10} V${h / 2 + 10}" ${stroke}/>` +
        `<path d="M${w * 0.7} ${h / 2} H${w}" ${stroke} stroke-width="1.3"/>` +
        `<path d="M${w * 0.45} ${h / 2 - 14} l6 -8 M${w * 0.58} ${h / 2 - 14} l6 -8" ${stroke} stroke-width="1.2"/>`
      );
    case 'transformer':
      return (
        `<path d="M0 26 H36 M0 70 H36 M88 26 H124 M88 70 H124" ${stroke} stroke-width="1.3"/>` +
        `<path d="M36 26 C24 30 24 38 36 40 C24 44 24 52 36 54 C24 58 24 66 36 68" ${stroke}/>` +
        `<path d="M88 26 C100 30 100 38 88 40 C100 44 100 52 88 54 C100 58 100 66 88 68" ${stroke}/>` +
        `<path d="M58 18 V78 M66 18 V78" ${stroke} stroke-width="1.3"/>` +
        `<text x="62" y="92" text-anchor="middle" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">T</text>`
      );
    case 'ac3ph':
      return (
        `<path d="M0 22 H32 M0 60 H32 M0 98 H32 M88 60 H120" ${stroke} stroke-width="1.3"/>` +
        `<rect x="30" y="12" width="60" height="96" rx="10" ${stroke}/>` +
        `<path d="M38 34 q5 -10 10 0 t10 0 t10 0 t10 0" ${stroke} stroke-width="1.3"/>` +
        `<path d="M38 60 q5 -10 10 0 t10 0 t10 0 t10 0" ${stroke} stroke-width="1.3"/>` +
        `<path d="M38 86 q5 -10 10 0 t10 0 t10 0 t10 0" ${stroke} stroke-width="1.3"/>` +
        `<text x="8" y="18" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">A</text>` +
        `<text x="8" y="56" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">B</text>` +
        `<text x="8" y="94" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">C</text>`
      );
    case 'servo':
      return (
        `<rect x="20" y="16" width="66" height="58" rx="7" ${stroke}/>` +
        `<circle cx="53" cy="45" r="18" ${stroke}/>` +
        `<path d="M53 45 H95" ${stroke} stroke-width="1.3"/>` +
        `<circle cx="95" cy="45" r="3.4" fill="${ink}"/>` +
        `<text x="53" y="86" text-anchor="middle" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">SERVO</text>`
      );
    case 'sevenseg4':
      return (
        `<rect x="20" y="8" width="${w - 40}" height="${h - 16}" rx="10" ${stroke}/>` +
        Array.from({ length: 4 })
          .map((_, i) => {
            const x = 26 + i * 52;
            return `<rect x="${x}" y="18" width="42" height="112" rx="5" ${stroke}/>`;
          })
          .join('') +
        `<text x="${w / 2}" y="${h - 8}" text-anchor="middle" fill="${ink}" stroke="none" font-family="ui-monospace,monospace" font-size="9">4-DIGIT · CC</text>`
      );
    default:
      return `<rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="6" ${stroke}/>`;
  }
};

const makeSvg = (part: PartDef): string => {
  const slug = part.type.toLowerCase();
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${part.width} ${part.height}" width="${part.width}" height="${part.height}" ` +
    `color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" ` +
    `aria-labelledby="title-sim-${slug} desc-sim-${slug}" data-part-type="${esc(part.type)}" data-symbol="${esc(part.symbol)}" ` +
    `data-width="${part.width}" data-height="${part.height}">` +
    `<title id="title-sim-${slug}">${esc(part.name)} · 仿真符号</title>` +
    `<desc id="desc-sim-${slug}">${esc(part.description)} 引脚契约直接来自编辑器 PartDef。</desc>` +
    `<g id="symbol-body">${bodyFor(part)}</g>` +
    `<g id="pins">${part.pins.map(pinLine).join('')}</g></svg>`
  );
};

mkdirSync(resolve(packSim, 'chips'), { recursive: true });
mkdirSync(resolve(packSim, 'basic'), { recursive: true });
mkdirSync(resolve(publicSim, 'chips'), { recursive: true });
mkdirSync(resolve(publicSim, 'basic'), { recursive: true });

const added = PARTS.filter((part) => NEW_TYPES.has(part.type));
for (const part of added) {
  const dir = dirFor(part);
  const file = `${packSim}/${dir}/${part.type.toLowerCase()}.svg`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, makeSvg(part), 'utf8');
  copyFileSync(file, `${publicSim}/${dir}/${part.type.toLowerCase()}.svg`);
}

const contract = JSON.parse(readFileSync(partsPath, 'utf8')) as {
  partCount: number;
  parts: PartDef[];
};
const existing = new Set(contract.parts.map((part) => part.type));
for (const part of added) {
  if (!existing.has(part.type)) contract.parts.push(part);
}
contract.partCount = contract.parts.length;
writeFileSync(partsPath, `${JSON.stringify(contract, null, 2)}\n`, 'utf8');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  simulation_symbols: Array<Record<string, unknown>>;
};
const manifestTypes = new Set(manifest.simulation_symbols.map((entry) => String(entry.type)));
for (const part of added) {
  if (manifestTypes.has(part.type)) continue;
  manifest.simulation_symbols.push({
    type: part.type,
    name: part.name,
    subtitle: part.subtitle,
    symbol: part.symbol,
    file: `assets/simulation/${dirFor(part)}/${part.type.toLowerCase()}.svg`,
    public: `/simulation-assets/${dirFor(part)}/${part.type.toLowerCase()}.svg`,
    width: part.width,
    height: part.height,
    pin_count: part.pins.length,
    pins: part.pins,
  });
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`generated ${added.length} analog symbols; parts=${contract.parts.length}; manifest=${manifest.simulation_symbols.length}`);
