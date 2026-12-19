import { useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Component, LogicLevel } from '../../model/types';
import type { PartDef } from '../../parts/types';
import { partSvgAssets, type PartSvgAssets } from '../../parts/svgAssets';
import { simulationSymbol } from '../../parts/simulationAssets';
import {
  BAR_LED_LAYOUT,
  DIP_SWITCH_LAYOUT,
  MOTOR_ASSET_LAYOUT,
  RELAY_MODULE_LAYOUT,
  SEGMENT_DP,
  SEGMENT_PATHS,
  SEVENSEG4_LAYOUT,
  SERVO_LAYOUT,
  STEPPER_LAYOUT,
  SWITCH_ARM_LAYOUT,
  TRAFFIC_LIGHT_LAYOUT,
} from '../../parts/assetLayout';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore, type PeripheralView } from '../../store/useSimStore';
import { PopupSelect } from '../../components/PopupSelect';

interface PartViewProps {
  comp: Component;
  part: PartDef;
  selected: boolean;
  selectedText?: 'label' | 'value' | null;
  pinLevels: Record<string, LogicLevel>;
  onPartPointerDown: (event: ReactPointerEvent, comp: Component) => void;
  onPinPointerDown: (event: ReactPointerEvent, comp: Component, pinId: string) => void;
  onTextPointerDown: (event: ReactPointerEvent, comp: Component, kind: 'label' | 'value') => void;
}

const LEVEL_CLASS: Record<string, string> = {
  '0': 'low',
  '1': 'high',
  z: 'float',
  x: 'conflict',
};

const isLabeled = (part: PartDef) =>
  part.symbol === 'chip' ||
  part.symbol === 'board' ||
  part.symbol === 'sevenseg' ||
  part.symbol === 'lcd';

const SIMPLE_GATE_TYPES = new Set(['AND2', 'OR2', 'NOT', 'NAND2', 'XOR2', 'XNOR2']);

interface UnitOption {
  label: string;
  factor: number;
}

interface UnitSet {
  defaultUnit: string;
  options: UnitOption[];
}

const UNIT_SETS: Record<string, UnitSet> = {
  resistance: {
    defaultUnit: 'Ω',
    options: [
      { label: 'mΩ', factor: 0.001 },
      { label: 'Ω', factor: 1 },
      { label: 'kΩ', factor: 1000 },
      { label: 'MΩ', factor: 1_000_000 },
    ],
  },
  capacitance: {
    defaultUnit: 'µF',
    options: [
      { label: 'pF', factor: 0.000001 },
      { label: 'nF', factor: 0.001 },
      { label: 'µF', factor: 1 },
      { label: 'mF', factor: 1000 },
      { label: 'F', factor: 1_000_000 },
    ],
  },
  inductance: {
    defaultUnit: 'µH',
    options: [
      { label: 'nH', factor: 0.001 },
      { label: 'µH', factor: 1 },
      { label: 'mH', factor: 1000 },
      { label: 'H', factor: 1_000_000 },
    ],
  },
  freq: {
    defaultUnit: 'Hz',
    options: [
      { label: 'Hz', factor: 1 },
      { label: 'kHz', factor: 1000 },
      { label: 'MHz', factor: 1_000_000 },
    ],
  },
};

/** 粗略估算文本宽度，用于绘制独立的位号/数值选择框。 */
function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += ch.charCodeAt(0) > 255 ? 9 : 5.6;
  return Math.max(18, width + 8);
}

function paramText(
  comp: Component,
  paramKey: string,
  unitKey: string | undefined,
  unitSet: UnitSet,
  suffix = '',
): string {
  const unit =
    unitKey && typeof comp.params[unitKey] === 'string'
      ? String(comp.params[unitKey])
      : unitSet.defaultUnit;
  const factor = unitSet.options.find((o) => o.label === unit)?.factor ?? 1;
  const base = Number(comp.params[paramKey] ?? 0);
  const display = Number.isFinite(base) ? Number((base / factor).toFixed(6)) : 0;
  return `${display}${unitSet ? unit : suffix}`;
}

/** 主要参数值文本的位置与内容，用于独立选择框。 */
function valueAnchor(
  comp: Component,
  part: PartDef,
): { x: number; y: number; text: string } | null {
  switch (comp.type) {
    case 'RESISTOR':
      return {
        x: part.width / 2,
        y: part.height + 12,
        text: paramText(comp, 'resistance', 'resistanceUnit', UNIT_SETS.resistance),
      };
    case 'POTENTIOMETER':
      return {
        x: part.width / 2 - 14,
        y: part.height + 12,
        text: paramText(comp, 'resistance', 'resistanceUnit', UNIT_SETS.resistance),
      };
    case 'CAPACITOR':
    case 'ELECTROLYTIC':
      return {
        x: part.width / 2,
        y: part.height + 12,
        text: paramText(comp, 'capacitance', 'capacitanceUnit', UNIT_SETS.capacitance),
      };
    case 'INDUCTOR':
      return {
        x: part.width / 2,
        y: part.height + 12,
        text: paramText(comp, 'inductance', 'inductanceUnit', UNIT_SETS.inductance),
      };
    case 'CLOCK':
      return {
        x: 42,
        y: 62,
        text: paramText(comp, 'freq', 'freqUnit', UNIT_SETS.freq),
      };
    default:
      return null;
  }
}

interface EditableValueProps {
  comp: Component;
  paramKey: string;
  x: number;
  y: number;
  value: number | string | undefined;
  unitKey?: string;
  unitSet?: UnitSet;
  suffix?: string;
  openOnClick?: boolean;
  offset?: { x: number; y: number };
  rotation?: number;
  onSelect?: (event: ReactPointerEvent) => void;
}

/** 画布参数值：双击进入输入框并可选单位，回车或失焦提交。 */
function EditableValue({
  comp,
  paramKey,
  x,
  y,
  value,
  unitKey,
  unitSet,
  suffix = '',
  openOnClick = false,
  offset,
  rotation = 0,
  onSelect,
}: EditableValueProps) {
  const setParam = useCircuitStore((s) => s.setParam);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [unit, setUnit] = useState(unitSet?.defaultUnit ?? '');
  const cancelled = useRef(false);
  const downPoint = useRef<{ x: number; y: number } | null>(null);
  const textX = x + (offset?.x ?? 0);
  const textY = y + (offset?.y ?? 0);

  const factorOf = (label: string) => unitSet?.options.find((o) => o.label === label)?.factor ?? 1;
  const storedUnit =
    unitSet && unitKey && typeof comp.params[unitKey] === 'string'
      ? String(comp.params[unitKey])
      : unitSet?.defaultUnit ?? '';
  const shownUnit = editing ? unit : storedUnit;
  const base = Number(value ?? 0);
  const factor = factorOf(shownUnit);
  const display = Number.isFinite(base) ? Number((base / factor).toFixed(6)) : 0;

  const open = (event: ReactMouseEvent) => {
    event.stopPropagation();
    cancelled.current = false;
    const currentUnit =
      unitSet && unitKey && typeof comp.params[unitKey] === 'string'
        ? String(comp.params[unitKey])
        : unitSet?.defaultUnit ?? '';
    setUnit(currentUnit);
    setDraft(String(Number((base / factorOf(currentUnit)).toFixed(6))));
    setEditing(true);
  };

  const commit = () => {
    if (!cancelled.current) {
      const num = Number(draft);
      if (Number.isFinite(num) && num >= 0) {
        setParam(comp.id, paramKey, num * factor);
        if (unitSet && unitKey) setParam(comp.id, unitKey, unit);
      }
    }
    cancelled.current = false;
    setEditing(false);
  };

  if (editing) {
    const width = unitSet ? 132 : 64;
    return (
      <foreignObject x={textX - width / 2} y={textY - 16} width={width} height={24} onPointerDown={(e) => e.stopPropagation()}>
        <div
          className="canvas-value-editor"
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') {
              cancelled.current = true;
              setEditing(false);
              window.dispatchEvent(new Event('ecs:cancel-wire'));
              useCircuitStore.getState().setTool('select');
            }
          }}
        >
          <input
            className="canvas-value-input"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
          />
          {unitSet && (
            <span className="canvas-value-unit-wrap" onPointerDown={(e) => e.stopPropagation()}>
              <PopupSelect
                dense
                className="canvas-value-popup"
                minPanelWidth={90}
                maxPanelHeight={200}
                value={unit}
                options={unitSet.options.map((o) => ({ value: o.label, label: o.label }))}
                onChange={(next) => {
                  const num = Number(draft);
                  if (Number.isFinite(num)) setDraft(String(Number(((num * factorOf(unit)) / factorOf(next)).toFixed(6))));
                  setUnit(next);
                }}
                ariaLabel="单位"
              />
            </span>
          )}
        </div>
      </foreignObject>
    );
  }

  const text = value === undefined || value === '' ? '—' : `${display}${unitSet ? shownUnit : suffix}`;
  return (
    <text
      className="part-value part-value--strong"
      x={textX}
      y={textY}
      textAnchor="middle"
      transform={rotation ? `rotate(${rotation} ${textX} ${textY})` : undefined}
      onPointerDown={(e) => {
        e.stopPropagation();
        downPoint.current = { x: e.clientX, y: e.clientY };
        if (onSelect) onSelect(e);
        else useCircuitStore.getState().selectComponent(comp.id);
      }}
      onClick={
        openOnClick
          ? (e) => {
              const down = downPoint.current;
              if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) return;
              open(e);
            }
          : undefined
      }
      onDoubleClick={openOnClick ? undefined : open}
    >
      {text}
    </text>
  );
}

interface AssetTransform {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}

/** 把资产包大封装的引脚锚点对齐到画布器件引脚坐标。 */
function canvasAssetTransform(part: PartDef, asset: PartSvgAssets): AssetTransform | null {
  if (!asset.largePins || !asset.largeWidth) return null;
  if (part.pins.length !== asset.largePins.length) return null;
  for (const dir of ['left', 'right', 'up', 'down'] as const) {
    if (part.pins.filter((p) => p.dir === dir).length !== asset.largePins.filter((p) => p.side === dir).length) {
      return null;
    }
  }

  const pMinX = Math.min(...part.pins.map((p) => p.x));
  const pMaxX = Math.max(...part.pins.map((p) => p.x));
  const aMinX = Math.min(...asset.largePins.map((p) => p.x));
  const aMaxX = Math.max(...asset.largePins.map((p) => p.x));
  const pMinY = Math.min(...part.pins.map((p) => p.y));
  const pMaxY = Math.max(...part.pins.map((p) => p.y));
  const aMinY = Math.min(...asset.largePins.map((p) => p.y));
  const aMaxY = Math.max(...asset.largePins.map((p) => p.y));

  // 单侧引脚（如舵机）没有横向跨度，改用纵向跨度等比缩放。
  const scaleX = pMaxX > pMinX && aMaxX > aMinX ? (pMaxX - pMinX) / (aMaxX - aMinX) : null;
  const scaleY = pMaxY > pMinY && aMaxY > aMinY ? (pMaxY - pMinY) / (aMaxY - aMinY) : null;
  if (scaleX === null && scaleY === null) return null;
  const sx = scaleX ?? scaleY!;
  const sy = scaleY ?? scaleX!;
  return { sx, sy, tx: pMinX - aMinX * sx, ty: pMinY - aMinY * sy };
}

interface AssetOverlays {
  /** 资产坐标系内的叠加层，随大封装一起缩放 */
  asset?: ReactNode;
  /** 器件本地坐标内的叠加层 */
  part?: ReactNode;
}

/** 叠加层描边颜色：与大封装默认墨色一致（画布未定义 --eda-ink 时取回退色）。 */
const OVERLAY_INK = 'var(--eda-ink,#475569)';

/** 使用大封装的器件在画布上叠加运行状态；坐标与 [assetLayout.ts](file:///workspace/src/parts/assetLayout.ts) 一致。 */
function renderAssetOverlays(
  comp: Component,
  part: PartDef,
  pinLevels: Record<string, LogicLevel>,
  peripheral: PeripheralView | undefined,
  toggleKey?: (index: number) => void,
): AssetOverlays {
  const lv = (pin: string) => pinLevels[`${comp.id}:${pin}`];
  switch (comp.type) {
    case 'DIP_SWITCH': {
      const bits = Array.isArray(comp.state?.bits) ? (comp.state.bits as boolean[]) : [];
      const { slot, knob } = DIP_SWITCH_LAYOUT;
      return {
        part: part.pins
          .filter((pin) => pin.dir === 'left')
          .map((pin, index) => (
            <g
              key={pin.id}
              onPointerDown={(event) => {
                event.stopPropagation();
                toggleKey?.(index);
              }}
            >
              <rect x={slot.x} y={pin.y - slot.height / 2} width={slot.width} height={slot.height} fill="transparent" />
              <rect
                x={bits[index] ? knob.onX : knob.offX}
                y={pin.y - knob.height / 2}
                width={knob.width}
                height={knob.height}
                rx={1.5}
                fill={bits[index] ? 'var(--golden-chart-5)' : 'var(--golden-muted-foreground)'}
              />
            </g>
          )),
      };
    }
    case 'BAR_LED': {
      const { cell } = BAR_LED_LAYOUT;
      return {
        part: part.pins
          .filter((pin) => pin.dir === 'left')
          .map((pin) =>
            lv(pin.id) === 1 ? (
              <rect
                key={pin.id}
                x={cell.x}
                y={pin.y - cell.height / 2}
                width={cell.width}
                height={cell.height}
                rx={3}
                fill="var(--golden-chart-5)"
              />
            ) : null,
          ),
      };
    }
    case 'RELAY_DIGITAL': {
      const { pivot, no, nc } = RELAY_MODULE_LAYOUT;
      const target = lv('IN') === 1 ? no : nc;
      return {
        part: (
          <path d={`M${pivot.x} ${pivot.y}L${target.x} ${target.y}`} stroke={OVERLAY_INK} strokeWidth={2} fill="none" />
        ),
      };
    }
    case 'MOTOR_DC': {
      const { cx, cy, rotorRadius } = MOTOR_ASSET_LAYOUT;
      const spinning = lv('M+') === 1;
      return {
        asset: (
          <g>
            <path
              d={`M${cx} ${cy - rotorRadius}A${rotorRadius} ${rotorRadius} 0 0 1 ${cx + rotorRadius} ${cy}M${cx} ${cy + rotorRadius}A${rotorRadius} ${rotorRadius} 0 0 1 ${cx - rotorRadius} ${cy}`}
              stroke="var(--eda-accent,#F59E0B)"
              strokeWidth={2.4}
              fill="none"
            />
            {spinning && (
              <animateTransform
                attributeName="transform"
                attributeType="XML"
                type="rotate"
                from={`0 ${cx} ${cy}`}
                to={`360 ${cx} ${cy}`}
                dur="1s"
                repeatCount="indefinite"
              />
            )}
          </g>
        ),
      };
    }
    case 'STEPPER_MOTOR': {
      const { center, needle } = STEPPER_LAYOUT;
      const pattern = ['A', 'B', 'C', 'D'].findIndex((pin) => lv(pin) === 1);
      const rad = (((pattern < 0 ? 0 : pattern * 45) - 90) * Math.PI) / 180;
      return {
        part: (
          <>
            <path
              d={`M${center.x} ${center.y}L${center.x + Math.cos(rad) * needle} ${center.y + Math.sin(rad) * needle}`}
              stroke={OVERLAY_INK}
              strokeWidth={1.8}
              fill="none"
            />
            <text className="part-value" x={center.x} y={104} textAnchor="middle">
              {pattern < 0 ? 'STEP' : `相 ${'ABCD'[pattern]}`}
            </text>
          </>
        ),
      };
    }
    case 'TRAFFIC_LIGHT': {
      const { cx, r, lamps } = TRAFFIC_LIGHT_LAYOUT;
      return {
        part: lamps.map((lamp) => {
          const pin = part.pins.find((item) => item.id === lamp.pin);
          return pin && lv(lamp.pin) === 1 ? (
            <circle key={lamp.pin} cx={cx} cy={pin.y} r={r} fill={lamp.color} />
          ) : null;
        }),
      };
    }
    case 'SERVO': {
      const { center, horn } = SERVO_LAYOUT;
      const angle = peripheral?.servo?.angle ?? 0;
      return {
        part: (
          <>
            <g transform={`rotate(${angle} ${center.x} ${center.y})`}>
              <path d={`M${center.x} ${center.y}H${center.x + horn}`} stroke={OVERLAY_INK} strokeWidth={2} fill="none" />
              <circle cx={center.x + horn} cy={center.y} r={3.2} fill={OVERLAY_INK} />
            </g>
            <text className="part-value" x={center.x} y={87} textAnchor="middle">
              {angle.toFixed(0)}°
            </text>
          </>
        ),
      };
    }
    case 'SEVENSEG4': {
      const masks = peripheral?.sevenseg4?.digits ?? [0, 0, 0, 0];
      const { windowX, windowY, scale, offsetX, offsetY, dp } = SEVENSEG4_LAYOUT;
      return {
        part: [0, 1, 2, 3].map((digit) => {
          const mask = masks[digit] ?? 0;
          return (
            <g key={digit}>
              <g transform={`translate(${windowX(digit) + offsetX} ${windowY + offsetY}) scale(${scale})`}>
                {Object.values(SEGMENT_PATHS).map(
                  (d, index) =>
                    (mask & (1 << index)) !== 0 && <path key={d} d={d} fill="var(--eda-accent,#F59E0B)" />,
                )}
              </g>
              {(mask & 0x80) !== 0 && (
                <circle
                  cx={windowX(digit) + dp.dx}
                  cy={windowY + dp.dy}
                  r={dp.r}
                  fill="var(--eda-accent,#F59E0B)"
                />
              )}
            </g>
          );
        }),
      };
    }
    case 'BUTTON_NC':
    case 'SWITCH_SPDT':
    case 'IDEAL_SWITCH': {
      const arm = SWITCH_ARM_LAYOUT[comp.type];
      const onPosA =
        comp.type === 'BUTTON_NC'
          ? !comp.state?.pressed
          : comp.type === 'SWITCH_SPDT'
            ? Number(comp.params.position ?? 0) < 1
            : Boolean(comp.state?.closed);
      const end = onPosA ? arm.posA : arm.posB;
      return {
        part: (
          <path d={`M${arm.pivot.x} ${arm.pivot.y}L${end.x} ${end.y}`} stroke={OVERLAY_INK} strokeWidth={2} fill="none" />
        ),
      };
    }
    default:
      return {};
  }
}

/** 使用大封装的开关类器件在符号下方显示状态文字。 */
function switchStateText(comp: Component): string | null {
  switch (comp.type) {
    case 'SWITCH':
    case 'LOGIC_SWITCH':
    case 'RELAY':
    case 'IDEAL_SWITCH':
      return comp.state?.closed ? '1 / 闭合' : '0 / 断开';
    case 'BUTTON_NC':
      return comp.state?.pressed ? '断开' : '闭合';
    case 'SWITCH_SPDT':
      return Number(comp.params.position ?? 0) >= 1 ? '1 / 闭合' : '0 / 断开';
    default:
      return null;
  }
}

function stubLength(part: PartDef, dir: string): number {
  if (part.symbol === 'chip') return dir === 'left' || dir === 'right' ? 25 : 12;
  if (part.symbol === 'board') return dir === 'left' || dir === 'right' ? 14 : 12;
  if (part.symbol === 'sevenseg') return dir === 'left' ? 24 : 12;
  if (part.symbol === 'lcd' || part.symbol === 'keypad') return dir === 'left' || dir === 'right' ? 20 : 12;
  return 12;
}

export function PartView({
  comp,
  part,
  selected,
  selectedText,
  pinLevels,
  onPartPointerDown,
  onPinPointerDown,
  onTextPointerDown,
}: PartViewProps) {
  const renameComponent = useCircuitStore((s) => s.renameComponent);
  const peripherals = useSimStore((s) => s.peripherals);
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState(comp.label);
  const cx = part.width / 2;
  const cy = part.height / 2;
  const labelOffset = comp.labelOffset ?? { x: 0, y: 0 };
  const labelX = labelOffset.x;
  const labelY = -9 + labelOffset.y;
  const labelRotation = comp.labelRotation ?? 0;
  const valueOffset = comp.valueOffset ?? { x: 0, y: 0 };
  const valueRotation = comp.valueRotation ?? 0;
  const valueInfo = valueAnchor(comp, part);
  const valueX = valueInfo ? valueInfo.x + valueOffset.x : 0;
  const valueY = valueInfo ? valueInfo.y + valueOffset.y : 0;
  const labelWidth = estimateTextWidth(comp.label);
  const valueWidth = valueInfo ? estimateTextWidth(valueInfo.text) : 0;
  const labelMoved = Math.abs(labelOffset.x) + Math.abs(labelOffset.y) > 0.5;
  const valueMoved = Math.abs(valueOffset.x) + Math.abs(valueOffset.y) > 0.5;
  const ledLit =
    comp.type === 'LED' &&
    pinLevels[`${comp.id}:A`] === 1 &&
    (pinLevels[`${comp.id}:K`] === 0 ||
      pinLevels[`${comp.id}:K`] === 'z' ||
      pinLevels[`${comp.id}:K`] === undefined);
  const ledColor =
    comp.params.color === 'green'
      ? '#3f8f5f'
      : comp.params.color === 'amber'
        ? '#d99a2b'
        : comp.params.color === 'blue'
          ? '#4a6fd1'
          : '#d9503f';
  const ledAssetStyle =
    comp.type === 'LED'
      ? ({
          '--eda-soft': ledLit ? ledColor : undefined,
          '--eda-accent': ledLit ? ledColor : undefined,
        } as CSSProperties)
      : undefined;
  let transform = `translate(${comp.x} ${comp.y})`;
  if (comp.rot) transform += ` rotate(${comp.rot} ${cx} ${cy})`;
  if (comp.mirror) transform += ` translate(${part.width} 0) scale(-1 1)`;

  const simType = part.symbol === 'chip' || SIMPLE_GATE_TYPES.has(comp.type);
  const sim = simType ? simulationSymbol(comp.type) : undefined;
  const useSim = Boolean(sim);
  const asset = useSim ? undefined : partSvgAssets(comp.type);
  const assetTransform = asset ? canvasAssetTransform(part, asset) : null;
  const useAsset = Boolean(asset && assetTransform && asset.canvasLarge);
  const toggleKey = (index: number) => {
    if (comp.type === 'DIP_SWITCH') {
      const bits = Array.isArray(comp.state?.bits)
        ? [...(comp.state.bits as boolean[])]
        : Array.from({ length: 8 }, () => false);
      bits[index] = !bits[index];
      useCircuitStore.getState().toggleState(comp.id, 'bits', bits);
      return;
    }
    const keys = Array.isArray(comp.state?.keys) ? (comp.state.keys as number[]) : [];
    const next = keys.includes(index) ? keys.filter((k) => k !== index) : [...keys, index];
    useCircuitStore.getState().toggleState(comp.id, 'keys', next);
  };
  const body = useSim || useAsset ? null : renderBody(comp, part, pinLevels, peripherals[comp.id], toggleKey);
  const overlays = useAsset ? renderAssetOverlays(comp, part, pinLevels, peripherals[comp.id], toggleKey) : {};
  const switchText = useAsset ? switchStateText(comp) : null;

  return (
    <g
      transform={transform}
      className={`schematic-part schematic-part--${part.symbol} ${selected ? 'is-selected' : ''}`}
      data-component={comp.id}
      onPointerDown={(e) => onPartPointerDown(e, comp)}
    >
      <rect
        x={-6}
        y={-16}
        width={part.width + 12}
        height={part.height + 22}
        rx={10}
        fill="none"
        pointerEvents="all"
      />
      {useSim && sim ? (
        <g className="part-sim" dangerouslySetInnerHTML={{ __html: sim }} />
      ) : useAsset && asset && assetTransform && asset.canvasLarge ? (
        <g
          className={`part-asset ${comp.type === 'LED' && ledLit ? 'is-lit' : ''} ${overlays.part ? 'has-overlay' : ''}`}
          style={ledAssetStyle}
          transform={`translate(${assetTransform.tx} ${assetTransform.ty}) scale(${assetTransform.sx} ${assetTransform.sy})`}
        >
          <g dangerouslySetInnerHTML={{ __html: asset.canvasLarge }} />
          {overlays.asset}
        </g>
      ) : (
        body
      )}
      {overlays.part}
      {(comp.type === 'RESISTOR' || comp.type === 'POTENTIOMETER') && (
        <EditableValue
          comp={comp}
          paramKey="resistance"
          unitKey="resistanceUnit"
          unitSet={UNIT_SETS.resistance}
          x={comp.type === 'POTENTIOMETER' ? part.width / 2 - 14 : part.width / 2}
          y={part.height + 12}
          value={comp.params.resistance}
          offset={valueOffset}
          rotation={valueRotation}
          onSelect={(e) => onTextPointerDown(e, comp, 'value')}
        />
      )}
      {comp.type === 'POTENTIOMETER' && (
        <EditableValue
          comp={comp}
          paramKey="position"
          suffix="%"
          x={part.width / 2 + 22}
          y={part.height + 12}
          value={comp.params.position ?? 50}
          openOnClick
          offset={valueOffset}
          rotation={valueRotation}
          onSelect={(e) => onTextPointerDown(e, comp, 'value')}
        />
      )}
      {(comp.type === 'CAPACITOR' || comp.type === 'ELECTROLYTIC') && (
        <EditableValue
          comp={comp}
          paramKey="capacitance"
          unitKey="capacitanceUnit"
          unitSet={UNIT_SETS.capacitance}
          x={part.width / 2}
          y={part.height + 12}
          value={comp.params.capacitance}
          offset={valueOffset}
          rotation={valueRotation}
          onSelect={(e) => onTextPointerDown(e, comp, 'value')}
        />
      )}
      {comp.type === 'INDUCTOR' && (
        <EditableValue
          comp={comp}
          paramKey="inductance"
          unitKey="inductanceUnit"
          unitSet={UNIT_SETS.inductance}
          x={part.width / 2}
          y={part.height + 12}
          value={comp.params.inductance}
          offset={valueOffset}
          rotation={valueRotation}
          onSelect={(e) => onTextPointerDown(e, comp, 'value')}
        />
      )}
      {comp.type === 'CLOCK' && (
        <EditableValue
          comp={comp}
          paramKey="freq"
          unitKey="freqUnit"
          unitSet={UNIT_SETS.freq}
          x={42}
          y={62}
          value={comp.params.freq}
          offset={valueOffset}
          rotation={valueRotation}
          onSelect={(e) => onTextPointerDown(e, comp, 'value')}
        />
      )}
      {useAsset && comp.type === 'BATTERY' && (
        <text className="part-value" x={part.width / 2} y={part.height + 12} textAnchor="middle">
          {formatValue(comp.params.voltage, 'V')}
        </text>
      )}
      {useAsset && (comp.type === 'SIGNAL_SRC' || comp.type === 'AC_3PH') && (
        <text className="part-value" x={part.width / 2} y={part.height + 12} textAnchor="middle">
          {formatValue(comp.params.amplitude, 'V')} / {formatValue(comp.params.frequency, 'Hz')}
        </text>
      )}
      {useAsset && comp.type === 'TRANSFORMER' && (
        <text className="part-value" x={part.width / 2} y={part.height + 12} textAnchor="middle">
          N2/N1 {formatValue(comp.params.ratio, '')}
        </text>
      )}
      {switchText && (
        <text className="part-value" x={part.width / 2} y={part.height + 12} textAnchor="middle">
          {switchText}
        </text>
      )}
      {editingLabel ? (
        <foreignObject
          x={labelX - 8}
          y={labelY - 17}
          width={Math.max(82, comp.label.length * 8 + 26)}
          height={22}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="canvas-value-editor" onPointerDown={(e) => e.stopPropagation()}>
            <input
              className="canvas-value-input"
              autoFocus
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onBlur={() => {
                const next = labelDraft.trim();
                if (next && next !== comp.label) renameComponent(comp.id, next);
                setEditingLabel(false);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  const next = labelDraft.trim();
                  if (next && next !== comp.label) renameComponent(comp.id, next);
                  setEditingLabel(false);
                }
                if (e.key === 'Escape') {
                  setLabelDraft(comp.label);
                  setEditingLabel(false);
                  window.dispatchEvent(new Event('ecs:cancel-wire'));
                  useCircuitStore.getState().setTool('select');
                }
              }}
            />
          </div>
        </foreignObject>
      ) : (
        <text
          className="part-label"
          x={labelX}
          y={labelY}
          transform={labelRotation ? `rotate(${labelRotation} ${labelX} ${labelY})` : undefined}
          onPointerDown={(e) => {
            e.stopPropagation();
            onTextPointerDown(e, comp, 'label');
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setLabelDraft(comp.label);
            setEditingLabel(true);
          }}
        >
          {comp.label}
        </text>
      )}
      {part.pins.map((pin) => {
        const level = pinLevels[`${comp.id}:${pin.id}`] ?? 'z';
        const levelClass = LEVEL_CLASS[String(level)] ?? 'float';
        const len = stubLength(part, pin.dir);
        let x2 = pin.x;
        let y2 = pin.y;
        if (pin.dir === 'left') x2 = pin.x + len;
        if (pin.dir === 'right') x2 = pin.x - len;
        if (pin.dir === 'up') y2 = pin.y + len;
        if (pin.dir === 'down') y2 = pin.y - len;
        const label = isLabeled(part);
        const showPinGraphics = !useSim && !useAsset;
        return (
          <g key={pin.id} className="pin">
            {showPinGraphics && (
              <line x1={pin.x} y1={pin.y} x2={x2} y2={y2} className={`pin-line pin-line--${levelClass}`} />
            )}
            <circle
              cx={pin.x}
              cy={pin.y}
              r={3.6}
              className={`pin-dot pin-dot--${levelClass}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onPinPointerDown(e, comp, pin.id);
              }}
            >
              <title>{`${comp.label}.${pin.number ?? pin.id} · ${pin.name} → ${String(level).toUpperCase()}`}</title>
            </circle>
            {showPinGraphics && label && pin.number && (
              <text
                className="pin-number"
                x={pin.dir === 'left' ? pin.x + 9 : pin.x - 9}
                y={pin.y - 5}
                textAnchor={pin.dir === 'left' ? 'start' : 'end'}
              >
                {pin.number}
              </text>
            )}
            {showPinGraphics && label && part.symbol !== 'sevenseg' && (
              <text
                className="pin-name"
                x={pin.dir === 'left' ? pin.x + 20 : pin.x - 20}
                y={pin.y + 2.6}
                textAnchor={pin.dir === 'left' ? 'start' : 'end'}
              >
                {pin.name}
              </text>
            )}
          </g>
        );
      })}
      {selectedText === 'label' && !editingLabel && (
        <>
          {labelMoved && <line className="text-leader" x1={labelX} y1={labelY} x2={cx} y2={cy} />}
          <g transform={labelRotation ? `rotate(${labelRotation} ${labelX} ${labelY})` : undefined}>
            <rect
              className="text-selected"
              x={labelX - 2}
              y={labelY - 10}
              width={labelWidth}
              height={13}
              rx={3}
              pointerEvents="none"
            />
          </g>
        </>
      )}
      {selectedText === 'value' && valueInfo && (
        <>
          {valueMoved && <line className="text-leader" x1={valueX} y1={valueY} x2={cx} y2={cy} />}
          <g transform={valueRotation ? `rotate(${valueRotation} ${valueX} ${valueY})` : undefined}>
            <rect
              className="text-selected"
              x={valueX - valueWidth / 2}
              y={valueY - 10}
              width={valueWidth}
              height={13}
              rx={3}
              pointerEvents="none"
            />
          </g>
        </>
      )}
      {selected && !editingLabel && (
        <rect
          x={0}
          y={0}
          width={part.width}
          height={part.height}
          rx={8}
          className="part-selected"
          pointerEvents="none"
        />
      )}
    </g>
  );
}

function renderBody(
  comp: Component,
  part: PartDef,
  pinLevels: Record<string, LogicLevel>,
  peripheral?: PeripheralView,
  toggleKey?: (index: number) => void,
) {
  const lv = (pin: string) => pinLevels[`${comp.id}:${pin}`];
  const litColor = 'var(--golden-chart-5)';

  switch (part.symbol) {
    case 'chip':
      return (
        <>
          <rect x={25} y={10} width={part.width - 50} height={part.height - 20} rx={9} className="chip-body" />
          <path d={`M${part.width / 2 - 7} 10 a7 7 0 0 0 14 0`} className="chip-notch" />
          <text className="chip-type" x={part.width / 2} y={24} textAnchor="middle">
            {part.name}
          </text>
        </>
      );
    case 'board':
      return (
        <>
          <rect x={14} y={10} width={part.width - 28} height={part.height - 20} rx={14} className="board-body" />
          <rect x={14} y={10} width={part.width - 28} height={40} rx={14} className="board-head" />
          <text className="board-title" x={part.width / 2} y={34} textAnchor="middle">
            {part.name}
          </text>
          <text className="board-sub" x={part.width / 2} y={62} textAnchor="middle">
            {part.subtitle}
          </text>
          {comp.type === 'MCU51' && (
            <g className="board-leds">
              {Array.from({ length: 8 }).map((_, i) => (
                <circle key={i} cx={part.width / 2 - 42 + i * 12} cy={part.height - 24} r={3.2} className="board-led" />
              ))}
            </g>
          )}
          {comp.type === 'STM32' && (
            <g className="board-leds">
              <circle cx={part.width - 34} cy={54} r={3.6} className={lv('PC13') === 1 ? 'board-led is-on' : 'board-led'} />
              <text className="board-led-label" x={part.width - 46} y={57} textAnchor="end">
                PC13
              </text>
            </g>
          )}
        </>
      );
    case 'sevenseg': {
      const cathode = comp.params.common === 'cathode';
      const on = (seg: string) => {
        const level = lv(seg);
        return cathode ? level === 1 : level === 0;
      };
      return (
        <>
          <rect x={22} y={12} width={76} height={part.height - 24} rx={10} className="sevenseg-body" />
          {Object.entries(SEGMENT_PATHS).map(([key, path]) => (
            <path key={key} d={path} fill={on(key) ? litColor : 'var(--golden-border)'} className="sevenseg-seg" />
          ))}
          <circle
            cx={SEGMENT_DP.cx}
            cy={SEGMENT_DP.cy}
            r={SEGMENT_DP.r}
            fill={on('dp') ? litColor : 'var(--golden-border)'}
          />
          <text className="sevenseg-type" x={60} y={part.height - 8} textAnchor="middle">
            {comp.params.common === 'cathode' ? 'CC' : 'CA'}
          </text>
        </>
      );
    }
    case 'sevenseg4': {
      const masks = peripheral?.sevenseg4?.digits ?? [0, 0, 0, 0];
      return (
        <>
          <rect x={20} y={8} width={part.width - 40} height={part.height - 16} rx={10} className="sevenseg-body" />
          {Array.from({ length: 4 }).map((_, digit) => {
            const mask = masks[digit] ?? 0;
            const on = (index: number) => (mask & (1 << index)) !== 0;
            const x = 26 + digit * 52;
            return (
              <g key={digit} transform={`translate(${x} 16) scale(0.56)`}>
                {Object.entries(SEGMENT_PATHS).map(([key, path], index) => (
                  <path
                    key={key}
                    d={path}
                    fill={on(index) ? litColor : 'var(--golden-border)'}
                    className="sevenseg-seg"
                  />
                ))}
                <circle
                  cx={SEGMENT_DP.cx}
                  cy={SEGMENT_DP.cy}
                  r={SEGMENT_DP.r}
                  fill={on(7) ? litColor : 'var(--golden-border)'}
                />
              </g>
            );
          })}
          <text className="sevenseg-type" x={part.width / 2} y={part.height - 6} textAnchor="middle">
            CC · SCAN
          </text>
        </>
      );
    }
    case 'servo': {
      const angle = peripheral?.servo?.angle ?? 0;
      return (
        <>
          <rect x={20} y={16} width={66} height={58} rx={7} className="keypad-body" />
          <circle cx={53} cy={45} r={18} className="passive-body" />
          <g className="servo-horn" style={{ transform: `rotate(${angle}deg)` }}>
            <path d="M53 45 H95" className="passive-body" />
            <circle cx={95} cy={45} r={3.4} className="passive-joint" />
          </g>
          <text className="part-value" x={53} y={86} textAnchor="middle">
            {angle.toFixed(0)}°
          </text>
        </>
      );
    }
    case 'and':
      return (
        <>
          <path d="M10 8H38Q64 8 64 28Q64 48 38 48H10Z" className="gate-body" />
          <text className="gate-label" x={30} y={31}>
            &amp;
          </text>
        </>
      );
    case 'or':
      return (
        <>
          <path d="M10 8Q20 28 10 48Q34 48 64 28Q34 8 10 8Z" className="gate-body" />
          <text className="gate-label" x={30} y={31}>
            ≥1
          </text>
        </>
      );
    case 'not':
      return (
        <>
          <path d="M12 8L50 28L12 48Z" className="gate-body" />
          <circle cx={54} cy={28} r={4} className="gate-bubble" />
        </>
      );
    case 'xor':
      return (
        <>
          <path d="M10 8Q20 28 10 48Q34 48 64 28Q34 8 10 8Z" className="gate-body" />
          <path d="M4 8Q14 28 4 48" className="gate-body" />
          <text className="gate-label" x={30} y={31}>
            =1
          </text>
        </>
      );
    case 'xnor':
      return (
        <>
          <path d="M10 8Q20 28 10 48Q34 48 64 28Q34 8 10 8Z" className="gate-body" />
          <path d="M4 8Q14 28 4 48" className="gate-body" />
          <circle cx={68} cy={28} r={4.5} className="gate-bubble" />
          <text className="gate-label" x={30} y={31}>
            =1
          </text>
        </>
      );
    case 'nand':
      return (
        <>
          <path
            d="M10 8 L38 8 Q64 8 64 28 Q64 48 38 48 L10 48 Z"
            className="gate-body"
          />
          <circle cx={68} cy={28} r={4.5} className="gate-bubble" />
          <text className="gate-label" x={30} y={31}>
            &amp;
          </text>
        </>
      );
    case 'resistor':
      return (
        <>
          <path
            d="M0 14 H18 L22 6 L30 22 L38 6 L46 22 L54 6 L62 22 L66 14 H84"
            className="passive-lead"
          />
        </>
      );
    case 'capacitor':
      return (
        <>
          <path d="M0 20 H32 M52 20 H84" className="passive-lead" />
          <path d="M32 6 V34 M52 6 V34" className="passive-body" />
        </>
      );
    case 'electrolytic':
      return (
        <>
          <path d="M0 20 H32 M52 20 H84" className="passive-lead" />
          <path d="M32 6 V34" className="passive-body" />
          <path d="M56 6 Q48 20 56 34" className="passive-body" />
          <path d="M24 8 H34 M29 3 V13" className="passive-lead" />
        </>
      );
    case 'potentiometer':
      return (
        <>
          <path d="M0 28 H24 M60 28 H84" className="passive-lead" />
          <rect x={24} y={20} width={36} height={16} rx={2} className="passive-body" />
          <path d="M42 0 V14" className="passive-lead" />
          <path d="M37 12 L42 20 L47 12 Z" className="passive-body" />
        </>
      );
    case 'inductor': {
      const y = comp.type === 'POWER_LOAD' ? 20 : 14;
      return (
        <>
          <path d={`M0 ${y} H18`} className="passive-lead" />
          <path
            d={`M18 ${y} A6 8 0 0 1 30 ${y} A6 8 0 0 1 42 ${y} A6 8 0 0 1 54 ${y} A6 8 0 0 1 66 ${y}`}
            className="passive-body"
          />
          <path d={`M66 ${y} H84`} className="passive-lead" />
        </>
      );
    }
    case 'diode':
    case 'led': {
      const lit =
        comp.type === 'LED' &&
        lv('A') === 1 &&
        (lv('K') === 0 || lv('K') === 'z' || lv('K') === undefined);
      const color =
        comp.params.color === 'green'
          ? '#3f8f5f'
          : comp.params.color === 'amber'
            ? '#d99a2b'
            : comp.params.color === 'blue'
              ? '#4a6fd1'
              : '#d9503f';
      return (
        <>
          <path d={comp.type === 'LED' ? 'M0 20 H24 M58 20 H80' : 'M0 20 H22 M62 20 H84'} className="passive-lead" />
          <path d="M24 6 L56 20 L24 34 Z" fill={lit ? color : 'none'} className="passive-body" />
          <path d="M56 6 V34" className="passive-body" />
          {comp.type === 'LED' && (
            <g className="led-arrows" fill={lit ? color : 'var(--golden-muted-foreground)'}>
              <path d="M56 10 L64 2 M68 10 L76 2" stroke="currentColor" strokeWidth={1.4} fill="none" />
              <path d="M64 2 l-3 1 l1 3 z" />
              <path d="M76 2 l-3 1 l1 3 z" />
            </g>
          )}
        </>
      );
    }
    case 'source':
      return (
        <>
          <path d="M0 26 H22 M62 26 H84" className="passive-lead" />
          <circle cx={42} cy={26} r={20} className="source-body" />
          <text className="source-sign" x={52} y={20} textAnchor="middle">
            +
          </text>
          <text className="source-sign" x={32} y={34} textAnchor="middle">
            −
          </text>
          <text className="part-value" x={42} y={56} textAnchor="middle">
            {formatValue(comp.params.voltage, 'V')}
          </text>
        </>
      );
    case 'acsource':
      return (
        <>
          <path d="M42 0 V17 M42 64 V47" className="passive-lead" />
          <circle cx={42} cy={32} r={15} className="source-body" />
          <path d="M29 32 Q34 21 39 32 T49 32 T57 32" className="clock-wave" />
          <text className="source-sign" x={54} y={14} textAnchor="middle">+</text>
          <text className="source-sign" x={30} y={54} textAnchor="middle">−</text>
          <text className="part-value" x={42} y={part.height + 12} textAnchor="middle">
            {formatValue(comp.params.amplitude, 'V')} / {formatValue(comp.params.frequency, 'Hz')}
          </text>
        </>
      );
    case 'transformer':
      return (
        <>
          <path d="M0 26 H36 M0 70 H36 M88 26 H124 M88 70 H124" className="passive-lead" />
          <path
            d="M36 26 C24 30 24 38 36 40 C24 44 24 52 36 54 C24 58 24 66 36 68"
            className="passive-body"
          />
          <path
            d="M88 26 C100 30 100 38 88 40 C100 44 100 52 88 54 C100 58 100 66 88 68"
            className="passive-body"
          />
          <path d="M58 18 V78 M66 18 V78" className="passive-lead" />
          <text className="part-value" x={62} y={92} textAnchor="middle">
            N2/N1 {formatValue(comp.params.ratio, '')}
          </text>
        </>
      );
    case 'ac3ph':
      return (
        <>
          <path d="M0 22 H32 M0 60 H32 M0 98 H32 M88 60 H120" className="passive-lead" />
          <rect x={30} y={12} width={60} height={96} rx={10} className="source-body" />
          {[0, 1, 2].map((phase) => (
            <path
              key={phase}
              d={`M38 ${34 + phase * 26} q5 -10 10 0 t10 0 t10 0 t10 0`}
              className="clock-wave"
              style={{ transform: `translateY(${phase * 2}px)` }}
            />
          ))}
          <text className="part-value" x={60} y={102} textAnchor="middle">
            {formatValue(comp.params.amplitude, 'V')} / {formatValue(comp.params.frequency, 'Hz')}
          </text>
          <text className="part-value" x={8} y={18}>A</text>
          <text className="part-value" x={8} y={56}>B</text>
          <text className="part-value" x={8} y={94}>C</text>
        </>
      );
    case 'pulse':
      return (
        <>
          <path d="M52 0 V8 M52 66 V58" className="passive-lead" />
          <rect x={12} y={8} width={80} height={50} rx={6} className="clock-body" />
          <path d="M20 44 H32 V22 H46 V44 H60 V22 H74 V44 H84" className="clock-wave" />
          <text className="part-value" x={52} y={part.height + 12} textAnchor="middle">
            {formatValue(comp.params.period, 'µs')} · {formatValue(comp.params.duty, '%')}
          </text>
        </>
      );
    case 'mosfet':
    case 'pmos': {
      const isP = comp.type === 'PMOS_POWER';
      return (
        <>
          <path d="M42 0 V14 M0 38 H22 M42 72 V56" className="passive-lead" />
          <path d="M22 18 V58" className="passive-body" />
          <path d="M34 16 H42 M34 32 H42 M34 48 H42" className="passive-lead" />
          <path d="M34 16 V48" className="passive-body" />
          <path d="M34 32 L42 27 V37 Z" className="passive-body" fill="currentColor" />
          <path d="M42 56 H68 V14 H42" className="passive-lead" />
          <path d="M62 34 L70 42 L62 50 Z" className="passive-body" />
          <path d="M70 34 V50" className="passive-body" />
          <text className="part-value" x={42} y={66} textAnchor="middle">
            {isP ? 'P' : 'N'}-MOS
          </text>
        </>
      );
    }
    case 'bjt': {
      const npn = comp.type === 'NPN';
      return (
        <>
          <path d="M0 30 H30" className="passive-lead" />
          <path d="M30 16 V44" className="passive-body" />
          <path d="M30 24 L58 10 H84" className="passive-lead" />
          <path d="M30 36 L58 50 H84" className="passive-lead" />
          <path d={npn ? 'M54 48.5 L42.7 46.6 L45.7 40.6 Z' : 'M48 58.5 L56.5 59.9 L54.1 64.6 Z'} className="passive-body" fill="currentColor" />
          <text className="part-value" x={20} y={56} textAnchor="middle">
            {npn ? 'NPN' : 'PNP'}
          </text>
        </>
      );
    }
    case 'motor': {
      const spinning = comp.type === 'MOTOR_DC' && lv('M+') === 1;
      return (
        <>
          <path d="M0 30 H26 M58 30 H84" className="passive-lead" />
          <circle cx={42} cy={30} r={16} className="passive-body" />
          <g className={spinning ? 'motor-rotor is-spinning' : 'motor-rotor'}>
            <path d="M42 30 V15 M42 30 L55 37" className="passive-body" />
          </g>
          <text className="part-value" x={42} y={58} textAnchor="middle">
            {spinning ? 'RUN' : 'M'}
          </text>
        </>
      );
    }
    case 'dipswitch': {
      const bits = Array.isArray(comp.state?.bits) ? (comp.state.bits as boolean[]) : [];
      return (
        <>
          <rect x={18} y={8} width={74} height={104} rx={6} className="keypad-body" />
          {Array.from({ length: 8 }).map((_, i) => {
            const on = Boolean(bits[i]);
            return (
              <g
                key={i}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  toggleKey?.(i);
                }}
              >
                <rect x={24} y={14 + i * 12} width={62} height={9} rx={2} className="passive-body" />
                <rect
                  x={on ? 56 : 28}
                  y={16 + i * 12}
                  width={24}
                  height={5}
                  rx={2}
                  fill={on ? 'var(--golden-chart-5)' : 'var(--golden-muted-foreground)'}
                />
                <text className="part-value" x={20} y={21 + i * 12} textAnchor="end">
                  {i + 1}
                </text>
              </g>
            );
          })}
        </>
      );
    }
    case 'barled':
      return (
        <>
          <rect x={16} y={8} width={36} height={174} rx={5} className="keypad-body" />
          {Array.from({ length: 10 }).map((_, i) => {
            const on = lv(`IN${i + 1}`) === 1;
            return (
              <rect
                key={i}
                x={22}
                y={14 + i * 17}
                width={24}
                height={11}
                rx={3}
                fill={on ? 'var(--golden-chart-5)' : 'var(--golden-muted)'}
                stroke="var(--golden-border)"
                strokeWidth={0.8}
              />
            );
          })}
        </>
      );
    case 'relay': {
      const on = lv('IN') === 1;
      return (
        <>
          <rect x={18} y={10} width={74} height={70} rx={6} className="keypad-body" />
          <rect x={28} y={20} width={28} height={40} rx={4} className="passive-body" />
          <text className="part-value" x={42} y={46} textAnchor="middle">K</text>
          <circle cx={72} cy={26} r={2.5} className="passive-joint" />
          <circle cx={72} cy={58} r={2.5} className="passive-joint" />
          <path
            d={on ? 'M72 26 L72 40 L96 40' : 'M72 26 L84 18 L96 58'}
            className="passive-body"
          />
          <text className="part-value" x={96} y={12} textAnchor="end">{on ? 'NO' : 'NC'}</text>
        </>
      );
    }
    case 'stepper': {
      const pattern = ['A', 'B', 'C', 'D'].findIndex((pin) => lv(pin) === 1);
      const angle = (pattern < 0 ? 0 : pattern * 45) - 90;
      const rad = (angle * Math.PI) / 180;
      return (
        <>
          <circle cx={55} cy={55} r={34} className="passive-body" />
          <circle cx={55} cy={55} r={22} className="passive-body" />
          <path
            d={`M55 55 L${55 + Math.cos(rad) * 20} ${55 + Math.sin(rad) * 20}`}
            className="passive-body"
          />
          <text className="part-value" x={55} y={100} textAnchor="middle">
            {pattern < 0 ? 'STEP' : `相 ${'ABCD'[pattern]}`}
          </text>
        </>
      );
    }
    case 'trafficlight':
      return (
        <>
          <rect x={14} y={8} width={42} height={124} rx={8} className="keypad-body" />
          {[
            { pin: 'R', y: 30, color: '#F87171' },
            { pin: 'Y', y: 70, color: '#FBBF24' },
            { pin: 'G', y: 110, color: '#34D399' },
          ].map((lamp) => (
            <circle
              key={lamp.pin}
              cx={35}
              cy={lamp.y}
              r={12}
              fill={lv(lamp.pin) === 1 ? lamp.color : 'var(--golden-muted)'}
              stroke="var(--golden-border)"
              strokeWidth={0.9}
            />
          ))}
        </>
      );
    case 'scr':
      return (
        <>
          <path d="M42 0 V22 M42 48 V84 M0 60 H22 V42" className="passive-lead" />
          <path d="M28 22 L56 22 L42 48 Z" className="passive-body" />
          <path d="M56 22 V16 H64" className="passive-lead" />
          <text className="part-value" x={42} y={78} textAnchor="middle">
            SCR
          </text>
        </>
      );
    case 'switch': {
      const pressed = Boolean(comp.state?.pressed);
      const closed =
        comp.type === 'BUTTON'
          ? pressed
          : comp.type === 'BUTTON_NC'
            ? !pressed
            : Boolean(comp.state?.closed);
      const label =
        comp.type === 'BUTTON'
          ? pressed
            ? '按下'
            : '松开'
          : comp.type === 'BUTTON_NC'
            ? pressed
              ? '断开'
              : '闭合'
            : closed
              ? '1 / 闭合'
              : '0 / 断开';
      return (
        <>
          <path d="M0 20 H22 M58 20 H84" className="passive-lead" />
          <circle cx={22} cy={20} r={3} className="passive-joint" />
          <circle cx={58} cy={20} r={3} className="passive-joint" />
          <path d={closed ? 'M22 20 L58 20' : 'M22 20 L52 6'} className="passive-body" />
          <text className="part-value" x={42} y={38} textAnchor="middle">
            {label}
          </text>
        </>
      );
    }
    case 'buzzer': {
      const sounding = lv('IN') === 1;
      return (
        <>
          <circle cx={40} cy={32} r={17} className="buzzer-body" />
          <path d="M24 22 Q16 32 24 42" className={sounding ? 'buzzer-wave is-on' : 'buzzer-wave'} />
          <path d="M56 22 Q64 32 56 42" className={sounding ? 'buzzer-wave is-on' : 'buzzer-wave'} />
          <text className="part-value" x={40} y={56} textAnchor="middle">
            {sounding ? '发声' : '静音'}
          </text>
        </>
      );
    }
    case 'probe': {
      const level = String(lv('IN') ?? 'z').toUpperCase();
      return (
        <>
          <path d="M16 27 L34 13 L52 27 L34 41 Z" className="probe-body" />
          <circle cx={34} cy={27} r={4} className={`probe-dot probe-dot--${level === '1' ? 'high' : level === '0' ? 'low' : 'float'}`} />
          <text className="probe-value" x={34} y={52} textAnchor="middle">
            {level === 'Z' ? '高阻' : level}
          </text>
        </>
      );
    }
    case 'clock':
      return (
        <>
          <rect x={12} y={10} width={60} height={44} rx={8} className="clock-body" />
          <path d="M22 38 H30 V20 H42 V38 H54 V20 H62" className="clock-wave" />
        </>
      );
    case 'lcd': {
      const rawLines = peripheral?.lcd?.lines ?? ['LCD1602', 'READY'];
      const displayOn = peripheral?.lcd?.displayOn ?? true;
      const lines = [0, 1].map((row) => {
        const text = (rawLines[row] ?? '').slice(0, 16).padEnd(16, ' ');
        return text.replace(/[^\x20-\x7e\u00a0-\uffff]/g, ' ');
      });
      return (
        <>
          <rect x={16} y={12} width={308} height={296} rx={12} className="lcd-body" />
          <rect x={46} y={28} width={266} height={104} rx={5} className="lcd-screen" />
          {lines.map((line, row) => (
            <text
              key={row}
              x={56}
              y={65 + row * 44}
              className="lcd-line"
              opacity={displayOn ? 1 : 0.35}
              xmlSpace="preserve"
            >
              {line}
            </text>
          ))}
          <circle cx={302} cy={152} r={4} className="lcd-dot" />
          <text className="lcd-brand" x={296} y={176} textAnchor="end">
            LCD1602
          </text>
          <text className="lcd-brand" x={296} y={196} textAnchor="end">
            HD44780 · {comp.params.mode === '4bit' ? '4-BIT' : '8-BIT'}
          </text>
        </>
      );
    }
    case 'keypad': {
      const keys = Array.isArray(comp.state?.keys) ? (comp.state.keys as number[]) : [];
      const labels = ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'];
      return (
        <>
          <rect x={10} y={14} width={180} height={172} rx={9} className="keypad-body" />
          {labels.map((label, index) => {
            const row = Math.floor(index / 4);
            const col = index % 4;
            const active = keys.includes(index);
            return (
              <g
                key={label}
                className="keypad-key"
                onPointerDown={(event) => {
                  event.stopPropagation();
                  toggleKey?.(index);
                }}
              >
                <rect
                  x={24 + col * 40}
                  y={30 + row * 34}
                  width={34}
                  height={27}
                  rx={5}
                  className={`keypad-btn ${active ? 'is-active' : ''}`}
                />
                <text className="keypad-label" x={41 + col * 40} y={48 + row * 34} textAnchor="middle">
                  {label}
                </text>
              </g>
            );
          })}
          <text className="part-value" x={100} y={182} textAnchor="middle">
            点击按键切换
          </text>
        </>
      );
    }
    case 'power-vcc':
      return (
        <>
          <path d="M22 40 V18" className="power-lead" />
          <path d="M10 18 H34" className="power-bar" />
          <path d="M16 10 H28" className="power-bar" />
          <text className="power-text" x={22} y={4} textAnchor="middle">
            VCC
          </text>
        </>
      );
    case 'power-gnd':
      return (
        <>
          <path d="M22 0 V22" className="power-lead" />
          <path d="M8 22 H36" className="power-bar" />
          <path d="M13 29 H31" className="power-bar" />
          <path d="M18 36 H26" className="power-bar" />
        </>
      );
    default:
      return <rect x={0} y={0} width={part.width} height={part.height} rx={6} className="chip-body" />;
  }
}

function formatValue(value: number | string | undefined, unit: string): string {
  if (value === undefined || value === '') return '—';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  if (Math.abs(num) >= 1000) return `${num}`;
  return `${num}${unit}`;
}
