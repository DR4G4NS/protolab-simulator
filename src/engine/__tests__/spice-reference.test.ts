import { describe, expect, it } from 'bun:test';
import { getPresetById } from '../../data/presets';
import { createDefaultInstruments } from '../../store/useSimulatorStore';
import type { InstrumentConfig } from '../../types/circuit';
import { measureFrequencyResponse } from '../frequencyResponse';
import { CircuitSimulator } from '../simulationRunner';

// Reference measurements generated with ngspice 47.
const REFERENCE = {
  dividerV: 2.5,
  zenerV: 5.23353,
  rc10msV: 3.17106,
  rl10msV: 3.15188,
  rc159GainDb: -3.00607,
  rc159PhaseDeg: -44.9721,
  rectFilteredMaxV: 5.29617,
  rectFilteredVpp: 1.39329,
  rectFilteredMeanV: 4.59623,
  rectUnfilteredVpp: 5.32490,
};

function example(id: string) {
  const preset = getPresetById(id)!;
  const instruments = createDefaultInstruments();
  for (const key of Object.keys(preset.instruments) as Array<keyof InstrumentConfig>) {
    Object.assign(instruments[key], preset.instruments[key]);
  }
  return { ...preset, instruments };
}

function simulate(id: string, dt: number, steps: number) {
  const { circuit, instruments, probes } = example(id);
  const sim = new CircuitSimulator();
  let latest = sim.step(circuit, instruments, probes, dt);
  for (let i = 1; i < steps; i++) latest = sim.step(circuit, instruments, probes, dt);
  expect(latest.converged).toBe(true);
  return latest;
}

function within(value: number | null, reference: number, tolerance: number) {
  expect(value).not.toBeNull();
  expect(Math.abs(value! - reference)).toBeLessThanOrEqual(tolerance);
}

describe('ngspice 47 references', () => {
  it('matches the DC divider and the parallel Zener regulator', () => {
    within(simulate('voltage-divider', 0.016, 1).multimeterReading.value, REFERENCE.dividerV, 0.005);
    within(simulate('zener-regulator', 0.016, 1).multimeterReading.value, REFERENCE.zenerV, 0.12);
  });

  it('matches the RC and RL voltage 10 ms after the fifth rising edge', () => {
    within(simulate('rc-step', 0.001, 410).nodeVoltages['c24-e'], REFERENCE.rc10msV, 0.025);
    within(simulate('rl-step', 0.001, 410).nodeVoltages['c24-e'], REFERENCE.rl10msV, 0.025);
  });

  it('matches RC gain and phase at 159 Hz', () => {
    const { circuit, instruments, probes } = example('rc-lowpass');
    const [point] = measureFrequencyResponse(circuit, instruments, probes, [159]);
    within(point.gainDb, REFERENCE.rc159GainDb, 0.1);
    within(point.phaseDeg, REFERENCE.rc159PhaseDeg, 0.8);
  });

  it('matches the measured rectifier voltages and ripple with and without a capacitor', () => {
    const filtered = simulate('half-wave-rectifier', 0.001, 550).scopeBuffer.stats.ch2;
    const unfiltered = simulate('rectifier-no-filter', 0.001, 550).scopeBuffer.stats.ch2;
    within(filtered.vmax, REFERENCE.rectFilteredMaxV, 0.045);
    within(filtered.vpp, REFERENCE.rectFilteredVpp, 0.035);
    within(filtered.vavg, REFERENCE.rectFilteredMeanV, 0.05);
    within(unfiltered.vpp, REFERENCE.rectUnfilteredVpp, 0.045);
  });
});
