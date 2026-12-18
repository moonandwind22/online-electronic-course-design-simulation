/**
 * 器件封装 SVG 资产索引。
 *
 * 小封装：`eda-component-svg-pack/assets/current`、`assets/extended` 的 96×60 缩略图，
 * 用于器件库预览；缺少小封装的芯片已在 current/chips 下按既有样式补齐。
 * 大封装：`assets/large-schematic`，用于画布外观；新增器件的大封装按 `PartDef` 引脚坐标绘制，
 * 由 [gen-package-assets.mts](file:///workspace/scripts/gen-package-assets.mts) 生成；
 * 芯片画布外观使用 `assets/simulation` 的编辑器仿真符号。
 */

type SvgModuleMap = Record<string, string>;

const smallModules = import.meta.glob(
  ['/eda-component-svg-pack/assets/current/**/*.svg', '/eda-component-svg-pack/assets/extended/**/*.svg'],
  { query: '?raw', import: 'default', eager: true },
) as SvgModuleMap;

const fileSlug = (filePath: string) =>
  filePath
    .slice(filePath.lastIndexOf('/') + 1)
    .replace(/\.svg$/, '');

const smallBySlug = new Map<string, string>();
for (const [filePath, markup] of Object.entries(smallModules)) {
  const slug = fileSlug(filePath);
  if (slug.endsWith('-schematic')) continue;
  smallBySlug.set(slug, markup);
}

// —— 大封装：画布使用的大符号 ——
import largeLed from '../../eda-component-svg-pack/assets/large-schematic/displays/led-5mm-red-schematic.svg?raw';
import largeRocker from '../../eda-component-svg-pack/assets/large-schematic/inputs/spst-rocker-schematic.svg?raw';
import largeResistor from '../../eda-component-svg-pack/assets/large-schematic/passives/resistor-axial-schematic.svg?raw';
import largeCapacitor from '../../eda-component-svg-pack/assets/large-schematic/passives/capacitor-ceramic-schematic.svg?raw';
import largeInductor from '../../eda-component-svg-pack/assets/large-schematic/passives/inductor-shielded-schematic.svg?raw';
import largeDiode from '../../eda-component-svg-pack/assets/large-schematic/semiconductors/1n4148-axial-schematic.svg?raw';
import largeElectrolytic from '../../eda-component-svg-pack/assets/large-schematic/passives/electrolytic-capacitor-schematic.svg?raw';
import largePotentiometer from '../../eda-component-svg-pack/assets/large-schematic/passives/potentiometer-schematic.svg?raw';
import largeNpn from '../../eda-component-svg-pack/assets/large-schematic/semiconductors/npn-to92-schematic.svg?raw';
import largePnp from '../../eda-component-svg-pack/assets/large-schematic/semiconductors/pnp-to92-schematic.svg?raw';
import largeZener from '../../eda-component-svg-pack/assets/large-schematic/semiconductors/zener-axial-schematic.svg?raw';
import largeBattery from '../../eda-component-svg-pack/assets/large-schematic/power/battery-dc-schematic.svg?raw';
import largeSignalGenerator from '../../eda-component-svg-pack/assets/large-schematic/instruments/signal-generator-schematic.svg?raw';
import largeAc3ph from '../../eda-component-svg-pack/assets/large-schematic/instruments/ac-source-3ph-schematic.svg?raw';
import largeRelay from '../../eda-component-svg-pack/assets/large-schematic/actuators/relay-srd05-schematic.svg?raw';
import largeRelayModule from '../../eda-component-svg-pack/assets/large-schematic/actuators/relay-module-schematic.svg?raw';
import largeServo from '../../eda-component-svg-pack/assets/large-schematic/actuators/servo-sg90-schematic.svg?raw';
import largeStepper from '../../eda-component-svg-pack/assets/large-schematic/actuators/stepper-28byj48-schematic.svg?raw';
import largeMotor from '../../eda-component-svg-pack/assets/large-schematic/actuators/dc-motor-130-schematic.svg?raw';
import largeSwitchSpdt from '../../eda-component-svg-pack/assets/large-schematic/inputs/switch-spdt-schematic.svg?raw';
import largeDipSwitch from '../../eda-component-svg-pack/assets/large-schematic/inputs/dip-switch-8p-schematic.svg?raw';
import largeIdealSwitch from '../../eda-component-svg-pack/assets/large-schematic/inputs/ideal-switch-schematic.svg?raw';
import largeButtonNc from '../../eda-component-svg-pack/assets/large-schematic/inputs/tactile-button-nc-schematic.svg?raw';
import largeFuse from '../../eda-component-svg-pack/assets/large-schematic/passives/fuse-axial-schematic.svg?raw';
import largeThermistor from '../../eda-component-svg-pack/assets/large-schematic/passives/thermistor-ntc-schematic.svg?raw';
import largePhotoresistor from '../../eda-component-svg-pack/assets/large-schematic/sensors/photoresistor-schematic.svg?raw';
import largeLamp from '../../eda-component-svg-pack/assets/large-schematic/displays/lamp-incandescent-schematic.svg?raw';
import largeBarLed from '../../eda-component-svg-pack/assets/large-schematic/displays/bar-led-10-schematic.svg?raw';
import largeTrafficLight from '../../eda-component-svg-pack/assets/large-schematic/displays/traffic-light-schematic.svg?raw';
import largeSevenSeg4 from '../../eda-component-svg-pack/assets/large-schematic/displays/seven-segment-4digit-schematic.svg?raw';
import largeTransformer from '../../eda-component-svg-pack/assets/large-schematic/power/transformer-schematic.svg?raw';

export interface SvgPinAnchor {
  side: 'left' | 'right' | 'up' | 'down';
  x: number;
  y: number;
}

interface SvgAssetMeta {
  canvasLarge: string;
  largeWidth: number;
  largeHeight: number;
  largePins: SvgPinAnchor[];
}

/** 去掉资产包内的位号、型号与说明小字；画布只保留图形和元件自身的位号。 */
function stripMarkings(markup: string): string {
  const start = markup.indexOf('<g id="reference-and-markings"');
  if (start < 0) return markup;
  const end = markup.indexOf('<g id="pins"', start);
  if (end < 0) return markup;
  return markup.slice(0, start) + markup.slice(end);
}

function parseLargeSvg(markup: string): Omit<SvgAssetMeta, 'canvasLarge'> {
  const viewBox = /viewBox="([^"]+)"/.exec(markup)?.[1].trim().split(/[\s,]+/).map(Number) ?? [];
  const largeWidth = viewBox[2] ?? 0;
  const largeHeight = viewBox[3] ?? 0;
  const largePins: SvgPinAnchor[] = [];
  const groupRe = /<g id="((?:pin-[^"]+|port-(?:left|right)-[^"]+))"([^>]*)>([\s\S]*?)<\/g>/g;
  let match: RegExpExecArray | null;
  while ((match = groupRe.exec(markup))) {
    const [, id, attrs, body] = match;
    const circle = /<circle\s+cx="([\d.]+)"\s+cy="([\d.]+)"/.exec(body);
    if (!circle) continue;
    const x = Number(circle[1]);
    const y = Number(circle[2]);
    const declared = /data-side="(left|right|up|down)"/.exec(attrs)?.[1] as SvgPinAnchor['side'] | undefined;
    const side = declared ?? (id.includes('left') ? 'left' : id.includes('right') ? 'right' : x < largeWidth / 2 ? 'left' : 'right');
    largePins.push({ side, x, y });
  }
  return { largeWidth, largeHeight, largePins };
}

function largeAsset(large: string): { large: string } & SvgAssetMeta {
  return { large, ...parseLargeSvg(large), canvasLarge: stripMarkings(large) };
}

const LARGE_ASSETS: Record<string, { large: string } & SvgAssetMeta> = {
  'led-5mm-red': largeAsset(largeLed),
  'spst-rocker': largeAsset(largeRocker),
  'resistor-axial': largeAsset(largeResistor),
  'capacitor-ceramic': largeAsset(largeCapacitor),
  'inductor-shielded': largeAsset(largeInductor),
  '1n4148-axial': largeAsset(largeDiode),
  'electrolytic-capacitor': largeAsset(largeElectrolytic),
  potentiometer: largeAsset(largePotentiometer),
  'npn-to92': largeAsset(largeNpn),
  'pnp-to92': largeAsset(largePnp),
  'zener-axial': largeAsset(largeZener),
  'battery-dc': largeAsset(largeBattery),
  'signal-generator': largeAsset(largeSignalGenerator),
  'ac-source-3ph': largeAsset(largeAc3ph),
  'relay-srd05': largeAsset(largeRelay),
  'relay-module': largeAsset(largeRelayModule),
  'servo-sg90': largeAsset(largeServo),
  'stepper-28byj48': largeAsset(largeStepper),
  'dc-motor-130': largeAsset(largeMotor),
  'switch-spdt': largeAsset(largeSwitchSpdt),
  'dip-switch-8p': largeAsset(largeDipSwitch),
  'ideal-switch': largeAsset(largeIdealSwitch),
  'tactile-button-nc': largeAsset(largeButtonNc),
  'fuse-axial': largeAsset(largeFuse),
  'thermistor-ntc': largeAsset(largeThermistor),
  photoresistor: largeAsset(largePhotoresistor),
  'lamp-incandescent': largeAsset(largeLamp),
  'bar-led-10': largeAsset(largeBarLed),
  'traffic-light': largeAsset(largeTrafficLight),
  'seven-segment-4digit': largeAsset(largeSevenSeg4),
  transformer: largeAsset(largeTransformer),
};

/** 应用器件类型 → 资产包 slug，slug 与 `eda-component-svg-pack/manifest.json` 一致。 */
const PART_ASSET_SLUG: Record<string, string> = {
  // 数字芯片：封装缩略图
  '74HC00': '74hc00-dip14',
  '74HC02': '74hc02-dip14',
  '74HC08': '74hc08-dip14',
  '74HC14': '74hc14-dip14',
  '74HC32': '74hc32-dip14',
  '74HC595': '74hc595-dip16',
  '74HC86': '74hc86-dip14',
  '74LS00': '74ls00-dip14',
  '74LS02': '74ls02-dip14',
  '74LS03': '74ls03-dip14',
  '74LS04': '74ls04-dip14',
  '74LS05': '74ls05-dip14',
  '74LS06': '74ls06-dip14',
  '74LS07': '74ls07-dip14',
  '74LS08': '74ls08-dip14',
  '74LS09': '74ls09-dip14',
  '74LS10': '74ls10-dip14',
  '74LS11': '74ls11-dip14',
  '74LS125': '74ls125-dip14',
  '74LS126': '74ls126-dip14',
  '74LS132': '74ls132-dip14',
  '74LS136': '74ls136-dip14',
  '74LS112': '74ls112-dip16',
  '74LS138': '74ls138-dip16',
  '74LS139': '74ls139-dip16',
  '74LS148': '74ls148-dip16',
  '74LS151': '74ls151-dip16',
  '74LS160': '74ls160-dip16',
  '74LS161': '74ls161-dip16',
  '74LS162': '74ls162-dip16',
  '74LS163': '74ls163-dip16',
  '74LS164': '74ls164-dip14',
  '74LS165': '74ls165-dip16',
  '74LS175': '74ls175-dip16',
  '74LS20': '74ls20-dip14',
  '74LS21': '74ls21-dip14',
  '74LS240': '74ls240-dip20',
  '74LS241': '74ls241-dip20',
  '74LS244': '74ls244-dip20',
  '74LS245': '74ls245-dip20',
  '74LS266': '74ls266-dip14',
  '74LS273': '74ls273-dip20',
  '74LS28': '74ls28-dip14',
  '74LS283': '74ls283-dip16',
  '74LS30': '74ls30-dip14',
  '74LS32': '74ls32-dip14',
  '74LS33': '74ls33-dip14',
  '74LS37': '74ls37-dip14',
  '74LS373': '74ls373-dip20',
  '74LS374': '74ls374-dip20',
  '74LS38': '74ls38-dip14',
  '74LS393': '74ls393-dip14',
  '74LS47': '74ls47-dip16',
  '74LS48': '74ls48-dip16',
  '74LS74': '74ls74-dip14',
  '74LS85': '74ls85-dip16',
  '74LS86': '74ls86-dip14',
  'CD4017': 'cd4017-dip16',
  'NE555': 'ne555-dip8',
  // 简易逻辑门
  AND2: 'and2',
  OR2: 'or2',
  NOT: 'not',
  NAND2: 'nand2',
  XOR2: 'xor2',
  XNOR2: 'xnor2',
  // 基础与显示器件
  SEVENSEG: 'seven-segment-1digit',
  SEVENSEG4: 'seven-segment-4digit',
  LED: 'led-5mm-red',
  BAR_LED: 'bar-led-10',
  TRAFFIC_LIGHT: 'traffic-light',
  LAMP: 'lamp-incandescent',
  BUTTON: 'tactile-button-6mm',
  BUTTON_NC: 'tactile-button-nc',
  LOGIC_SWITCH: 'spst-rocker',
  SWITCH: 'spst-rocker',
  SWITCH_SPDT: 'switch-spdt',
  IDEAL_SWITCH: 'ideal-switch',
  DIP_SWITCH: 'dip-switch-8p',
  BUZZER: 'active-buzzer',
  PASSIVE_BUZZER: 'active-buzzer',
  RESISTOR: 'resistor-axial',
  CAPACITOR: 'capacitor-ceramic',
  ELECTROLYTIC: 'electrolytic-capacitor',
  POTENTIOMETER: 'potentiometer',
  INDUCTOR: 'inductor-shielded',
  DIODE: '1n4148-axial',
  ZENER: 'zener-axial',
  FUSE: 'fuse-axial',
  THERMISTOR: 'thermistor-ntc',
  LDR: 'photoresistor',
  // 模拟与功率器件
  NPN: 'npn-to92',
  PNP: 'pnp-to92',
  OPAMP: 'lm358-dip8',
  COMPARATOR: 'lm393-dip8',
  REG_7805: 'lm7805-to220',
  LM317: 'lm317-to220',
  BRIDGE: 'bridge-rectifier',
  BATTERY: 'battery-dc',
  RELAY: 'relay-srd05',
  RELAY_DIGITAL: 'relay-module',
  DC_MOTOR: 'dc-motor-130',
  MOTOR_DC: 'dc-motor-130',
  STEPPER_MOTOR: 'stepper-28byj48',
  SERVO: 'servo-sg90',
  TRANSFORMER: 'transformer',
  // 电源符号与电力电子器件
  VCC: 'vcc-symbol',
  GND: 'gnd-symbol',
  VSRC: 'dc-source',
  PROBE: 'probe-logic',
  NMOS_POWER: 'nmos-power-to220',
  PMOS_POWER: 'pmos-power-to220',
  IGBT: 'igbt-to247',
  SCR: 'scr-to220',
  FAST_DIODE: 'fast-diode-to220',
  PWM_SRC: 'pwm-source',
  AC_SRC: 'ac-source',
  POWER_LOAD: 'rl-load',
  RC_SNUBBER: 'rc-snubber',
  GATE_RES: 'gate-resistor',
  // 显示与交互模块
  LCD1602: 'lcd1602',
  MATRIX_KEYPAD: 'keypad-4x4',
  // 信号源与单片机
  CLOCK: 'clock-source-square',
  SIGNAL_SRC: 'signal-generator',
  AC_3PH: 'ac-source-3ph',
  MCU51: 'stc89c52rc-dip40',
  STM32: 'blue-pill-stm32',
};

export interface PartSvgAssets {
  slug: string;
  small: string;
  large?: string;
  canvasLarge?: string;
  largeWidth?: number;
  largeHeight?: number;
  largePins?: SvgPinAnchor[];
}

export function partSvgAssets(type: string): PartSvgAssets | undefined {
  const slug = PART_ASSET_SLUG[type];
  const small = slug ? smallBySlug.get(slug) : undefined;
  if (!slug || !small) return undefined;
  const large = LARGE_ASSETS[slug];
  return large ? { slug, small, ...large } : { slug, small };
}
