import type { CircuitDoc, Component, Domain, Point } from '../model/types';
import type { PinDir } from '../parts/types';
import { comp, createDoc, type LinkSpec } from './helpers';
import { pinWorld } from '../lib/geometry';
import { getPart } from '../parts/registry';
import { BLINK51_HEX, BLINK51_SIZE, BLINK_STM32_HEX, BLINK_STM32_SIZE } from './firmware';

export function buildDigitalExample(): CircuitDoc {
  return createDoc(
    'demo-digital',
    'digital',
    '74LS161 十进制计数器',
    '74LS161 同步计数，74LS47 译码，NAND 反馈实现 0–9 循环。运行后数码管每秒递增一次。',
    [
      comp('CLK1', 'CLOCK', 100, 300, 'CLK1', { freq: 1 }),
      comp('U1', '74LS161', 300, 160, 'U1'),
      comp('U2', '74LS47', 620, 160, 'U2'),
      comp('DS1', 'SEVENSEG', 920, 140, 'DS1', { common: 'anode' }),
      comp('Q1', 'NAND2', 330, 470, 'Q1'),
      comp('PWR1', 'VCC', 958, 380, 'VCC'),
      comp('PWR2', 'GND', 128, 390, 'GND'),
    ],
    [
      { from: ['CLK1', 'OUT'], to: ['U1', 'CLK'], lane: 240, netLabel: 'CLK' },
      { from: ['U1', 'QA'], to: ['U2', 'A'], lane: 540, netLabel: 'BCD_A' },
      { from: ['U1', 'QB'], to: ['U2', 'B'], lane: 560, netLabel: 'BCD_B' },
      { from: ['U1', 'QC'], to: ['U2', 'C'], lane: 580, netLabel: 'BCD_C' },
      { from: ['U1', 'QD'], to: ['U2', 'D'], lane: 600, netLabel: 'BCD_D' },
      { from: ['U2', 'a'], to: ['DS1', 'a'], lane: 800 },
      { from: ['U2', 'b'], to: ['DS1', 'b'], lane: 812 },
      { from: ['U2', 'c'], to: ['DS1', 'c'], lane: 824 },
      { from: ['U2', 'd'], to: ['DS1', 'd'], lane: 836 },
      { from: ['U2', 'e'], to: ['DS1', 'e'], lane: 848 },
      { from: ['U2', 'f'], to: ['DS1', 'f'], lane: 860 },
      { from: ['U2', 'g'], to: ['DS1', 'g'], lane: 872 },
      {
        from: ['Q1', 'Y'],
        to: ['U1', 'CLR'],
        points: [
          { x: 406, y: 498 },
          { x: 250, y: 498 },
          { x: 250, y: 170 },
          { x: 300, y: 170 },
          { x: 300, y: 200 },
        ],
        netLabel: 'CLR',
      },
      { from: ['U1', 'QB'], to: ['Q1', 'A'], lane: 500, netLabel: 'QA_QB' },
      { from: ['U1', 'QD'], to: ['Q1', 'B'], lane: 520, netLabel: 'QD_NAND' },
      {
        from: ['DS1', 'com'],
        to: ['PWR1', '1'],
        points: [
          { x: 980, y: 354 },
          { x: 980, y: 420 },
        ],
      },
      {
        from: ['CLK1', 'GND'],
        to: ['PWR2', '1'],
        points: [
          { x: 100, y: 332 },
          { x: 100, y: 390 },
          { x: 150, y: 390 },
        ],
      },
    ],
    { x: 30, y: 30, zoom: 0.82 },
  );
}

const DIR_OFFSET: Record<PinDir, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

/** 从引脚引出一小段带网络标签的悬空线；同名标签在网表中合并成同一个网络。 */
function stub(target: Component, pinId: string, netLabel: string, length = 34): LinkSpec {
  const part = getPart(target.type);
  const world = part ? pinWorld(target, part, pinId) : null;
  const from = world ?? { x: target.x, y: target.y, dir: 'right' as PinDir };
  const dir = DIR_OFFSET[from.dir];
  return {
    from: [target.id, pinId],
    toPoint: { x: from.x + dir.x * length, y: from.y + dir.y * length },
    netLabel,
  };
}

/**
 * 555 八音琴：NE555 无稳态多谐振荡器产生 4.8 kHz 主音，
 * 74LS393 级联分频得到 8 个八度音高，8 个按键经两片 74LS125 三态门选通到无源蜂鸣器。
 * 按住某个按键发声，松开静音；一次按一个键。
 */
export function buildDigitalMusicBoxExample(): CircuitDoc {
  const pwr1 = comp('PWR1', 'VCC', 40, 34, 'VCC');
  const pwr2 = comp('PWR2', 'VCC', 40, 170, 'VCC');
  const gnd1 = comp('GND1', 'GND', 40, 470, 'GND');
  const gnd2 = comp('GND2', 'GND', 712, 260, 'GND');
  const gnd3 = comp('GND3', 'GND', 450, 40, 'GND');

  const u1 = comp('U1', 'NE555', 120, 120, 'U1');
  const r1 = comp('R1', 'RESISTOR', 320, 60, 'R1', { resistance: 1000 });
  const r2 = comp('R2', 'RESISTOR', 320, 120, 'R2', { resistance: 1000 });
  const c1 = comp('C1', 'CAPACITOR', 320, 270, 'C1', { capacitance: 0.1 });

  const u2 = comp('U2', '74LS393', 520, 90, 'U2');
  const u3 = comp('U3', '74LS125', 800, 60, 'U3');
  const u4 = comp('U4', '74LS125', 800, 300, 'U4');
  const bz1 = comp('BZ1', 'PASSIVE_BUZZER', 1080, 300, 'BZ1');
  const keys = Array.from({ length: 8 }, (_, i) =>
    comp(`K${i + 1}`, 'BUTTON', 620, 340 + i * 44, `K${i + 1}`),
  );

  const links: LinkSpec[] = [
    // 555 无稳态：VCC—R1—DIS—R2—THR/TRIG—C1—GND，f ≈ 1.44/((R1+2R2)C) ≈ 4.8 kHz
    { from: ['R1', '1'], to: ['PWR1', '1'], netLabel: 'VCC' },
    { from: ['R1', '2'], to: ['U1', 'DIS'], points: [{ x: 404, y: 74 }, { x: 430, y: 74 }, { x: 430, y: 184 }, { x: 270, y: 184 }] },
    { from: ['R2', '1'], to: ['U1', 'DIS'], points: [{ x: 320, y: 134 }, { x: 298, y: 134 }, { x: 298, y: 184 }, { x: 270, y: 184 }] },
    { from: ['R2', '2'], to: ['U1', 'THR'], points: [{ x: 404, y: 134 }, { x: 446, y: 134 }, { x: 446, y: 208 }, { x: 270, y: 208 }] },
    { from: ['U1', 'TRIG'], to: ['U1', 'THR'], points: [{ x: 120, y: 184 }, { x: 96, y: 184 }, { x: 96, y: 262 }, { x: 300, y: 262 }, { x: 300, y: 208 }, { x: 270, y: 208 }] },
    { from: ['C1', '1'], to: ['U1', 'THR'], points: [{ x: 320, y: 290 }, { x: 300, y: 290 }, { x: 300, y: 208 }, { x: 270, y: 208 }] },
    { from: ['C1', '2'], to: ['GND1', '1'], points: [{ x: 404, y: 290 }, { x: 470, y: 290 }, { x: 470, y: 470 }, { x: 62, y: 470 }] },
    { from: ['U1', 'RESET'], to: ['PWR2', '1'], points: [{ x: 120, y: 232 }, { x: 90, y: 232 }, { x: 90, y: 210 }, { x: 62, y: 210 }] },
    // 分频器清零
    { from: ['U2', '1CLR'], to: ['GND3', '1'], points: [{ x: 520, y: 154 }, { x: 496, y: 154 }, { x: 496, y: 40 }, { x: 472, y: 40 }] },
    { from: ['U2', '2CLR'], to: ['GND2', '1'], points: [{ x: 670, y: 178 }, { x: 692, y: 178 }, { x: 692, y: 260 }, { x: 734, y: 260 }] },

    // 主时钟：555 OUT → 393 1CLK，同时作为最高音（K1）的输入
    stub(u1, 'OUT', 'CLK_MAIN'),
    stub(u2, '1CLK', 'CLK_MAIN'),
    stub(u3, '1A', 'CLK_MAIN'),
    // 分频抽头：1QD 同时作为 U4 的 K5 音源与第二级时钟
    stub(u2, '1QA', 'TAP_2'),
    stub(u2, '1QB', 'TAP_3'),
    stub(u2, '1QC', 'TAP_4'),
    stub(u2, '1QD', 'TAP_5'),
    stub(u2, '2CLK', 'TAP_5'),
    stub(u2, '2QA', 'TAP_6'),
    stub(u2, '2QB', 'TAP_7'),
    stub(u2, '2QC', 'TAP_8'),
    stub(u3, '4A', 'TAP_2'),
    stub(u3, '2A', 'TAP_3'),
    stub(u3, '3A', 'TAP_4'),
    stub(u4, '1A', 'TAP_5'),
    stub(u4, '4A', 'TAP_6'),
    stub(u4, '2A', 'TAP_7'),
    stub(u4, '3A', 'TAP_8'),

    // 八路按键 → 三态使能（低有效）
    stub(keys[0], 'OUT', 'KEY1'),
    stub(keys[1], 'OUT', 'KEY2'),
    stub(keys[2], 'OUT', 'KEY3'),
    stub(keys[3], 'OUT', 'KEY4'),
    stub(keys[4], 'OUT', 'KEY5'),
    stub(keys[5], 'OUT', 'KEY6'),
    stub(keys[6], 'OUT', 'KEY7'),
    stub(keys[7], 'OUT', 'KEY8'),
    stub(u3, '1OE', 'KEY1'),
    stub(u3, '4OE', 'KEY2'),
    stub(u3, '2OE', 'KEY3'),
    stub(u3, '3OE', 'KEY4'),
    stub(u4, '1OE', 'KEY5'),
    stub(u4, '4OE', 'KEY6'),
    stub(u4, '2OE', 'KEY7'),
    stub(u4, '3OE', 'KEY8'),

    // 八路三态输出并接成 TONE，驱动无源蜂鸣器
    stub(u3, '1Y', 'TONE'),
    stub(u3, '2Y', 'TONE'),
    stub(u3, '3Y', 'TONE'),
    stub(u3, '4Y', 'TONE'),
    stub(u4, '1Y', 'TONE'),
    stub(u4, '2Y', 'TONE'),
    stub(u4, '3Y', 'TONE'),
    stub(u4, '4Y', 'TONE'),
    stub(bz1, 'IN', 'TONE'),
  ];

  return createDoc(
    'demo-music-box',
    'digital',
    '555 八音琴',
    'NE555 多谐振荡器约 4.8 kHz 主音，74LS393 两级分频得到 8 个八度音（4.8 kHz → 37.5 Hz）。K1–K8 为八个按键，双击按键切换发声（再双击松开），经 74LS125 三态门选通到无源蜂鸣器，一次只按一个键。R1=R2=1kΩ，C1=0.1µF。',
    [pwr1, pwr2, gnd1, gnd2, gnd3, u1, r1, r2, c1, u2, u3, u4, bz1, ...keys],
    links,
    { x: 20, y: 20, zoom: 0.6 },
  );
}

export function buildAnalogExample(): CircuitDoc {  return createDoc(
    'demo-analog',
    'analog',
    'RC 低通阶跃响应',
    '12V 直流源经 1kΩ 电阻给 10µF 电容充电，示波器观察 1τ ≈ 10ms 的指数上升。',
    [
      comp('V1', 'VSRC', 180, 260, 'V1', { voltage: 12 }),
      comp('R1', 'RESISTOR', 360, 250, 'R1', { resistance: 1000 }),
      comp('C1', 'CAPACITOR', 540, 280, 'C1', { capacitance: 10 }),
      comp('GND1', 'GND', 158, 360, 'GND1'),
      comp('GND2', 'GND', 618, 380, 'GND2'),
    ],
    [
      { from: ['V1', 'pos'], to: ['R1', '1'], lane: 300, netLabel: 'VIN' },
      { from: ['R1', '2'], to: ['C1', '1'], lane: 460, netLabel: 'VOUT' },
      {
        from: ['C1', '2'],
        to: ['GND2', '1'],
        points: [
          { x: 624, y: 300 },
          { x: 640, y: 380 },
        ],
      },
      {
        from: ['V1', 'neg'],
        to: ['GND1', '1'],
        points: [
          { x: 180, y: 286 },
          { x: 180, y: 360 },
        ],
      },
    ],
    { x: 60, y: 40, zoom: 1 },
  );
}

export function buildPowerExample(): CircuitDoc {
  return createDoc(
    'demo-power',
    'power',
    'Buck 12V → 5V',
    '功率级主回路由开关、储能电感、滤波电容与负载构成，50% 占空比目标输出 5V。',
    [
      comp('V1', 'VSRC', 120, 300, 'V1', { voltage: 12 }),
      comp('SW1', 'SWITCH', 280, 300, 'SW1'),
      comp('L1', 'INDUCTOR', 460, 300, 'L1', { inductance: 220 }),
      comp('R1', 'RESISTOR', 660, 290, 'R1', { resistance: 10 }),
      comp('C1', 'CAPACITOR', 660, 360, 'C1', { capacitance: 470 }),
      comp('GND1', 'GND', 98, 370, 'GND1'),
      comp('GND2', 'GND', 718, 430, 'GND2'),
      comp('GND3', 'GND', 718, 480, 'GND3'),
    ],
    [
      { from: ['V1', 'pos'], to: ['SW1', '1'], lane: 240 },
      { from: ['SW1', '2'], to: ['L1', '1'], lane: 410 },
      { from: ['L1', '2'], to: ['R1', '1'], lane: 600, netLabel: 'SW' },
      { from: ['L1', '2'], to: ['C1', '1'], lane: 620, netLabel: 'VOUT' },
      {
        from: ['R1', '2'],
        to: ['GND2', '1'],
        points: [
          { x: 744, y: 304 },
          { x: 740, y: 430 },
        ],
      },
      {
        from: ['C1', '2'],
        to: ['GND3', '1'],
        points: [
          { x: 744, y: 380 },
          { x: 740, y: 480 },
        ],
      },
      {
        from: ['V1', 'neg'],
        to: ['GND1', '1'],
        points: [
          { x: 120, y: 326 },
          { x: 120, y: 370 },
        ],
      },
    ],
    { x: 40, y: 40, zoom: 0.95 },
  );
}

export function buildMcs51Example(): CircuitDoc {
  const doc = createDoc(
    'demo-mcs51',
    'mcs51',
    '51 单片机 P1.0 流水灯',
    'STC89C52RC 最小系统：P1.0 经 470Ω 限流电阻驱动 LED，烧录 blink51.hex 后观察流水灯。',
    [
      comp('MCU1', 'MCU51', 160, 140, 'MCU1'),
      comp('R1', 'RESISTOR', 520, 190, 'R1', { resistance: 470 }),
      comp('LED1', 'LED', 680, 190, 'LED1', { color: 'red' }),
      comp('GND1', 'GND', 728, 260, 'GND1'),
    ],
    [
      { from: ['MCU1', 'P1.0'], to: ['R1', '1'], lane: 360, netLabel: 'P1_0' },
      { from: ['R1', '2'], to: ['LED1', 'A'], lane: 640 },
      {
        from: ['LED1', 'K'],
        to: ['GND1', '1'],
        points: [
          { x: 760, y: 210 },
          { x: 750, y: 260 },
        ],
      },
    ],
    { x: 70, y: 30, zoom: 0.9 },
  );
  doc.firmware = { name: 'blink51.hex', hex: BLINK51_HEX, size: BLINK51_SIZE };
  return doc;
}

export function buildStm32Example(): CircuitDoc {
  const doc = createDoc(
    'demo-stm32',
    'stm32',
    'STM32 PC13 板载 LED',
    'STM32F103C8T6 Blue Pill：PC13 经 330Ω 电阻驱动 LED，USART1（PA9/PA10）用于串口输出。',
    [
      comp('MCU1', 'STM32', 160, 140, 'MCU1'),
      comp('R1', 'RESISTOR', 560, 414, 'R1', { resistance: 330 }),
      comp('LED1', 'LED', 700, 414, 'LED1', { color: 'green' }),
      comp('GND1', 'GND', 768, 484, 'GND1'),
    ],
    [
      { from: ['MCU1', 'PC13'], to: ['R1', '1'], lane: 520, netLabel: 'PC13' },
      { from: ['R1', '2'], to: ['LED1', 'A'], lane: 680 },
      {
        from: ['LED1', 'K'],
        to: ['GND1', '1'],
        points: [
          { x: 780, y: 434 },
          { x: 790, y: 484 },
        ],
      },
    ],
    { x: 70, y: 20, zoom: 0.9 },
  );
  doc.firmware = { name: 'blink_stm32.hex', hex: BLINK_STM32_HEX, size: BLINK_STM32_SIZE };
  return doc;
}

export interface ExampleEntry {
  id: string;
  domain: Domain;
  label: string;
  build: () => CircuitDoc;
}

/** 各仿真域可选的示例工程，第一个作为该域的默认工程。 */
export const EXAMPLES: ExampleEntry[] = [
  { id: 'demo-digital', domain: 'digital', label: '74LS161 十进制计数器', build: buildDigitalExample },
  { id: 'demo-music-box', domain: 'digital', label: '555 八音琴（八键八度）', build: buildDigitalMusicBoxExample },
  { id: 'demo-analog', domain: 'analog', label: 'RC 低通阶跃响应', build: buildAnalogExample },
  { id: 'demo-power', domain: 'power', label: 'Buck 12V → 5V', build: buildPowerExample },
  { id: 'demo-mcs51', domain: 'mcs51', label: '51 单片机 P1.0 流水灯', build: buildMcs51Example },
  { id: 'demo-stm32', domain: 'stm32', label: 'STM32 PC13 板载 LED', build: buildStm32Example },
];

export const examplesForDomain = (domain: Domain): ExampleEntry[] =>
  EXAMPLES.filter((entry) => entry.domain === domain);

export const findExample = (id: string): ExampleEntry | undefined =>
  EXAMPLES.find((entry) => entry.id === id);

export const EXAMPLE_BUILDERS: Record<Domain, () => CircuitDoc> = {
  digital: buildDigitalExample,
  analog: buildAnalogExample,
  power: buildPowerExample,
  mcs51: buildMcs51Example,
  stm32: buildStm32Example,
};

export function blankDoc(domain: Domain): CircuitDoc {
  const now = Date.now();
  return {
    id: `blank_${domain}_${now.toString(36)}`,
    name: '新建工程',
    domain,
    description: '空白工程',
    components: [],
    wires: [],
    viewport: { x: 60, y: 60, zoom: 1 },
    createdAt: now,
    updatedAt: now,
    firmware: null,
  };
}

export const EXAMPLE_TITLES: Record<Domain, string> = {
  digital: '74LS161 十进制计数器',
  analog: 'RC 低通阶跃响应',
  power: 'Buck 12V → 5V',
  mcs51: '51 单片机 P1.0 流水灯',
  stm32: 'STM32 PC13 板载 LED',
};
