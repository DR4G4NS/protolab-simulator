import React, { useEffect, useState } from 'react';
import { Columns2, Crosshair, Volume2, VolumeX, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import {
  ActiveProbeTarget,
  MultimeterConfig,
  MultimeterMode,
  MultimeterReading,
} from '../../types/circuit';
import { formatContactLabel } from '../workbench/geometry';
import './instruments.css';

const EMPTY_DMM_READING: MultimeterReading = {
  value: null,
  formatted: '---',
  unit: 'V',
  overload: false,
  continuityBeep: false,
};

const DMM_MODES: { id: MultimeterMode; label: string; badge: string }[] = [
  { id: 'vdc', label: 'V DC', badge: 'TENSIÓN DC' },
  { id: 'vac', label: 'V AC', badge: 'TENSIÓN AC' },
  { id: 'idc', label: 'mA', badge: 'CORRIENTE DC' },
  { id: 'ohm', label: 'Ω', badge: 'RESISTENCIA' },
  { id: 'continuity', label: 'Cont.', badge: 'CONTINUIDAD' },
  { id: 'diode', label: 'Diodo', badge: 'DIODO' },
];

interface DmmUnitProps {
  index: 1 | 2;
  compact: boolean;
  config: MultimeterConfig;
  reading: MultimeterReading;
  redHole: string | null;
  blackHole: string | null;
  redTarget: Exclude<ActiveProbeTarget, null>;
  blackTarget: Exclude<ActiveProbeTarget, null>;
  activeProbeTarget: ActiveProbeTarget;
  onUpdate: (partial: Partial<MultimeterConfig>) => void;
  onStartProbe: (target: ActiveProbeTarget) => void;
  onClearProbe: (target: Exclude<ActiveProbeTarget, null>) => void;
  dualToggleSlot?: React.ReactNode;
}

const DmmUnit: React.FC<DmmUnitProps> = ({
  index,
  compact,
  config,
  reading,
  redHole,
  blackHole,
  redTarget,
  blackTarget,
  activeProbeTarget,
  onUpdate,
  onStartProbe,
  onClearProbe,
  dualToggleSlot,
}) => {
  const [minMaxActive, setMinMaxActive] = useState(false);
  const [trackedMin, setTrackedMin] = useState<number | null>(null);
  const [trackedMax, setTrackedMax] = useState<number | null>(null);
  const [heldSnapshot, setHeldSnapshot] = useState<{ formatted: string; unit: string } | null>(
    null,
  );

  useEffect(() => {
    setTrackedMin(null);
    setTrackedMax(null);
  }, [config.mode]);

  useEffect(() => {
    if (!minMaxActive || config.hold || reading.overload || reading.value === null) return;
    const v = reading.value;
    setTrackedMin((prev) => (prev === null ? v : Math.min(prev, v)));
    setTrackedMax((prev) => (prev === null ? v : Math.max(prev, v)));
  }, [minMaxActive, config.hold, reading.overload, reading.value]);

  const activeModeMeta = DMM_MODES.find((m) => m.id === config.mode) ?? DMM_MODES[0];

  const handleToggleHold = () => {
    if (!config.hold) {
      setHeldSnapshot({ formatted: reading.formatted, unit: reading.unit });
      onUpdate({ hold: true });
    } else {
      setHeldSnapshot(null);
      onUpdate({ hold: false });
    }
  };

  const handleToggleRel = () => {
    if (!config.rel) {
      onUpdate({ rel: true, relOffset: reading.value ?? 0 });
    } else {
      onUpdate({ rel: false, relOffset: 0 });
    }
  };

  const handleToggleMinMax = () => {
    if (minMaxActive) {
      setMinMaxActive(false);
      setTrackedMin(null);
      setTrackedMax(null);
    } else {
      setMinMaxActive(true);
      if (reading.value !== null && !reading.overload) {
        setTrackedMin(reading.value);
        setTrackedMax(reading.value);
      }
    }
  };

  const components = useSimulatorStore(s => s.circuit.components);
  const redLabel = redHole && formatContactLabel(redHole, components);
  const blackLabel = blackHole && formatContactLabel(blackHole, components);
  const readingMessage = reading.status === 'energized'
    ? 'Circuito energizado. Desconecta la alimentación para medir.'
    : reading.status === 'missing-probes'
      ? config.mode === 'idc' ? 'Levanta una pata y conecta las puntas en serie.' : 'Coloca las puntas + y COM.'
      : null;
  const displayFormatted = !readingMessage && config.hold && heldSnapshot ? heldSnapshot.formatted : reading.formatted;
  const displayUnit = readingMessage ? '' : config.hold && heldSnapshot ? heldSnapshot.unit : reading.unit;
  const effectiveMin = reading.min ?? trackedMin;
  const effectiveMax = reading.max ?? trackedMax;

  const readoutColorClass = reading.overload || reading.status === 'energized'
    ? 'is-amber'
    : index === 2
      ? 'is-amber'
      : '';

  if (compact) {
    return (
      <div className="pl-dual-unit">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span className="pl-inst-section-title" style={{ color: 'var(--text-primary)' }}>
            DMM {index} · {activeModeMeta.badge}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className={`pl-chip ${config.hold ? 'is-active' : ''}`}
              onClick={handleToggleHold}
            >
              HOLD
            </button>
            <button
              type="button"
              className={`pl-chip ${config.rel ? 'is-active' : ''}`}
              onClick={handleToggleRel}
            >
              REL
            </button>
            {dualToggleSlot}
          </div>
        </div>

        <div className="pl-lcd-bezel" style={{ padding: '8px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <div className={`pl-lcd-value ${readoutColorClass}`} style={{ fontSize: 28 }}>
              {reading.overload ? 'OL' : displayFormatted}
            </div>
            <span
              className="mono"
              style={{
                fontSize: 15,
                fontWeight: 500,
                color: index === 2 ? '#c4c7c8' : '#ffffff',
                opacity: 0.9,
              }}
            >
              {reading.overload ? '' : displayUnit}
            </span>
          </div>
          <div className="mono" style={{ fontSize: 10, color: '#82838C', marginTop: 3 }}>
            {readingMessage ?? (redHole && blackHole ? `${redLabel} ↔ ${blackLabel}` : 'Coloca puntas + y COM')}
          </div>
        </div>

        <div className="pl-seg-group" role="radiogroup" aria-label={`Modo DMM ${index}`}>
          {DMM_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={config.mode === m.id}
              className={`pl-seg-btn ${config.mode === m.id ? 'is-active' : ''}`}
              onClick={() => onUpdate({ mode: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <button
              type="button"
              className={`pl-probe-btn ${activeProbeTarget === redTarget ? 'is-picking' : ''}`}
              style={{ flex: 1, justifyContent: 'space-between', minWidth: 0 }}
              onClick={() => onStartProbe(activeProbeTarget === redTarget ? null : redTarget)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                <span
                  className="pl-probe-dot"
                  style={{ background: index === 1 ? '#EF4444' : '#F59E0B' }}
                />
                <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  +: {redLabel ?? 'Libre'}
                </span>
              </span>
              <Crosshair size={11} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            </button>
            {redHole && (
              <button
                type="button"
                className="pl-btn pl-btn-ghost pl-btn-icon"
                style={{ width: 22, height: 26 }}
                onClick={() => onClearProbe(redTarget)}
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <button
              type="button"
              className={`pl-probe-btn ${activeProbeTarget === blackTarget ? 'is-picking' : ''}`}
              style={{ flex: 1, justifyContent: 'space-between', minWidth: 0 }}
              onClick={() => onStartProbe(activeProbeTarget === blackTarget ? null : blackTarget)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                <span
                  className="pl-probe-dot"
                  style={{ background: '#334155', border: '1px solid #94A3B8' }}
                />
                <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  COM: {blackLabel ?? 'Libre'}
                </span>
              </span>
              <Crosshair size={11} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            </button>
            {blackHole && (
              <button
                type="button"
                className="pl-btn pl-btn-ghost pl-btn-icon"
                style={{ width: 22, height: 26 }}
                onClick={() => onClearProbe(blackTarget)}
              >
                <X size={11} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Full Single-DMM View
  return (
    <div className="pl-inst-grid" style={{ flexWrap: 'wrap' }}>
      <div
        className="pl-lcd-bezel"
        style={{ flex: '1.15 1 250px', minWidth: 235, justifyContent: 'space-between', gap: 6 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span className="mono" style={{ fontSize: 10, color: '#A19F9A', letterSpacing: '0.07em' }}>
            DMM 1 TRUE-RMS · {activeModeMeta.badge}
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            {config.hold && <span className="pl-badge pl-badge-amber">HOLD</span>}
            {config.rel && <span className="pl-badge pl-badge-orange">REL Δ</span>}
            {reading.continuityBeep && <span className="pl-badge">BEEP ●</span>}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <div className={`pl-lcd-value ${readoutColorClass}`} style={{ fontSize: 34 }}>
            {reading.overload ? 'OL' : displayFormatted}
          </div>
          <span
            className="mono"
            style={{ fontSize: 17, fontWeight: 700, color: 'var(--lcd-text)', opacity: 0.9 }}
          >
            {reading.overload ? '' : displayUnit}
          </span>
        </div>
        {readingMessage && <p className="pl-meter-message" role="status">{readingMessage}</p>}

        <div
          className="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 10.5,
            color: '#82838C',
            borderTop: '1px solid rgba(255,250,240,0.09)',
            paddingTop: 5,
          }}
        >
          <span>
            {redHole && blackHole
              ? `${redLabel} ↔ ${blackLabel}`
              : (readingMessage ?? 'Coloca ambas puntas en la protoboard')}
          </span>
          {minMaxActive && (
            <span style={{ color: '#A19F9A' }}>
              MIN {effectiveMin !== null ? effectiveMin.toFixed(2) : '—'} · MAX{' '}
              {effectiveMax !== null ? effectiveMax.toFixed(2) : '—'}
            </span>
          )}
        </div>
      </div>

      <div className="pl-inst-col" style={{ flex: '1.1 1 250px', minWidth: 235 }}>
        <div className="pl-inst-section-title">
          <span>Selector de Modo</span>
          {dualToggleSlot}
        </div>

        <div className="pl-seg-group" role="radiogroup" aria-label="Modo del multímetro">
          {DMM_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={config.mode === m.id}
              className={`pl-seg-btn ${config.mode === m.id ? 'is-active' : ''}`}
              onClick={() => onUpdate({ mode: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`pl-btn mono ${config.hold ? 'is-active' : ''}`}
            style={{ flex: 1, fontSize: 11 }}
            onClick={handleToggleHold}
          >
            HOLD
          </button>
          <button
            type="button"
            className={`pl-btn mono ${config.rel ? 'is-active' : ''}`}
            style={{ flex: 1, fontSize: 11 }}
            onClick={handleToggleRel}
          >
            REL Δ
          </button>
          <button
            type="button"
            className={`pl-btn mono ${minMaxActive ? 'is-active' : ''}`}
            style={{ flex: 1, fontSize: 11 }}
            onClick={handleToggleMinMax}
          >
            MIN/MAX
          </button>
          <button
            type="button"
            className={`pl-btn pl-btn-icon ${config.soundEnabled ? 'is-active' : ''}`}
            onClick={() => onUpdate({ soundEnabled: !config.soundEnabled })}
            title={config.soundEnabled ? 'Silenciar pitido de continuidad' : 'Activar pitido de continuidad'}
            aria-label="Alternar sonido de continuidad"
          >
            {config.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>
      </div>

      <div className="pl-inst-col" style={{ flex: '0.85 1 205px', minWidth: 200 }}>
        <div className="pl-inst-section-title">
          <span>Puntas de Prueba</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === redTarget ? 'is-picking' : ''}`}
            style={{ flex: 1, justifyContent: 'space-between' }}
            onClick={() => onStartProbe(activeProbeTarget === redTarget ? null : redTarget)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="pl-probe-dot" style={{ background: '#EF4444' }} />
              <span>+ Roja:</span>
              <strong className="mono">{redLabel ?? 'Sin conectar'}</strong>
            </span>
            <Crosshair size={12} style={{ color: 'var(--accent-primary)' }} />
          </button>
          {redHole && (
            <button
              type="button"
              className="pl-btn pl-btn-ghost pl-btn-icon"
              style={{ width: 24, height: 26 }}
              onClick={() => onClearProbe(redTarget)}
              title="Desconectar punta roja"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === blackTarget ? 'is-picking' : ''}`}
            style={{ flex: 1, justifyContent: 'space-between' }}
            onClick={() => onStartProbe(activeProbeTarget === blackTarget ? null : blackTarget)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                className="pl-probe-dot"
                style={{ background: '#334155', border: '1px solid #94A3B8' }}
              />
              <span>COM Negra:</span>
              <strong className="mono">{blackLabel ?? 'Sin conectar'}</strong>
            </span>
            <Crosshair size={12} style={{ color: 'var(--accent-primary)' }} />
          </button>
          {blackHole && (
            <button
              type="button"
              className="pl-btn pl-btn-ghost pl-btn-icon"
              style={{ width: 24, height: 26 }}
              onClick={() => onClearProbe(blackTarget)}
              title="Desconectar punta negra"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.35 }}>
          Activa «Modo Dual» para usar 2 multímetros simultáneos (p. ej. voltaje + corriente).
        </div>
      </div>
    </div>
  );
};

export const MultimeterPanel: React.FC = () => {
  const config1 = useSimulatorStore((s) => s.instruments.multimeter);
  const config2 = useSimulatorStore((s) => s.instruments.multimeter2);
  const reading1 = useSimulatorStore((s) => s.simulation.multimeterReading);
  const reading2 = useSimulatorStore(
    (s) => s.simulation.multimeter2Reading ?? EMPTY_DMM_READING,
  );
  const probes1 = useSimulatorStore((s) => s.probes.multimeter);
  const probes2 = useSimulatorStore((s) => s.probes.multimeter2);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);

  const updateMultimeter = useSimulatorStore((s) => s.updateMultimeter);
  const updateMultimeter2 = useSimulatorStore((s) => s.updateMultimeter2);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);
  const setProbeHole = useSimulatorStore((s) => s.setProbeHole);

  const dualMode = Boolean(config2.enabled);

  const dualToggleBtn = (
    <button
      type="button"
      className={`pl-btn ${dualMode ? 'is-active' : ''}`}
      style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
      onClick={() => updateMultimeter2({ enabled: !dualMode })}
      title="Alternar entre 1 o 2 multímetros simultáneos (DMM 1 + DMM 2)"
    >
      <Columns2 size={11} />
      <span>Modo Dual</span>
    </button>
  );

  if (!dualMode) {
    return (
      <DmmUnit
        index={1}
        compact={false}
        config={config1}
        reading={reading1}
        redHole={probes1.redHole}
        blackHole={probes1.blackHole}
        redTarget="dmm-red"
        blackTarget="dmm-black"
        activeProbeTarget={activeProbeTarget}
        onUpdate={updateMultimeter}
        onStartProbe={startPlacingProbe}
        onClearProbe={(t) => setProbeHole(t, null)}
        dualToggleSlot={dualToggleBtn}
      />
    );
  }

  return (
    <div className="pl-dual-grid">
      <DmmUnit
        index={1}
        compact
        config={config1}
        reading={reading1}
        redHole={probes1.redHole}
        blackHole={probes1.blackHole}
        redTarget="dmm-red"
        blackTarget="dmm-black"
        activeProbeTarget={activeProbeTarget}
        onUpdate={updateMultimeter}
        onStartProbe={startPlacingProbe}
        onClearProbe={(t) => setProbeHole(t, null)}
      />

      <DmmUnit
        index={2}
        compact
        config={config2}
        reading={reading2}
        redHole={probes2.redHole}
        blackHole={probes2.blackHole}
        redTarget="dmm2-red"
        blackTarget="dmm2-black"
        activeProbeTarget={activeProbeTarget}
        onUpdate={updateMultimeter2}
        onStartProbe={startPlacingProbe}
        onClearProbe={(t) => setProbeHole(t, null)}
        dualToggleSlot={dualToggleBtn}
      />
    </div>
  );
};
