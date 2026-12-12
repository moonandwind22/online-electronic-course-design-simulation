import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PARTS, partsForDomain } from '../src/parts/registry';
import { simulationSymbol } from '../src/parts/simulationAssets';
import { partSvgAssets } from '../src/parts/svgAssets';

interface ContractPart {
  type: string;
  width: number;
  height: number;
}

const contract = JSON.parse(
  readFileSync(new URL('../eda-component-svg-pack/simulation/parts.json', import.meta.url), 'utf8'),
) as { parts: ContractPart[] };

describe('编辑器仿真符号契约', () => {
  it('126 款器件都有仿真符号，且尺寸与 parts.json 一致', () => {
    expect(contract.parts).toHaveLength(126);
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

  it('56 款数字芯片都有 96×60 小封装缩略图', () => {
    const chips = PARTS.filter((part) => part.symbol === 'chip' && Boolean(partSvgAssets(part.type)?.small));
    expect(chips).toHaveLength(56);
    for (const chip of chips) {
      const asset = partSvgAssets(chip.type);
      expect(asset, chip.type).toBeTruthy();
      expect(asset?.small, chip.type).toContain('viewBox="0 0 96 60"');
      expect(asset?.small, chip.type).toContain(`data-component="${asset?.slug}"`);
    }
  });

  it('简易逻辑门 6 款都有小封装与仿真符号', () => {
    for (const type of ['AND2', 'OR2', 'NOT', 'NAND2', 'XOR2', 'XNOR2']) {
      expect(partSvgAssets(type)?.small, type).toContain('viewBox="0 0 96 60"');
      expect(simulationSymbol(type), type).toContain(`data-part-type="${type}"`);
    }
  });

  it('逻辑门分类只保留一个基本功能代表型号', () => {
    const visible = partsForDomain('digital');
    const simple = visible.filter((part) => part.category === '简易逻辑门').map((part) => part.type).sort();
    expect(simple).toEqual(['AND2', 'NAND2', 'NOT', 'OR2', 'XNOR2', 'XOR2']);
    expect(visible.some((part) => part.type === '74LS03')).toBe(false);
    expect(visible.some((part) => part.type === '74HC00')).toBe(false);
    expect(visible.some((part) => part.type === '74LS00')).toBe(true);
    expect(visible.some((part) => part.type === '74LS10')).toBe(true);
  });
});
