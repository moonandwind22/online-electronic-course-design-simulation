import { useSimStore } from '../../store/useSimStore';

const hex = (value: number, width = 8): string =>
  `0x${(value >>> 0).toString(16).toUpperCase().padStart(width, '0')}`;

export function Stm32DebugView() {
  const stm32 = useSimStore((s) => s.stm32);
  if (!stm32) {
    return <p className="inspect-desc">烧录固件并运行后显示 Cortex-M3 寄存器、GPIO 与 USART1 状态。</p>;
  }
  const registerRows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => [
    `R${n}`,
    hex(stm32.regs[`R${n}`] ?? 0),
  ]);
  const portBits = (port: 'A' | 'B' | 'C', count: number): string => {
    const start = port === 'C' ? 13 : 0;
    let text = '';
    for (let i = start; i < start + count; i += 1) {
      text += stm32.gpio[`P${port}${i}`] === 1 ? '1' : '0';
    }
    return text;
  };
  return (
    <div className="param-list">
      <div className="param-row">
        <span className="param-key">WASM</span>
        <span className="param-val">{stm32.ready ? '运行中' : stm32.error ?? '加载中…'}</span>
      </div>
      <div className="param-row"><span className="param-key">PC</span><span className="param-val">{hex(stm32.pc)}</span></div>
      <div className="param-row"><span className="param-key">SP / LR</span><span className="param-val">{hex(stm32.sp)} / {hex(stm32.lr)}</span></div>
      <div className="param-row"><span className="param-key">xPSR</span><span className="param-val">{hex(stm32.xpsr)}</span></div>
      <div className="param-row"><span className="param-key">指令数</span><span className="param-val">{stm32.instCount}</span></div>
      <div className="param-row"><span className="param-key">USART1 RX</span><span className="param-val">{stm32.uartRxPending} B</span></div>
      {stm32.systick && (
        <>
          <div className="inspect-label mt-12"><span>SysTick</span></div>
          <div className="param-row">
            <span className="param-key">CTRL / LOAD</span>
            <span className="param-val gt-mono">{hex(stm32.systick.ctrl)} / {hex(stm32.systick.load)}</span>
          </div>
          <div className="param-row">
            <span className="param-key">VAL</span>
            <span className="param-val gt-mono">{hex(stm32.systick.val)}</span>
          </div>
        </>
      )}

      <div className="inspect-label mt-12"><span>通用寄存器</span></div>
      {registerRows.map(([name, value]) => (
        <div className="param-row" key={name}>
          <span className="param-key">{name}</span>
          <span className="param-val">{value}</span>
        </div>
      ))}

      <div className="inspect-label mt-12">
        <span>GPIO 输出</span>
        <span className="gt-mono">PA / PB / PC</span>
      </div>
      <div className="param-row"><span className="param-key">PA0–PA15</span><span className="param-val gt-mono">{portBits('A', 16)}</span></div>
      <div className="param-row"><span className="param-key">PB0–PB15</span><span className="param-val gt-mono">{portBits('B', 16)}</span></div>
      <div className="param-row"><span className="param-key">PC13–PC15</span><span className="param-val gt-mono">{portBits('C', 3)}</span></div>
    </div>
  );
}
