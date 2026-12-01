import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Binary,
  Camera,
  Flame,
  FolderOpen,
  Gauge,
  Moon,
  Pause,
  Play,
  Radio,
  Search,
  Sun,
  Trash2,
  Trophy,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { triggerExportPng, useSimulatorStore } from '../../store/useSimulatorStore';
import { COMPONENT_CATALOG_LIST } from '../../data/componentCatalog';
import { CIRCUIT_PRESETS } from '../../data/presets';
import { ComponentThumbSvg } from './ComponentThumbSvg';
import './panels.css';

interface CommandItem {
  id: string;
  group: 'Acciones' | 'Instrumentos' | 'Circuitos de Ejemplo' | 'Componentes';
  label: string;
  subtitle?: string;
  keywords: string;
  badge?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const open = useSimulatorStore((s) => s.commandPaletteOpen);
  const setOpen = useSimulatorStore((s) => s.setCommandPaletteOpen);
  const isRunning = useSimulatorStore((s) => s.isRunning);
  const showThermalMap = useSimulatorStore((s) => s.showThermalMap);
  const soundEnabled = useSimulatorStore((s) => s.soundEnabled);
  const theme = useSimulatorStore((s) => s.theme);

  const startPlacingComponent = useSimulatorStore((s) => s.startPlacingComponent);
  const loadPreset = useSimulatorStore((s) => s.loadPreset);
  const setActiveInstrumentTab = useSimulatorStore((s) => s.setActiveInstrumentTab);
  const toggleThermalMap = useSimulatorStore((s) => s.toggleThermalMap);
  const toggleRunning = useSimulatorStore((s) => s.toggleRunning);
  const repairAllDamaged = useSimulatorStore((s) => s.repairAllDamaged);
  const toggleSound = useSimulatorStore((s) => s.toggleSound);
  const toggleTheme = useSimulatorStore((s) => s.toggleTheme);
  const setChallengesOpen = useSimulatorStore((s) => s.setChallengesOpen);
  const clearBoard = useSimulatorStore((s) => s.clearBoard);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      { id: 'step', group: 'Acciones', label: 'Avanzar un paso', keywords: 'single step paso',
        icon: <Play size={14}/>, run: () => { const s = useSimulatorStore.getState();
          if (s.isRunning) s.toggleRunning();
          s.stepSimulation(0.016); } },
      { id: 'freeze', group: 'Acciones', label: 'Congelar / reanudar osciloscopio', keywords: 'freeze scope',
        icon: <Pause size={14}/>, run: () => { const s = useSimulatorStore.getState();
          s.updateOscilloscope({running: !s.instruments.oscilloscope.running}); } },
      {
        id: 'act-repair',
        group: 'Acciones',
        label: 'Reparar todas las piezas dañadas',
        subtitle: 'Restaura componentes quemados, explotados y fusibles fundidos',
        keywords: 'reparar quemado explotado fusible reset burned',
        badge: 'Reparar',
        icon: <Wrench size={14} style={{ color: 'var(--accent-primary)' }} />,
        run: () => repairAllDamaged(),
      },
      {
        id: 'act-thermal',
        group: 'Acciones',
        label: showThermalMap ? 'Desactivar Cámara Térmica FLIR' : 'Activar Cámara Térmica FLIR',
        subtitle: 'Muestra halos de calor y temperatura °C en tiempo real',
        keywords: 'termica flir calor temperatura thermal camera',
        badge: showThermalMap ? 'ON' : 'OFF',
        icon: <Flame size={14} style={{ color: 'var(--accent-primary)' }} />,
        run: () => toggleThermalMap(),
      },
      {
        id: 'act-play',
        group: 'Acciones',
        label: isRunning ? 'Pausar simulación' : 'Reanudar simulación',
        keywords: 'play pause simular correr detener',
        icon: isRunning ? <Pause size={14} /> : <Play size={14} />,
        run: () => toggleRunning(),
      },
      {
        id: 'act-png',
        group: 'Acciones',
        label: 'Exportar captura de protoboard (PNG)',
        keywords: 'exportar foto imagen png captura screenshot',
        icon: <Camera size={14} />,
        run: () => triggerExportPng(),
      },
      {
        id: 'act-sound',
        group: 'Acciones',
        label: soundEnabled ? 'Silenciar efectos de sonido FX' : 'Activar efectos de sonido FX',
        keywords: 'sonido audio mute sfx explosion rele',
        icon: <Volume2 size={14} />,
        run: () => toggleSound(),
      },
      {
        id: 'act-challenges',
        group: 'Acciones',
        label: 'Abrir Retos de Práctica',
        keywords: 'retos desafios ejercicios practica',
        icon: <Trophy size={14} style={{ color: 'var(--accent-amber)' }} />,
        run: () => setChallengesOpen(true),
      },
      {
        id: 'act-theme',
        group: 'Acciones',
        label: theme === 'dark' ? 'Cambiar a tema Claro (Lab Ceramic)' : 'Cambiar a tema Oscuro (Graphite)',
        keywords: 'tema oscuro claro dark light theme',
        icon: theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        run: () => toggleTheme(),
      },
      {
        id: 'act-clear',
        group: 'Acciones',
        label: 'Limpiar toda la protoboard',
        keywords: 'limpiar borrar vaciar clear board',
        icon: <Trash2 size={14} style={{ color: 'var(--accent-coral)' }} />,
        run: () => clearBoard(),
      },
    ];

    const instruments: CommandItem[] = [
      {
        id: 'inst-psu',
        group: 'Instrumentos',
        label: 'Fuente de Alimentación Dual (CH1 + CH2)',
        keywords: 'fuente psu voltaje corriente ch1 ch2',
        icon: <Zap size={14} style={{ color: 'var(--accent-amber)' }} />,
        run: () => setActiveInstrumentTab('psu'),
      },
      {
        id: 'inst-dmm',
        group: 'Instrumentos',
        label: 'Multímetro Digital Dual (DMM 1 + DMM 2)',
        keywords: 'multimetro dmm voltaje amperios ohmios continuidad diodo',
        icon: <Gauge size={14} style={{ color: 'var(--accent-emerald)' }} />,
        run: () => setActiveInstrumentTab('multimeter'),
      },
      {
        id: 'inst-scope',
        group: 'Instrumentos',
        label: 'Osciloscopio Digital 2 Canales',
        keywords: 'osciloscopio scope ondas grafica ch1 ch2 trigger',
        icon: <Activity size={14} style={{ color: 'var(--accent-primary)' }} />,
        run: () => setActiveInstrumentTab('oscilloscope'),
      },
      {
        id: 'inst-awg',
        group: 'Instrumentos',
        label: 'Generador de Funciones (AWG)',
        keywords: 'generador funciones awg senoidal cuadrada triangular frecuencia',
        icon: <Radio size={14} style={{ color: 'var(--accent-primary)' }} />,
        run: () => setActiveInstrumentTab('funcgen'),
      },
      {
        id: 'inst-logic',
        group: 'Instrumentos',
        label: 'Analizador Lógico 4 Canales',
        keywords: 'analizador logico digital d0 d1 d2 d3 cmos ttl',
        icon: <Binary size={14} style={{ color: 'var(--accent-emerald)' }} />,
        run: () => setActiveInstrumentTab('logic'),
      },
    ];

    const presets: CommandItem[] = CIRCUIT_PRESETS.map((p) => ({
      id: `preset-${p.id}`,
      group: 'Circuitos de Ejemplo',
      label: p.name,
      subtitle: p.category,
      keywords: `${p.name} ${p.category} ${p.description} preset ejemplo`,
      badge: p.difficulty,
      icon: <FolderOpen size={14} style={{ color: 'var(--text-muted)' }} />,
      run: () => loadPreset(p.id),
    }));

    const comps: CommandItem[] = COMPONENT_CATALOG_LIST.map((c) => ({
      id: `comp-${c.type}`,
      group: 'Componentes',
      label: `Colocar ${c.name}`,
      subtitle: c.shortName,
      keywords: `${c.name} ${c.shortName} ${c.type} ${c.prefix} ${c.specBadge ?? ''} ${c.description}`,
      badge: c.specBadge,
      icon: <ComponentThumbSvg type={c.type} size={28} />,
      run: () => startPlacingComponent(c.type),
    }));

    return [...actions, ...instruments, ...presets, ...comps];
  }, [
    isRunning,
    showThermalMap,
    soundEnabled,
    theme,
    repairAllDamaged,
    toggleThermalMap,
    toggleRunning,
    toggleSound,
    setChallengesOpen,
    toggleTheme,
    clearBoard,
    setActiveInstrumentTab,
    loadPreset,
    startPlacingComponent,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)),
    );
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        filtered[selectedIndex].run();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIndex, setOpen]);

  if (!open) return null;

  let lastGroup: string | null = null;

  return (
    <div
      className="pl-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos rápidos"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="pl-cmd-modal">
        <div className="pl-cmd-input-row">
          <Search size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="pl-cmd-input"
            placeholder="Buscar componente, circuito de ejemplo, instrumento o acción..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar comando"
          />
          <button
            type="button"
            className="pl-btn pl-btn-ghost pl-btn-icon"
            onClick={() => setOpen(false)}
            aria-label="Cerrar comandos"
          >
            <X size={15} />
          </button>
        </div>

        <div className="pl-cmd-list">
          {filtered.length === 0 ? (
            <div style={{ padding: '28px 14px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No hay coincidencias para «{query}».
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && <div className="pl-cmd-group-label">{item.group}</div>}
                  <button
                    type="button"
                    className={`pl-cmd-item ${idx === selectedIndex ? 'is-selected' : ''}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      item.run();
                      setOpen(false);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{ display: 'grid', placeItems: 'center', width: 28, flexShrink: 0 }}>
                        {item.icon}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.label}
                        </div>
                        {item.subtitle && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.subtitle}</div>
                        )}
                      </div>
                    </div>
                    {item.badge && <span className="pl-tag">{item.badge}</span>}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="pl-cmd-footer mono">
          <span>↑↓ navegar · Enter ejecutar · Esc cerrar</span>
          <span>PROTOLAB PRECISION</span>
        </div>
      </div>
    </div>
  );
};
