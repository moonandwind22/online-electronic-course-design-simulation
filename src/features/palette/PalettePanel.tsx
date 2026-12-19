import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Search, Star } from 'lucide-react';
import { useCircuitStore } from '../../store/useCircuitStore';
import { useUiStore } from '../../store/useUiStore';
import { CATEGORY_ORDER, partsForDomain } from '../../parts/registry';
import { partSvgAssets } from '../../parts/svgAssets';
import { simulationSymbol } from '../../parts/simulationAssets';
import type { PartDef, PartSymbol } from '../../parts/types';

export function PalettePanel() {
  const doc = useCircuitStore((s) => s.doc);
  const addComponent = useCircuitStore((s) => s.addComponent);
  const query = useUiStore((s) => s.paletteQuery);
  const setQuery = useUiStore((s) => s.setPaletteQuery);
  const category = useUiStore((s) => s.paletteCategory);
  const setCategory = useUiStore((s) => s.setPaletteCategory);
  const canvasSize = useUiStore((s) => s.canvasSize);
  const showToast = useUiStore((s) => s.showToast);
  const collapsed = useUiStore((s) => s.panelCollapsed.palette);
  const togglePanel = useUiStore((s) => s.togglePanel);
  const notePartUsed = useUiStore((s) => s.notePartUsed);
  const recentParts = useUiStore((s) => s.recentParts);
  const favoriteParts = useUiStore((s) => s.favoriteParts);
  const toggleFavoritePart = useUiStore((s) => s.toggleFavoritePart);

  const parts = useMemo(() => partsForDomain(doc.domain), [doc.domain]);
  const favoriteSet = useMemo(() => new Set(favoriteParts), [favoriteParts]);
  const favorites = useMemo(() => {
    const byType = new Map(parts.map((p) => [p.type, p]));
    return favoriteParts.map((type) => byType.get(type)).filter((p): p is PartDef => Boolean(p));
  }, [parts, favoriteParts]);
  const recent = useMemo(() => {
    const byType = new Map(parts.map((p) => [p.type, p]));
    return recentParts.map((type) => byType.get(type)).filter((p): p is PartDef => Boolean(p));
  }, [parts, recentParts]);
  const recentDisplay = useMemo(
    () => recent.filter((part) => !favoriteSet.has(part.type)),
    [recent, favoriteSet],
  );
  const categories = useMemo(() => {
    const present = new Set(parts.map((p) => p.category));
    return ['全部', ...CATEGORY_ORDER.filter((c) => present.has(c))];
  }, [parts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const favoriteOrder = new Map(favoriteParts.map((type, index) => [type, index]));
    const recentOrder = new Map(recentParts.map((type, index) => [type, index]));
    return parts
      .filter((p) => {
        if (category !== '全部' && p.category !== category) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.type.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          (p.tags ?? []).some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const fa = favoriteOrder.get(a.type) ?? Number.POSITIVE_INFINITY;
        const fb = favoriteOrder.get(b.type) ?? Number.POSITIVE_INFINITY;
        if (fa !== fb) return fa - fb;
        const ra = recentOrder.get(a.type) ?? Number.POSITIVE_INFINITY;
        const rb = recentOrder.get(b.type) ?? Number.POSITIVE_INFINITY;
        if (ra !== rb) return ra - rb;
        return 0;
      });
  }, [parts, category, query, favoriteParts, recentParts]);

  const grouped = useMemo(() => {
    const map = new Map<string, PartDef[]>();
    for (const part of filtered) {
      const list = map.get(part.category) ?? [];
      list.push(part);
      map.set(part.category, list);
    }
    return [...map.entries()].sort(
      (a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]),
    );
  }, [filtered]);

  const place = (part: PartDef) => {
    const vp = doc.viewport;
    const cx = (canvasSize.width / 2 - vp.x) / vp.zoom;
    const cy = (canvasSize.height / 2 - vp.y) / vp.zoom;
    const x = Math.round((cx - part.width / 2) / 10) * 10;
    const y = Math.round((cy - part.height / 2) / 10) * 10;
    const id = addComponent(part.type, x, y);
    if (id) {
      notePartUsed(part.type);
      showToast(`已放置 ${part.name}`, 'ok');
    }
  };

  const renderCard = (part: PartDef) => {
    const small = partSvgAssets(part.type)?.small;
    const nativeThumb = [
      'mosfet',
      'pmos',
      'scr',
      'pulse',
      'acsource',
      'lcd',
      'keypad',
      'bjt',
      'motor',
      'dipswitch',
      'barled',
      'relay',
      'stepper',
      'trafficlight',
    ].includes(part.symbol);
    const sim = small || nativeThumb ? undefined : simulationSymbol(part.type);
    const favorite = favoriteSet.has(part.type);
    return (
      <div
        key={part.type}
        className={`part-card ${favorite ? 'is-favorite' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`放置 ${part.name}`}
        onClick={() => place(part)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            place(part);
          }
        }}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData('application/x-ecs-part', part.type);
          event.dataTransfer.effectAllowed = 'copy';
          const markup = simulationSymbol(part.type);
          if (!markup || typeof document === 'undefined') return;
          // 拖拽预览使用画布上的仿真封装，按最大边 120 px 缩放。
          const scale = Math.min(1, 120 / Math.max(part.width, part.height));
          const width = Math.max(1, part.width * scale);
          const height = Math.max(1, part.height * scale);
          const ghost = document.createElement('div');
          ghost.className = 'part-drag-ghost';
          ghost.style.width = `${width}px`;
          ghost.style.height = `${height}px`;
          const inner = document.createElement('div');
          inner.className = 'part-drag-ghost-inner';
          inner.style.width = `${part.width}px`;
          inner.style.height = `${part.height}px`;
          inner.style.transform = `scale(${scale})`;
          inner.innerHTML = markup;
          ghost.appendChild(inner);
          document.body.appendChild(ghost);
          event.dataTransfer.setDragImage(ghost, width / 2, height / 2);
          window.setTimeout(() => ghost.remove(), 0);
        }}
        title={part.description}
      >
        <button
          type="button"
          className={`part-favorite-btn ${favorite ? 'is-active' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            toggleFavoritePart(part.type);
          }}
          onPointerDown={(event) => event.stopPropagation()}
          title={favorite ? '取消收藏' : '收藏器件'}
          aria-label={favorite ? `取消收藏 ${part.name}` : `收藏 ${part.name}`}
          aria-pressed={favorite}
        >
          <Star className="icon" fill={favorite ? 'currentColor' : 'none'} />
        </button>
        <span className={`part-symbol ${small ? 'part-symbol--asset' : sim ? 'part-symbol--sim' : ''}`}>
          {small || sim ? (
            <span
              className="part-symbol-svg"
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: small ?? sim ?? '' }}
            />
          ) : (
            <PartThumb symbol={part.symbol} />
          )}
        </span>
        <span className="part-name">{part.name}</span>
        <span className="part-meta">{part.subtitle}</span>
      </div>
    );
  };

  if (collapsed) {
    return (
      <aside className="app-palette is-collapsed">
        <button className="panel-rail-btn" onClick={() => togglePanel('palette', false)} title="展开器件库">
          <ChevronRight className="icon" />
          <span className="panel-rail-label">器件库</span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="app-palette">
      <div className="palette-head">
        <div className="palette-title-row">
          <span className="palette-title">器件库</span>
          <span className="panel-head-actions">
            <span className="palette-count">{filtered.length} / {parts.length}</span>
            <button
              className="icon-btn icon-btn--sm"
              onClick={() => togglePanel('palette', true)}
              title="收起器件库"
            >
              <ChevronLeft className="icon" />
            </button>
          </span>
        </div>
        <label className="palette-search">
          <Search className="icon" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索器件、型号或功能"
            aria-label="搜索器件"
          />
        </label>
        <div className="filter-row">
          {categories.map((c) => (
            <button
              key={c}
              className={`chip ${category === c ? 'chip--active' : ''}`}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="palette-scroll">
        {category === '全部' && !query.trim() && favorites.length > 0 && (
          <div className="part-group">
            <div className="part-group-title">
              <span>收藏</span>
              <span>{String(favorites.length).padStart(2, '0')}</span>
            </div>
            <div className="part-grid">{favorites.map(renderCard)}</div>
          </div>
        )}
        {category === '全部' && !query.trim() && recentDisplay.length > 0 && (
          <div className="part-group">
            <div className="part-group-title">
              <span>最近使用</span>
              <span>{String(recentDisplay.length).padStart(2, '0')}</span>
            </div>
            <div className="part-grid">{recentDisplay.map(renderCard)}</div>
          </div>
        )}
        {grouped.map(([groupName, list]) => (
          <div className="part-group" key={groupName}>
            <div className="part-group-title">
              <span>{groupName}</span>
              <span>{String(list.length).padStart(2, '0')}</span>
            </div>
            <div className="part-grid">{list.map(renderCard)}</div>
          </div>
        ))}
        {grouped.length === 0 && (
          <div className="palette-empty">没有匹配的器件，试试“74LS”“电阻”或“LED”。</div>
        )}
      </div>
      <div className="palette-foot">
        <span>点击或拖入器件</span>
        <span className="gt-mono">{doc.components.length}</span>
      </div>
    </aside>
  );
}

function PartThumb({ symbol }: { symbol: PartSymbol }) {
  switch (symbol) {
    case 'chip':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="12" y="4" width="20" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8 8h4M8 14h4M8 20h4M32 8h4M32 14h4M32 20h4" stroke="currentColor" strokeWidth="1.2" />
          <path d="M18 4a4 4 0 0 0 8 0" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'board':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="5" y="3" width="34" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5 10h34M10 3v3M15 3v3M29 3v3M34 3v3M10 22v3M15 22v3M29 22v3M34 22v3" stroke="currentColor" strokeWidth="1.1" />
          <rect x="14" y="13" width="10" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      );
    case 'sevenseg':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="15" y="3" width="14" height="22" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M18 7h8M18 13h8M18 19h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'resistor':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h7l3-6 5 12 5-12 5 12 3-6h8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'capacitor':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h14M27 14h14M18 6v16M26 6v16" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'inductor':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 16h4a4 5 0 0 1 8 0a4 5 0 0 1 8 0a4 5 0 0 1 8 0h7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'diode':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h12M29 14h12M15 6l14 8-14 8zM29 6v16" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'led':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 16h10M27 16h10M13 8l14 8-14 8zM27 8v16M31 8l5-4M34 11l5-4" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'source':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h8M33 14h8" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="22" cy="14" r="9" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M22 9v10M18 14h8" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      );
    case 'switch':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 18h10M31 18h10" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="13" cy="18" r="2" fill="currentColor" />
          <circle cx="31" cy="18" r="2" fill="currentColor" />
          <path d="M13 18l15-9" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="5" y="4" width="34" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M10 19h5V9h7v10h7V9h5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'nand':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M8 5h12a9 9 0 0 1 0 18H8z" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="31.5" cy="14" r="3" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M3 9h5M3 19h5M34.5 14h6" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'power-vcc':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M22 25V12M12 12h20M16 6h12" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'power-gnd':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M22 3v8M10 11h24M14 17h16M18 23h8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'buzzer':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <circle cx="20" cy="14" r="8" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M10 6Q4 14 10 22M30 6Q36 14 30 22" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'probe':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M22 3v8M10 11h24M14 17h16M18 23h8" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="22" cy="11" r="2.4" fill="currentColor" />
        </svg>
      );
    case 'bjt':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h12M15 6v16M15 10l10-5h5M15 18l10 5h5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M22 20l5 2-4 3z" fill="currentColor" />
        </svg>
      );
    case 'motor':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M3 14h8M33 14h8" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="22" cy="14" r="9" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <text x="22" y="18" textAnchor="middle" fontSize="10" fill="currentColor">M</text>
        </svg>
      );
    case 'dipswitch':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="9" y="3" width="26" height="22" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
          {Array.from({ length: 4 }).map((_, i) => (
            <g key={i}>
              <rect x="13" y={6 + i * 5} width="18" height="3" rx="1" fill="none" stroke="currentColor" strokeWidth="0.8" />
              <rect x={i % 2 ? 21 : 15} y={7 + i * 5} width="8" height="1.6" fill="currentColor" />
            </g>
          ))}
        </svg>
      );
    case 'barled':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="16" y="2" width="12" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" />
          {Array.from({ length: 5 }).map((_, i) => (
            <rect key={i} x="19" y={5 + i * 4.4} width="6" height="2.4" fill="currentColor" />
          ))}
        </svg>
      );
    case 'relay':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="5" y="5" width="18" height="18" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <path d="M23 9h12M23 19h12M35 9v3" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M27 19l7-6" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      );
    case 'stepper':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <circle cx="22" cy="14" r="10" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="22" cy="14" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.1" />
          <path d="M22 14l6-4" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'trafficlight':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="16" y="2" width="12" height="24" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="22" cy="8" r="2.6" fill="currentColor" />
          <circle cx="22" cy="14" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
          <circle cx="22" cy="20" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
        </svg>
      );
    case 'mosfet':
    case 'pmos':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M16 4v9M28 4v9M16 15v9M28 15v9M16 14h12M10 14h6M34 14h4M28 9h8V4h-8z" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M22 11v6M18 14h8" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      );
    case 'scr':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <path d="M22 3v6M22 17v8M14 8h16l-8 9zM30 8V4h5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="22" cy="13" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'pulse':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="4" y="6" width="36" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M8 18h5V10h6v8h6v-8h6v8h5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'acsource':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <circle cx="22" cy="14" r="9" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M15 14q2-5 4 0t4 0 4 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      );
    case 'lcd':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="4" y="4" width="36" height="20" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <rect x="9" y="9" width="26" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="0.9" />
          <path d="M11 12h10M11 16h7" stroke="currentColor" strokeWidth="1" />
        </svg>
      );
    case 'keypad':
      return (
        <svg viewBox="0 0 44 28" aria-hidden="true">
          <rect x="7" y="3" width="30" height="22" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          {Array.from({ length: 16 }).map((_, i) => (
            <rect
              key={i}
              x={10 + (i % 4) * 6.5}
              y={6 + Math.floor(i / 4) * 4.6}
              width={4.6}
              height={3.4}
              rx={1}
              fill="none"
              stroke="currentColor"
              strokeWidth="0.8"
            />
          ))}
        </svg>
      );
    default:
      return null;
  }
}
