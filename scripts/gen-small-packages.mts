/**
 * 为只有仿真符号、没有小封装的器件补齐 96×60 小封装，并重绘四位数码管小封装。
 *
 * 输出到 `eda-component-svg-pack/assets/current/<dir>/`，同时把新条目写入 manifest.json、
 * 刷新 validation.json 的计数。用法：npx vite-node scripts/gen-small-packages.mts
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const INK = 'var(--eda-ink,currentColor)';
const MUTED = 'var(--eda-muted,#94A3B8)';
const PIN = 'var(--eda-pin,#CBD5E1)';
const PACKAGE = 'var(--eda-package,#334155)';
const PACKAGE_INK = 'var(--eda-package-ink,#F8FAFC)';
const SOFT = 'var(--eda-soft,#F1F5F9)';
const METAL = 'var(--eda-metal,#D7DEE7)';
const ACCENT = 'var(--eda-accent,#F59E0B)';
const SCREEN = 'var(--eda-screen,#172554)';
const SEG_OFF = 'var(--eda-segment-off,#475569)';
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
  anchor: 'start' | 'middle' | 'end' = 'start',
  weight = 600,
  extra = '',
): string =>
  `<text x="${num(x)}" y="${num(y)}" fill="${fill}" stroke="none" font-family="${FONT}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${extra ? ` ${extra}` : ''}>${esc(value)}</text>`;

const line = (d: string, color = INK, width = 2): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;

const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  options: { rx?: number; fill?: string; stroke?: string; width?: number } = {},
): string =>
  `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" rx="${num(options.rx ?? 0)}" fill="${options.fill ?? 'none'}" stroke="${options.stroke ?? INK}" stroke-width="${options.width ?? 2}"/>`;

const circle = (
  cx: number,
  cy: number,
  r: number,
  options: { fill?: string; stroke?: string; width?: number } = {},
): string =>
  `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fill="${options.fill ?? 'none'}" stroke="${options.stroke ?? INK}" stroke-width="${options.width ?? 2}"/>`;

interface SmallSpec {
  slug: string;
  type: string;
  dir: string;
  model: string;
  name: string;
  pkg: string;
  category: string;
  kind: string;
  sub: string;
  body: string;
}

const specs: SmallSpec[] = [
  {
    slug: 'probe-logic',
    type: 'PROBE',
    dir: 'displays',
    model: 'Logic Probe',
    name: '逻辑探针',
    pkg: '0 / 1 / 高阻',
    category: '显示器件',
    kind: 'probe',
    sub: 'PROBE',
    body:
      `<g id="pins">${line('M78 30H92', INK, 2)}${line('M78 30H84', PIN, 2)}</g>` +
      `<g id="package">${circle(52, 30, 18, { fill: SOFT, width: 2 })}${circle(52, 30, 9, { fill: ACCENT, stroke: 'none', width: 0 })}${line('M20 30H34', METAL, 7)}${line('M20 30H34', INK, 1.2)}</g>` +
      `<g id="markings">${text(52, 56, 'PROBE', 6.5, MUTED, 'middle')}</g>`,
  },
  {
    slug: 'vcc-symbol',
    type: 'VCC',
    dir: 'power',
    model: 'VCC',
    name: '正电源符号',
    pkg: '电源符号',
    category: '电源与器件',
    kind: 'power',
    sub: 'VCC',
    body:
      `<g id="package">${line('M48 46V26', INK, 2.4)}${line('M30 26H66', INK, 2.4)}${line('M38 17H58', INK, 2)}</g>` +
      `<g id="markings">${text(48, 11, 'VCC', 8, INK, 'middle', 700)}${text(48, 56, '+5V', 6, MUTED, 'middle')}</g>`,
  },
  {
    slug: 'gnd-symbol',
    type: 'GND',
    dir: 'power',
    model: 'GND',
    name: '参考地符号',
    pkg: '电源符号',
    category: '电源与器件',
    kind: 'power',
    sub: 'GND',
    body:
      `<g id="package">${line('M48 14V30', INK, 2.4)}${line('M26 30H70', INK, 2.4)}${line('M34 38H62', INK, 2.2)}${line('M41 46H55', INK, 2)}</g>` +
      `<g id="markings">${text(48, 58, 'GND', 6.5, MUTED, 'middle')}</g>`,
  },
  {
    slug: 'dc-source',
    type: 'VSRC',
    dir: 'power',
    model: 'DC Source',
    name: '直流源',
    pkg: '理想电压源',
    category: '电源与器件',
    kind: 'source',
    sub: 'DC',
    body:
      `<g id="package">${rect(32, 8, 32, 44, { rx: 7, fill: PACKAGE, width: 2 })}${line('M40 20H56', PACKAGE_INK, 2.2)}${line('M48 13V27', PACKAGE_INK, 2.2)}${line('M38 40H58', PACKAGE_INK, 2.6)}</g>` +
      `<g id="pins">${line('M20 30H32', PIN, 2)}${line('M64 30H76', PIN, 2)}</g>` +
      `<g id="markings">${text(48, 60, 'DC SOURCE', 5.5, MUTED, 'middle')}</g>`,
  },
  {
    slug: 'nmos-power-to220',
    type: 'NMOS_POWER',
    dir: 'semiconductors',
    model: 'N-MOSFET',
    name: 'N 沟道功率 MOSFET',
    pkg: 'TO-220',
    category: '分立半导体',
    kind: 'to220',
    sub: 'N-CH',
    body:
      `<g id="package">${rect(26, 4, 44, 36, { rx: 3, fill: PACKAGE, width: 2 })}${rect(32, 10, 32, 8, { rx: 2, fill: METAL, width: 1.2 })}</g>` +
      `<g id="pins">${[34, 48, 62].map((x) => line(`M${x} 40V56`, INK, 2)).join('')}</g>` +
      `<g id="markings">${text(48, 30, 'N-MOS', 7.5, PACKAGE_INK, 'middle', 700)}${text(48, 36, 'TO-220', 4.5, PACKAGE_INK, 'middle', 500)}</g>`,
  },
  {
    slug: 'pmos-power-to220',
    type: 'PMOS_POWER',
    dir: 'semiconductors',
    model: 'P-MOSFET',
    name: 'P 沟道功率 MOSFET',
    pkg: 'TO-220',
    category: '分立半导体',
    kind: 'to220',
    sub: 'P-CH',
    body:
      `<g id="package">${rect(26, 4, 44, 36, { rx: 3, fill: PACKAGE, width: 2 })}${rect(32, 10, 32, 8, { rx: 2, fill: METAL, width: 1.2 })}</g>` +
      `<g id="pins">${[34, 48, 62].map((x) => line(`M${x} 40V56`, INK, 2)).join('')}</g>` +
      `<g id="markings">${text(48, 30, 'P-MOS', 7.5, PACKAGE_INK, 'middle', 700)}${text(48, 36, 'TO-220', 4.5, PACKAGE_INK, 'middle', 500)}</g>`,
  },
  {
    slug: 'igbt-to247',
    type: 'IGBT',
    dir: 'semiconductors',
    model: 'IGBT',
    name: '绝缘栅双极晶体管',
    pkg: 'TO-247',
    category: '分立半导体',
    kind: 'to247',
    sub: 'IGBT',
    body:
      `<g id="package">${rect(22, 2, 52, 40, { rx: 3, fill: PACKAGE, width: 2 })}${rect(30, 8, 36, 9, { rx: 2, fill: METAL, width: 1.2 })}</g>` +
      `<g id="pins">${[30, 48, 66].map((x) => line(`M${x} 42V57`, INK, 2)).join('')}</g>` +
      `<g id="markings">${text(48, 31, 'IGBT', 8, PACKAGE_INK, 'middle', 700)}${text(48, 37, 'TO-247', 4.5, PACKAGE_INK, 'middle', 500)}</g>`,
  },
  {
    slug: 'scr-to220',
    type: 'SCR',
    dir: 'semiconductors',
    model: 'BT151',
    name: '晶闸管',
    pkg: 'TO-220',
    category: '分立半导体',
    kind: 'to220',
    sub: 'SCR',
    body:
      `<g id="package">${rect(26, 4, 44, 36, { rx: 3, fill: PACKAGE, width: 2 })}</g>` +
      `<g id="pins">${[34, 48, 62].map((x) => line(`M${x} 40V56`, INK, 2)).join('')}</g>` +
      `<g id="markings">${text(48, 26, 'SCR', 8, PACKAGE_INK, 'middle', 700)}${text(48, 34, 'BT151', 5.5, PACKAGE_INK, 'middle', 500)}<circle cx="70" cy="47" r="1.8" fill="${ACCENT}" stroke="none"/></g>`,
  },
  {
    slug: 'fast-diode-to220',
    type: 'FAST_DIODE',
    dir: 'semiconductors',
    model: 'Fast Diode',
    name: '快恢复二极管',
    pkg: 'TO-220',
    category: '分立半导体',
    kind: 'to220',
    sub: 'FRD',
    body:
      `<g id="package">${rect(26, 4, 44, 36, { rx: 3, fill: PACKAGE, width: 2 })}</g>` +
      `<g id="pins">${[34, 62].map((x) => line(`M${x} 40V56`, INK, 2)).join('')}</g>` +
      `<g id="markings">${text(48, 26, 'FRD', 7.5, PACKAGE_INK, 'middle', 700)}${text(48, 34, 'TO-220', 4.5, PACKAGE_INK, 'middle', 500)}</g>`,
  },
  {
    slug: 'pwm-source',
    type: 'PWM_SRC',
    dir: 'instruments',
    model: 'PWM Source',
    name: 'PWM 源',
    pkg: '可调脉冲',
    category: '仪器与信号',
    kind: 'pwm',
    sub: 'PWM',
    body:
      `<g id="package">${rect(22, 10, 52, 40, { rx: 5, fill: SOFT, width: 2 })}${line('M28 42H36V18H44V42H52V18H60V42H68', ACCENT, 1.8)}</g>` +
      `<g id="pins">${line('M48 0V10', PIN, 2)}${line('M48 50V60', PIN, 2)}${circle(48, 4, 1.6, { fill: SOFT, width: 1 })}${circle(48, 56, 1.6, { fill: SOFT, width: 1 })}</g>` +
      `<g id="markings">${text(48, 47, 'PWM', 5, MUTED, 'middle')}</g>`,
  },
  {
    slug: 'ac-source',
    type: 'AC_SRC',
    dir: 'instruments',
    model: 'AC Source',
    name: '交流源',
    pkg: '正弦波 50 Hz',
    category: '仪器与信号',
    kind: 'ac',
    sub: 'AC',
    body:
      `<g id="package">${circle(48, 28, 18, { fill: SOFT, width: 2 })}<path d="M34 28q4 -10 8 0t8 0t8 0" fill="none" stroke="${ACCENT}" stroke-width="2"/></g>` +
      `<g id="pins">${line('M48 0V10', PIN, 2)}${line('M48 46V60', PIN, 2)}${circle(48, 4, 1.6, { fill: SOFT, width: 1 })}${circle(48, 56, 1.6, { fill: SOFT, width: 1 })}</g>` +
      `<g id="markings">${text(68, 16, '+', 6, MUTED, 'middle', 700)}${text(28, 44, '−', 6, MUTED, 'middle', 700)}</g>`,
  },
  {
    slug: 'rl-load',
    type: 'POWER_LOAD',
    dir: 'passives',
    model: 'R-L Load',
    name: '功率负载',
    pkg: 'R-L 负载',
    category: '无源器件',
    kind: 'load',
    sub: 'R-L',
    body:
      `<g id="package">${rect(24, 14, 48, 32, { rx: 4, fill: SOFT, width: 2 })}${text(48, 27, 'R-L', 9, INK, 'middle', 700)}${text(48, 40, 'LOAD', 6, MUTED, 'middle', 600)}</g>` +
      `<g id="pins">${line('M8 30H24', PIN, 2)}${line('M72 30H88', PIN, 2)}${circle(8, 30, 1.6, { fill: SOFT, width: 1 })}${circle(88, 30, 1.6, { fill: SOFT, width: 1 })}</g>`,
  },
  {
    slug: 'rc-snubber',
    type: 'RC_SNUBBER',
    dir: 'passives',
    model: 'RC Snubber',
    name: 'RC 缓冲',
    pkg: '吸收网络',
    category: '无源器件',
    kind: 'snubber',
    sub: 'RC',
    body:
      `<g id="package">${rect(24, 14, 48, 32, { rx: 4, fill: SOFT, width: 2 })}${text(48, 27, 'R-C', 9, INK, 'middle', 700)}${text(48, 40, 'SNUBBER', 5.5, MUTED, 'middle', 600)}</g>` +
      `<g id="pins">${line('M8 30H24', PIN, 2)}${line('M72 30H88', PIN, 2)}${circle(8, 30, 1.6, { fill: SOFT, width: 1 })}${circle(88, 30, 1.6, { fill: SOFT, width: 1 })}</g>`,
  },
  {
    slug: 'gate-resistor',
    type: 'GATE_RES',
    dir: 'passives',
    model: 'Rg',
    name: '栅极电阻',
    pkg: '轴向 · 限流',
    category: '无源器件',
    kind: 'resistor',
    sub: 'Rg',
    body:
      `<g id="leads">${line('M4 30H26', INK, 2)}${line('M70 30H92', INK, 2)}</g>` +
      `<g id="package">${rect(26, 20, 44, 20, { rx: 8, fill: 'var(--eda-diode,#D6B98C)', width: 2 })}${text(48, 34, 'Rg', 9, INK, 'middle', 700)}</g>`,
  },
];

/** 96×60 小封装：四位数码管（4 个显示窗口，每格显示 8 的暗段）。 */
const sevenSeg4Body = ((): string => {
  const cells = [0, 1, 2, 3]
    .map((digit) => {
      const L = 9 + digit * 20;
      const T = 19;
      const seg = (d: string) => `<path d="${d}" fill="none" stroke="${SEG_OFF}" stroke-width="1.7" stroke-linecap="round" opacity="0.55"/>`;
      return (
        seg(`M${L + 3} ${T}h10`) +
        seg(`M${L} ${T + 2}v9`) +
        seg(`M${L + 16} ${T + 2}v9`) +
        seg(`M${L + 3} ${T + 12}h10`) +
        seg(`M${L} ${T + 14}v9`) +
        seg(`M${L + 16} ${T + 14}v9`) +
        seg(`M${L + 3} ${T + 24}h10`) +
        circle(L + 18.5, T + 24, 1.3, { fill: SEG_OFF, stroke: 'none', width: 0 })
      );
    })
    .join('');
  return (
    `<g id="package">${rect(4, 14, 88, 34, { rx: 4, fill: PACKAGE, width: 2 })}${rect(7, 17, 82, 28, { rx: 2, fill: SCREEN, stroke: 'none', width: 0 })}</g>` +
    `<g id="segments">${cells}</g>` +
    `<g id="markings">${text(48, 56, '4-DIGIT · CC', 5.5, MUTED, 'middle', 600)}</g>`
  );
})();

const root = resolve(import.meta.dirname, '..');
const pack = resolve(root, 'eda-component-svg-pack');
const manifestPath = resolve(pack, 'manifest.json');
const validationPath = resolve(pack, 'validation.json');

const svg = (spec: { slug: string; model: string; name: string; pkg: string }, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 60" width="96" height="60" fill="none" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" role="img" aria-labelledby="title-${spec.slug} desc-${spec.slug}" data-component="${spec.slug}">\n` +
  `  <title id="title-${spec.slug}">${esc(spec.model)} · ${esc(spec.name)}</title>\n` +
  `  <desc id="desc-${spec.slug}">${esc(spec.name)}，${esc(spec.model)}，${esc(spec.pkg)}。统一 EDA 封装风格，可编辑矢量。</desc>\n` +
  `  ${body}\n</svg>\n`;

const write = (path: string, content: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
};

interface ManifestAsset {
  slug: string;
  name: string;
  model: string;
  category: string;
  package: string;
  kind: string;
  label: string;
  sub: string;
  scope: string;
  sources: string[];
  detail: string;
  file: string;
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { assets: ManifestAsset[] };

for (const spec of specs) {
  const file = `assets/current/${spec.dir}/${spec.slug}.svg`;
  write(resolve(pack, file), svg(spec, spec.body));
  if (!manifest.assets.some((asset) => asset.slug === spec.slug)) {
    manifest.assets.push({
      slug: spec.slug,
      name: spec.name,
      model: spec.model,
      category: spec.category,
      package: spec.pkg,
      kind: spec.kind,
      label: spec.model,
      sub: spec.sub,
      scope: 'current',
      sources: ['spa'],
      detail: '',
      file,
    });
  }
}

// 重绘四位数码管小封装，保证与器件名一致。
const segSpec = { slug: 'seven-segment-4digit', model: '7-SEG-4', name: '四位七段数码管', pkg: '共阴 · 4 位' };
write(resolve(pack, 'assets/current/displays/seven-segment-4digit.svg'), svg(segSpec, sevenSeg4Body));

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

const countSvg = (dir: string): number =>
  readdirSync(dir).reduce((total, entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return total + countSvg(path);
    return total + (entry.endsWith('.svg') ? 1 : 0);
  }, 0);

const validationRaw = readFileSync(validationPath, 'utf8');
const validation = JSON.parse(validationRaw) as Record<string, unknown>;
validation.current_assets = manifest.assets.filter((asset) => asset.scope === 'current').length;
validation.extended_assets = manifest.assets.filter((asset) => asset.scope === 'extended').length;
validation.standalone_component_assets = manifest.assets.length;
validation.svg_files_validated = countSvg(resolve(pack, 'assets'));
writeFileSync(validationPath, `${JSON.stringify(validation, null, 2)}${validationRaw.endsWith('\n') ? '\n' : ''}`, 'utf8');

console.log(JSON.stringify({ added: specs.length, currentAssets: validation.current_assets }, null, 2));
