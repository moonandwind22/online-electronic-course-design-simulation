import { toJpeg } from 'html-to-image';
import { boundsOf, fitView } from '../../lib/geometry';
import { getPart } from '../../parts/registry';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useUiStore } from '../../store/useUiStore';

export interface CircuitScreenshot {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * 截取完整电路图：临时缩放到包含全部器件，转为 JPEG 后恢复用户视口。
 * 只截取 SVG 画布，不包含器件库、AI 抽屉等界面元素。
 */
export async function captureCircuitImage(): Promise<CircuitScreenshot> {
  const doc = useCircuitStore.getState().doc;
  if (doc.components.length === 0) throw new Error('画布为空，无法截图。');
  const svg = document.querySelector<SVGSVGElement>('svg.schematic');
  if (!svg) throw new Error('找不到电路画布，请先打开工作台。');

  const bounds = doc.components
    .map((comp) => {
      const part = getPart(comp.type);
      return part ? boundsOf(comp, part) : null;
    })
    .filter((box): box is { x: number; y: number; width: number; height: number } => Boolean(box));
  if (bounds.length === 0) throw new Error('无法计算器件范围。');

  const size = useUiStore.getState().canvasSize;
  const width = Math.max(640, Math.round(size.width));
  const height = Math.max(420, Math.round(size.height));
  const previous = doc.viewport;
  const fitted = fitView(bounds, { width, height });

  useCircuitStore.getState().setViewport(fitted);
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

  try {
    const dataUrl = await toJpeg(svg as unknown as HTMLElement, {
      quality: 0.9,
      backgroundColor: '#fbfaf9',
      pixelRatio: 1.5,
      width,
      height,
      cacheBust: true,
    });
    return { dataUrl, width, height };
  } finally {
    useCircuitStore.getState().setViewport(previous);
  }
}
