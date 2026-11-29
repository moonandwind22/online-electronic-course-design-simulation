/**
 * 编辑器仿真符号索引。
 *
 * 源文件：`eda-component-svg-pack/assets/simulation/`
 * 引脚契约：`eda-component-svg-pack/simulation/parts.json`
 * 运行副本：`public/simulation-assets/`
 *
 * 仿真符号由编辑器 PartDef 直接生成，viewBox 与器件宽高一致，
 * 引脚坐标与 PartDef 完全相同，因此画布上无需再做缩放或锚点换算。
 */

type SvgModuleMap = Record<string, string>;

const simulationModules = import.meta.glob(
  ['/eda-component-svg-pack/assets/simulation/chips/*.svg', '/eda-component-svg-pack/assets/simulation/basic/*.svg'],
  { query: '?raw', import: 'default', eager: true },
) as SvgModuleMap;

const bySlug = new Map<string, string>();
for (const [filePath, markup] of Object.entries(simulationModules)) {
  const slug = filePath
    .slice(filePath.lastIndexOf('/') + 1)
    .replace(/\.svg$/, '');
  bySlug.set(slug, markup);
}

/** 按器件类型取仿真符号；文件名规则为 type.toLowerCase()。 */
export function simulationSymbol(type: string): string | undefined {
  return bySlug.get(type.toLowerCase());
}
