// ============================================================================
// ProtoLab — Dedicated Off-Main-Thread Physics Simulation Web Worker
// Runs the AOT-compiled MNA + Newton-Raphson solver off the UI thread and
// transfers zero-copy Float64Array oscilloscope buffers back to the main thread.
// ============================================================================

import {
  CircuitData,
  InstrumentConfig,
  ProbePlacement,
  SimulationResult,
} from '../types/circuit';
import { CircuitSimulator } from './simulationRunner';

export type WorkerInboundMessage = {syncRev: number} & (
  | {
      type: 'sync';
      circuit: CircuitData;
      instruments: InstrumentConfig;
      probes: ProbePlacement;
    }
  | { type: 'step'; dt: number; seq: number; knownTopology: number }
  | { type: 'reset' }
  | { type: 'resetBurned'; componentId?: string }
  | { type: 'repairAll' });

export type WorkerOutboundMessage =
  | { type: 'ready' }
  | { type: 'result'; result: Omit<SimulationResult, 'holeToNet' | 'nodeVoltages'>;
      seq: number; syncRev: number; topologyRev: number; voltages: Float64Array;
      topology?: { holeToNet: SimulationResult['holeToNet']; indices: Record<string, number> } }
  | { type: 'error'; syncRev: number; message: string; seq?: number };

interface WorkerGlobalLike {
  onmessage: ((event: MessageEvent<WorkerInboundMessage>) => void) | null;
  postMessage(message: WorkerOutboundMessage, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerGlobalLike;
const simulator = new CircuitSimulator(true, true);
let topologyRev = 0;
let lastTopology: typeof simulator.compiledTopology | undefined;

let latestCircuit: CircuitData | null = null;
let latestInstruments: InstrumentConfig | null = null;
let latestProbes: ProbePlacement | null = null;

workerScope.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    switch (msg.type) {
      case 'sync': {
        latestCircuit = msg.circuit;
        latestInstruments = msg.instruments;
        latestProbes = msg.probes;
        break;
      }

      case 'reset': {
        simulator.reset();
        break;
      }

      case 'resetBurned': {
        simulator.resetBurned(msg.componentId);
        break;
      }

      case 'repairAll': {
        simulator.repairAll();
        break;
      }

      case 'step': {
        if (!latestCircuit || !latestInstruments || !latestProbes) throw new Error('Missing simulation state');
        const result = simulator.step(
          latestCircuit,
          latestInstruments,
          latestProbes,
          msg.dt,
        );

        const top = simulator.compiledTopology;
        if (lastTopology !== top) {
          lastTopology = top;
          topologyRev++;
        }
        const { holeToNet, nodeVoltages: _unused, scopeBuffer, ...telemetry } = result;
        const topology = msg.knownTopology === topologyRev ? undefined : {
          holeToNet, indices: Object.fromEntries(top.holeToNode),
        };
        const voltages = simulator.voltages.slice();
        const ch1F64 = scopeBuffer.ch1F64!.slice();
        const ch2F64 = scopeBuffer.ch2F64!.slice();
        workerScope.postMessage({
          type: 'result', seq: msg.seq, syncRev: msg.syncRev, topologyRev, topology, voltages,
          result: { ...telemetry, scopeBuffer: { ...scopeBuffer, ch1: [], ch2: [], ch1F64, ch2F64 } },
        }, [voltages.buffer, ch1F64.buffer, ch2F64.buffer]);
        break;
      }
    }
  } catch (err) {
    workerScope.postMessage({
      type: 'error', syncRev: msg.syncRev,
      message: err instanceof Error ? err.message : String(err),
      seq: msg.type === 'step' ? msg.seq : undefined,
    });
  }
};

workerScope.postMessage({type: 'ready'});
