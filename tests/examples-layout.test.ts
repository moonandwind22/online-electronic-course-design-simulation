import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../src/examples';
import { getPart } from '../src/parts/registry';
import { boundsOf, polylineMidpoint } from '../src/lib/geometry';
import type { Point } from '../src/model/types';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - 0.01 &&
  a.x + a.width > b.x + 0.01 &&
  a.y < b.y + b.height - 0.01 &&
  a.y + a.height > b.y + 0.01;

/** Liang–Barsky：线段是否穿过矩形内部。 */
function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - r.x, r.x + r.width - a.x, a.y - r.y, r.y + r.height - a.y];
  for (let i = 0; i < 4; i += 1) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function collinearOverlap(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const aHoriz = Math.abs(a1.y - a2.y) < 0.01;
  const bHoriz = Math.abs(b1.y - b2.y) < 0.01;
  const aVert = Math.abs(a1.x - a2.x) < 0.01;
  const bVert = Math.abs(b1.x - b2.x) < 0.01;
  if (aHoriz && bHoriz && Math.abs(a1.y - b1.y) < 0.01) {
    const lo = Math.min(a1.x, a2.x);
    const hi = Math.max(a1.x, a2.x);
    const lo2 = Math.min(b1.x, b2.x);
    const hi2 = Math.max(b1.x, b2.x);
    return Math.min(hi, hi2) - Math.max(lo, lo2) > 1;
  }
  if (aVert && bVert && Math.abs(a1.x - b1.x) < 0.01) {
    const lo = Math.min(a1.y, a2.y);
    const hi = Math.max(a1.y, a2.y);
    const lo2 = Math.min(b1.y, b2.y);
    const hi2 = Math.max(b1.y, b2.y);
    return Math.min(hi, hi2) - Math.max(lo, lo2) > 1;
  }
  return false;
}

describe('示例电路布局检查', () => {
  for (const example of EXAMPLES) {
    it(`${example.id}（${example.label}）无器件重叠、器件与导线重叠`, () => {
      const doc = example.build();
      const issues: string[] = [];
      const boxes = doc.components.map((comp) => {
        const part = getPart(comp.type);
        if (!part) {
          issues.push(`缺少器件定义：${comp.type}`);
          return null;
        }
        return { comp, box: boundsOf(comp, part) };
      });
      const valid = boxes.filter((item): item is NonNullable<typeof item> => Boolean(item));

      // 器件之间不重叠
      for (let i = 0; i < valid.length; i += 1) {
        for (let j = i + 1; j < valid.length; j += 1) {
          if (overlaps(valid[i].box, valid[j].box)) {
            issues.push(`器件重叠：${valid[i].comp.label} ↔ ${valid[j].comp.label}`);
          }
        }
      }

      // 导线不得穿过器件本体（引脚所在边缘留 3px 容差）
      for (const wire of doc.wires) {
        for (let k = 1; k < wire.points.length; k += 1) {
          const a = wire.points[k - 1];
          const b = wire.points[k];
          for (const { comp, box } of valid) {
            const inset: Rect = {
              x: box.x + 3,
              y: box.y + 3,
              width: box.width - 6,
              height: box.height - 6,
            };
            if (inset.width <= 0 || inset.height <= 0) continue;
            if (segmentHitsRect(a, b, inset)) {
              issues.push(`导线穿过器件：${wire.id}(${wire.netLabel ?? '未命名'}) → ${comp.label}`);
            }
          }
        }
      }

      // 网络标签文字不得压到器件本体
      for (const wire of doc.wires) {
        if (!wire.netLabel) continue;
        const mid = polylineMidpoint(wire.points);
        const width = wire.netLabel.length * 4.2;
        const labelRect: Rect = { x: mid.x - width / 2, y: mid.y - 11, width, height: 9 };
        for (const { comp, box } of valid) {
          if (overlaps(labelRect, box)) {
            issues.push(`网络标签压住器件：${wire.netLabel} → ${comp.label}`);
          }
        }
      }

      // 导线之间不得共线重叠（引出线互相压线）
      for (let i = 0; i < doc.wires.length; i += 1) {
        for (let j = i + 1; j < doc.wires.length; j += 1) {
          const w1 = doc.wires[i];
          const w2 = doc.wires[j];
          for (let a = 1; a < w1.points.length; a += 1) {
            for (let b = 1; b < w2.points.length; b += 1) {
              if (collinearOverlap(w1.points[a - 1], w1.points[a], w2.points[b - 1], w2.points[b])) {
                issues.push(`导线重叠：${w1.id}(${w1.netLabel ?? '未命名'}) ↔ ${w2.id}(${w2.netLabel ?? '未命名'})`);
              }
            }
          }
        }
      }

      expect(issues).toEqual([]);
    });
  }
});
