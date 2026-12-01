import type { CircuitData, InstrumentConfig, ProbePlacement } from '../types/circuit';
import { CircuitSimulator } from './simulationRunner';

export interface FrequencyPoint {
  frequency: number;
  gainDb: number | null;
  phaseDeg: number | null;
}

function fundamental(samples: Float64Array, sampleDt: number, frequency: number) {
  const points = Math.min(samples.length, Math.round(1 / (sampleDt * frequency)));
  let real = 0;
  let imaginary = 0;
  for (let i = 0; i < points; i++) {
    const phase = 2 * Math.PI * i * frequency * sampleDt;
    const voltage = samples[samples.length - points + i];
    real += voltage * Math.cos(phase);
    imaginary -= voltage * Math.sin(phase);
  }
  return { amplitude: 2 * Math.hypot(real, imaginary) / points, phase: Math.atan2(imaginary, real) };
}

export function measureFrequencyResponse(
  circuit: CircuitData,
  instruments: InstrumentConfig,
  probes: ProbePlacement,
  frequencies: number[],
): FrequencyPoint[] {
  return frequencies.map((frequency) => {
    const unavailable: FrequencyPoint = { frequency, gainDb: null, phaseDeg: null };
    const sim = new CircuitSimulator();
    const config: InstrumentConfig = {
      ...instruments,
      funcGen: { ...instruments.funcGen, waveform: 'sine', frequency },
      oscilloscope: { ...instruments.oscilloscope, running: true, timeDiv: 0.1 / frequency },
      logicAnalyzer: { ...instruments.logicAnalyzer, enabled: false },
    };
    const dt = 1 / (8 * frequency);
    let previous: { gainDb: number; phaseDeg: number } | null = null;
    for (let period = 0; period < 24; period++) {
      let result = sim.step(circuit, config, probes, dt);
      let stable = result.converged && !result.hasDamagedParts;
      for (let step = 1; step < 8; step++) {
        result = sim.step(circuit, config, probes, dt);
        stable &&= result.converged && !result.hasDamagedParts;
      }
      if (period < 5 || !stable) continue;
      const capture = result.scopeBuffer;
      if (capture.status.ch1 !== 'ready' || capture.status.ch2 !== 'ready') return unavailable;
      const input = fundamental(capture.ch1F64!, capture.sampleDt, frequency);
      const output = fundamental(capture.ch2F64!, capture.sampleDt, frequency);
      if (input.amplitude < 0.001 || output.amplitude < 0.0001) return unavailable;
      const gainDb = 20 * Math.log10(output.amplitude / input.amplitude);
      const phaseDeg = ((output.phase - input.phase) * 180 / Math.PI + 540) % 360 - 180;
      const phaseDifference = previous ? Math.abs((phaseDeg - previous.phaseDeg + 540) % 360 - 180) : Infinity;
      if (previous && Math.abs(previous.gainDb - gainDb) < 0.1 && phaseDifference < 1) {
        return { frequency, gainDb, phaseDeg };
      }
      previous = { gainDb, phaseDeg };
    }
    return unavailable;
  });
}
