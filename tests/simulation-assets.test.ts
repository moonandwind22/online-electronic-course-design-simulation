import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PARTS } from '../src/parts/registry';
import { simulationSymbol } from '../src/parts/simulationAssets';

interface ContractPart {
  type: string;
  width: number;
  height: number;
}

const contract = JSON.parse(
  readFileSync(new URL('../eda-component-svg-pack/simulation/parts.json', import.meta.url), 'utf8'),
) as { parts: ContractPart[] };

describe('编辑器仿真符号契约', () => {
  it('73 款器件都有仿真符号，且尺寸与 parts.json 一致', () => {
    expect(contract.parts).toHaveLength(73);
    for (const part of contract.parts) {
      const svg = simulationSymbol(part.type);
      expect(svg, part.type).toBeTruthy();
      expect(svg, part.type).toContain(`data-part-type="${part.type}"`);
      expect(svg, part.type).toContain(`data-width="${part.width}"`);
      expect(svg, part.type).toContain(`data-height="${part.height}"`);
    }
  });

  it('编辑器注册的所有器件类型都能命中仿真符号', () => {
    for (const part of PARTS) {
      expect(simulationSymbol(part.type), part.type).toBeTruthy();
    }
  });
});
