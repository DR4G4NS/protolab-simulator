import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, Cpu, Plus, Search, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { COMPONENT_CATALOG_LIST } from '../../data/componentCatalog';
import { ComponentCategory, ComponentType } from '../../types/circuit';
import { ComponentThumbSvg } from './ComponentThumbSvg';
import './panels.css';

type CategoryFilter = 'all' | ComponentCategory;

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'Todas las categorías' },
  { id: 'passives', label: 'Pasivos' },
  { id: 'semiconductors', label: 'Semiconductores' },
  { id: 'controls', label: 'Control' },
  { id: 'ics', label: 'Circuitos integrados' },
  { id: 'sources', label: 'Fuentes' },
];

export const ComponentPalette: React.FC = () => {
  const paletteOpen = useSimulatorStore((s) => s.paletteOpen);
  const setPaletteOpen = useSimulatorStore((s) => s.setPaletteOpen);
  const toolMode = useSimulatorStore((s) => s.toolMode);
  const placingComponentType = useSimulatorStore((s) => s.placingComponentType);
  const startPlacingComponent = useSimulatorStore((s) => s.startPlacingComponent);
  const cancelTool = useSimulatorStore((s) => s.cancelTool);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');

  useEffect(() => {
    const compact = window.matchMedia('(max-width: 900px)');
    const closeOnCompact = () => {
      if (compact.matches) setPaletteOpen(false);
    };
    closeOnCompact();
    compact.addEventListener('change', closeOnCompact);
    return () => compact.removeEventListener('change', closeOnCompact);
  }, [setPaletteOpen]);

  const filteredComponents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return COMPONENT_CATALOG_LIST.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        item.prefix.toLowerCase().includes(q) ||
        (item.specBadge && item.specBadge.toLowerCase().includes(q))
      );
    });
  }, [search, category]);

  const handleCardClick = (type: ComponentType) => {
    if (toolMode === 'place' && placingComponentType === type) {
      cancelTool();
    } else {
      startPlacingComponent(type);
      if (window.matchMedia('(max-width: 900px)').matches) setPaletteOpen(false);
    }
  };

  const handleDragStart = (e: React.DragEvent, type: ComponentType) => {
    e.dataTransfer.setData('application/x-protolab-component', type);
    e.dataTransfer.setData('text/plain', type);
    e.dataTransfer.effectAllowed = 'copy';
  };

  if (!paletteOpen) {
    return (
      <button
        type="button"
        className="pl-palette-collapsed-fab"
        onClick={() => setPaletteOpen(true)}
        title="Abrir catálogo de componentes"
        aria-label="Abrir catálogo de componentes"
      >
        <Plus size={14} style={{ color: 'var(--accent-primary)' }} />
        <span>Componentes</span>
      </button>
    );
  }

  return (
    <aside className="pl-palette" aria-label="Paleta de componentes">
      <div className="pl-panel-header">
        <div className="pl-panel-title">
          <Cpu size={13} style={{ color: 'var(--accent-primary)' }} />
          <span>Componentes</span>
        </div>
        <button
          type="button"
          className="pl-btn pl-btn-ghost pl-btn-icon"
          style={{ width: 24, height: 24 }}
          onClick={() => setPaletteOpen(false)}
          title="Ocultar paleta"
          aria-label="Ocultar paleta"
        >
          <ChevronLeft size={15} />
        </button>
      </div>

      {/* Instant Search */}
      <div className="pl-search-box">
        <div className="pl-search-input-wrap">
          <Search size={13} className="pl-search-icon" />
          <input
            type="text"
            className="pl-search-input"
            placeholder="Buscar componente"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar componente"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpiar búsqueda"
              style={{
                position: 'absolute',
                right: 7,
                color: 'var(--text-muted)',
                display: 'flex',
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="pl-category">
        <select aria-label="Categoría de componentes" value={category}
          onChange={event => setCategory(event.target.value as CategoryFilter)}>
          {CATEGORY_TABS.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
        </select>
        <ChevronDown size={13} aria-hidden="true" />
      </div>

      <div className="pl-palette-grid-wrap">
        {placingComponentType && (
          <div
            style={{
              marginBottom: 8,
              padding: '6px 9px',
              borderRadius: 'var(--radius-default)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--primary)',
              fontSize: 11,
              color: 'var(--text-strong)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <span className="mono" style={{ fontSize: 10.5 }}>Clic en placa · R rotar</span>
            <button
              type="button"
              onClick={cancelTool}
              className="mono"
              style={{ color: 'var(--text-strong)', fontWeight: 700, fontSize: 10.5 }}
            >
              ESC
            </button>
          </div>
        )}

        {filteredComponents.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '28px 10px',
              color: 'var(--text-muted)',
              fontSize: 12,
            }}
          >
            Sin resultados para «{search}».
          </div>
        ) : (
          <div className="pl-palette-grid">
            {CATEGORY_TABS.filter(tab => tab.id !== 'all').map(tab => {
              const entries = filteredComponents.filter(entry => entry.category === tab.id);
              if (!entries.length) return null;
              return (
                <section key={tab.id} aria-label={tab.label}>
                  {category === 'all' && <h3 className="pl-catalog-heading">{tab.label}</h3>}
                  {entries.map(entry => {
                    const isPlacing = toolMode === 'place' && placingComponentType === entry.type;
                    return (
                      <button key={entry.type} type="button" draggable
                        onDragStart={e => handleDragStart(e, entry.type)} onClick={() => handleCardClick(entry.type)}
                        aria-pressed={isPlacing} className={`pl-comp-card ${isPlacing ? 'is-placing' : ''}`}
                        title={`${entry.name} (${entry.pins.length} pines) — ${entry.description}`}>
                        <ComponentThumbSvg type={entry.type} size={37} />
                        <span className="pl-comp-card-name">{entry.name}</span>
                        {entry.specBadge && <span className="pl-comp-spec">{entry.specBadge}</span>}
                      </button>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
