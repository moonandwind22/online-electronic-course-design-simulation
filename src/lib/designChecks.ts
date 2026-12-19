import type { CircuitDoc } from '../model/types';
import { getPart } from '../parts/registry';
import { runChecks } from './checks';
import { buildNetlist } from './netlist';
import { useSimStore } from '../store/useSimStore';
import { useUiStore } from '../store/useUiStore';

export type DesignCheckLogLevel = 'info' | 'ok' | 'warn' | 'error';

/** 将设计检查结果写入仿真日志：错误用 error 级别（红色）强调，通过项用 ok 级别；返回错误项数量。 */
export function logDesignChecks(
  doc: CircuitDoc,
  logLine: (text: string, level?: DesignCheckLogLevel) => void,
): number {
  const netlist = buildNetlist(doc, getPart);
  const checks = runChecks(doc, netlist, getPart);
  const errors = checks.filter((check) => check.level === 'error').length;
  logLine(`设计检查 · ${checks.length} 项`, errors > 0 ? 'error' : 'info');
  for (const check of checks) {
    const level: DesignCheckLogLevel =
      check.level === 'error' ? 'error' : check.level === 'warn' ? 'warn' : check.level === 'pass' ? 'ok' : 'info';
    logLine(check.detail ? `${check.title}\n${check.detail}` : check.title, level);
  }
  return errors;
}

/** 设计检查存在错误时自动暂停仿真、切换到仿真日志并展开底坞（窄屏时打开底坞抽屉）。 */
export function pauseSimulationForErrors(errors: number): boolean {
  if (errors <= 0) return false;
  const sim = useSimStore.getState();
  sim.setRunning(false);
  sim.logLine(`设计检查发现 ${errors} 项错误，已自动暂停仿真`, 'error');
  const ui = useUiStore.getState();
  ui.setDockTab('log');
  ui.togglePanel('dock', false);
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 860px)').matches
  ) {
    ui.setDrawer('dock');
  }
  return true;
}
