/**
 * 把编辑器注册的可见器件写入工作台首页的“器件清单”弹窗。
 *
 * 数据源是 `src/parts/registry.ts` 的 PARTS（过滤 hidden），因此首页清单与器件库一致。
 * 用法：npx vite-node scripts/gen-hub-parts.mts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATEGORY_ORDER, PARTS } from '../src/parts/registry';
import type { Domain } from '../src/model/types';

const DOMAIN_LABEL: Record<Domain, string> = {
  digital: '数电',
  analog: '模电',
  power: '电力电子',
  mcs51: '51 单片机',
  stm32: 'STM32',
};

interface HubPart {
  t: string;
  n: string;
  s: string;
  c: string;
  d: string[];
}

const order = new Map(CATEGORY_ORDER.map((category, index) => [category, index]));

const parts: HubPart[] = PARTS.filter((part) => !part.hidden)
  .map((part) => ({
    t: part.type,
    n: part.name,
    s: part.subtitle,
    c: part.category,
    d:
      part.domains === 'all'
        ? ['全部仿真域']
        : part.domains.map((domain) => DOMAIN_LABEL[domain] ?? domain),
  }))
  .sort(
    (a, b) =>
      (order.get(a.c) ?? CATEGORY_ORDER.length) - (order.get(b.c) ?? CATEGORY_ORDER.length) ||
      a.n.localeCompare(b.n, 'zh-CN'),
  );

const hubPath = resolve(import.meta.dirname, '../public/hub.html');
const html = readFileSync(hubPath, 'utf8');
const start = '<!-- parts-data:start -->';
const end = '<!-- parts-data:end -->';
const startAt = html.indexOf(start);
const endAt = html.indexOf(end);
if (startAt < 0 || endAt < startAt) throw new Error('hub.html 缺少 parts-data 标记');

const block =
  `${start}\n  <script type="application/json" id="parts-data">` +
  `${JSON.stringify(parts)}</script>\n  ${end}`;
const next = html.slice(0, startAt) + block + html.slice(endAt + end.length);
writeFileSync(hubPath, next, 'utf8');

console.log(
  JSON.stringify({ parts: parts.length, categories: new Set(parts.map((part) => part.c)).size, bytes: block.length }, null, 2),
);
