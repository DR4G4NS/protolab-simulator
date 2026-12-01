import { platformBridge } from '../../platform/nativeBridge';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Play, Square } from 'lucide-react';
import type { FrequencyPoint } from '../../engine/frequencyResponse';
import { useSimulatorStore } from '../../store/useSimulatorStore';

const FREQUENCIES = Array.from({ length: 25 }, (_, index) => 10 * 250 ** (index / 24));
const FREQUENCY_TICKS = [10, 25, 100, 250, 1000, 2500];

function ResponseChart({ points, mode }: { points: FrequencyPoint[]; mode: 'gainDb' | 'phaseDeg' }) {
  const width = 424;
  const height = 148;
  const left = 44;
  const right = 13;
  const top = 12;
  const bottom = 24;
  const values = points.flatMap((point) => point[mode] === null ? [] : [point[mode]]);
  const minimum = mode === 'phaseDeg' ? -180 : Math.min(-18, Math.floor(Math.min(...values, 0) / 6) * 6);
  const maximum = mode === 'phaseDeg' ? 180 : Math.max(6, Math.ceil(Math.max(...values, 0) / 6) * 6);
  const x = (frequency: number) => left + Math.log(frequency / 10) / Math.log(250) * (width - left - right);
  const y = (value: number) => top + (maximum - value) / (maximum - minimum) * (height - top - bottom);
  const toPath = points.reduce((path, point, index) => {
    const value = point[mode];
    if (value === null) return path;
    const starts = index === 0 || points[index - 1][mode] === null;
    const wraps = mode === 'phaseDeg' && Math.abs(value - (points[index - 1]?.[mode] ?? value)) > 180;
    return `${path}${starts || wraps ? 'M' : 'L'}${x(point.frequency)},${y(value)} `;
  }, '');
  const tickStep = mode === 'phaseDeg' ? 90 : Math.ceil((maximum - minimum) / 36) * 6;
  const firstTick = Math.ceil(minimum / tickStep);
  const yTicks = Array.from(
    { length: Math.floor(maximum / tickStep) - firstTick + 1 },
    (_, index) => (firstTick + index) * tickStep,
  );

  return (
    <svg className="pl-response-chart" viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={mode === 'gainDb' ? 'Ganancia en decibelios por frecuencia' : 'Desfase en grados por frecuencia'}>
      {FREQUENCY_TICKS.map((frequency) => (
        <g key={frequency}>
          <line x1={x(frequency)} x2={x(frequency)} y1={top} y2={height - bottom} />
          <text x={x(frequency)} y={height - 7} textAnchor="middle">{frequency}</text>
        </g>
      ))}
      {yTicks.map((value) => (
        <g key={value}>
          <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
          <text x={left - 6} y={y(value) + 3} textAnchor="end">{Math.round(value)}</text>
        </g>
      ))}
      <path d={toPath} stroke={mode === 'gainDb' ? '#FACC15' : '#67E8F9'} fill="none" strokeWidth="2" />
      {points.filter((point) => point[mode] !== null).map((point) => (
        <circle key={point.frequency} cx={x(point.frequency)} cy={y(point[mode]!)} r="1.6"
          fill={mode === 'gainDb' ? '#FACC15' : '#67E8F9'}>
          <title>{Math.round(point.frequency)} Hz · {point[mode]!.toFixed(2)} {mode === 'gainDb' ? 'dB' : '°'}</title>
        </circle>
      ))}
    </svg>
  );
}

export const FrequencyResponsePanel: React.FC = () => {
  const workerRef = useRef<Worker | null>(null);
  const [points, setPoints] = useState<FrequencyPoint[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => () => workerRef.current?.terminate(), []);

  const run = () => {
    const { circuit, instruments, probes } = useSimulatorStore.getState();
    if (!instruments.funcGen.enabled || !probes.oscilloscope.ch1Hole ||
      !probes.oscilloscope.ch2Hole || !probes.oscilloscope.gndHole) {
      setMessage('Activa el generador y conecta entrada a CH1, salida a CH2 y referencia a GND.');
      return;
    }
    setPoints([]);
    setMessage('');
    setBusy(true);
    const finish = (result: FrequencyPoint[] = [], error = '') => {
      workerRef.current?.terminate();
      workerRef.current = null;
      setBusy(false);
      setPoints(result);
      setMessage(error);
    };
    try {
      const worker = new Worker(new URL('./frequencyResponseWorker.js', window.location.href), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<{ points?: FrequencyPoint[]; error?: string }>) => {
        finish(event.data.points, event.data.error);
      };
      worker.onerror = () => finish([], 'El navegador no pudo iniciar el barrido.');
      worker.postMessage([circuit, instruments, probes, FREQUENCIES]);
    } catch {
      finish([], 'El navegador no pudo iniciar el barrido.');
    }
  };

  const cancel = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setBusy(false);
    setMessage('Barrido cancelado.');
  };

  const exportCsv = () => {
    const rows = points.map((point) => [point.frequency, point.gainDb ?? '', point.phaseDeg ?? ''].join(','));
    void platformBridge.saveFile({filename: 'protolab-bode.csv', mimeType: 'text/csv',
      content: ['frecuencia_Hz,ganancia_dB,fase_grados', ...rows].join('\n')}).catch(error => setMessage(String(error)));
  };

  const validCount = points.filter((point) => point.gainDb !== null).length;
  return (
    <div className="pl-response-panel">
      <div className="pl-response-heading">
        <strong>Respuesta en frecuencia</strong>
        <span>10 Hz–2.5 kHz · CH2 / CH1</span>
        <button type="button" className="pl-btn" onClick={busy ? cancel : run}>
          {busy ? <Square size={12} /> : <Play size={12} />}
          {busy ? 'Cancelar barrido' : 'Ejecutar barrido'}
        </button>
        {validCount > 0 && <button type="button" className="pl-btn" onClick={exportCsv}>
          <Download size={12} /> CSV
        </button>}
      </div>
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">Calculando respuesta…</p>}
      {points.length > 0 && (
        <>
          <p role="status">{validCount} de {points.length} frecuencias válidas.
            {validCount < points.length && ' Los puntos sin medición quedan en blanco.'}</p>
          {validCount > 0 && <div className="pl-response-plots">
            <div><span>Ganancia (dB) · Frecuencia (Hz)</span><ResponseChart points={points} mode="gainDb" /></div>
            <div><span>Fase (°) · Frecuencia (Hz)</span><ResponseChart points={points} mode="phaseDeg" /></div>
          </div>}
        </>
      )}
    </div>
  );
};
