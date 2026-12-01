import { platformBridge } from '../platform/nativeBridge';
// ============================================================================
// ProtoLab — Off-Main-Thread Web Worker Simulator Client
// Implements IWorkerSimulatorClient with:
// - Dedicated module Web Worker for zero main-thread physics stalls
// - In-flight step coalescing (at most 1 step in flight; never floods queue)
// - Reference-equality state dirty checking on syncState()
// - Main-thread Web Audio synth routing (Piezo Buzzer & DMM Continuity Beep)
// - Automatic transparent fallback to synchronous CircuitSimulator outside the browser
// ============================================================================

import {
  CircuitData,
  HoleId,
  IWorkerSimulatorClient,
  InstrumentConfig,
  ProbePlacement,
  SimulationResult,
} from '../types/circuit';
import { computeConnectedHoles } from './breadboardGraph';
import { CircuitSimulator } from './simulationRunner';
import { LabAudioSynth } from './audioSynth';
import type { WorkerInboundMessage, WorkerOutboundMessage } from './simWorker';

export class WorkerSimulatorClient implements IWorkerSimulatorClient {
  public workerReady = false;
  get isWorkerBacked() { return this.workerReady && !!this.worker; }
  private syncRev = 0;
  private topologyRev = 0;
  private topology?: NonNullable<Extract<WorkerOutboundMessage, {type:'result'}>['topology']>;
  private continuity = false;
  private effectsEnabled = true;
  private priorVoltages?: Float64Array;
  private voltageView?: Record<HoleId, number>;

  private invalidate() {
    this.syncRev++;
    this.pendingDt = null;
  }

  private worker: Worker | null = null;
  private fallbackSim: CircuitSimulator | null = null;
  private audioSynth = new LabAudioSynth();

  private listeners = new Set<(result: SimulationResult) => void>();
  private lastCircuit: CircuitData | null = null;
  private lastInstruments: InstrumentConfig | null = null;
  private lastProbes: ProbePlacement | null = null;

  private inFlight = false;
  private pendingDt: number | null = null;
  private stepSeq = 0;
  private disposed = false;

  constructor(preferWorker = true) {
    let workerCreated = false;
    if (preferWorker && typeof window !== 'undefined' && typeof Worker !== 'undefined') {
      try {
        const w = new Worker(new URL('./simWorker.js', window.location.href), {
          type: 'module',
        });
        w.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
          this.handleWorkerMessage(event.data);
        };
        w.onerror = () => {
          // Graceful runtime fallback if worker bundle fails to load in restricted environments
          this.switchToFallback();
        };
        this.worker = w;
        workerCreated = true;
      } catch {
        workerCreated = false;
      }
    }

    if (!workerCreated) {
      this.fallbackSim = new CircuitSimulator();
    }

  }

  public syncState(
    circuit: CircuitData,
    instruments: InstrumentConfig,
    probes: ProbePlacement,
  ): void {
    if (this.disposed) return;
    if (
      circuit === this.lastCircuit &&
      instruments === this.lastInstruments &&
      probes === this.lastProbes
    ) {
      return;
    }
    this.syncRev++;
    this.lastCircuit = circuit;
    this.lastInstruments = instruments;
    this.lastProbes = probes;

    this.needsSync = true;
  }

  private needsSync = false;

  public clearPendingStep(): void {
    this.pendingDt = null;
  }

  public requestStep(dt: number): void {
    if (this.disposed) return;
    if (!this.lastCircuit || !this.lastInstruments || !this.lastProbes) return;
    const clampedDt = Math.max(0, Math.min(0.1, dt));

    if (this.worker) {
      if (this.inFlight) {
        // Coalesce while worker is busy (capped to prevent spiral of death)
        this.pendingDt = Math.min(0.05, (this.pendingDt ?? 0) + clampedDt);
        return;
      }
      this.dispatchWorkerStep(clampedDt);
      return;
    }

    // Synchronous fallback path (no browser worker available)
    if (
      this.fallbackSim &&
      this.lastCircuit &&
      this.lastInstruments &&
      this.lastProbes
    ) {
      const result = this.fallbackSim.step(
        this.lastCircuit,
        this.lastInstruments,
        this.lastProbes,
        clampedDt,
      );
      this.emitResult(result);
    }
  }

  public onResult(listener: (result: SimulationResult) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public reset(): void {
    if (this.disposed) return;
    this.invalidate();
    this.continuity = false;
    this.audioSynth.silenceAll();
    if (this.worker) {
      this.worker.postMessage({ type: 'reset', syncRev: this.syncRev } satisfies WorkerInboundMessage);
    } else {
      this.fallbackSim?.reset();
    }
  }

  public resetBurned(componentId?: string): void {
    if (this.disposed) return;
    this.invalidate();
    if (this.worker) {
      this.worker.postMessage({
        type: 'resetBurned', syncRev: this.syncRev,
        componentId,
      } satisfies WorkerInboundMessage);
    } else {
      this.fallbackSim?.resetBurned(componentId);
    }
  }

  public repairAll(): void {
    if (this.disposed) return;
    this.invalidate();
    if (this.worker) {
      this.worker.postMessage({ type: 'repairAll', syncRev: this.syncRev } satisfies WorkerInboundMessage);
    } else {
      this.fallbackSim?.repairAll();
    }
  }

  public setAudioEnabled(enabled: boolean, effectsEnabled = enabled): void {
    if (!effectsEnabled && this.effectsEnabled) this.audioSynth.silenceAll();
    this.effectsEnabled = effectsEnabled;
    this.audioSynth.setEnabled(enabled);

  }

  public getConnectedHoles(holeId: HoleId, circuit: CircuitData): HoleId[] {
    return computeConnectedHoles(holeId, circuit);
  }

  public dispose(): void {
    this.disposed = true;
    this.workerReady = false;
    this.listeners.clear();
    this.audioSynth.dispose();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.fallbackSim?.dispose();
    this.fallbackSim = null;
  }

  private dispatchWorkerStep(dt: number): void {
    if (!this.worker || this.disposed) return;
    if (this.needsSync) {
      this.worker.postMessage({ type: 'sync', syncRev: this.syncRev, circuit: this.lastCircuit!,
        instruments: this.lastInstruments!, probes: this.lastProbes! } satisfies WorkerInboundMessage);
      this.needsSync = false;
    }
    this.inFlight = true;
    const seq = ++this.stepSeq;
    this.worker.postMessage({ type: 'step', dt, seq, syncRev: this.syncRev, knownTopology: this.topologyRev } satisfies WorkerInboundMessage);
  }

  private handleWorkerMessage(msg: WorkerOutboundMessage): void {
    if (this.disposed || !msg) return;
    if (msg.type === 'ready') { this.workerReady = true; return; }
    if (msg.seq !== this.stepSeq || !this.inFlight) return;
    this.inFlight = false;
    if (msg.type === 'result' && msg.syncRev === this.syncRev) {
      if (msg.topology) {
        this.priorVoltages = undefined;
        this.topology = msg.topology;
        this.topologyRev = msg.topologyRev;
      }
      if (!this.topology || this.topologyRev !== msg.topologyRev) return;
      const indices = this.topology.indices;
      const values = msg.voltages;
      const prior = this.priorVoltages;
      if (!prior || values.length !== prior.length || values.some((v, i) => v !== prior[i])) {
        this.priorVoltages = values;
        this.voltageView = new Proxy(indices, {
          get(target, key: string) {
            return Object.hasOwn(target, key) ? values[target[key]] ?? 0 : undefined;
          },
        });
      }
      const nodeVoltages = this.voltageView!;
      this.emitResult({ ...msg.result, nodeVoltages, holeToNet: this.topology.holeToNet });

    }
    if (!this.inFlight && this.pendingDt !== null) {
      const nextDt = this.pendingDt;
      this.pendingDt = null;
      this.dispatchWorkerStep(nextDt);
    }
  }

  private emitResult(result: SimulationResult): void {
    // Route audio synthesis & thermal SFX on the main thread where AudioContext lives
    const continuity = result.multimeterReading.continuityBeep || !!result.multimeter2Reading?.continuityBeep;
    if (continuity && !this.continuity) platformBridge.triggerHaptic('continuity');
    this.continuity = continuity;
    for (const event of result.events ?? []) {
      platformBridge.triggerHaptic(event.kind === 'relay_click' ? 'relay' : event.kind === 'explosion' ? 'explosion' : 'fault');
    }
    if (this.audioSynth.isEnabled()) {
      let maxBuzzerFreq = 0;
      for (const t of Object.values(result.componentTelemetry)) {
        if (t.buzzerFreq && t.buzzerFreq > maxBuzzerFreq) {
          maxBuzzerFreq = t.buzzerFreq;
        }
      }
      this.audioSynth.updateBuzzer(this.effectsEnabled ? maxBuzzerFreq : 0);
      const soundOn = this.lastInstruments?.multimeter.soundEnabled ?? false;
      const beep1 = result.multimeterReading.continuityBeep;
      const beep2 = result.multimeter2Reading?.continuityBeep ?? false;
      this.audioSynth.updateContinuityBeep((soundOn && beep1) || Boolean(this.lastInstruments?.multimeter2?.soundEnabled && beep2));

      if (this.effectsEnabled && result.events && result.events.length > 0) {
        for (let i = 0; i < result.events.length; i++) {
          this.audioSynth.playThermalEvent(result.events[i]);
        }
      }
    }

    for (const listener of this.listeners) {
      listener(result);
    }
  }

  private switchToFallback(): void {
    if (this.disposed) return;
    this.workerReady = false;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (!this.fallbackSim) {
      this.fallbackSim = new CircuitSimulator();
    }
    this.inFlight = false;
    this.pendingDt = null;
  }
}

export function createWorkerSimulator(preferWorker = true): IWorkerSimulatorClient {
  return new WorkerSimulatorClient(preferWorker);
}
