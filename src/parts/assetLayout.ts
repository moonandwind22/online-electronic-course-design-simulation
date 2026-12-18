/**
 * 画布大封装（`assets/large-schematic`）的版式常量。
 *
 * 大封装按编辑器 `PartDef` 的引脚坐标 1:1 绘制（外加四周留白），
 * 因此 `scripts/gen-package-assets.mts` 生成 SVG 与 [PartView.tsx](file:///workspace/src/features/editor/PartView.tsx)
 * 的运行状态叠加层必须共用同一份坐标，避免图形与状态错位。
 * 坐标均为器件本地坐标（与 `PartDef.pins` 同一坐标系），单位与画布一致。
 */

/** 大封装四周留白：上方放位号/封装，下方放型号与说明（画布渲染时该组会被移除）。 */
export const ASSET_MARGIN = { x: 12, top: 20, bottom: 28 };

/** 8 位 DIP 开关：槽位与拨块。 */
export const DIP_SWITCH_LAYOUT = {
  slot: { x: 34, width: 50, height: 9 },
  knob: { offX: 37, onX: 61, width: 20, height: 5 },
} as const;

/** 10 段 LED 排：每段发光单元。 */
export const BAR_LED_LAYOUT = {
  cell: { x: 23, width: 24, height: 11 },
} as const;

/** 继电器模块：公共端与常开/常闭触点。 */
export const RELAY_MODULE_LAYOUT = {
  pivot: { x: 74, y: 15 },
  no: { x: 88, y: 45 },
  nc: { x: 88, y: 75 },
} as const;

/** 步进电机：转子中心与指针长度。 */
export const STEPPER_LAYOUT = {
  center: { x: 58, y: 55 },
  needle: 20,
} as const;

/** 交通灯：三色灯位与点亮颜色。 */
export const TRAFFIC_LIGHT_LAYOUT = {
  cx: 35,
  r: 12,
  lamps: [
    { pin: 'R', color: '#F87171' },
    { pin: 'Y', color: '#FBBF24' },
    { pin: 'G', color: '#34D399' },
  ],
} as const;

/** 舵机：舵盘中心、摆臂长度。 */
export const SERVO_LAYOUT = {
  center: { x: 61, y: 45 },
  horn: 35,
} as const;

/** 4 位数码管：每位显示窗口与 `SEG_PATHS` 的摆放变换（段图形与窗口居中对齐）。 */
export const SEVENSEG4_LAYOUT = {
  windowX: (digit: number) => 30 + digit * 50,
  windowY: 20,
  windowWidth: 42,
  windowHeight: 110,
  scale: 0.7,
  offsetX: -21,
  offsetY: -13.6,
  /** 小数点：窗口内右下角 */
  dp: { dx: 36, dy: 100, r: 2.4 },
} as const;

/** 开关类器件的动触点：支点与两个档位。 */
export const SWITCH_ARM_LAYOUT = {
  BUTTON_NC: { pivot: { x: 24, y: 20 }, posA: { x: 60, y: 20 }, posB: { x: 54, y: 6 } },
  SWITCH_SPDT: { pivot: { x: 30, y: 30 }, posA: { x: 60, y: 12 }, posB: { x: 60, y: 48 } },
  IDEAL_SWITCH: { pivot: { x: 32, y: 24 }, posA: { x: 68, y: 24 }, posB: { x: 62, y: 8 } },
} as const;

/** 七段数码管的段路径（a–g），一位数字的本地坐标；画布原生绘制与大封装叠加层共用。 */
export const SEGMENT_PATHS: Record<string, string> = {
  a: 'M42 30 L46 26 L74 26 L78 30 L74 34 L46 34 Z',
  b: 'M86 34 L90 38 L90 90 L86 94 L82 90 L82 38 Z',
  c: 'M86 102 L90 106 L90 158 L86 162 L82 158 L82 106 Z',
  d: 'M42 166 L46 162 L74 162 L78 166 L74 170 L46 170 Z',
  e: 'M34 102 L38 106 L38 158 L34 162 L30 158 L30 106 Z',
  f: 'M34 34 L38 38 L38 90 L34 94 L30 90 L30 38 Z',
  g: 'M42 98 L46 94 L74 94 L78 98 L74 102 L46 102 Z',
};

/** 小数点位（本地坐标）。 */
export const SEGMENT_DP = { cx: 88, cy: 176, r: 3.6 } as const;

/** 直流电机（复用资产包 `dc-motor-130` 大封装）：资产坐标系内的转子中心与半径。 */
export const MOTOR_ASSET_LAYOUT = {
  cx: 110,
  cy: 70,
  bodyRadius: 35,
  rotorRadius: 24,
} as const;
