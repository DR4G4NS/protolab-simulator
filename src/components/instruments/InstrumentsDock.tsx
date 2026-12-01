import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Binary,
  ChevronDown,
  Gauge,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  Radio,
  Zap,
} from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { telemetryBus } from '../../store/telemetryBus';
import { InstrumentTab } from '../../types/circuit';
import { PowerSupplyPanel } from './PowerSupplyPanel';
import { MultimeterPanel } from './MultimeterPanel';
import { OscilloscopePanel } from './OscilloscopePanel';
import { FunctionGenPanel } from './FunctionGenPanel';
import { LogicAnalyzerPanel } from './LogicAnalyzerPanel';
import './instruments.css';

interface TabMeta {
  id: InstrumentTab;
  label: string;
  fullLabel: string;
  icon: React.ReactNode;
}

const INSTRUMENT_TABS: TabMeta[] = [
  { id: 'psu', label: 'Fuente DC', fullLabel: 'Fuente de Alimentación Dual', icon: <Zap size={13} /> },
  { id: 'multimeter', label: 'Multímetro', fullLabel: 'Multímetro Digital Dual', icon: <Gauge size={13} /> },
  { id: 'oscilloscope', label: 'Osciloscopio', fullLabel: 'Osciloscopio Dual', icon: <Activity size={13} /> },
  { id: 'funcgen', label: 'Generador', fullLabel: 'Generador de Funciones', icon: <Radio size={13} /> },
  { id: 'logic', label: 'Lógico', fullLabel: 'Analizador Lógico 4CH', icon: <Binary size={13} /> },
];

function renderInstrumentBody(tab: InstrumentTab): React.ReactNode {
  switch (tab) {
    case 'psu':
      return <PowerSupplyPanel />;
    case 'multimeter':
      return <MultimeterPanel />;
    case 'oscilloscope':
      return <OscilloscopePanel />;
    case 'funcgen':
      return <FunctionGenPanel />;
    case 'logic':
      return <LogicAnalyzerPanel />;
  }
}

export const InstrumentsDock: React.FC = () => {
  const activeTab = useSimulatorStore((s) => s.activeInstrumentTab);
  const pinnedInstruments = useSimulatorStore((s) => s.pinnedInstruments);
  const dockOpen = useSimulatorStore((s) => s.dockOpen);
  const dockHeight = useSimulatorStore((s) => s.dockHeight);
  const instruments = useSimulatorStore((s) => s.instruments);
  const [expanded, setExpanded] = useState(false);
  const dockRef = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);
  React.useLayoutEffect(() => {
    const dock = dockRef.current;
    const workspace = dock?.closest<HTMLElement>('.protolab-workspace');
    if (!dock || !workspace) return;
    const measure = () => {
      const rect = dock.getBoundingClientRect();
      workspace.style.setProperty('--dock-rendered-height', rect.height + 'px');
      setWide(dockOpen && rect.width >= 960);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    return () => { observer.disconnect(); workspace.style.removeProperty('--dock-rendered-height'); };
  }, [dockOpen, dockHeight, expanded]);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 700px)').matches);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 700px)');
    const onChange = () => setCompact(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const setActiveInstrumentTab = useSimulatorStore((s) => s.setActiveInstrumentTab);
  const togglePinnedInstrument = useSimulatorStore((s) => s.togglePinnedInstrument);
  const setDockOpen = useSimulatorStore((s) => s.setDockOpen);
  const setDockHeight = useSimulatorStore((s) => s.setDockHeight);

  const dragStartY = useRef<number>(0);
  const dragStartH = useRef<number>(dockHeight);

  // Imperative DOM refs for zero-React-rerender live mini readouts in collapsed launcher bar
  const psuMiniRef = useRef<HTMLSpanElement>(null);
  const dmmMiniRef = useRef<HTMLSpanElement>(null);
  const psuDotRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const syncMini = () => {
      const res = telemetryBus.getResult();
      const psuT = res.psuTelemetry;
      const dmmR = res.multimeterReading;

      if (psuMiniRef.current) {
        if (psuT.mode === 'OFF') {
          psuMiniRef.current.textContent = 'OFF';
        } else {
          const ma = psuT.actualCurrent * 1000;
          const iStr = ma >= 1000 ? `${(ma / 1000).toFixed(2)}A` : `${ma.toFixed(1)}mA`;
          psuMiniRef.current.textContent = `${psuT.actualVoltage.toFixed(1)}V · ${iStr}`;
        }
      }

      if (dmmMiniRef.current) {
        if (dmmR.overload) {
          dmmMiniRef.current.textContent = 'OL';
        } else if (dmmR.value !== null && dmmR.formatted !== '---') {
          dmmMiniRef.current.textContent = `${dmmR.formatted} ${dmmR.unit}`.trim();
        } else {
          dmmMiniRef.current.textContent = '';
        }
      }

      if (psuDotRef.current) {
        psuDotRef.current.style.background =
          psuT.mode === 'OFF'
            ? 'var(--text-muted)'
            : psuT.mode === 'CC'
              ? 'var(--accent-coral)'
              : 'var(--accent-emerald)';
      }
    };

    syncMini();
    return telemetryBus.subscribe(syncMini);
  }, [dockOpen]);

  const handleResizePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    dragStartY.current = e.clientY;
    dragStartH.current = dockHeight;

    const onMove = (ev: PointerEvent) => {
      const delta = dragStartY.current - ev.clientY;
      setDockHeight(dragStartH.current + delta);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const getStatusDotColor = (tab: InstrumentTab): string => {
    switch (tab) {
      case 'psu':
        return instruments.psu.enabled || instruments.psu2.enabled
          ? 'var(--accent-emerald)'
          : 'var(--text-muted)';
      case 'funcgen':
        return instruments.funcGen.enabled ? 'var(--accent-primary)' : 'var(--text-muted)';
      case 'oscilloscope':
        return instruments.oscilloscope.running ? 'var(--accent-amber)' : 'var(--accent-coral)';
      case 'logic':
        return instruments.logicAnalyzer.enabled ? 'var(--accent-emerald)' : 'var(--text-muted)';
      case 'multimeter':
        return 'var(--accent-emerald)';
    }
  };

  // Collapsed state: razor-thin 36px Lab Instruments Launcher Bar
  if (!dockOpen) {
    return (
      <footer ref={dockRef}
        className="pl-launcher-bar"
        aria-label="Barra de instrumentos de laboratorio"
      >
        <div className="pl-launcher-pills">
          {INSTRUMENT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="pl-launcher-pill"
              onClick={() => setActiveInstrumentTab(tab.id)}
              title={`Abrir ${tab.fullLabel}`}
            >
              <span
                ref={tab.id === 'psu' ? psuDotRef : undefined}
                className="pl-dock-tab-dot"
                style={{ background: getStatusDotColor(tab.id) }}
              />
              {tab.icon}
              <span>{tab.label}</span>
              {tab.id === 'psu' && (
                <span ref={psuMiniRef} className="pl-launcher-readout" />
              )}
              {tab.id === 'multimeter' && (
                <span ref={dmmMiniRef} className="pl-launcher-readout" />
              )}
            </button>
          ))}
        </div>
        <span
          className="pl-launcher-label mono"
          style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
        >
          Instrumentos
        </span>
      </footer>
    );
  }

  const otherPinned = [...pinnedInstruments].reverse().find((tab) => tab !== activeTab);
  const visibleTabs: InstrumentTab[] = otherPinned && wide ? [activeTab, otherPinned] : [activeTab];

  return (
    <section ref={dockRef}
      className="pl-dock"
      aria-label="Estación de instrumentos virtuales de laboratorio"
      style={{ height: expanded ? 'min(68dvh, 650px)' : dockHeight }}
    >
      {!expanded && <div
        className="pl-dock-resize-handle"
        onPointerDown={handleResizePointerDown}
        title="Arrastra para redimensionar el panel de instrumentos"
      />}

      {/* Dock Header Tab Strip */}
      <div className="pl-dock-bar">
        {compact && (
          <select className="pl-mini-select" aria-label="Instrumento visible" value={activeTab}
            onChange={(event) => setActiveInstrumentTab(event.target.value as InstrumentTab)}>
            {INSTRUMENT_TABS.map((tab) => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
          </select>
        )}
        <div className="pl-dock-tabs" role="tablist" aria-label="Instrumentos de laboratorio">
          {INSTRUMENT_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const isPinned = pinnedInstruments.includes(tab.id);
            return (
              <div key={tab.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  id={`instrument-tab-${tab.id}`}
                  aria-controls={`instrument-panel-${tab.id}`}
                  className={`pl-dock-tab ${isActive ? 'is-active' : ''}`}
                  title={tab.fullLabel}
                  onClick={() => setActiveInstrumentTab(tab.id)}
                >
                  <span
                    ref={tab.id === 'psu' ? psuDotRef : undefined}
                    className="pl-dock-tab-dot"
                    style={{ background: getStatusDotColor(tab.id) }}
                  />
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
                <button
                  type="button"
                  className="pl-btn pl-btn-ghost pl-btn-icon"
                  style={{
                    width: 20,
                    height: 24,
                    color: isPinned ? 'var(--accent-primary)' : 'var(--text-muted)',
                  }}
                  onClick={() => togglePinnedInstrument(tab.id)}
                  title={
                    isPinned
                      ? `Desfijar ${tab.fullLabel}`
                      : `Fijar ${tab.fullLabel} en vista lado a lado`
                  }
                  aria-label={isPinned ? `Desfijar ${tab.fullLabel}` : `Fijar ${tab.fullLabel}`}
                >
                  {isPinned ? <PinOff size={11} /> : <Pin size={11} />}
                </button>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {visibleTabs.length > 1 && (
            <span className="pl-badge pl-badge-orange pl-dock-compare-label">Vista doble</span>
          )}
          <button type="button" className="pl-btn pl-btn-ghost pl-dock-action"
            onClick={() => setExpanded((value) => !value)}
            aria-label={expanded ? 'Restaurar altura de instrumentos' : 'Ampliar instrumentos'}>
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            className="pl-btn pl-btn-ghost pl-dock-action"
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            onClick={() => {
              setDockOpen(false);
              setExpanded(false);
            }}
            title="Minimizar estación de instrumentos"
          >
            <ChevronDown size={14} />
            <span>Ocultar</span>
          </button>
        </div>
      </div>

      {/* Instrument Panes */}
      <div className="pl-dock-body">
        {visibleTabs.map((tab) => (
          <div key={tab} className="pl-dock-pane" role="tabpanel" id={`instrument-panel-${tab}`}
            aria-label={INSTRUMENT_TABS.find((entry) => entry.id === tab)?.fullLabel}>
            {visibleTabs.length > 1 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                  paddingBottom: 5,
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <span className="pl-panel-title" style={{ fontSize: 10.5 }}>
                  {INSTRUMENT_TABS.find((t) => t.id === tab)?.fullLabel}
                </span>
                {pinnedInstruments.includes(tab) && (
                  <button
                    type="button"
                    className="pl-chip"
                    onClick={() => togglePinnedInstrument(tab)}
                  >
                    Desfijar
                  </button>
                )}
              </div>
            )}
            {renderInstrumentBody(tab)}
          </div>
        ))}
      </div>
    </section>
  );
};
