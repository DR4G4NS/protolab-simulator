import React from 'react';
import { Crosshair, Power, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { ActiveProbeTarget, PsuConfig, PsuTelemetry } from '../../types/circuit';
import './instruments.css';

const VOLTAGE_PRESETS = [3.3, 5.0, 9.0, 12.0];

const OFF_PSU_TELEMETRY: PsuTelemetry = {
  actualVoltage: 0,
  actualCurrent: 0,
  mode: 'OFF',
  power: 0,
};

interface PsuChannelCardProps {
  channel: 1 | 2;
  config: PsuConfig;
  telemetry: PsuTelemetry;
  posHole: string | null;
  negHole: string | null;
  posTarget: Exclude<ActiveProbeTarget, null>;
  negTarget: Exclude<ActiveProbeTarget, null>;
  activeProbeTarget: ActiveProbeTarget;
  onUpdate: (partial: Partial<PsuConfig>) => void;
  onStartProbe: (target: ActiveProbeTarget) => void;
  onClearProbe: (target: Exclude<ActiveProbeTarget, null>) => void;
}

const PsuChannelUnit: React.FC<PsuChannelCardProps> = ({
  channel,
  config,
  telemetry,
  posHole,
  negHole,
  posTarget,
  negTarget,
  activeProbeTarget,
  onUpdate,
  onStartProbe,
  onClearProbe,
}) => {
  const isOn = config.enabled;
  const isCC = isOn && telemetry.mode === 'CC';
  const currentMa = telemetry.actualCurrent * 1000;
  const limitMa = Math.round(config.currentLimit * 1000);
  const accentPos = channel === 1 ? '#EF4444' : '#FFFFFF';
  const accentNeg = channel === 1 ? '#3B82F6' : '#888888';

  return (
    <div className="pl-dual-unit">
      {/* Header + Output Switch */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span className="pl-inst-section-title" style={{ color: 'var(--text-primary)' }}>
            CH{channel} · {channel === 1 ? 'Principal' : 'Auxiliar'}
          </span>
          {isOn && <span className={`pl-psu-mode ${isCC ? 'is-limited' : ''}`}
            title={isCC ? 'Corriente limitada' : 'Voltaje constante'}>{isCC ? 'CC' : 'CV'}</span>}
        </div>

        <button
          type="button"
          className={`pl-power-switch ${isCC ? 'is-cc' : isOn ? 'is-on' : ''}`}
          style={{ height: 26, padding: '0 10px', fontSize: 10.5 }}
          onClick={() => onUpdate({ enabled: !isOn })}
          aria-label={`Salida CH${channel}`}
          aria-pressed={isOn}
        >
          <Power size={12} />
          <span>{isOn ? 'Encendida' : 'Apagada'}</span>
        </button>
      </div>

      {/* Compact Recessed OLED Dual Readout */}
      <div className="pl-lcd-bezel pl-psu-display">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <div className="pl-psu-metric-label">
              Voltaje de salida
            </div>
            <div
              className={`pl-lcd-value ${!isOn ? 'is-off' : channel === 1 ? 'is-amber' : 'is-orange'}`}
            >
              {isOn ? telemetry.actualVoltage.toFixed(2) : '0.00'}
              <span className="pl-psu-unit">V</span>
            </div>
          </div>

          <div>
            <div className="pl-psu-metric-label">
              Corriente de salida
            </div>
            <div
              className={`pl-lcd-value ${!isOn ? 'is-off' : isCC ? 'is-coral' : 'is-cyan'}`}
            >
              {!isOn
                ? '0.0'
                : currentMa >= 1000
                  ? (currentMa / 1000).toFixed(2)
                  : currentMa.toFixed(1)}
              <span className="pl-psu-unit">
                {isOn && currentMa >= 1000 ? 'A' : 'mA'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sliders & Presets */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div className="pl-ctrl-row">
            <span>Ajuste de voltaje</span>
            <span className="mono" style={{ color: 'var(--text-primary)' }}>
              <input key={config.voltage} className="pl-psu-number" type="number" step="0.01"
                aria-label={`Ajuste exacto V CH${channel}`} min={0} max={24} defaultValue={config.voltage.toFixed(2)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={e => { const v = e.currentTarget.valueAsNumber;
                  const value = Number.isFinite(v) ? Math.max(0, Math.min(24, v)) : config.voltage;
                  e.currentTarget.value = value.toFixed(2);
                  if (value !== config.voltage) onUpdate({voltage: value}); }}/> V
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={24}
            step={0.1}
            value={config.voltage}
            onChange={(e) => onUpdate({ voltage: Number(e.target.value) })}
            aria-label={`Voltaje CH${channel}`}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div className="pl-ctrl-row">
            <span>Límite de corriente</span>
            <span className="mono" style={{ color: 'var(--text-primary)' }}>
              <input key={config.currentLimit} className="pl-psu-number" type="number" step="0.01"
                aria-label={`Ajuste exacto A CH${channel}`} min={0.01} max={2} defaultValue={config.currentLimit.toFixed(2)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={e => { const v = e.currentTarget.valueAsNumber;
                  const value = Number.isFinite(v) ? Math.max(0.01, Math.min(2, v)) : config.currentLimit;
                  e.currentTarget.value = value.toFixed(2);
                  if (value !== config.currentLimit) onUpdate({currentLimit: value}); }}/> A
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={2000}
            step={10}
            value={limitMa}
            onChange={(e) => onUpdate({ currentLimit: Number(e.target.value) / 1000 })}
            aria-label={`Límite de corriente CH${channel}`}
          />
        </div>
      </div>

      {/* Voltage Presets + Auto-Connect Rails (CH1) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
        <div className="pl-preset-chips">
          {VOLTAGE_PRESETS.map((v) => (
            <button
              key={v}
              type="button"
              className={`pl-chip ${Math.abs(config.voltage - v) < 0.05 ? 'is-active' : ''}`}
              onClick={() => onUpdate({ voltage: v })}
            >
              {v.toFixed(1)}V
            </button>
          ))}
        </div>

        {channel === 1 && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
            title="Conectar CH1 automáticamente a los rieles +/− de la protoboard"
          >
            <input
              type="checkbox"
              checked={config.autoConnectRails}
              onChange={(e) => onUpdate({ autoConnectRails: e.target.checked })}
            />
            <span>Rieles +/−</span>
          </label>
        )}
      </div>

      {/* Draggable / Click-to-Place Bench Probes */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === posTarget ? 'is-picking' : ''}`}
            style={{ flex: 1, justifyContent: 'space-between', minWidth: 0 }}
            onClick={() => onStartProbe(activeProbeTarget === posTarget ? null : posTarget)}
            title={`Colocar punta positiva CH${channel} (+) en cualquier hoyo`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <span className="pl-probe-dot" style={{ background: accentPos }} />
              <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                CH{channel}+: {posHole ?? 'Libre'}
              </span>
            </span>
            <Crosshair size={11} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
          </button>
          {posHole && (
            <button
              type="button"
              className="pl-btn pl-btn-ghost pl-btn-icon"
              style={{ width: 22, height: 26 }}
              onClick={() => onClearProbe(posTarget)}
              title={`Desconectar punta CH${channel}+`}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === negTarget ? 'is-picking' : ''}`}
            style={{ flex: 1, justifyContent: 'space-between', minWidth: 0 }}
            onClick={() => onStartProbe(activeProbeTarget === negTarget ? null : negTarget)}
            title={`Colocar punta negativa CH${channel} (−) en cualquier hoyo`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <span className="pl-probe-dot" style={{ background: accentNeg }} />
              <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                CH{channel}−: {negHole ?? 'GND'}
              </span>
            </span>
            <Crosshair size={11} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
          </button>
          {negHole && (
            <button
              type="button"
              className="pl-btn pl-btn-ghost pl-btn-icon"
              style={{ width: 22, height: 26 }}
              onClick={() => onClearProbe(negTarget)}
              title={`Desconectar punta CH${channel}−`}
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const PowerSupplyPanel: React.FC = () => {
  const psu = useSimulatorStore((s) => s.instruments.psu);
  const psu2 = useSimulatorStore((s) => s.instruments.psu2);
  const telemetry1 = useSimulatorStore((s) => s.simulation.psuTelemetry);
  const telemetry2 = useSimulatorStore(
    (s) => s.simulation.psu2Telemetry ?? OFF_PSU_TELEMETRY,
  );
  const psuProbes = useSimulatorStore((s) => s.probes.psu);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);

  const updatePsu = useSimulatorStore((s) => s.updatePsu);
  const updatePsu2 = useSimulatorStore((s) => s.updatePsu2);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);
  const setProbeHole = useSimulatorStore((s) => s.setProbeHole);

  return (
    <div className="pl-dual-grid pl-psu-grid">
      <PsuChannelUnit
        channel={1}
        config={psu}
        telemetry={telemetry1}
        posHole={psuProbes.ch1Pos}
        negHole={psuProbes.ch1Neg}
        posTarget="psu1-pos"
        negTarget="psu1-neg"
        activeProbeTarget={activeProbeTarget}
        onUpdate={updatePsu}
        onStartProbe={startPlacingProbe}
        onClearProbe={(t) => setProbeHole(t, null)}
      />

      <PsuChannelUnit
        channel={2}
        config={psu2}
        telemetry={telemetry2}
        posHole={psuProbes.ch2Pos}
        negHole={psuProbes.ch2Neg}
        posTarget="psu2-pos"
        negTarget="psu2-neg"
        activeProbeTarget={activeProbeTarget}
        onUpdate={updatePsu2}
        onStartProbe={startPlacingProbe}
        onClearProbe={(t) => setProbeHole(t, null)}
      />
    </div>
  );
};
