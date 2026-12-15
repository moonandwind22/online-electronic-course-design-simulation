import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, RotateCw, Search } from 'lucide-react';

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
}

/**
 * 模型选择器：可搜索、刷新模型列表，也支持手动输入模型名。
 * 面板使用 fixed 定位，避免被抽屉或设置页的滚动容器裁剪。
 */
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
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState('');
  const [panel, setPanel] = useState<{ top: number; left: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const openPanel = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(Math.max(rect.width, 260), window.innerWidth - 24);
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
    const estimatedHeight = 330;
    const top =
      rect.bottom + estimatedHeight + 12 > window.innerHeight
        ? Math.max(12, rect.top - estimatedHeight - 6)
        : rect.bottom + 6;
    setPanel({ top, left, width });
    setOpen(true);
    setQuery('');
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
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
      <button
        type="button"
        className="model-picker-trigger"
        onClick={() => (open ? setOpen(false) : openPanel())}
        title={value || placeholder}
      >
        <span className="model-picker-value">{value || placeholder}</span>
        <ChevronDown className={`icon model-picker-caret ${open ? 'is-open' : ''}`} />
      </button>
      {open && panel && (
        <div
          className="model-picker-panel"
          style={{ top: panel.top, left: panel.left, width: panel.width }}
        >
          <div className="model-picker-search">
            <Search className="icon" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索模型"
              spellCheck={false}
            />
            {onRefresh && (
              <button
                type="button"
                className="icon-btn"
                onClick={onRefresh}
                disabled={refreshing}
                title="刷新模型列表"
              >
                <RotateCw className={`icon ${refreshing ? 'ai-spin' : ''}`} />
              </button>
            )}
          </div>
          <div className="model-picker-list">
            {filtered.length === 0 ? (
              <div className="model-picker-empty">
                {options.length === 0 ? '暂无模型，可刷新或手动输入' : '没有匹配的模型'}
              </div>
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
                onChange={(event) => setCustom(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') choose(custom);
                }}
                placeholder="手动输入模型名"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={!custom.trim()}
                onClick={() => choose(custom)}
              >
                使用
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
