import type { DigitalEngine } from './digital/engine';
import { useSimStore } from '../store/useSimStore';

/** 当前活动数字引擎的登记处：供串口终端、固件面板等 UI 调用。 */
let active: DigitalEngine | null = null;

export function setActiveDigitalEngine(engine: DigitalEngine | null): void {
  active = engine;
}

/** 暂停状态下按 1 ms 机器时间单步推进，并把寄存器/外设快照推回 UI。 */
export function stepActiveDigital(dtSeconds = 0.001): boolean {
  if (!active) return false;
  const stm32 = active.stm32Snapshot();
  if (stm32 && !stm32.ready) return false;
  active.tick(dtSeconds);
  const snap = active.snapshot();
  const sim = useSimStore.getState();
  sim.applyLevels({
    time: snap.time,
    events: snap.events,
    nets: snap.nets,
    netLevels: snap.netLevels,
    pinLevels: snap.pinLevels,
    peripherals: active.peripherals(),
  });
  const mcu = active.mcuSnapshot();
  if (mcu) {
    sim.setMcu({
      componentId: mcu.componentId,
      pc: mcu.state.pc,
      a: mcu.state.a,
      b: mcu.state.b,
      psw: mcu.state.psw,
      sp: mcu.state.sp,
      dptr: mcu.state.dptr,
      cycles: mcu.state.cycles,
      latches: mcu.state.latches,
      pins: mcu.state.pins,
      codeSize: mcu.state.codeSize,
      unsupported: mcu.state.unsupported,
      sfr: mcu.state.sfr,
      interruptActive: mcu.state.interruptActive,
      rxPending: mcu.state.rxPending,
    });
  }
  sim.setStm32(active.stm32Snapshot());
  const tx = active.takeSerial();
  if (tx.length > 0) sim.appendSerial(String.fromCharCode(...tx));
  return true;
}

export function hasActiveMcu(): boolean {
  return Boolean(active?.primaryMcuId());
}

/** 终端输入 → 第一个 51 内核的接收 FIFO（逐字节）。 */
export function sendSerialToMcu(text: string): boolean {
  if (!active) return false;
  const componentId = active.primaryMcuId();
  if (!componentId) return false;
  const stm32 = active.stm32Snapshot();
  if (stm32 && !stm32.ready) return false;
  for (let i = 0; i < text.length; i += 1) {
    active.receiveSerial(componentId, text.charCodeAt(i) & 0xff);
  }
  return true;
}
