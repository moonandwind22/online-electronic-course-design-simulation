import type { CircuitDoc, Component, Domain, Point } from '../model/types';
import type { PinDir } from '../parts/types';
import { comp, createDoc, type LinkSpec } from './helpers';
import { pinWorld } from '../lib/geometry';
import { getPart } from '../parts/registry';
import {
  BLINK51_HEX,
  BLINK51_SIZE,
  BLINK_STM32_HEX,
  BLINK_STM32_SIZE,
  KEYPAD_LCD51_HEX,
  KEYPAD_LCD51_SIZE,
  TIMER51_HEX,
  TIMER51_SIZE,
  UART51_HEX,
  UART51_SIZE,
  UART_STM32_HEX,
  UART_STM32_SIZE,
} from './firmware';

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
    'NE555 多谐振荡器约 4.8 kHz 主音，74LS393 两级分频得到 8 个八度音（4.8 kHz → 37.5 Hz）。K1–K8 为八个按键：运行后按键盘数字键 1–8 发声（也可双击按键切换），松开即静音，一次只发一个音。R1=R2=1kΩ，C1=0.1µF。',
    [pwr1, pwr2, gnd1, gnd2, gnd3, u1, r1, r2, c1, u2, u3, u4, bz1, ...keys],
    links,
    { x: 20, y: 20, zoom: 0.6 },
  );
}

export function buildDigitalGatesExample(): CircuitDoc {
  const sw1 = comp('SW1', 'LOGIC_SWITCH', 120, 180, 'SW1', {}, { state: { closed: false } });
  const sw2 = comp('SW2', 'LOGIC_SWITCH', 120, 280, 'SW2', {}, { state: { closed: false } });
  const u1 = comp('U1', '74LS00', 380, 200, 'U1');
  const r1 = comp('R1', 'RESISTOR', 640, 200, 'R1', { resistance: 330 });
  const led = comp('LED1', 'LED', 800, 200, 'LED1', { color: 'red' });
  const vcc = comp('VCC1', 'VCC', 620, 80, 'VCC1');
  const gnd = comp('GND1', 'GND', 900, 320, 'GND1');

  const links: LinkSpec[] = [
    stub(sw1, 'OUT', 'A'),
    stub(sw2, 'OUT', 'B'),
    stub(u1, '1A', 'A'),
    stub(u1, '1B', 'B'),
    stub(u1, '1Y', 'Y'),
    stub(u1, 'VCC', 'VCC'),
    stub(u1, 'GND', 'GND'),
    stub(vcc, '1', 'VCC'),
    stub(gnd, '1', 'GND'),
    stub(led, 'A', 'Y'),
    stub(led, 'K', 'LK'),
    stub(r1, '1', 'LK'),
    stub(r1, '2', 'GND'),
  ];

  const doc = createDoc(
    'demo-digital-gates',
    'digital',
    '74LS00 基本门电路',
    '两个逻辑开关接到 74LS00 的 1A/1B，输出 1Y 经 330Ω 限流电阻点亮 LED。运行后双击开关（或按键盘 1/2）观察与非门真值表：只有两个输入都为高时 LED 熄灭。',
    [sw1, sw2, u1, r1, led, vcc, gnd],
    links,
    { x: 60, y: 40, zoom: 0.9 },
  );
  return doc;
}

export function buildDigital138Example(): CircuitDoc {
  const a = comp('SWA', 'LOGIC_SWITCH', 100, 140, 'SWA', {}, { state: { closed: false } });
  const b = comp('SWB', 'LOGIC_SWITCH', 100, 240, 'SWB', {}, { state: { closed: false } });
  const c = comp('SWC', 'LOGIC_SWITCH', 100, 340, 'SWC', {}, { state: { closed: false } });
  const u1 = comp('U1', '74LS138', 360, 200, 'U1');
  const vcc = comp('VCC1', 'VCC', 300, 60, 'VCC1');
  const gnd = comp('GND1', 'GND', 300, 500, 'GND1');
  const components = [a, b, c, u1, vcc, gnd];
  const links: LinkSpec[] = [
    stub(a, 'OUT', 'A'),
    stub(b, 'OUT', 'B'),
    stub(c, 'OUT', 'C'),
    stub(u1, 'A', 'A'),
    stub(u1, 'B', 'B'),
    stub(u1, 'C', 'C'),
    stub(u1, 'G1', 'VCC'),
    stub(u1, 'G2A', 'GND'),
    stub(u1, 'G2B', 'GND'),
    stub(u1, 'VCC', 'VCC'),
    stub(u1, 'GND', 'GND'),
    stub(vcc, '1', 'VCC'),
    stub(gnd, '1', 'GND'),
  ];
  for (let i = 0; i < 8; i += 1) {
    const r = comp(`R${i + 1}`, 'RESISTOR', 620, 100 + i * 60, `R${i + 1}`, { resistance: 330 });
    const led = comp(`LED${i + 1}`, 'LED', 800, 100 + i * 60, `LED${i + 1}`, { color: i % 2 ? 'green' : 'red' });
    components.push(r, led);
    links.push(stub(u1, `Y${i}`, `Y${i}`));
    links.push(stub(r, '1', 'VCC'));
    links.push(stub(r, '2', `L${i}`));
    links.push(stub(led, 'A', `L${i}`));
    links.push(stub(led, 'K', `Y${i}`));
  }

  return createDoc(
    'demo-digital-138',
    'digital',
    '74LS138 译码器驱动 LED',
    '三个逻辑开关组成 3 位地址，74LS138 输出低有效的 Y0–Y7，分别经 330Ω 电阻点亮 8 只 LED。运行后切换地址，观察唯一被选中的输出把对应 LED 点亮。',
    components,
    links,
    { x: 40, y: 20, zoom: 0.75 },
  );
}

export function buildDigitalTrafficExample(): CircuitDoc {
  const clk = comp('CLK1', 'CLOCK', 100, 300, 'CLK1', { freq: 1 });
  const u1 = comp('U1', '74LS74', 300, 260, 'U1');
  const u2 = comp('U2', '74LS160', 500, 260, 'U2');
  const u3 = comp('U3', '74LS00', 500, 520, 'U3');
  const u4 = comp('U4', '74LS138', 760, 260, 'U4');
  const vcc = comp('VCC1', 'VCC', 280, 100, 'VCC1');
  const gnd = comp('GND1', 'GND', 940, 620, 'GND1');
  const components = [clk, u1, u2, u3, u4, vcc, gnd];
  const links: LinkSpec[] = [
    stub(clk, 'OUT', 'CLK'),
    stub(clk, 'GND', 'GND'),
    stub(u1, '1CLK', 'CLK'),
    stub(u1, '1D', 'NQ'),
    stub(u1, '1Q', 'DIV'),
    stub(u1, '1QN', 'NQ'),
    stub(u1, '1CLR', 'VCC'),
    stub(u1, '1PRE', 'VCC'),
    stub(u1, 'VCC', 'VCC'),
    stub(u1, 'GND', 'GND'),
    stub(u2, 'CLK', 'DIV'),
    stub(u2, 'CLR', 'CLR'),
    stub(u2, 'LOAD', 'VCC'),
    stub(u2, 'ENP', 'VCC'),
    stub(u2, 'ENT', 'VCC'),
    stub(u2, 'A', 'GND'),
    stub(u2, 'B', 'GND'),
    stub(u2, 'C', 'GND'),
    stub(u2, 'D', 'GND'),
    stub(u2, 'QA', 'QA'),
    stub(u2, 'QB', 'QB'),
    stub(u2, 'QC', 'QC'),
    stub(u2, 'VCC', 'VCC'),
    stub(u2, 'GND', 'GND'),
    stub(u3, '1A', 'QA'),
    stub(u3, '1B', 'QB'),
    stub(u3, '1Y', 'CLR'),
    stub(u3, 'VCC', 'VCC'),
    stub(u3, 'GND', 'GND'),
    stub(u4, 'A', 'QA'),
    stub(u4, 'B', 'QB'),
    stub(u4, 'C', 'QC'),
    stub(u4, 'G1', 'VCC'),
    stub(u4, 'G2A', 'GND'),
    stub(u4, 'G2B', 'GND'),
    stub(u4, 'Y0', 'R'),
    stub(u4, 'Y1', 'Y'),
    stub(u4, 'Y2', 'G'),
    stub(u4, 'VCC', 'VCC'),
    stub(u4, 'GND', 'GND'),
    stub(vcc, '1', 'VCC'),
    stub(gnd, '1', 'GND'),
  ];
  [
    ['R1', 'LR', 'R', 'red'],
    ['R2', 'LY', 'Y', 'amber'],
    ['R3', 'LG', 'G', 'green'],
  ].forEach(([rid, mid, yn, color], i) => {
    const r = comp(rid, 'RESISTOR', 980, 140 + i * 80, rid, { resistance: 330 });
    const led = comp(`LED${i + 1}`, 'LED', 1120, 140 + i * 80, `LED${i + 1}`, { color });
    components.push(r, led);
    links.push(stub(r, '1', 'VCC'));
    links.push(stub(r, '2', mid));
    links.push(stub(led, 'A', mid));
    links.push(stub(led, 'K', yn));
  });

  const doc = createDoc(
    'demo-digital-traffic',
    'digital',
    '74LS74 + 74LS160 交通灯',
    '1 Hz 时钟经 74LS74 二分频后驱动 74LS160 计数；74LS00 在计数到 3 时异步清零，74LS138 依次选通红、黄、绿三只 LED，形成 6 秒一轮的交通灯循环。',
    components,
    links,
    { x: 30, y: 20, zoom: 0.68 },
  );
  return doc;
}

export function buildDigitalQuizExample(): CircuitDoc {
  const buttons = Array.from({ length: 4 }, (_, i) =>
    comp(`SB${i + 1}`, 'BUTTON', 120, 180 + i * 90, `SB${i + 1}`),
  );
  const u1 = comp('U1', '74LS148', 380, 240, 'U1');
  const u2 = comp('U2', '74LS373', 620, 220, 'U2');
  const u3 = comp('U3', '74LS04', 820, 220, 'U3');
  const u4 = comp('U4', '74LS47', 1020, 220, 'U4');
  const seg = comp('DS1', 'SEVENSEG', 1260, 200, 'DS1', { common: 'anode' });
  const r5 = comp('R5', 'RESISTOR', 620, 520, 'R5', { resistance: 330 });
  const led = comp('LED1', 'LED', 800, 520, 'LED1', { color: 'green' });
  const vcc = comp('VCC1', 'VCC', 360, 80, 'VCC1');
  const gnd = comp('GND1', 'GND', 1000, 600, 'GND1');
  const components = [...buttons, u1, u2, u3, u4, seg, r5, led, vcc, gnd];
  const links: LinkSpec[] = [
    stub(vcc, '1', 'VCC'),
    stub(gnd, '1', 'GND'),
    stub(u1, 'EI', 'GND'),
    stub(u1, 'I0', 'VCC'),
    stub(u1, 'I1', 'I1'),
    stub(u1, 'I2', 'I2'),
    stub(u1, 'I3', 'I3'),
    stub(u1, 'I4', 'I4'),
    stub(u1, 'I5', 'VCC'),
    stub(u1, 'I6', 'VCC'),
    stub(u1, 'I7', 'VCC'),
    stub(u1, 'VCC', 'VCC'),
    stub(u1, 'GND', 'GND'),
    stub(u1, 'A0', 'A0'),
    stub(u1, 'A1', 'A1'),
    stub(u1, 'A2', 'A2'),
    stub(u1, 'GS', 'GS'),
    stub(u2, '1D', 'A0'),
    stub(u2, '2D', 'A1'),
    stub(u2, '3D', 'A2'),
    stub(u2, '4D', 'GND'),
    stub(u2, '5D', 'GND'),
    stub(u2, '6D', 'GND'),
    stub(u2, '7D', 'GND'),
    stub(u2, '8D', 'GND'),
    stub(u2, 'LE', 'VCC'),
    stub(u2, 'OE', 'GND'),
    stub(u2, 'VCC', 'VCC'),
    stub(u2, 'GND', 'GND'),
    stub(u2, '1Q', 'Q0'),
    stub(u2, '2Q', 'Q1'),
    stub(u2, '3Q', 'Q2'),
    stub(u3, '1A', 'Q0'),
    stub(u3, '1Y', 'B0'),
    stub(u3, '2A', 'Q1'),
    stub(u3, '2Y', 'B1'),
    stub(u3, '3A', 'Q2'),
    stub(u3, '3Y', 'B2'),
    stub(u3, 'VCC', 'VCC'),
    stub(u3, 'GND', 'GND'),
    stub(u4, 'A', 'B0'),
    stub(u4, 'B', 'B1'),
    stub(u4, 'C', 'B2'),
    stub(u4, 'D', 'GND'),
    stub(u4, 'LT', 'VCC'),
    stub(u4, 'BI', 'VCC'),
    stub(u4, 'RBI', 'VCC'),
    stub(u4, 'VCC', 'VCC'),
    stub(u4, 'GND', 'GND'),
    stub(seg, 'com', 'VCC'),
    stub(r5, '1', 'VCC'),
    stub(r5, '2', 'GS_L'),
    stub(led, 'A', 'GS_L'),
    stub(led, 'K', 'GS'),
  ];
  buttons.forEach((button, i) => links.push(stub(button, 'OUT', `I${i + 1}`)));
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
    links.push(stub(u4, name, `S${name.toUpperCase()}`));
    links.push(stub(seg, name, `S${name.toUpperCase()}`));
  }

  return createDoc(
    'demo-digital-quiz',
    'digital',
    '74LS148 + 74LS373 抢答器',
    '四路按键（低有效）接入 74LS148 的 I1–I4，优先编码结果经 74LS373 缓冲、74LS04 反相后送入 74LS47，数码管显示最先按下的选手编号 1–4；GS 同时点亮绿色抢答指示灯。',
    components,
    links,
    { x: 20, y: 20, zoom: 0.62 },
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

export function buildAnalogCommonEmitterExample(): CircuitDoc {
  const vcc = comp('V1', 'VSRC', 120, 220, 'V1', { voltage: 12 });
  const r1 = comp('R1', 'RESISTOR', 320, 120, 'R1', { resistance: 47000 });
  const r2 = comp('R2', 'RESISTOR', 320, 340, 'R2', { resistance: 10000 });
  const q1 = comp('Q1', 'NPN', 520, 230, 'Q1', { beta: 120 });
  const rc = comp('RC', 'RESISTOR', 720, 120, 'RC', { resistance: 2200 });
  const re = comp('RE', 'RESISTOR', 720, 380, 'RE', { resistance: 470 });
  const gnd = comp('GND1', 'GND', 880, 420, 'GND1');

  const links: LinkSpec[] = [
    stub(vcc, 'pos', 'VCC'),
    stub(vcc, 'neg', 'GND'),
    stub(r1, '1', 'VCC'),
    stub(r1, '2', 'VB'),
    stub(r2, '1', 'VB'),
    stub(r2, '2', 'GND'),
    stub(q1, 'B', 'VB'),
    stub(q1, 'C', 'VOUT'),
    stub(q1, 'E', 'VE'),
    stub(rc, '1', 'VCC'),
    stub(rc, '2', 'VOUT'),
    stub(re, '1', 'VE'),
    stub(re, '2', 'GND'),
    stub(gnd, '1', 'GND'),
  ];

  const doc = createDoc(
    'demo-analog-ce',
    'analog',
    '共射放大电路工作点',
    '12V 供电的分压偏置共射放大器：R1=47kΩ、R2=10kΩ、RC=2.2kΩ、RE=470Ω。运行后用万用表读取 VB/VE/VOUT：VB≈2.1V、VE≈1.4V、VCE≈4V，集电极电流约 3mA。',
    [vcc, r1, r2, q1, rc, re, gnd],
    links,
    { x: 50, y: 40, zoom: 0.85 },
  );
  doc.sim = { step: 2e-5, window: 2e-2, frameSteps: 1200 };
  return doc;
}

export function buildAnalogOpAmpExample(): CircuitDoc {
  const vcc = comp('V1', 'VSRC', 120, 160, 'V1', { voltage: 12 });
  const vin = comp('VIN', 'VSRC', 120, 380, 'VIN', { voltage: 1 });
  const u1 = comp('U1', 'OPAMP', 420, 220, 'U1');
  const rf = comp('RF', 'RESISTOR', 640, 120, 'RF', { resistance: 40000 });
  const rg = comp('RG', 'RESISTOR', 640, 440, 'RG', { resistance: 10000 });
  const gnd = comp('GND1', 'GND', 880, 420, 'GND1');

  const links: LinkSpec[] = [
    stub(vcc, 'pos', 'VCC'),
    stub(vcc, 'neg', 'GND'),
    stub(u1, '8', 'VCC'),
    stub(u1, '4', 'GND'),
    stub(vin, 'pos', 'VIN'),
    stub(vin, 'neg', 'GND'),
    stub(u1, '3', 'VIN'),
    stub(u1, '2', 'VFB'),
    stub(u1, '1', 'VOUT'),
    stub(rf, '1', 'VFB'),
    stub(rf, '2', 'VOUT'),
    stub(rg, '1', 'VFB'),
    stub(rg, '2', 'GND'),
    stub(gnd, '1', 'GND'),
  ];

  const doc = createDoc(
    'demo-analog-opamp',
    'analog',
    '运放同相放大 ×5',
    'LM358 单电源同相放大器：输入 1V，RF=40kΩ、RG=10kΩ，闭环增益 1+RF/RG=5，输出约 5V。用万用表读取 VIN 与 VOUT 验证增益；改用反相接法可得到 -RF/RG。',
    [vcc, vin, u1, rf, rg, gnd],
    links,
    { x: 70, y: 30, zoom: 0.85 },
  );
  doc.sim = { step: 2e-5, window: 2e-3, frameSteps: 600 };
  return doc;
}

export function buildAnalogBridgeExample(): CircuitDoc {
  const ac = comp('AC1', 'SIGNAL_SRC', 120, 300, 'AC1', {
    waveform: 'sine',
    amplitude: 12,
    offset: 0,
    frequency: 50,
    duty: 50,
  });
  const br = comp('BR1', 'BRIDGE', 360, 280, 'BR1', { vf: 0.7 });
  const c1 = comp('C1', 'ELECTROLYTIC', 620, 200, 'C1', { capacitance: 470, esr: 0.1 });
  const r1 = comp('R1', 'RESISTOR', 800, 200, 'R1', { resistance: 100 });
  const gnd = comp('GND1', 'GND', 900, 400, 'GND1');

  const links: LinkSpec[] = [
    stub(ac, 'pos', 'VIN'),
    stub(ac, 'neg', 'GND'),
    stub(br, 'AC1', 'VIN'),
    stub(br, 'AC2', 'GND'),
    stub(br, 'DC+', 'VOUT'),
    stub(br, 'DC-', 'GND'),
    stub(c1, '1', 'VOUT'),
    stub(c1, '2', 'GND'),
    stub(r1, '1', 'VOUT'),
    stub(r1, '2', 'GND'),
    stub(gnd, '1', 'GND'),
  ];

  const doc = createDoc(
    'demo-analog-bridge',
    'analog',
    '桥式整流 + 电容滤波',
    '12V/50Hz 正弦经四二极管桥式整流（AC2 接地），470µF 电容滤波、100Ω 负载。示波器 CH1=VOUT、CH2=VIN，输出约 10V 直流，纹波随负载增大。',
    [ac, br, c1, r1, gnd],
    links,
    { x: 50, y: 50, zoom: 0.9 },
  );
  doc.sim = { step: 2e-5, window: 1e-1, frameSteps: 4000 };
  return doc;
}

export function buildAnalogNe555Example(): CircuitDoc {
  const vcc = comp('V1', 'VSRC', 120, 200, 'V1', { voltage: 5 });
  const u1 = comp('U1', 'NE555', 360, 200, 'U1');
  const r1 = comp('R1', 'RESISTOR', 600, 100, 'R1', { resistance: 1000 });
  const r2 = comp('R2', 'RESISTOR', 600, 280, 'R2', { resistance: 10000 });
  const c1 = comp('C1', 'CAPACITOR', 600, 440, 'C1', { capacitance: 0.1 });
  const c2 = comp('C2', 'CAPACITOR', 360, 420, 'C2', { capacitance: 0.01 });
  const rl = comp('RL', 'RESISTOR', 820, 200, 'RL', { resistance: 10000 });
  const gnd = comp('GND1', 'GND', 900, 420, 'GND1');

  const links: LinkSpec[] = [
    stub(vcc, 'pos', 'VCC'),
    stub(vcc, 'neg', 'GND'),
    stub(u1, 'VCC', 'VCC'),
    stub(u1, 'GND', 'GND'),
    stub(u1, 'RESET', 'VCC'),
    stub(u1, 'OUT', 'VOUT'),
    stub(u1, 'DIS', 'DIS'),
    stub(u1, 'THR', 'THR'),
    stub(u1, 'TRIG', 'THR'),
    stub(u1, 'CTRL', 'CTRL'),
    stub(r1, '1', 'VCC'),
    stub(r1, '2', 'DIS'),
    stub(r2, '1', 'DIS'),
    stub(r2, '2', 'THR'),
    stub(c1, '1', 'THR'),
    stub(c1, '2', 'GND'),
    stub(c2, '1', 'CTRL'),
    stub(c2, '2', 'GND'),
    stub(rl, '1', 'VOUT'),
    stub(rl, '2', 'GND'),
    stub(gnd, '1', 'GND'),
  ];

  const doc = createDoc(
    'demo-analog-ne555',
    'analog',
    'NE555 多谐振荡',
    'NE555 无稳态多谐振荡器：R1=1kΩ、R2=10kΩ、C1=0.1µF，频率约 685Hz、占空比约 52%。示波器 CH1=OUT，可观察电容充放电形成的方波。',
    [vcc, u1, r1, r2, c1, c2, rl, gnd],
    links,
    { x: 60, y: 30, zoom: 0.85 },
  );
  doc.sim = { step: 2e-6, window: 1e-2, frameSteps: 2000 };
  return doc;
}

export function buildPowerExample(): CircuitDoc {
  const doc = createDoc(
    'demo-power',
    'power',
    'Buck 12V → 5V',
    'P-MOSFET 高边斩波 + 快恢复二极管续流 + 220 µH 电感 + 470 µF 电容，PWM 20 kHz、占空比 44%（计入二极管压降），输出约 5 V。示波器 CH1=VOUT，CH2=开关节点。',
    [
      comp('V1', 'VSRC', 80, 220, 'V1', { voltage: 12 }),
      comp('Q1', 'PMOS_POWER', 300, 200, 'Q1'),
      comp('D1', 'FAST_DIODE', 340, 400, 'D1', { vf: 0.5 }),
      comp('L1', 'INDUCTOR', 520, 240, 'L1', { inductance: 220, dcr: 0.05 }),
      comp('C1', 'ELECTROLYTIC', 660, 340, 'C1', { capacitance: 470, esr: 0.05 }),
      comp('R1', 'RESISTOR', 780, 320, 'R1', { resistance: 10 }),
      comp('PWM1', 'PWM_SRC', 120, 420, 'PWM1', { v1: 12, v2: 0, period: 50, duty: 44, delay: 0 }),
      comp('GND1', 'GND', 58, 340, 'GND1'),
      comp('GND2', 'GND', 340, 480, 'GND2'),
      comp('GND3', 'GND', 724, 440, 'GND3'),
      comp('GND4', 'GND', 844, 440, 'GND4'),
    ],
    [
      { from: ['V1', 'pos'], to: ['Q1', 'S'], lane: 240 },
      { from: ['Q1', 'D'], to: ['D1', 'K'], lane: 330 },
      { from: ['Q1', 'D'], to: ['L1', '1'], lane: 400, netLabel: 'SW' },
      { from: ['D1', 'A'], to: ['GND2', '1'], points: [{ x: 340, y: 420 }, { x: 340, y: 480 }, { x: 362, y: 480 }] },
      { from: ['L1', '2'], to: ['C1', '1'], lane: 620, netLabel: 'VOUT' },
      { from: ['L1', '2'], to: ['R1', '1'], lane: 640 },
      { from: ['C1', '2'], to: ['GND3', '1'], points: [{ x: 744, y: 360 }, { x: 746, y: 440 }] },
      { from: ['R1', '2'], to: ['GND4', '1'], points: [{ x: 864, y: 334 }, { x: 866, y: 440 }] },
      { from: ['V1', 'neg'], to: ['GND1', '1'], points: [{ x: 80, y: 246 }, { x: 80, y: 340 }] },
      { from: ['PWM1', 'pos'], to: ['Q1', 'G'], lane: 220 },
      { from: ['PWM1', 'neg'], to: ['GND1', '1'], points: [{ x: 120, y: 470 }, { x: 80, y: 470 }, { x: 80, y: 340 }] },
    ],
    { x: 20, y: 30, zoom: 0.8 },
  );
  doc.sim = { step: 2e-6, window: 4e-3, frameSteps: 1000 };
  return doc;
}

export function buildPowerHalfWaveExample(): CircuitDoc {
  const doc = createDoc(
    'demo-power-halfwave',
    'power',
    '单相半波整流',
    '12 V / 50 Hz 交流源经快恢复二极管给 100 Ω 负载供电，输出为半个正弦波，Vavg ≈ Vpk/π。示波器 CH1=VOUT，CH2=VIN。',
    [
      comp('AC1', 'AC_SRC', 120, 240, 'AC1', { amplitude: 12, frequency: 50, offset: 0 }),
      comp('D1', 'FAST_DIODE', 360, 240, 'D1', { vf: 0.7 }),
      comp('R1', 'RESISTOR', 560, 240, 'R1', { resistance: 100 }),
      comp('GND1', 'GND', 538, 320, 'GND1'),
      comp('GND2', 'GND', 98, 340, 'GND2'),
    ],
    [
      { from: ['AC1', 'pos'], to: ['D1', 'A'], lane: 300, netLabel: 'VIN' },
      { from: ['D1', 'K'], to: ['R1', '1'], lane: 520, netLabel: 'VOUT' },
      { from: ['R1', '2'], to: ['GND1', '1'], points: [{ x: 644, y: 254 }, { x: 560, y: 320 }] },
      { from: ['AC1', 'neg'], to: ['GND2', '1'], points: [{ x: 120, y: 290 }, { x: 120, y: 340 }] },
    ],
    { x: 30, y: 40, zoom: 0.9 },
  );
  doc.sim = { step: 2e-5, window: 4e-2, frameSteps: 500 };
  return doc;
}

export function buildPowerBridgeExample(): CircuitDoc {
  const components = [
    comp('AC1', 'AC_SRC', 100, 300, 'AC1', { amplitude: 12, frequency: 50, offset: 0 }),
    comp('D1', 'FAST_DIODE', 300, 100, 'D1', { vf: 0.7 }),
    comp('D2', 'FAST_DIODE', 300, 380, 'D2', { vf: 0.7 }),
    comp('D3', 'FAST_DIODE', 300, 540, 'D3', { vf: 0.7 }),
    comp('D4', 'FAST_DIODE', 300, 680, 'D4', { vf: 0.7 }),
    comp('C1', 'ELECTROLYTIC', 620, 280, 'C1', { capacitance: 470, esr: 0.1 }),
    comp('R1', 'RESISTOR', 760, 280, 'R1', { resistance: 100 }),
    comp('GND1', 'GND', 900, 420, 'GND1'),
  ];
  const byId = new Map(components.map((c) => [c.id, c]));
  const links: LinkSpec[] = [];
  const add = (compId: string, pinId: string, label: string) => {
    const target = byId.get(compId);
    if (target) links.push(stub(target, pinId, label));
  };
  add('AC1', 'pos', 'VIN');
  add('D1', 'A', 'VIN');
  add('D3', 'K', 'VIN');
  add('AC1', 'neg', 'AC2');
  add('D2', 'A', 'AC2');
  add('D4', 'K', 'AC2');
  add('D1', 'K', 'VOUT');
  add('D2', 'K', 'VOUT');
  add('C1', '1', 'VOUT');
  add('R1', '1', 'VOUT');
  add('D3', 'A', 'GND');
  add('D4', 'A', 'GND');
  add('C1', '2', 'GND');
  add('R1', '2', 'GND');
  add('GND1', '1', 'GND');

  const doc = createDoc(
    'demo-power-bridge',
    'power',
    '单相桥式整流 + 电容滤波',
    '四只快恢复二极管组成桥式整流，470 µF 电容滤波，100 Ω 负载。输出直流约 10 V、纹波约 1–2 V；VOUT 用 CH1 观察，VIN 为交流输入。',
    components,
    links,
    { x: 20, y: 10, zoom: 0.8 },
  );
  doc.sim = { step: 2e-5, window: 4e-2, frameSteps: 250 };
  return doc;
}

export function buildPowerBoostExample(): CircuitDoc {
  const doc = createDoc(
    'demo-power-boost',
    'power',
    'Boost 5V → 9.5V',
    '5 V 输入经 220 µH 电感升压，低边 N-MOSFET 20 kHz / 50% 斩波，二极管给 470 µF 电容与 50 Ω 负载充电，输出约 9.5 V。',
    [
      comp('V1', 'VSRC', 80, 240, 'V1', { voltage: 5 }),
      comp('L1', 'INDUCTOR', 260, 240, 'L1', { inductance: 220, dcr: 0.05 }),
      comp('Q1', 'NMOS_POWER', 420, 300, 'Q1'),
      comp('D1', 'FAST_DIODE', 520, 240, 'D1', { vf: 0.5 }),
      comp('C1', 'ELECTROLYTIC', 660, 320, 'C1', { capacitance: 470, esr: 0.05 }),
      comp('R1', 'RESISTOR', 780, 300, 'R1', { resistance: 50 }),
      comp('PWM1', 'PWM_SRC', 240, 440, 'PWM1', { v1: 0, v2: 10, period: 50, duty: 50, delay: 0 }),
      comp('GND1', 'GND', 58, 360, 'GND1'),
      comp('GND2', 'GND', 420, 420, 'GND2'),
      comp('GND3', 'GND', 724, 420, 'GND3'),
      comp('GND4', 'GND', 844, 420, 'GND4'),
    ],
    [
      { from: ['V1', 'pos'], to: ['L1', '1'], lane: 180 },
      { from: ['L1', '2'], to: ['Q1', 'D'], lane: 380, netLabel: 'SW' },
      { from: ['L1', '2'], to: ['D1', 'A'], lane: 400 },
      { from: ['Q1', 'S'], to: ['GND2', '1'], points: [{ x: 462, y: 372 }, { x: 442, y: 420 }] },
      { from: ['D1', 'K'], to: ['C1', '1'], lane: 620, netLabel: 'VOUT' },
      { from: ['D1', 'K'], to: ['R1', '1'], lane: 700 },
      { from: ['C1', '2'], to: ['GND3', '1'], points: [{ x: 744, y: 340 }, { x: 746, y: 420 }] },
      { from: ['R1', '2'], to: ['GND4', '1'], points: [{ x: 864, y: 314 }, { x: 866, y: 420 }] },
      { from: ['V1', 'neg'], to: ['GND1', '1'], points: [{ x: 80, y: 266 }, { x: 80, y: 360 }] },
      { from: ['PWM1', 'pos'], to: ['Q1', 'G'], lane: 320 },
      { from: ['PWM1', 'neg'], to: ['GND1', '1'], points: [{ x: 240, y: 470 }, { x: 80, y: 470 }, { x: 80, y: 360 }] },
    ],
    { x: 20, y: 30, zoom: 0.8 },
  );
  doc.sim = { step: 2e-6, window: 4e-3, frameSteps: 1000 };
  return doc;
}

export function buildPowerBuckBoostExample(): CircuitDoc {
  const doc = createDoc(
    'demo-power-buckboost',
    'power',
    'Buck-Boost 5V → −10V',
    '5 V 输入经 P-MOSFET 高边斩波、220 µH 储能电感与续流二极管组成反极性变换器，20 kHz / 70% 占空比，输出约 −10 V。示波器 CH1=VOUT（负压），CH2=开关节点。',
    [
      comp('V1', 'VSRC', 80, 220, 'V1', { voltage: 5 }),
      comp('Q1', 'PMOS_POWER', 300, 180, 'Q1'),
      comp('L1', 'INDUCTOR', 500, 340, 'L1', { inductance: 220, dcr: 0.05 }),
      comp('D1', 'FAST_DIODE', 480, 220, 'D1', { vf: 0.5 }),
      comp('C1', 'ELECTROLYTIC', 700, 320, 'C1', { capacitance: 470, esr: 0.05 }),
      comp('R1', 'RESISTOR', 820, 320, 'R1', { resistance: 50 }),
      comp('PWM1', 'PWM_SRC', 120, 420, 'PWM1', { v1: 5, v2: 0, period: 50, duty: 70, delay: 0 }),
      comp('GND1', 'GND', 58, 340, 'GND1'),
      comp('GND2', 'GND', 560, 420, 'GND2'),
      comp('GND3', 'GND', 764, 420, 'GND3'),
      comp('GND4', 'GND', 884, 420, 'GND4'),
    ],
    [
      { from: ['V1', 'pos'], to: ['Q1', 'S'], lane: 140 },
      { from: ['Q1', 'D'], to: ['L1', '1'], lane: 380, netLabel: 'SW' },
      { from: ['Q1', 'D'], to: ['D1', 'K'], lane: 420 },
      { from: ['L1', '2'], to: ['GND2', '1'], points: [{ x: 584, y: 360 }, { x: 582, y: 420 }] },
      { from: ['D1', 'A'], to: ['C1', '1'], lane: 640, netLabel: 'VOUT' },
      { from: ['D1', 'A'], to: ['R1', '1'], lane: 700 },
      { from: ['C1', '2'], to: ['GND3', '1'], points: [{ x: 784, y: 340 }, { x: 782, y: 420 }] },
      { from: ['R1', '2'], to: ['GND4', '1'], points: [{ x: 904, y: 334 }, { x: 902, y: 420 }] },
      { from: ['V1', 'neg'], to: ['GND1', '1'], points: [{ x: 80, y: 246 }, { x: 80, y: 340 }] },
      { from: ['PWM1', 'pos'], to: ['Q1', 'G'], lane: 260 },
      { from: ['PWM1', 'neg'], to: ['GND1', '1'], points: [{ x: 120, y: 450 }, { x: 80, y: 450 }, { x: 80, y: 340 }] },
    ],
    { x: 20, y: 20, zoom: 0.78 },
  );
  doc.sim = { step: 2e-6, window: 4e-3, frameSteps: 1000 };
  return doc;
}

export function buildPowerThreePhaseBridgeExample(): CircuitDoc {
  const components = [
    comp('AC3', 'AC_3PH', 100, 320, 'AC3', { amplitude: 12, frequency: 50 }),
    comp('D1', 'FAST_DIODE', 300, 80, 'D1', { vf: 0.7 }),
    comp('D2', 'FAST_DIODE', 300, 220, 'D2', { vf: 0.7 }),
    comp('D3', 'FAST_DIODE', 300, 360, 'D3', { vf: 0.7 }),
    comp('D4', 'FAST_DIODE', 300, 500, 'D4', { vf: 0.7 }),
    comp('D5', 'FAST_DIODE', 300, 640, 'D5', { vf: 0.7 }),
    comp('D6', 'FAST_DIODE', 300, 780, 'D6', { vf: 0.7 }),
    comp('C1', 'ELECTROLYTIC', 640, 300, 'C1', { capacitance: 470, esr: 0.1 }),
    comp('R1', 'RESISTOR', 780, 300, 'R1', { resistance: 100 }),
    comp('GND1', 'GND', 900, 460, 'GND1'),
  ];
  const byId = new Map(components.map((c) => [c.id, c]));
  const links: LinkSpec[] = [];
  const add = (compId: string, pinId: string, label: string) => {
    const target = byId.get(compId);
    if (target) links.push(stub(target, pinId, label));
  };
  add('AC3', 'A', 'VA');
  add('AC3', 'B', 'VB');
  add('AC3', 'C', 'VC');
  add('AC3', 'N', 'GND');
  add('D1', 'A', 'VA');
  add('D2', 'K', 'VA');
  add('D3', 'A', 'VB');
  add('D4', 'K', 'VB');
  add('D5', 'A', 'VC');
  add('D6', 'K', 'VC');
  add('D1', 'K', 'VOUT');
  add('D3', 'K', 'VOUT');
  add('D5', 'K', 'VOUT');
  add('D2', 'A', 'VOUT_B');
  add('D4', 'A', 'VOUT_B');
  add('D6', 'A', 'VOUT_B');
  add('C1', '1', 'VOUT');
  add('R1', '1', 'VOUT');
  add('C1', '2', 'VOUT_B');
  add('R1', '2', 'VOUT_B');
  add('GND1', '1', 'GND');

  const doc = createDoc(
    'demo-power-three-phase',
    'power',
    '三相桥式整流',
    '三相对称 12 V / 50 Hz 电源经六只快恢复二极管组成三相桥，470 µF 电容滤波、100 Ω 负载。输出直流约 1.35×线电压有效值 ≈ 18 V，纹波明显小于单相桥；CH1=VOUT、CH2=VOUT_B，差分即负载电压。',
    components,
    links,
    { x: 10, y: 0, zoom: 0.62 },
  );
  doc.sim = { step: 2e-5, window: 4e-2, frameSteps: 250 };
  return doc;
}

export function buildPowerInverterExample(): CircuitDoc {
  const base = [
    comp('VBUS', 'VSRC', 60, 120, 'VBUS', { voltage: 12 }),
    comp('Q1', 'PMOS_POWER', 240, 90, 'Q1'),
    comp('Q2', 'NMOS_POWER', 240, 280, 'Q2'),
    comp('Q3', 'PMOS_POWER', 240, 470, 'Q3'),
    comp('Q4', 'NMOS_POWER', 240, 660, 'Q4'),
    comp('R1', 'RESISTOR', 520, 380, 'R1', { resistance: 10 }),
    comp('PWM_PA', 'PWM_SRC', 40, 820, 'PWM_PA', { v1: 12, v2: 0, period: 20000, duty: 50, delay: 0 }),
    comp('PWM_PB', 'PWM_SRC', 40, 900, 'PWM_PB', { v1: 0, v2: 12, period: 20000, duty: 50, delay: 0 }),
    comp('PWM_NA', 'PWM_SRC', 40, 980, 'PWM_NA', { v1: 10, v2: 0, period: 20000, duty: 50, delay: 0 }),
    comp('PWM_NB', 'PWM_SRC', 40, 1060, 'PWM_NB', { v1: 0, v2: 10, period: 20000, duty: 50, delay: 0 }),
    comp('GND1', 'GND', 380, 760, 'GND1'),
  ];
  const byId = new Map(base.map((c) => [c.id, c]));
  const links: LinkSpec[] = [];
  const add = (compId: string, pinId: string, label: string) => {
    const target = byId.get(compId);
    if (target) links.push(stub(target, pinId, label));
  };
  add('VBUS', 'pos', 'VBUS');
  add('VBUS', 'neg', 'GND');
  add('GND1', '1', 'GND');
  add('Q1', 'S', 'VBUS');
  add('Q3', 'S', 'VBUS');
  add('Q2', 'S', 'GND');
  add('Q4', 'S', 'GND');
  add('Q1', 'D', 'VOUT');
  add('Q2', 'D', 'VOUT');
  add('R1', '1', 'VOUT');
  add('Q3', 'D', 'VOUT_B');
  add('Q4', 'D', 'VOUT_B');
  add('R1', '2', 'VOUT_B');
  add('Q1', 'G', 'GPA');
  add('PWM_PA', 'pos', 'GPA');
  add('Q3', 'G', 'GPB');
  add('PWM_PB', 'pos', 'GPB');
  add('Q2', 'G', 'GNA');
  add('PWM_NA', 'pos', 'GNA');
  add('Q4', 'G', 'GNB');
  add('PWM_NB', 'pos', 'GNB');
  for (const id of ['PWM_PA', 'PWM_PB', 'PWM_NA', 'PWM_NB']) add(id, 'neg', 'GND');

  const doc = createDoc(
    'demo-power-inverter',
    'power',
    '单相全桥逆变',
    '12 V 直流母线、两只 P-MOSFET 高边 + 两只 N-MOSFET 低边组成全桥，50 Hz 对角互补驱动，10 Ω 负载两端得到 ±12 V 方波。CH1/CH2 为桥臂 A/B 对地波形，差分 = CH1−CH2。',
    base,
    links,
    { x: 10, y: 0, zoom: 0.48 },
  );
  doc.sim = { step: 2e-5, window: 6e-2, frameSteps: 500 };
  return doc;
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

export function buildMcs51TimerExample(): CircuitDoc {
  const components: Component[] = [comp('MCU1', 'MCU51', 80, 60, 'MCU1')];
  const links: LinkSpec[] = [];
  for (let i = 0; i < 4; i += 1) {
    const y = 100 + i * 72;
    components.push(comp(`R${i + 1}`, 'RESISTOR', 360, y, `R${i + 1}`, { resistance: 470 }));
    components.push(comp(`LED${i + 1}`, 'LED', 540, y, `LED${i + 1}`, { color: ['red', 'green', 'amber', 'blue'][i] }));
    components.push(comp(`GND${i + 1}`, 'GND', 598, y + 72, `GND${i + 1}`));
    links.push({ from: ['MCU1', `P1.${i}`], to: [`R${i + 1}`, '1'], lane: 230 + i * 12 });
    links.push({ from: [`R${i + 1}`, '2'], to: [`LED${i + 1}`, 'A'], lane: 480 + i * 10 });
    links.push({ from: [`LED${i + 1}`, 'K'], to: [`GND${i + 1}`, '1'] });
  }
  const doc = createDoc(
    'demo-mcs51-timer',
    'mcs51',
    '51 定时器中断计数',
    '定时器 0 方式 1 每 1 ms 溢出一次，中断服务程序让 P1 口加一；P1.0–P1.3 的 LED 以二进制显示计数值。',
    components,
    links,
    { x: 30, y: 20, zoom: 0.85 },
  );
  doc.firmware = { name: 'timer51.hex', hex: TIMER51_HEX, size: TIMER51_SIZE };
  return doc;
}

export function buildMcs51UartExample(): CircuitDoc {
  const mcu = comp('MCU1', 'MCU51', 80, 100, 'MCU1');
  const doc = createDoc(
    'demo-mcs51-uart',
    'mcs51',
    '51 UART 收发回显',
    '烧录 uart51.hex 后，串口终端先输出“Hello 8051”；在终端输入任意文本，固件在串口中断中逐字节回显。P1.0 LED 表示固件已进入主循环。',
    [
      mcu,
      comp('R1', 'RESISTOR', 480, 180, 'R1', { resistance: 470 }),
      comp('LED1', 'LED', 620, 180, 'LED1', { color: 'green' }),
      comp('GND1', 'GND', 678, 250, 'GND1'),
    ],
    [
      { from: ['MCU1', 'P1.0'], to: ['R1', '1'], lane: 320 },
      { from: ['R1', '2'], to: ['LED1', 'A'], lane: 570 },
      { from: ['LED1', 'K'], to: ['GND1', '1'] },
      stub(mcu, 'TXD', 'TXD'),
      stub(mcu, 'RXD', 'RXD'),
    ],
    { x: 30, y: 30, zoom: 0.9 },
  );
  doc.firmware = { name: 'uart51.hex', hex: UART51_HEX, size: UART51_SIZE };
  return doc;
}

export function buildMcs51LcdKeypadExample(): CircuitDoc {
  const mcu = comp('MCU1', 'MCU51', 80, 60, 'MCU1');
  const lcd = comp('LCD1', 'LCD1602', 640, 50, 'LCD1', { mode: '8bit' });
  const keypad = comp('KP1', 'MATRIX_KEYPAD', 360, 700, 'KP1');
  const vcc = comp('PWR1', 'VCC', 1120, 40, 'VCC');
  const gnd = comp('PWR2', 'GND', 1120, 200, 'GND');
  const links: LinkSpec[] = [];
  for (let i = 0; i < 8; i += 1) {
    links.push(stub(mcu, `P0.${i}`, `D${i}`));
    links.push(stub(lcd, `D${i}`, `D${i}`));
  }
  links.push(stub(mcu, 'P2.0', 'LCD_RS'));
  links.push(stub(lcd, 'RS', 'LCD_RS'));
  links.push(stub(mcu, 'P2.1', 'LCD_RW'));
  links.push(stub(lcd, 'RW', 'LCD_RW'));
  links.push(stub(mcu, 'P2.2', 'LCD_E'));
  links.push(stub(lcd, 'E', 'LCD_E'));
  for (let i = 0; i < 4; i += 1) {
    links.push(stub(mcu, `P1.${i}`, `ROW${i + 1}`));
    links.push(stub(keypad, `R${i + 1}`, `ROW${i + 1}`));
    links.push(stub(mcu, `P1.${i + 4}`, `COL${i + 1}`));
    links.push(stub(keypad, `C${i + 1}`, `COL${i + 1}`));
  }
  for (const [pinId, label] of [
    ['VDD', 'VCC'],
    ['VSS', 'GND'],
    ['VO', 'GND'],
    ['A', 'VCC'],
    ['K', 'GND'],
  ] as const) {
    links.push(stub(lcd, pinId, label));
  }
  links.push(stub(mcu, 'TXD', 'TXD'));
  links.push(stub(mcu, 'RXD', 'RXD'));
  links.push(stub(vcc, '1', 'VCC'));
  links.push(stub(gnd, '1', 'GND'));

  const doc = createDoc(
    'demo-mcs51-lcd-keypad',
    'mcs51',
    '51 LCD1602 + 矩阵键盘',
    'P0 作为 8 位数据总线，P2.0–P2.2 控制 RS/RW/E；P1 逐行扫描 4×4 矩阵键盘。烧录 keypad_lcd51.hex 后运行，点击画布上的键盘按键，LCD 第二行显示键符并通过串口回显。',
    [mcu, lcd, keypad, vcc, gnd],
    links,
    { x: 10, y: 0, zoom: 0.52 },
  );
  doc.firmware = { name: 'keypad_lcd51.hex', hex: KEYPAD_LCD51_HEX, size: KEYPAD_LCD51_SIZE };
  return doc;
}

export function buildStm32Example(): CircuitDoc {
  const mcu = comp('MCU1', 'STM32', 120, 100, 'MCU1');
  const doc = createDoc(
    'demo-stm32',
    'stm32',
    'STM32 PC13 板载 LED',
    'STM32F103C8T6 Blue Pill：PC13 经 330Ω 电阻驱动 LED；USART1 位于 PA9/PA10。烧录 blink_stm32.hex 后运行，PC13 板载指示灯与外部 LED 同步闪烁。',
    [
      mcu,
      comp('R1', 'RESISTOR', 560, 494, 'R1', { resistance: 330 }),
      comp('LED1', 'LED', 700, 494, 'LED1', { color: 'green' }),
      comp('GND1', 'GND', 768, 564, 'GND1'),
    ],
    [
      { from: ['MCU1', 'PC13'], to: ['R1', '1'], lane: 500, netLabel: 'PC13' },
      { from: ['R1', '2'], to: ['LED1', 'A'], lane: 680 },
      {
        from: ['LED1', 'K'],
        to: ['GND1', '1'],
        points: [
          { x: 780, y: 514 },
          { x: 790, y: 564 },
        ],
      },
      stub(mcu, 'PA9', 'USART1_TX'),
      stub(mcu, 'PA10', 'USART1_RX'),
    ],
    { x: 40, y: 0, zoom: 0.72 },
  );
  doc.firmware = { name: 'blink_stm32.hex', hex: BLINK_STM32_HEX, size: BLINK_STM32_SIZE };
  return doc;
}

export function buildStm32UartExample(): CircuitDoc {
  const mcu = comp('MCU1', 'STM32', 180, 120, 'MCU1');
  const doc = createDoc(
    'demo-stm32-uart',
    'stm32',
    'STM32 USART1 收发回显',
    '烧录 uart_stm32.hex 后运行：USART1（PA9 发送 / PA10 接收）先输出“Hello STM32”，随后把串口终端发送的每个字节原样回显。打开底坞“串口”即可收发。',
    [mcu],
    [stub(mcu, 'PA9', 'USART1_TX'), stub(mcu, 'PA10', 'USART1_RX')],
    { x: 160, y: 60, zoom: 0.9 },
  );
  doc.firmware = { name: 'uart_stm32.hex', hex: UART_STM32_HEX, size: UART_STM32_SIZE };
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
  { id: 'demo-digital-gates', domain: 'digital', label: '74LS00 基本门电路', build: buildDigitalGatesExample },
  { id: 'demo-digital-138', domain: 'digital', label: '74LS138 译码器驱动 LED', build: buildDigital138Example },
  { id: 'demo-digital-traffic', domain: 'digital', label: '74LS74 + 74LS160 交通灯', build: buildDigitalTrafficExample },
  { id: 'demo-digital-quiz', domain: 'digital', label: '74LS148 + 74LS373 抢答器', build: buildDigitalQuizExample },
  { id: 'demo-analog', domain: 'analog', label: 'RC 低通阶跃响应', build: buildAnalogExample },
  { id: 'demo-analog-ce', domain: 'analog', label: '共射放大电路工作点', build: buildAnalogCommonEmitterExample },
  { id: 'demo-analog-opamp', domain: 'analog', label: '运放同相放大 ×5', build: buildAnalogOpAmpExample },
  { id: 'demo-analog-bridge', domain: 'analog', label: '桥式整流 + 电容滤波', build: buildAnalogBridgeExample },
  { id: 'demo-analog-ne555', domain: 'analog', label: 'NE555 多谐振荡', build: buildAnalogNe555Example },
  { id: 'demo-power', domain: 'power', label: 'Buck 12V → 5V', build: buildPowerExample },
  { id: 'demo-power-halfwave', domain: 'power', label: '单相半波整流', build: buildPowerHalfWaveExample },
  { id: 'demo-power-bridge', domain: 'power', label: '单相桥式整流 + 电容滤波', build: buildPowerBridgeExample },
  { id: 'demo-power-boost', domain: 'power', label: 'Boost 5V → 9.5V', build: buildPowerBoostExample },
  { id: 'demo-power-buckboost', domain: 'power', label: 'Buck-Boost 5V → −10V', build: buildPowerBuckBoostExample },
  { id: 'demo-power-three-phase', domain: 'power', label: '三相桥式整流', build: buildPowerThreePhaseBridgeExample },
  { id: 'demo-power-inverter', domain: 'power', label: '单相全桥逆变', build: buildPowerInverterExample },
  { id: 'demo-mcs51', domain: 'mcs51', label: '51 单片机 P1.0 流水灯', build: buildMcs51Example },
  { id: 'demo-mcs51-timer', domain: 'mcs51', label: '51 定时器中断计数', build: buildMcs51TimerExample },
  { id: 'demo-mcs51-uart', domain: 'mcs51', label: '51 UART 收发回显', build: buildMcs51UartExample },
  { id: 'demo-mcs51-lcd-keypad', domain: 'mcs51', label: '51 LCD1602 + 矩阵键盘', build: buildMcs51LcdKeypadExample },
  { id: 'demo-stm32', domain: 'stm32', label: 'STM32 PC13 板载 LED', build: buildStm32Example },
  { id: 'demo-stm32-uart', domain: 'stm32', label: 'STM32 USART1 收发回显', build: buildStm32UartExample },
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
