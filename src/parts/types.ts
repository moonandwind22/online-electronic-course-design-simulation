import type { Domain } from '../model/types';

export type PartSymbol =
  | 'chip'
  | 'power-vcc'
  | 'power-gnd'
  | 'sevenseg'
  | 'sevenseg4'
  | 'servo'
  | 'transformer'
  | 'ac3ph'
  | 'led'
  | 'resistor'
  | 'capacitor'
  | 'electrolytic'
  | 'potentiometer'
  | 'inductor'
  | 'diode'
  | 'source'
  | 'acsource'
  | 'switch'
  | 'clock'
  | 'mosfet'
  | 'pmos'
  | 'bjt'
  | 'motor'
  | 'dipswitch'
  | 'barled'
  | 'relay'
  | 'stepper'
  | 'trafficlight'
  | 'scr'
  | 'pulse'
  | 'lcd'
  | 'keypad'
  | 'and'
  | 'or'
  | 'not'
  | 'xor'
  | 'xnor'
  | 'nand'
  | 'buzzer'
  | 'probe'
  | 'board';

export type PinDir = 'left' | 'right' | 'up' | 'down';
export type PinKind = 'input' | 'output' | 'bidir' | 'power' | 'passive';

export interface PinDef {
  id: string;
  name: string;
  number?: string;
  x: number;
  y: number;
  dir: PinDir;
  kind?: PinKind;
}

export interface ParamDef {
  key: string;
  label: string;
  type: 'number' | 'text' | 'select';
  unit?: string;
  min?: number;
  step?: number;
  options?: { value: string; label: string }[];
}

export interface PartDef {
  type: string;
  name: string;
  subtitle: string;
  category: string;
  domains: Domain[] | 'all';
  symbol: PartSymbol;
  width: number;
  height: number;
  pins: PinDef[];
  params: ParamDef[];
  defaults: Record<string, number | string>;
  prefix: string;
  description: string;
  tags?: string[];
  /** 功能重复的变体不在器件库展示，但仍可按型号解析已有工程。 */
  hidden?: boolean;
}
