import type { CircuitDoc } from '../model/types';
import { getPart } from '../parts/registry';
import { boundsOf } from './geometry';

export type AlignMode = 'left' | 'right' | 'top' | 'bottom';
export type DistributeMode = 'horizontal' | 'vertical';

export interface ComponentMove {
  id: string;
  x: number;
  y: number;
}

type LayoutTarget = {
  id: string;
  x: number;
  y: number;
  bx: number;
  by: number;
  bw: number;
  bh: number;
};

function collectTargets(doc: CircuitDoc, ids: string[]): LayoutTarget[] {
  const wanted = new Set(ids);
  const targets: LayoutTarget[] = [];
  for (const comp of doc.components) {
    if (!wanted.has(comp.id)) continue;
    const part = getPart(comp.type);
    if (!part) continue;
    const bounds = boundsOf(comp, part);
    targets.push({
      id: comp.id,
      x: comp.x,
      y: comp.y,
      bx: bounds.x,
      by: bounds.y,
      bw: bounds.width,
      bh: bounds.height,
    });
  }
  return targets;
}

/** 按选区包围盒计算每个器件的目标坐标（至少 2 个器件）。 */
export function computeAlignMoves(doc: CircuitDoc, ids: string[], mode: AlignMode): ComponentMove[] {
  const targets = collectTargets(doc, ids);
  if (targets.length < 2) return [];
  const minX = Math.min(...targets.map((t) => t.bx));
  const maxX = Math.max(...targets.map((t) => t.bx + t.bw));
  const minY = Math.min(...targets.map((t) => t.by));
  const maxY = Math.max(...targets.map((t) => t.by + t.bh));
  return targets.map((t) => {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = minX - t.bx;
    else if (mode === 'right') dx = maxX - (t.bx + t.bw);
    else if (mode === 'top') dy = minY - t.by;
    else dy = maxY - (t.by + t.bh);
    return { id: t.id, x: Math.round(t.x + dx), y: Math.round(t.y + dy) };
  });
}

/** 按包围盒边缘计算等间距分布（至少 3 个器件，首尾保持不动）。 */
export function computeDistributeMoves(doc: CircuitDoc, ids: string[], mode: DistributeMode): ComponentMove[] {
  const targets = collectTargets(doc, ids);
  if (targets.length < 3) return [];
  const horizontal = mode === 'horizontal';
  const sorted = [...targets].sort((a, b) =>
    horizontal ? a.bx - b.bx || a.by - b.by : a.by - b.by || a.bx - b.bx,
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const start = horizontal ? first.bx : first.by;
  const end = horizontal ? last.bx + last.bw : last.by + last.bh;
  const totalSize = sorted.reduce((sum, item) => sum + (horizontal ? item.bw : item.bh), 0);
  const gap = (end - start - totalSize) / (sorted.length - 1);
  const moves: ComponentMove[] = [];
  let cursor = horizontal ? first.bx + first.bw : first.by + first.bh;
  for (let i = 1; i < sorted.length - 1; i += 1) {
    const item = sorted[i];
    const size = horizontal ? item.bw : item.bh;
    const nextStart = cursor + gap;
    if (horizontal) {
      moves.push({ id: item.id, x: Math.round(item.x + (nextStart - item.bx)), y: item.y });
    } else {
      moves.push({ id: item.id, x: item.x, y: Math.round(item.y + (nextStart - item.by)) });
    }
    cursor = nextStart + size;
  }
  return moves;
}
