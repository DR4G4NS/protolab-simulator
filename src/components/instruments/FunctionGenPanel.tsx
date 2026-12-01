import React, { useMemo } from 'react';
import { Crosshair, Power, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { formatEngineering } from '../../data/componentCatalog';
import { WaveformType } from '../../types/circuit';
import './instruments.css';

const WAVEFORMS: { id: WaveformType; label: string; path: string }[] = [
  { id: 'sine', label: 'Senoidal', path: 'M2 10 Q6 2 10 10 T18 10' },
  { id: 'square', label: 'Cuadrada', path: 'M2 14 V5 H10 V14 H18 V5' },
  { id: 'triangle', label: 'Triangular', path: 'M2 14 L7 4 L13 14 L18 4' },
  { id: 'sawtooth', label: 'Sierra', path: 'M2 14 L10 4 V14 L18 4' },
];

const FREQ_PRESETS = [10, 100, 160, 500, 1000, 5000, 10000];

const LOG_MIN = Math.log10(1);
const LOG_MAX = Math.log10(50000);

export const FunctionGenPanel: React.FC = () => {
  const fg = useSimulatorStore((s) => s.instruments.funcGen);
  const fgProbes = useSimulatorStore((s) => s.probes.funcGen);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);
  const updateFuncGen = useSimulatorStore((s) => s.updateFuncGen);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);
  const setProbeHole = useSimulatorStore((s) => s.setProbeHole);

  const sliderPos = Math.round(
    ((Math.log10(Math.max(1, Math.min(50000, fg.frequency))) - LOG_MIN) / (LOG_MAX - LOG_MIN)) *
      1000,
  );

  const previewPath = useMemo(() => {
    const w = 188;
    const h = 68;
    const padY = 8;
    const usableH = h - padY * 2;
    const maxRange = 14;
    const zeroY = h / 2;
    const samples = 140;
    const pts: string[] = [];

    for (let i = 0; i <= samples; i++) {
      const x = (i / samples) * w;
      const phase = ((i / samples) * 2) % 1;
      let norm = 0;
      if (fg.waveform === 'sine') {
        norm = Math.sin(phase * Math.PI * 2);
      } else if (fg.waveform === 'square') {
        norm = phase < fg.dutyCycle ? 1 : -1;
      } else if (fg.waveform === 'triangle') {
        norm = phase < 0.25 ? phase * 4 : phase < 0.75 ? 2 - phase * 4 : phase * 4 - 4;
      } else {
        norm = phase * 2 - 1;
      }
      const v = fg.offset + fg.amplitude * norm;
      const y = zeroY - (v / maxRange) * (usableH / 2);
      const clampedY = Math.max(3, Math.min(h - 3, y));
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${clampedY.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [fg.waveform, fg.amplitude, fg.offset, fg.dutyCycle]);

  return (
    <div className="pl-inst-grid" style={{ flexWrap: 'wrap' }}>
      {/* Live Waveform Preview, Output Switch & Direct AWG Probes */}
      <div
        className="pl-inst-col"
        style={{ flex: '0.95 1 215px', minWidth: 205, justifyContent: 'space-between' }}
      >
        <div className="pl-inst-section-title">
          <span>Vista Previa AWG</span>
          <span className="mono" style={{ color: fg.enabled ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
            {fg.enabled ? 'ACTIVO' : 'STANDBY'}
          </span>
        </div>

        <div
          style={{
            background: 'var(--screen-bg)',
            border: '1px solid var(--border-hairline)',
            borderRadius: 'var(--radius-sm)',
            padding: 6,
          }}
        >
          <svg width="100%" height="68" viewBox="0 0 188 68" preserveAspectRatio="none">
            <line
              x1="0"
              y1="34"
              x2="188"
              y2="34"
              stroke="#1F1F1F"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <path
              d={previewPath}
              fill="none"
              stroke={fg.enabled ? '#FFFFFF' : '#525252'}
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 10,
              color: '#A19F9A',
              marginTop: 2,
            }}
          >
            <span>{formatEngineering(fg.frequency, 'Hz', 1)}</span>
            <span>{(fg.amplitude * 2).toFixed(1)} Vpp</span>
            <span>DC {fg.offset >= 0 ? `+${fg.offset.toFixed(1)}` : fg.offset.toFixed(1)}V</span>
          </div>
        </div>

        <button
          type="button"
          className={`pl-power-switch ${fg.enabled ? 'is-on' : ''}`}
          style={{ height: 30 }}
          onClick={() => updateFuncGen({ enabled: !fg.enabled })}
          aria-pressed={fg.enabled}
        >
          <Power size={13} />
          <span>{fg.enabled ? 'SALIDA AWG ON' : 'SALIDA AWG OFF'}</span>
        </button>

        {/* Direct Draggable / Click-to-Place AWG OUT & GND Probes */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className={`pl-probe-btn ${activeProbeTarget === 'awg-out' ? 'is-picking' : ''}`}
              style={{ flex: 1, justifyContent: 'space-between', minWidth: 0, padding: '0 6px' }}
              onClick={() =>
                startPlacingProbe(activeProbeTarget === 'awg-out' ? null : 'awg-out')
              }
              title="Conectar punta de señal AWG OUT a cualquier hoyo de la protoboard"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                <span className="pl-probe-dot" style={{ background: '#FFFFFF', border: '1px solid #888888' }} />
                <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 10.5 }}>
                  OUT: {fgProbes.outHole ?? 'Libre'}
                </span>
              </span>
              <Crosshair size={10} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            </button>
            {fgProbes.outHole && (
              <button
                type="button"
                className="pl-btn pl-btn-ghost pl-btn-icon"
                style={{ width: 20, height: 26 }}
                onClick={() => setProbeHole('awg-out', null)}
                title="Desconectar punta AWG OUT"
              >
                <X size={10} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className={`pl-probe-btn ${activeProbeTarget === 'awg-gnd' ? 'is-picking' : ''}`}
              style={{ flex: 1, justifyContent: 'space-between', minWidth: 0, padding: '0 6px' }}
              onClick={() =>
                startPlacingProbe(activeProbeTarget === 'awg-gnd' ? null : 'awg-gnd')
              }
              title="Conectar punta de referencia AWG GND"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                <span className="pl-probe-dot" style={{ background: '#64748B' }} />
                <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 10.5 }}>
                  GND: {fgProbes.gndHole ?? 'Auto'}
                </span>
              </span>
              <Crosshair size={10} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            </button>
            {fgProbes.gndHole && (
              <button
                type="button"
                className="pl-btn pl-btn-ghost pl-btn-icon"
                style={{ width: 20, height: 26 }}
                onClick={() => setProbeHole('awg-gnd', null)}
                title="Desconectar punta AWG GND"
              >
                <X size={10} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Waveform & Frequency */}
      <div className="pl-inst-col" style={{ flex: '1.2 1 255px', minWidth: 240 }}>
        <div className="pl-inst-section-title">
          <span>Forma de Onda y Frecuencia</span>
        </div>

        <div className="pl-seg-group" role="radiogroup" aria-label="Forma de onda">
          {WAVEFORMS.map((wf) => (
            <button
              key={wf.id}
              type="button"
              role="radio"
              aria-checked={fg.waveform === wf.id}
              className={`pl-seg-btn ${fg.waveform === wf.id ? 'is-active' : ''}`}
              onClick={() => updateFuncGen({ waveform: wf.id })}
              title={wf.label}
            >
              <svg width="16" height="14" viewBox="0 0 20 18" fill="none">
                <path
                  d={wf.path}
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{wf.label}</span>
            </button>
          ))}
        </div>

        <div className="pl-ctrl-row">
          <span>Frecuencia (1 Hz – 50 kHz)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input
              type="number"
              className="pl-num-input"
              style={{ width: 78, height: 24, fontSize: 11.5 }}
              min={1}
              max={50000}
              step="any"
              value={Number(fg.frequency.toFixed(1))}
              onChange={(e) => {
                const f = Number(e.target.value);
                if (Number.isFinite(f)) {
                  updateFuncGen({ frequency: Math.max(1, Math.min(50000, f)) });
                }
              }}
            />
            <span className="mono">Hz</span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={sliderPos}
          onChange={(e) => {
            const exp = LOG_MIN + (Number(e.target.value) / 1000) * (LOG_MAX - LOG_MIN);
            const val = Number(Math.pow(10, exp).toPrecision(2));
            updateFuncGen({ frequency: Math.max(1, Math.min(50000, val)) });
          }}
          aria-label="Frecuencia en escala logarítmica"
        />

        <div className="pl-preset-chips">
          {FREQ_PRESETS.map((f) => (
            <button
              key={f}
              type="button"
              className={`pl-chip ${Math.abs(fg.frequency - f) < 0.5 ? 'is-active' : ''}`}
              onClick={() => updateFuncGen({ frequency: f })}
            >
              {formatEngineering(f, 'Hz', 0)}
            </button>
          ))}
        </div>
      </div>

      {/* Amplitude, Offset & Duty Cycle */}
      <div className="pl-inst-col" style={{ flex: '0.95 1 215px', minWidth: 205 }}>
        <div className="pl-inst-section-title">
          <span>Amplitud, Offset y Ciclo</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="pl-ctrl-row">
            <span>Amplitud pico</span>
            <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {fg.amplitude.toFixed(1)} V ({(fg.amplitude * 2).toFixed(1)} Vpp)
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={12}
            step={0.1}
            value={fg.amplitude}
            onChange={(e) => updateFuncGen({ amplitude: Number(e.target.value) })}
            aria-label="Amplitud pico"
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="pl-ctrl-row">
            <span>Offset DC</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                {fg.offset >= 0 ? `+${fg.offset.toFixed(1)}` : fg.offset.toFixed(1)} V
              </span>
              {fg.offset !== 0 && (
                <button
                  type="button"
                  className="pl-chip"
                  onClick={() => updateFuncGen({ offset: 0 })}
                >
                  0V
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.1}
            value={fg.offset}
            onChange={(e) => updateFuncGen({ offset: Number(e.target.value) })}
            aria-label="Offset DC"
          />
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            opacity: fg.waveform === 'square' ? 1 : 0.45,
          }}
        >
          <div className="pl-ctrl-row">
            <span>Ciclo útil (Cuadrada)</span>
            <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {Math.round(fg.dutyCycle * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={95}
            step={1}
            disabled={fg.waveform !== 'square'}
            value={Math.round(fg.dutyCycle * 100)}
            onChange={(e) => updateFuncGen({ dutyCycle: Number(e.target.value) / 100 })}
            aria-label="Ciclo útil"
          />
        </div>
      </div>
    </div>
  );
};
