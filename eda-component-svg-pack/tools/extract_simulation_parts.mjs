// Extract the editor's runtime PartDef contracts without modifying the React source.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const workspace = resolve('D:/svg');
const project = join(workspace, 'online-electronic-course-design-simulation');
const output = join(workspace, 'eda-component-svg-pack', 'simulation', 'parts.json');
const temp = mkdtempSync(join(tmpdir(), 'eda-part-contracts-'));

const chipsSource = readFileSync(join(project, 'src/parts/digitalChips.ts'), 'utf8');
const registrySource = readFileSync(join(project, 'src/parts/registry.ts'), 'utf8')
  .replace("from './digitalChips'", "from './digitalChips.ts'");

writeFileSync(join(temp, 'digitalChips.ts'), chipsSource);
writeFileSync(join(temp, 'registry.ts'), registrySource);

const chipsModule = await import(pathToFileURL(join(temp, 'digitalChips.ts')).href);
const registryModule = await import(pathToFileURL(join(temp, 'registry.ts')).href);
const chips = chipsModule.DIGITAL_CHIPS;
const parts = registryModule.PARTS;

if (chips.length !== 55 || parts.length !== 73) {
  throw new Error(`Unexpected editor inventory: ${chips.length} chips / ${parts.length} total parts`);
}

const payload = {
  source: 'src/parts/digitalChips.ts + src/parts/registry.ts',
  chipCount: chips.length,
  partCount: parts.length,
  chips,
  parts,
};
writeFileSync(output, `${JSON.stringify(payload, null, 2)}\n`);
console.log(JSON.stringify({ status: 'extracted', chips: chips.length, parts: parts.length, output }, null, 2));
