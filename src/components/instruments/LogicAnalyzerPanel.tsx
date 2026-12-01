import React, { useEffect, useRef } from 'react';
import { Crosshair, Pause, Play, X } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { telemetryBus } from '../../store/telemetryBus';
import { ActiveProbeTarget, LogicBuffer, LogicState } from '../../types/circuit';
import { formatEngineering } from '../../data/componentCatalog';
import { getPresetById } from '../../data/presets';
import { LOGIC_CHANNEL_COLORS } from '../../data/instrumentColors';
import './instruments.css';

const CHANNEL_META: {
  idx: 0 | 1 | 2 | 3;
  name: string;
  target: Exclude<ActiveProbeTarget, null>;
  color: string;
}[] = [
  { idx: 0, name: 'D0', target: 'logic-0', color: LOGIC_CHANNEL_COLORS[0] },
  { idx: 1, name: 'D1', target: 'logic-1', color: LOGIC_CHANNEL_COLORS[1] },
  { idx: 2, name: 'D2', target: 'logic-2', color: LOGIC_CHANNEL_COLORS[2] },
  { idx: 3, name: 'D3', target: 'logic-3', color: LOGIC_CHANNEL_COLORS[3] },
];

const COUNTER_CHANNELS = getPresetById('counter-74hc74')?.probes.logicAnalyzer.channels;
const COUNTER_LABELS = ['Reloj', 'Q0 · bit bajo', 'Q1 · bit alto', 'Reset /CLR'];

function stateText(s: LogicState): string {
  if (s === 'H') return 'HIGH 1';
  if (s === 'L') return 'LOW 0';
  return 'Hi-Z';
}

const LOGIC_DISPLAY_POINTS = 160;

function drawLogicFrame(
  canvas: HTMLCanvasElement,
  container: HTMLDivElement,
  buffer: LogicBuffer,
): void {
  const rect = container.getBoundingClientRect();
  const width = Math.max(120, Math.floor(rect.width));
  const height = Math.max(118, Math.floor(rect.height));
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

  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, width, height);

  const laneH = height / 4;

  // Vertical timing grid (#141414)
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 1;
  const vDivs = 10;
  for (let i = 1; i < vDivs; i++) {
    const x = Math.round((i / vDivs) * width) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  CHANNEL_META.forEach((ch, idx) => {
    const top = idx * laneH;
    const highY = top + laneH * 0.24;
    const midY = top + laneH * 0.5;
    const lowY = top + laneH * 0.78;

    if (idx > 0) {
      ctx.strokeStyle = '#1F1F1F';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(top) + 0.5);
      ctx.lineTo(width, Math.round(top) + 0.5);
      ctx.stroke();
    }

    ctx.fillStyle = ch.color;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(ch.name, 7, top + 5);

    const samples = buffer.channels[idx] ?? [];
    const currentState = buffer.states[idx];

    if (buffer.status === 'undersampled') return;
    if (samples.length < 2 || currentState === 'Z') {
      ctx.save();
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 2;
      if (currentState === 'Z') {
        ctx.setLineDash([4, 4]);
        ctx.globalAlpha = 0.45;
      }
      const y = currentState === 'H' ? highY : currentState === 'L' ? lowY : midY;
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.strokeStyle = ch.color;
    ctx.lineWidth = 1.75;

    const maxPts = Math.min(samples.length, LOGIC_DISPLAY_POINTS);
    const start = samples.length - maxPts;
    const leftPad = 28;
    const plotW = width - leftPad;

    ctx.beginPath();
    let prevY = midY;
    for (let i = 0; i < maxPts; i++) {
      const val = samples[start + i];
      const x = leftPad + (i / Math.max(1, maxPts - 1)) * plotW;
      const y = val > 0.5 ? highY : val < -0.5 ? midY : lowY;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        if (y !== prevY) ctx.lineTo(x, prevY);
        ctx.lineTo(x, y);
      }
      prevY = y;
    }
    ctx.stroke();
    ctx.restore();
  });

  ctx.restore();
}

export const LogicAnalyzerPanel: React.FC = () => {
  const config = useSimulatorStore((s) => s.instruments.logicAnalyzer);
  const counterActive = useSimulatorStore((s) => s.activePresetId === 'counter-74hc74' ||
    s.activeChallengeId === 'challenge-binary-counter');
  const probes = useSimulatorStore((s) => s.probes.logicAnalyzer.channels);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);

  const updateLogicAnalyzer = useSimulatorStore((s) => s.updateLogicAnalyzer);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);
  const setProbeHole = useSimulatorStore((s) => s.setProbeHole);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const captureInfoRef = useRef<HTMLSpanElement>(null);
  const pillRefs = useRef<(HTMLSpanElement | null)[]>([null, null, null, null]);
  const enabledRef = useRef<boolean>(config.enabled);
  enabledRef.current = config.enabled;

  // 60fps imperative canvas + logic state pills driven directly by telemetryBus (0 React re-renders)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId = 0;
    let dirty = true;

    const syncPills = (states: [LogicState, LogicState, LogicState, LogicState]) => {
      for (let i = 0; i < 4; i++) {
        const el = pillRefs.current[i];
        if (!el) continue;
        const st = states[i];
        const nextText = stateText(st);
        if (el.textContent !== nextText) {
          el.textContent = nextText;
          el.className = `pl-logic-pill state-${st}`;
        }
      }
    };

    const paintNow = () => {
      const buf = telemetryBus.getResult().logicBuffer;
      drawLogicFrame(canvas, container, buf);
      syncPills(buf.states);
      const points = Math.min(buf.channels[0].length, LOGIC_DISPLAY_POINTS);
      const captureInfo = buf.status === 'undersampled' ? 'Muestreo insuficiente para dibujar las transiciones.' :
        points >= 2 ? `${formatEngineering((points - 1) * buf.sampleDt / 10, 's', 1)}/div · ${points} muestras` :
          'Sin captura';
      if (captureInfoRef.current && captureInfoRef.current.textContent !== captureInfo) {
        captureInfoRef.current.textContent = captureInfo;
      }
    };

    const scheduleFrame = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (dirty) {
          dirty = false;
          paintNow();
        }
      });
    };

    paintNow();

    const unsubscribe = telemetryBus.subscribe(() => {
      if (!enabledRef.current) {
        syncPills(telemetryBus.getResult().logicBuffer.states);
        return;
      }
      dirty = true;
      scheduleFrame();
    });

    const ro = new ResizeObserver(() => {
      dirty = true;
      scheduleFrame();
    });
    ro.observe(container);

    return () => {
      unsubscribe();
      ro.disconnect();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [config.enabled]);

  return (
    <div className="pl-scope-layout pl-logic-layout">
      {/* Left Channel Probes & Imperative State Pills */}
      <div className="pl-logic-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className={`pl-btn mono ${config.enabled ? 'is-active' : ''}`}
            style={{ flex: 1, height: 26, fontSize: 11 }}
            onClick={() => updateLogicAnalyzer({ enabled: !config.enabled })}
          >
            {config.enabled ? <Pause size={12} /> : <Play size={12} />}
            <span>{config.enabled ? 'CAPTURANDO' : 'PAUSADO'}</span>
          </button>

          <select
            className="pl-mini-select"
            value={config.thresholdVoltage}
            onChange={(e) => updateLogicAnalyzer({ thresholdVoltage: Number(e.target.value) })}
            title="Umbral de tensión lógica"
            aria-label="Umbral lógico"
          >
            <option value={2.5}>5V CMOS (2.5V)</option>
            <option value={1.65}>3.3V CMOS (1.65V)</option>
            <option value={1.4}>TTL (1.4V)</option>
          </select>
        </div>

        <div className="pl-ctrl-row">
          <label htmlFor="pl-logic-sample-rate">Muestreo</label>
          <select id="pl-logic-sample-rate" className="pl-mini-select" value={config.sampleRate}
            onChange={(e) => updateLogicAnalyzer({ sampleRate: Number(e.target.value) })}>
            {[1000, 5000, 10000, 50000].map((rate) => (
              <option key={rate} value={rate}>{rate / 1000} kSa/s</option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, justifyContent: 'space-around' }}>
          {CHANNEL_META.map((ch) => {
            const hole = probes[ch.idx];
            const isPicking = activeProbeTarget === ch.target;
            const signalLabel = counterActive && hole === COUNTER_CHANNELS?.[ch.idx] ?
              COUNTER_LABELS[ch.idx] : undefined;
            return (
              <div key={ch.name} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <button
                  type="button"
                  className={`pl-probe-btn ${isPicking ? 'is-picking' : ''}`}
                  style={{ flex: 1, height: 26, justifyContent: 'space-between', fontSize: 11 }}
                  onClick={() => startPlacingProbe(isPicking ? null : ch.target)}
                  title={`Colocar sonda lógica ${ch.name}`}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span className="pl-probe-dot" style={{ background: ch.color }} />
                    <strong className="mono">{ch.name}</strong>
                    <span className="mono" title={hole ?? undefined}
                      style={{ color: 'var(--text-secondary)', fontSize: 10.5 }}>
                      {signalLabel ?? hole ?? '—'}
                    </span>
                  </span>
                  <Crosshair size={11} style={{ color: 'var(--accent-primary)' }} />
                </button>

                <span
                  ref={(el) => {
                    pillRefs.current[ch.idx] = el;
                  }}
                  className="pl-logic-pill state-Z"
                >
                  Hi-Z
                </span>

                {hole && (
                  <button
                    type="button"
                    className="pl-btn pl-btn-ghost pl-btn-icon"
                    style={{ width: 22, height: 26 }}
                    onClick={() => setProbeHole(ch.target, null)}
                    title={`Desconectar ${ch.name}`}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Scrolling Digital Timing Canvas */}
      <div className="pl-scope-screen-col">
        <div className="pl-scope-canvas-wrap" ref={containerRef}>
          <canvas
            ref={canvasRef}
            className="pl-scope-canvas"
            aria-label="Trazas digitales de 4 canales D0 a D3"
          />
        </div>
        <div className="pl-scope-measurements">
          <span className="pl-logic-capture-info" ref={captureInfoRef}>Sin captura</span>
          {counterActive && <span className="pl-logic-capture-info">SW1 en A para contar · SW1 en B para reiniciar</span>}
        </div>
      </div>
    </div>
  );
};
