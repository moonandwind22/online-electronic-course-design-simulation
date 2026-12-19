import { useEffect, useState } from 'react';
import { Pencil, RotateCcw, X } from 'lucide-react';
import { useUiStore } from '../store/useUiStore';
import {
  SHORTCUT_DEFS,
  SHORTCUT_GROUP_LABELS,
  findShortcutConflict,
  formatShortcut,
  shortcutFromEvent,
  type ShortcutAction,
  type ShortcutGroup,
} from '../lib/shortcuts';

const GROUP_ORDER: ShortcutGroup[] = ['canvas', 'edit', 'layout', 'ai'];

const FIXED_SHORTCUTS: Array<[string, string]> = [
  ['中键拖拽', '平移画布'],
  ['滚轮', '以光标为中心缩放'],
  ['点击引脚', '开始 / 完成连线'],
  ['点击导线', '把导线接入已有网络'],
  ['拖动导线', '调整走线，引脚连接不变'],
  ['拖动位号 / 数值', '移动文本并显示引线'],
  ['从器件库拖拽', '放到画布指定位置'],
  ['Ctrl / Cmd + 点击', '多选器件'],
  ['数字键 1–8', '触发画布上的按键开关'],
  ['Esc', '取消连线、关闭弹层或退出布线'],
];

export function ShortcutsModal() {
  const open = useUiStore((s) => s.shortcutsOpen);
  const setOpen = useUiStore((s) => s.setShortcutsOpen);
  const shortcuts = useUiStore((s) => s.shortcuts);
  const setShortcut = useUiStore((s) => s.setShortcut);
  const resetShortcuts = useUiStore((s) => s.resetShortcuts);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [captureError, setCaptureError] = useState('');

  useEffect(() => {
    if (open) return;
    setRecording(null);
    setCaptureError('');
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape' || event.key === 'Esc') {
        setRecording(null);
        setCaptureError('');
        return;
      }
      const combo = shortcutFromEvent(event);
      if (!combo) return;
      const conflict = findShortcutConflict(shortcuts, recording, combo);
      if (conflict) {
        setCaptureError(`${formatShortcut(combo)} 与「${conflict.def.label}」冲突，请换一个按键或组合键`);
        return;
      }
      setShortcut(recording, [combo]);
      setRecording(null);
      setCaptureError('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, shortcuts, setShortcut]);

  if (!open) return null;

  return (
    <>
      <div className="ai-scrim" onClick={() => setOpen(false)} />
      <div className="shortcut-modal" role="dialog" aria-label="快捷键">
        <div className="ai-head">
          <div>
            <h2 className="ai-title">快捷键</h2>
            <div className="ai-sub">点击右侧按键可自定义修改，修改立即生效并保存在本机</div>
          </div>
          <div className="shortcut-head-actions">
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                resetShortcuts();
                setRecording(null);
                setCaptureError('');
              }}
              title="恢复全部默认快捷键"
            >
              <RotateCcw className="icon" /> 恢复默认
            </button>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="关闭">
              <X className="icon" />
            </button>
          </div>
        </div>
        {captureError && (
          <div className="shortcut-error" role="alert">
            {captureError}
          </div>
        )}
        <div className="shortcut-list">
          {GROUP_ORDER.map((group) => {
            const defs = SHORTCUT_DEFS.filter((def) => def.group === group);
            if (defs.length === 0) return null;
            return (
              <section className="shortcut-section" key={group}>
                <div className="shortcut-section-title">{SHORTCUT_GROUP_LABELS[group]}</div>
                {defs.map((def) => {
                  const active = recording === def.id;
                  return (
                    <div className={`shortcut-row shortcut-row--editable ${active ? 'is-recording' : ''}`} key={def.id}>
                      <span className="shortcut-desc">
                        <strong>{def.label}</strong>
                        <em>{def.description}</em>
                      </span>
                      <button
                        type="button"
                        className="shortcut-edit-btn"
                        onClick={() => {
                          setCaptureError('');
                          setRecording(active ? null : def.id);
                        }}
                        title={active ? '按 Esc 取消' : '点击修改快捷键'}
                      >
                        {active ? (
                          <span className="shortcut-recording">按下新快捷键…</span>
                        ) : (
                          <>
                            {(shortcuts[def.id] ?? []).map((combo) => (
                              <kbd key={combo}>{formatShortcut(combo)}</kbd>
                            ))}
                            <Pencil className="icon shortcut-edit-icon" />
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </section>
            );
          })}
          <section className="shortcut-section">
            <div className="shortcut-section-title">鼠标与固定操作</div>
            {FIXED_SHORTCUTS.map(([key, desc]) => (
              <div className="shortcut-row" key={key}>
                <kbd>{key}</kbd>
                <span>{desc}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
