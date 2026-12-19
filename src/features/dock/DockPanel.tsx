import { useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  Activity,
  AudioLines,
  Cpu,
  Gauge,
  ScrollText,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { CheckIssue, NetlistResult } from '../../model/types';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useSimStore, type ScopeState } from '../../store/useSimStore';
import { useUiStore, type DockTab, type ScopeTrigger } from '../../store/useUiStore';
import { getPart } from '../../parts/registry';
import { buildCompactNetlist } from '../ai/formats';
import { FirmwarePanel } from '../mcu/FirmwarePanel';
import { hasActiveMcu, sendSerialToMcu } from '../../engines/runtime';
import { PopupSelect } from '../../components/PopupSelect';
import {
  LOGIC_WINDOW,
  avg,
  buildScopeView,
  diff,
  resolveHistoryStart,
  signalFreqDuty,
  vpp,
  vrms,
  type ScopeViewData,
} from '../../lib/scope';

interface DockProps {
  netlist: NetlistResult;
  checks: CheckIssue[];
}

const TABS: Array<{ id: DockTab; label: string; icon: typeof Activity }> = [
  { id: 'logic', label: '逻辑分析仪', icon: Activity },
  { id: 'scope', label: '示波器', icon: AudioLines },
  { id: 'dmm', label: '万用表', icon: Gauge },
  { id: 'serial', label: '串口终端', icon: Terminal },
  { id: 'firmware', label: '固件', icon: Cpu },
  { id: 'log', label: '仿真日志', icon: ScrollText },
  { id: 'netlist', label: 'AI 助手', icon: Sparkles },
];

export function DockPanel({ netlist, checks }: DockProps) {
  const doc = useCircuitStore((s) => s.doc);
  const tab = useUiStore((s) => s.dockTab);
  const setTab = useUiStore((s) => s.setDockTab);
  const setAiOpen = useUiStore((s) => s.setAiOpen);
  const showToast = useUiStore((s) => s.showToast);
  const collapsed = useUiStore((s) => s.panelCollapsed.dock);
  const togglePanel = useUiStore((s) => s.togglePanel);
  const running = useSimStore((s) => s.running);
  const time = useSimStore((s) => s.time);
  const events = useSimStore((s) => s.events);
  const waveforms = useSimStore((s) => s.waveforms);
  const waveBase = useSimStore((s) => s.waveBase);
  const scope = useSimStore((s) => s.scope);
  const log = useSimStore((s) => s.log);
  const clearLog = useSimStore((s) => s.clearLog);
  const pinLevels = useSimStore((s) => s.pinLevels);
  const frequencies = useSimStore((s) => s.frequencies);
  const mcu = useSimStore((s) => s.mcu);
  const stm32 = useSimStore((s) => s.stm32);
  const serial = useSimStore((s) => s.serial);
  const clearSerial = useSimStore((s) => s.clearSerial);
  const netLevels = useSimStore((s) => s.netLevels);
  const meters = useSimStore((s) => s.meters);
  const scopeTimeZoom = useUiStore((s) => s.scopeTimeZoom);
  const scopeAmpZoom = useUiStore((s) => s.scopeAmpZoom);
  const scopeTrigger = useUiStore((s) => s.scopeTrigger);
  const scopeTriggerLevel = useUiStore((s) => s.scopeTriggerLevel);
  const scopeCursor = useUiStore((s) => s.scopeCursor);
  const scopeHistory = useUiStore((s) => s.scopeHistory);
  const logicHistory = useUiStore((s) => s.logicHistory);
  const dmmNet = useUiStore((s) => s.dmmNet);
  const dmmPart = useUiStore((s) => s.dmmPart);
  const setScopeTimeZoom = useUiStore((s) => s.setScopeTimeZoom);
  const setScopeAmpZoom = useUiStore((s) => s.setScopeAmpZoom);
  const setScopeTrigger = useUiStore((s) => s.setScopeTrigger);
  const setScopeTriggerLevel = useUiStore((s) => s.setScopeTriggerLevel);
  const setScopeCursor = useUiStore((s) => s.setScopeCursor);
  const setScopeHistory = useUiStore((s) => s.setScopeHistory);
  const setLogicHistory = useUiStore((s) => s.setLogicHistory);
  const setDmmNet = useUiStore((s) => s.setDmmNet);
  const setDmmPart = useUiStore((s) => s.setDmmPart);
  const [serialDraft, setSerialDraft] = useState('');
  const mcuReady = hasActiveMcu();

  const compact = useMemo(
    () =>
      buildCompactNetlist(
        doc,
        netlist,
        checks,
        { running, time, events, netLevels, pinLevels, notes: [] },
        getPart,
      ),
    [doc, netlist, checks, running, time, events, netLevels, pinLevels],
  );

  const scopeView = useMemo(
    () => buildScopeView(scope, scopeTimeZoom, scopeTrigger, scopeTriggerLevel, scopeHistory),
    [scope, scopeTimeZoom, scopeTrigger, scopeTriggerLevel, scopeHistory],
  );
  const scopeFreq = useMemo(() => signalFreqDuty(scopeView.ch1, scope.timePerSample), [scopeView.ch1, scope.timePerSample]);
  const scopeHistoryLabel = useMemo(() => {
    const dt = scope.timePerSample;
    const start = (scope.base + scopeView.startRel) * dt;
    const end = (scope.base + scopeView.startRel + scopeView.count) * dt;
    return `${formatSampleTime(start)}–${formatSampleTime(end)}`;
  }, [scope.base, scope.timePerSample, scopeView.startRel, scopeView.count]);
  const waveTotal = useMemo(() => waveforms.reduce((max, w) => Math.max(max, w.samples.length), 0), [waveforms]);
  const waveHistory = useMemo(
    () => resolveHistoryStart(waveTotal, waveBase, logicHistory, LOGIC_WINDOW),
    [waveTotal, waveBase, logicHistory],
  );
  const waveHistoryLabel = useMemo(() => {
    const start = waveBase + waveHistory.startRel + 1;
    const end = Math.min(waveBase + waveTotal, waveBase + waveHistory.startRel + LOGIC_WINDOW);
    return `样本 ${start}–${end} / ${waveBase + waveTotal}`;
  }, [waveBase, waveTotal, waveHistory.startRel]);
  const cursorIndex =
    scopeCursor === null ? null : Math.round(scopeCursor * Math.max(0, scopeView.ch1.length - 1));
  const netReading = meters.nets.find((n) => n.name === dmmNet) ?? meters.nets[0];
  const currentReading = meters.currents.find((c) => c.id === dmmPart) ?? meters.currents[0];

  const sendSerial = () => {
    if (!serialDraft) return;
    if (!sendSerialToMcu(serialDraft)) {
      showToast('当前工程没有可接收数据的 MCU 内核（51 / STM32）', 'warn');
      return;
    }
    useSimStore.getState().logLine(`串口发送 → ${serialDraft}`, 'info');
    setSerialDraft('');
  };

  return (
    <section className={`app-dock ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="dock-head">
        <div className="dock-tabs">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`dock-tab ${tab === id ? 'is-active' : ''}`}
              onClick={() => {
                setTab(id);
                if (collapsed) togglePanel('dock', false);
              }}
            >
              <Icon className="icon" /> {label}
            </button>
          ))}
        </div>
        <div className="dock-actions">
          <span className={`chip ${running ? 'chip--accent' : 'chip--muted'}`}>
            {running ? 'RUNNING' : 'PAUSED'}
          </span>
          {tab === 'log' && !collapsed && (
            <button className="icon-btn" onClick={clearLog} title="清空日志">
              <Trash2 className="icon" />
            </button>
          )}
          <button
            className="icon-btn icon-btn--sm"
            onClick={() => togglePanel('dock')}
            title={collapsed ? '展开底部面板' : '收起底部面板'}
          >
            {collapsed ? <ChevronUp className="icon" /> : <ChevronDown className="icon" />}
          </button>
        </div>
      </div>

      <div className="dock-body">
        {tab === 'logic' && (
          <>
            <div className="dock-wave dock-wave--with-history">
              <div className="dock-wave-canvas">
                {waveforms.length > 0 ? (
                  <WaveBoard waves={waveforms} startRel={waveHistory.startRel} />
                ) : (
                  <DockEmpty text="运行仿真后，逻辑分析仪会显示各信号波形与实测频率。" />
                )}
              </div>
              {waveforms.length > 0 && (
                <HistorySlider
                  label="逻辑分析仪历史波形"
                  max={waveHistory.maxStart}
                  value={waveHistory.startRel}
                  info={waveHistoryLabel}
                  onChange={(rel) =>
                    setLogicHistory(rel >= waveHistory.maxStart ? null : waveBase + rel)
                  }
                />
              )}
            </div>
            <aside className="dock-side">
              <div className="inspect-label">
                <span>信号</span>
                <span className="gt-mono">{waveforms.length}/8</span>
              </div>
              {waveforms.map((w, i) => {
                const level = netLevels[w.name] ?? 'z';
                const freq = frequencies.find((f) => f.name === w.name)?.hz ?? 0;
                return (
                  <div className="channel-row" key={w.name}>
                    <span className={`channel-swatch channel-swatch--${(i % 4) + 1}`} />
                    <span>{w.name}</span>
                    <span className="channel-value">
                      {String(level).toUpperCase()} · {formatHz(freq)}
                    </span>
                  </div>
                );
              })}
              {waveforms.length === 0 && <div className="channel-row">等待采样…</div>}
              <div className="inspect-label mt-12">
                <span>仿真</span>
              </div>
              <div className="param-row">
                <span className="param-key">时间</span>
                <span className="param-val">{time.toFixed(2)} s</span>
              </div>
              <div className="param-row">
                <span className="param-key">网络变化</span>
                <span className="param-val">{events}</span>
              </div>
              <div className="inspect-label mt-12">
                <span>频率</span>
                <span className="gt-mono">{frequencies.length} 路</span>
              </div>
              {frequencies.length > 0 ? (
                frequencies.map((f) => (
                  <div className="param-row" key={f.name}>
                    <span className="param-key">{f.name}</span>
                    <span className="param-val">{formatHz(f.hz)}</span>
                  </div>
                ))
              ) : (
                <div className="param-row">
                  <span className="param-key">实测</span>
                  <span className="param-val">等待采样</span>
                </div>
              )}
            </aside>
          </>
        )}

        {tab === 'scope' && (
          <>
            <div className="dock-wave dock-wave--with-history">
              <div className="dock-wave-canvas">
                {scope.ch1.length > 0 ? (
                  <ScopeBoard
                    scope={scope}
                    view={scopeView}
                    ampZoom={scopeAmpZoom}
                    cursor={scopeCursor}
                    onCursor={setScopeCursor}
                  />
                ) : (
                  <DockEmpty
                    text={
                      doc.domain === 'analog' || doc.domain === 'power'
                        ? '点击顶栏“运行”，示波器将显示 brownout 求解器输出的 VOUT 曲线。'
                        : '当前工程属于数字域；切换到模电或电力电子工程可查看模拟波形。'
                    }
                  />
                )}
              </div>
              {scope.ch1.length > 0 && (
                <HistorySlider
                  label="示波器历史波形"
                  max={scopeView.maxStart}
                  value={scopeView.startRel}
                  info={scopeHistoryLabel}
                  onChange={(rel) =>
                    setScopeHistory(rel >= scopeView.maxStart ? null : scope.base + rel)
                  }
                />
              )}
            </div>
            <aside className="dock-side">
              <div className="inspect-label"><span>通道</span><span className="gt-mono">2 CH</span></div>
              <div className="channel-row">
                <span className="channel-swatch channel-swatch--1" />
                {scope.label1}
                <span className="channel-value">{latest(scope.ch1).toFixed(2)} V</span>
              </div>
              <div className="channel-row">
                <span className="channel-swatch channel-swatch--3" />
                {scope.label2}
                <span className="channel-value">{latest(scope.ch2).toFixed(2)} V</span>
              </div>

              <div className="inspect-label mt-12"><span>测量</span></div>
              <div className="param-row"><span className="param-key">Vpp</span><span className="param-val">{vpp(scopeView.ch1).toFixed(2)} V</span></div>
              <div className="param-row"><span className="param-key">Vavg</span><span className="param-val">{avg(scopeView.ch1).toFixed(2)} V</span></div>
              <div className="param-row"><span className="param-key">Vrms</span><span className="param-val">{vrms(scopeView.ch1).toFixed(2)} V</span></div>
              <div className="param-row"><span className="param-key">频率</span><span className="param-val">{formatHz(scopeFreq.hz)}</span></div>
              <div className="param-row"><span className="param-key">占空比</span><span className="param-val">{scopeFreq.duty.toFixed(1)} %</span></div>
              <div className="param-row"><span className="param-key">CH1−CH2 Vpp</span><span className="param-val">{vpp(diff(scopeView.ch1, scopeView.ch2)).toFixed(2)} V</span></div>
              <div className="param-row"><span className="param-key">时间窗</span><span className="param-val">{formatWindow(scope)}</span></div>

              <div className="inspect-label mt-12"><span>时基</span><span className="gt-mono">{scopeTimeZoom}×</span></div>
              <div className="scope-btn-row">
                {[1, 2, 4].map((zoom) => (
                  <button
                    key={zoom}
                    className={`chip ${scopeTimeZoom === zoom ? 'chip--active' : ''}`}
                    onClick={() => setScopeTimeZoom(zoom)}
                  >
                    {zoom}×
                  </button>
                ))}
              </div>
              <div className="inspect-label"><span>幅度</span><span className="gt-mono">{scopeAmpZoom}×</span></div>
              <div className="scope-btn-row">
                {[0.5, 1, 2].map((zoom) => (
                  <button
                    key={zoom}
                    className={`chip ${scopeAmpZoom === zoom ? 'chip--active' : ''}`}
                    onClick={() => setScopeAmpZoom(zoom)}
                  >
                    {zoom}×
                  </button>
                ))}
              </div>
              <div className="inspect-label"><span>触发</span></div>
              <div className="scope-btn-row">
                <PopupSelect
                  dense
                  className="dock-select"
                  minPanelWidth={140}
                  value={scopeTrigger}
                  options={[
                    { value: 'off', label: '关闭' },
                    { value: 'auto', label: '自动' },
                    { value: 'rising', label: '上升沿' },
                    { value: 'falling', label: '下降沿' },
                  ]}
                  onChange={(value) => setScopeTrigger(value as ScopeTrigger)}
                  ariaLabel="触发方式"
                />
                <PopupSelect
                  dense
                  className="dock-select"
                  minPanelWidth={110}
                  value={String(scopeTriggerLevel)}
                  options={[
                    { value: '25', label: '25%' },
                    { value: '50', label: '50%' },
                    { value: '75', label: '75%' },
                  ]}
                  onChange={(value) => setScopeTriggerLevel(Number(value))}
                  ariaLabel="触发电平"
                />
              </div>

              {cursorIndex !== null && scopeView.ch1[cursorIndex] !== undefined ? (
                <>
                  <div className="inspect-label mt-12">
                    <span>游标</span>
                    <button className="chip" onClick={() => setScopeCursor(null)}>清除</button>
                  </div>
                  <div className="param-row">
                    <span className="param-key">Δt</span>
                    <span className="param-val">{(cursorIndex * scope.timePerSample * 1000).toFixed(3)} ms</span>
                  </div>
                  <div className="param-row"><span className="param-key">CH1</span><span className="param-val">{scopeView.ch1[cursorIndex].toFixed(3)} V</span></div>
                  <div className="param-row"><span className="param-key">CH2</span><span className="param-val">{(scopeView.ch2[cursorIndex] ?? 0).toFixed(3)} V</span></div>
                </>
              ) : (
                <div className="scope-hint">点击波形放置游标，拖动可读取 Δt 与瞬时电压。</div>
              )}

              <div className="inspect-label mt-12"><span>状态</span></div>
              <div className="param-row"><span className="param-key">引擎</span><span className="param-val">{doc.domain === 'power' ? 'brownout · 功率' : 'brownout · MNA'}</span></div>
            </aside>
          </>
        )}

        {tab === 'dmm' && (
          <>
            <div className="terminal">
              <div className="inspect-label"><span>万用表</span><span className="gt-mono">DC 电压 / 支路电流</span></div>
              {doc.domain === 'analog' || doc.domain === 'power' ? (
                netReading ? (
                  <>
                    <div className="dmm-display">
                      <div className="dmm-value">
                        {netReading.v.toFixed(3)}
                        <span className="dmm-unit">V</span>
                      </div>
                      <div className="dmm-sub">{netReading.name} · 红表笔对 GND</div>
                    </div>
                    <div className="dmm-row">
                      <span className="param-key">电压档</span>
                      <PopupSelect
                        dense
                        className="dock-select"
                        minPanelWidth={150}
                        value={netReading.name}
                        options={meters.nets.map((n) => ({ value: n.name, label: n.name }))}
                        onChange={setDmmNet}
                        ariaLabel="选择测量网络"
                      />
                    </div>

                    {currentReading && (
                      <>
                        <div className="dmm-display">
                          <div className="dmm-value">
                            {formatCurrent(currentReading.a)}
                          </div>
                          <div className="dmm-sub">{currentReading.label} · 支路电流</div>
                        </div>
                        <div className="dmm-row">
                          <span className="param-key">电流档</span>
                          <PopupSelect
                            dense
                            className="dock-select"
                            minPanelWidth={150}
                            value={currentReading.id}
                            options={meters.currents.map((c) => ({ value: c.id, label: c.label }))}
                            onChange={setDmmPart}
                            ariaLabel="选择测量器件"
                          />
                        </div>
                      </>
                    )}

                    <div className="inspect-label mt-12"><span>节点电压</span></div>
                    {meters.nets.slice(0, 10).map((n) => (
                      <div className="param-row" key={n.name}>
                        <span className="param-key">{n.name}</span>
                        <span className="param-val">{n.v.toFixed(3)} V</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <DockEmpty text="点击“运行”后，万用表将读取各节点电压与器件支路电流。" />
                )
              ) : (
                <DockEmpty text="万用表用于模电 / 电力电子工程；数电与 MCU 工程请使用逻辑分析仪或串口终端。" />
              )}
            </div>
            <aside className="dock-side">
              <div className="inspect-label"><span>档位</span></div>
              <div className="param-row"><span className="param-key">电压</span><span className="param-val">DC</span></div>
              <div className="param-row">
                <span className="param-key">电流</span>
                <span className="param-val">{currentReading ? formatCurrent(currentReading.a) : '—'}</span>
              </div>
              <div className="inspect-label mt-12"><span>说明</span></div>
              <p className="inspect-desc">
                电压档读取所选网络对 GND 的瞬时电压；电流档读取所选器件从第一个引脚流向第二个引脚的支路电流。
              </p>
              <div className="param-row"><span className="param-key">网络数</span><span className="param-val">{meters.nets.length}</span></div>
              <div className="param-row"><span className="param-key">可测器件</span><span className="param-val">{meters.currents.length}</span></div>
            </aside>
          </>
        )}

        {tab === 'serial' && (
          <>
            <div className="terminal">
              <div className="terminal-line terminal-dim">
                [serial]{' '}
                {doc.domain === 'mcs51'
                  ? 'UART · 9600 8N1 · 51 内核'
                  : doc.domain === 'stm32'
                    ? 'USART1 · 9600 8N1 · STM32 内核'
                    : '9600 8N1 · 无 MCU'}{' '}
                · {doc.firmware ? `${doc.firmware.name} 已载入` : '等待固件'}
              </div>
              {serial && <div className="terminal-line terminal-ok" style={{ whiteSpace: 'pre-wrap' }}>{serial}</div>}
              {!serial && <div className="terminal-line terminal-dim">等待串口数据…</div>}
              {log.slice(-14).map((line, i) => (
                <div className="terminal-line" key={i}>
                  <span className="terminal-time">[{line.t.toFixed(2)}s]</span>{' '}
                  <span className={line.level === 'warn' ? 'terminal-warn' : line.level === 'ok' ? 'terminal-ok' : ''}>{line.text}</span>
                </div>
              ))}
              <form
                className="serial-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendSerial();
                }}
              >
                <span className="terminal-prompt-label">{doc.domain === 'stm32' ? 'STM32>' : '8051>'}</span>
                <input
                  className="serial-input"
                  value={serialDraft}
                  onChange={(e) => setSerialDraft(e.target.value)}
                  placeholder={
                    mcuReady
                      ? stm32
                        ? '输入要发送到 USART1 的文本，回车发送'
                        : '输入要发送到 SBUF 的文本，回车发送'
                      : '当前工程没有可接收数据的内核'
                  }
                  disabled={!mcuReady}
                  aria-label="串口发送"
                />
                <button className="btn btn--primary btn--sm" type="submit" disabled={!mcuReady || !serialDraft}>
                  <Send className="icon" /> 发送
                </button>
              </form>
            </div>
            <aside className="dock-side">
              <div className="inspect-label">
                <span>串口</span>
                <button className="icon-btn" onClick={clearSerial} title="清空串口">
                  <Trash2 className="icon" />
                </button>
              </div>
              <div className="param-row"><span className="param-key">接收</span><span className="param-val">{serial.length} 字符</span></div>
              <div className="param-row">
                <span className="param-key">RX 待读</span>
                <span className="param-val">{mcu?.rxPending ?? stm32?.uartRxPending ?? 0} B</span>
              </div>
              <div className="param-row"><span className="param-key">波特率</span><span className="param-val">9600</span></div>
              <div className="param-row"><span className="param-key">数据位</span><span className="param-val">8</span></div>
              <div className="param-row"><span className="param-key">校验</span><span className="param-val">NONE</span></div>
              <div className="param-row"><span className="param-key">停止位</span><span className="param-val">1</span></div>
              {stm32 && (
                <>
                  <div className="inspect-label mt-12"><span>STM32</span></div>
                  <div className="param-row">
                    <span className="param-key">WASM</span>
                    <span className="param-val">{stm32.ready ? '已就绪' : stm32.error ?? '加载中…'}</span>
                  </div>
                  <div className="param-row"><span className="param-key">PC</span><span className="param-val">0x{stm32.pc.toString(16).padStart(8, '0').toUpperCase()}</span></div>
                  <div className="param-row"><span className="param-key">指令数</span><span className="param-val">{stm32.instCount}</span></div>
                </>
              )}
              {!stm32 && mcu && (
                <>
                  <div className="inspect-label mt-12"><span>MCU</span></div>
                  <div className="param-row"><span className="param-key">PC</span><span className="param-val">0x{mcu.pc.toString(16).padStart(4, '0').toUpperCase()}</span></div>
                  <div className="param-row"><span className="param-key">周期</span><span className="param-val">{mcu.cycles}</span></div>
                  <div className="param-row">
                    <span className="param-key">SCON</span>
                    <span className="param-val">
                      0x{(mcu.sfr?.scon ?? 0).toString(16).padStart(2, '0').toUpperCase()} ·{' '}
                      {(mcu.sfr?.scon ?? 0) & 0x10 ? 'REN=1' : 'REN=0'}
                    </span>
                  </div>
                </>
              )}
            </aside>
          </>
        )}

        {tab === 'firmware' && <FirmwarePanel />}

        {tab === 'log' && (
          <div className="terminal">
            {log.length === 0 && <div className="terminal-line terminal-dim">暂无日志。点击顶栏“运行”开始仿真。</div>}
            {log.map((line, i) => (
              <div className={`terminal-line terminal-line--${line.level}`} key={i}>
                <span className="terminal-time">[{line.t.toFixed(3)}s]</span>{' '}
                <span
                  className={
                    line.level === 'error'
                      ? 'terminal-error'
                      : line.level === 'warn'
                        ? 'terminal-warn'
                        : line.level === 'ok'
                          ? 'terminal-ok'
                          : ''
                  }
                >
                  {line.text}
                </span>
              </div>
            ))}
            <div className="terminal-prompt"><span>log&gt;</span><span className="terminal-cursor" /></div>
          </div>
        )}

        {tab === 'netlist' && (
          <div className="terminal">
            <div className="inspect-label">
              <span>网表预览</span>
              <button className="btn btn--primary btn--sm" onClick={() => setAiOpen(true)}>
                <Sparkles className="icon" /> 打开 AI 助手
              </button>
            </div>
            <pre className="ai-preview">{compact.split('\n').slice(0, 26).join('\n')}</pre>
          </div>
        )}
      </div>
    </section>
  );
}

function DockEmpty({ text }: { text: string }) {
  return <div className="dock-empty">{text}</div>;
}

const latest = (arr: number[]): number => (arr.length > 0 ? arr[arr.length - 1] : 0);
const formatHz = (hz: number): string => {
  if (!Number.isFinite(hz) || hz <= 0) return '—';
  if (hz >= 1_000_000) return `${(hz / 1_000_000).toFixed(2)} MHz`;
  if (hz >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz.toFixed(hz < 10 ? 2 : 1)} Hz`;
};
const formatCurrent = (amps: number): string => {
  const abs = Math.abs(amps);
  if (abs >= 1) return `${amps.toFixed(3)} A`;
  if (abs >= 1e-3) return `${(amps * 1e3).toFixed(3)} mA`;
  if (abs >= 1e-6) return `${(amps * 1e6).toFixed(2)} µA`;
  return `${amps.toExponential(2)} A`;
};
const formatSampleTime = (seconds: number): string => {
  if (!Number.isFinite(seconds)) return '—';
  const abs = Math.abs(seconds);
  if (abs >= 1) return `${seconds.toFixed(2)} s`;
  if (abs >= 1e-3) return `${(seconds * 1e3).toFixed(2)} ms`;
  return `${(seconds * 1e6).toFixed(0)} µs`;
};
const formatWindow = (scope: ScopeState): string => {
  const seconds = scope.ch1.length * scope.timePerSample;
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  return formatSampleTime(seconds);
};

function HistorySlider({
  label,
  max,
  value,
  info,
  onChange,
}: {
  label: string;
  max: number;
  value: number;
  info: string;
  onChange: (value: number) => void;
}) {
  const safeMax = Math.max(0, Math.round(max));
  const safeValue = safeMax <= 0 ? 0 : Math.min(safeMax, Math.max(0, Math.round(value)));
  return (
    <div className="wave-history">
      <span className="wave-history-end">最早</span>
      <input
        type="range"
        className="wave-history-slider"
        min={0}
        max={Math.max(1, safeMax)}
        step={1}
        value={safeValue}
        disabled={safeMax <= 0}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        title="拖动回看历史波形，滑到最右恢复实时跟随"
      />
      <span className="wave-history-end">最新</span>
      <span className="wave-history-info">{info}</span>
    </div>
  );
}

function ScopeBoard({
  scope,
  view,
  ampZoom,
  cursor,
  onCursor,
}: {
  scope: ScopeState;
  view: ScopeViewData;
  ampZoom: number;
  cursor: number | null;
  onCursor: (fraction: number | null) => void;
}) {
  const W = 640;
  const H = 200;
  const pad = 22;
  const ch1 = view.ch1;
  const ch2 = view.ch2;
  const n = Math.max(ch1.length, 1);
  const vmax = Math.max(0.1, scope.vmax / Math.max(0.1, ampZoom));
  const lo = -vmax * 0.15;
  const y = (v: number) => H - pad - ((v - lo) / (vmax - lo)) * (H - pad * 2);
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const line = (arr: number[]) =>
    arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = ch1.length > 0 ? `${line(ch1)} L${x(ch1.length - 1)} ${H - pad} L0 ${H - pad} Z` : '';
  const cursorIndex = cursor === null ? null : Math.round(cursor * Math.max(0, n - 1));
  const setFromEvent = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    onCursor(fraction);
  };
  return (
    <svg
      className="scope-svg"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      style={{ cursor: 'crosshair' }}
      onClick={setFromEvent}
      onMouseMove={(event) => {
        if (event.buttons === 1) setFromEvent(event);
      }}
    >
      {Array.from({ length: 9 }).map((_, i) => (
        <line key={`v${i}`} x1={(i * W) / 8} y1={0} x2={(i * W) / 8} y2={H} className={i % 4 === 0 ? 'wave-grid--strong' : 'wave-grid'} />
      ))}
      {Array.from({ length: 5 }).map((_, i) => {
        const gy = pad + (i * (H - pad * 2)) / 4;
        return (
          <line key={`h${i}`} x1={0} y1={gy} x2={W} y2={gy} className={i === 4 ? 'wave-grid--strong' : 'wave-grid'} />
        );
      })}
      {area && <path d={area} fill="color-mix(in srgb, var(--golden-chart-5) 10%, transparent)" />}
      {ch2.length > 0 && <path d={line(ch2)} className="trace-2 trace--thin" />}
      {ch1.length > 0 && <path d={line(ch1)} className="trace-3" />}
      {cursorIndex !== null && ch1[cursorIndex] !== undefined && (
        <g pointerEvents="none">
          <line x1={x(cursorIndex)} y1={0} x2={x(cursorIndex)} y2={H} className="scope-cursor-line" />
          <circle cx={x(cursorIndex)} cy={y(ch1[cursorIndex])} r={3.2} className="trace-3" />
          {ch2[cursorIndex] !== undefined && (
            <circle cx={x(cursorIndex)} cy={y(ch2[cursorIndex])} r={3.2} className="trace-2" />
          )}
        </g>
      )}
    </svg>
  );
}

function WaveBoard({
  waves,
  startRel,
}: {
  waves: Array<{ name: string; samples: number[] }>;
  startRel: number;
}) {
  const rows = waves.slice(0, 8);
  const height = 200;
  const width = 640;
  const rowH = height / Math.max(rows.length, 1);
  const windowSize = LOGIC_WINDOW;
  const maxLen = rows.reduce((max, row) => Math.max(max, row.samples.length), 0);
  // 样本不足一屏时仍按原来的方式右对齐；否则按滑块选择的历史窗口截取。
  const renderStart = maxLen < windowSize ? maxLen - windowSize : startRel;
  const stepX = width / windowSize;
  return (
    <svg className="scope-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      {Array.from({ length: 17 }).map((_, i) => (
        <line key={`v${i}`} x1={i * 40} y1={0} x2={i * 40} y2={height} className={i % 4 === 0 ? 'wave-grid--strong' : 'wave-grid'} />
      ))}
      {rows.map((row, i) => {
        const base = i * rowH + rowH / 2;
        const amp = rowH * 0.32;
        const offsetFromLatest = maxLen - row.samples.length;
        const localStart = renderStart - offsetFromLatest;
        const localEnd = localStart + windowSize;
        const from = Math.max(0, Math.ceil(localStart));
        const to = Math.min(row.samples.length, Math.ceil(localEnd));
        let d = '';
        let first = true;
        for (let j = from; j < to; j += 1) {
          const x = (j - localStart) * stepX;
          const y = base + (0.5 - row.samples[j]) * 2 * amp;
          d += first ? `M${x.toFixed(1)} ${y.toFixed(1)}` : `H${x.toFixed(1)} V${y.toFixed(1)}`;
          first = false;
        }
        return <path key={row.name} d={d} className={`trace-${(i % 4) + 1} trace--thin`} />;
      })}
    </svg>
  );
}
