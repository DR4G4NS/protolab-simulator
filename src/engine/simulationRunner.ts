// ============================================================================
// ProtoLab v3 — AOT-Compiled Zero-Allocation Circuit Simulation Runner
// Features:
// - Pre-stamped static linear matrix G_static memcpy per NR iteration
// - Real thermal ODE, overheating, burnout, fuse blow, wire melt & cap explosion
// - 32 component types (including fuse, relay_spdt, dc_motor)
// - Dual Bench PSU (CH1 + CH2) & Dual Multimeters (DMM1 + DMM2) + Draggable AWG
// - O(1) Float64Array ring buffers & fast DC steady-state bypass
// ============================================================================

import {
  ChannelStats,
  CircuitData,
  ComponentStatus,
  ComponentTelemetry,
  DiagnosticMessage,
  HoleId,
  ISimulatorEngine,
  InstrumentConfig,
  LogicBuffer,
  LogicState,
  MultimeterConfig,
  MultimeterReading,
  ProbePlacement,
  PsuTelemetry,
  ScopeBuffer,
  ScopeChannelStatus,
  SimulationResult,
  ThermalEvent,
  WireTelemetry,
} from '../types/circuit';
import { formatEngineering } from '../data/componentCatalog';
import {
  BreadboardTopology,
  computeConnectedHoles,
} from './breadboardGraph';
import {
  CompiledCircuit,
  SEVEN_SEG_PINS,
  compileCircuitAot,
  computeStaticStampHash,
  computeTopologyHash,
} from './aotCompiler';
import {
  MnaSystem,
  WIRE_CONDUCTANCE,
  WIRE_RESISTANCE,
  computeLdrResistance,
  computeThermistorResistance,
  evaluateWaveform,
} from './mnaSolver';
import {
  SILICON_DIODE_PARAMS,
  evaluateBenchPsu,
  evaluateBjtCurrents,
  evaluateMosfetNCurrent,
  evaluateShockley,
  evaluateZener,
  getLedDiodeParams,
  ledCurrentToBrightness,
  stampBenchPsu,
  stampBjtNpn,
  stampBjtPnp,
  stampDiode,
  stampMosfetN,
  stampZener,
} from './nonlinearModels';
import {
  Ic555State,
  Ic74hc74State,
  createIc74hc74State,
  stampIc555DynamicFast,
  stampIc74hc74,
  stampIc74hcFast,
  stampIcLm358Fast,
  updateIc555LatchFast,
  updateIc74hc74,
} from './icModels';
import {
  AMBIENT_TEMP_C,
  ThermalFailureEngine,
  isFailurePermanent,
} from './thermalModel';
import { LabAudioSynth } from './audioSynth';

const SCOPE_DISPLAY_SAMPLES = 512;
const SCOPE_BUFFER_CAPACITY = 1024;
const SCOPE_MIN_SAMPLES_PER_PERIOD = 8;
const PASSIVE_METER_VOLTAGE_LIMIT = 0.05;
const LOGIC_BUFFER_CAPACITY = 256;
const DMM_AC_CAPACITY = 256;
const MAX_NR_ITERATIONS = 50;
const NR_TOLERANCE = 1e-6;

const RGB_RED_PARAMS = getLedDiodeParams('red');
const RGB_GREEN_PARAMS = getLedDiodeParams('green');
const RGB_BLUE_PARAMS = getLedDiodeParams('blue');

/**
 * O(1) zero-allocation circular ring buffer backed by Float64Array.
 */
class Float64RingBuffer {
  public readonly data: Float64Array;
  public readonly capacity: number;
  private head = 0;
  private count = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.data = new Float64Array(capacity);
  }

  public get length(): number {
    return this.count;
  }

  public clear(): void {
    this.head = 0;
    this.count = 0;
  }

  public push(value: number): void {
    this.data[this.head] = value;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  public toFloat64Array(): Float64Array {
    const out = new Float64Array(this.count);
    if (this.count === 0) return out;
    if (this.count < this.capacity) {
      out.set(this.data.subarray(0, this.count), 0);
      return out;
    }
    const tailLen = this.capacity - this.head;
    out.set(this.data.subarray(this.head), 0);
    if (this.head > 0) {
      out.set(this.data.subarray(0, this.head), tailLen);
    }
    return out;
  }

  public toArray(): number[] {
    const n = this.count;
    const out = new Array<number>(n);
    if (n === 0) return out;
    const start = n < this.capacity ? 0 : this.head;
    const cap = this.capacity;
    const buf = this.data;
    for (let i = 0; i < n; i++) {
      out[i] = buf[(start + i) % cap];
    }
    return out;
  }
}

interface DmmChannelState {
  acBuffer: Float64RingBuffer;
  heldReading: MultimeterReading | null;
  min: number | null;
  max: number | null;
  lastMode: string | null;
}

function createDmmChannelState(): DmmChannelState {
  return {
    acBuffer: new Float64RingBuffer(DMM_AC_CAPACITY),
    heldReading: null,
    min: null,
    max: null,
    lastMode: null,
  };
}

interface BuzzerTracker {
  lastV: number;
  lastCrossTime: number | null;
  measuredFreq: number;
  vMin: number;
  vMax: number;
  windowStart: number;
}

function zeroStats(): ChannelStats {
  return { vpp: 0, vrms: 0, vmax: 0, vmin: 0, vavg: 0, freq: null, duty: null };
}

function computeChannelStats(samples: Float64Array, sampleDt: number): ChannelStats {
  const n = samples.length;
  if (n === 0) return zeroStats();

  let vmax = -Infinity;
  let vmin = Infinity;
  let sum = 0;
  let sumSq = 0;

  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if (v > vmax) vmax = v;
    if (v < vmin) vmin = v;
    sum += v;
    sumSq += v * v;
  }

  const vavg = sum / n;
  const vrms = Math.sqrt(sumSq / n);
  const vpp = vmax - vmin;

  let freq: number | null = null;
  let duty: number | null = null;

  if (vpp >= 0.15 && n >= 8 && sampleDt > 0) {
    const mid = 0.5 * (vmax + vmin);
    const hyst = Math.max(0.03, vpp * 0.1);
    const highThresh = mid + hyst;
    const lowThresh = mid - hyst;

    let state = samples[0] >= mid ? 1 : 0;
    let firstRising = -1;
    let lastRising = -1;
    let risingCount = 0;
    let firstFalling = -1;
    let lastFalling = -1;
    let fallingCount = 0;

    for (let i = 1; i < n; i++) {
      const prev = samples[i - 1];
      const curr = samples[i];
      if (state === 0 && curr >= highThresh) {
        const denom = curr - prev;
        const frac = denom !== 0 ? Math.max(0, Math.min(1, (mid - prev) / denom)) : 0.5;
        const tCross = (i - 1 + frac) * sampleDt;
        if (firstRising < 0) firstRising = tCross;
        lastRising = tCross;
        risingCount++;
        state = 1;
      } else if (state === 1 && curr <= lowThresh) {
        const denom = curr - prev;
        const frac = denom !== 0 ? Math.max(0, Math.min(1, (mid - prev) / denom)) : 0.5;
        const tCross = (i - 1 + frac) * sampleDt;
        if (firstFalling < 0) firstFalling = tCross;
        lastFalling = tCross;
        fallingCount++;
        state = 0;
      }
    }

    if (risingCount >= 2) {
      const avgPeriod = (lastRising - firstRising) / (risingCount - 1);
      if (avgPeriod > 0 && Number.isFinite(avgPeriod)) {
        freq = 1 / avgPeriod;
      }

      let highCount = 0;
      let totalCount = 0;
      const startIdx = Math.max(0, Math.floor(firstRising / sampleDt));
      const endIdx = Math.min(n - 1, Math.ceil(lastRising / sampleDt));
      for (let i = startIdx; i < endIdx; i++) {
        if (samples[i] >= mid) highCount++;
        totalCount++;
      }
      if (totalCount > 0) {
        duty = (highCount / totalCount) * 100;
      }
    } else if (fallingCount >= 2) {
      const avgPeriod = (lastFalling - firstFalling) / (fallingCount - 1);
      if (avgPeriod > 0 && Number.isFinite(avgPeriod)) {
        freq = 1 / avgPeriod;
      }
    }
  }

  return { vpp, vrms, vmax, vmin, vavg, freq, duty };
}

function findTriggerIndex(
  samples: Float64Array,
  level: number,
  edge: 'rising' | 'falling',
): number | null {
  const n = samples.length;
  if (n < 2) return null;

  const maxSearch = n > SCOPE_DISPLAY_SAMPLES ? n - SCOPE_DISPLAY_SAMPLES : Math.floor(n / 2);
  const startSearch = Math.max(1, Math.min(maxSearch, Math.floor(n * 0.08)));

  for (let i = startSearch; i <= maxSearch; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    if (edge === 'rising' && prev < level && curr >= level) {
      return i;
    }
    if (edge === 'falling' && prev > level && curr <= level) {
      return i;
    }
  }

  return null;
}

function formatDmmValue(
  value: number,
  baseUnit: 'V' | 'A' | 'Ω',
): { formatted: string; unit: string } {
  const abs = Math.abs(value);
  if (baseUnit === 'V') {
    if (abs > 0 && abs < 0.5) {
      return { formatted: (value * 1000).toFixed(1), unit: 'mV' };
    }
    return { formatted: value.toFixed(abs >= 10 ? 2 : 3), unit: 'V' };
  }
  if (baseUnit === 'A') {
    if (abs < 0.001) {
      return { formatted: (value * 1e6).toFixed(1), unit: 'µA' };
    }
    if (abs < 1.0) {
      return { formatted: (value * 1000).toFixed(2), unit: 'mA' };
    }
    return { formatted: value.toFixed(3), unit: 'A' };
  }
  if (abs >= 1e6) {
    return { formatted: (value / 1e6).toFixed(2), unit: 'MΩ' };
  }
  if (abs >= 1e3) {
    return { formatted: (value / 1e3).toFixed(2), unit: 'kΩ' };
  }
  return { formatted: value.toFixed(abs >= 100 ? 1 : 2), unit: 'Ω' };
}

export class CircuitSimulator implements ISimulatorEngine {
  private mna = new MnaSystem(32);
  private simTime = 0;

  // AOT compiled circuit cache
  private compiled: CompiledCircuit | null = null;
  private lastPsuKey = '';
  private lastFuncGenKey = '';
  private lastProbeKey = '';
  private lastDmmKey = '';
  private dcSettled = false;
  private cachedSteadyResult: SimulationResult | null = null;

  // Thermal ODE & Physical Failure / Explosion / Fuse / Relay / Motor Engine
  private thermal = new ThermalFailureEngine();

  // Persistent component physics state across timesteps
  private capVoltages = new Map<string, number>();
  private indCurrents = new Map<string, number>();
  private ic555States = new Map<string, Ic555State>();
  private flipFlopStates = new Map<string, Ic74hc74State>();
  private buzzerTrackers = new Map<string, BuzzerTracker>();
  private prevStripVoltages = new Map<string, number>();
  private prevPsuVoltage = 0;
  private prevPsu2Voltage = 0;

  // O(1) Float64Array circular ring buffers
  private scopeCh1 = new Float64RingBuffer(SCOPE_BUFFER_CAPACITY);
  private scopeCh2 = new Float64RingBuffer(SCOPE_BUFFER_CAPACITY);
  private scopeSampleDt = (10 * 0.005) / SCOPE_DISPLAY_SAMPLES;
  private scopeAccum = 0;
  private scopeKey = '';
  private scopeUndersampled = false;
  private frozenScopeBuffer: ScopeBuffer | null = null;

  private logicChannels: [
    Float64RingBuffer,
    Float64RingBuffer,
    Float64RingBuffer,
    Float64RingBuffer,
  ] = [
    new Float64RingBuffer(LOGIC_BUFFER_CAPACITY),
    new Float64RingBuffer(LOGIC_BUFFER_CAPACITY),
    new Float64RingBuffer(LOGIC_BUFFER_CAPACITY),
    new Float64RingBuffer(LOGIC_BUFFER_CAPACITY),
  ];
  private logicAccum = 0;
  private logicKey = '';
  private logicUndersampled = false;

  private dmm1State = createDmmChannelState();
  private dmm2State = createDmmChannelState();

  // Optional Web Audio synth (mute by default; safely no-ops in Worker/Node)
  private audioSynth = new LabAudioSynth();

  constructor(private readonly immutableInputs = false, private readonly compactOutput = false) {}

  private inputs?: [CircuitData, InstrumentConfig, ProbePlacement];
  get compiledTopology() { return this.compiled!.topology; }
  get voltages() { return this.compiled!.nodeV; }
  dispose() { this.audioSynth.dispose(); }

  public reset(): void {
    this.inputs = undefined;
    this.simTime = 0;
    this.compiled = null;
    this.dcSettled = false;
    this.cachedSteadyResult = null;
    this.lastPsuKey = '';
    this.lastFuncGenKey = '';
    this.lastProbeKey = '';
    this.lastDmmKey = '';

    this.thermal.reset();
    this.capVoltages.clear();
    this.indCurrents.clear();
    this.ic555States.clear();
    this.flipFlopStates.clear();
    this.buzzerTrackers.clear();
    this.prevStripVoltages.clear();
    this.prevPsuVoltage = 0;
    this.prevPsu2Voltage = 0;

    this.clearScopeSamples();
    this.scopeKey = '';
    this.scopeUndersampled = false;
    this.frozenScopeBuffer = null;

    this.clearLogicSamples();
    this.logicKey = '';
    this.logicUndersampled = false;

    this.dmm1State = createDmmChannelState();
    this.dmm2State = createDmmChannelState();
    this.audioSynth.silenceAll();
  }

  private clearScopeSamples(): void {
    this.scopeCh1.clear();
    this.scopeCh2.clear();
    this.scopeAccum = 0;
  }

  private clearLogicSamples(): void {
    for (const channel of this.logicChannels) channel.clear();
    this.logicAccum = 0;
  }

  public resetBurned(componentId?: string): void {
    if (componentId) {
      this.thermal.repairComponent(componentId);
      this.capVoltages.delete(componentId);
      this.indCurrents.delete(componentId);
      this.flipFlopStates.delete(componentId);
    } else {
      this.repairAll();
      return;
    }
    this.dcSettled = false;
    this.cachedSteadyResult = null;
    if (this.compiled) {
      this.compiled.staticStampHash = '';
    }
  }

  public repairAll(): void {
    // Clear stored charge/current on any damaged reactive parts so replaced parts start fresh at 0V/0A
    for (const id of this.capVoltages.keys()) {
      if (this.thermal.isComponentOpenFailed(id)) {
        this.capVoltages.set(id, 0);
      }
    }
    for (const id of this.indCurrents.keys()) {
      if (this.thermal.isComponentOpenFailed(id)) {
        this.indCurrents.set(id, 0);
      }
    }
    this.thermal.repairAll();
    this.dcSettled = false;
    this.cachedSteadyResult = null;
    if (this.compiled) {
      this.compiled.staticStampHash = '';
    }
  }

  public setAudioEnabled(enabled: boolean): void {
    this.audioSynth.setEnabled(enabled);
  }

  public getConnectedHoles(holeId: HoleId, circuit: CircuitData): HoleId[] {
    return computeConnectedHoles(holeId, circuit);
  }

  public step(
    circuit: CircuitData,
    instruments: InstrumentConfig,
    probes: ProbePlacement,
    dt: number,
  ): SimulationResult {
    // Sync explicit burned flags from component properties
    let burnedChanged = false;
    for (let i = 0; i < circuit.components.length; i++) {
      const comp = circuit.components[i];
      if (comp.properties.burned === true && !this.thermal.isComponentOpenFailed(comp.id)) {
        this.thermal.markComponentBurned(comp.id);
        burnedChanged = true;
      }
    }

    // 1. AOT Compile / Cache Check
    const unchanged = this.immutableInputs && this.compiled && this.compiled.staticStampHash &&
      this.inputs?.[0] === circuit && this.inputs[1] === instruments && this.inputs[2] === probes && !burnedChanged;
    if (!unchanged && this.immutableInputs) this.inputs = [circuit, instruments, probes];
    const topoHash = unchanged ? this.compiled!.topologyHash : computeTopologyHash(circuit, instruments, probes);
    let recompiled = false;

    if (!this.compiled || this.compiled.topologyHash !== topoHash) {
      this.pruneStaleStates(circuit.components, circuit.wires);
      this.compiled = compileCircuitAot(
        circuit,
        instruments,
        probes,
        this.thermal,
        undefined,
        topoHash,
      );
      recompiled = true;
    } else if (!unchanged) {
      const top = this.compiled.topology;
      const dmmRedNode = probes.multimeter.redHole
        ? (top.holeToNode.get(probes.multimeter.redHole) ?? -1)
        : -1;
      const dmmBlackNode = probes.multimeter.blackHole
        ? (top.holeToNode.get(probes.multimeter.blackHole) ?? -1)
        : -1;
      const dmm2RedNode = probes.multimeter2?.redHole
        ? (top.holeToNode.get(probes.multimeter2.redHole) ?? -1)
        : -1;
      const dmm2BlackNode = probes.multimeter2?.blackHole
        ? (top.holeToNode.get(probes.multimeter2.blackHole) ?? -1)
        : -1;
      const staticHash = computeStaticStampHash(
        topoHash,
        circuit,
        instruments,
        dmmRedNode,
        dmmBlackNode,
        dmm2RedNode,
        dmm2BlackNode,
        this.thermal,
      );
      if (burnedChanged || this.compiled.staticStampHash !== staticHash) {
        this.compiled = compileCircuitAot(
          circuit,
          instruments,
          probes,
          this.thermal,
          this.compiled.topology,
          topoHash,
        );
        recompiled = true;
      }
    }

    let compiled = this.compiled;
    const topology = compiled.topology;

    const psu2 = instruments.psu2;
    const psuKey = `${instruments.psu.enabled ? 1 : 0}|${instruments.psu.voltage}|${instruments.psu.currentLimit}|${instruments.psu.autoConnectRails ? 1 : 0}|${psu2?.enabled ? 1 : 0}|${psu2?.voltage ?? 0}|${psu2?.currentLimit ?? 0}`;
    const fgKey = `${instruments.funcGen.enabled ? 1 : 0}|${instruments.funcGen.waveform}|${instruments.funcGen.frequency}|${instruments.funcGen.amplitude}|${instruments.funcGen.offset}|${instruments.funcGen.dutyCycle}`;
    const dmm2 = instruments.multimeter2;
    const dmmKey = `${instruments.multimeter.mode}|${instruments.multimeter.hold ? 1 : 0}|${instruments.multimeter.rel ? 1 : 0}|${instruments.multimeter.relOffset}|${instruments.multimeter.soundEnabled ? 1 : 0}|${dmm2?.enabled ? 1 : 0}|${dmm2?.mode ?? ''}|${dmm2?.hold ? 1 : 0}|${dmm2?.rel ? 1 : 0}|${dmm2?.relOffset ?? 0}`;
    const probeKey = `${probes.psu?.ch1Pos ?? ''}|${probes.psu?.ch1Neg ?? ''}|${probes.psu?.ch2Pos ?? ''}|${probes.psu?.ch2Neg ?? ''}|${probes.funcGen?.outHole ?? ''}|${probes.funcGen?.gndHole ?? ''}|${probes.multimeter.redHole ?? ''}|${probes.multimeter.blackHole ?? ''}|${probes.multimeter2?.redHole ?? ''}|${probes.multimeter2?.blackHole ?? ''}|${probes.oscilloscope.ch1Hole ?? ''}|${probes.oscilloscope.ch2Hole ?? ''}|${probes.oscilloscope.gndHole ?? ''}|${probes.logicAnalyzer.channels.join(',')}`;

    if (
      recompiled ||
      psuKey !== this.lastPsuKey ||
      fgKey !== this.lastFuncGenKey ||
      dmmKey !== this.lastDmmKey ||
      probeKey !== this.lastProbeKey
    ) {
      this.dcSettled = false;
      this.cachedSteadyResult = null;
      this.lastPsuKey = psuKey;
      this.lastFuncGenKey = fgKey;
      this.lastDmmKey = dmmKey;
      this.lastProbeKey = probeKey;
    }

    // Oscilloscope & Logic timebase updates
    const scope = instruments.oscilloscope;
    this.scopeSampleDt = (10 * Math.max(1e-6, scope.timeDiv)) / SCOPE_DISPLAY_SAMPLES;
    const scopeKey = `${topoHash}|${scope.timeDiv}|${probes.oscilloscope.ch1Hole}|${probes.oscilloscope.ch2Hole}|${probes.oscilloscope.gndHole}|${fgKey}`;
    if (scope.running && (scopeKey !== this.scopeKey || this.frozenScopeBuffer)) {
      this.scopeKey = scopeKey;
      this.clearScopeSamples();
      this.scopeUndersampled = false;
      this.frozenScopeBuffer = null;
    }

    const logic = instruments.logicAnalyzer;
    const logicSampleDt = 1 / Math.max(10, logic.sampleRate || 1000);
    const logicKey = `${topoHash}|${logic.sampleRate}|${logic.thresholdVoltage}|${probes.logicAnalyzer.channels.join(',')}|${fgKey}`;
    if (logic.enabled && this.logicKey !== logicKey) {
      this.logicKey = logicKey;
      this.clearLogicSamples();
      this.logicUndersampled = false;
    }

    const scopeCh1Node = probes.oscilloscope.ch1Hole
      ? (topology.holeToNode.get(probes.oscilloscope.ch1Hole) ?? -1)
      : -1;
    const scopeCh2Node = probes.oscilloscope.ch2Hole
      ? (topology.holeToNode.get(probes.oscilloscope.ch2Hole) ?? -1)
      : -1;
    const scopeGndNode = probes.oscilloscope.gndHole
      ? (topology.holeToNode.get(probes.oscilloscope.gndHole) ?? -1)
      : -1;
    const hasScopeProbe = scopeCh1Node >= 0 || scopeCh2Node >= 0;
    const scopeCanRecord = scope.running && hasScopeProbe && scopeGndNode >= 0;
    const scopeNodes = { ch1: scopeCh1Node, ch2: scopeCh2Node, ground: scopeGndNode };
    const dmmRedNode = probes.multimeter.redHole
      ? (topology.holeToNode.get(probes.multimeter.redHole) ?? -1)
      : -1;
    const dmmBlackNode = probes.multimeter.blackHole
      ? (topology.holeToNode.get(probes.multimeter.blackHole) ?? -1)
      : -1;
    const dmm2RedNode = probes.multimeter2?.redHole
      ? (topology.holeToNode.get(probes.multimeter2.redHole) ?? -1)
      : -1;
    const dmm2BlackNode = probes.multimeter2?.blackHole
      ? (topology.holeToNode.get(probes.multimeter2.blackHole) ?? -1)
      : -1;
    const logicNode0 = probes.logicAnalyzer.channels[0]
      ? (topology.holeToNode.get(probes.logicAnalyzer.channels[0]) ?? -1)
      : -1;
    const logicNode1 = probes.logicAnalyzer.channels[1]
      ? (topology.holeToNode.get(probes.logicAnalyzer.channels[1]) ?? -1)
      : -1;
    const logicNode2 = probes.logicAnalyzer.channels[2]
      ? (topology.holeToNode.get(probes.logicAnalyzer.channels[2]) ?? -1)
      : -1;
    const logicNode3 = probes.logicAnalyzer.channels[3]
      ? (topology.holeToNode.get(probes.logicAnalyzer.channels[3]) ?? -1)
      : -1;
    const hasLogicProbe = Math.max(logicNode0, logicNode1, logicNode2, logicNode3) >= 0;
    const logicCanRecord = logic.enabled && hasLogicProbe && dt > 0;

    // 2. FAST DC STEADY-STATE BYPASS (~0.02 ms CPU when settled!)
    const hasActiveFuncGen = instruments.funcGen.enabled && compiled.hasFuncGen;
    if (this.dcSettled && this.cachedSteadyResult && !hasActiveFuncGen && !compiled.hasOscillator) {
      this.simTime += Math.max(0, dt);

      if (!hasScopeProbe && !hasLogicProbe) {
        const fastResult: SimulationResult = {
          ...this.cachedSteadyResult,
          events: [],
          simTime: this.simTime,
          steadyState: true,
        };
        this.cachedSteadyResult = fastResult;
        return fastResult;
      }

      const nodeV = compiled.nodeV;
      if (scopeCanRecord && dt > 0) {
        const vGnd = nodeV[scopeGndNode];
        const v1 = scopeCh1Node >= 0 ? nodeV[scopeCh1Node] - vGnd : 0;
        const v2 = scopeCh2Node >= 0 ? nodeV[scopeCh2Node] - vGnd : 0;
        const nPush = Math.max(1, Math.min(16, Math.round(dt / this.scopeSampleDt)));
        for (let k = 0; k < nPush; k++) {
          this.scopeCh1.push(v1);
          this.scopeCh2.push(v2);
        }
      }

      if (logicCanRecord) {
        const vTh = instruments.logicAnalyzer.thresholdVoltage ?? 2.5;
        const l0 = logicNode0 >= 0 && nodeV[logicNode0] >= vTh ? 1 : 0;
        const l1 = logicNode1 >= 0 && nodeV[logicNode1] >= vTh ? 1 : 0;
        const l2 = logicNode2 >= 0 && nodeV[logicNode2] >= vTh ? 1 : 0;
        const l3 = logicNode3 >= 0 && nodeV[logicNode3] >= vTh ? 1 : 0;
        const nPush = Math.max(1, Math.min(8, Math.round(dt / logicSampleDt)));
        for (let k = 0; k < nPush; k++) {
          this.logicChannels[0].push(l0);
          this.logicChannels[1].push(l1);
          this.logicChannels[2].push(l2);
          this.logicChannels[3].push(l3);
        }
      }

      const scopeBuffer = hasScopeProbe
        ? this.buildScopeBuffer(instruments, scopeNodes)
        : this.cachedSteadyResult.scopeBuffer;
      const logicBuffer = hasLogicProbe
        ? this.buildLogicBuffer(
            instruments,
            probes,
            nodeV,
            logicNode0,
            logicNode1,
            logicNode2,
            logicNode3,
            logicSampleDt,
          )
        : this.cachedSteadyResult.logicBuffer;

      const fastResult: SimulationResult = {
        ...this.cachedSteadyResult,
        scopeBuffer,
        logicBuffer,
        events: [],
        simTime: this.simTime,
        steadyState: true,
      };
      this.cachedSteadyResult = fastResult;
      return fastResult;
    }

    // 3. Determine adaptive substep count
    const isDynamic = (compiled.hasReactive || compiled.hasOscillator || hasActiveFuncGen) && dt > 0;
    let numSteps = 1;
    let subDt = Math.max(1e-6, dt);

    if (isDynamic) {
      let desiredSubDt = dt / 8;

      if (hasActiveFuncGen) {
        const fgPeriod = 1 / Math.max(0.1, instruments.funcGen.frequency);
        desiredSubDt = Math.min(desiredSubDt, fgPeriod / 28);
      }

      if (scopeCanRecord) desiredSubDt = Math.min(desiredSubDt, this.scopeSampleDt);
      if (logicCanRecord) desiredSubDt = Math.min(desiredSubDt, logicSampleDt);

      if (compiled.hasReactive || compiled.hasOscillator) {
        desiredSubDt = Math.min(desiredSubDt, Math.max(1e-5, dt / 16));
      }

      const maxSubSteps =
        compiled.totalNodes <= 16 ? 512 : compiled.totalNodes <= 40 ? 256 : 128;
      numSteps = Math.max(1, Math.min(maxSubSteps, Math.ceil(dt / Math.max(1e-7, desiredSubDt))));
      subDt = dt / numSteps;
    }

    // Warm-start nodeV from saved strip voltages if freshly compiled
    let nodeV = compiled.nodeV;
    if (recompiled) {
      this.warmStartNodeV(compiled);
    }

    if (scopeCanRecord && dt > 0) {
      // Interpolation can fill a few display samples between solved points. It cannot
      // recover a period the solver or the acquisition did not resolve.
      const undersampled = isDynamic && (
        subDt > this.scopeSampleDt * 4 ||
        (hasActiveFuncGen &&
          Math.max(subDt, this.scopeSampleDt) * instruments.funcGen.frequency * SCOPE_MIN_SAMPLES_PER_PERIOD > 1)
      );
      if (undersampled !== this.scopeUndersampled) this.clearScopeSamples();
      this.scopeUndersampled = undersampled;
    }
    if (logicCanRecord) {
      const undersampled = isDynamic && (subDt > logicSampleDt * 2 ||
        (hasActiveFuncGen && Math.max(subDt, logicSampleDt) * instruments.funcGen.frequency * 4 > 1));
      if (undersampled !== this.logicUndersampled) this.clearLogicSamples();
      this.logicUndersampled = undersampled;
    }

    let allConverged = true;
    let psuCurrent = 0;
    let psuInCC = false;
    let psu2Current = 0;
    let psu2InCC = false;
    let maxReactiveDelta = 0;
    let dmmPeak = 0;
    let dmm2Peak = 0;

    const vTh = instruments.logicAnalyzer.thresholdVoltage ?? 2.5;
    let pinNodes = compiled.pinNodes;
    let comps = compiled.components;

    // 4. Execute zero-allocation electrical substeps
    for (let s = 0; s < numSteps; s++) {
      const acquireScope = scopeCanRecord && !this.scopeUndersampled;
      const previousCh1 = acquireScope && scopeCh1Node >= 0 ? nodeV[scopeCh1Node] - nodeV[scopeGndNode] : 0;
      const previousCh2 = acquireScope && scopeCh2Node >= 0 ? nodeV[scopeCh2Node] - nodeV[scopeGndNode] : 0;
      const stepTime = this.simTime + (s + 1) * subDt;
      let stepRes = this.solveSubstepAot(compiled, instruments, subDt, stepTime);
      // Resolve cascaded clock edges before recording samples or committing reactive histories.
      const flipFlops = compiled.flipFlopIndices;
      const settleLimit = 2 * flipFlops.length + 1;
      for (let settle = 0; flipFlops.length > 0 && stepRes.converged; settle++) {
        let changed = false;
        for (const index of flipFlops) {
          const part = comps[index];
          if (part.isFailed) {
            this.flipFlopStates.delete(part.id);
            continue;
          }
          const state = this.flipFlopStates.get(part.id)!;
          if (updateIc74hc74(state, pinNodes, part.pinOffset, nodeV)) changed = true;
        }
        if (!changed) break;
        if (settle >= settleLimit) {
          stepRes.converged = false;
          break;
        }
        stepRes = this.solveSubstepAot(compiled, instruments, subDt, stepTime);
      }
      if (!stepRes.converged) allConverged = false;
      psuCurrent = stepRes.psuCurrent;
      psuInCC = stepRes.psuInCC;
      psu2Current = stepRes.psu2Current;
      psu2InCC = stepRes.psu2InCC;

      // Commit capacitor voltages
      const capIdx = compiled.capIndices;
      for (let k = 0; k < capIdx.length; k++) {
        const ci = capIdx[k];
        const comp = comps[ci];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const vNew = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
        const vOld = this.capVoltages.get(comp.id) ?? 0;
        const dv = Math.abs(vNew - vOld);
        if (dv > maxReactiveDelta) maxReactiveDelta = dv;
        this.capVoltages.set(comp.id, vNew);
        compiled.capNewV[ci] = vNew;
      }

      // Commit inductor currents
      const indIdx = compiled.indIndices;
      for (let k = 0; k < indIdx.length; k++) {
        const ci = indIdx[k];
        const comp = comps[ci];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const vNew = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
        const iNew = compiled.indGEq[ci] * vNew + compiled.indIHist[ci];
        const iOld = this.indCurrents.get(comp.id) ?? 0;
        const di = Math.abs(iNew - iOld);
        if (di > maxReactiveDelta) maxReactiveDelta = di;
        this.indCurrents.set(comp.id, iNew);
        compiled.indNewI[ci] = iNew;
      }

      // Update NE555 latches
      const ic555Idx = compiled.ic555Indices;
      for (let k = 0; k < ic555Idx.length; k++) {
        const comp = comps[ic555Idx[k]];
        if (comp.isFailed) continue;
        let st = this.ic555States.get(comp.id);
        if (!st) {
          st = { outputHigh: false };
          this.ic555States.set(comp.id, st);
        }
        updateIc555LatchFast(st, pinNodes, comp.pinOffset, nodeV);
      }

      // Track piezo buzzer excitation frequency
      const bzIdx = compiled.buzzerIndices;
      for (let k = 0; k < bzIdx.length; k++) {
        const comp = comps[bzIdx[k]];
        const off = comp.pinOffset;
        const vDiff = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
        this.updateBuzzerTracker(comp.id, vDiff, stepTime);
      }

      // Record O(1) oscilloscope samples
      if (acquireScope) {
        const vGnd = nodeV[scopeGndNode];
        const v1 = scopeCh1Node >= 0 ? nodeV[scopeCh1Node] - vGnd : 0;
        const v2 = scopeCh2Node >= 0 ? nodeV[scopeCh2Node] - vGnd : 0;

        if (!isDynamic && dt > 0) {
          const samplesToPush = Math.max(1, Math.min(32, Math.round(dt / this.scopeSampleDt)));
          for (let k = 0; k < samplesToPush; k++) {
            this.scopeCh1.push(v1);
            this.scopeCh2.push(v2);
          }
        } else {
          this.scopeAccum += dt > 0 ? subDt : 0;
          while (this.scopeAccum + 1e-15 >= this.scopeSampleDt) {
            this.scopeAccum -= this.scopeSampleDt;
            const fraction = Math.max(0, Math.min(1, 1 - this.scopeAccum / subDt));
            this.scopeCh1.push(previousCh1 + (v1 - previousCh1) * fraction);
            this.scopeCh2.push(previousCh2 + (v2 - previousCh2) * fraction);
          }
        }
      }

      // Record O(1) logic analyzer samples
      if (logicCanRecord && !this.logicUndersampled) {
        const l0 = logicNode0 >= 0 && nodeV[logicNode0] >= vTh ? 1 : 0;
        const l1 = logicNode1 >= 0 && nodeV[logicNode1] >= vTh ? 1 : 0;
        const l2 = logicNode2 >= 0 && nodeV[logicNode2] >= vTh ? 1 : 0;
        const l3 = logicNode3 >= 0 && nodeV[logicNode3] >= vTh ? 1 : 0;
        if (!isDynamic && dt > 0) {
          const samplesToPush = Math.max(1, Math.min(8, Math.round(dt / logicSampleDt)));
          for (let k = 0; k < samplesToPush; k++) {
            this.logicChannels[0].push(l0);
            this.logicChannels[1].push(l1);
            this.logicChannels[2].push(l2);
            this.logicChannels[3].push(l3);
          }
        } else {
          this.logicAccum += subDt;
          if (this.logicChannels[0].length === 0) {
            this.logicChannels[0].push(l0);
            this.logicChannels[1].push(l1);
            this.logicChannels[2].push(l2);
            this.logicChannels[3].push(l3);
          }
          while (this.logicAccum >= logicSampleDt) {
            this.logicAccum -= logicSampleDt;
            this.logicChannels[0].push(l0);
            this.logicChannels[1].push(l1);
            this.logicChannels[2].push(l2);
            this.logicChannels[3].push(l3);
          }
        }
      }

      // Record DMM1 & DMM2 AC samples
      if (dmmRedNode >= 0 && dmmBlackNode >= 0) {
        const voltage = nodeV[dmmRedNode] - nodeV[dmmBlackNode];
        this.dmm1State.acBuffer.push(voltage);
        dmmPeak = Math.max(dmmPeak, Math.abs(voltage));
      }
      if (dmm2RedNode >= 0 && dmm2BlackNode >= 0) {
        const voltage = nodeV[dmm2RedNode] - nodeV[dmm2BlackNode];
        this.dmm2State.acBuffer.push(voltage);
        dmm2Peak = Math.max(dmm2Peak, Math.abs(voltage));
      }
    }

    this.simTime += Math.max(0, dt);

    // 5. Extract electrical telemetry & advance thermal / failure / relay / motor ODEs
    this.extractFinalComponentTelemetry(compiled, instruments, subDt, this.simTime);

    const events: ThermalEvent[] = [];
    let anyStructuralStateChange = false;
    let anyThermalDynamic = false;

    for (let i = 0; dt > 0 && i < comps.length; i++) {
      const c = comps[i];
      const off = c.pinOffset;
      const prevSt = this.thermal.getComp(c.id);
      const prevTemp = prevSt?.tempC ?? AMBIENT_TEMP_C;
      const prevRpm = prevSt?.motorRpm ?? 0;

      const vComp = c.pinCount >= 2 ? nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]] : 0;
      let maxLedI: number | undefined;
      if (c.type === 'led') {
        maxLedI = compiled.ledCurrents[i];
      } else if (c.type === 'led_rgb') {
        const b = i * 3;
        maxLedI = Math.max(
          compiled.rgbCurrents[b],
          compiled.rgbCurrents[b + 1],
          compiled.rgbCurrents[b + 2],
        );
      } else if (c.type === 'seven_segment') {
        const b = i * 8;
        let m = 0;
        for (let k = 0; k < 8; k++) {
          if (compiled.segCurrents[b + k] > m) m = compiled.segCurrents[b + k];
        }
        maxLedI = m;
      }

      let icSupplyVoltage: number | undefined;
      if (c.type === 'ic_555') {
        icSupplyVoltage = nodeV[pinNodes[off + 7]] - nodeV[pinNodes[off]];
      } else if (c.type === 'ic_lm358') {
        icSupplyVoltage = nodeV[pinNodes[off + 7]] - nodeV[pinNodes[off + 3]];
      } else if (c.type.startsWith('ic_74hc')) {
        icSupplyVoltage = nodeV[pinNodes[off + 13]] - nodeV[pinNodes[off + 6]];
      }

      const changed = this.thermal.stepComponent(
        c.id,
        c.type,
        dt,
        this.simTime,
        vComp,
        compiled.compCurrents[i],
        compiled.compPowers[i],
        {
          wattage: c.wattage,
          ratedVoltage: c.ratedVoltage,
          ratedCurrent: c.ratedCurrent,
          coilVoltage: c.coilVoltage,
          maxLedChannelCurrent: maxLedI,
          icSupplyVoltage,
        },
        c.anchorHole,
        events,
      );

      if (changed) anyStructuralStateChange = true;

      const nextSt = this.thermal.getComp(c.id)!;
      if (
        Math.abs(nextSt.tempC - prevTemp) > 0.15 ||
        Math.abs(nextSt.motorRpm - prevRpm) > 1.0 ||
        nextSt.failureMode === 'overheating' ||
        nextSt.fuseI2t > 0.001
      ) {
        anyThermalDynamic = true;
      }
    }

    // Wire thermal & short-circuit sparks/melting
    const psuVPre =
      compiled.psuPosNode > 0
        ? nodeV[compiled.psuPosNode] - nodeV[compiled.psuNegNode]
        : 0;
    const psuShortActive =
      instruments.psu.enabled &&
      psuInCC &&
      instruments.psu.voltage >= 1.0 &&
      psuVPre < instruments.psu.voltage * 0.25;

    const wIds = compiled.wireIds;
    const wFrom = compiled.wireFromNode;
    const wTo = compiled.wireToNode;
    for (let i = 0; dt > 0 && i < wIds.length; i++) {
      const a = wFrom[i];
      const b = wTo[i];
      const wCurrent =
        a === b || compiled.wireMelted[i] === 1
          ? 0
          : (nodeV[a] - nodeV[b]) * WIRE_CONDUCTANCE;
      const prevW = this.thermal.getWire(wIds[i]);
      const prevTemp = prevW?.tempC ?? AMBIENT_TEMP_C;

      const meltedNow = this.thermal.stepWire(
        wIds[i],
        compiled.wireFromHoles[i],
        wCurrent,
        compiled.wireMaxCurrent[i],
        psuShortActive,
        dt,
        this.simTime,
        events,
      );
      if (meltedNow) anyStructuralStateChange = true;
      const nextW = this.thermal.getWire(wIds[i])!;
      if (Math.abs(nextW.tempC - prevTemp) > 0.15 || nextW.shorted) {
        anyThermalDynamic = true;
      }
    }

    // If a relay switched or component/fuse/wire failed/blew during this step,
    // immediately recompile G_static and re-solve once so telemetry reflects the new state right away!
    if (anyStructuralStateChange) {
      this.compiled = compileCircuitAot(
        circuit,
        instruments,
        probes,
        this.thermal,
        topology,
        topoHash,
      );
      compiled = this.compiled;
      nodeV = compiled.nodeV;
      pinNodes = compiled.pinNodes;
      comps = compiled.components;
      this.warmStartNodeV(compiled);

      const postStep = this.solveSubstepAot(compiled, instruments, subDt, this.simTime);
      psuCurrent = postStep.psuCurrent;
      psuInCC = postStep.psuInCC;
      psu2Current = postStep.psu2Current;
      psu2InCC = postStep.psu2InCC;
      this.extractFinalComponentTelemetry(compiled, instruments, subDt, this.simTime);
    }

    // Save warm-start voltages by stripId
    for (let n = 1; n < topology.nodeCount; n++) {
      const strips = topology.nodeToStrips[n];
      if (strips) {
        const vn = nodeV[n];
        for (let k = 0; k < strips.length; k++) {
          this.prevStripVoltages.set(strips[k], vn);
        }
      }
    }
    if (compiled.psuPosNode > 0) this.prevPsuVoltage = nodeV[compiled.psuPosNode];
    if (compiled.psu2PosNode > 0) this.prevPsu2Voltage = nodeV[compiled.psu2PosNode];

    // 6. Build output maps & telemetry
    const nodeVoltages: Record<HoleId, number> = this.compactOutput ? {} : { ...compiled.baseNodeVoltages };
    const activeHoles = compiled.activeHoles;
    const activeHoleNodes = compiled.activeHoleNodes;
    for (let i = 0; !this.compactOutput && i < activeHoles.length; i++) {
      nodeVoltages[activeHoles[i]] = nodeV[activeHoleNodes[i]];
    }

    const wireCurrents: Record<string, number> = {};
    const wireTelemetry: Record<string, WireTelemetry> = {};
    for (let i = 0; i < compiled.wireIds.length; i++) {
      const wid = compiled.wireIds[i];
      const a = compiled.wireFromNode[i];
      const b = compiled.wireToNode[i];
      const cur =
        a === b || compiled.wireMelted[i] === 1
          ? 0
          : (nodeV[a] - nodeV[b]) * WIRE_CONDUCTANCE;
      wireCurrents[wid] = cur;
      const ws = this.thermal.getWire(wid);
      wireTelemetry[wid] = {
        current: cur,
        temperatureC: ws?.tempC ?? AMBIENT_TEMP_C,
        thermalStress: ws?.stress ?? 0,
        shorted: ws?.shorted ?? false,
        melted: ws?.melted ?? false,
      };
    }

    // Build PSU CH1 & CH2 telemetry
    const psuV =
      compiled.psuPosNode > 0
        ? nodeV[compiled.psuPosNode] - nodeV[compiled.psuNegNode]
        : 0;
    const psuTelemetry: PsuTelemetry = {
      actualVoltage: instruments.psu.enabled && compiled.hasPsu ? Math.max(0, psuV) : 0,
      actualCurrent: instruments.psu.enabled && compiled.hasPsu ? Math.max(0, psuCurrent) : 0,
      mode: !instruments.psu.enabled || !compiled.hasPsu ? 'OFF' : psuInCC ? 'CC' : 'CV',
      power:
        instruments.psu.enabled && compiled.hasPsu ? Math.max(0, psuV * psuCurrent) : 0,
    };

    const psu2V =
      compiled.psu2PosNode > 0
        ? nodeV[compiled.psu2PosNode] - nodeV[compiled.psu2NegNode]
        : 0;
    const psu2Enabled = Boolean(instruments.psu2?.enabled) && compiled.hasPsu2;
    const psu2Telemetry: PsuTelemetry = {
      actualVoltage: psu2Enabled ? Math.max(0, psu2V) : 0,
      actualCurrent: psu2Enabled ? Math.max(0, psu2Current) : 0,
      mode: !psu2Enabled ? 'OFF' : psu2InCC ? 'CC' : 'CV',
      power: psu2Enabled ? Math.max(0, psu2V * psu2Current) : 0,
    };

    // Build component telemetry & Spanish diagnostics
    const componentTelemetry: Record<string, ComponentTelemetry> = {};
    const diagnostics: DiagnosticMessage[] = [];
    let maxBuzzerFreq = 0;

    if (
      psuTelemetry.mode === 'CC' &&
      instruments.psu.voltage >= 1.0 &&
      psuTelemetry.actualVoltage < instruments.psu.voltage * 0.25
    ) {
      diagnostics.push({
        id: 'diag-psu-short',
        severity: 'error',
        message: `Cortocircuito detectado en PSU CH1: corriente limitada en CC (${(psuTelemetry.actualCurrent * 1000).toFixed(0)} mA máx.).`,
      });
    }
    if (
      psu2Telemetry.mode === 'CC' &&
      (instruments.psu2?.voltage ?? 0) >= 1.0 &&
      psu2Telemetry.actualVoltage < (instruments.psu2?.voltage ?? 0) * 0.25
    ) {
      diagnostics.push({
        id: 'diag-psu2-short',
        severity: 'error',
        message: `Cortocircuito detectado en PSU CH2: corriente limitada en CC (${(psu2Telemetry.actualCurrent * 1000).toFixed(0)} mA máx.).`,
      });
    }

    for (const [wid, wt] of Object.entries(wireTelemetry)) {
      if (wt.melted) {
        diagnostics.push({
          id: `diag-wire-melt-${wid}`, wireId: wid,
          severity: 'error',
          message: `Cable fundido por cortocircuito extremo (${wt.temperatureC.toFixed(0)} °C). Usa «Reparar» para restaurar.`,
        });
      } else if (wt.shorted) {
        diagnostics.push({
          id: `diag-wire-short-${wid}`, wireId: wid,
          severity: 'warning',
          message: `Cortocircuito activo en cable (${Math.abs(wt.current).toFixed(2)} A · ${wt.temperatureC.toFixed(0)} °C).`,
        });
      }
    }

    const stripConn = compiled.stripConnectionCount;
    for (let i = 0; i < comps.length; i++) {
      const comp = comps[i];
      const pinVoltages: Record<string, number> = {};
      const pIds = comp.pinIds;
      const pVals = comp.pinNodeValues;
      for (let p = 0; p < pIds.length; p++) {
        pinVoltages[pIds[p]] = nodeV[pVals[p]];
      }

      const current = compiled.compCurrents[i];
      const power = compiled.compPowers[i];
      const voltageDrop = pVals.length >= 2 ? nodeV[pVals[0]] - nodeV[pVals[1]] : 0;
      const th = this.thermal.getComp(comp.id);
      const temperatureC = th?.tempC ?? AMBIENT_TEMP_C;
      const thermalStress = th?.stress ?? 0;
      const failureMode = th?.failureMode ?? 'none';

      let status: ComponentStatus = 'ok';
      let statusMessage: string | undefined;
      let brightness: number | undefined;
      let rgbBrightness: [number, number, number] | undefined;
      let segmentStates: boolean[] | undefined;
      let segmentBrightness: number[] | undefined;
      let chargeRatio: number | undefined;
      let buzzerFreq: number | undefined;
      let motorRpm: number | undefined;
      let relayEngaged: boolean | undefined;
      let icState: Record<string, unknown> | undefined;

      // Map physical failure mode to status + Spanish diagnostics
      if (failureMode === 'exploded') {
        status = 'burned';
        statusMessage = `¡Explotado! (${temperatureC.toFixed(0)} °C)`;
        diagnostics.push({
          id: `diag-exp-${comp.id}`,
          severity: 'error',
          componentId: comp.id,
          message: `¡EXPLOSIÓN en ${comp.label}! Componente quemado y destruido por sobrecarga o polaridad invertida. Usa «Reparar».`,
        });
      } else if (failureMode === 'blown') {
        status = 'burned';
        statusMessage = `Fusible fundido (> ${(comp.ratedCurrent * 1000).toFixed(0)} mA)`;
        diagnostics.push({
          id: `diag-fuse-${comp.id}`,
          severity: 'error',
          componentId: comp.id,
          message: `Fusible ${comp.label} fundido por sobrecorriente (límite ${(comp.ratedCurrent * 1000).toFixed(0)} mA). Circuito abierto.`,
        });
      } else if (failureMode === 'burned') {
        status = 'burned';
        statusMessage =
          comp.type === 'led'
            ? 'LED quemado por sobrecorriente (> 45 mA)'
            : `Quemado por sobrecarga térmica (${temperatureC.toFixed(0)} °C)`;
        diagnostics.push({
          id: `diag-burn-${comp.id}`,
          severity: 'error',
          componentId: comp.id,
          message: `${comp.label} quemado por sobrecorriente o exceso de potencia. Usa «Reparar».`,
        });
      } else if (failureMode === 'overheating') {
        status = 'warning';
        statusMessage = `Sobrecalentamiento (${temperatureC.toFixed(0)} °C)`;
      }

      if (comp.type === 'led') {
        const iLed = compiled.ledCurrents[i];
        brightness = isFailurePermanent(failureMode) ? 0 : ledCurrentToBrightness(iLed);
        if (!isFailurePermanent(failureMode) && iLed > 0.025) {
          status = 'warning';
          statusMessage = `Sobrecorriente en LED (${(iLed * 1000).toFixed(1)} mA > 25 mA)`;
          diagnostics.push({
            id: `diag-led-warn-${comp.id}`,
            severity: 'warning',
            componentId: comp.id,
            message: `Sobrecorriente en ${comp.label} (${(iLed * 1000).toFixed(1)} mA). Aumenta la resistencia limitadora.`,
          });
        }
      } else if (comp.type === 'led_rgb') {
        const base = i * 3;
        const iR = compiled.rgbCurrents[base];
        const iG = compiled.rgbCurrents[base + 1];
        const iB = compiled.rgbCurrents[base + 2];
        rgbBrightness = isFailurePermanent(failureMode)
          ? [0, 0, 0]
          : [
              ledCurrentToBrightness(iR),
              ledCurrentToBrightness(iG),
              ledCurrentToBrightness(iB),
            ];
        const maxCh = Math.max(iR, iG, iB);
        if (!isFailurePermanent(failureMode) && maxCh > 0.025) {
          status = 'warning';
          statusMessage = `Sobrecorriente en canal RGB (${(maxCh * 1000).toFixed(1)} mA)`;
          diagnostics.push({
            id: `diag-rgb-warn-${comp.id}`,
            severity: 'warning',
            componentId: comp.id,
            message: `Sobrecorriente en ${comp.label} (${(maxCh * 1000).toFixed(1)} mA).`,
          });
        }
      } else if (comp.type === 'seven_segment') {
        const base = i * 8;
        segmentBrightness = new Array<number>(8);
        segmentStates = new Array<boolean>(8);
        const dead = isFailurePermanent(failureMode);
        for (let k = 0; k < 8; k++) {
          const iSeg = dead ? 0 : compiled.segCurrents[base + k];
          segmentBrightness[k] = ledCurrentToBrightness(iSeg);
          segmentStates[k] = iSeg > 0.001;
        }
      } else if (
        comp.type === 'capacitor_ceramic' ||
        comp.type === 'capacitor_electrolytic'
      ) {
        const vCap = nodeV[pinNodes[comp.pinOffset]] - nodeV[pinNodes[comp.pinOffset + 1]];
        const vRef = Math.max(5, instruments.psu.voltage || 5);
        chargeRatio = isFailurePermanent(failureMode)
          ? 0
          : Math.max(-1, Math.min(1, vCap / vRef));
        if (comp.type === 'capacitor_electrolytic' && !isFailurePermanent(failureMode)) {
          if (vCap < -0.5) {
            status = 'warning';
            statusMessage = `Polaridad invertida (${vCap.toFixed(2)} V · ${temperatureC.toFixed(0)} °C)`;
            diagnostics.push({
              id: `diag-cap-rev-${comp.id}`,
              severity: 'warning',
              componentId: comp.id,
              message: `Polaridad invertida en condensador electrolítico ${comp.label} (${vCap.toFixed(2)} V). ¡Riesgo de explosión!`,
            });
          } else if (vCap > comp.ratedVoltage * 1.15) {
            status = 'warning';
            statusMessage = `Sobretensión (${vCap.toFixed(1)} V > ${comp.ratedVoltage} V)`;
            diagnostics.push({
              id: `diag-cap-ov-${comp.id}`,
              severity: 'warning',
              componentId: comp.id,
              message: `Sobretensión en ${comp.label} (${vCap.toFixed(1)} V > ${comp.ratedVoltage} V máx.). ¡Riesgo de explosión!`,
            });
          }
        }
      } else if (comp.type === 'resistor') {
        if (!isFailurePermanent(failureMode) && power > comp.wattage) {
          status = 'warning';
          statusMessage = `Exceso de potencia (${(power * 1000).toFixed(0)} mW > ${(comp.wattage * 1000).toFixed(0)} mW · ${temperatureC.toFixed(0)} °C)`;
          diagnostics.push({
            id: `diag-res-warn-${comp.id}`,
            severity: 'warning',
            componentId: comp.id,
            message: `Exceso de potencia en resistencia ${comp.label} (${(power * 1000).toFixed(0)} mW > ${(comp.wattage * 1000).toFixed(0)} mW).`,
          });
        }
      } else if (comp.type === 'dc_motor') {
        motorRpm = th?.motorRpm ?? 0;
      } else if (comp.type === 'relay_spdt') {
        relayEngaged = !isFailurePermanent(failureMode) && Boolean(th?.relayEngaged);
      } else if (comp.type === 'buzzer') {
        const vBz = nodeV[pinNodes[comp.pinOffset]] - nodeV[pinNodes[comp.pinOffset + 1]];
        const tracker = this.buzzerTrackers.get(comp.id);
        if (tracker && tracker.measuredFreq >= 40) {
          buzzerFreq = tracker.measuredFreq;
        } else if (Math.abs(vBz) >= 1.8) {
          buzzerFreq = comp.buzzerFreq;
        } else {
          buzzerFreq = 0;
        }
        if (buzzerFreq > maxBuzzerFreq) maxBuzzerFreq = buzzerFreq;
      } else if (comp.type === 'battery_9v') {
        if (Math.abs(current) > 5.0) {
          status = 'short';
          statusMessage = 'Cortocircuito en batería';
          diagnostics.push({
            id: `diag-bat-short-${comp.id}`,
            severity: 'error',
            componentId: comp.id,
            message: `Cortocircuito detectado en ${comp.label} (${current.toFixed(1)} A).`,
          });
        }
      } else if (comp.type === 'ic_555') {
        const st = this.ic555States.get(comp.id);
        const powered = !comp.isFailed && compiled.unpoweredIcFlags[i] === 0;
        icState = {
          powered,
          outputHigh: powered && Boolean(st?.outputHigh),
          vCtrl: nodeV[pinNodes[comp.pinOffset + 4]],
        };
        if (!powered && !comp.isFailed && instruments.psu.enabled) {
          diagnostics.push({
            id: `diag-ic-pwr-${comp.id}`,
            severity: 'info',
            componentId: comp.id,
            message: `${comp.label} sin alimentación suficiente (verifica conexiones VCC y GND).`,
          });
        }
      } else if (comp.type === 'ic_lm358') {
        const powered = !comp.isFailed && compiled.unpoweredIcFlags[i] === 0;
        icState = {
          powered,
          out1: nodeV[pinNodes[comp.pinOffset]],
          out2: nodeV[pinNodes[comp.pinOffset + 6]],
        };
        if (!powered && !comp.isFailed && instruments.psu.enabled) {
          diagnostics.push({
            id: `diag-ic-pwr-${comp.id}`,
            severity: 'info',
            componentId: comp.id,
            message: `${comp.label} sin alimentación suficiente (verifica conexiones VCC y GND).`,
          });
        }
      } else if (comp.type.startsWith('ic_74hc')) {
        const powered = !comp.isFailed && compiled.unpoweredIcFlags[i] === 0;
        icState = { powered };
        const flipFlop = this.flipFlopStates.get(comp.id);
        if (powered && flipFlop?.some((channel) => channel.bothAsserted)) {
          diagnostics.push({
            id: `diag-flip-flop-control-${comp.id}`,
            severity: 'warning',
            componentId: comp.id,
            message: `${comp.label}: /PRE y /CLR están activos a la vez. Ambas salidas quedan en alto.`,
          });
        }
        if (!powered && !comp.isFailed && instruments.psu.enabled) {
          diagnostics.push({
            id: `diag-ic-pwr-${comp.id}`,
            severity: 'info',
            componentId: comp.id,
            message: `${comp.label} sin alimentación suficiente (verifica conexiones VCC y GND).`,
          });
        }
      }

      // Floating component check
      if (
        comps.length > 1 &&
        pVals.length >= 2 &&
        comp.type !== 'power_rail_source' &&
        comp.type !== 'func_gen_source'
      ) {
        let allIsolated = true;
        for (let p = 0; p < pVals.length; p++) {
          const strips = topology.nodeToStrips[pVals[p]];
          if (strips && strips.length > 0 && (stripConn.get(strips[0]) ?? 0) > 1) {
            allIsolated = false;
            break;
          }
        }
        if (allIsolated) {
          diagnostics.push({
            id: `diag-float-${comp.id}`,
            severity: 'info',
            componentId: comp.id,
            message: `Nodo flotante: ${comp.label} no está conectado al resto del circuito.`,
          });
        }
      }

      componentTelemetry[comp.id] = {
        pinVoltages,
        current,
        voltageDrop,
        power,
        status,
        temperatureC,
        thermalStress,
        failureMode,
        ...(statusMessage ? { statusMessage } : {}),
        ...(brightness !== undefined ? { brightness } : {}),
        ...(rgbBrightness ? { rgbBrightness } : {}),
        ...(segmentStates ? { segmentStates } : {}),
        ...(segmentBrightness ? { segmentBrightness } : {}),
        ...(chargeRatio !== undefined ? { chargeRatio } : {}),
        ...(buzzerFreq !== undefined ? { buzzerFreq } : {}),
        ...(motorRpm !== undefined ? { motorRpm } : {}),
        ...(relayEngaged !== undefined ? { relayEngaged } : {}),
        ...(icState ? { icState } : {}),
      };
    }

    const multimeterReading = this.computeDmmChannelReading(
      this.dmm1State,
      instruments.multimeter,
      circuit,
      topology,
      probes.multimeter.redHole,
      probes.multimeter.blackHole,
      nodeV,
      dmmRedNode,
      dmmBlackNode,
      dmmPeak,
    );

    const multimeter2Reading = instruments.multimeter2
      ? this.computeDmmChannelReading(
          this.dmm2State,
          instruments.multimeter2,
          circuit,
          topology,
          probes.multimeter2?.redHole ?? null,
          probes.multimeter2?.blackHole ?? null,
          nodeV,
          dmm2RedNode,
          dmm2BlackNode,
          dmm2Peak,
        )
      : undefined;

    // Optional direct-mode audio synth (in worker mode, workerClient routes SFX on main thread)
    this.audioSynth.updateBuzzer(maxBuzzerFreq);
    this.audioSynth.updateContinuityBeep(
      (instruments.multimeter.soundEnabled && multimeterReading.continuityBeep) || Boolean(instruments.multimeter2?.soundEnabled && multimeter2Reading?.continuityBeep),
    );
    for (let i = 0; i < events.length; i++) {
      this.audioSynth.playThermalEvent(events[i]);
    }

    const scopeBuffer = this.buildScopeBuffer(instruments, scopeNodes);
    const logicBuffer = this.buildLogicBuffer(
      instruments,
      probes,
      nodeV,
      logicNode0,
      logicNode1,
      logicNode2,
      logicNode3,
      logicSampleDt,
    );

    const result: SimulationResult = {
      nodeVoltages,
      holeToNet: topology.holeToNet,
      wireCurrents,
      wireTelemetry,
      componentTelemetry,
      psuTelemetry,
      psu2Telemetry,
      multimeterReading,
      multimeter2Reading,
      scopeBuffer,
      logicBuffer,
      diagnostics,
      events,
      hasDamagedParts: this.thermal.hasAnyDamagedParts(),
      simTime: this.simTime,
      converged: allConverged,
      steadyState: false,
    };

    // Detect DC steady-state settlement for future ~0.02 ms bypass
    if (
      allConverged &&
      !hasActiveFuncGen &&
      !compiled.hasOscillator &&
      !anyThermalDynamic &&
      !anyStructuralStateChange &&
      events.length === 0 &&
      (!compiled.hasReactive || maxReactiveDelta < 1e-6)
    ) {
      this.dcSettled = true;
      this.cachedSteadyResult = result;
    }

    return result;
  }

  private warmStartNodeV(compiled: CompiledCircuit): void {
    const nodeV = compiled.nodeV;
    const topology = compiled.topology;
    nodeV[0] = 0;
    for (let n = 1; n < topology.nodeCount; n++) {
      const strips = topology.nodeToStrips[n];
      nodeV[n] = strips && strips.length > 0 ? (this.prevStripVoltages.get(strips[0]) ?? 0) : 0;
    }
    if (compiled.psuPosNode > 0) nodeV[compiled.psuPosNode] = this.prevPsuVoltage;
    if (compiled.psu2PosNode > 0) nodeV[compiled.psu2PosNode] = this.prevPsu2Voltage;
  }

  /**
   * Zero-allocation AOT Newton-Raphson substep solver.
   */
  private solveSubstepAot(
    compiled: CompiledCircuit,
    instruments: InstrumentConfig,
    subDt: number,
    simTime: number,
  ): {
    converged: boolean;
    psuCurrent: number;
    psuInCC: boolean;
    psu2Current: number;
    psu2InCC: boolean;
  } {
    const unknownCount = compiled.unknownCount;
    const nodeV = compiled.nodeV;
    const pinNodes = compiled.pinNodes;
    const comps = compiled.components;
    const juncPrev = compiled.juncPrev;

    const maxIters = compiled.hasNonlinear ? MAX_NR_ITERATIONS : 1;
    const minIters = compiled.hasOpAmp ? 2 : compiled.hasNonlinear ? 1 : 0;

    let converged = true;
    let psuCurrent = 0;
    let psuInCC = false;
    let psu2Current = 0;
    let psu2InCC = false;

    const capIdx = compiled.capIndices;
    const indIdx = compiled.indIndices;
    const funcGenIdx = compiled.funcGenIndices;
    const diodeIdx = compiled.diodeIndices;
    const zenerIdx = compiled.zenerIndices;
    const ledIdx = compiled.ledIndices;
    const rgbIdx = compiled.rgbIndices;
    const sevenSegIdx = compiled.sevenSegIndices;
    const bjtNpnIdx = compiled.bjtNpnIndices;
    const bjtPnpIdx = compiled.bjtPnpIndices;
    const mosfetIdx = compiled.mosfetIndices;
    const ic555Idx = compiled.ic555Indices;
    const lm358Idx = compiled.lm358Indices;
    const logic74Idx = compiled.logic74Indices;

    const fgEnabled = instruments.funcGen.enabled;
    const fgVoltage =
      fgEnabled && compiled.hasFuncGen
        ? evaluateWaveform(
            instruments.funcGen.waveform,
            simTime,
            instruments.funcGen.frequency,
            instruments.funcGen.amplitude,
            instruments.funcGen.offset,
            instruments.funcGen.dutyCycle,
          )
        : 0;

    const psu2Cfg = instruments.psu2;
    let juncSeeded = false;

    for (let iter = 0; iter < maxIters; iter++) {
      const useLimiting = iter > 0;
      let anyJunctionLimited = false;

      // Single memcpy of pre-stamped G_static & b_static
      this.mna.loadStatic(compiled.gStatic, compiled.bStatic);

      // Bench PSU CH1 CV/CC nonlinear stamp
      if (compiled.psuPosNode > 0 && instruments.psu.enabled) {
        const vDiff = nodeV[compiled.psuPosNode] - nodeV[compiled.psuNegNode];
        const psuEval = stampBenchPsu(
          this.mna,
          compiled.psuPosNode,
          compiled.psuNegNode,
          vDiff,
          instruments.psu.voltage,
          instruments.psu.currentLimit,
        );
        psuCurrent = psuEval.current;
        psuInCC = psuEval.inCC;
      }

      // Bench PSU CH2 CV/CC nonlinear stamp
      if (compiled.psu2PosNode > 0 && psu2Cfg?.enabled) {
        const vDiff2 = nodeV[compiled.psu2PosNode] - nodeV[compiled.psu2NegNode];
        const psu2Eval = stampBenchPsu(
          this.mna,
          compiled.psu2PosNode,
          compiled.psu2NegNode,
          vDiff2,
          psu2Cfg.voltage,
          psu2Cfg.currentLimit,
        );
        psu2Current = psu2Eval.current;
        psu2InCC = psu2Eval.inCC;
      }

      // Capacitors (skip failed/exploded)
      for (let k = 0; k < capIdx.length; k++) {
        const comp = comps[capIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const vPrev = this.capVoltages.get(comp.id) ?? 0;
        this.mna.stampCapacitor(pinNodes[off], pinNodes[off + 1], comp.capacitance, subDt, vPrev);
      }

      // Inductors
      for (let k = 0; k < indIdx.length; k++) {
        const ci = indIdx[k];
        const comp = comps[ci];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const iPrev = this.indCurrents.get(comp.id) ?? 0;
        const res = this.mna.stampInductor(
          pinNodes[off],
          pinNodes[off + 1],
          comp.inductance,
          subDt,
          iPrev,
          0.5,
        );
        compiled.indGEq[ci] = res.gEq;
        compiled.indIHist[ci] = res.iHist;
      }

      // Function Generator components
      for (let k = 0; k < funcGenIdx.length; k++) {
        const comp = comps[funcGenIdx[k]];
        const off = comp.pinOffset;
        if (fgEnabled) {
          this.mna.stampVoltageSourceThevenin(pinNodes[off], pinNodes[off + 1], fgVoltage, 1.0);
        } else {
          this.mna.stampResistor(pinNodes[off], pinNodes[off + 1], 1e6);
        }
      }

      // Draggable Function Generator probes (AWG OUT / GND)
      if (compiled.fgProbeOutNode >= 0) {
        if (fgEnabled) {
          this.mna.stampVoltageSourceThevenin(
            compiled.fgProbeOutNode,
            compiled.fgProbeGndNode,
            fgVoltage,
            1.0,
          );
        } else {
          this.mna.stampResistor(compiled.fgProbeOutNode, compiled.fgProbeGndNode, 1e6);
        }
      }

      // Diodes (1N4007)
      for (let k = 0; k < diodeIdx.length; k++) {
        const comp = comps[diodeIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nA = pinNodes[off];
        const nK = pinNodes[off + 1];
        const vRaw = nodeV[nA] - nodeV[nK];
        const jSlot = comp.juncOffset;
        const vOld = juncSeeded ? juncPrev[jSlot] : vRaw;
        const ev = stampDiode(this.mna, nA, nK, vRaw, vOld, SILICON_DIODE_PARAMS, useLimiting);
        juncPrev[jSlot] = ev.vLimited;
        if (ev.limited) anyJunctionLimited = true;
      }

      // Zener Diodes
      for (let k = 0; k < zenerIdx.length; k++) {
        const comp = comps[zenerIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nA = pinNodes[off];
        const nK = pinNodes[off + 1];
        const vRaw = nodeV[nA] - nodeV[nK];
        const jSlot = comp.juncOffset;
        const vOld = juncSeeded ? juncPrev[jSlot] : vRaw;
        const ev = stampZener(this.mna, nA, nK, vRaw, vOld, comp.vZener, useLimiting);
        juncPrev[jSlot] = ev.vLimited;
        if (ev.limited) anyJunctionLimited = true;
      }

      // Single LEDs
      for (let k = 0; k < ledIdx.length; k++) {
        const comp = comps[ledIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nA = pinNodes[off];
        const nK = pinNodes[off + 1];
        const vRaw = nodeV[nA] - nodeV[nK];
        const jSlot = comp.juncOffset;
        const vOld = juncSeeded ? juncPrev[jSlot] : vRaw;
        const ev = stampDiode(this.mna, nA, nK, vRaw, vOld, comp.ledParams!, useLimiting);
        juncPrev[jSlot] = ev.vLimited;
        if (ev.limited) anyJunctionLimited = true;
      }

      // RGB LEDs
      for (let k = 0; k < rgbIdx.length; k++) {
        const comp = comps[rgbIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nCom = pinNodes[off + 3];
        const ca = comp.commonAnode;
        const jBase = comp.juncOffset;
        for (let ch = 0; ch < 3; ch++) {
          const nPin = pinNodes[off + ch];
          const nA = ca ? nCom : nPin;
          const nK = ca ? nPin : nCom;
          const vRaw = nodeV[nA] - nodeV[nK];
          const jSlot = jBase + ch;
          const vOld = juncSeeded ? juncPrev[jSlot] : vRaw;
          const params = ch === 0 ? RGB_RED_PARAMS : ch === 1 ? RGB_GREEN_PARAMS : RGB_BLUE_PARAMS;
          const ev = stampDiode(this.mna, nA, nK, vRaw, vOld, params, useLimiting);
          juncPrev[jSlot] = ev.vLimited;
          if (ev.limited) anyJunctionLimited = true;
        }
      }

      // 7-Segment Displays
      for (let k = 0; k < sevenSegIdx.length; k++) {
        const comp = comps[sevenSegIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nCom1 = pinNodes[off + 8];
        const ca = comp.commonAnode;
        const params = comp.ledParams!;
        const jBase = comp.juncOffset;
        for (let seg = 0; seg < 8; seg++) {
          const nSeg = pinNodes[off + seg];
          const nA = ca ? nCom1 : nSeg;
          const nK = ca ? nSeg : nCom1;
          const vRaw = nodeV[nA] - nodeV[nK];
          const jSlot = jBase + seg;
          const vOld = juncSeeded ? juncPrev[jSlot] : vRaw;
          const ev = stampDiode(this.mna, nA, nK, vRaw, vOld, params, useLimiting);
          juncPrev[jSlot] = ev.vLimited;
          if (ev.limited) anyJunctionLimited = true;
        }
      }

      // BJT NPN
      for (let k = 0; k < bjtNpnIdx.length; k++) {
        const comp = comps[bjtNpnIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nC = pinNodes[off];
        const nB = pinNodes[off + 1];
        const nE = pinNodes[off + 2];
        const vBeRaw = nodeV[nB] - nodeV[nE];
        const vBcRaw = nodeV[nB] - nodeV[nC];
        const jSlot = comp.juncOffset;
        const ev = stampBjtNpn(
          this.mna,
          nC,
          nB,
          nE,
          vBeRaw,
          vBcRaw,
          juncSeeded ? juncPrev[jSlot] : vBeRaw,
          juncSeeded ? juncPrev[jSlot + 1] : vBcRaw,
          comp.beta,
          useLimiting,
        );
        juncPrev[jSlot] = ev.vBeLimited;
        juncPrev[jSlot + 1] = ev.vBcLimited;
        if (ev.limited) anyJunctionLimited = true;
      }

      // BJT PNP
      for (let k = 0; k < bjtPnpIdx.length; k++) {
        const comp = comps[bjtPnpIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nC = pinNodes[off];
        const nB = pinNodes[off + 1];
        const nE = pinNodes[off + 2];
        const vEbRaw = nodeV[nE] - nodeV[nB];
        const vCbRaw = nodeV[nC] - nodeV[nB];
        const jSlot = comp.juncOffset;
        const ev = stampBjtPnp(
          this.mna,
          nC,
          nB,
          nE,
          vEbRaw,
          vCbRaw,
          juncSeeded ? juncPrev[jSlot] : vEbRaw,
          juncSeeded ? juncPrev[jSlot + 1] : vCbRaw,
          comp.beta,
          useLimiting,
        );
        juncPrev[jSlot] = ev.vBeLimited;
        juncPrev[jSlot + 1] = ev.vBcLimited;
        if (ev.limited) anyJunctionLimited = true;
      }

      // N-Channel MOSFET
      for (let k = 0; k < mosfetIdx.length; k++) {
        const comp = comps[mosfetIdx[k]];
        if (comp.isFailed) continue;
        const off = comp.pinOffset;
        const nG = pinNodes[off];
        const nD = pinNodes[off + 1];
        const nS = pinNodes[off + 2];
        stampMosfetN(this.mna, nG, nD, nS, nodeV[nG], nodeV[nD], nodeV[nS], comp.vThreshold);
      }

      // NE555 Dynamic output & discharge stages
      for (let k = 0; k < ic555Idx.length; k++) {
        const ci = ic555Idx[k];
        const comp = comps[ci];
        if (comp.isFailed) {
          compiled.unpoweredIcFlags[ci] = 1;
          continue;
        }
        let st = this.ic555States.get(comp.id);
        if (!st) {
          st = { outputHigh: false };
          this.ic555States.set(comp.id, st);
        }
        const powered = stampIc555DynamicFast(this.mna, pinNodes, comp.pinOffset, nodeV, st);
        compiled.unpoweredIcFlags[ci] = powered ? 0 : 1;
      }

      // LM358 Dual Op-Amp
      for (let k = 0; k < lm358Idx.length; k++) {
        const ci = lm358Idx[k];
        const comp = comps[ci];
        if (comp.isFailed) {
          compiled.unpoweredIcFlags[ci] = 1;
          continue;
        }
        const powered = stampIcLm358Fast(this.mna, pinNodes, comp.pinOffset, nodeV, iter <= 1);
        compiled.unpoweredIcFlags[ci] = powered ? 0 : 1;
      }

      // 74HC Digital Logic ICs
      for (let k = 0; k < logic74Idx.length; k++) {
        const ci = logic74Idx[k];
        const comp = comps[ci];
        if (comp.isFailed) {
          compiled.unpoweredIcFlags[ci] = 1;
          continue;
        }
        const powered = stampIc74hcFast(comp.type, this.mna, pinNodes, comp.pinOffset, nodeV);
        compiled.unpoweredIcFlags[ci] = powered ? 0 : 1;
      }

      for (const index of compiled.flipFlopIndices) {
        const part = comps[index];
        if (part.isFailed) {
          compiled.unpoweredIcFlags[index] = 1;
          continue;
        }
        let state = this.flipFlopStates.get(part.id);
        if (!state) {
          state = createIc74hc74State();
          this.flipFlopStates.set(part.id, state);
        }
        const powered = stampIc74hc74(this.mna, pinNodes, part.pinOffset, nodeV, state);
        compiled.unpoweredIcFlags[index] = powered ? 0 : 1;
      }

      juncSeeded = true;

      if (!this.mna.solve()) {
        converged = false;
        break;
      }

      let maxDelta = 0;
      const damp = iter >= 18 ? 0.5 : 1.0;
      const x = this.mna.x;
      for (let i = 0; i < unknownCount; i++) {
        const solvedVal = x[i];
        const prevVal = nodeV[i + 1];
        const delta = Math.abs(solvedVal - prevVal);
        if (delta > maxDelta) maxDelta = delta;
        nodeV[i + 1] = prevVal + damp * (solvedVal - prevVal);
      }

      if (!anyJunctionLimited && maxDelta < NR_TOLERANCE && iter >= minIters) {
        converged = true;
        break;
      }
      if (iter === maxIters - 1) {
        converged = !anyJunctionLimited && maxDelta < 1e-3;
      }
    }

    if (compiled.psuPosNode > 0 && instruments.psu.enabled) {
      const ev = evaluateBenchPsu(
        nodeV[compiled.psuPosNode] - nodeV[compiled.psuNegNode],
        instruments.psu.voltage,
        instruments.psu.currentLimit,
      );
      psuCurrent = ev.current;
      psuInCC = ev.inCC;
    }

    if (compiled.psu2PosNode > 0 && psu2Cfg?.enabled) {
      const ev2 = evaluateBenchPsu(
        nodeV[compiled.psu2PosNode] - nodeV[compiled.psu2NegNode],
        psu2Cfg.voltage,
        psu2Cfg.currentLimit,
      );
      psu2Current = ev2.current;
      psu2InCC = ev2.inCC;
    }

    return { converged, psuCurrent, psuInCC, psu2Current, psu2InCC };
  }

  private extractFinalComponentTelemetry(
    compiled: CompiledCircuit,
    instruments: InstrumentConfig,
    subDt: number,
    simTime: number,
  ): void {
    const nodeV = compiled.nodeV;
    const pinNodes = compiled.pinNodes;
    const comps = compiled.components;
    const safeDt = Math.max(1e-9, subDt);

    for (let i = 0; i < comps.length; i++) {
      const c = comps[i];
      const off = c.pinOffset;

      if (c.isFailed) {
        compiled.compCurrents[i] = 0;
        compiled.compPowers[i] = 0;
        compiled.ledCurrents[i] = 0;
        continue;
      }

      switch (c.type) {
        case 'resistor': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / c.resistance;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'potentiometer': {
          const rA = Math.max(0.1, c.wiper * c.resistance);
          const rB = Math.max(0.1, (1 - c.wiper) * c.resistance);
          const v12 = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const v23 = nodeV[pinNodes[off + 1]] - nodeV[pinNodes[off + 2]];
          const iA = v12 / rA;
          const iB = v23 / rB;
          compiled.compCurrents[i] = Math.max(Math.abs(iA), Math.abs(iB));
          compiled.compPowers[i] = Math.abs(v12 * iA) + Math.abs(v23 * iB);
          break;
        }
        case 'ldr': {
          const r = computeLdrResistance(c.lightLevel);
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / r;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'thermistor': {
          const r = computeThermistorResistance(c.temperature, c.resistance);
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / r;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'fuse': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / 0.05;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'dc_motor': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / 15.0;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'relay_spdt': {
          const vCoil = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const iCoil = vCoil / 70.0;
          compiled.compCurrents[i] = iCoil;
          compiled.compPowers[i] = Math.abs(vCoil * iCoil);
          break;
        }
        case 'capacitor_ceramic':
        case 'capacitor_electrolytic': {
          const vNew = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const vPrev = this.capVoltages.get(c.id) ?? vNew;
          const cur = (c.capacitance / safeDt) * (vNew - vPrev);
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(vNew * cur);
          break;
        }
        case 'inductor': {
          const vNew = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const iNew = compiled.indNewI[i];
          compiled.compCurrents[i] = iNew;
          compiled.compPowers[i] = Math.abs(vNew * iNew);
          break;
        }
        case 'pushbutton': {
          const rSw = c.pressed ? 0.05 : 1e8;
          const vA = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 2]];
          const vB = nodeV[pinNodes[off + 1]] - nodeV[pinNodes[off + 3]];
          const cur = (vA + vB) / rSw;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(cur * vA);
          break;
        }
        case 'switch_spdt': {
          const v = c.switchIsA
            ? nodeV[pinNodes[off + 1]] - nodeV[pinNodes[off]]
            : nodeV[pinNodes[off + 1]] - nodeV[pinNodes[off + 2]];
          const cur = v / 0.05;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'dip_switch_4': {
          let sumI = 0;
          for (let k = 0; k < 4; k++) {
            const r = c.dipStates[k] ? 0.05 : 1e8;
            sumI += Math.abs((nodeV[pinNodes[off + k * 2]] - nodeV[pinNodes[off + k * 2 + 1]]) / r);
          }
          compiled.compCurrents[i] = sumI;
          compiled.compPowers[i] = 0;
          break;
        }
        case 'buzzer': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = v / 1000;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'battery_9v': {
          const vTerm = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = (c.voltage - vTerm) / 0.1;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(vTerm * cur);
          break;
        }
        case 'power_rail_source': {
          const psuV =
            compiled.psuPosNode > 0
              ? nodeV[compiled.psuPosNode] - nodeV[compiled.psuNegNode]
              : 0;
          const cur = instruments.psu.enabled
            ? evaluateBenchPsu(psuV, instruments.psu.voltage, instruments.psu.currentLimit).current
            : 0;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs((nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]]) * cur);
          break;
        }
        case 'func_gen_source': {
          if (instruments.funcGen.enabled) {
            const vWave = evaluateWaveform(
              instruments.funcGen.waveform,
              simTime,
              instruments.funcGen.frequency,
              instruments.funcGen.amplitude,
              instruments.funcGen.offset,
              instruments.funcGen.dutyCycle,
            );
            const vTerm = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
            const cur = (vWave - vTerm) / 1.0;
            compiled.compCurrents[i] = cur;
            compiled.compPowers[i] = Math.abs(vTerm * cur);
          } else {
            compiled.compCurrents[i] = 0;
            compiled.compPowers[i] = 0;
          }
          break;
        }
        case 'diode': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = evaluateShockley(v, SILICON_DIODE_PARAMS).i;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'zener': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = evaluateZener(v, c.vZener).i;
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'led': {
          const v = nodeV[pinNodes[off]] - nodeV[pinNodes[off + 1]];
          const cur = evaluateShockley(v, c.ledParams!).i;
          compiled.ledCurrents[i] = Math.max(0, cur);
          compiled.compCurrents[i] = cur;
          compiled.compPowers[i] = Math.abs(v * cur);
          break;
        }
        case 'led_rgb': {
          const vCom = nodeV[pinNodes[off + 3]];
          const ca = c.commonAnode;
          const vR = ca ? vCom - nodeV[pinNodes[off]] : nodeV[pinNodes[off]] - vCom;
          const vG = ca ? vCom - nodeV[pinNodes[off + 1]] : nodeV[pinNodes[off + 1]] - vCom;
          const vB = ca ? vCom - nodeV[pinNodes[off + 2]] : nodeV[pinNodes[off + 2]] - vCom;
          const iR = Math.max(0, evaluateShockley(vR, RGB_RED_PARAMS).i);
          const iG = Math.max(0, evaluateShockley(vG, RGB_GREEN_PARAMS).i);
          const iB = Math.max(0, evaluateShockley(vB, RGB_BLUE_PARAMS).i);
          const base = i * 3;
          compiled.rgbCurrents[base] = iR;
          compiled.rgbCurrents[base + 1] = iG;
          compiled.rgbCurrents[base + 2] = iB;
          compiled.compCurrents[i] = iR + iG + iB;
          compiled.compPowers[i] = Math.abs(vR * iR) + Math.abs(vG * iG) + Math.abs(vB * iB);
          break;
        }
        case 'seven_segment': {
          const vCom = nodeV[pinNodes[off + 8]];
          const ca = c.commonAnode;
          const params = c.ledParams!;
          const base = i * 8;
          let sumI = 0;
          let sumP = 0;
          for (let seg = 0; seg < 8; seg++) {
            const vSeg = ca ? vCom - nodeV[pinNodes[off + seg]] : nodeV[pinNodes[off + seg]] - vCom;
            const iSeg = Math.max(0, evaluateShockley(vSeg, params).i);
            compiled.segCurrents[base + seg] = iSeg;
            sumI += iSeg;
            sumP += Math.abs(vSeg * iSeg);
          }
          compiled.compCurrents[i] = sumI;
          compiled.compPowers[i] = sumP;
          break;
        }
        case 'bjt_npn': {
          const vC = nodeV[pinNodes[off]];
          const vB = nodeV[pinNodes[off + 1]];
          const vE = nodeV[pinNodes[off + 2]];
          const ev = evaluateBjtCurrents(vB - vE, vB - vC, c.beta, false);
          compiled.compCurrents[i] = ev.iC;
          compiled.compPowers[i] = Math.abs((vC - vE) * ev.iC) + Math.abs((vB - vE) * ev.iB);
          break;
        }
        case 'bjt_pnp': {
          const vC = nodeV[pinNodes[off]];
          const vB = nodeV[pinNodes[off + 1]];
          const vE = nodeV[pinNodes[off + 2]];
          const ev = evaluateBjtCurrents(vE - vB, vC - vB, c.beta, true);
          compiled.compCurrents[i] = -ev.iC;
          compiled.compPowers[i] = Math.abs((vE - vC) * ev.iC) + Math.abs((vE - vB) * ev.iB);
          break;
        }
        case 'mosfet_n': {
          const vG = nodeV[pinNodes[off]];
          const vD = nodeV[pinNodes[off + 1]];
          const vS = nodeV[pinNodes[off + 2]];
          const iD = evaluateMosfetNCurrent(vG, vD, vS, c.vThreshold);
          compiled.compCurrents[i] = iD;
          compiled.compPowers[i] = Math.abs((vD - vS) * iD);
          break;
        }
        case 'ic_555': {
          const vGnd = nodeV[pinNodes[off]];
          const vOut = nodeV[pinNodes[off + 2]];
          const vVcc = nodeV[pinNodes[off + 7]];
          const vSup = vVcc - vGnd;
          const st = this.ic555States.get(c.id);
          if (vSup >= 2.0) {
            const vTarget = st?.outputHigh ? vVcc - Math.min(0.8, 0.14 * vSup) : vGnd + 0.1;
            const cur = Math.abs((vTarget - vOut) / 25);
            compiled.compCurrents[i] = cur;
            compiled.compPowers[i] = vSup * cur;
          } else {
            compiled.compCurrents[i] = 0;
            compiled.compPowers[i] = 0;
          }
          break;
        }
        case 'ic_lm358': {
          const vSup = Math.max(0, nodeV[pinNodes[off + 7]] - nodeV[pinNodes[off + 3]]);
          const qCur = vSup >= 1.5 ? vSup / 7000 : 0;
          compiled.compCurrents[i] = qCur;
          compiled.compPowers[i] = vSup * qCur;
          break;
        }
        case 'ic_74hc00':
        case 'ic_74hc08':
        case 'ic_74hc32':
        case 'ic_74hc04':
        case 'ic_74hc74':
        case 'ic_74hc86': {
          const vSup = Math.max(0, nodeV[pinNodes[off + 13]] - nodeV[pinNodes[off + 6]]);
          const qCur = vSup >= 1.8 ? vSup / 1e6 : 0;
          compiled.compCurrents[i] = qCur;
          compiled.compPowers[i] = vSup * qCur;
          break;
        }
      }
    }
  }

  private buildScopeBuffer(
    instruments: InstrumentConfig,
    nodes: { ch1: number; ch2: number; ground: number },
  ): ScopeBuffer {
    if (!instruments.oscilloscope.running && this.frozenScopeBuffer) {
      return this.frozenScopeBuffer;
    }
    const channelStatus = (node: number): ScopeChannelStatus => {
      if (node < 0) return 'missing-probe';
      if (nodes.ground < 0) return 'missing-reference';
      if (this.scopeUndersampled) return 'undersampled';
      return this.scopeCh1.length < 2 ? 'acquiring' : 'ready';
    };
    const status = { ch1: channelStatus(nodes.ch1), ch2: channelStatus(nodes.ch2) };
    const ch1F64 = status.ch1 === 'ready' ? this.scopeCh1.toFloat64Array() : new Float64Array(0);
    const ch2F64 = status.ch2 === 'ready' ? this.scopeCh2.toFloat64Array() : new Float64Array(0);
    const trigSrc = instruments.oscilloscope.triggerChannel === 2 ? ch2F64 : ch1F64;
    const trigger = findTriggerIndex(
      trigSrc,
      instruments.oscilloscope.triggerLevel,
      instruments.oscilloscope.triggerEdge,
    );
    const scopeBuffer: ScopeBuffer = {
      ch1: this.compactOutput ? [] : Array.from(ch1F64),
      ch2: this.compactOutput ? [] : Array.from(ch2F64),
      ch1F64,
      ch2F64,
      sampleDt: this.scopeSampleDt,
      triggerIndex: trigger ?? Math.max(0, ch1F64.length - SCOPE_DISPLAY_SAMPLES, ch2F64.length - SCOPE_DISPLAY_SAMPLES),
      triggered: trigger !== null,
      status,
      stats: {
        ch1: computeChannelStats(ch1F64, this.scopeSampleDt),
        ch2: computeChannelStats(ch2F64, this.scopeSampleDt),
      },
    };
    if (!instruments.oscilloscope.running) {
      this.frozenScopeBuffer = scopeBuffer;
    }
    return scopeBuffer;
  }

  private buildLogicBuffer(
    instruments: InstrumentConfig,
    probes: ProbePlacement,
    nodeV: Float64Array,
    n0: number,
    n1: number,
    n2: number,
    n3: number,
    logicSampleDt: number,
  ): LogicBuffer {
    const vTh = instruments.logicAnalyzer.thresholdVoltage ?? 2.5;
    const nodes = [n0, n1, n2, n3];
    const states = probes.logicAnalyzer.channels.map((hole, idx): LogicState => {
      if (!hole) return 'Z';
      const nIdx = nodes[idx];
      if (nIdx < 0) return 'Z';
      return nodeV[nIdx] >= vTh ? 'H' : 'L';
    }) as [LogicState, LogicState, LogicState, LogicState];

    return {
      channels: [
        this.logicChannels[0].toArray(),
        this.logicChannels[1].toArray(),
        this.logicChannels[2].toArray(),
        this.logicChannels[3].toArray(),
      ],
      states,
      sampleDt: logicSampleDt,
      status: this.logicUndersampled ? 'undersampled' : this.logicChannels[0].length < 2 ? 'acquiring' : 'ready',
    };
  }

  private computeDmmChannelReading(
    chState: DmmChannelState,
    cfg: MultimeterConfig,
    circuit: CircuitData,
    topology: BreadboardTopology,
    redHole: HoleId | null,
    blackHole: HoleId | null,
    nodeV: Float64Array,
    redNode: number,
    blackNode: number,
    peakVoltage: number,
  ): MultimeterReading {
    if (chState.lastMode !== cfg.mode) {
      chState.lastMode = cfg.mode;
      chState.min = null;
      chState.max = null;
      chState.heldReading = null;
    }

    const defaultUnit =
      cfg.mode === 'vdc' || cfg.mode === 'vac' || cfg.mode === 'diode'
        ? 'V'
        : cfg.mode === 'idc'
          ? 'mA'
          : 'Ω';

    const passiveMode = cfg.mode === 'ohm' || cfg.mode === 'continuity' || cfg.mode === 'diode';
    const invalidStatus = !redHole || !blackHole || redNode < 0 || blackNode < 0
      ? 'missing-probes'
      : passiveMode && peakVoltage > PASSIVE_METER_VOLTAGE_LIMIT ? 'energized' : null;
    if (!redHole || !blackHole || invalidStatus) {
      chState.heldReading = null;
      return {
        value: null,
        formatted: '---',
        unit: defaultUnit,
        overload: false,
        continuityBeep: false,
        status: invalidStatus ?? 'missing-probes',
        min: chState.min,
        max: chState.max,
      };
    }
    if (cfg.hold && chState.heldReading) return chState.heldReading;

    const vRed = redNode >= 0 && redNode < nodeV.length ? nodeV[redNode] : 0;
    const vBlack = blackNode >= 0 && blackNode < nodeV.length ? nodeV[blackNode] : 0;

    let rawValue: number | null = null;
    let formatted = '---';
    let unit: string = defaultUnit;
    let overload = false;
    let continuityBeep = false;

    if (cfg.mode === 'vdc') {
      rawValue = vRed - vBlack;
      if (cfg.rel) rawValue -= cfg.relOffset;
      const fmt = formatDmmValue(rawValue, 'V');
      formatted = fmt.formatted;
      unit = fmt.unit;
    } else if (cfg.mode === 'vac') {
      const samples = chState.acBuffer.toFloat64Array();
      const n = samples.length;
      if (n >= 2) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += samples[i];
        const mean = sum / n;
        let sq = 0;
        for (let i = 0; i < n; i++) {
          const d = samples[i] - mean;
          sq += d * d;
        }
        rawValue = Math.sqrt(sq / n);
      } else {
        rawValue = 0;
      }
      if (cfg.rel) rawValue -= cfg.relOffset;
      const fmt = formatDmmValue(rawValue, 'V');
      formatted = fmt.formatted;
      unit = fmt.unit;
    } else if (cfg.mode === 'idc') {
      rawValue =
        redNode >= 0 && blackNode >= 0 && redNode !== blackNode ? (vRed - vBlack) / 0.1 : 0;
      if (cfg.rel) rawValue -= cfg.relOffset;
      if (Math.abs(rawValue) > 10) {
        overload = true;
        formatted = 'OL';
        unit = 'A';
      } else {
        const fmt = formatDmmValue(rawValue, 'A');
        formatted = fmt.formatted;
        unit = fmt.unit;
      }
    } else if (cfg.mode === 'ohm' || cfg.mode === 'continuity') {
      const rMeas = this.measureEquivalentResistance(circuit, topology, redHole, blackHole);
      if (rMeas === null || rMeas > 20e6) {
        overload = true;
        rawValue = null;
        formatted = 'OL';
        unit = 'Ω';
        continuityBeep = false;
      } else {
        rawValue = cfg.rel ? rMeas - cfg.relOffset : rMeas;
        const fmt = formatDmmValue(rawValue, 'Ω');
        formatted = fmt.formatted;
        unit = fmt.unit;
        continuityBeep = cfg.mode === 'continuity' && rMeas < 50;
      }
    } else if (cfg.mode === 'diode') {
      const vf = this.measureDiodeDrop(circuit, topology, redHole, blackHole);
      if (vf === null || vf > 3.25) {
        overload = true;
        rawValue = null;
        formatted = 'OL';
        unit = 'V';
      } else {
        rawValue = vf;
        formatted = vf.toFixed(3);
        unit = 'V';
        continuityBeep = vf < 0.05;
      }
    }

    if (rawValue !== null && Number.isFinite(rawValue) && !overload) {
      chState.min = chState.min === null ? rawValue : Math.min(chState.min, rawValue);
      chState.max = chState.max === null ? rawValue : Math.max(chState.max, rawValue);
    }

    const reading: MultimeterReading = {
      value: rawValue,
      formatted,
      unit,
      overload,
      continuityBeep,
      min: chState.min,
      max: chState.max,
    };

    if (cfg.hold) {
      chState.heldReading = reading;
    }

    return reading;
  }

  private measureEquivalentResistance(
    circuit: CircuitData,
    topology: BreadboardTopology,
    redHole: HoleId,
    blackHole: HoleId,
  ): number | null {
    const redStrip = topology.holeToNode.get(redHole) ?? -1;
    const blackStrip = topology.holeToNode.get(blackHole) ?? -1;

    if (
      topology.holeToNet[redHole] &&
      topology.holeToNet[redHole] === topology.holeToNet[blackHole]
    ) {
      if (redStrip === blackStrip) return 0;
    }

    if (redStrip < 0 || blackStrip < 0) return null;
    if (redStrip === blackStrip) return 0;

    const nNodes = topology.nodeCount;
    const testMna = new MnaSystem(Math.max(0, nNodes - 1));
    testMna.stampGmin(nNodes, 1e-12);

    for (const w of topology.wireNodes) {
      if (w.fromNode !== w.toNode && !this.thermal.isWireMelted(w.wireId)) {
        testMna.stampConductance(w.fromNode, w.toNode, WIRE_CONDUCTANCE);
      }
    }

    for (const comp of circuit.components) {
      if (this.thermal.isComponentOpenFailed(comp.id)) continue;
      const cp = topology.componentPins.get(comp.id);
      if (!cp) continue;
      const p2n = cp.pinToNode;
      switch (comp.type) {
        case 'resistor':
          testMna.stampResistor(p2n['1'] ?? 0, p2n['2'] ?? 0, comp.properties.resistance ?? 220);
          break;
        case 'fuse':
          testMna.stampResistor(p2n['1'] ?? 0, p2n['2'] ?? 0, 0.05);
          break;
        case 'dc_motor':
          testMna.stampResistor(p2n['+'] ?? 0, p2n['-'] ?? 0, 15.0);
          break;
        case 'relay_spdt': {
          testMna.stampResistor(p2n['COIL+'] ?? 0, p2n['COIL-'] ?? 0, 70.0);
          const on = Boolean(this.thermal.getComp(comp.id)?.relayEngaged);
          testMna.stampResistor(p2n['COM'] ?? 0, p2n['NC'] ?? 0, on ? 1e8 : 0.05);
          testMna.stampResistor(p2n['COM'] ?? 0, p2n['NO'] ?? 0, on ? 0.05 : 1e8);
          break;
        }
        case 'potentiometer': {
          const rT = Math.max(1, comp.properties.resistance ?? 10000);
          const a = Math.max(0, Math.min(1, comp.properties.wiper ?? 0.5));
          testMna.stampResistor(p2n['1'] ?? 0, p2n['2'] ?? 0, Math.max(0.1, a * rT));
          testMna.stampResistor(p2n['2'] ?? 0, p2n['3'] ?? 0, Math.max(0.1, (1 - a) * rT));
          break;
        }
        case 'ldr':
          testMna.stampResistor(
            p2n['1'] ?? 0,
            p2n['2'] ?? 0,
            computeLdrResistance(comp.properties.lightLevel ?? 50),
          );
          break;
        case 'thermistor':
          testMna.stampResistor(
            p2n['1'] ?? 0,
            p2n['2'] ?? 0,
            computeThermistorResistance(
              comp.properties.temperature ?? 25,
              comp.properties.resistance ?? 10000,
            ),
          );
          break;
        case 'inductor':
          testMna.stampResistor(p2n['1'] ?? 0, p2n['2'] ?? 0, 0.5);
          break;
        case 'buzzer':
          testMna.stampResistor(p2n['+'] ?? 0, p2n['-'] ?? 0, 1000);
          break;
        case 'pushbutton': {
          testMna.stampResistor(p2n['1a'] ?? 0, p2n['1b'] ?? 0, 0.05);
          testMna.stampResistor(p2n['2a'] ?? 0, p2n['2b'] ?? 0, 0.05);
          const r = comp.properties.pressed ? 0.05 : 1e8;
          testMna.stampResistor(p2n['1a'] ?? 0, p2n['2a'] ?? 0, r);
          testMna.stampResistor(p2n['1b'] ?? 0, p2n['2b'] ?? 0, r);
          break;
        }
        case 'switch_spdt': {
          const isA = (comp.properties.switchState ?? 'A') === 'A';
          testMna.stampResistor(p2n['COM'] ?? 0, p2n['A'] ?? 0, isA ? 0.05 : 1e8);
          testMna.stampResistor(p2n['COM'] ?? 0, p2n['B'] ?? 0, isA ? 1e8 : 0.05);
          break;
        }
        case 'dip_switch_4': {
          const st = comp.properties.dipStates ?? [true, false, false, false];
          for (let i = 0; i < 4; i++) {
            testMna.stampResistor(
              p2n[`${i + 1}a`] ?? 0,
              p2n[`${i + 1}b`] ?? 0,
              st[i] ? 0.05 : 1e8,
            );
          }
          break;
        }
      }
    }

    if (blackStrip > 0) {
      testMna.addMatrix(blackStrip, blackStrip, 1e6);
    }
    const iTest = 1e-3;
    testMna.stampCurrentSource(blackStrip, redStrip, iTest);

    if (!testMna.solve()) return null;
    const vDiff = testMna.getNodeVoltage(redStrip) - testMna.getNodeVoltage(blackStrip);
    const r = Math.max(0, vDiff / iTest);
    return Number.isFinite(r) ? r : null;
  }

  private measureDiodeDrop(
    circuit: CircuitData,
    topology: BreadboardTopology,
    redHole: HoleId,
    blackHole: HoleId,
  ): number | null {
    const redStrip = topology.holeToNode.get(redHole) ?? -1;
    const blackStrip = topology.holeToNode.get(blackHole) ?? -1;
    if (redStrip < 0 || blackStrip < 0) return null;
    if (redStrip === blackStrip) return 0;

    const nNodes = topology.nodeCount;
    const vVec = new Float64Array(nNodes);
    const testMna = new MnaSystem(Math.max(0, nNodes - 1));
    const juncPrev = new Map<string, number>();

    for (let iter = 0; iter < 30; iter++) {
      let anyLimited = false;
      testMna.reset(Math.max(0, nNodes - 1));
      testMna.stampGmin(nNodes, 1e-12);

      for (const w of topology.wireNodes) {
        if (w.fromNode !== w.toNode && !this.thermal.isWireMelted(w.wireId)) {
          testMna.stampConductance(w.fromNode, w.toNode, WIRE_CONDUCTANCE);
        }
      }

      for (const comp of circuit.components) {
        if (this.thermal.isComponentOpenFailed(comp.id)) continue;
        const cp = topology.componentPins.get(comp.id);
        if (!cp) continue;
        const p2n = cp.pinToNode;
        const getV = (pid: string) => vVec[p2n[pid] ?? 0] ?? 0;

        if (comp.type === 'resistor') {
          testMna.stampResistor(p2n['1'] ?? 0, p2n['2'] ?? 0, comp.properties.resistance ?? 220);
        } else if (comp.type === 'diode') {
          const v = getV('A') - getV('K');
          const key = `${comp.id}:d`;
          const ev = stampDiode(
            testMna,
            p2n['A'] ?? 0,
            p2n['K'] ?? 0,
            v,
            juncPrev.get(key) ?? v,
            SILICON_DIODE_PARAMS,
            iter > 0,
          );
          juncPrev.set(key, ev.vLimited);
          if (ev.limited) anyLimited = true;
        } else if (comp.type === 'led') {
          const v = getV('A') - getV('K');
          const key = `${comp.id}:l`;
          const ev = stampDiode(
            testMna,
            p2n['A'] ?? 0,
            p2n['K'] ?? 0,
            v,
            juncPrev.get(key) ?? v,
            getLedDiodeParams(comp.properties.color),
            iter > 0,
          );
          juncPrev.set(key, ev.vLimited);
          if (ev.limited) anyLimited = true;
        } else if (comp.type === 'zener') {
          const v = getV('A') - getV('K');
          const key = `${comp.id}:z`;
          const ev = stampZener(
            testMna,
            p2n['A'] ?? 0,
            p2n['K'] ?? 0,
            v,
            juncPrev.get(key) ?? v,
            comp.properties.vZener ?? 5.1,
            iter > 0,
          );
          juncPrev.set(key, ev.vLimited);
          if (ev.limited) anyLimited = true;
        }
      }

      if (blackStrip > 0) {
        testMna.addMatrix(blackStrip, blackStrip, 1e6);
      }
      testMna.stampVoltageSourceThevenin(redStrip, blackStrip, 3.5, 3500);

      if (!testMna.solve()) return null;
      let maxDelta = 0;
      for (let i = 1; i < nNodes; i++) {
        const nv = testMna.getNodeVoltage(i);
        maxDelta = Math.max(maxDelta, Math.abs(nv - vVec[i]));
        vVec[i] = nv;
      }
      if (!anyLimited && maxDelta < 1e-5 && iter >= 1) break;
    }

    const vf = vVec[redStrip] - vVec[blackStrip];
    return Number.isFinite(vf) ? Math.max(0, vf) : null;
  }

  private updateBuzzerTracker(id: string, v: number, simTime: number): void {
    let tr = this.buzzerTrackers.get(id);
    if (!tr) {
      tr = {
        lastV: v,
        lastCrossTime: null,
        measuredFreq: 0,
        vMin: v,
        vMax: v,
        windowStart: simTime,
      };
      this.buzzerTrackers.set(id, tr);
      return;
    }

    if (v < tr.vMin) tr.vMin = v;
    if (v > tr.vMax) tr.vMax = v;

    const mid = 0.5 * (tr.vMin + tr.vMax);
    if (tr.vMax - tr.vMin >= 1.2 && tr.lastV < mid && v >= mid) {
      if (tr.lastCrossTime !== null) {
        const period = simTime - tr.lastCrossTime;
        if (period > 1e-5 && period < 0.05) {
          tr.measuredFreq = 1 / period;
        }
      }
      tr.lastCrossTime = simTime;
    }

    if (simTime - tr.windowStart > 0.25) {
      if (tr.lastCrossTime === null || simTime - tr.lastCrossTime > 0.1) {
        tr.measuredFreq = 0;
      }
      tr.vMin = v;
      tr.vMax = v;
      tr.windowStart = simTime;
    }

    tr.lastV = v;
  }

  private pruneStaleStates(components: { id: string }[], wires: { id: string }[]): void {
    const activeIds = new Set<string>();
    for (let i = 0; i < components.length; i++) activeIds.add(components[i].id);
    const activeWireIds = new Set<string>();
    for (let i = 0; i < wires.length; i++) activeWireIds.add(wires[i].id);

    this.thermal.prune(activeIds, activeWireIds);

    for (const id of this.capVoltages.keys()) {
      if (!activeIds.has(id)) this.capVoltages.delete(id);
    }
    for (const id of this.indCurrents.keys()) {
      if (!activeIds.has(id)) this.indCurrents.delete(id);
    }
    for (const id of this.ic555States.keys()) {
      if (!activeIds.has(id)) this.ic555States.delete(id);
    }
    for (const id of this.flipFlopStates.keys()) {
      if (!activeIds.has(id)) this.flipFlopStates.delete(id);
    }
    for (const id of this.buzzerTrackers.keys()) {
      if (!activeIds.has(id)) this.buzzerTrackers.delete(id);
    }
  }
}

export function createCircuitSimulator(): ISimulatorEngine {
  return new CircuitSimulator();
}

export { formatEngineering, WIRE_RESISTANCE, SEVEN_SEG_PINS };
