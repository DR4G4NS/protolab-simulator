import React, { useEffect, useRef } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowLeftRight,
  Cable,
  CheckCircle2,
  FlipHorizontal2,
  Info,
  RotateCw,
  Thermometer,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { telemetryBus } from '../../store/telemetryBus';
import {
  COMPONENT_CATALOG,
  WIRE_COLORS,
  formatEngineering,
  getComponentPinHoles,
  liftedContactId,
} from '../../data/componentCatalog';
import {
  ComponentInstance,
  ComponentPropertySpec,
  ComponentStatus,
  FailureMode,
  WireStyle,
} from '../../types/circuit';
import { ComponentThumbSvg } from './ComponentThumbSvg';
import { formatHoleLabel } from '../workbench/geometry';
import './panels.css';

const LED_HEX_MAP: Record<string, string> = {
  red: '#EF4444',
  amber: '#F59E0B',
  yellow: '#EAB308',
  green: '#10B981',
  blue: '#3B82F6',
  white: '#F8FAFC',
};

const WIRE_STYLE_OPTIONS: { id: WireStyle; label: string }[] = [
  { id: 'curved', label: 'Curvo' },
  { id: 'orthogonal', label: 'Ortogonal' },
  { id: 'straight', label: 'Recto' },
  { id: 'rigid', label: 'Rígido' },
];

function failureBadge(
  status: ComponentStatus,
  failureMode?: FailureMode,
): { text: string; cls: string; damaged: boolean } {
  if (failureMode === 'exploded') {
    return { text: 'Explotado', cls: 'pl-badge pl-badge-coral', damaged: true };
  }
  if (failureMode === 'blown') {
    return { text: 'Fundido', cls: 'pl-badge pl-badge-coral', damaged: true };
  }
  if (failureMode === 'burned' || status === 'burned') {
    return { text: 'Quemado', cls: 'pl-badge pl-badge-coral', damaged: true };
  }
  if (failureMode === 'shorted' || status === 'short') {
    return { text: 'Corto', cls: 'pl-badge pl-badge-coral', damaged: false };
  }
  if (failureMode === 'overheating' || status === 'warning') {
    return { text: 'Caliente', cls: 'pl-badge pl-badge-amber', damaged: false };
  }
  return { text: 'OK', cls: 'pl-badge pl-badge-ok', damaged: false };
}

function thermalColor(tempC: number): string {
  if (tempC >= 150) return 'var(--error)';
  if (tempC >= 80) return '#f97316';
  if (tempC >= 55) return 'var(--accent-amber)';
  return 'var(--accent-emerald)';
}

function formatCurrent(amps: number): string {
  if (!Number.isFinite(amps)) return '—';
  const abs = Math.abs(amps);
  if (abs < 1e-9) return '0.0 mA';
  if (abs < 1e-6) return `${(amps * 1e9).toFixed(1)} nA`;
  if (abs < 1e-3) return `${(amps * 1e6).toFixed(1)} µA`;
  if (abs < 1) return `${(amps * 1e3).toFixed(1)} mA`;
  return `${amps.toFixed(2)} A`;
}

function formatPower(watts: number): string {
  if (!Number.isFinite(watts)) return '—';
  const abs = Math.abs(watts);
  if (abs < 1e-6) return '0.0 mW';
  if (abs < 1e-3) return `${(watts * 1e6).toFixed(1)} µW`;
  if (abs < 1) return `${(watts * 1e3).toFixed(1)} mW`;
  return `${watts.toFixed(2)} W`;
}

function formatVoltage(v: number | undefined): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(2)} V`;
}

interface PropertyControlProps {
  comp: ComponentInstance;
  spec: ComponentPropertySpec;
  onChange: (key: string, value: number | string | boolean | boolean[]) => void;
}

const PropertyControl: React.FC<PropertyControlProps> = ({ comp, spec, onChange }) => {
  const rawValue = comp.properties[spec.key];

  if (spec.kind === 'color' && spec.options) {
    const current = String(rawValue ?? 'red');
    return (
      <div className="pl-prop-group">
        <div className="pl-prop-header">
          <span>{spec.label}</span>
          <span className="mono">{spec.options.find((o) => o.value === current)?.label ?? current}</span>
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {spec.options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`pl-chip ${current === opt.value ? 'is-active' : ''}`}
              onClick={() => onChange(spec.key, opt.value)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: LED_HEX_MAP[opt.value] ?? '#94A3B8',
                  border: '1px solid rgba(0,0,0,0.25)',
                }}
              />
              {opt.label.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (spec.kind === 'boolean') {
    const active = Boolean(rawValue);
    return (
      <div className="pl-prop-group">
        <div className="pl-prop-header">
          <span>{spec.label}</span>
          <span className="mono">{active ? 'ACTIVO' : 'INACTIVO'}</span>
        </div>
        <button
          type="button"
          className={`pl-btn ${active ? 'is-active' : ''}`}
          onClick={() => onChange(spec.key, !active)}
          style={{ width: '100%' }}
        >
          {active ? 'Soltar pulsador' : 'Mantener presionado'}
        </button>
      </div>
    );
  }

  if (spec.kind === 'select' && spec.options) {
    const current = String(rawValue ?? spec.options[0].value);
    return (
      <div className="pl-prop-group">
        <div className="pl-prop-header">
          <span>{spec.label}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {spec.options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`pl-btn ${current === opt.value ? 'is-active' : ''}`}
              onClick={() => onChange(spec.key, opt.value)}
              style={{ fontSize: 11 }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (spec.kind === 'dip4') {
    const states = Array.isArray(rawValue)
      ? ([Boolean(rawValue[0]), Boolean(rawValue[1]), Boolean(rawValue[2]), Boolean(rawValue[3])] as [
          boolean,
          boolean,
          boolean,
          boolean,
        ])
      : ([false, false, false, false] as [boolean, boolean, boolean, boolean]);
    return (
      <div className="pl-prop-group">
        <div className="pl-prop-header">
          <span>{spec.label}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
          {states.map((isOn, idx) => (
            <button
              key={idx}
              type="button"
              className={`pl-btn mono ${isOn ? 'is-active' : ''}`}
              onClick={() => {
                const next = [...states] as [boolean, boolean, boolean, boolean];
                next[idx] = !next[idx];
                onChange(spec.key, next);
              }}
              style={{ flexDirection: 'column', height: 40, gap: 1, fontSize: 10.5 }}
            >
              <span>SW{idx + 1}</span>
              <span style={{ fontWeight: 700 }}>{isOn ? 'ON' : 'OFF'}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const min = spec.min ?? 0;
  const max = spec.max ?? 100;
  const fallbackDefault =
    spec.key === 'wattage'
      ? (comp.properties.powerRating ?? 0.25)
      : min;
  const numVal = typeof rawValue === 'number' && Number.isFinite(rawValue) ? rawValue : fallbackDefault;
  const isWiper = spec.key === 'wiper';

  const displayVal = isWiper
    ? `${Math.round(numVal * 100)}%`
    : spec.unit === 'Ω' || spec.unit === 'F' || spec.unit === 'H' || spec.unit === 'Hz' || spec.unit === 'A'
      ? formatEngineering(numVal, spec.unit, 2)
      : `${numVal}${spec.unit ? ` ${spec.unit}` : ''}`;

  const logMin = Math.log10(Math.max(1e-12, min));
  const logMax = Math.log10(Math.max(min + 1e-12, max));
  const sliderVal = spec.logScale
    ? ((Math.log10(Math.max(1e-12, numVal)) - logMin) / (logMax - logMin)) * 1000
    : numVal;

  const handleSliderChange = (rawSlider: number) => {
    if (spec.logScale) {
      const exp = logMin + (rawSlider / 1000) * (logMax - logMin);
      const val = Math.pow(10, exp);
      const sig = Number(val.toPrecision(2));
      onChange(spec.key, Math.max(min, Math.min(max, sig)));
    } else {
      onChange(spec.key, Math.max(min, Math.min(max, rawSlider)));
    }
  };

  return (
    <div className="pl-prop-group">
      <div className="pl-prop-header">
        <span>{spec.label}</span>
        <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          {displayVal}
        </span>
      </div>

      <input
        type="range"
        min={spec.logScale ? 0 : min}
        max={spec.logScale ? 1000 : max}
        step={spec.logScale ? 1 : (spec.step ?? 1)}
        value={sliderVal}
        onChange={(e) => handleSliderChange(Number(e.target.value))}
        aria-label={spec.label}
      />

      {!isWiper && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="number"
            className="pl-num-input"
            key={spec.key + numVal}
            defaultValue={Number(numVal.toPrecision(4))}
            min={min}
            max={max}
            step="any"
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={(e) => {
              const v = e.currentTarget.valueAsNumber;
              if (Number.isFinite(v) && v >= min && v <= max) {
                onChange(spec.key, v);
              } else e.currentTarget.value = String(numVal);
            }}
          />
          {spec.unit && (
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 20 }}>
              {spec.unit}
            </span>
          )}
        </div>
      )}

      {spec.presets && spec.presets.length > 0 && (
        <div className="pl-preset-chips">
          {spec.presets.map((preset) => {
            const isMatch =
              typeof preset.value === 'number' &&
              Math.abs(numVal - preset.value) / Math.max(1e-12, Math.abs(preset.value)) < 0.01;
            return (
              <button
                key={preset.label}
                type="button"
                className={`pl-chip ${isMatch ? 'is-active' : ''}`}
                onClick={() => onChange(spec.key, preset.value)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/**
 * Floating top-right status pill shown when Inspector is closed.
 * Updates live V/I/Diagnostics directly from telemetryBus (0 React re-renders per tick).
 */
const FloatingTelemetryPill: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const pillRef = useRef<HTMLButtonElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const paint = () => {
      const res = telemetryBus.getResult();
      const psu = res.psuTelemetry;
      const errors = res.diagnostics.filter((d) => d.severity === 'error').length;
      const warnings = res.diagnostics.filter((d) => d.severity === 'warning').length;

      const vText = psu.mode === 'OFF' ? 'PSU OFF' : `${psu.actualVoltage.toFixed(2)} V`;
      const iText = psu.mode === 'OFF' ? '' : ` · ${formatCurrent(psu.actualCurrent)}`;
      const statusText =
        !res.converged
          ? 'Sin convergencia'
          : errors > 0
          ? `${errors} falla${errors > 1 ? 's' : ''}`
          : warnings > 0
            ? `${warnings} alerta${warnings > 1 ? 's' : ''}`
            : 'Nominal';

      if (textRef.current) {
        textRef.current.textContent = `${vText}${iText} · ${statusText}`;
      }
      if (dotRef.current) {
        dotRef.current.style.background =
          errors > 0 || !res.converged
            ? 'var(--accent-coral)'
            : warnings > 0
              ? 'var(--accent-amber)'
              : psu.mode === 'OFF'
                ? 'var(--text-muted)'
                : 'var(--accent-emerald)';
      }
      if (pillRef.current) {
        pillRef.current.classList.toggle('is-error', errors > 0 || !res.converged);
        pillRef.current.classList.toggle('is-warning', errors === 0 && warnings > 0);
      }
    };

    paint();
    return telemetryBus.subscribe(paint);
  }, []);

  return (
    <button
      ref={pillRef}
      type="button"
      className="pl-status-pill"
      onClick={onOpen}
      title="Abrir resumen del circuito y diagnósticos eléctricos"
      aria-label="Telemetría y diagnósticos eléctricos"
    >
      <span
        ref={dotRef}
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: 'var(--accent-emerald)',
          flexShrink: 0,
        }}
      />
      <span ref={textRef}>5.00 V · 0.0 mA · Nominal</span>
    </button>
  );
};

export const InspectorPanel: React.FC = () => {
  const inspectorOpen = useSimulatorStore((s) => s.inspectorOpen);
  const circuit = useSimulatorStore((s) => s.circuit);
  const simulation = useSimulatorStore((s) => s.simulation);
  const selectedComponentId = useSimulatorStore((s) => s.selectedComponentId);
  const selectedWireId = useSimulatorStore((s) => s.selectedWireId);

  const setInspectorOpen = useSimulatorStore((s) => s.setInspectorOpen);
  const clearSelection = useSimulatorStore((s) => s.clearSelection);
  const toggleLiftedPin = useSimulatorStore(s => s.toggleLiftedPin);
  const rotateComponent = useSimulatorStore((s) => s.rotateComponent);
  const flipComponent = useSimulatorStore((s) => s.flipComponent);
  const removeComponent = useSimulatorStore((s) => s.removeComponent);
  const updateComponentProperty = useSimulatorStore((s) => s.updateComponentProperty);
  const updateComponentSpan = useSimulatorStore((s) => s.updateComponentSpan);
  const resetBurnedComponent = useSimulatorStore((s) => s.resetBurnedComponent);
  const repairAllDamaged = useSimulatorStore((s) => s.repairAllDamaged);
  const removeWire = useSimulatorStore((s) => s.removeWire);
  const updateWireColor = useSimulatorStore((s) => s.updateWireColor);
  const updateWireStyle = useSimulatorStore((s) => s.updateWireStyle);
  const reverseWire = useSimulatorStore((s) => s.reverseWire);
  const selectComponent = useSimulatorStore((s) => s.selectComponent);

  const selectedComp = selectedComponentId
    ? circuit.components.find((c) => c.id === selectedComponentId) ?? null
    : null;
  const selectedWire = selectedWireId
    ? circuit.wires.find((w) => w.id === selectedWireId) ?? null
    : null;

  if (!inspectorOpen && !selectedComp && !selectedWire) {
    return <FloatingTelemetryPill onOpen={() => setInspectorOpen(true)} />;
  }

  const handleClose = () => {
    clearSelection();
    setInspectorOpen(false);
  };


  return (
    <aside
      className="pl-inspector-float"
      aria-label="Inspector contextual"
    >
      <div className="pl-panel-header" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        <div className="pl-panel-title">
          {selectedComp ? (
            <>
              <Activity size={13} style={{ color: 'var(--accent-primary)' }} />
              <span>{selectedComp.label}</span>
            </>
          ) : selectedWire ? (
            <>
              <Cable size={13} style={{ color: 'var(--accent-primary)' }} />
              <span>Cable Jumper</span>
            </>
          ) : (
            <>
              <Zap size={13} style={{ color: 'var(--accent-amber)' }} />
              <span>Diagnóstico y Resumen</span>
            </>
          )}
        </div>
        <button
          type="button"
          className="pl-btn pl-btn-ghost pl-btn-icon"
          style={{ width: 24, height: 24 }}
          onClick={handleClose}
          title="Cerrar inspector (Esc)"
          aria-label="Cerrar inspector"
        >
          <X size={14} />
        </button>
      </div>

      <div className="pl-inspector-body">
        {/* CASE 1: Selected Component */}
        {selectedComp && (() => {
          const entry = COMPONENT_CATALOG[selectedComp.type];
          const telemetry = simulation.componentTelemetry[selectedComp.id];
          const status: ComponentStatus = telemetry?.status ?? (selectedComp.properties.burned ? 'burned' : 'ok');
          const fm = telemetry?.failureMode;
          const badge = failureBadge(status, fm);
          const tempC = telemetry?.temperatureC ?? 25;
          const tempPct = Math.max(4, Math.min(100, ((tempC - 20) / 200) * 100));
          const resolvedPins = getComponentPinHoles(selectedComp, circuit.boardSize);

          return (
            <>
              <div className="pl-section">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      padding: 6,
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-inset)',
                    }}
                  >
                    <ComponentThumbSvg type={selectedComp.type} size={44} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>{entry.shortName}</strong>
                      <span className={badge.cls}>{badge.text}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      Col {selectedComp.col} · Fila {selectedComp.row.toUpperCase()} · {selectedComp.rotation}°
                    </div>
                  </div>
                </div>

                {badge.damaged && (
                  <button
                    type="button"
                    className="pl-repair-btn"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => resetBurnedComponent(selectedComp.id)}
                  >
                    <Wrench size={13} />
                    <span>Reemplazar pieza dañada</span>
                  </button>
                )}

                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className="pl-btn"
                    style={{ flex: 1 }}
                    onClick={() => rotateComponent(selectedComp.id)}
                    title="Rotar componente (R)"
                  >
                    <RotateCw size={13} />
                    <span>Rotar</span>
                  </button>
                  <button
                    type="button"
                    className="pl-btn"
                    onClick={() => flipComponent(selectedComp.id)}
                    title="Invertir polaridad / espejo (F)"
                  >
                    <FlipHorizontal2 size={13} />
                    <span>Invertir</span>
                  </button>
                  <button
                    type="button"
                    className="pl-btn pl-btn-danger"
                    onClick={() => removeComponent(selectedComp.id)}
                    title="Eliminar componente (Supr)"
                    aria-label="Eliminar componente"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="pl-section">
                <div className="pl-section-label">Patas y conexiones</div>
                <table className="pl-pin-table">
                  <thead><tr><th>Pata</th><th>Orificio</th><th>Voltaje</th><th>Conexión</th></tr></thead>
                  <tbody>{resolvedPins.map(({ pin, holeId }) => {
                    const lifted = selectedComp.liftedPins?.includes(pin.id);
                    const contact = lifted ? liftedContactId(selectedComp.id, pin.id) : holeId;
                    const voltage = telemetry?.pinVoltages?.[pin.id] ?? simulation.nodeVoltages[contact];
                    return (
                      <tr key={pin.id} title={pin.description}>
                        <td>{pin.name}</td><td>{formatHoleLabel(holeId).toUpperCase()}</td><td>{formatVoltage(voltage)}</td>
                        <td><button type="button" className="pl-chip" aria-pressed={!!lifted}
                          aria-label={`${lifted ? 'Reinsertar' : 'Levantar'} pata ${pin.id} de ${selectedComp.label}`}
                          onClick={() => toggleLiftedPin(selectedComp.id, pin.id)}>
                          {lifted ? 'Reinsertar' : 'Levantar'}
                        </button></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>

              {(entry.propertySpecs.length > 0 || (entry.minSpan !== undefined && entry.maxSpan !== undefined)) && (
                <div className="pl-section">
                  <div className="pl-section-label">
                    <span>Parámetros y Límites</span>
                  </div>

                  {entry.propertySpecs.map((spec) => (
                    <PropertyControl
                      key={spec.key}
                      comp={selectedComp}
                      spec={spec}
                      onChange={(k, v) => {
                        updateComponentProperty(selectedComp.id, k, v);
                        if (k === 'wattage' && typeof v === 'number') {
                          updateComponentProperty(selectedComp.id, 'powerRating', v);
                        }
                      }}
                    />
                  ))}

                  {entry.minSpan !== undefined && entry.maxSpan !== undefined && (
                    <div className="pl-prop-group">
                      <div className="pl-prop-header">
                        <span>Separación de pines</span>
                        <span className="mono">{selectedComp.span ?? entry.defaultSpan ?? 2} col</span>
                      </div>
                      <input
                        type="range"
                        min={entry.minSpan}
                        max={entry.maxSpan}
                        step={1}
                        value={selectedComp.span ?? entry.defaultSpan ?? 2}
                        onChange={(e) => updateComponentSpan(selectedComp.id, Number(e.target.value))}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="pl-section">
                <div className="pl-section-label">
                  <span>Telemetría y Térmica</span>
                </div>

                {telemetry?.statusMessage && (
                  <div
                    className={`pl-diag-item ${badge.damaged || status === 'short' ? 'sev-error' : 'sev-warning'}`}
                  >
                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{telemetry.statusMessage}</span>
                  </div>
                )}

                {/* Live Thermal Gauge */}
                <div className="pl-thermal-gauge">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
                      <Thermometer size={12} style={{ color: thermalColor(tempC) }} />
                      <span>Temperatura</span>
                    </span>
                    <span className="mono" style={{ fontWeight: 700, color: thermalColor(tempC) }}>
                      {tempC.toFixed(1)} °C
                    </span>
                  </div>
                  <div className="pl-thermal-bar-track">
                    <div
                      className="pl-thermal-bar-fill"
                      style={{
                        width: `${tempPct}%`,
                        backgroundColor: thermalColor(tempC),
                      }}
                    />
                  </div>
                </div>

                {/* Extra Device-Specific Live Badges (Motor RPM / Relay State) */}
                {selectedComp.type === 'dc_motor' && telemetry?.motorRpm !== undefined && (
                  <div className="pl-metric-cell" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="pl-metric-label">Velocidad Rotor</span>
                    <span className="pl-metric-val" style={{ color: 'var(--accent-primary)' }}>
                      {Math.round(telemetry.motorRpm)} RPM
                    </span>
                  </div>
                )}
                {selectedComp.type === 'relay_spdt' && (
                  <div className="pl-metric-cell" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="pl-metric-label">Contacto SPDT</span>
                    <span
                      className="pl-metric-val"
                      style={{ color: telemetry?.relayEngaged ? 'var(--accent-emerald)' : 'var(--text-secondary)' }}
                    >
                      {telemetry?.relayEngaged ? 'ACTIVADO (COM→NO)' : 'REPOSO (COM→NC)'}
                    </span>
                  </div>
                )}

                <div className="pl-telemetry-grid">
                  <div className="pl-metric-cell">
                    <span className="pl-metric-label">Caída</span>
                    <span className="pl-metric-val">
                      {telemetry ? `${telemetry.voltageDrop.toFixed(2)} V` : '0.00 V'}
                    </span>
                  </div>
                  <div className="pl-metric-cell">
                    <span className="pl-metric-label">Corriente</span>
                    <span className="pl-metric-val" style={{ color: 'var(--accent-primary)' }}>
                      {telemetry ? formatCurrent(telemetry.current) : '0.0 mA'}
                    </span>
                  </div>
                  <div className="pl-metric-cell">
                    <span className="pl-metric-label">Potencia</span>
                    <span className="pl-metric-val" style={{ color: 'var(--accent-amber)' }}>
                      {telemetry ? formatPower(telemetry.power) : '0.0 mW'}
                    </span>
                  </div>
                </div>


              </div>
            </>
          );
        })()}

        {/* CASE 2: Selected Wire */}
        {!selectedComp && selectedWire && (() => {
          const wt = simulation.wireTelemetry?.[selectedWire.id];
          const current = wt?.current ?? simulation.wireCurrents[selectedWire.id] ?? 0;
          const tempC = wt?.temperatureC ?? 25;
          const vFrom = simulation.nodeVoltages[selectedWire.fromHole];
          const vTo = simulation.nodeVoltages[selectedWire.toHole];
          const currentStyle: WireStyle = selectedWire.style ?? 'curved';

          return (
            <div className="pl-section">
              <div className="pl-telemetry-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Origen</span>
                  <span className="pl-metric-val">{selectedWire.fromHole}</span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Destino</span>
                  <span className="pl-metric-val">{selectedWire.toHole}</span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Voltaje</span>
                  <span className="pl-metric-val">{formatVoltage(vFrom ?? vTo)}</span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Corriente</span>
                  <span className="pl-metric-val" style={{ color: 'var(--accent-primary)' }}>
                    {formatCurrent(current)}
                  </span>
                </div>
              </div>

              <div className="pl-thermal-gauge">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
                    <Thermometer size={12} style={{ color: thermalColor(tempC) }} />
                    <span>Temp. conductor</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 700, color: thermalColor(tempC) }}>
                    {wt?.melted ? 'FUNDIDO' : `${tempC.toFixed(1)} °C`}
                  </span>
                </div>
                <div className="pl-thermal-bar-track">
                  <div
                    className="pl-thermal-bar-fill"
                    style={{
                      width: `${Math.max(4, Math.min(100, ((tempC - 20) / 200) * 100))}%`,
                      backgroundColor: thermalColor(tempC),
                    }}
                  />
                </div>
              </div>

              {wt?.melted && (
                <button
                  type="button"
                  className="pl-repair-btn"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={repairAllDamaged}
                >
                  <Wrench size={13} />
                  <span>Reemplazar cable fundido</span>
                </button>
              )}

              <div className="pl-prop-group">
                <div className="pl-prop-header">
                  <span>Estilo de trazado</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                  {WIRE_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`pl-btn ${currentStyle === opt.id ? 'is-active' : ''}`}
                      style={{ height: 26, fontSize: 11 }}
                      onClick={() => updateWireStyle(selectedWire.id, opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pl-prop-group">
                <div className="pl-prop-header">
                  <span>Color del cable</span>
                </div>
                <div className="pl-swatch-grid">
                  {WIRE_COLORS.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      className={`pl-swatch ${selectedWire.color === swatch.hex ? 'is-selected' : ''}`}
                      style={{ backgroundColor: swatch.hex }}
                      title={swatch.name}
                      onClick={() => updateWireColor(selectedWire.id, swatch.hex)}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="pl-btn"
                  style={{ flex: 1 }}
                  onClick={() => reverseWire(selectedWire.id)}
                >
                  <ArrowLeftRight size={13} />
                  <span>Invertir</span>
                </button>
                <button
                  type="button"
                  className="pl-btn pl-btn-danger"
                  onClick={() => removeWire(selectedWire.id)}
                >
                  <Trash2 size={13} />
                  <span>Borrar</span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* CASE 3: Circuit Summary & Diagnostics */}
        {!selectedComp && !selectedWire && (
          <>
            <div className="pl-section">
              <div className="pl-section-label">
                <span>Estado del Circuito</span>
                <span className="mono">{simulation.psuTelemetry.mode}</span>
              </div>

              <div className="pl-telemetry-grid">
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Piezas</span>
                  <span className="pl-metric-val">{circuit.components.length}</span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Cables</span>
                  <span className="pl-metric-val">{circuit.wires.length}</span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">Potencia</span>
                  <span className="pl-metric-val" style={{ color: 'var(--accent-amber)' }}>
                    {formatPower(simulation.psuTelemetry.power)}
                  </span>
                </div>
              </div>

              <div className="pl-telemetry-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">PSU CH1</span>
                  <span className="pl-metric-val">
                    {simulation.psuTelemetry.actualVoltage.toFixed(2)} V ·{' '}
                    {formatCurrent(simulation.psuTelemetry.actualCurrent)}
                  </span>
                </div>
                <div className="pl-metric-cell">
                  <span className="pl-metric-label">PSU CH2</span>
                  <span className="pl-metric-val" style={{ color: 'var(--text-secondary)' }}>
                    {simulation.psu2Telemetry && simulation.psu2Telemetry.mode !== 'OFF'
                      ? `${simulation.psu2Telemetry.actualVoltage.toFixed(2)} V`
                      : 'OFF'}
                  </span>
                </div>
              </div>

              {simulation.hasDamagedParts && (
                <button
                  type="button"
                  className="pl-repair-btn"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={repairAllDamaged}
                >
                  <Wrench size={13} />
                  <span>Reparar todas las piezas dañadas</span>
                </button>
              )}
            </div>

            <div className="pl-section">
              <div className="pl-section-label">
                <span>Diagnóstico Eléctrico</span>
                {!simulation.converged ? (
                  <span className="pl-badge pl-badge-coral">Sin convergencia</span>
                ) : simulation.diagnostics.length === 0 ? (
                  <span className="pl-badge">Nominal</span>
                ) : (
                  <span className="pl-badge pl-badge-amber">{simulation.diagnostics.length}</span>
                )}
              </div>
              {!simulation.converged && (
                <p role="status">El motor no obtuvo una solución estable. Revisa las conexiones antes de usar las lecturas.</p>
              )}

              {simulation.diagnostics.length === 0 ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 11.5,
                    color: 'var(--accent-emerald)',
                    padding: '2px 0',
                  }}
                >
                  <CheckCircle2 size={14} />
                  <span>Sin cortocircuitos ni sobrecargas activas.</span>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {simulation.diagnostics.map((diag) => (
                    <button
                      key={diag.id}
                      type="button"
                      className={`pl-diag-item sev-${diag.severity}`}
                      onClick={() => {
                        if (diag.componentId) selectComponent(diag.componentId);
                        else if (diag.wireId) useSimulatorStore.getState().selectWire(diag.wireId);
                        window.dispatchEvent(new CustomEvent('protolab-focus', {detail: diag}));
                      }}
                      style={{ cursor: diag.componentId || diag.wireId ? 'pointer' : 'default' }}
                    >
                      {diag.severity === 'error' ? (
                        <AlertOctagon size={14} style={{ color: 'var(--accent-coral)', flexShrink: 0, marginTop: 1 }} />
                      ) : diag.severity === 'warning' ? (
                        <AlertTriangle size={14} style={{ color: 'var(--accent-amber)', flexShrink: 0, marginTop: 1 }} />
                      ) : (
                        <Info size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: 1 }} />
                      )}
                      <span>{diag.message}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
