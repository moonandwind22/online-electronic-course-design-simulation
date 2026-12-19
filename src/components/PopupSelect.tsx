import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, Search } from 'lucide-react';

export interface PopupSelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface PopupPlacementOptions {
  minWidth?: number;
  maxHeight?: number;
  estimatedHeight?: number;
  preferTop?: boolean;
}

/**
 * 计算锚定在触发器附近的面板位置：优先贴近触发器（间距 6px），
 * 下方空间不足或指定 preferTop 时向上弹出，避免面板远离触发按钮。
 */
export function computePopupStyle(anchor: DOMRect, options: PopupPlacementOptions = {}): CSSProperties {
  const margin = 8;
  const gap = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(anchor.width, options.minWidth ?? 200), Math.max(160, vw - margin * 2));
  const left = Math.min(Math.max(margin, anchor.left), Math.max(margin, vw - width - margin));
  const spaceBelow = Math.max(0, vh - anchor.bottom - margin);
  const spaceAbove = Math.max(0, anchor.top - margin);
  const estimated = options.estimatedHeight ?? 220;
  const openUp = Boolean(options.preferTop) || (spaceBelow < Math.min(estimated, 180) && spaceAbove > spaceBelow);
  const available = Math.max(72, (openUp ? spaceAbove : spaceBelow) - gap);
  const maxHeight = Math.min(options.maxHeight ?? 320, available);
  if (openUp) {
    return {
      position: 'fixed',
      left,
      width,
      bottom: vh - anchor.top + gap,
      maxHeight,
      zIndex: 90,
    };
  }
  return {
    position: 'fixed',
    left,
    width,
    top: anchor.bottom + gap,
    maxHeight,
    zIndex: 90,
  };
}

interface PopupSelectProps {
  value: string;
  options: PopupSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  title?: string;
  placeholder?: string;
  id?: string;
  className?: string;
  triggerClassName?: string;
  panelClassName?: string;
  dense?: boolean;
  compact?: boolean;
  disabled?: boolean;
  preferTop?: boolean;
  minPanelWidth?: number;
  maxPanelHeight?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
}

export function PopupSelect({
  value,
  options,
  onChange,
  ariaLabel,
  title,
  placeholder,
  id,
  className,
  triggerClassName,
  panelClassName,
  dense = false,
  compact = false,
  disabled = false,
  preferTop = false,
  minPanelWidth,
  maxPanelHeight,
  searchable,
  searchPlaceholder = '搜索选项',
}: PopupSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [panelStyle, setPanelStyle] = useState<CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const openPanel = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPanelStyle(
      computePopupStyle(rect, {
        minWidth: minPanelWidth ?? Math.max(190, rect.width),
        maxHeight: maxPanelHeight ?? 300,
        estimatedHeight: Math.min(300, options.length * 34 + 20),
        preferTop,
      }),
    );
    setQuery('');
    setOpen(true);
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
    if (!key) return options;
    return options.filter((option) => option.label.toLowerCase().includes(key) || option.value.toLowerCase().includes(key));
  }, [options, query]);

  const selected = options.find((option) => option.value === value);
  const showSearch = searchable ?? options.length > 7;

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={rootRef} className={`popup-select ${compact ? 'is-compact' : ''} ${dense ? 'is-dense' : ''} ${className ?? ''}`}>
      <button
        type="button"
        id={id}
        className={`popup-select-trigger ${triggerClassName ?? ''} ${open ? 'is-open' : ''}`}
        onClick={() => (open ? setOpen(false) : openPanel())}
        disabled={disabled}
        title={title ?? ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <span className="popup-select-value">{selected ? selected.label : placeholder ?? value}</span>
        <ChevronDown className={`icon popup-select-caret ${open ? 'is-open' : ''}`} />
      </button>
      {open &&
        panelStyle &&
        createPortal(
          <div
            ref={panelRef}
            className={`model-picker-panel popup-select-panel ${panelClassName ?? ''}`}
            style={panelStyle}
            role="listbox"
            aria-label={ariaLabel}
          >
            {showSearch && (
              <div className="model-picker-search">
                <Search className="icon" />
                <input
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchPlaceholder}
                  spellCheck={false}
                />
              </div>
            )}
            <div className="model-picker-list">
              {filtered.length === 0 ? (
                <div className="model-picker-empty">没有匹配的选项</div>
              ) : (
                filtered.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    disabled={option.disabled}
                    className={`model-picker-option popup-select-option ${option.value === value ? 'is-active' : ''}`}
                    onClick={() => choose(option.value)}
                  >
                    <span className="popup-select-option-text">
                      <span>{option.label}</span>
                      {option.hint && <span className="popup-select-option-hint">{option.hint}</span>}
                    </span>
                    {option.value === value && <CheckCircle2 className="icon" />}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
