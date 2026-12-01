import { HoleId, SimulationResult } from '../types/circuit';

// ============================================================================
// ProtoLab Zero-React-Rerender Imperative Telemetry Bus
// ============================================================================
// High-frequency 60fps consumers (WorkbenchCanvas live overlay, Oscilloscope
// canvas, LogicAnalyzer canvas, TopBar sim clock DOM ref) subscribe directly
// to this imperative bus instead of Zustand `simulation` state.
// ============================================================================

export interface TelemetrySnapshot {
  result: SimulationResult;
  /** Monotonic version incremented on every publish (for O(1) dirty checks in rAF) */
  version: number;
  /** Zero-copy Float64Array views for oscilloscope traces */
  scopeCh1: Float64Array;
  scopeCh2: Float64Array;
  /** Timestamp (performance.now()) of last publish */
  timestamp: number;
}

export type TelemetryListener = (snapshot: TelemetrySnapshot) => void;

const EMPTY_F64 = new Float64Array(0);

function createEmptyResult(): SimulationResult {
  const zeroStats = { vpp: 0, vrms: 0, vmax: 0, vmin: 0, vavg: 0, freq: null, duty: null };
  const emptyDmm = {
    value: null,
    formatted: '---',
    unit: 'V',
    overload: false,
    continuityBeep: false,
    min: null,
    max: null,
  };
  return {
    nodeVoltages: {},
    holeToNet: {},
    wireCurrents: {},
    wireTelemetry: {},
    componentTelemetry: {},
    psuTelemetry: { actualVoltage: 0, actualCurrent: 0, mode: 'OFF', power: 0 },
    psu2Telemetry: { actualVoltage: 0, actualCurrent: 0, mode: 'OFF', power: 0 },
    multimeterReading: { ...emptyDmm },
    multimeter2Reading: { ...emptyDmm },
    scopeBuffer: {
      ch1: [],
      ch2: [],
      ch1F64: EMPTY_F64,
      ch2F64: EMPTY_F64,
      sampleDt: 0.0001,
      triggerIndex: 0,
      triggered: false,
      status: { ch1: 'missing-probe', ch2: 'missing-probe' },
      stats: { ch1: zeroStats, ch2: zeroStats },
    },
    logicBuffer: {
      channels: [[], [], [], []],
      states: ['Z', 'Z', 'Z', 'Z'],
      sampleDt: 0.001,
      status: 'acquiring',
    },
    diagnostics: [],
    events: [],
    hasDamagedParts: false,
    simTime: 0,
    converged: true,
    steadyState: false,
  };
}

class TelemetryBusImpl {
  private snapshot: TelemetrySnapshot;
  private listeners = new Set<TelemetryListener>();
  // Reusable scratch buffers when engine provides plain number[] instead of Float64Array
  private scratchCh1 = new Float64Array(2048);
  private scratchCh2 = new Float64Array(2048);

  constructor() {
    this.snapshot = {
      result: createEmptyResult(),
      version: 0,
      scopeCh1: EMPTY_F64,
      scopeCh2: EMPTY_F64,
      timestamp: 0,
    };
  }

  /** Returns the latest imperative telemetry snapshot (zero allocation). */
  getSnapshot(): TelemetrySnapshot {
    return this.snapshot;
  }

  /** Convenience getter for the latest SimulationResult. */
  getResult(): SimulationResult {
    return this.snapshot.result;
  }

  /** O(1) voltage lookup for a breadboard hole without triggering React. */
  getHoleVoltage(holeId: HoleId): number | undefined {
    return this.snapshot.result.nodeVoltages[holeId];
  }

  /** Publish a fresh simulation result from the Worker or sync engine and notify listeners. */
  publish(result: SimulationResult): void {
    const sb = result.scopeBuffer;
    let scopeCh1: Float64Array;
    let scopeCh2: Float64Array;

    if (sb.ch1F64) {
      scopeCh1 = sb.ch1F64;
    } else if (sb.ch1.length > 0) {
      if (this.scratchCh1.length < sb.ch1.length) {
        this.scratchCh1 = new Float64Array(sb.ch1.length);
      }
      this.scratchCh1.set(sb.ch1);
      scopeCh1 = this.scratchCh1.subarray(0, sb.ch1.length);
    } else {
      scopeCh1 = EMPTY_F64;
    }

    if (sb.ch2F64) {
      scopeCh2 = sb.ch2F64;
    } else if (sb.ch2.length > 0) {
      if (this.scratchCh2.length < sb.ch2.length) {
        this.scratchCh2 = new Float64Array(sb.ch2.length);
      }
      this.scratchCh2.set(sb.ch2);
      scopeCh2 = this.scratchCh2.subarray(0, sb.ch2.length);
    } else {
      scopeCh2 = EMPTY_F64;
    }

    const nextSnapshot: TelemetrySnapshot = {
      result,
      version: this.snapshot.version + 1,
      scopeCh1,
      scopeCh2,
      timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
    this.snapshot = nextSnapshot;

    for (const listener of this.listeners) {
      listener(nextSnapshot);
    }
  }

  /** Reset telemetry to empty initial state and notify subscribers. */
  reset(): void {
    const nextSnapshot: TelemetrySnapshot = {
      result: createEmptyResult(),
      version: this.snapshot.version + 1,
      scopeCh1: EMPTY_F64,
      scopeCh2: EMPTY_F64,
      timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
    this.snapshot = nextSnapshot;
    for (const listener of this.listeners) {
      listener(nextSnapshot);
    }
  }

  /** Subscribe to every telemetry publish (zero React overhead). Returns unsubscribe fn. */
  subscribe(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const telemetryBus = new TelemetryBusImpl();
