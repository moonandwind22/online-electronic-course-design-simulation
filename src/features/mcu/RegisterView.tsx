import { useSimStore } from '../../store/useSimStore';

const hex = (value: number, width = 2): string =>
  `0x${(value >>> 0).toString(16).toUpperCase().padStart(width, '0')}`;

export function RegisterView() {
  const mcu = useSimStore((s) => s.mcu);
  if (!mcu) {
    return <p className="inspect-desc">运行仿真后显示 PC、A/B、DPTR、SFR 与端口锁存/引脚电平。</p>;
  }
  const sfr = mcu.sfr;
  const rows: Array<[string, string]> = [
    ['PC', hex(mcu.pc, 4)],
    ['A / B', `${hex(mcu.a)} / ${hex(mcu.b)}`],
    ['DPTR', hex(mcu.dptr, 4)],
    ['SP / PSW', `${hex(mcu.sp)} / ${hex(mcu.psw)}`],
    ['TMOD', hex(sfr?.tmod ?? 0)],
    ['TCON', hex(sfr?.tcon ?? 0)],
    ['SCON', hex(sfr?.scon ?? 0)],
    ['IE / IP', `${hex(sfr?.ie ?? 0)} / ${hex(sfr?.ip ?? 0)}`],
    ['TH0 / TL0', `${hex(sfr?.th0 ?? 0)} / ${hex(sfr?.tl0 ?? 0)}`],
    ['TH1 / TL1', `${hex(sfr?.th1 ?? 0)} / ${hex(sfr?.tl1 ?? 0)}`],
    ['周期', String(mcu.cycles)],
    ['中断', mcu.interruptActive ? 'ISR 执行中' : '空闲'],
  ];
  return (
    <div className="param-list">
      {rows.map(([key, value]) => (
        <div className="param-row" key={key}>
          <span className="param-key">{key}</span>
          <span className="param-val">{value}</span>
        </div>
      ))}
      <div className="inspect-label mt-12">
        <span>端口锁存 / 引脚</span>
        <span className="gt-mono">P0–P3</span>
      </div>
      {[0, 1, 2, 3].map((port) => (
        <div className="param-row" key={port}>
          <span className="param-key">P{port}</span>
          <span className="param-val">
            {hex(mcu.latches[port] ?? 0)} / {hex(mcu.pins[port] ?? 0)}
          </span>
        </div>
      ))}
    </div>
  );
}
