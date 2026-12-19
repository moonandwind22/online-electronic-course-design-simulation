import type { CircuitDoc } from '../model/types';
import { getPart } from '../parts/registry';
import { runChecks } from './checks';
import { buildNetlist } from './netlist';

export type DesignCheckLogLevel = 'info' | 'ok' | 'warn' | 'error';

/** 将设计检查结果写入仿真日志：错误用 error 级别（红色）强调，通过项用 ok 级别。 */
export function logDesignChecks(
  doc: CircuitDoc,
  logLine: (text: string, level?: DesignCheckLogLevel) => void,
): void {
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  const errors = checks.filter((check) => check.level === 'error').length;
  logLine(`设计检查 · ${checks.length} 项`, errors > 0 ? 'error' : 'info');
  for (const check of checks) {
    const level: DesignCheckLogLevel =
      check.level === 'error' ? 'error' : check.level === 'warn' ? 'warn' : check.level === 'pass' ? 'ok' : 'info';
    logLine(check.detail ? `${check.title}\n${check.detail}` : check.title, level);
  }
}
