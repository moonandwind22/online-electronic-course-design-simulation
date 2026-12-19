import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, RotateCw, Search } from 'lucide-react';
import { computePopupStyle } from '../../components/PopupSelect';

interface Props {
  value: string;
  options: string[];
  onChange: (model: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  status?: string;
  placeholder?: string;
  compact?: boolean;
  allowCustom?: boolean;
  /** 靠近窗口底部时强制向上弹出，并紧贴触发按钮。 */
  preferTop?: boolean;
}

export function ModelPicker({
  value,
  options,
  onChange,
  onRefresh,
  refreshing = false,
  status,
  placeholder = '选择模型',
  compact = false,
  allowCustom = true,
  preferTop = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState('');
  const [panelStyle, setPanelStyle] = useState<CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const openPanel = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPanelStyle(
      computePopupStyle(rect, {
        minWidth: 260,
        maxHeight: 330,
        estimatedHeight: 300,
        preferTop,
      }),
    );
    setOpen(true);
    setQuery('');
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const key = query.trim().toLowerCase();
    return key ? options.filter((model) => model.toLowerCase().includes(key)) : options;
  }, [options, query]);

  const choose = (model: string) => {
    const next = model.trim();
    if (!next) return;
    onChange(next);
    setOpen(false);
    setCustom('');
  };

  return (
    <div ref={rootRef} className={`model-picker ${compact ? 'is-compact' : ''}`}>
      <button type="button" className="model-picker-trigger" onClick={() => (open ? setOpen(false) : openPanel())} title={value || placeholder}>
        <span className="model-picker-value">{value || placeholder}</span>
        <ChevronDown className={`icon model-picker-caret ${open ? 'is-open' : ''}`} />
      </button>
      {open &&
        panelStyle &&
        createPortal(
          <div ref={panelRef} className="model-picker-panel" style={panelStyle}>
            <div className="model-picker-search">
              <Search className="icon" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索模型" spellCheck={false} />
              {onRefresh && (
                <button type="button" className="icon-btn" onClick={onRefresh} disabled={refreshing} title="刷新模型列表">
                  <RotateCw className={`icon ${refreshing ? 'ai-spin' : ''}`} />
                </button>
              )}
            </div>
            <div className="model-picker-list">
              {filtered.length === 0 ? (
                <div className="model-picker-empty">{options.length === 0 ? '暂无模型，可刷新或手动输入' : '没有匹配的模型'}</div>
              ) : (
                filtered.map((model) => (
                  <button
                    key={model}
                    type="button"
                    className={`model-picker-option ${model === value ? 'is-active' : ''}`}
                    onClick={() => choose(model)}
                  >
                    <span>{model}</span>
                    {model === value && <CheckCircle2 className="icon" />}
                  </button>
                ))
              )}
            </div>
            {status && <div className="model-picker-status">{status}</div>}
            {allowCustom && (
              <div className="model-picker-custom">
                <input
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') choose(custom);
                  }}
                  placeholder="手动输入模型名"
                />
                <button type="button" className="btn btn--primary btn--sm" disabled={!custom.trim()} onClick={() => choose(custom)}>
                  使用
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
