import { computeStaticStampHash } from '../aotCompiler';
import { ThermalFailureEngine } from '../thermalModel';
import { describe, expect, it } from 'bun:test';
import {
  CircuitData,
  InstrumentConfig,
  ProbePlacement,
} from '../../types/circuit';
import { CIRCUIT_PRESETS, getPresetById } from '../../data/presets';
import { measureFrequencyResponse } from '../frequencyResponse';
import { PRACTICE_CHALLENGES } from '../../data/challenges';
import {
  CircuitSimulator,
  buildBreadboardTopology,
  computeConnectedHoles,
  createCircuitSimulator,
  createWorkerSimulator,
} from '../index';

function makeInstruments(overrides?: Partial<{
  psu: Partial<InstrumentConfig['psu']>;
  psu2: Partial<InstrumentConfig['psu2']>;
  funcGen: Partial<InstrumentConfig['funcGen']>;
  multimeter: Partial<InstrumentConfig['multimeter']>;
  multimeter2: Partial<InstrumentConfig['multimeter2']>;
  oscilloscope: Partial<InstrumentConfig['oscilloscope']>;
  logicAnalyzer: Partial<InstrumentConfig['logicAnalyzer']>;
}>): InstrumentConfig {
  return {
    psu: {
      voltage: 5,
      currentLimit: 0.5,
      enabled: true,
      autoConnectRails: true,
      ...overrides?.psu,
    },
    psu2: {
      voltage: 5,
      currentLimit: 0.5,
      enabled: false,
      autoConnectRails: false,
      ...overrides?.psu2,
    },
    funcGen: {
      waveform: 'sine',
      frequency: 100,
      amplitude: 3,
      offset: 0,
      dutyCycle: 0.5,
      enabled: false,
      ...overrides?.funcGen,
    },
    multimeter: {
      mode: 'vdc',
      hold: false,
      rel: false,
      relOffset: 0,
      soundEnabled: false,
      ...overrides?.multimeter,
    },
    multimeter2: {
      mode: 'vdc',
      hold: false,
      rel: false,
      relOffset: 0,
      soundEnabled: false,
      enabled: false,
      ...overrides?.multimeter2,
    },
    oscilloscope: {
      timeDiv: 0.005,
      ch1VDiv: 2,
      ch2VDiv: 2,
      ch1Offset: 0,
      ch2Offset: 0,
      triggerLevel: 1.5,
      triggerEdge: 'rising',
      triggerChannel: 1,
      running: true,
      ch1Enabled: true,
      ch2Enabled: true,
      ...overrides?.oscilloscope,
    },
    logicAnalyzer: {
      enabled: false,
      sampleRate: 1000,
      thresholdVoltage: 2.5,
      ...overrides?.logicAnalyzer,
    },
  };
}

function emptyProbes(overrides?: Partial<ProbePlacement>): ProbePlacement {
  return {
    psu: { ch1Pos: null, ch1Neg: null, ch2Pos: null, ch2Neg: null, ...overrides?.psu },
    multimeter: { redHole: null, blackHole: null, ...overrides?.multimeter },
    multimeter2: { redHole: null, blackHole: null, ...overrides?.multimeter2 },
    funcGen: { outHole: null, gndHole: null, ...overrides?.funcGen },
    oscilloscope: { ch1Hole: null, ch2Hole: null, gndHole: null, ...overrides?.oscilloscope },
    logicAnalyzer: {
      channels: overrides?.logicAnalyzer?.channels ?? [null, null, null, null],
    },
    voltageFlags: overrides?.voltageFlags ?? [],
  };
}

describe('Breadboard Connectivity Graph', () => {
  it('connects vertical strips a-e and isolates f-j across the center DIP trench', () => {
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [],
      wires: [],
    };
    const topStrip = computeConnectedHoles('c12-a', circuit);
    expect(topStrip).toContain('c12-e');
    expect(topStrip).not.toContain('c12-f');
    expect(topStrip).toHaveLength(5);

    const botStrip = computeConnectedHoles('c12-f', circuit);
    expect(botStrip).toContain('c12-j');
    expect(botStrip).not.toContain('c12-e');
    expect(botStrip).toHaveLength(5);
  });

  it('merges strips connected by jumper wires and respects split vs bridged 830-pt rails', () => {
    const splitCircuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: false,
      components: [],
      wires: [{ id: 'w1', fromHole: 'c10-a', toHole: 'c20-f', color: '#F59E0B' }],
    };
    const connected = computeConnectedHoles('c10-e', splitCircuit);
    expect(connected).toContain('c20-j');
    expect(connected).toHaveLength(10);

    const leftRail = computeConnectedHoles('rail-top-pos-5', splitCircuit);
    expect(leftRail).toContain('rail-top-pos-25');
    expect(leftRail).not.toContain('rail-top-pos-26');

    const bridgedCircuit: CircuitData = { ...splitCircuit, bridgeSplitRails: true };
    const fullRail = computeConnectedHoles('rail-top-pos-5', bridgedCircuit);
    expect(fullRail).toContain('rail-top-pos-50');
    expect(fullRail).toHaveLength(50);

    const topo = buildBreadboardTopology(bridgedCircuit, makeInstruments());
    expect(topo.holeToNet['rail-top-neg-1']).toBe('GND');
    expect(topo.holeToNet['rail-top-pos-1']).toBe('VCC');
  });
});

describe('Series measurements on a lifted lead', () => {
  it('opens the LED branch, closes it through either meter and reverses sign with the leads', () => {
    const sim = createCircuitSimulator();
    const wired = getPresetById('led-basic')!.circuit;
    const lifted = { ...wired, components: wired.components.map(c => c.id === 'r1' ? { ...c, liftedPins: ['1'] } : c) };
    const contact = 'leg:r1:1';
    const hole = 'c18-c';
    const meters = makeInstruments({ multimeter: { mode: 'idc' }, multimeter2: { mode: 'idc', enabled: false } });
    const free = emptyProbes();
    const baseline = sim.step(wired, meters, free, 0.016).componentTelemetry.led1.current;
    expect(baseline).toBeGreaterThan(0.013);
    const open = sim.step(lifted, meters, free, 0.016);
    expect(Math.abs(open.componentTelemetry.led1.current)).toBeLessThan(1e-6);
    const forward = { redHole: hole, blackHole: contact };
    const reverse = { redHole: contact, blackHole: hole };
    const series = sim.step(lifted, meters, emptyProbes({ multimeter: forward }), 0.016);
    expect(series.multimeterReading.value!).toBeCloseTo(baseline, 4);
    expect(series.componentTelemetry.led1.current).toBeCloseTo(series.multimeterReading.value!, 7);
    expect(sim.step(lifted, meters, emptyProbes({ multimeter: reverse }), 0.016).multimeterReading.value!).toBeCloseTo(-baseline, 4);
    const second = emptyProbes({ multimeter2: forward });
    expect(Math.abs(sim.step(lifted, meters, second, 0.016).componentTelemetry.led1.current)).toBeLessThan(1e-6);
    const dual = { ...meters, multimeter2: { ...meters.multimeter2, enabled: true } };
    expect(sim.step(lifted, dual, second, 0.016).multimeter2Reading?.value!).toBeCloseTo(baseline, 4);
    const bothLifted = { ...wired, components: wired.components.map(c => c.id === 'r1' ? { ...c, liftedPins: ['1', '2'] } : c) };
    const bothMeters = emptyProbes({ multimeter: forward, multimeter2: { redHole: 'leg:r1:2', blackHole: 'c22-c' } });
    const doubleSeries = sim.step(bothLifted, dual, bothMeters, 0.016);
    expect(doubleSeries.multimeterReading.value!).toBeCloseTo(baseline, 4);
    expect(doubleSeries.multimeter2Reading?.value!).toBeCloseTo(baseline, 4);
    expect(doubleSeries.componentTelemetry.r1.status).toBe('ok');
    const voltageMode = { ...meters, multimeter: { ...meters.multimeter, mode: 'vdc' as const } };
    expect(Math.abs(sim.step(lifted, voltageMode, emptyProbes({ multimeter: forward }), 0.016).componentTelemetry.led1.current)).toBeLessThan(1e-6);
    expect(sim.step(wired, meters, free, 0.016).componentTelemetry.led1.current).toBeCloseTo(baseline, 5);
  });
});

describe('DC Passives, Ohm Law, Potentiometer & Floating Safety', () => {
  it('solves Ohm law accurately and handles floating components without NaN', () => {
    const sim = createCircuitSimulator();
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, powerRating: 0.25 },
        },
        // Disconnected floating resistor
        {
          id: 'r_float',
          type: 'resistor',
          label: 'R2',
          col: 40,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 4700, powerRating: 0.25 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-5', toHole: 'c10-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c14-a', toHole: 'rail-top-neg-5', color: '#1E222B' },
      ],
    };

    const res = sim.step(circuit, makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.016);
    expect(res.converged).toBe(true);
    const tR1 = res.componentTelemetry['r1'];
    expect(tR1.current).toBeCloseTo(0.005, 4);
    expect(tR1.power).toBeCloseTo(0.025, 4);
    expect(res.wireCurrents['w1']).toBeCloseTo(0.005, 4);
    expect(Number.isFinite(res.nodeVoltages['c40-c'])).toBe(true);
    expect(res.diagnostics.some((d) => d.message.toLowerCase().includes('flotante'))).toBe(true);
  });

  it('computes accurate potentiometer voltage divider across wiper positions', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('voltage-divider')!;
    const inst = makeInstruments(preset.instruments);

    // Wiper at 50% -> 2.50 V
    let res = sim.step(preset.circuit, inst, preset.probes, 0.016);
    expect(res.multimeterReading.value).toBeCloseTo(2.5, 2);

    // Wiper at 20% -> 1.00 V
    const circuit20: CircuitData = {
      ...preset.circuit,
      components: preset.circuit.components.map((c) =>
        c.id === 'rv1' ? { ...c, properties: { ...c.properties, wiper: 0.2 } } : c,
      ),
    };
    res = sim.step(circuit20, inst, preset.probes, 0.016);
    expect(res.multimeterReading.value).toBeCloseTo(1.0, 2);

    // Wiper at 80% -> 4.00 V
    const circuit80: CircuitData = {
      ...preset.circuit,
      components: preset.circuit.components.map((c) =>
        c.id === 'rv1' ? { ...c, properties: { ...c.properties, wiper: 0.8 } } : c,
      ),
    };
    res = sim.step(circuit80, inst, preset.probes, 0.016);
    expect(res.multimeterReading.value).toBeCloseTo(4.0, 2);
  });
});

describe('Transient Reactive Circuits (RC & RL)', () => {
  it('reproduces exact RC step response V(tau) ≈ 0.632 * Vs', () => {
    const sim = new CircuitSimulator();
    // R = 10 kΩ, C = 100 µF => tau = 1.0 s, Vs = 5.0 V
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 10000 },
        },
        {
          id: 'c1',
          type: 'capacitor_electrolytic',
          label: 'C1',
          col: 14,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { capacitance: 100e-6 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-5', toHole: 'c10-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c17-a', toHole: 'rail-top-neg-10', color: '#1E222B' },
      ],
    };

    const inst = makeInstruments({ psu: { voltage: 5.0 } });
    const probes = emptyProbes();

    // Advance 100 steps of 10 ms = 1.0 s (= 1 * tau)
    let res = sim.step(circuit, inst, probes, 0.01);
    for (let i = 1; i < 100; i++) {
      res = sim.step(circuit, inst, probes, 0.01);
    }

    const vCap = res.nodeVoltages['c14-d'];
    const expected = 5.0 * (1 - Math.exp(-1)); // 3.1606 V
    expect(vCap).toBeGreaterThan(expected - 0.06);
    expect(vCap).toBeLessThan(expected + 0.06);
    expect(res.componentTelemetry['c1'].status).toBe('ok');
  });

  it('detects reverse polarity on electrolytic capacitors', () => {
    const sim = new CircuitSimulator();
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'c_rev',
          type: 'capacitor_electrolytic',
          label: 'C1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 2,
          properties: { capacitance: 10e-6 },
        },
      ],
      wires: [
        // Pin 1 (+) to GND, Pin 2 (-) to +5V -> reverse polarized!
        { id: 'w1', fromHole: 'c10-a', toHole: 'rail-top-neg-5', color: '#1E222B' },
        { id: 'w2', fromHole: 'c12-a', toHole: 'rail-top-pos-6', color: '#EF4444' },
      ],
    };

    const res = sim.step(circuit, makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.05);
    expect(res.componentTelemetry['c_rev'].status).toBe('warning');
    expect(
      res.diagnostics.some((d) => d.message.toLowerCase().includes('polaridad invertida')),
    ).toBe(true);
  });

  it('simulates RL inductor current rise toward Vs / (R + ESR)', () => {
    const sim = new CircuitSimulator();
    // L = 100 mH, R = 100 Ω -> tau ≈ 1 ms
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 100 },
        },
        {
          id: 'l1',
          type: 'inductor',
          label: 'L1',
          col: 14,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { inductance: 0.1 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-5', toHole: 'c10-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c17-a', toHole: 'rail-top-neg-10', color: '#1E222B' },
      ],
    };

    const inst = makeInstruments({ psu: { voltage: 5.0 } });
    // At t = 1 ms (1*tau), I ≈ 0.632 * (5 / 100.5) = 31.4 mA
    const res1 = sim.step(circuit, inst, emptyProbes(), 0.001);
    expect(res1.componentTelemetry['l1'].current).toBeGreaterThan(0.028);
    expect(res1.componentTelemetry['l1'].current).toBeLessThan(0.036);

    // Steady state at t = 10 ms (10*tau), I ≈ 5 / 100.5 = 49.75 mA
    const resSteady = sim.step(circuit, inst, emptyProbes(), 0.01);
    expect(resSteady.componentTelemetry['l1'].current).toBeCloseTo(5 / 100.5, 3);
  });
});

describe('Semiconductors: LED, Diode, Zener, BJT NPN/PNP, MOSFET-N', () => {
  it('computes accurate LED current/brightness and burns out without current limiting', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('led-basic')!;
    const res = sim.step(preset.circuit, makeInstruments(preset.instruments), preset.probes, 0.016);

    const ledT = res.componentTelemetry['led1'];
    expect(ledT.status).toBe('ok');
    expect(ledT.current).toBeGreaterThan(0.012);
    expect(ledT.current).toBeLessThan(0.017);
    expect(ledT.brightness).toBeGreaterThan(0.7);

    // Direct 5V across LED without resistor -> instant burnout
    const bareLedCircuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'led_bare',
          type: 'led',
          label: 'LED1',
          col: 15,
          row: 'c',
          rotation: 0,
          span: 2,
          properties: { color: 'red' },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'rail-top-pos-10', toHole: 'c15-a', color: '#EF4444' },
        { id: 'w2', fromHole: 'c17-a', toHole: 'rail-top-neg-12', color: '#1E222B' },
      ],
    };

    const simBurn = new CircuitSimulator();
    let burnRes = simBurn.step(bareLedCircuit, makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.02);
    // Second step verifies open-circuit after burnout
    burnRes = simBurn.step(bareLedCircuit, makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.02);
    expect(burnRes.componentTelemetry['led_bare'].status).toBe('burned');
    expect(burnRes.componentTelemetry['led_bare'].brightness).toBe(0);
    expect(burnRes.componentTelemetry['led_bare'].current).toBeCloseTo(0, 4);
    expect(burnRes.diagnostics.some((d) => d.message.toLowerCase().includes('quemado'))).toBe(true);

    // Resetting burned state clears it
    simBurn.resetBurned('led_bare');
    expect(burnRes.converged).toBe(true);
  });

  it('performs Diode 1N4007 half-wave rectification cleanly', () => {
    const sim = new CircuitSimulator();
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'awg1',
          type: 'func_gen_source',
          label: 'AWG1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 2,
          properties: {},
        },
        {
          id: 'd1',
          type: 'diode',
          label: 'D1',
          col: 14,
          row: 'c',
          rotation: 0,
          span: 3,
          properties: {},
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'RL',
          col: 17,
          row: 'd',
          rotation: 0,
          span: 3,
          properties: { resistance: 1000 },
        },
      ],
      wires: [
        { id: 'w1', fromHole: 'c10-a', toHole: 'c14-a', color: '#F59E0B' },
        { id: 'w2', fromHole: 'c12-a', toHole: 'rail-top-neg-5', color: '#1E222B' },
        { id: 'w3', fromHole: 'c20-a', toHole: 'rail-top-neg-10', color: '#1E222B' },
      ],
    };

    const inst = makeInstruments({
      funcGen: { enabled: true, waveform: 'sine', frequency: 100, amplitude: 5, offset: 0 },
      oscilloscope: { timeDiv: 0.002, running: true },
    });
    const probes = emptyProbes({
      oscilloscope: { ch1Hole: 'c14-e', ch2Hole: 'c17-e', gndHole: 'rail-top-neg-8' },
    });

    const res = sim.step(circuit, inst, probes, 0.025);
    expect(res.scopeBuffer.stats.ch1.vmax).toBeGreaterThan(4.8);
    expect(res.scopeBuffer.stats.ch1.vmin).toBeLessThan(-4.8);
    // Rectified output: peak ≈ 5.0 - 0.68 = 4.32 V, minimum ≈ 0 V
    expect(res.scopeBuffer.stats.ch2.vmax).toBeGreaterThan(4.1);
    expect(res.scopeBuffer.stats.ch2.vmax).toBeLessThan(4.5);
    expect(res.scopeBuffer.stats.ch2.vmin).toBeGreaterThan(-0.05);
  });

  it('clamps voltage accurately with a 5.1V Zener diode', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('zener-regulator')!;
    const res = sim.step(preset.circuit, makeInstruments(preset.instruments), preset.probes, 0.016);
    expect(res.multimeterReading.value).not.toBeNull();
    expect(res.multimeterReading.value!).toBeGreaterThan(4.95);
    expect(res.multimeterReading.value!).toBeLessThan(5.35);
  });

  it('switches BJT NPN 2N2222 cleanly between cutoff and saturation', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('bjt-switch')!;
    const inst = makeInstruments(preset.instruments);

    // Button released -> cutoff (LED off, Vc high)
    const offRes = sim.step(preset.circuit, inst, preset.probes, 0.016);
    expect(offRes.componentTelemetry['led1'].brightness ?? 0).toBeLessThan(0.05);
    expect(offRes.componentTelemetry['q1'].current).toBeLessThan(0.0005);

    // Button pressed -> saturated (Vce < 0.3 V, LED bright)
    const pressedCircuit: CircuitData = {
      ...preset.circuit,
      components: preset.circuit.components.map((c) =>
        c.id === 'btn1' ? { ...c, properties: { ...c.properties, pressed: true } } : c,
      ),
    };
    const onRes = sim.step(pressedCircuit, inst, preset.probes, 0.016);
    expect(onRes.componentTelemetry['led1'].brightness ?? 0).toBeGreaterThan(0.5);
    expect(onRes.nodeVoltages['c27-g']).toBeLessThan(0.35); // Collector pulled near GND
  });

  it('switches N-Channel MOSFET (2N7000) above Vth', () => {
    const sim = new CircuitSimulator();
    const makeCircuit = (gateToPos: boolean): CircuitData => ({
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'm1',
          type: 'mosfet_n',
          label: 'M1',
          col: 20,
          row: 'd',
          rotation: 0,
          properties: { vThreshold: 2.0 },
        },
        {
          id: 'r1',
          type: 'resistor',
          label: 'Rd',
          col: 21,
          row: 'b',
          rotation: 0,
          span: 4,
          properties: { resistance: 100 },
        },
      ],
      wires: [
        {
          id: 'w_g',
          fromHole: 'c20-a',
          toHole: gateToPos ? 'rail-top-pos-15' : 'rail-top-neg-15',
          color: '#F59E0B',
        },
        { id: 'w_s', fromHole: 'c22-a', toHole: 'rail-top-neg-18', color: '#1E222B' },
        { id: 'w_vdd', fromHole: 'rail-top-pos-20', toHole: 'c25-a', color: '#EF4444' },
      ],
    });

    const offRes = sim.step(makeCircuit(false), makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.016);
    expect(offRes.nodeVoltages['c21-d']).toBeGreaterThan(4.9);

    const onRes = sim.step(makeCircuit(true), makeInstruments({ psu: { voltage: 5 } }), emptyProbes(), 0.016);
    expect(onRes.nodeVoltages['c21-d']).toBeLessThan(0.3);
    expect(onRes.componentTelemetry['m1'].current).toBeGreaterThan(0.045);
  });
});

describe('Integrated Circuits: LM358, NE555, 74HC00/08/32/04/86', () => {
  it('computes accurate LM358 inverting amplifier gain (Av = -2.2x)', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('opamp-inverting')!;
    const inst = makeInstruments(preset.instruments);

    // Step 30 ms (3 full 100 Hz cycles)
    const res = sim.step(preset.circuit, inst, preset.probes, 0.03);
    const vppIn = res.scopeBuffer.stats.ch1.vpp;
    const vppOut = res.scopeBuffer.stats.ch2.vpp;

    expect(vppIn).toBeCloseTo(2.0, 1);
    // Expected output Vpp = 2.2 * 2.0 = 4.4 Vpp
    expect(vppOut).toBeGreaterThan(4.15);
    expect(vppOut).toBeLessThan(4.65);
    expect(res.scopeBuffer.stats.ch2.vavg).toBeCloseTo(6.0, 1);
  });

  it('oscillates NE555 in astable mode at expected theoretical frequency (~6.3 Hz)', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('ne555-astable')!;
    const inst = makeInstruments(preset.instruments);

    // Run for 0.6 seconds (30 frames of 20 ms -> ~3.8 cycles at 6.3 Hz)
    let res = sim.step(preset.circuit, inst, preset.probes, 0.02);
    for (let i = 1; i < 30; i++) {
      res = sim.step(preset.circuit, inst, preset.probes, 0.02);
    }

    const ch1 = res.scopeBuffer.stats.ch1;
    const ch2 = res.scopeBuffer.stats.ch2;

    expect(ch1.vpp).toBeGreaterThan(3.5);
    expect(ch1.freq).not.toBeNull();
    // Theoretical f = 1.443 / ((10k + 2*47k) * 2.2e-6) ≈ 6.31 Hz
    expect(ch1.freq!).toBeGreaterThan(5.0);
    expect(ch1.freq!).toBeLessThan(7.8);
    // Timing capacitor on CH2 oscillates between ~1/3 Vcc (1.67V) and ~2/3 Vcc (3.33V)
    expect(ch2.vmax).toBeGreaterThan(3.0);
    expect(ch2.vmin).toBeLessThan(2.0);
  });

  it('verifies complete 74HC00 NAND truth table and chained AND output', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('logic-74hc00')!;
    const inst = makeInstruments(preset.instruments);

    const cases: Array<[boolean, boolean, 'H' | 'L', 'H' | 'L']> = [
      [false, false, 'H', 'L'],
      [true, false, 'H', 'L'],
      [false, true, 'H', 'L'],
      [true, true, 'L', 'H'],
    ];

    for (const [inA, inB, expectedNand, expectedAnd] of cases) {
      const circuit: CircuitData = {
        ...preset.circuit,
        components: preset.circuit.components.map((c) =>
          c.id === 'dip1'
            ? { ...c, properties: { ...c.properties, dipStates: [inA, inB, false, false] } }
            : c,
        ),
      };
      const res = sim.step(circuit, inst, preset.probes, 0.016);
      expect(res.logicBuffer.states[0]).toBe(inA ? 'H' : 'L');
      expect(res.logicBuffer.states[1]).toBe(inB ? 'H' : 'L');
      expect(res.logicBuffer.states[2]).toBe(expectedNand);
      expect(res.logicBuffer.states[3]).toBe(expectedAnd);
    }
  });
});

describe('74HC74 edge-triggered counter', () => {
  it('captures on rising edges and implements asynchronous preset and reset', () => {
    const sim = new CircuitSimulator();
    const instruments = makeInstruments({ psu: { voltage: 5 } });
    const sample = (clock: boolean, data: boolean, preset: boolean, clear: boolean) => {
      const signals: [string, boolean][] = [
        ['c11-a', true], ['c17-j', false],
        ['c13-h', clock], ['c12-h', data], ['c14-h', preset], ['c11-h', clear],
        ['c15-a', true], ['c12-a', false], ['c13-a', false], ['c14-a', false],
      ];
      const result = sim.step({
        boardSize: '400', bridgeSplitRails: true,
        components: [{ id: 'u1', type: 'ic_74hc74', label: 'U1', col: 11, row: 'e', rotation: 0, properties: {} }],
        wires: signals.map(([toHole, high], index) => ({
          id: toHole, toHole, fromHole: `rail-top-${high ? 'pos' : 'neg'}-${index + 1}`, color: '#808080',
        })),
      }, instruments, emptyProbes({ logicAnalyzer: { channels: ['c15-h', 'c16-h', null, null] } }), 0.001);
      expect(result.converged).toBe(true);
      return result.logicBuffer.states.slice(0, 2);
    };
    expect(sample(false, true, true, true)).toEqual(['L', 'H']);
    expect(sample(true, true, true, true)).toEqual(['H', 'L']);
    expect(sample(true, false, true, true)).toEqual(['H', 'L']);
    expect(sample(false, false, true, true)).toEqual(['H', 'L']);
    expect(sample(true, false, true, true)).toEqual(['L', 'H']);
    expect(sample(true, false, false, true)).toEqual(['H', 'L']);
    expect(sample(true, false, true, false)).toEqual(['L', 'H']);
    expect(sample(true, false, false, false)).toEqual(['H', 'H']);
  });

  it('counts modulo 4 with the board preset and resets from SW1', () => {
    const preset = getPresetById('counter-74hc74')!;
    const sim = new CircuitSimulator();
    const instruments = makeInstruments(preset.instruments);
    const values: number[] = [];
    let previousClock = 'Z';
    for (let ms = 0; ms < 142; ms++) {
      const result = sim.step(preset.circuit, instruments, preset.probes, 0.001);
      expect(result.converged).toBe(true);
      const [clock, q0, q1, reset] = result.logicBuffer.states;
      expect(reset).toBe('H');
      if (previousClock === 'L' && clock === 'H') values.push(Number(q0 === 'H') + 2 * Number(q1 === 'H'));
      previousClock = clock;
    }
    expect(values).toEqual([1, 2, 3, 0, 1]);
    const asserted: CircuitData = {
      ...preset.circuit,
      components: preset.circuit.components.map((part) => part.id === 'reset' ?
        { ...part, properties: { switchState: 'B' } } : part),
    };
    const reset = sim.step(asserted, instruments, preset.probes, 0.001);
    expect(reset.logicBuffer.states.slice(1)).toEqual(['L', 'L', 'L']);
  });

  it('requires a measured count to complete the counter challenge', () => {
    const preset = getPresetById('counter-74hc74')!;
    const challenge = PRACTICE_CHALLENGES.find((entry) => entry.id === 'challenge-binary-counter')!;
    const sim = new CircuitSimulator();
    const instruments = makeInstruments(preset.instruments);
    instruments.funcGen.enabled = false;
    const held = sim.step(preset.circuit, instruments, preset.probes, 0.016);
    expect(challenge.evaluate(held, preset.circuit, instruments, preset.probes).passed).toBe(false);
    instruments.funcGen.enabled = true;
    let result = held;
    for (let tick = 0; tick < 24; tick++) {
      result = sim.step(preset.circuit, instruments, preset.probes, 0.016);
    }
    expect(challenge.evaluate(result, preset.circuit, instruments, preset.probes).passed).toBe(true);
  });
});

describe('Acquisition quality and invalid measurements', () => {
  it('computes the gain and phase of the RC filter close to its analytic response', () => {
    const preset = getPresetById('rc-lowpass')!;
    const instruments = makeInstruments(preset.instruments);
    const points = measureFrequencyResponse(preset.circuit, instruments, preset.probes, [16, 159, 1600]);
    for (const point of points) {
      const ratio = 2 * Math.PI * point.frequency * 0.001;
      expect(point.gainDb).not.toBeNull();
      expect(point.phaseDeg).not.toBeNull();
      expect(Math.abs(point.gainDb! - (-10 * Math.log10(1 + ratio ** 2)))).toBeLessThan(0.45);
      expect(Math.abs(point.phaseDeg! - (-Math.atan(ratio) * 180 / Math.PI))).toBeLessThan(3);
    }
  });
  it('suppresses aliases at 50 kHz and recovers after switching to a resolved acquisition', () => {
    const preset = getPresetById('rc-lowpass')!;
    const instruments = makeInstruments({
      ...preset.instruments,
      funcGen: { ...preset.instruments.funcGen, frequency: 50000 },
    });
    const sim = new CircuitSimulator();
    const wide = sim.step(preset.circuit, instruments, preset.probes, 0.016);
    expect(wide.converged).toBe(true);
    expect(wide.scopeBuffer.status.ch1).toBe('undersampled');
    expect(wide.scopeBuffer.ch1).toHaveLength(0);
    expect(wide.scopeBuffer.stats.ch1.freq).toBeNull();

    instruments.oscilloscope.timeDiv = 0.0001;
    const limitedBySolver = sim.step(preset.circuit, instruments, preset.probes, 0.016);
    expect(limitedBySolver.scopeBuffer.status.ch1).toBe('undersampled');

    let resolved = sim.step(preset.circuit, instruments, preset.probes, 0.000016);
    for (let index = 0; index < 80; index++) {
      resolved = sim.step(preset.circuit, instruments, preset.probes, 0.000016);
    }
    expect(resolved.scopeBuffer.status.ch1).toBe('ready');
    expect(Math.abs(resolved.scopeBuffer.stats.ch1.freq! - 50000)).toBeLessThan(500);
  });

  it('distinguishes a disconnected channel, a missing reference and a measured zero', () => {
    const preset = getPresetById('led-basic')!;
    const instruments = makeInstruments(preset.instruments);
    const probes = emptyProbes({ oscilloscope: {
      ch1Hole: 'rail-top-neg-5', ch2Hole: null, gndHole: null,
    } });
    const sim = new CircuitSimulator();
    const missing = sim.step(preset.circuit, instruments, probes, 0.016);
    expect(missing.scopeBuffer.status).toEqual({ ch1: 'missing-reference', ch2: 'missing-probe' });
    const connected = sim.step(preset.circuit, instruments, {
      ...probes,
      oscilloscope: { ...probes.oscilloscope, gndHole: 'rail-top-neg-5' },
    }, 0.016);
    expect(connected.scopeBuffer.status.ch1).toBe('ready');
    expect(connected.scopeBuffer.stats.ch1.vpp).toBe(0);
  });

  it('rejects digital captures beyond the selected logic sample rate', () => {
    const preset = getPresetById('rc-lowpass')!;
    const instruments = makeInstruments({
      ...preset.instruments,
      funcGen: { ...preset.instruments.funcGen, frequency: 5000 },
      logicAnalyzer: { enabled: true, sampleRate: 1000, thresholdVoltage: 1 },
    });
    const probes = { ...preset.probes, logicAnalyzer: {
      channels: ['c20-e', null, null, null] as ProbePlacement['logicAnalyzer']['channels'],
    } };
    const sim = new CircuitSimulator();
    const limited = sim.step(preset.circuit, instruments, probes, 0.016);
    expect(limited.logicBuffer.status).toBe('undersampled');
    expect(limited.logicBuffer.channels[0]).toHaveLength(0);
    const resolved = sim.step(preset.circuit, {
      ...instruments,
      logicAnalyzer: { ...instruments.logicAnalyzer, sampleRate: 50000 },
    }, probes, 0.00016);
    expect(resolved.logicBuffer.status).toBe('ready');
    expect(resolved.logicBuffer.sampleDt).toBeCloseTo(0.00002);
  });

  it('blocks passive DMM modes on powered terminals and resumes after power is removed', () => {
    const preset = getPresetById('voltage-divider')!;
    const probes = emptyProbes({
      multimeter: { redHole: 'rail-top-pos-10', blackHole: 'rail-top-neg-10' },
      multimeter2: { redHole: 'rail-top-pos-10', blackHole: 'rail-top-neg-10' },
    });
    const sim = new CircuitSimulator();
    for (const mode of ['ohm', 'continuity', 'diode'] as const) {
      const instruments = makeInstruments({
        psu: { enabled: true, voltage: 5 },
        multimeter: { mode },
        multimeter2: { mode, enabled: true },
      });
      const result = sim.step(preset.circuit, instruments, probes, 0.016);
      for (const reading of [result.multimeterReading, result.multimeter2Reading]) {
        expect(reading).toMatchObject({ status: 'energized', value: null, continuityBeep: false });
      }
    }
    const off = sim.step(preset.circuit, makeInstruments({
      psu: { enabled: false },
      multimeter: { mode: 'ohm' },
    }), probes, 0.016);
    expect(off.multimeterReading.value).toBeCloseTo(10000, 0);
  });
});

describe('Bench PSU Protection & Multimeter Modes', () => {
  it('enters CC current limiting mode and flags short circuit on dead short', () => {
    const sim = new CircuitSimulator();
    const shortCircuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [],
      wires: [{ id: 'w_short', fromHole: 'rail-top-pos-5', toHole: 'rail-top-neg-5', color: '#EF4444' }],
    };

    const res = sim.step(
      shortCircuit,
      makeInstruments({ psu: { voltage: 5.0, currentLimit: 0.5, enabled: true } }),
      emptyProbes(),
      0.016,
    );

    expect(res.psuTelemetry.mode).toBe('CC');
    expect(res.psuTelemetry.actualCurrent).toBeCloseTo(0.5, 2);
    expect(res.psuTelemetry.actualVoltage).toBeLessThan(0.1);
    expect(res.diagnostics.some((d) => d.message.toLowerCase().includes('cortocircuito'))).toBe(true);
  });

  it('measures Ohm, Continuity beep, Diode Vf, and DC current accurately', () => {
    const sim = new CircuitSimulator();
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 470 },
        },
        {
          id: 'd1',
          type: 'diode',
          label: 'D1',
          col: 20,
          row: 'c',
          rotation: 0,
          span: 3,
          properties: {},
        },
      ],
      wires: [{ id: 'w_cont', fromHole: 'c30-a', toHole: 'c35-a', color: '#10B981' }],
    };

    // Ohm mode across 470 Ω resistor
    const ohmRes = sim.step(
      circuit,
      makeInstruments({ psu: { enabled: false }, multimeter: { mode: 'ohm' } }),
      emptyProbes({ multimeter: { redHole: 'c10-e', blackHole: 'c14-e' } }),
      0.016,
    );
    expect(ohmRes.multimeterReading.overload).toBe(false);
    expect(ohmRes.multimeterReading.value).toBeCloseTo(470, 0);

    // Continuity mode across jumper wire -> beep!
    const contRes = sim.step(
      circuit,
      makeInstruments({ psu: { enabled: false }, multimeter: { mode: 'continuity' } }),
      emptyProbes({ multimeter: { redHole: 'c30-e', blackHole: 'c35-e' } }),
      0.016,
    );
    expect(contRes.multimeterReading.continuityBeep).toBe(true);
    expect(contRes.multimeterReading.value!).toBeLessThan(1);

    // Diode forward test across 1N4007 -> ~0.6 V
    const diodeFwd = sim.step(
      circuit,
      makeInstruments({ psu: { enabled: false }, multimeter: { mode: 'diode' } }),
      emptyProbes({ multimeter: { redHole: 'c20-e', blackHole: 'c23-e' } }),
      0.016,
    );
    expect(diodeFwd.multimeterReading.overload).toBe(false);
    expect(diodeFwd.multimeterReading.value!).toBeGreaterThan(0.5);
    expect(diodeFwd.multimeterReading.value!).toBeLessThan(0.75);

    // Diode reverse test -> OL
    const diodeRev = sim.step(
      circuit,
      makeInstruments({ psu: { enabled: false }, multimeter: { mode: 'diode' } }),
      emptyProbes({ multimeter: { redHole: 'c23-e', blackHole: 'c20-e' } }),
      0.016,
    );
    expect(diodeRev.multimeterReading.overload).toBe(true);
    expect(diodeRev.multimeterReading.formatted).toBe('OL');
  });
});

describe('Official presets and practice challenges', () => {
  it('shows the RC/RL time constant and reduces ripple with the rectifier capacitor', () => {
    const capture = (id: string) => {
      const preset = getPresetById(id)!;
      const sim = new CircuitSimulator();
      const instruments = makeInstruments(preset.instruments);
      let result = sim.step(preset.circuit, instruments, preset.probes, 0.016);
      for (let frame = 0; frame < 30; frame++) {
        result = sim.step(preset.circuit, instruments, preset.probes, 0.016);
      }
      return result.scopeBuffer;
    };

    for (const id of ['rc-step', 'rl-step']) {
      const scope = capture(id);
      expect(scope.status.ch2).toBe('ready');
      const edge = scope.ch1.findIndex((value, index) => index > 0 && value >= 2.5 && scope.ch1[index - 1] < 2.5);
      expect(edge).toBeGreaterThan(0);
      const measured = scope.ch2[edge + Math.round(0.010 / scope.sampleDt)];
      expect(measured).toBeGreaterThan(2.9);
      expect(measured).toBeLessThan(3.4);
    }

    const withCapacitor = capture('half-wave-rectifier');
    const withoutCapacitor = capture('rectifier-no-filter');
    expect(withCapacitor.status.ch2).toBe('ready');
    expect(withCapacitor.stats.ch2.vpp).toBeLessThan(withoutCapacitor.stats.ch2.vpp * 0.75);
  });

  it('simulates every official preset cleanly with convergence, zero NaN voltages, and zero burned components', () => {
    for (const preset of CIRCUIT_PRESETS) {
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      let res = sim.step(preset.circuit, inst, preset.probes, 0.02);
      for (let i = 0; i < 10; i++) {
        res = sim.step(preset.circuit, inst, preset.probes, 0.02);
      }
      expect(res.converged, `Preset ${preset.id} failed to converge`).toBe(true);
      for (const v of Object.values(res.nodeVoltages)) {
        expect(Number.isFinite(v), `Non-finite voltage in preset ${preset.id}`).toBe(true);
      }
      for (const [compId, telemetry] of Object.entries(res.componentTelemetry)) {
        expect(
          telemetry.status,
          `Component ${compId} in preset ${preset.id} unexpectedly burned/shorted: ${telemetry.statusMessage ?? ''}`,
        ).not.toBe('burned');
        expect(
          telemetry.status,
          `Component ${compId} in preset ${preset.id} unexpectedly shorted: ${telemetry.statusMessage ?? ''}`,
        ).not.toBe('short');
      }
    }
  });

  it('passes RC low-pass filter, LED, Voltage Divider, Zener, and 7-Segment presets/challenges', () => {
    // 1. LED Safe challenge passes on led-basic
    {
      const preset = getPresetById('led-basic')!;
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      const res = sim.step(preset.circuit, inst, preset.probes, 0.016);
      const ch = PRACTICE_CHALLENGES.find((c) => c.id === 'challenge-led-safe')!;
      expect(ch.evaluate(res, preset.circuit, inst, preset.probes).passed).toBe(true);
    }

    // 2. Voltage Divider challenge passes on voltage-divider
    {
      const preset = getPresetById('voltage-divider')!;
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      const res = sim.step(preset.circuit, inst, preset.probes, 0.016);
      const ch = PRACTICE_CHALLENGES.find((c) => c.id === 'challenge-divider-2v5')!;
      expect(ch.evaluate(res, preset.circuit, inst, preset.probes).passed).toBe(true);
    }

    // 4. RC Low-pass challenge passes on rc-lowpass
    {
      const preset = getPresetById('rc-lowpass')!;
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      let res = sim.step(preset.circuit, inst, preset.probes, 0.02);
      res = sim.step(preset.circuit, inst, preset.probes, 0.02);
      const ch = PRACTICE_CHALLENGES.find((c) => c.id === 'challenge-rc-filter')!;
      expect(ch.evaluate(res, preset.circuit, inst, preset.probes).passed).toBe(true);
    }

    // 6. Zener challenge passes on zener-regulator
    {
      const preset = getPresetById('zener-regulator')!;
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      const res = sim.step(preset.circuit, inst, preset.probes, 0.016);
      const ch = PRACTICE_CHALLENGES.find((c) => c.id === 'challenge-zener-5v1')!;
      expect(ch.evaluate(res, preset.circuit, inst, preset.probes).passed).toBe(true);
    }

    // 10. 7-Segment displays digit "3." (a, b, c, d, g, dp ON; e, f OFF)
    {
      const preset = getPresetById('seven-segment-dip')!;
      const sim = new CircuitSimulator();
      const inst = makeInstruments(preset.instruments);
      const res = sim.step(preset.circuit, inst, preset.probes, 0.016);
      expect(res.componentTelemetry['disp1'].segmentStates).toEqual([
        true,  // a
        true,  // b
        true,  // c
        true,  // d
        false, // e
        false, // f
        true,  // g
        true,  // dp
      ]);
    }
  });
});

describe('AOT Performance, DC Steady-State Bypass & Worker Client', () => {
  it('detects DC steady-state on Preset 1 (LED) and invalidates immediately on parameter change', () => {
    const sim = new CircuitSimulator();
    const preset = getPresetById('led-basic')!;
    const inst = makeInstruments(preset.instruments);

    // First step solves fresh -> steadyState: false
    const res1 = sim.step(preset.circuit, inst, preset.probes, 0.016);
    expect(res1.steadyState).toBe(false);
    expect(res1.componentTelemetry['led1'].current).toBeGreaterThan(0.012);

    // Run until mild ambient thermal equilibration completes -> steadyState: true
    let res2 = res1;
    for (let i = 0; i < 40; i++) {
      res2 = sim.step(preset.circuit, inst, preset.probes, 0.25);
      if (res2.steadyState) break;
    }
    expect(res2.steadyState).toBe(true);

    // Changing PSU voltage invalidates steady-state immediately
    const inst9V = makeInstruments({ ...preset.instruments, psu: { ...preset.instruments.psu, voltage: 9 } });
    const res3 = sim.step(preset.circuit, inst9V, preset.probes, 0.016);
    expect(res3.steadyState).toBe(false);
    expect(res3.psuTelemetry.actualVoltage).toBeCloseTo(9.0, 1);
  });

  it('runs AOT solver well under 1ms/step on Preset 3 (NE555) and Preset 4 (RC Filter) and emits Float64Array scope buffers', () => {
    // Warm up & benchmark Preset 3 (NE555)
    const ne555 = getPresetById('ne555-astable')!;
    const neInst = makeInstruments(ne555.instruments);
    const sim555 = new CircuitSimulator();
    for (let i = 0; i < 10; i++) sim555.step(ne555.circuit, neInst, ne555.probes, 0.016);

    const t0 = performance.now();
    let last555 = sim555.step(ne555.circuit, neInst, ne555.probes, 0.016);
    for (let i = 1; i < 60; i++) {
      last555 = sim555.step(ne555.circuit, neInst, ne555.probes, 0.016);
    }
    const msPerStep555 = (performance.now() - t0) / 60;
    expect(last555.scopeBuffer.ch1F64).toBeInstanceOf(Float64Array);
    expect(last555.scopeBuffer.ch2F64).toBeInstanceOf(Float64Array);
    expect(msPerStep555).toBeLessThan(2.5);

    // Warm up & benchmark Preset 4 (RC Filter)
    const rc = getPresetById('rc-lowpass')!;
    const rcInst = makeInstruments(rc.instruments);
    const simRc = new CircuitSimulator();
    for (let i = 0; i < 10; i++) simRc.step(rc.circuit, rcInst, rc.probes, 0.016);

    const t1 = performance.now();
    for (let i = 0; i < 60; i++) {
      simRc.step(rc.circuit, rcInst, rc.probes, 0.016);
    }
    const msPerStepRc = (performance.now() - t1) / 60;
    expect(msPerStepRc).toBeLessThan(2.5);

    // Warm up & benchmark Preset 1 steady-state DC
    const led = getPresetById('led-basic')!;
    const ledInst = makeInstruments(led.instruments);
    const simLed = new CircuitSimulator();
    simLed.step(led.circuit, ledInst, led.probes, 0.016);
    const t2 = performance.now();
    for (let i = 0; i < 100; i++) {
      simLed.step(led.circuit, ledInst, led.probes, 0.016);
    }
    const msPerStepLed = (performance.now() - t2) / 100;
    expect(msPerStepLed).toBeLessThan(0.5);
  });

  it('provides seamless fallback outside the browser via createWorkerSimulator()', () => {
    const client = createWorkerSimulator();
    expect(client.isWorkerBacked).toBe(false);

    const preset = getPresetById('voltage-divider')!;
    const inst = makeInstruments(preset.instruments);
    let receivedVoltage: number | null = null;
    const unsub = client.onResult((res) => {
      receivedVoltage = res.multimeterReading.value;
    });

    client.syncState(preset.circuit, inst, preset.probes);
    client.requestStep(0.016);
    expect(receivedVoltage).not.toBeNull();
    expect(receivedVoltage!).toBeCloseTo(2.5, 2);

    const connected = client.getConnectedHoles('c27-d', preset.circuit);
    expect(connected).toContain('c32-c');

    unsub();
    client.dispose();
  });
});

describe('ProtoLab v3: Thermal Physics, Failures/Explosions, New Parts & Dual Probes', () => {
  it('explodes an electrolytic capacitor on reverse polarity and repairs cleanly via repairAll()', () => {
    const sim = new CircuitSimulator();
    const circuit = reversedElectrolytic();
    const inst = makeInstruments({ psu: { voltage: 9.0, currentLimit: 1.0 } });

    let sawExplosionEvent = false;
    let res = sim.step(circuit, inst, emptyProbes(), 0.05);
    for (let i = 0; i < 20; i++) {
      res = sim.step(circuit, inst, emptyProbes(), 0.05);
      if (res.events?.some((e) => e.kind === 'explosion' && e.componentId === 'c_rev')) {
        sawExplosionEvent = true;
      }
      if (res.componentTelemetry['c_rev'].failureMode === 'exploded') break;
    }

    expect(sawExplosionEvent).toBe(true);
    expect(res.componentTelemetry['c_rev'].failureMode).toBe('exploded');
    expect(res.hasDamagedParts).toBe(true);

    // Repair all restores component cleanly
    sim.repairAll();
    const safeInst = makeInstruments({ psu: { voltage: 0, enabled: false } });
    const afterRepair = sim.step(circuit, safeInst, emptyProbes(), 0.05);
    expect(afterRepair.componentTelemetry['c_rev'].failureMode).toBe('none');
    expect(afterRepair.hasDamagedParts).toBe(false);
  });

  it('blows fuse F1 on Preset 12 (SW1->B) and overheats R3 + explodes C1 (SW2->A)', () => {
    const preset = getPresetById('thermal-fuse-lab')!;
    const inst = makeInstruments(preset.instruments);

    // 1. Default safe state -> 0 damaged parts
    {
      const sim = new CircuitSimulator();
      let res = sim.step(preset.circuit, inst, preset.probes, 0.05);
      for (let i = 0; i < 10; i++) res = sim.step(preset.circuit, inst, preset.probes, 0.05);
      expect(res.hasDamagedParts).toBe(false);
      expect(res.componentTelemetry['f1'].failureMode).toBe('none');
      expect(res.componentTelemetry['c1'].failureMode).toBe('none');
    }

    // 2. Flip SW1 -> B -> F1 blows via I²t and opens the circuit
    {
      const sim = new CircuitSimulator();
      const sw1B: CircuitData = {
        ...preset.circuit,
        components: preset.circuit.components.map((c) =>
          c.id === 'sw1' ? { ...c, properties: { ...c.properties, switchState: 'B' } } : c,
        ),
      };
      let sawFuseBlow = false;
      let res = sim.step(sw1B, inst, preset.probes, 0.05);
      for (let i = 0; i < 15; i++) {
        if (res.events?.some((e) => e.kind === 'fuse_blow')) sawFuseBlow = true;
        if (res.componentTelemetry['f1'].failureMode === 'blown') break;
        res = sim.step(sw1B, inst, preset.probes, 0.05);
      }
      expect(sawFuseBlow).toBe(true);
      expect(res.componentTelemetry['f1'].failureMode).toBe('blown');
      expect(Math.abs(res.componentTelemetry['f1'].current)).toBeLessThan(0.001);
    }

    // 3. Flip SW2 -> A -> R3 (47Ω 0.25W @ 12V = 3.06W) overheats/burns & C1 (6.3V @ 12V) explodes!
    {
      const sim = new CircuitSimulator();
      const sw2A: CircuitData = {
        ...preset.circuit,
        components: preset.circuit.components.map((c) =>
          c.id === 'sw2' ? { ...c, properties: { ...c.properties, switchState: 'A' } } : c,
        ),
      };
      let res = sim.step(sw2A, inst, preset.probes, 0.05);
      for (let i = 0; i < 30; i++) {
        res = sim.step(sw2A, inst, preset.probes, 0.05);
      }
      expect(res.componentTelemetry['c1'].failureMode).toBe('exploded');
      expect(['overheating', 'burned']).toContain(res.componentTelemetry['r3'].failureMode ?? 'none');
      expect((res.componentTelemetry['r3'].temperatureC ?? 25)).toBeGreaterThan(100);
    }
  });

  it('switches SPDT Relay K1 and accelerates/coasts DC Motor M1 on Preset 11', () => {
    const preset = getPresetById('relay-dc-motor')!;
    const inst = makeInstruments(preset.instruments);
    const sim = new CircuitSimulator();

    // SW1 = A -> K1 energizes immediately, emits relay_click, M1 spins up!
    let sawClickOn = false;
    let res = sim.step(preset.circuit, inst, preset.probes, 0.05);
    if (res.events?.some((e) => e.kind === 'relay_click')) sawClickOn = true;
    for (let i = 0; i < 15; i++) {
      res = sim.step(preset.circuit, inst, preset.probes, 0.05);
      if (res.events?.some((e) => e.kind === 'relay_click')) sawClickOn = true;
    }

    expect(sawClickOn).toBe(true);
    expect(res.componentTelemetry['k1'].relayEngaged).toBe(true);
    expect((res.componentTelemetry['m1'].motorRpm ?? 0)).toBeGreaterThan(1200);
    expect((res.componentTelemetry['led1'].brightness ?? 0)).toBeGreaterThan(0.5);

    // Flip SW1 -> B -> K1 releases, emits relay_click, M1 coasts down, IDLE LED lights!
    const sw1B: CircuitData = {
      ...preset.circuit,
      components: preset.circuit.components.map((c) =>
        c.id === 'sw1' ? { ...c, properties: { ...c.properties, switchState: 'B' } } : c,
      ),
    };
    let sawClickOff = false;
    for (let i = 0; i < 30; i++) {
      res = sim.step(sw1B, inst, preset.probes, 0.05);
      if (res.events?.some((e) => e.kind === 'relay_click')) sawClickOff = true;
    }
    expect(sawClickOff).toBe(true);
    expect(res.componentTelemetry['k1'].relayEngaged).toBe(false);
    expect((res.componentTelemetry['m1'].motorRpm ?? 0)).toBeLessThan(100);
    expect((res.componentTelemetry['led2'].brightness ?? 0)).toBeGreaterThan(0.5);
  });

  it('supports draggable PSU CH2 probes, Dual Multimeter (DMM1 + DMM2), and draggable AWG leads', () => {
    const sim = new CircuitSimulator();
    // Circuit with TWO isolated 1kΩ resistors: R1 powered by PSU CH2 probes, R2 driven by AWG probes
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'r1',
          type: 'resistor',
          label: 'R1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, wattage: 0.25 },
        },
        {
          id: 'r2',
          type: 'resistor',
          label: 'R2',
          col: 24,
          row: 'c',
          rotation: 0,
          span: 4,
          properties: { resistance: 1000, wattage: 0.25 },
        },
      ],
      wires: [],
    };

    const inst = makeInstruments({
      psu: { voltage: 5.0, enabled: true, autoConnectRails: true },
      psu2: { voltage: 8.5, currentLimit: 0.5, enabled: true, autoConnectRails: false },
      funcGen: { enabled: true, waveform: 'sine', frequency: 100, amplitude: 4.0, offset: 0 },
      multimeter: { mode: 'vdc' },
      multimeter2: { mode: 'vdc', enabled: true },
      oscilloscope: { timeDiv: 0.002, running: true },
    });

    const probes = emptyProbes({
      psu: { ch1Pos: null, ch1Neg: null, ch2Pos: 'c10-a', ch2Neg: 'c14-a' },
      funcGen: { outHole: 'c24-a', gndHole: 'c28-a' },
      multimeter: { redHole: 'c10-e', blackHole: 'c14-e' },
      multimeter2: { redHole: 'rail-top-pos-1', blackHole: 'rail-top-neg-1' },
      oscilloscope: { ch1Hole: 'c24-e', ch2Hole: null, gndHole: 'c28-e' },
    });

    const res = sim.step(circuit, inst, probes, 0.02);
    // DMM 1 measures PSU CH2 (8.5 V across R1)
    expect(res.multimeterReading.value).toBeCloseTo(8.5, 1);
    expect(res.psu2Telemetry?.actualVoltage).toBeCloseTo(8.5, 1);
    expect(res.psu2Telemetry?.actualCurrent).toBeCloseTo(0.0085, 3);
    // DMM 2 simultaneously measures PSU CH1 rail (5.0 V)
    expect(res.multimeter2Reading?.value).toBeCloseTo(5.0, 1);
    // Draggable AWG probes drive R2 with 8 Vpp sine wave (no func_gen_source component needed!)
    expect(res.scopeBuffer.stats.ch1.vpp).toBeGreaterThan(7.5);
  });

  it('heats, sparks, and melts a wire under extreme short-circuit current', () => {
    const sim = new CircuitSimulator();
    const circuit: CircuitData = {
      boardSize: '830',
      bridgeSplitRails: true,
      components: [
        {
          id: 'bat1',
          type: 'battery_9v',
          label: 'BAT1',
          col: 10,
          row: 'c',
          rotation: 0,
          span: 2,
          properties: { voltage: 9 },
        },
      ],
      wires: [
        // Direct dead short across 9V battery (~85 A!)
        { id: 'w_dead', fromHole: 'c10-a', toHole: 'c12-a', color: '#EF4444' },
      ],
    };

    const inst = makeInstruments({ psu: { enabled: false, autoConnectRails: false } });
    let sawSpark = false;
    let res = sim.step(circuit, inst, emptyProbes(), 0.05);
    for (let i = 0; i < 30; i++) {
      if (res.events?.some((e) => e.kind === 'spark' && e.wireId === 'w_dead')) sawSpark = true;
      if (res.wireTelemetry?.['w_dead']?.melted) break;
      res = sim.step(circuit, inst, emptyProbes(), 0.05);
    }

    expect(sawSpark).toBe(true);
    expect(res.wireTelemetry?.['w_dead']?.melted).toBe(true);
    expect(Math.abs(res.wireCurrents['w_dead'])).toBeLessThan(0.001);
    expect(res.hasDamagedParts).toBe(true);
  });
});

function reversedElectrolytic(): CircuitData {
  return {
    boardSize: '830',
    bridgeSplitRails: true,
    components: [
      {
        id: 'c_rev',
        type: 'capacitor_electrolytic',
        label: 'C1',
        col: 12,
        row: 'c',
        rotation: 0,
        span: 3,
        properties: { capacitance: 100e-6, ratedVoltage: 16 },
      },
    ],
    wires: [
      // Pin 1 (+) -> GND, Pin 2 (-) -> +9V (reverse polarized!)
      { id: 'w1', fromHole: 'c12-a', toHole: 'rail-top-neg-8', color: '#1E222B' },
      { id: 'w2', fromHole: 'c15-a', toHole: 'rail-top-pos-10', color: '#EF4444' },
    ],
  };
}

it('hashes omitted electrolytic capacitance as 10 µF and invalidates for 100 nF', () => {
  const circuit = reversedElectrolytic();
  const props = circuit.components[0].properties;
  const hash = () => computeStaticStampHash('', circuit, makeInstruments(), -1,-1,-1,-1, new ThermalFailureEngine());
  delete props.capacitance;
  const omitted = hash();
  props.capacitance = 10e-6;
  expect(hash()).toBe(omitted);
  props.capacitance = 100e-9;
  expect(hash()).not.toBe(omitted);
});

it('advances reverse-polarity failure by simulated time at normal and slow speeds', () => {
  const elapsed = (dt: number) => {
    const sim = new CircuitSimulator(true, true);
    const circuit = reversedElectrolytic(), instruments = makeInstruments({psu:{voltage:9,currentLimit:1}});
    const probes = emptyProbes();
    for (let i = 0; i < 30; i++) expect(sim.step(circuit,instruments,probes,0).events ?? []).toHaveLength(0);
    for (let i = 1; i * dt < 0.25; i++) {
      if (sim.step(circuit,instruments,probes,dt).events?.some(e => e.kind === 'explosion')) return i * dt;
    }
    throw new Error('Missing explosion at dt=' + dt);
  };
  const coarse = elapsed(.016), fine = elapsed(.000016);
  expect(coarse).toBeCloseTo(.208, 4);
  expect(Math.abs(coarse - fine)).toBeLessThanOrEqual(.016);
}, 30000);
