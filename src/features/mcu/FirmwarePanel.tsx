import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Cpu, Pause, Play, RotateCcw, StepForward, Terminal, Trash2, Upload } from 'lucide-react';
import { parseIntelHex } from '../../engines/mcs51/hex';
import { validateStm32Hex } from '../../engines/stm32/hex';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore } from '../../store/useSimStore';
import { useUiStore } from '../../store/useUiStore';
import { domainMeta } from '../../model/domains';
import { stepActiveDigital } from '../../engines/runtime';
import { PopupSelect } from '../../components/PopupSelect';
import {
  BLINK51_HEX,
  BLINK_STM32_HEX,
  KEYPAD_LCD51_HEX,
  TIMER51_HEX,
  UART51_HEX,
  UART_STM32_HEX,
} from '../../examples/firmware';

const PHASES_51 = ['解析 Intel HEX', '校验地址与校验和', '写入代码空间', '复位 CPU 并校验 PC'];
const PHASES_32 = ['解析 Intel HEX', '校验 Flash 地址与校验和', '写入 64 KB Flash', '复位并跳转 0x08000000'];

const SAMPLE_HEXES_51 = [
  { name: 'blink51.hex', hex: BLINK51_HEX, label: 'P1.0 闪烁' },
  { name: 'timer51.hex', hex: TIMER51_HEX, label: '定时器中断计数' },
  { name: 'uart51.hex', hex: UART51_HEX, label: 'UART 收发回显' },
  { name: 'keypad_lcd51.hex', hex: KEYPAD_LCD51_HEX, label: 'LCD1602 + 矩阵键盘' },
];

const SAMPLE_HEXES_32 = [
  { name: 'blink_stm32.hex', hex: BLINK_STM32_HEX, label: 'PC13 LED 闪烁' },
  { name: 'uart_stm32.hex', hex: UART_STM32_HEX, label: 'USART1 收发回显' },
];

interface StagedFirmware {
  name: string;
  hex: string;
  size: number;
  minAddress: number;
  maxAddress: number;
  errors: string[];
}

export function FirmwarePanel() {
  const doc = useCircuitStore((s) => s.doc);
  const setFirmware = useCircuitStore((s) => s.setFirmware);
  const mcu = useSimStore((s) => s.mcu);
  const stm32 = useSimStore((s) => s.stm32);
  const running = useSimStore((s) => s.running);
  const setDockTab = useUiStore((s) => s.setDockTab);
  const showToast = useUiStore((s) => s.showToast);
  const fileRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const [staged, setStaged] = useState<StagedFirmware | null>(null);
  const [burn, setBurn] = useState<{ progress: number } | null>(null);

  useEffect(() => {
    setStaged(null);
    setBurn(null);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [doc.id]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    },
    [],
  );

  const isStm32 = doc.domain === 'stm32';
  const phases = isStm32 ? PHASES_32 : PHASES_51;
  const samples = isStm32 ? SAMPLE_HEXES_32 : SAMPLE_HEXES_51;

  const stageText = (name: string, text: string) => {
    const info = isStm32
      ? validateStm32Hex(text)
      : (() => {
          const parsed = parseIntelHex(text);
          return {
            size: parsed.size,
            minAddress: parsed.minAddress,
            maxAddress: parsed.maxAddress,
            errors: parsed.errors,
          };
        })();
    setStaged({ name, hex: text, ...info });
    if (info.errors.length > 0) {
      showToast(`固件解析有 ${info.errors.length} 个错误，请先修正`, 'error');
    } else {
      showToast(`已解析 ${name}：${info.size} B`, 'ok');
    }
  };

  const stageFile = async (file: File) => {
    stageText(file.name, await file.text());
  };

  const burnFirmware = () => {
    if (!staged || burn) return;
    if (staged.errors.length > 0) {
      showToast('HEX 校验失败，无法烧录', 'error');
      return;
    }
    useSimStore.getState().setRunning(false);
    useSimStore.getState().logLine(`开始烧录 ${staged.name}（${staged.size} B）`, 'info');
    setBurn({ progress: 0 });
    let progress = 0;
    timerRef.current = window.setInterval(() => {
      progress = Math.min(100, progress + 5);
      setBurn({ progress });
      if (progress >= 100) {
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
        let crc = 0;
        for (let i = 0; i < staged.hex.length; i += 1) crc = (crc + staged.hex.charCodeAt(i)) >>> 0;
        setFirmware({ name: staged.name, hex: staged.hex, size: staged.size, crc32: crc });
        useSimStore.getState().reset();
        useSimStore.getState().logLine(
          `烧录完成：${staged.name} · ${staged.size} B · 校验和 0x${crc.toString(16).toUpperCase()}`,
          'ok',
        );
        showToast(`烧录完成，CPU 已复位到 ${isStm32 ? '0x08000000' : '0x0000'}`, 'ok');
        setBurn(null);
      }
    }, 45);
  };

  const phaseIndex = burn ? Math.min(phases.length - 1, Math.floor(burn.progress / (100 / phases.length))) : -1;

  if (doc.domain !== 'mcs51' && doc.domain !== 'stm32') {
    return (
      <>
        <div className="terminal">
          <div className="inspect-label"><span>固件烧录</span><span className="gt-mono">Intel HEX</span></div>
          <div className="dock-empty">
            当前工程属于{domainMeta(doc.domain).label}域。固件烧录只对 51 与 STM32 工作台开放，请切换到对应单片机域后重新打开本面板。
          </div>
        </div>
        <aside className="dock-side">
          <div className="inspect-label"><span>目标</span></div>
          <div className="param-row"><span className="param-key">仿真域</span><span className="param-val">{domainMeta(doc.domain).label}</span></div>
          <div className="param-row"><span className="param-key">固件</span><span className="param-val">不适用</span></div>
        </aside>
      </>
    );
  }

  return (
    <>
      <div className="terminal">
        <div className="inspect-label">
          <span>固件烧录</span>
          <span className="gt-mono">Intel HEX · {isStm32 ? 'STM32' : '51'}</span>
        </div>
        <div className="fw-drop" onClick={() => fileRef.current?.click()} style={{ cursor: 'pointer' }}>
          <Upload className="icon" />
          <span className="fw-drop-title">点击选择 .hex 文件</span>
          <span className="fw-drop-sub">
            解析 → 校验和 → 写入代码空间 → PC 复位到 {isStm32 ? '0x08000000' : '0x0000'}
          </span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".hex,.ihx,text/plain"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void stageFile(file);
            e.target.value = '';
          }}
        />
        <div className="fw-sample-row">
          <span className="param-key">示例固件</span>
          <PopupSelect
            dense
            className="fw-sample-select"
            value=""
            placeholder="选择内置 HEX…"
            options={samples.map((sample) => ({
              value: sample.name,
              label: `${sample.name} · ${sample.label}`,
            }))}
            onChange={(value) => {
              const sample = samples.find((s) => s.name === value);
              if (sample) stageText(sample.name, sample.hex);
            }}
            ariaLabel="示例固件"
          />
        </div>

        {staged && (
          <div className="fw-file">
            <span className="fw-file-icon"><Cpu className="icon" /></span>
            <span className="fw-file-copy">
              <span className="fw-file-name">{staged.name}</span>
              <span className="fw-file-meta">
                {staged.size} B · 0x{staged.minAddress.toString(16).toUpperCase()}–
                0x{staged.maxAddress.toString(16).toUpperCase()} ·{' '}
                {staged.errors.length === 0 ? '校验通过' : `${staged.errors.length} 个错误`}
              </span>
            </span>
          </div>
        )}

        {staged && staged.errors.length > 0 && (
          <div className="fw-errors">
            {staged.errors.slice(0, 3).map((err, i) => (
              <div key={i}>{err}</div>
            ))}
          </div>
        )}

        {burn && (
          <div className="burn-progress">
            <div className="burn-bar"><span style={{ width: `${burn.progress}%` }} /></div>
            <div className="burn-phase">
              <span>{phases[phaseIndex]}</span>
              <span className="gt-mono">{burn.progress}%</span>
            </div>
          </div>
        )}

        <div className="btn-row mt-8">
          <button
            className="btn btn--primary btn--sm"
            disabled={!staged || Boolean(burn)}
            onClick={burnFirmware}
          >
            <Play className="icon" /> 烧录并复位
          </button>
          <button
            className="btn btn--ghost btn--sm"
            disabled={!running}
            onClick={() => useSimStore.getState().setRunning(false)}
          >
            <Pause className="icon" /> 暂停
          </button>
          <button
            className="btn btn--ghost btn--sm"
            disabled={running || !doc.firmware}
            onClick={() => {
              if (!stepActiveDigital(0.001)) showToast('内核尚未就绪或当前工程没有可单步的固件', 'warn');
            }}
          >
            <StepForward className="icon" /> 单步 1ms
          </button>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              useSimStore.getState().reset();
              useSimStore.getState().logLine(`CPU 已复位，PC=${isStm32 ? '0x08000000' : '0x0000'}`, 'info');
            }}
          >
            <RotateCcw className="icon" /> 复位
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setDockTab('serial')}>
            <Terminal className="icon" /> 串口
          </button>
        </div>

        {doc.firmware ? (
          <div className="fw-file mt-8">
            <span className="fw-file-icon"><CheckCircle2 className="icon" /></span>
            <span className="fw-file-copy">
              <span className="fw-file-name">{doc.firmware.name}</span>
              <span className="fw-file-meta">
                已烧录 · {doc.firmware.size} B · checksum 0x{doc.firmware.crc32?.toString(16).toUpperCase() ?? '----'}
              </span>
            </span>
            <button className="icon-btn" onClick={() => setFirmware(null)} title="移除已烧录固件">
              <Trash2 className="icon" />
            </button>
          </div>
        ) : (
          <div className="burn-list mt-8">
            {phases.map((phase, i) => (
              <div className={`burn-step ${burn && phaseIndex >= i ? 'is-active' : ''}`} key={phase}>
                <span className="burn-step-index">{i + 1}</span> {phase}
              </div>
            ))}
          </div>
        )}
      </div>

      <aside className="dock-side">
        <div className="inspect-label"><span>目标</span></div>
        <div className="param-row"><span className="param-key">板卡</span><span className="param-val">{isStm32 ? 'STM32F103C8T6' : 'STC89C52RC'}</span></div>
        <div className="param-row"><span className="param-key">内核</span><span className="param-val">{isStm32 ? 'Cortex-M3 · WASM' : 'MCS-51 · 12 MHz'}</span></div>
        <div className="param-row"><span className="param-key">固件</span><span className="param-val">{doc.firmware?.name ?? '未烧录'}</span></div>
        <div className="param-row"><span className="param-key">大小</span><span className="param-val">{doc.firmware?.size ?? 0} B</span></div>
        {isStm32 && stm32 && (
          <>
            <div className="inspect-label mt-12"><span>运行状态</span></div>
            <div className="param-row">
              <span className="param-key">WASM</span>
              <span className="param-val">{stm32.ready ? '已就绪' : stm32.error ?? '加载中…'}</span>
            </div>
            <div className="param-row"><span className="param-key">PC</span><span className="param-val">0x{stm32.pc.toString(16).padStart(8, '0').toUpperCase()}</span></div>
            <div className="param-row"><span className="param-key">SP / LR</span><span className="param-val">0x{stm32.sp.toString(16).toUpperCase()} / 0x{stm32.lr.toString(16).toUpperCase()}</span></div>
            <div className="param-row"><span className="param-key">指令数</span><span className="param-val">{stm32.instCount}</span></div>
            <div className="param-row"><span className="param-key">UART RX</span><span className="param-val">{stm32.uartRxPending} B</span></div>
          </>
        )}
        {!isStm32 && mcu && (
          <>
            <div className="inspect-label mt-12"><span>运行状态</span></div>
            <div className="param-row"><span className="param-key">PC</span><span className="param-val">0x{mcu.pc.toString(16).padStart(4, '0').toUpperCase()}</span></div>
            <div className="param-row"><span className="param-key">周期</span><span className="param-val">{mcu.cycles}</span></div>
            <div className="param-row"><span className="param-key">P1 锁存</span><span className="param-val">0x{mcu.latches[1].toString(16).padStart(2, '0').toUpperCase()}</span></div>
            <div className="param-row"><span className="param-key">串口</span><span className="param-val">{mcu.rxPending ? `RX 待读 ${mcu.rxPending}` : '空闲'}</span></div>
          </>
        )}
      </aside>
    </>
  );
}
