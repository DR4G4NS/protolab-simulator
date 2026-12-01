import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Crosshair, Pause, Play, Sparkles } from 'lucide-react';
import { createEmptySimulationResult, useSimulatorStore } from '../../store/useSimulatorStore';
import { telemetryBus, TelemetrySnapshot } from '../../store/telemetryBus';
import { formatEngineering } from '../../data/componentCatalog';
import { SCOPE_CHANNEL_COLORS } from '../../data/instrumentColors';
import { ChannelStats, OscilloscopeConfig, ScopeBuffer, ScopeChannelStatus } from '../../types/circuit';
import { FrequencyResponsePanel } from './FrequencyResponsePanel';
import './instruments.css';

const TIME_DIV_OPTIONS = [
  { value: 0.0001, label: '100 µs/div' },
  { value: 0.00025, label: '250 µs/div' },
  { value: 0.0005, label: '500 µs/div' },
  { value: 0.001, label: '1 ms/div' },
  { value: 0.002, label: '2 ms/div' },
  { value: 0.005, label: '5 ms/div' },
  { value: 0.01, label: '10 ms/div' },
  { value: 0.02, label: '20 ms/div' },
  { value: 0.05, label: '50 ms/div' },
  { value: 0.1, label: '100 ms/div' },
  { value: 0.25, label: '250 ms/div' },
  { value: 0.5, label: '500 ms/div' },
];

const V_DIV_OPTIONS = [0.1, 0.2, 0.5, 1, 2, 5, 10];

function formatFreq(freq: number | null): string {
  if (freq === null || !Number.isFinite(freq) || freq <= 0) return '—';
  return formatEngineering(freq, 'Hz', 1);
}

function formatDuty(duty: number | null): string {
  if (duty === null || !Number.isFinite(duty)) return '—';
  return `${Math.max(0, Math.min(100, duty)).toFixed(0)}%`;
}

function formatStatsLine(label: string, s: ChannelStats, status: ScopeChannelStatus): string {
  switch (status) {
    case 'missing-probe': return `${label} · Sin punta`;
    case 'missing-reference': return `${label} · Conecta la punta GND`;
    case 'acquiring': return `${label} · Adquiriendo señal…`;
    case 'undersampled': return `${label} · Muestreo insuficiente. Reduce la base de tiempo o la velocidad de simulación.`;
  }
  return `${label}  Vpp ${s.vpp.toFixed(2)}V · Vrms ${s.vrms.toFixed(2)}V · Max ${s.vmax.toFixed(2)}V · Min ${s.vmin.toFixed(2)}V · f ${formatFreq(s.freq)} · Duty ${formatDuty(s.duty)}`;
}

interface FrozenSnapshot {
  ch1: Float64Array;
  ch2: Float64Array;
  sampleDt: number;
  triggerIndex: number;
  triggered: boolean;
  stats: { ch1: ChannelStats; ch2: ChannelStats };
  status: ScopeBuffer['status'];
}

const grids = new WeakMap<HTMLCanvasElement, {grid: HTMLCanvasElement; theme?: string}>();
function drawScopeFrame(
  canvas: HTMLCanvasElement,
  rect: {width: number; height: number},
  scope: OscilloscopeConfig,
  ch1: ArrayLike<number>,
  ch2: ArrayLike<number>,
  sampleDtRaw: number,
  bufTriggerIndex: number,
  triggered: boolean,
): void {

  const width = Math.max(120, Math.floor(rect.width));
  const height = Math.max(100, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const targetW = Math.floor(width * dpr);
  const targetH = Math.floor(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  const cols = 10;
  const rows = 8;
  const stepX = width / cols;
  const stepY = height / rows;
  const midX = width / 2;
  const midY = height / 2;

  const theme = document.documentElement.dataset.theme;
  let cached = grids.get(canvas);
  if (!cached || cached.grid.width !== targetW || cached.grid.height !== targetH || cached.theme !== theme) {
    const grid = document.createElement('canvas');
    grid.width = targetW;
    grid.height = targetH;
    const ctx = grid.getContext('2d')!;
    ctx.scale(dpr, dpr);
    // Recessed #050505 display background
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, width, height);

    // Precision #141414 graticule
    ctx.lineWidth = 1;
    for (let i = 1; i < cols; i++) {
      const x = Math.round(i * stepX) + 0.5;
      ctx.strokeStyle = i === cols / 2 ? '#262626' : '#141414';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let j = 1; j < rows; j++) {
      const y = Math.round(j * stepY) + 0.5;
      ctx.strokeStyle = j === rows / 2 ? '#262626' : '#141414';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Fine center-axis ticks
    ctx.strokeStyle = '#333333';
    for (let t = 0; t <= cols * 5; t++) {
      const x = (t / (cols * 5)) * width;
      ctx.beginPath();
      ctx.moveTo(x, midY - 2.5);
      ctx.lineTo(x, midY + 2.5);
      ctx.stroke();
    }
    for (let t = 0; t <= rows * 5; t++) {
      const y = (t / (rows * 5)) * height;
      ctx.beginPath();
      ctx.moveTo(midX - 2.5, y);
      ctx.lineTo(midX + 2.5, y);
      ctx.stroke();
    }

    cached = {grid, theme};
    grids.set(canvas, cached);
  }
  ctx.drawImage(cached.grid, 0, 0, width, height);
  const totalWindowSec = scope.timeDiv * cols;
  const sampleDt = sampleDtRaw > 0 ? sampleDtRaw : 0.0001;
  const samplesInWindow = Math.max(20, Math.round(totalWindowSec / sampleDt));

  const trigIdx = bufTriggerIndex;

  const drawTrace = (
    samples: ArrayLike<number>,
    vDiv: number,
    offsetDiv: number,
    color: string,
    chLabel: string,
  ) => {
    if (samples.length < 2) return;
    const gndY = midY - offsetDiv * stepY;
    const tagX = chLabel === '1' ? 0 : 22;

    // Left-edge ground reference marker
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tagX, gndY - 6);
    ctx.lineTo(tagX + 14, gndY - 6);
    ctx.lineTo(tagX + 20, gndY);
    ctx.lineTo(tagX + 14, gndY + 6);
    ctx.lineTo(tagX, gndY + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#070A0F';
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(chLabel, tagX + 4, gndY + 0.5);

    const available = samples.length;
    if (available < 2) return;

    const startIdx = Math.max(0, Math.min(trigIdx, Math.max(0, available - 2)));
    const count = Math.min(samplesInWindow, available - startIdx);
    if (count < 2) return;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const invDenom = width / Math.max(1, samplesInWindow - 1);
    const scaleY = stepY / vDiv;

    ctx.beginPath();
    if (invDenom < 1) {
      for (let i = 0; i < count;) {
        const x = Math.floor(i * invDenom);
        let min = Infinity, max = -Infinity;
        do {
          const value = samples[startIdx + i++];
          min = Math.min(min, value);
          max = Math.max(max, value);
        } while (i < count && Math.floor(i * invDenom) === x);
        ctx.moveTo(x, gndY - min * scaleY);
        ctx.lineTo(x, gndY - max * scaleY + 0.1);
      }
    } else for (let i = 0; i < count; i++) {
      const x = i * invDenom;
      const y = gndY - samples[startIdx + i] * scaleY;
      const clampedY = y < -40 ? -40 : y > height + 40 ? height + 40 : y;
      if (i === 0) ctx.moveTo(x, clampedY);
      else ctx.lineTo(x, clampedY);
    }
    ctx.stroke();
    ctx.restore();
  };

  if (scope.ch1Enabled) {
    drawTrace(ch1, scope.ch1VDiv, scope.ch1Offset, SCOPE_CHANNEL_COLORS.ch1, '1');
  }
  if (scope.ch2Enabled) {
    drawTrace(ch2, scope.ch2VDiv, scope.ch2Offset, SCOPE_CHANNEL_COLORS.ch2, '2');
  }

  // Trigger line + right-edge arrow
  const trigVDiv = scope.triggerChannel === 1 ? scope.ch1VDiv : scope.ch2VDiv;
  const trigOffset = scope.triggerChannel === 1 ? scope.ch1Offset : scope.ch2Offset;
  const trigColor = scope.triggerChannel === 1 ? SCOPE_CHANNEL_COLORS.ch1 : SCOPE_CHANNEL_COLORS.ch2;
  const trigY = Math.max(
    8,
    Math.min(height - 8, midY - trigOffset * stepY - (scope.triggerLevel / trigVDiv) * stepY),
  );

  ctx.save();
  ctx.strokeStyle = trigColor;
  ctx.globalAlpha = 0.28;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(22, trigY);
  ctx.lineTo(width - 14, trigY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = trigColor;
  ctx.beginPath();
  ctx.moveTo(width, trigY - 5);
  ctx.lineTo(width - 9, trigY);
  ctx.lineTo(width, trigY + 5);
  ctx.closePath();
  ctx.fill();

  // Top-left HUD overlay badge
  ctx.fillStyle = '#0A0A0A';
  ctx.strokeStyle = '#2E2E2E';
  ctx.lineWidth = 1;
  ctx.fillRect(6, 6, 182, 18);
  ctx.strokeRect(6.5, 6.5, 181, 17);
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = scope.running ? '#FFFFFF' : '#FFB4AB';
  ctx.textBaseline = 'middle';
  ctx.fillText(scope.running ? (triggered ? 'Disparado' : 'Esperando') : 'Congelado', 11, 15);
  ctx.fillStyle = '#B5B5B5';
  ctx.fillText(`${formatEngineering(sampleDt * samplesInWindow / cols, 's', 0)}/div`, 95, 15);

  ctx.restore();
}

export const OscilloscopePanel: React.FC = () => {
  const [cursors, setCursors] = useState(false);
  const [positions, setPositions] = useState([0.25, 0.75]);
  const [voltagePositions, setVoltagePositions] = useState([0.35, 0.65]);
  const [channelOverride, setChannelOverride] = useState<1 | 2>();
  const epoch = useSimulatorStore(s => s.simEpoch);
  const cursorReadout = useRef<HTMLSpanElement>(null);
  const theme = useSimulatorStore(s => s.theme);
  const [showResponse, setShowResponse] = useState(false);
  const scope = useSimulatorStore((s) => s.instruments.oscilloscope);
  const probes = useSimulatorStore((s) => s.probes.oscilloscope);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);

  const updateOscilloscope = useSimulatorStore((s) => s.updateOscilloscope);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const ch1StatsRef = useRef<HTMLSpanElement>(null);
  const ch2StatsRef = useRef<HTMLSpanElement>(null);

  const scopeConfigRef = useRef<OscilloscopeConfig>(scope);
  scopeConfigRef.current = scope;

  const cursorChannel = channelOverride ?? (scope.ch1Enabled && !scope.ch2Enabled ? 1 :
    scope.ch2Enabled && !scope.ch1Enabled ? 2 : scope.triggerChannel);
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (!canvas) return;
      const grid = grids.get(canvas)?.grid;
      if (grid) { grid.width = 0; grid.height = 0; grids.delete(canvas); }
      canvas.width = 0;
      canvas.height = 0;
    };
  }, []);
  const lastEpoch = useRef(epoch);
  const frozenRef = useRef<FrozenSnapshot | null>(null);

  // Capture frozen copy when user toggles STOP
  useEffect(() => {
    if (!scope.running && epoch !== lastEpoch.current) {
      const empty = createEmptySimulationResult().scopeBuffer;
      frozenRef.current = { ...empty, ch1: new Float64Array(), ch2: new Float64Array(),
        status: { ch1: 'acquiring', ch2: 'acquiring' } };
    } else if (!scope.running) {
      const snap = telemetryBus.getSnapshot();
      frozenRef.current = {
        ch1: new Float64Array(snap.scopeCh1),
        ch2: new Float64Array(snap.scopeCh2),
        sampleDt: snap.result.scopeBuffer.sampleDt,
        triggerIndex: snap.result.scopeBuffer.triggerIndex,
        triggered: snap.result.scopeBuffer.triggered,
        stats: snap.result.scopeBuffer.stats,
        status: snap.result.scopeBuffer.status,
      };
    } else {
      frozenRef.current = null;
    }
    lastEpoch.current = epoch;
  }, [scope.running, epoch]);

  // 60fps imperative canvas + measurement bar driven purely by telemetryBus (0 React re-renders)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || showResponse) return;

    let rafId = 0;
    let rect = container.getBoundingClientRect();
    let dirty = true;
    let lastStatsPaint = 0;

    const paintNow = (snap: TelemetrySnapshot, forceStats = false) => {
      const cfg = scopeConfigRef.current;
      const frozen = !cfg.running ? frozenRef.current : null;

      const ch1 = frozen ? frozen.ch1 : snap.scopeCh1;
      const ch2 = frozen ? frozen.ch2 : snap.scopeCh2;
      const sampleDt = frozen ? frozen.sampleDt : snap.result.scopeBuffer.sampleDt;
      const trigIdx = frozen ? frozen.triggerIndex : snap.result.scopeBuffer.triggerIndex;
      const triggered = frozen ? frozen.triggered : snap.result.scopeBuffer.triggered;
      const stats = frozen ? frozen.stats : snap.result.scopeBuffer.stats;
      const status = frozen ? frozen.status : snap.result.scopeBuffer.status;

      if (cursors && cursorReadout.current) {
        const span = Math.max(20, Math.round(cfg.timeDiv * 10 / sampleDt)) - 1;
        const times = positions.map(f => Math.round(f * span));
        const dt = (times[1] - times[0]) * sampleDt;
        const scale = cursorChannel === 1 ? cfg.ch1VDiv : cfg.ch2VDiv;
        const offset = cursorChannel === 1 ? cfg.ch1Offset : cfg.ch2Offset;
        const [v1, v2] = voltagePositions.map(y => ((0.5 - y) * 8 - offset) * scale);
        cursorReadout.current.textContent = `Δt ${formatEngineering(dt, 's', 2)} · 1/Δt ${dt ? formatFreq(1/Math.abs(dt)) : '—'} · CH${cursorChannel} V1 ${v1.toFixed(2)} V · V2 ${v2.toFixed(2)} V · ΔV ${(v2 - v1).toFixed(2)} V`;
      }
      drawScopeFrame(canvas, rect, cfg, ch1, ch2, sampleDt, trigIdx, triggered);

      const now = performance.now();
      if (forceStats || now - lastStatsPaint >= 100) {
        lastStatsPaint = now;
        if (ch1StatsRef.current) {
          ch1StatsRef.current.textContent = formatStatsLine('CH1', stats.ch1, status.ch1);
        }
        if (ch2StatsRef.current) {
          ch2StatsRef.current.textContent = formatStatsLine('CH2', stats.ch2, status.ch2);
        }
      }
    };

    const scheduleFrame = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (dirty) {
          dirty = false;
          paintNow(telemetryBus.getSnapshot());
        }
      });
    };

    // Immediate paint on mount / config change
    paintNow(telemetryBus.getSnapshot(), true);

    const unsubscribe = telemetryBus.subscribe(() => {
      if (!scopeConfigRef.current.running) return;
      dirty = true;
      scheduleFrame();
    });

    const ro = new ResizeObserver(([entry]) => {
      rect = entry.contentRect;
      dirty = true;
      scheduleFrame();
    });
    ro.observe(container);

    return () => {
      unsubscribe();
      ro.disconnect();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [scope, showResponse, theme, cursors, positions, voltagePositions, cursorChannel, epoch]);

  const handleAutoScale = () => {
    const stats =
      !scope.running && frozenRef.current
        ? frozenRef.current.stats
        : telemetryBus.getResult().scopeBuffer.stats;
    const s1 = stats.ch1;
    const s2 = stats.ch2;
    const pickVDiv = (s: ChannelStats) => {
      const peak = Math.max(Math.abs(s.vmax), Math.abs(s.vmin), s.vpp / 2, 0.2);
      const target = peak / 2.6;
      return V_DIV_OPTIONS.find((v) => v >= target) ?? 10;
    };
    const nextCh1VDiv = pickVDiv(s1);
    const nextCh2VDiv = pickVDiv(s2);
    const activeStats = scope.triggerChannel === 1 ? s1 : s2;
    const midLevel = Number(((activeStats.vmax + activeStats.vmin) / 2).toFixed(2));
    let nextTimeDiv = scope.timeDiv;
    if (activeStats.freq && activeStats.freq > 0) {
      const targetWindow = 3 / activeStats.freq;
      const targetDiv = targetWindow / 10;
      nextTimeDiv =
        TIME_DIV_OPTIONS.find((o) => o.value >= targetDiv)?.value ??
        TIME_DIV_OPTIONS[TIME_DIV_OPTIONS.length - 1].value;
    }
    updateOscilloscope({
      ch1VDiv: nextCh1VDiv,
      ch2VDiv: nextCh2VDiv,
      triggerLevel: Math.max(-12, Math.min(12, midLevel)),
      timeDiv: nextTimeDiv,
      ch1Offset: 0,
      ch2Offset: 0,
    });
  };

  return (
    <div className="pl-scope-layout">
      {/* Screen + Imperative Live Measurement Strip */}
      {showResponse && <FrequencyResponsePanel />}
      <div className="pl-scope-screen-col" hidden={showResponse}>
        <div className="pl-scope-canvas-wrap" ref={containerRef}>
          <canvas
            ref={canvasRef}
            className="pl-scope-canvas"
            aria-label="Pantalla del osciloscopio digital de dos canales"
          />
          {cursors && positions.map((position, i) => <button key={i} type="button"
            className="pl-scope-cursor" style={{left: (position * 100) + '%'}}
            aria-label={`Cursor T${i + 1}`}
            onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = containerRef.current!.getBoundingClientRect();
              const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setPositions(prev => prev.map((old,j) => j === i ? f : old));
            }}>T{i + 1}</button>)}
          {cursors && voltagePositions.map((position, i) => <button key={i} type="button"
            className="pl-voltage-cursor" style={{top: position * 100 + '%'}}
            aria-label={`Cursor V${i + 1}`}
            onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = containerRef.current!.getBoundingClientRect();
              const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
              setVoltagePositions(prev => prev.map((old, j) => j === i ? y : old));
            }}>V{i + 1}</button>)}
        </div>

        <div className="pl-scope-measurements">
          {cursors && <span ref={cursorReadout}/>}
          {scope.ch1Enabled && (
            <span ref={ch1StatsRef} style={{ color: SCOPE_CHANNEL_COLORS.ch1 }}>
              CH1 · Adquiriendo señal…
            </span>
          )}
          {scope.ch2Enabled && (
            <span ref={ch2StatsRef} style={{ color: SCOPE_CHANNEL_COLORS.ch2 }}>
              CH2 · Adquiriendo señal…
            </span>
          )}
        </div>
      </div>

      {/* Right Control Console */}
      <div className="pl-scope-controls">
        <div style={{ display: 'flex', gap: 5 }}>
          <button
            type="button"
            className="pl-btn mono"
            style={{
              flex: 1,
              height: 26,
              fontSize: 11,
              ...(scope.running
                ? {
                    background: 'var(--primary)',
                    borderColor: 'var(--primary)',
                    color: 'var(--on-primary)',
                  }
                : {
                    background: 'var(--error-container)',
                    borderColor: 'var(--error)',
                    color: 'var(--on-error-container)',
                  }),
            }}
            onClick={() => updateOscilloscope({ running: !scope.running })}
          >
            {scope.running ? <Pause size={12} /> : <Play size={12} />}
            <span>{scope.running ? 'Congelar' : 'Reanudar captura'}</span>
          </button>
          <button
            type="button"
            className="pl-btn"
            style={{ height: 27, fontSize: 11 }}
            onClick={handleAutoScale}
            title="Auto-escalar ejes y disparo"
          >
            <Sparkles size={12} />
            <span>Auto</span>
          </button>
        </div>
        <button type="button" className="pl-btn" aria-pressed={cursors}
          onClick={() => setCursors(v => !v)}>Cursores</button>
        {cursors && <label className="pl-ctrl-row">Canal de cursores
          <select className="pl-mini-select" value={cursorChannel} onChange={e => setChannelOverride(Number(e.target.value) as 1 | 2)}>
            <option value={1}>CH1</option><option value={2}>CH2</option>
          </select>
        </label>}
        <button type="button" className="pl-btn" aria-pressed={showResponse}
          onClick={() => setShowResponse((visible) => !visible)}>
          {showResponse ? 'Volver a la señal' : 'Barrido de frecuencia'}
        </button>

        <div className="pl-ctrl-row">
          <span>Base de tiempo</span>
          <select
            className="pl-mini-select"
            value={scope.timeDiv}
            onChange={(e) => updateOscilloscope({ timeDiv: Number(e.target.value) })}
            aria-label="Tiempo por división"
          >
            {TIME_DIV_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        {/* CH1 */}
        <div className="pl-scope-ch-block">
          <div className="pl-ctrl-row">
            <button
              type="button"
              className="mono"
              onClick={() => updateOscilloscope({ ch1Enabled: !scope.ch1Enabled })}
              style={{
                fontWeight: 700,
                fontSize: 11,
                color: scope.ch1Enabled ? 'var(--text-strong)' : 'var(--text-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span
                className="pl-probe-dot"
                style={{ background: scope.ch1Enabled ? 'var(--text-strong)' : '#444748' }}
              />
              CH1 {scope.ch1Enabled ? 'ON' : 'OFF'}
            </button>
            <select
              className="pl-mini-select"
              value={scope.ch1VDiv}
              onChange={(e) => updateOscilloscope({ ch1VDiv: Number(e.target.value) })}
              aria-label="CH1 Voltios por división"
            >
              {V_DIV_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v} V/div
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === 'scope-ch1' ? 'is-picking' : ''}`}
            style={{ height: 24, fontSize: 10.5, justifyContent: 'space-between' }}
            onClick={() =>
              startPlacingProbe(activeProbeTarget === 'scope-ch1' ? null : 'scope-ch1')
            }
          >
            <span className="mono">Punta: {probes.ch1Hole ?? 'Sin conectar'}</span>
            <Crosshair size={11} />
          </button>
        </div>

        {/* CH2 */}
        <div className="pl-scope-ch-block">
          <div className="pl-ctrl-row">
            <button
              type="button"
              className="mono"
              onClick={() => updateOscilloscope({ ch2Enabled: !scope.ch2Enabled })}
              style={{
                fontWeight: 700,
                fontSize: 11,
                color: scope.ch2Enabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span
                className="pl-probe-dot"
                style={{ background: scope.ch2Enabled ? '#06B6D4' : '#475569' }}
              />
              CH2 {scope.ch2Enabled ? 'ON' : 'OFF'}
            </button>
            <select
              className="pl-mini-select"
              value={scope.ch2VDiv}
              onChange={(e) => updateOscilloscope({ ch2VDiv: Number(e.target.value) })}
              aria-label="CH2 Voltios por división"
            >
              {V_DIV_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v} V/div
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={`pl-probe-btn ${activeProbeTarget === 'scope-ch2' ? 'is-picking' : ''}`}
            style={{ height: 24, fontSize: 10.5, justifyContent: 'space-between' }}
            onClick={() =>
              startPlacingProbe(activeProbeTarget === 'scope-ch2' ? null : 'scope-ch2')
            }
          >
            <span className="mono">Punta: {probes.ch2Hole ?? 'Sin conectar'}</span>
            <Crosshair size={11} />
          </button>
        </div>

        {/* GND Reference Probe */}
        <button
          type="button"
          className={`pl-probe-btn ${activeProbeTarget === 'scope-gnd' ? 'is-picking' : ''}`}
          style={{ height: 24, fontSize: 10.5, justifyContent: 'space-between' }}
          onClick={() =>
            startPlacingProbe(activeProbeTarget === 'scope-gnd' ? null : 'scope-gnd')
          }
          title="Referencia de tierra (GND) del osciloscopio"
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span className="pl-probe-dot" style={{ background: '#64748B' }} />
            <span className="mono">GND: {probes.gndHole ?? 'Auto (0V)'}</span>
          </span>
          <Crosshair size={11} />
        </button>

        {/* Trigger */}
        <div className="pl-scope-ch-block">
          <div className="pl-ctrl-row">
            <span>Disparo</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`pl-chip ${scope.triggerChannel === 1 ? 'is-active' : ''}`}
                onClick={() => updateOscilloscope({ triggerChannel: 1 })}
              >
                CH1
              </button>
              <button
                type="button"
                className={`pl-chip ${scope.triggerChannel === 2 ? 'is-active' : ''}`}
                onClick={() => updateOscilloscope({ triggerChannel: 2 })}
              >
                CH2
              </button>
              <button
                type="button"
                className="pl-chip is-active"
                onClick={() =>
                  updateOscilloscope({
                    triggerEdge: scope.triggerEdge === 'rising' ? 'falling' : 'rising',
                  })
                }
                title={scope.triggerEdge === 'rising' ? 'Flanco de subida' : 'Flanco de bajada'}
              >
                {scope.triggerEdge === 'rising' ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
              </button>
            </div>
          </div>

          <div className="pl-ctrl-row">
            <span>Nivel</span>
            <span className="mono" style={{ color: 'var(--text-primary)' }}>
              {scope.triggerLevel.toFixed(2)} V
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.1}
            value={scope.triggerLevel}
            onChange={(e) => updateOscilloscope({ triggerLevel: Number(e.target.value) })}
            aria-label="Nivel de disparo"
          />
        </div>
      </div>
    </div>
  );
};
