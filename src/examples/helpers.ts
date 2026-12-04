import type { CircuitDoc, Component, Domain, Point, Rotation, Wire } from '../model/types';
import { pinWorld, orthoRoute } from '../lib/geometry';
import { getPart } from '../parts/registry';

export interface LinkSpec {
  from: [string, string];
  /** 末端引脚；与 `toPoint` 二选一。 */
  to?: [string, string];
  /** 悬空端点（用于带网络标签的引出线）。 */
  toPoint?: Point;
  lane?: number;
  netLabel?: string;
  points?: Point[];
}

export function comp(
  id: string,
  type: string,
  x: number,
  y: number,
  label: string,
  params: Record<string, number | string> = {},
  extra: Partial<Component> = {},
): Component {
  return { id, type, x, y, label, rot: 0, mirror: false, params, ...extra };
}

export function createDoc(
  id: string,
  domain: Domain,
  name: string,
  description: string,
  components: Component[],
  links: LinkSpec[],
  viewport: { x: number; y: number; zoom: number } = { x: 40, y: 40, zoom: 0.85 },
): CircuitDoc {
  const byId = new Map(components.map((c) => [c.id, c]));
  const wires: Wire[] = [];
  links.forEach((link, index) => {
    const fromComp = byId.get(link.from[0]);
    if (!fromComp) return;
    const fromPart = getPart(fromComp.type);
    if (!fromPart) return;
    const a = pinWorld(fromComp, fromPart, link.from[1]);
    if (!a) return;
    let b: Point | null = null;
    if (link.to) {
      const toComp = byId.get(link.to[0]);
      const toPart = toComp ? getPart(toComp.type) : undefined;
      if (!toComp || !toPart) return;
      b = pinWorld(toComp, toPart, link.to[1]);
    } else if (link.toPoint) {
      b = link.toPoint;
    }
    if (!b) return;
    const points = link.points ?? orthoRoute(a, b, link.lane);
    wires.push({
      id: `w_${id}_${index}`,
      points,
      from: { componentId: link.from[0], pinId: link.from[1] },
      to: link.to ? { componentId: link.to[0], pinId: link.to[1] } : undefined,
      netLabel: link.netLabel,
    });
  });

  const now = Date.now();
  return {
    id,
    name,
    domain,
    description,
    components,
    wires,
    viewport,
    createdAt: now,
    updatedAt: now,
    firmware: null,
  };
}

export const rotation = (rot: Rotation): Partial<Component> => ({ rot });
