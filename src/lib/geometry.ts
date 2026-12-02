import type { Component, Point, Rotation } from '../model/types';
import type { PartDef, PinDir } from '../parts/types';

export interface PinWorld {
  x: number;
  y: number;
  dir: PinDir;
}

const OPPOSITE: Record<PinDir, PinDir> = { left: 'right', right: 'left', up: 'down', down: 'up' };

function rotateDirection(dir: PinDir, rot: Rotation): PinDir {
  const order: PinDir[] = ['right', 'down', 'left', 'up'];
  const steps = rot / 90;
  return order[(order.indexOf(dir) + steps) % 4];
}

function rotatePoint(p: Point, center: Point, rot: Rotation): Point {
  const rad = (rot * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function pinWorld(comp: Component, part: PartDef, pinId: string): PinWorld | null {
  const pin = part.pins.find((p) => p.id === pinId);
  if (!pin) return null;
  const center = { x: part.width / 2, y: part.height / 2 };
  let x = pin.x;
  let y = pin.y;
  let dir = pin.dir;
  if (comp.mirror) {
    x = part.width - x;
    dir = OPPOSITE[dir];
  }
  const point = rotatePoint({ x, y }, center, comp.rot);
  const dirVec = rotateDirection(dir, comp.rot);
  return { x: comp.x + point.x, y: comp.y + point.y, dir: dirVec };
}

export function pinWorldAll(comp: Component, part: PartDef): Map<string, PinWorld> {
  const map = new Map<string, PinWorld>();
  for (const p of part.pins) {
    const w = pinWorld(comp, part, p.id);
    if (w) map.set(p.id, w);
  }
  return map;
}

export function boundsOf(comp: Component, part: PartDef): { x: number; y: number; width: number; height: number } {
  const rotated = comp.rot === 90 || comp.rot === 270;
  const w = rotated ? part.height : part.width;
  const h = rotated ? part.width : part.height;
  const cx = comp.x + part.width / 2;
  const cy = comp.y + part.height / 2;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function snap(value: number, grid = 10): number {
  return Math.round(value / grid) * grid;
}

/** 正交三点/四点折线：优先在水平中点拐弯。 */
export function orthoRoute(from: Point, to: Point, lane?: number): Point[] {
  const alignedX = Math.abs(from.x - to.x) < 0.5;
  const alignedY = Math.abs(from.y - to.y) < 0.5;
  if (alignedX || alignedY) return [from, to];
  const midX = lane ?? (from.x + to.x) / 2;
  return [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to];
}

const ROUTE_STUB = 14;

/** 引脚外侧的引线点，保持引脚原有朝向。 */
function pinLeadPoint(point: Point, dir: PinDir): Point {
  switch (dir) {
    case 'left':
      return { x: point.x - ROUTE_STUB, y: point.y };
    case 'right':
      return { x: point.x + ROUTE_STUB, y: point.y };
    case 'up':
      return { x: point.x, y: point.y - ROUTE_STUB };
    case 'down':
      return { x: point.x, y: point.y + ROUTE_STUB };
  }
}

function compactRoute(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.x - point.x) < 0.01 && Math.abs(prev.y - point.y) < 0.01) continue;
    out.push({ ...point });
  }
  for (let i = out.length - 2; i >= 1; i -= 1) {
    const a = out[i - 1];
    const b = out[i];
    const c = out[i + 1];
    const collinearX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01;
    const collinearY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01;
    if (collinearX || collinearY) out.splice(i, 1);
  }
  return out;
}

/**
 * 按引脚方向生成正交走线：
 * - 竖向引脚先沿原方向引出一小段，再横向转折；
 * - 横向引脚保持横向出线，避免拖动时引出段跟着横移。
 */
export function orthoRouteDirected(
  from: Point,
  to: Point,
  fromDir?: PinDir | null,
  toDir?: PinDir | null,
): Point[] {
  if (!fromDir && !toDir) return orthoRoute(from, to);
  const alignedX = Math.abs(from.x - to.x) < 0.5;
  const alignedY = Math.abs(from.y - to.y) < 0.5;
  const startVertical = fromDir === 'up' || fromDir === 'down';
  const endVertical = toDir === 'up' || toDir === 'down';
  if (alignedX && (!fromDir || startVertical) && (!toDir || endVertical)) return [from, to];
  if (alignedY && (!fromDir || !startVertical) && (!toDir || !endVertical)) return [from, to];

  const start = fromDir ? pinLeadPoint(from, fromDir) : from;
  const end = toDir ? pinLeadPoint(to, toDir) : to;
  const points: Point[] = [from];
  if (fromDir) points.push(start);

  // 拐点固定在引脚引出端，横向移动时不会带着引脚旁边的引出段一起平移。
  if (startVertical) {
    points.push({ x: end.x, y: start.y }, end);
  } else {
    points.push({ x: start.x, y: end.y }, end);
  }
  points.push(to);
  return compactRoute(points);
}

export type RouteAxis = 'h' | 'v' | null;

export interface WireRouteState {
  points: Point[];
  axis: RouteAxis;
}

export function createWireRoute(point: Point): WireRouteState {
  return { points: [{ x: point.x, y: point.y }], axis: null };
}

/** 用户每次明显改变方向时生成一个固定拐点，往回越过转折点时逐段取消。 */
export function advanceWireRoute(
  state: WireRouteState,
  cursor: Point,
  threshold = 8,
): WireRouteState {
  let points = state.points;
  let axis = state.axis;

  while (points.length >= 2) {
    const prev = points[points.length - 2];
    const last = points[points.length - 1];
    if (axis === 'v') {
      const dir = Math.sign(last.x - prev.x);
      const near = Math.abs(cursor.y - prev.y) <= threshold;
      if (near && dir !== 0 && (cursor.x - prev.x) * dir < -threshold) {
        points = points.slice(0, -1);
        axis = 'h';
        continue;
      }
    } else if (axis === 'h') {
      const dir = Math.sign(last.y - prev.y);
      const near = Math.abs(cursor.x - prev.x) <= threshold;
      if (near && dir !== 0 && (cursor.y - prev.y) * dir < -threshold) {
        points = points.slice(0, -1);
        axis = 'v';
        continue;
      }
    }
    break;
  }

  const last = points[points.length - 1];
  if (!last) return state;
  const dx = cursor.x - last.x;
  const dy = cursor.y - last.y;
  if (!axis) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return { points, axis };
    return { points, axis: Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v' };
  }
  if (axis === 'h') {
    if (Math.abs(dy) >= threshold && Math.abs(dy) >= Math.abs(dx) * 0.8) {
      return { points: [...points, { x: cursor.x, y: last.y }], axis: 'v' };
    }
    return { points, axis };
  }
  if (Math.abs(dx) >= threshold && Math.abs(dx) >= Math.abs(dy) * 0.8) {
    return { points: [...points, { x: last.x, y: cursor.y }], axis: 'h' };
  }
  return { points, axis };
}

function routeTail(last: Point, axis: RouteAxis, end: Point): Point[] {
  if (axis === 'h') return [last, { x: end.x, y: last.y }, end];
  if (axis === 'v') return [last, { x: last.x, y: end.y }, end];
  return Math.abs(end.x - last.x) >= Math.abs(end.y - last.y)
    ? [last, { x: end.x, y: last.y }, end]
    : [last, { x: last.x, y: end.y }, end];
}

export function previewWireRoute(state: WireRouteState, cursor: Point): Point[] {
  const last = state.points[state.points.length - 1];
  if (!last) return [];
  return compactRoute([...state.points, ...routeTail(last, state.axis, cursor).slice(1)]);
}

export function finishWireRoute(
  state: WireRouteState,
  end: Point,
  fromDir?: PinDir | null,
  toDir?: PinDir | null,
): Point[] {
  const last = state.points[state.points.length - 1];
  if (!last) return [{ x: end.x, y: end.y }];
  if (!state.axis && state.points.length === 1) {
    return orthoRouteDirected(state.points[0], end, fromDir, toDir);
  }
  return compactRoute([...state.points, ...routeTail(last, state.axis, end).slice(1)]);
}

/** 世界坐标位移换算到器件旋转/镜像后的本地坐标。 */
export function worldDeltaToLocal(comp: Component, dx: number, dy: number): Point {
  const rad = (comp.rot * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const rx = dx * cos + dy * sin;
  const ry = -dx * sin + dy * cos;
  return { x: comp.mirror ? -rx : rx, y: ry };
}

export function pointsToPath(points: Point[]): string {
  if (points.length === 0) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join(' ');
}

const round = (v: number) => Math.round(v * 100) / 100;

export function pointInRect(p: Point, rect: { x: number; y: number; width: number; height: number }): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return (
    Math.min(a.x, b.x) - 0.01 <= p.x &&
    p.x <= Math.max(a.x, b.x) + 0.01 &&
    Math.min(a.y, b.y) - 0.01 <= p.y &&
    p.y <= Math.max(a.y, b.y) + 0.01
  );
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (
    (Math.abs(d1) < 0.01 && onSegment(a, b, c)) ||
    (Math.abs(d2) < 0.01 && onSegment(a, b, d)) ||
    (Math.abs(d3) < 0.01 && onSegment(c, d, a)) ||
    (Math.abs(d4) < 0.01 && onSegment(c, d, b))
  );
}

export function polylineIntersectsRect(
  points: Point[],
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  if (points.length === 0) return false;
  if (points.some((p) => pointInRect(p, rect))) return true;
  if (points.length === 1) return false;
  const corners: Point[] = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
  for (let i = 1; i < points.length; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      if (segmentsIntersect(points[i - 1], points[i], corners[j], corners[(j + 1) % 4])) return true;
    }
  }
  return false;
}

export function rectsIntersect(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export interface NearestPoint {
  point: Point;
  segmentIndex: number;
  distance: number;
  t: number;
}

export function nearestPointOnSegment(a: Point, b: Point, p: Point): NearestPoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { point, segmentIndex: 0, distance: distance(point, p), t };
}

/** 找到折线上距离目标点最近的位置（用于导线—导线 T 型接点）。 */
export function nearestPointOnPolyline(points: Point[], p: Point): NearestPoint | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { point: { ...points[0] }, segmentIndex: 0, distance: distance(points[0], p), t: 0 };
  let best: NearestPoint | null = null;
  for (let i = 0; i < points.length - 1; i += 1) {
    const hit = nearestPointOnSegment(points[i], points[i + 1], p);
    if (!best || hit.distance < best.distance) best = { ...hit, segmentIndex: i };
  }
  return best;
}

export function segmentMidpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  const i = Math.floor((points.length - 1) / 2);
  const a = points[i];
  const b = points[i + 1] ?? a;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** 整条折线按长度计算的中点，用于导线名称定位。 */
export function polylineMidpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0] };
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += distance(points[i - 1], points[i]);
  if (total <= 0) return { ...points[0] };
  let target = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = distance(a, b);
    if (length <= 0) continue;
    if (target <= length) {
      const t = target / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    target -= length;
  }
  return { ...points[points.length - 1] };
}

export function fitView(
  parts: Array<{ x: number; y: number; width: number; height: number }>,
  viewportSize: { width: number; height: number },
): { x: number; y: number; zoom: number } {
  if (parts.length === 0) return { x: 40, y: 40, zoom: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of parts) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const pad = 72;
  const zoom = Math.min(
    (viewportSize.width - pad * 2) / Math.max(1, maxX - minX),
    (viewportSize.height - pad * 2) / Math.max(1, maxY - minY),
    1.6,
  );
  return {
    x: viewportSize.width / 2 - ((minX + maxX) / 2) * zoom,
    y: viewportSize.height / 2 - ((minY + maxY) / 2) * zoom,
    zoom: Math.max(0.3, zoom),
  };
}
