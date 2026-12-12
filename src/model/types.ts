export type Domain = 'digital' | 'analog' | 'power' | 'mcs51' | 'stm32';

export type Rotation = 0 | 90 | 180 | 270;

export interface Point {
  x: number;
  y: number;
}

export interface PinRef {
  componentId: string;
  pinId: string;
}

export interface Component {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: Rotation;
  mirror: boolean;
  label: string;
  params: Record<string, number | string>;
  state?: Record<string, unknown>;
  labelOffset?: Point;
  labelRotation?: Rotation;
  valueOffset?: Point;
  valueRotation?: Rotation;
}

export interface Wire {
  id: string;
  points: Point[];
  from?: PinRef;
  to?: PinRef;
  /** T 型接线：这根导线的末端接到另一根导线上，网表将两者合并。 */
  join?: { wireId: string };
  netLabel?: string;
}

/** 模拟/电力电子模板推荐的求解与示波器时基。 */
export interface SimConfig {
  /** 求解步长（秒）。 */
  step: number;
  /** 示波器可见时间窗（秒）。 */
  window: number;
  /** 每帧推进的求解步数。 */
  frameSteps: number;
}

export interface CircuitDoc {
  /** 持久化/导出格式版本，当前为 2。 */
  schemaVersion?: number;
  id: string;
  name: string;
  domain: Domain;
  description: string;
  components: Component[];
  wires: Wire[];
  viewport: { x: number; y: number; zoom: number };
  createdAt: number;
  updatedAt: number;
  sim?: SimConfig;
  firmware?: {
    name: string;
    hex: string;
    size: number;
    crc32?: number;
  } | null;
}

export interface Net {
  id: string;
  name: string;
  pins: PinRef[];
  isPower: boolean;
  label?: string;
}

export interface NetlistResult {
  nets: Net[];
  pinNet: Map<string, string>;
  /** 导线 → 网络（含通过 T 型接点并入的导线）。 */
  wireNet: Map<string, string>;
  unconnected: PinRef[];
}

export type IssueLevel = 'error' | 'warn' | 'info' | 'pass';

export interface CheckIssue {
  id: string;
  level: IssueLevel;
  title: string;
  detail?: string;
  target?: string;
}

export type LogicLevel = 0 | 1 | 'z' | 'x';

export interface SimSnapshot {
  running: boolean;
  time: number;
  events: number;
  netLevels: Record<string, LogicLevel>;
  pinLevels: Record<string, LogicLevel>;
  notes: string[];
}

export interface LcdDisplayState {
  lines: string[];
  cursor: number;
  displayOn: boolean;
}

export interface Stm32View {
  componentId: string;
  ready: boolean;
  error?: string;
  pc: number;
  sp: number;
  lr: number;
  xpsr: number;
  regs: Record<string, number>;
  instCount: number;
  gpio: Record<string, 0 | 1>;
  uartRxPending: number;
  systick?: { ctrl: number; load: number; val: number; calib: number };
}

export interface PeripheralView {
  lcd?: LcdDisplayState;
  keypad?: { keys: number[] };
  /** 舵机当前角度（0–180°）。 */
  servo?: { angle: number };
  /** 4 位动态扫描数码管的段码，低 8 位依次为 a–g、dp。 */
  sevenseg4?: { digits: number[] };
}

export interface ProjectMeta {
  id: string;
  name: string;
  domain: Domain;
  updatedAt: number;
  templateId?: string;
}
