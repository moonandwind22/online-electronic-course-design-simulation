/**
 * 为新增器件生成资产包小封装（96×60）与画布大封装（large-schematic），并同步 manifest.json / validation.json。
 *
 * 大封装按编辑器 `PartDef` 的引脚坐标 1:1 绘制（外加四周留白），因此画布上的引脚锚点与器件契约完全一致；
 * 芯片类器件（画布使用仿真符号）的大封装沿用资产包既有的 23 单位引脚间距块状样式。
 * 用法：npx vite-node scripts/gen-package-assets.mts
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PARTS } from '../src/parts/registry';
import type { PartDef, PinDef } from '../src/parts/types';
import {
  ASSET_MARGIN,
  BAR_LED_LAYOUT,
  DIP_SWITCH_LAYOUT,
  RELAY_MODULE_LAYOUT,
  SEGMENT_PATHS,
  SEVENSEG4_LAYOUT,
  SERVO_LAYOUT,
  STEPPER_LAYOUT,
  SWITCH_ARM_LAYOUT,
  TRAFFIC_LIGHT_LAYOUT,
} from '../src/parts/assetLayout';

type AssetDir = 'actuators' | 'chips' | 'displays' | 'inputs' | 'instruments' | 'passives' | 'power' | 'semiconductors';

interface AssetSpec {
  /** 编辑器器件类型 */
  type: string;
  /** 资产包 slug，与 manifest.json 一致 */
  slug: string;
  dir: AssetDir;
  model: string;
  name: string;
  pkg: string;
  /** 资产包分类（manifest category） */
  category: string;
  kind: string;
  /** 小封装副标 */
  sub: string;
  /** 大封装位号与副标 */
  ref: string;
  subtitle: string;
  symbolType: 'simple' | 'module' | 'dip';
  /** 新增小封装内容；复用既有小封装时留空 */
  small?: () => string;
  large: (part: PartDef) => string;
}

const root = resolve(import.meta.dirname, '..');
const pack = resolve(root, 'eda-component-svg-pack');
const assetsRoot = resolve(pack, 'assets');
const manifestPath = resolve(pack, 'manifest.json');
const validationPath = resolve(pack, 'validation.json');

// ---------- 资产包配色 ----------

const INK = 'var(--eda-ink,currentColor)';
const MUTED = 'var(--eda-muted,#94A3B8)';
const PIN_LINE = 'var(--eda-pin-line,#94A3B8)';
const BODY = 'var(--eda-symbol-body,#FFFFFF)';
const SOFT = 'var(--eda-soft,#F8FAFC)';
const ACCENT = 'var(--eda-accent,#F59E0B)';
const SCREEN = 'var(--eda-screen,#172554)';
const SEG_OFF = 'var(--eda-segment-off,#475569)';
const FONT = 'ui-monospace,SFMono-Regular,Consolas,monospace';
const PACKAGE = 'var(--eda-package,#334155)';
const PACKAGE_INK = 'var(--eda-package-ink,#F8FAFC)';
const PIN = 'var(--eda-pin,#CBD5E1)';
const METAL = 'var(--eda-metal,#D7DEE7)';
const PCB = 'var(--eda-pcb,#DDEBE3)';
const PCB_EDGE = 'var(--eda-pcb-edge,#3F6F5B)';

// ---------- 绘制辅助 ----------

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
  weight = 500,
  extra = '',
): string =>
  `<text x="${num(x)}" y="${num(y)}" fill="${fill}" stroke="none" font-family="${FONT}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${extra ? ` ${extra}` : ''}>${esc(value)}</text>`;

const line = (d: string, color = INK, width = 1.8, extra = ''): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${extra ? ` ${extra}` : ''}/>`;

const shape = (d: string, fill: string, color = INK, width = 1.8): string =>
  `<path d="${d}" fill="${fill}" stroke="${color}" stroke-width="${width}"/>`;

const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  options: { rx?: number; fill?: string; stroke?: string; width?: number } = {},
): string =>
  `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" rx="${num(options.rx ?? 0)}" fill="${options.fill ?? 'none'}" stroke="${options.stroke ?? INK}" stroke-width="${options.width ?? 1.8}"/>`;

const circle = (
  cx: number,
  cy: number,
  r: number,
  options: { fill?: string; stroke?: string; width?: number } = {},
): string =>
  `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fill="${options.fill ?? 'none'}" stroke="${options.stroke ?? INK}" stroke-width="${options.width ?? 1.8}"/>`;

const pinOf = (part: PartDef, id: string): PinDef => {
  const found = part.pins.find((pin) => pin.id === id);
  if (!found) throw new Error(`${part.type} 缺少引脚 ${id}`);
  return found;
};

const partOf = (type: string): PartDef => {
  const found = PARTS.find((part) => part.type === type);
  if (!found) throw new Error(`注册表缺少器件 ${type}`);
  return found;
};

// ---------- 小封装（96×60） ----------

const smallSvg = (spec: AssetSpec, groups: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 60" width="96" height="60" fill="none" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" role="img" aria-labelledby="title-${spec.slug} desc-${spec.slug}" data-component="${spec.slug}">\n` +
  `  <title id="title-${spec.slug}">${esc(spec.model)} · ${esc(spec.name)}</title>\n` +
  `  <desc id="desc-${spec.slug}">${esc(spec.name)}，${esc(spec.model)}，${esc(spec.pkg)}。统一 EDA 封装风格，可编辑矢量。</desc>\n` +
  `  ${groups}\n</svg>\n`;

const pinPad = (x: number, y: number): string =>
  `<rect x="${num(x)}" y="${num(y)}" width="9" height="3" rx="0.8" fill="${PIN}" stroke="${INK}" stroke-width="1.2"/>`;

const dip16Small = (label: string, sub: string): string =>
  `<g id="pins">${[0, 1, 2, 3].flatMap((row) => [pinPad(17, 10.5 + row * 12), pinPad(70, 10.5 + row * 12)]).join('')}</g>` +
  `<g id="package">${rect(26, 5, 44, 50, { rx: 4, fill: PACKAGE, width: 2 })}<path d="M40 5Q48 14 56 5" fill="none" stroke="${PACKAGE_INK}" stroke-width="1.5" opacity="0.8"/><circle cx="33" cy="47" r="2.2" fill="${ACCENT}" stroke="none"/></g>` +
  `<g id="markings">${text(48, 29, label, 10, PACKAGE_INK, 'middle', 600)}${text(48, 40, sub, 6.5, PACKAGE_INK, 'middle', 500, 'opacity="0.78"')}</g>`;

const dip8Small = (label: string, sub: string): string =>
  `<g id="pins">${[0, 1, 2, 3].flatMap((row) => [pinPad(10, 18.5 + row * 7), pinPad(77, 18.5 + row * 7)]).join('')}</g>` +
  `<g id="package">${rect(19, 13, 58, 34, { rx: 4, fill: PACKAGE, width: 2 })}<path d="M43 13Q48 19 53 13" fill="none" stroke="${PACKAGE_INK}" stroke-width="1.4" opacity="0.8"/><circle cx="26" cy="41" r="2" fill="${ACCENT}" stroke="none"/></g>` +
  `<g id="markings">${text(48, 30, label, 8.5, PACKAGE_INK, 'middle', 600)}${text(48, 39, sub, 6.5, PACKAGE_INK, 'middle', 500, 'opacity="0.78"')}</g>`;

const to220Small = (label: string, sub: string): string =>
  `<g id="thermal-tab">${rect(30, 5, 36, 13, { rx: 2, fill: METAL, width: 1.8 })}${circle(48, 11, 3.5, { fill: 'var(--eda-soft,#F1F5F9)', width: 1.2 })}</g>` +
  `<g id="package">${rect(30, 16, 36, 31, { rx: 2, fill: PACKAGE, width: 2 })}</g>` +
  `<g id="pins">${[37, 48, 59].map((x) => line(`M${x} 47V59`, INK, 2)).join('')}</g>` +
  `<g id="markings">${text(48, 29, label, 8.5, PACKAGE_INK, 'middle', 600)}${text(48, 38, sub, 5.5, PACKAGE_INK, 'middle', 600)}</g>`;

const to92Small = (label: string): string =>
  `<g id="package"><path d="M29 42V26C29 13 37 5 48 5S67 13 67 26V42Z" fill="${PACKAGE}" stroke="${INK}" stroke-width="2"/><path d="M29 42L67 42" fill="none" stroke="${PACKAGE_INK}" stroke-width="1.2"/></g>` +
  `<g id="pins">${[37, 48, 59].map((x) => line(`M${x} 42V57`, INK, 2)).join('')}</g>` +
  `<g id="markings">${text(48, 28, label, 8, PACKAGE_INK, 'middle', 600)}${text(37, 59, 'E', 4.5, INK, 'middle', 600)}${text(48, 59, 'B', 4.5, INK, 'middle', 600)}${text(59, 59, 'C', 4.5, INK, 'middle', 600)}</g>`;

// ---------- 大封装：画布对齐（引脚坐标 = PartDef） ----------

interface PinDraw {
  /** 引线终点（器件本地坐标） */
  to: [number, number];
  /** 引脚名称标注：文字、x、y、对齐 */
  label?: [string, number, number, 'start' | 'middle' | 'end'];
}

const appPin = (pin: PinDef, ox: number, oy: number, { to, label }: PinDraw): string => {
  const x = ox + pin.x;
  const y = oy + pin.y;
  const active = pin.kind === 'output' || pin.kind === 'power';
  const fill = active ? ACCENT : BODY;
  const stroke = active ? ACCENT : PIN_LINE;
  const lead =
    pin.dir === 'left' || pin.dir === 'right'
      ? `M${num(x)} ${num(y)}H${num(ox + to[0])}`
      : `M${num(x)} ${num(y)}V${num(oy + to[1])}`;
  const labelText = label ? text(ox + label[1], oy + label[2], label[0], 6.2, MUTED, label[3], 600) : '';
  return (
    `<g id="pin-${esc(pin.id)}" data-pin="${esc(pin.id)}" data-name="${esc(pin.name)}" data-direction="${pin.kind ?? 'passive'}" data-side="${pin.dir}">` +
    `${line(lead, PIN_LINE, 1.25)}<circle cx="${num(x)}" cy="${num(y)}" r="3.2" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>${labelText}</g>`
  );
};

const appLargeSvg = (spec: AssetSpec, part: PartDef, body: string, pins: string): string => {
  const ox = ASSET_MARGIN.x;
  const oy = ASSET_MARGIN.top;
  const width = part.width + ox * 2;
  const height = part.height + oy + ASSET_MARGIN.bottom;
  const slug = `${spec.slug}-large-schematic`;
  const markings =
    text(ox, 13, spec.ref, 10, INK, 'start', 700) +
    text(width - ox, 13, spec.pkg, 6.5, MUTED, 'end', 600) +
    text(width / 2, height - ASSET_MARGIN.bottom + 14, spec.model, 10, INK, 'middle', 700) +
    text(width / 2, height - ASSET_MARGIN.bottom + 24, spec.subtitle, 5.5, MUTED, 'middle', 500);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}" color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" role="img" aria-labelledby="title-${slug} desc-${slug}" data-component="${slug}" data-source-component="${spec.slug}">` +
    `<title id="title-${slug}">${esc(spec.model)} · ${esc(spec.name)}大符号</title>` +
    `<desc id="desc-${slug}">${esc(spec.name)}，${esc(spec.pkg)}。生产级可编辑标准原理图符号，引脚坐标与编辑器器件契约一致。</desc>` +
    `<g id="symbol-body">${body}</g><g id="reference-and-markings">${markings}</g><g id="pins">${pins}</g></svg>\n`
  );
};

/** 按器件本地坐标绘制图形：X/Y 把本地坐标换算到资产坐标。 */
const local = (part: PartDef) => {
  const ox = ASSET_MARGIN.x;
  const oy = ASSET_MARGIN.top;
  const X = (value: number) => num(ox + value);
  const Y = (value: number) => num(oy + value);
  return { ox, oy, X, Y, part };
};

// ---------- 大封装：芯片块状样式（资产包既有 23 单位引脚间距） ----------

const blockLargeSvg = (spec: AssetSpec, part: PartDef): string => {
  const left = part.pins.filter((pin) => pin.dir === 'left');
  const right = part.pins.filter((pin) => pin.dir === 'right');
  const maxName = Math.max(4, ...part.pins.map((pin) => pin.name.length));
  const width = Math.max(200, Math.min(340, 180 + maxName * 7));
  const bodyLeft = 64;
  const bodyRight = width - 64;
  const center = width / 2;
  const rows = Math.max(left.length, right.length, 1);
  const pitch = 23;
  const firstY = 76;
  const bodyBottom = firstY + (rows - 1) * pitch + 18;
  const height = Math.max(190, bodyBottom + 26);
  const bodyPath =
    `M${bodyLeft + 8} 30H${center - 8}C${center - 8} 44 ${center + 8} 44 ${center + 8} 30H${bodyRight - 8}` +
    `Q${bodyRight} 30 ${bodyRight} 38V${bodyBottom - 8}Q${bodyRight} ${bodyBottom} ${bodyRight - 8} ${bodyBottom}` +
    `H${bodyLeft + 8}Q${bodyLeft} ${bodyBottom} ${bodyLeft} ${bodyBottom - 8}V38Q${bodyLeft} 30 ${bodyLeft + 8} 30Z`;
  const markings =
    text(16, 18, spec.ref, 10, INK, 'start', 700) +
    text(width - 16, 18, spec.pkg, 6.5, MUTED, 'end', 600) +
    text(center, 55, spec.model, 11, INK, 'middle', 700) +
    text(center, 66, spec.subtitle, 4.8, 'var(--eda-muted,#64748B)', 'middle', 500, 'letter-spacing="0.35"');
  const groups: string[] = [];
  for (const [side, entries] of [['left', left], ['right', right]] as const) {
    entries.forEach((pin, index) => {
      const y = firstY + index * pitch;
      const isLeft = side === 'left';
      const x1 = isLeft ? 16 : bodyRight;
      const x2 = isLeft ? bodyLeft : width - 16;
      const endpointX = isLeft ? x1 : x2;
      const active = pin.kind === 'output' || pin.kind === 'power';
      const fill = active ? ACCENT : BODY;
      const stroke = active ? ACCENT : PIN_LINE;
      const gid = pin.number ? `pin-${pin.number}` : `port-${side}-${index + 1}`;
      const numberAttr = pin.number ? ` data-number="${esc(pin.number)}"` : '';
      const numberText = pin.number
        ? text(isLeft ? bodyLeft - 10 : bodyRight + 10, y - 5, pin.number, 5.8, MUTED, isLeft ? 'end' : 'start')
        : '';
      const nameText = text(
        isLeft ? bodyLeft + 8 : bodyRight - 8,
        y + 3,
        pin.name,
        7.2,
        INK,
        isLeft ? 'start' : 'end',
        pin.kind === 'power' ? 700 : 600,
      );
      groups.push(
        `<g id="${gid}" data-pin="${esc(pin.number ?? pin.name)}" data-name="${esc(pin.name)}" data-direction="${pin.kind ?? 'passive'}" data-side="${side}"${numberAttr}>` +
          `${line(`M${x1} ${y}H${x2}`, PIN_LINE, 1.25)}<circle cx="${endpointX}" cy="${y}" r="3.2" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>${numberText}${nameText}</g>`,
      );
    });
  }
  const slug = `${spec.slug}-large-schematic`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" color="#475569" fill="none" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" role="img" aria-labelledby="title-${slug} desc-${slug}" data-component="${slug}" data-source-component="${spec.slug}">` +
    `<title id="title-${slug}">${esc(spec.model)} · ${esc(spec.name)}大符号</title>` +
    `<desc id="desc-${slug}">${esc(spec.name)}，${esc(spec.pkg)}。按标准器件引脚顺序绘制的生产级可编辑 EDA 原理图大符号。</desc>` +
    `<g id="package">${shape(bodyPath, BODY, INK, 1.6)}</g><g id="reference-and-markings">${markings}</g><g id="pins">${groups.join('')}</g></svg>\n`
  );
};

// ---------- 器件资产清单 ----------

const bjtLarge = (type: 'NPN' | 'PNP') => (part: PartDef): string => {
  const { ox, oy, X, Y } = local(part);
  // 箭头沿发射极方向：NPN 指向基极外侧（朝 E），PNP 指向基极（朝 B）。
  const emitter = { from: [30, 36], to: [58, 50] };
  const dx = emitter.to[0] - emitter.from[0];
  const dy = emitter.to[1] - emitter.from[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // NPN 箭头靠近 E 端并朝外（背向基极）；PNP 箭头靠近基极、箭尖朝基极。
  // 关键：PNP 的三角形底边必须远离基极，箭尖才会指向基极。
  const tip = type === 'NPN' ? [54, 48.5] : [36, 38.5];
  const dir = type === 'NPN' ? -1 : 1;
  const back = [tip[0] + dir * ux * 11, tip[1] + dir * uy * 11];
  const side = [-uy * 3.4, ux * 3.4];
  const arrow = `M${X(tip[0])} ${Y(tip[1])}L${X(back[0] + side[0])} ${Y(back[1] + side[1])}L${X(back[0] - side[0])} ${Y(back[1] - side[1])}Z`;
  const body =
    line(`M${X(30)} ${Y(16)}V${Y(44)}`, INK, 2) +
    line(`M${X(30)} ${Y(24)}L${X(58)} ${Y(10)}`, INK, 1.6) +
    line(`M${X(30)} ${Y(36)}L${X(58)} ${Y(50)}`, INK, 1.6) +
    shape(arrow, INK, INK, 1);
  const pins =
    appPin(pinOf(part, 'B'), ox, oy, { to: [30, 30], label: ['B', 4, 26, 'start'] }) +
    appPin(pinOf(part, 'C'), ox, oy, { to: [58, 10], label: ['C', 80, 6, 'end'] }) +
    appPin(pinOf(part, 'E'), ox, oy, { to: [58, 50], label: ['E', 80, 46, 'end'] });
  return appLargeSvg(SPECS[`${type.toLowerCase()}-to92`], part, body, pins);
};

const twoPinLarge = (
  slug: string,
  body: (ctx: ReturnType<typeof local>) => string,
  leftTo: number,
  rightTo: number,
) => (part: PartDef): string => {
  const ctx = local(part);
  const { ox, oy } = ctx;
  const [leftPin, rightPin] = [part.pins.find((pin) => pin.dir === 'left'), part.pins.find((pin) => pin.dir === 'right')];
  if (!leftPin || !rightPin) throw new Error(`${part.type} 需要左右各一个引脚`);
  return appLargeSvg(
    SPECS[slug],
    part,
    body(ctx),
    appPin(leftPin, ox, oy, { to: [leftTo, leftPin.y] }) + appPin(rightPin, ox, oy, { to: [rightTo, rightPin.y] }),
  );
};

const SPECS: Record<string, AssetSpec> = {
  'npn-to92': {
    type: 'NPN',
    slug: 'npn-to92',
    dir: 'semiconductors',
    model: 'NPN',
    name: 'NPN 三极管',
    pkg: 'TO-92',
    category: '分立半导体',
    kind: 'to92',
    sub: 'NPN',
    ref: 'Q1',
    subtitle: 'NPN TRANSISTOR',
    symbolType: 'simple',
    small: () => to92Small('NPN'),
    large: bjtLarge('NPN'),
  },
  'pnp-to92': {
    type: 'PNP',
    slug: 'pnp-to92',
    dir: 'semiconductors',
    model: 'PNP',
    name: 'PNP 三极管',
    pkg: 'TO-92',
    category: '分立半导体',
    kind: 'to92',
    sub: 'PNP',
    ref: 'Q1',
    subtitle: 'PNP TRANSISTOR',
    symbolType: 'simple',
    small: () => to92Small('PNP'),
    large: bjtLarge('PNP'),
  },
  'zener-axial': {
    type: 'ZENER',
    slug: 'zener-axial',
    dir: 'semiconductors',
    model: 'Zener',
    name: '稳压二极管',
    pkg: 'DO-35',
    category: '分立半导体',
    kind: 'diode',
    sub: 'ZENER',
    ref: 'D1',
    subtitle: 'ZENER DIODE',
    symbolType: 'simple',
    small: () =>
      `<g id="leads">${line('M3 30H27', INK, 2)}${line('M69 30H93', INK, 2)}</g>` +
      `<g id="package">${rect(27, 20, 42, 20, { rx: 8, fill: 'var(--eda-diode,#D6B98C)', width: 2 })}<rect x="56" y="21" width="5" height="18" rx="1" fill="${PACKAGE}" stroke="none"/></g>` +
      `<g id="markings">${text(42, 33, 'ZENER', 6.5, INK, 'middle', 600)}</g>`,
    large: twoPinLarge(
      'zener-axial',
      ({ X, Y }) =>
        shape(`M${X(28)} ${Y(8)}L${X(56)} ${Y(20)}L${X(28)} ${Y(32)}Z`, SOFT, INK, 1.8) +
        line(`M${X(51)} ${Y(5)}L${X(56)} ${Y(10)}V${Y(30)}L${X(61)} ${Y(35)}`, INK, 1.8),
      28,
      56,
    ),
  },
  'lm393-dip8': {
    type: 'COMPARATOR',
    slug: 'lm393-dip8',
    dir: 'chips',
    model: 'LM393',
    name: '双电压比较器',
    pkg: 'DIP-8',
    category: '芯片与逻辑',
    kind: 'soic',
    sub: 'DUAL CMP',
    ref: 'U1',
    subtitle: 'DUAL COMPARATOR',
    symbolType: 'dip',
    small: () => dip8Small('LM393', 'DUAL CMP'),
    large: (part) => blockLargeSvg(SPECS['lm393-dip8'], part),
  },
  'bridge-rectifier': {
    type: 'BRIDGE',
    slug: 'bridge-rectifier',
    dir: 'semiconductors',
    model: 'Bridge',
    name: '桥式整流器',
    pkg: '4 Pin · 桥堆',
    category: '分立半导体',
    kind: 'bridge',
    sub: 'BRIDGE',
    ref: 'BR1',
    subtitle: 'BRIDGE RECTIFIER',
    symbolType: 'module',
    small: () =>
      `<g id="pins">${line('M8 18H22', INK, 2)}${line('M8 42H22', INK, 2)}${line('M74 18H88', INK, 2)}${line('M74 42H88', INK, 2)}</g>` +
      `<g id="package">${rect(22, 8, 52, 44, { rx: 5, fill: PACKAGE, width: 2 })}${circle(48, 30, 4.5, { fill: SOFT, width: 1.2 })}</g>` +
      `<g id="markings">${text(31, 22, '~', 8, PACKAGE_INK, 'middle', 600)}${text(31, 43, '~', 8, PACKAGE_INK, 'middle', 600)}${text(65, 22, '+', 8, PACKAGE_INK, 'middle', 600)}${text(65, 43, '−', 8, PACKAGE_INK, 'middle', 600)}</g>`,
    large: (part) => blockLargeSvg(SPECS['bridge-rectifier'], part),
  },
  'battery-dc': {
    type: 'BATTERY',
    slug: 'battery-dc',
    dir: 'power',
    model: 'Battery',
    name: '直流电池',
    pkg: '带内阻',
    category: '电源器件',
    kind: 'battery',
    sub: 'DC',
    ref: 'BT1',
    subtitle: 'DC BATTERY SOURCE',
    symbolType: 'simple',
    small: () =>
      `<g id="cell">${rect(29, 6, 38, 48, { rx: 8, fill: 'var(--eda-battery,#60A5FA)', width: 2 })}${rect(41, 2, 14, 5, { rx: 1, fill: METAL, width: 1.2 })}<path d="M30 45H66" fill="none" stroke="${PACKAGE_INK}" stroke-width="1.2"/></g>` +
      `<g id="markings">${text(48, 25, '+', 12, PACKAGE_INK, 'middle', 600)}${text(48, 40, '−', 12, PACKAGE_INK, 'middle', 600)}</g>`,
    large: twoPinLarge(
      'battery-dc',
      ({ X, Y }) =>
        line(`M${X(36)} ${Y(9)}V${Y(43)}`, INK, 2.4) +
        line(`M${X(48)} ${Y(17)}V${Y(35)}`, INK, 2.4) +
        line(`M${X(20)} ${Y(14)}h8`, INK, 1.3) +
        line(`M${X(56)} ${Y(14)}h8M${X(60)} ${Y(10)}v8`, INK, 1.3),
      36,
      48,
    ),
  },
  'relay-srd05': {
    type: 'RELAY',
    slug: 'relay-srd05',
    dir: 'actuators',
    model: 'SRD-05VDC',
    name: '电磁继电器',
    pkg: '5 V · SPDT',
    category: '执行与声学',
    kind: 'relay',
    sub: 'SPDT',
    ref: 'K1',
    subtitle: '5 V COIL · SPDT CONTACT',
    symbolType: 'module',
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const body =
        rect(ox + 22, oy + 15, 18, 44, { rx: 3, fill: SOFT, width: 1.6 }) +
        line(`M${X(22)} ${Y(26)}H${X(40)}M${X(22)} ${Y(37)}H${X(40)}M${X(22)} ${Y(48)}H${X(40)}`, INK, 1.1) +
        circle(ox + 58, oy + 15, 2.8, { fill: BODY, width: 1.1 }) +
        circle(ox + 74, oy + 37, 2.8, { fill: BODY, width: 1.1 }) +
        circle(ox + 74, oy + 59, 2.8, { fill: BODY, width: 1.1 }) +
        line(`M${X(58)} ${Y(15)}L${X(74)} ${Y(59)}`, INK, 2) +
        line(`M${X(40)} ${Y(37)}H${X(64)}`, MUTED, 1.1, 'stroke-dasharray="3 3"');
      const pins =
        appPin(pinOf(part, 'coilA'), ox, oy, { to: [22, 15], label: ['线圈+', 22, 10, 'start'] }) +
        appPin(pinOf(part, 'coilB'), ox, oy, { to: [22, 59], label: ['线圈-', 22, 69, 'start'] }) +
        appPin(pinOf(part, 'COM'), ox, oy, { to: [58, 15], label: ['COM', 62, 11, 'start'] }) +
        appPin(pinOf(part, 'NO'), ox, oy, { to: [74, 37], label: ['NO', 79, 35, 'start'] }) +
        appPin(pinOf(part, 'NC'), ox, oy, { to: [74, 59], label: ['NC', 79, 57, 'start'] });
      return appLargeSvg(SPECS['relay-srd05'], part, body, pins);
    },
  },
  'relay-module': {
    type: 'RELAY_DIGITAL',
    slug: 'relay-module',
    dir: 'actuators',
    model: 'Relay Module',
    name: '继电器模块',
    pkg: '数字输入 · 干接点',
    category: '执行与声学',
    kind: 'relay',
    sub: 'MODULE',
    ref: 'K1',
    subtitle: 'DIGITAL INPUT · DRY CONTACT',
    symbolType: 'module',
    small: () =>
      `<g id="board">${rect(8, 10, 80, 40, { rx: 4, fill: PCB, stroke: PCB_EDGE, width: 1.6 })}</g>` +
      `<g id="relay">${rect(34, 14, 34, 30, { rx: 3, fill: 'var(--eda-relay,#3B82F6)', width: 1.6 })}${text(51, 28, 'RELAY', 6.5, PACKAGE_INK, 'middle', 600)}${text(51, 37, 'SPDT', 5.5, PACKAGE_INK, 'middle', 600)}</g>` +
      `<g id="terminals">${rect(12, 18, 14, 22, { rx: 2, fill: METAL, width: 1.2 })}${circle(19, 24, 2.2, { fill: SOFT, width: 1 })}${circle(19, 34, 2.2, { fill: SOFT, width: 1 })}${rect(72, 14, 12, 30, { rx: 2, fill: METAL, width: 1.2 })}${circle(78, 20, 2, { fill: SOFT, width: 1 })}${circle(78, 29, 2, { fill: SOFT, width: 1 })}${circle(78, 38, 2, { fill: SOFT, width: 1 })}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const { pivot, no, nc } = RELAY_MODULE_LAYOUT;
      const body =
        rect(ox + 24, oy + 8, 44, 70, { rx: 6, fill: BODY, width: 1.6 }) +
        rect(ox + 30, oy + 20, 20, 45, { rx: 3, fill: SOFT, width: 1.4 }) +
        line(`M${X(30)} ${Y(31)}H${X(50)}M${X(30)} ${Y(42)}H${X(50)}M${X(30)} ${Y(53)}H${X(50)}`, INK, 1) +
        line(`M${X(24)} ${Y(20)}H${X(30)}M${X(24)} ${Y(65)}H${X(30)}`, PIN_LINE, 1.25) +
        circle(ox + pivot.x, oy + pivot.y, 2.8, { fill: BODY, width: 1.1 }) +
        circle(ox + no.x, oy + no.y, 2.8, { fill: BODY, width: 1.1 }) +
        circle(ox + nc.x, oy + nc.y, 2.8, { fill: BODY, width: 1.1 }) +
        line(`M${X(50)} ${Y(42)}H${X(79)}`, MUTED, 1.1, 'stroke-dasharray="3 3"') +
        `<g class="asset-static">${line(`M${X(pivot.x)} ${Y(pivot.y)}L${X(nc.x)} ${Y(nc.y)}`, INK, 2)}</g>`;
      const pins =
        appPin(pinOf(part, 'IN'), ox, oy, { to: [24, 20], label: ['IN', 4, 16, 'start'] }) +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [24, 65], label: ['GND', 4, 61, 'start'] }) +
        appPin(pinOf(part, 'COM'), ox, oy, { to: [pivot.x, pivot.y], label: ['COM', 80, 11, 'start'] }) +
        appPin(pinOf(part, 'NO'), ox, oy, { to: [no.x, no.y], label: ['NO', 93, 42, 'start'] }) +
        appPin(pinOf(part, 'NC'), ox, oy, { to: [nc.x, nc.y], label: ['NC', 93, 72, 'start'] });
      return appLargeSvg(SPECS['relay-module'], part, body, pins);
    },
  },
  'switch-spdt': {
    type: 'SWITCH_SPDT',
    slug: 'switch-spdt',
    dir: 'inputs',
    model: 'SPDT',
    name: '单刀双掷开关',
    pkg: 'SPDT',
    category: '输入器件',
    kind: 'slide',
    sub: 'SPDT',
    ref: 'SW1',
    subtitle: 'SINGLE-POLE DOUBLE-THROW',
    symbolType: 'simple',
    small: () =>
      `<g id="pins">${[30, 48, 66].map((x) => line(`M${x} 42V57`, INK, 2)).join('')}</g>` +
      `<g id="package">${rect(20, 16, 56, 26, { rx: 3, fill: PACKAGE, width: 2 })}${rect(30, 20, 18, 18, { rx: 2, fill: METAL, width: 1.4 })}</g>` +
      `<g id="markings">${text(60, 32, 'SPDT', 6, PACKAGE_INK, 'middle', 600)}${text(30, 59, '1', 4.5, INK, 'middle', 600)}${text(48, 59, '2', 4.5, INK, 'middle', 600)}${text(66, 59, '3', 4.5, INK, 'middle', 600)}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const arm = SWITCH_ARM_LAYOUT.SWITCH_SPDT;
      const body =
        circle(ox + arm.pivot.x, oy + arm.pivot.y, 3, { fill: BODY, width: 1.1 }) +
        circle(ox + arm.posA.x, oy + arm.posA.y, 3, { fill: BODY, width: 1.1 }) +
        circle(ox + arm.posB.x, oy + arm.posB.y, 3, { fill: BODY, width: 1.1 }) +
        `<g class="asset-static">${line(`M${X(arm.pivot.x)} ${Y(arm.pivot.y)}L${X(arm.posA.x)} ${Y(arm.posA.y)}`, INK, 2)}</g>`;
      const pins =
        appPin(pinOf(part, 'COM'), ox, oy, { to: [arm.pivot.x, arm.pivot.y], label: ['COM', 4, 26, 'start'] }) +
        appPin(pinOf(part, 'B'), ox, oy, { to: [arm.posA.x, arm.posA.y], label: ['B', 72, 9, 'end'] }) +
        appPin(pinOf(part, 'C'), ox, oy, { to: [arm.posB.x, arm.posB.y], label: ['C', 72, 45, 'end'] });
      return appLargeSvg(SPECS['switch-spdt'], part, body, pins);
    },
  },
  'fuse-axial': {
    type: 'FUSE',
    slug: 'fuse-axial',
    dir: 'passives',
    model: 'Fuse',
    name: '保险丝',
    pkg: '轴向 · 过流保护',
    category: '无源器件',
    kind: 'fuse',
    sub: 'FUSE',
    ref: 'F1',
    subtitle: 'OVERCURRENT PROTECTION',
    symbolType: 'simple',
    small: () =>
      `<g id="leads">${line('M3 30H24', INK, 2)}${line('M72 30H93', INK, 2)}</g>` +
      `<g id="package">${rect(24, 21, 48, 18, { rx: 4, fill: 'var(--eda-glass,#E2E8F0)', width: 2 })}${rect(24, 21, 9, 18, { rx: 3, fill: METAL, width: 1.4 })}${rect(63, 21, 9, 18, { rx: 3, fill: METAL, width: 1.4 })}<path d="M33 30C38 24 42 36 48 30S58 24 63 30" fill="none" stroke="${INK}" stroke-width="1.4"/></g>` +
      `<g id="markings">${text(48, 52, 'FUSE', 6, MUTED, 'middle', 600)}</g>`,
    large: twoPinLarge(
      'fuse-axial',
      ({ ox, oy, X, Y }) =>
        rect(ox + 26, oy + 10, 32, 20, { rx: 2, fill: SOFT, width: 1.8 }) + line(`M${X(26)} ${Y(20)}H${X(58)}`, INK, 1.6),
      26,
      58,
    ),
  },
  'thermistor-ntc': {
    type: 'THERMISTOR',
    slug: 'thermistor-ntc',
    dir: 'passives',
    model: 'NTC 10k',
    name: '热敏电阻',
    pkg: 'NTC · 径向',
    category: '无源器件',
    kind: 'thermistor',
    sub: 'NTC',
    ref: 'RT1',
    subtitle: 'NTC THERMISTOR',
    symbolType: 'simple',
    small: () =>
      `<g id="leads">${line('M38 40L34 58', INK, 2)}${line('M58 40L62 58', INK, 2)}</g>` +
      `<g id="package">${circle(48, 26, 19, { fill: 'var(--eda-thermistor,#38BDF8)', width: 2 })}</g>` +
      `<g id="markings">${text(48, 29, 'NTC', 8, PACKAGE_INK, 'middle', 600)}${text(48, 38, 't°', 5.5, PACKAGE_INK, 'middle', 600)}</g>`,
    large: twoPinLarge(
      'thermistor-ntc',
      ({ ox, oy, X, Y }) =>
        rect(ox + 26, oy + 10, 32, 20, { rx: 2, fill: SOFT, width: 1.8 }) +
        line(`M${X(33)} ${Y(37)}H${X(41)}L${X(51)} ${Y(3)}`, ACCENT, 1.5),
      26,
      58,
    ),
  },
  'lamp-incandescent': {
    type: 'LAMP',
    slug: 'lamp-incandescent',
    dir: 'displays',
    model: 'Lamp',
    name: '白炽灯泡',
    pkg: '阻性负载',
    category: '显示器件',
    kind: 'lamp',
    sub: 'LAMP',
    ref: 'LA1',
    subtitle: 'INCANDESCENT LAMP LOAD',
    symbolType: 'simple',
    small: () =>
      `<g id="leads">${line('M40 46V57', INK, 2)}${line('M56 46V57', INK, 2)}</g>` +
      `<g id="glass">${circle(48, 26, 20, { fill: 'var(--eda-glass,#FEF3C7)', width: 2 })}<path d="M40 34L44 22L48 30L52 22L56 34" fill="none" stroke="${ACCENT}" stroke-width="1.8"/></g>` +
      `<g id="base">${rect(38, 44, 20, 8, { rx: 2, fill: METAL, width: 1.4 })}</g>`,
    large: twoPinLarge(
      'lamp-incandescent',
      ({ ox, oy, X, Y }) =>
        circle(ox + 42, oy + 20, 13, { fill: SOFT, width: 1.8 }) +
        line(`M${X(34.5)} ${Y(12.5)}L${X(49.5)} ${Y(27.5)}M${X(49.5)} ${Y(12.5)}L${X(34.5)} ${Y(27.5)}`, INK, 1.5),
      29,
      55,
    ),
  },
  '74ls148-dip16': {
    type: '74LS148',
    slug: '74ls148-dip16',
    dir: 'chips',
    model: '74LS148',
    name: '8 线－3 线优先编码器',
    pkg: 'DIP-16',
    category: '芯片与逻辑',
    kind: 'dip',
    sub: '8-3 ENC',
    ref: 'U1',
    subtitle: '8-TO-3 PRIORITY ENCODER',
    symbolType: 'dip',
    small: () => dip16Small('74LS148', '8-3 ENC'),
    large: (part) => blockLargeSvg(SPECS['74ls148-dip16'], part),
  },
  '74ls112-dip16': {
    type: '74LS112',
    slug: '74ls112-dip16',
    dir: 'chips',
    model: '74LS112',
    name: '双 J-K 负沿触发器',
    pkg: 'DIP-16',
    category: '芯片与逻辑',
    kind: 'dip',
    sub: 'JK FF',
    ref: 'U1',
    subtitle: 'DUAL J-K FLIP-FLOP',
    symbolType: 'dip',
    small: () => dip16Small('74LS112', 'JK FF'),
    large: (part) => blockLargeSvg(SPECS['74ls112-dip16'], part),
  },
  '74ls165-dip16': {
    type: '74LS165',
    slug: '74ls165-dip16',
    dir: 'chips',
    model: '74LS165',
    name: '八位并行输入移位寄存器',
    pkg: 'DIP-16',
    category: '芯片与逻辑',
    kind: 'dip',
    sub: 'SHIFT',
    ref: 'U1',
    subtitle: '8-BIT SHIFT REGISTER',
    symbolType: 'dip',
    small: () => dip16Small('74LS165', 'SHIFT'),
    large: (part) => blockLargeSvg(SPECS['74ls165-dip16'], part),
  },
  'servo-sg90': {
    type: 'SERVO',
    slug: 'servo-sg90',
    dir: 'actuators',
    model: 'SG90',
    name: '微型舵机',
    pkg: 'PWM 50 Hz',
    category: '执行与声学',
    kind: 'servo',
    sub: 'SERVO',
    ref: 'M1',
    subtitle: 'PWM SERVO',
    symbolType: 'module',
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const { center, horn } = SERVO_LAYOUT;
      const body =
        rect(ox + 24, oy + 6, 74, 70, { rx: 6, fill: BODY, width: 1.6 }) +
        circle(ox + center.x, oy + center.y, 20, { fill: SOFT, width: 1.5 }) +
        `<g class="asset-static">${line(`M${X(center.x)} ${Y(center.y)}H${X(center.x + horn)}`, INK, 2)}${circle(ox + center.x + horn, oy + center.y, 3.2, { fill: INK, width: 0 })}</g>`;
      const pins =
        appPin(pinOf(part, 'VCC'), ox, oy, { to: [24, 18], label: ['VCC', 4, 14, 'start'] }) +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [24, 45], label: ['GND', 4, 41, 'start'] }) +
        appPin(pinOf(part, 'SIG'), ox, oy, { to: [24, 72], label: ['SIG', 4, 68, 'start'] });
      return appLargeSvg(SPECS['servo-sg90'], part, body, pins);
    },
  },
  'seven-segment-4digit': {
    type: 'SEVENSEG4',
    slug: 'seven-segment-4digit',
    dir: 'displays',
    model: '7-SEG-4',
    name: '四位七段数码管',
    pkg: '共阴 · 4 位',
    category: '显示器件',
    kind: 'seven4',
    sub: '4-DIGIT',
    ref: 'DS1',
    subtitle: '4-DIGIT MULTIPLEXED DISPLAY',
    symbolType: 'module',
    large: (part) => {
      const { ox, oy } = local(part);
      const left = part.pins.filter((pin) => pin.dir === 'left');
      const right = part.pins.filter((pin) => pin.dir === 'right');
      const segments = [0, 1, 2, 3]
        .map((digit) => {
          const x = ox + SEVENSEG4_LAYOUT.windowX(digit) + SEVENSEG4_LAYOUT.offsetX;
          const y = oy + SEVENSEG4_LAYOUT.windowY + SEVENSEG4_LAYOUT.offsetY;
          const paths = Object.values(SEGMENT_PATHS)
            .map((d) => `<path d="${d}" fill="${SEG_OFF}" stroke="none" opacity="0.4"/>`)
            .join('');
          return `<g transform="translate(${num(x)} ${num(y)}) scale(${SEVENSEG4_LAYOUT.scale})">${paths}</g>`;
        })
        .join('') +
        [0, 1, 2, 3]
          .map((digit) => {
            const { dx, dy, r } = SEVENSEG4_LAYOUT.dp;
            return `<circle cx="${num(ox + SEVENSEG4_LAYOUT.windowX(digit) + dx)}" cy="${num(oy + SEVENSEG4_LAYOUT.windowY + dy)}" r="${r}" fill="${SEG_OFF}" stroke="none" opacity="0.4"/>`;
          })
          .join('');
      const windows = [0, 1, 2, 3]
        .map((digit) =>
          rect(ox + SEVENSEG4_LAYOUT.windowX(digit), oy + SEVENSEG4_LAYOUT.windowY, SEVENSEG4_LAYOUT.windowWidth, SEVENSEG4_LAYOUT.windowHeight, {
            rx: 5,
            fill: SCREEN,
            stroke: 'none',
            width: 0,
          }),
        )
        .join('');
      const body = rect(ox + 20, oy + 6, 206, 144, { rx: 10, fill: BODY, width: 1.6 }) + windows + segments;
      const pins =
        left.map((pin) => appPin(pin, ox, oy, { to: [20, pin.y], label: [pin.name, 4, pin.y - 4, 'start'] })).join('') +
        right.map((pin) => appPin(pin, ox, oy, { to: [226, pin.y], label: [pin.name, 242, pin.y - 4, 'end'] })).join('');
      return appLargeSvg(SPECS['seven-segment-4digit'], part, body, pins);
    },
  },
  transformer: {
    type: 'TRANSFORMER',
    slug: 'transformer',
    dir: 'power',
    model: 'Transformer',
    name: '低频变压器',
    pkg: 'E-I 铁芯',
    category: '电源器件',
    kind: 'transformer',
    sub: 'XFMR',
    ref: 'T1',
    subtitle: 'DUAL-WINDING ISOLATION TRANSFORMER',
    symbolType: 'module',
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const coil = (x: number, bulge: number): string =>
        `M${X(x)} ${Y(26)}C${X(x - bulge)} ${Y(29)} ${X(x - bulge)} ${Y(37)} ${X(x)} ${Y(40)}` +
        `C${X(x - bulge)} ${Y(43)} ${X(x - bulge)} ${Y(52)} ${X(x)} ${Y(55)}` +
        `C${X(x - bulge)} ${Y(58)} ${X(x - bulge)} ${Y(67)} ${X(x)} ${Y(70)}`;
      const body =
        line(coil(36, 12), INK, 1.8) + line(coil(88, -12), INK, 1.8) + line(`M${X(58)} ${Y(18)}V${Y(78)}M${X(66)} ${Y(18)}V${Y(78)}`, INK, 1.3);
      const pins =
        appPin(pinOf(part, 'P1'), ox, oy, { to: [36, 26], label: ['P1', 4, 22, 'start'] }) +
        appPin(pinOf(part, 'P2'), ox, oy, { to: [36, 70], label: ['P2', 4, 66, 'start'] }) +
        appPin(pinOf(part, 'S1'), ox, oy, { to: [88, 26], label: ['S1', 120, 22, 'end'] }) +
        appPin(pinOf(part, 'S2'), ox, oy, { to: [88, 70], label: ['S2', 120, 66, 'end'] });
      return appLargeSvg(SPECS.transformer, part, body, pins);
    },
  },
  'ideal-switch': {
    type: 'IDEAL_SWITCH',
    slug: 'ideal-switch',
    dir: 'inputs',
    model: 'Ideal Switch',
    name: '理想开关',
    pkg: '受控双向开关',
    category: '输入器件',
    kind: 'switch',
    sub: 'CTRL',
    ref: 'QS1',
    subtitle: 'CONTROLLED BIDIRECTIONAL SWITCH',
    symbolType: 'simple',
    small: () =>
      `<g id="symbol">${rect(18, 14, 60, 28, { rx: 4, fill: SOFT, width: 2 })}${circle(30, 28, 2.6, { fill: INK, width: 0 })}${circle(66, 28, 2.6, { fill: INK, width: 0 })}${line('M30 28L60 18', INK, 2)}${line('M48 42V34', MUTED, 1.4, 'stroke-dasharray="2 2"')}${shape('M44 36L48 30L52 36Z', MUTED, MUTED, 0)}</g>` +
      `<g id="pins">${line('M4 28H18', INK, 2)}${line('M78 28H92', INK, 2)}${line('M48 42V56', INK, 2)}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const arm = SWITCH_ARM_LAYOUT.IDEAL_SWITCH;
      const body =
        circle(ox + arm.pivot.x, oy + arm.pivot.y, 3, { fill: BODY, width: 1.1 }) +
        circle(ox + arm.posA.x, oy + arm.posA.y, 3, { fill: BODY, width: 1.1 }) +
        `<g class="asset-static">${line(`M${X(arm.pivot.x)} ${Y(arm.pivot.y)}L${X(arm.posB.x)} ${Y(arm.posB.y)}`, INK, 2)}</g>` +
        line(`M${X(50)} ${Y(44)}V${Y(31)}`, MUTED, 1.1, 'stroke-dasharray="3 3"') +
        shape(`M${X(46)} ${Y(33)}L${X(50)} ${Y(26)}L${X(54)} ${Y(33)}Z`, MUTED, MUTED, 0);
      const pins =
        appPin(pinOf(part, 'A'), ox, oy, { to: [arm.pivot.x, arm.pivot.y], label: ['A', 4, 20, 'start'] }) +
        appPin(pinOf(part, 'B'), ox, oy, { to: [arm.posA.x, arm.posA.y], label: ['B', 96, 20, 'end'] }) +
        appPin(pinOf(part, 'CTRL'), ox, oy, { to: [50, 44], label: ['CTRL', 56, 62, 'start'] });
      return appLargeSvg(SPECS['ideal-switch'], part, body, pins);
    },
  },
  'signal-generator': {
    type: 'SIGNAL_SRC',
    slug: 'signal-generator',
    dir: 'instruments',
    model: 'Function Generator',
    name: '函数信号发生器',
    pkg: '正弦 / 方波 / 三角 / 脉冲',
    category: '仪器与信号',
    kind: 'generator',
    sub: 'GEN',
    ref: 'VG1',
    subtitle: 'FUNCTION GENERATOR',
    symbolType: 'simple',
    small: () =>
      `<g id="enclosure">${rect(20, 10, 56, 36, { rx: 4, fill: SOFT, width: 2 })}</g>` +
      `<g id="screen">${rect(25, 15, 28, 18, { rx: 2, fill: SCREEN, stroke: 'none', width: 0 })}<path d="M28 24q3 -7 6 0t6 0t6 0" fill="none" stroke="var(--eda-screen-ink,#93C5FD)" stroke-width="1.6"/></g>` +
      `<g id="controls">${circle(62, 20, 4, { fill: METAL, width: 1.2 })}${circle(62, 33, 3, { fill: METAL, width: 1.2 })}</g>` +
      `<g id="terminals">${line('M6 36H20', INK, 2)}${line('M76 36H90', INK, 2)}${circle(6, 36, 2, { fill: SOFT, width: 1.5 })}${circle(90, 36, 2, { fill: SOFT, width: 1.5 })}</g>` +
      `<g id="markings">${text(48, 55, 'GEN', 6, MUTED, 'middle', 600)}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const body =
        circle(ox + 48, oy + 31, 20, { fill: SOFT, width: 1.8 }) +
        line(`M${X(36)} ${Y(31)}q4 -9 8 0t8 0t8 0`, ACCENT, 1.4);
      const pins =
        appPin(pinOf(part, 'neg'), ox, oy, { to: [28, 31], label: ['−', 6, 27, 'start'] }) +
        appPin(pinOf(part, 'pos'), ox, oy, { to: [68, 31], label: ['+', 90, 27, 'end'] });
      return appLargeSvg(SPECS['signal-generator'], part, body, pins);
    },
  },
  'ac-source-3ph': {
    type: 'AC_3PH',
    slug: 'ac-source-3ph',
    dir: 'instruments',
    model: '3-Phase AC',
    name: '三相交流源',
    pkg: 'A / B / C · 120°',
    category: '仪器与信号',
    kind: 'ac3ph',
    sub: '3PH',
    ref: 'AC3',
    subtitle: 'THREE-PHASE SOURCE',
    symbolType: 'module',
    small: () =>
      `<g id="enclosure">${rect(20, 8, 56, 44, { rx: 5, fill: SOFT, width: 2 })}</g>` +
      `<g id="waveforms">${[18, 30, 42].map((y) => line(`M28 ${y}q4 -7 8 0t8 0t8 0t8 0`, ACCENT, 1.8)).join('')}</g>` +
      `<g id="terminals">${[16, 30, 44].map((y) => line(`M4 ${y}H20`, INK, 2)).join('')}${line('M76 30H92', INK, 2)}${[16, 30, 44].map((y) => circle(4, y, 2, { fill: SOFT, width: 1.5 })).join('')}${circle(92, 30, 2, { fill: SOFT, width: 1.5 })}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const body =
        rect(ox + 30, oy + 10, 60, 100, { rx: 10, fill: SOFT, width: 1.8 }) +
        [34, 60, 86].map((y) => line(`M${X(40)} ${Y(y)}q5 -10 10 0t10 0t10 0t10 0`, ACCENT, 1.4)).join('');
      const pins =
        appPin(pinOf(part, 'A'), ox, oy, { to: [30, 22], label: ['A', 4, 18, 'start'] }) +
        appPin(pinOf(part, 'B'), ox, oy, { to: [30, 60], label: ['B', 4, 56, 'start'] }) +
        appPin(pinOf(part, 'C'), ox, oy, { to: [30, 98], label: ['C', 4, 94, 'start'] }) +
        appPin(pinOf(part, 'N'), ox, oy, { to: [90, 60], label: ['N', 116, 56, 'end'] });
      return appLargeSvg(SPECS['ac-source-3ph'], part, body, pins);
    },
  },
  'lm317-to220': {
    type: 'LM317',
    slug: 'lm317-to220',
    dir: 'power',
    model: 'LM317',
    name: '可调线性稳压器',
    pkg: 'TO-220',
    category: '电源器件',
    kind: 'to220',
    sub: 'ADJ',
    ref: 'U1',
    subtitle: 'ADJ LDO',
    symbolType: 'module',
    small: () => to220Small('LM317', 'ADJ'),
    large: (part) => blockLargeSvg(SPECS['lm317-to220'], part),
  },
  'dip-switch-8p': {
    type: 'DIP_SWITCH',
    slug: 'dip-switch-8p',
    dir: 'inputs',
    model: 'DIP-8',
    name: '8 位 DIP 开关',
    pkg: '8 位 · 拨码',
    category: '输入器件',
    kind: 'dipswitch',
    sub: '8P',
    ref: 'SW1',
    subtitle: '8-POSITION DIP SWITCH',
    symbolType: 'module',
    small: () =>
      `<g id="package">${rect(8, 16, 80, 28, { rx: 3, fill: PACKAGE, width: 2 })}</g>` +
      `<g id="sliders">${Array.from({ length: 8 })
        .map(
          (_, i) =>
            `${rect(12 + i * 9.5, 20, 7, 20, { rx: 1.5, fill: SOFT, width: 1 })}<rect x="${num(13.5 + i * 9.5)}" y="${i % 2 ? 23 : 31}" width="4" height="6" rx="1" fill="${INK}" stroke="none"/>`,
        )
        .join('')}</g>` +
      `<g id="markings">${text(12, 53, '1', 5, MUTED, 'middle', 600)}${text(48, 53, 'ON', 5, MUTED, 'middle', 600)}${text(84, 53, '8', 5, MUTED, 'middle', 600)}</g>`,
    large: (part) => {
      const { ox, oy } = local(part);
      const outputs = part.pins.filter((pin) => pin.dir === 'left');
      const { slot, knob } = DIP_SWITCH_LAYOUT;
      const body =
        rect(ox + 20, oy + 5, 72, 110, { rx: 5, fill: BODY, width: 1.6 }) +
        outputs
          .map(
            (pin, index) =>
              rect(ox + slot.x, oy + pin.y - slot.height / 2, slot.width, slot.height, { rx: 2, fill: SOFT, width: 1.1 }) +
              text(ox + 30, oy + pin.y + 2, String(index + 1), 5.6, MUTED, 'end'),
          )
          .join('') +
        `<g class="asset-static">${outputs
          .map((pin) => rect(ox + knob.offX, oy + pin.y - knob.height / 2, knob.width, knob.height, { rx: 1.5, fill: MUTED, stroke: 'none', width: 0 }))
          .join('')}</g>`;
      const pins =
        outputs.map((pin) => appPin(pin, ox, oy, { to: [20, pin.y] })).join('') +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [92, 60], label: ['GND', 96, 56, 'start'] });
      return appLargeSvg(SPECS['dip-switch-8p'], part, body, pins);
    },
  },
  'bar-led-10': {
    type: 'BAR_LED',
    slug: 'bar-led-10',
    dir: 'displays',
    model: 'BAR-10',
    name: '10 段 LED 排',
    pkg: '10 段 · 共阴',
    category: '显示器件',
    kind: 'barled',
    sub: '10-SEG',
    ref: 'LED1',
    subtitle: '10-SEGMENT BAR GRAPH',
    symbolType: 'module',
    small: () =>
      `<g id="package">${rect(6, 19, 84, 22, { rx: 3, fill: PACKAGE, width: 2 })}</g>` +
      `<g id="cells">${Array.from({ length: 10 })
        .map(
          (_, i) =>
            `<rect x="${num(10 + i * 7.7)}" y="23" width="5.4" height="14" rx="1.2" fill="${i < 5 ? ACCENT : SEG_OFF}" stroke="none"/>`,
        )
        .join('')}</g>`,
    large: (part) => {
      const { ox, oy } = local(part);
      const inputs = part.pins.filter((pin) => pin.dir === 'left');
      const { cell } = BAR_LED_LAYOUT;
      const body =
        rect(ox + 18, oy + 4, 34, 182, { rx: 5, fill: BODY, width: 1.6 }) +
        inputs
          .map((pin) => rect(ox + cell.x, oy + pin.y - cell.height / 2, cell.width, cell.height, { rx: 3, fill: SOFT, width: 0.9 }))
          .join('');
      const pins =
        inputs.map((pin) => appPin(pin, ox, oy, { to: [18, pin.y] })).join('') +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [52, 95], label: ['GND', 56, 91, 'start'] });
      return appLargeSvg(SPECS['bar-led-10'], part, body, pins);
    },
  },
  'traffic-light': {
    type: 'TRAFFIC_LIGHT',
    slug: 'traffic-light',
    dir: 'displays',
    model: 'TL-3',
    name: '交通灯',
    pkg: '红 / 黄 / 绿',
    category: '显示器件',
    kind: 'trafficlight',
    sub: 'R/Y/G',
    ref: 'TL1',
    subtitle: 'R / Y / G SIGNAL',
    symbolType: 'module',
    small: () =>
      `<g id="housing">${rect(32, 3, 32, 54, { rx: 9, fill: PACKAGE, width: 2 })}</g>` +
      `<g id="lamps">${circle(48, 14, 7, { fill: 'var(--eda-led-red,#EF4444)', width: 1.2 })}${circle(48, 30, 7, { fill: 'var(--eda-led-amber,#F59E0B)', width: 1.2 })}${circle(48, 46, 7, { fill: 'var(--eda-led-green,#22C55E)', width: 1.2 })}</g>`,
    large: (part) => {
      const { ox, oy } = local(part);
      const { cx, r } = TRAFFIC_LIGHT_LAYOUT;
      const body =
        rect(ox + 16, oy + 6, 38, 128, { rx: 8, fill: BODY, width: 1.6 }) +
        TRAFFIC_LIGHT_LAYOUT.lamps
          .map((lamp) => circle(ox + cx, oy + pinOf(part, lamp.pin).y, r, { fill: SOFT, width: 1.1 }))
          .join('');
      const pins =
        appPin(pinOf(part, 'R'), ox, oy, { to: [16, 25], label: ['R', 4, 21, 'start'] }) +
        appPin(pinOf(part, 'Y'), ox, oy, { to: [16, 60], label: ['Y', 4, 56, 'start'] }) +
        appPin(pinOf(part, 'G'), ox, oy, { to: [16, 95], label: ['G', 4, 91, 'start'] }) +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [54, 70], label: ['GND', 57, 66, 'start'] });
      return appLargeSvg(SPECS['traffic-light'], part, body, pins);
    },
  },
  'tactile-button-nc': {
    type: 'BUTTON_NC',
    slug: 'tactile-button-nc',
    dir: 'inputs',
    model: '6×6 mm NC',
    name: '常闭轻触按键',
    pkg: '常闭 · 4 脚',
    category: '输入器件',
    kind: 'button',
    sub: 'NC',
    ref: 'SW1',
    subtitle: 'NORMALLY CLOSED',
    symbolType: 'simple',
    small: () =>
      `<g id="leads">${line('M27 20H17', INK, 2)}${line('M27 40H17', INK, 2)}${line('M69 20H79', INK, 2)}${line('M69 40H79', INK, 2)}</g>` +
      `<g id="package">${rect(27, 10, 42, 40, { rx: 5, fill: 'var(--eda-soft,#F1F5F9)', width: 2 })}${rect(32, 15, 32, 30, { rx: 3, fill: METAL, width: 1.2 })}${circle(48, 30, 11, { fill: PACKAGE, width: 1.8 })}${circle(48, 30, 6, { fill: 'var(--eda-button,#64748B)', stroke: 'none', width: 0 })}</g>` +
      `<g id="markings">${text(48, 58, 'NC', 6, MUTED, 'middle', 600)}</g>`,
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const arm = SWITCH_ARM_LAYOUT.BUTTON_NC;
      const body =
        circle(ox + arm.pivot.x, oy + arm.pivot.y, 3, { fill: BODY, width: 1.1 }) +
        circle(ox + arm.posA.x, oy + arm.posA.y, 3, { fill: BODY, width: 1.1 }) +
        `<g class="asset-static">${line(`M${X(arm.pivot.x)} ${Y(arm.pivot.y)}L${X(arm.posA.x)} ${Y(arm.posA.y)}`, INK, 2)}</g>`;
      const pins =
        appPin(pinOf(part, 'GND'), ox, oy, { to: [arm.pivot.x, arm.pivot.y] }) +
        appPin(pinOf(part, 'OUT'), ox, oy, { to: [arm.posA.x, arm.posA.y] });
      return appLargeSvg(SPECS['tactile-button-nc'], part, body, pins);
    },
  },
  'stepper-28byj48': {
    type: 'STEPPER_MOTOR',
    slug: 'stepper-28byj48',
    dir: 'actuators',
    model: '28BYJ-48',
    name: '五线步进电机',
    pkg: 'ULN2003',
    category: '执行与声学',
    kind: 'stepper',
    sub: 'STEP',
    ref: 'M1',
    subtitle: '4-PHASE STEPPER',
    symbolType: 'module',
    large: (part) => {
      const { ox, oy, X, Y } = local(part);
      const { center, needle } = STEPPER_LAYOUT;
      const radius = 36;
      const edgeX = (y: number) => center.x - Math.sqrt(radius ** 2 - (y - center.y) ** 2);
      const body =
        circle(ox + center.x, oy + center.y, radius, { fill: BODY, width: 1.8 }) +
        circle(ox + center.x, oy + center.y, 22, { width: 1.2 }) +
        `<g class="asset-static">${line(`M${X(center.x)} ${Y(center.y)}V${Y(center.y - needle)}`, INK, 1.8)}</g>`;
      const pins =
        part.pins
          .filter((pin) => pin.dir === 'left')
          .map((pin) => appPin(pin, ox, oy, { to: [edgeX(pin.y), pin.y], label: [pin.name, 4, pin.y - 4, 'start'] }))
          .join('') +
        appPin(pinOf(part, 'GND'), ox, oy, { to: [center.x + radius, 55], label: ['GND', 108, 51, 'end'] });
      return appLargeSvg(SPECS['stepper-28byj48'], part, body, pins);
    },
  },
};

/** 复用资产包既有资产的器件：仅登记类型 → slug，不生成新文件。 */
const REUSED: Array<{ type: string; slug: string }> = [
  { type: 'OPAMP', slug: 'lm358-dip8' },
  { type: 'REG_7805', slug: 'lm7805-to220' },
  { type: 'LDR', slug: 'photoresistor' },
  { type: 'DC_MOTOR', slug: 'dc-motor-130' },
  { type: 'MOTOR_DC', slug: 'dc-motor-130' },
];

// ---------- 写入资产与契约 ----------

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

interface ManifestLarge {
  source: string;
  model: string;
  name: string;
  file: string;
  viewBox: string;
  pin_count: number;
  symbol_type: string;
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  assets: ManifestAsset[];
  large_schematics: ManifestLarge[];
};

const write = (path: string, content: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
};

const specs = Object.values(SPECS);
let created = 0;
let rewritten = 0;

for (const spec of specs) {
  const part = partOf(spec.type);
  const large = spec.large(part);
  const largePath = resolve(assetsRoot, 'large-schematic', spec.dir, `${spec.slug}-schematic.svg`);
  const hadLarge = readdirSync(dirname(largePath)).includes(`${spec.slug}-schematic.svg`);
  write(largePath, large);
  if (hadLarge) rewritten += 1;
  else created += 1;

  if (spec.small) {
    write(resolve(assetsRoot, 'current', spec.dir, `${spec.slug}.svg`), smallSvg(spec, spec.small()));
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
        file: `assets/current/${spec.dir}/${spec.slug}.svg`,
      });
    }
  }

  const viewBox = /viewBox="([^"]+)"/.exec(large)?.[1] ?? '';
  const pinCount = (large.match(/data-pin="/g) ?? []).length;
  const entry: ManifestLarge = {
    source: spec.slug,
    model: spec.model,
    name: `${spec.name}大符号`,
    file: `assets/large-schematic/${spec.dir}/${spec.slug}-schematic.svg`,
    viewBox,
    pin_count: pinCount,
    symbol_type: spec.symbolType,
  };
  const index = manifest.large_schematics.findIndex((item) => item.source === spec.slug);
  if (index >= 0) manifest.large_schematics[index] = entry;
  else manifest.large_schematics.push(entry);
}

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
validation.large_schematic_symbols = manifest.large_schematics.length;
validation.large_schematic_pins = manifest.large_schematics.reduce((total, item) => total + item.pin_count, 0);
validation.svg_files_validated = countSvg(assetsRoot);
// 保持文件原有的换行风格与结尾换行，避免整文件 diff。
const eol = validationRaw.includes('\r\n') ? '\r\n' : '\n';
writeFileSync(
  validationPath,
  JSON.stringify(validation, null, 2).replace(/\n/g, eol) + (validationRaw.endsWith('\n') ? eol : ''),
  'utf8',
);

console.log(
  JSON.stringify(
    {
      newLarge: created,
      rewrittenLarge: rewritten,
      newSmall: specs.filter((spec) => spec.small).length,
      manifestAssets: manifest.assets.length,
      largeSchematics: manifest.large_schematics.length,
      reused: REUSED,
    },
    null,
    2,
  ),
);
