// ============================================================================
// ProtoLab — Circuit Physics & Simulation Engine Barrel Export
// ============================================================================

export { CircuitSimulator, createCircuitSimulator } from './simulationRunner';
export { WorkerSimulatorClient, createWorkerSimulator } from './workerClient';
export {
  compileCircuitAot,
  computeTopologyHash,
  computeStaticStampHash,
  type CompiledCircuit,
  type CompiledComponent,
} from './aotCompiler';
export {
  buildBreadboardTopology,
  computeConnectedHoles,
  enumerateBoardHoles,
  type BreadboardTopology,
  type ComponentPinNodes,
} from './breadboardGraph';
export {
  MnaSystem,
  GMIN,
  WIRE_RESISTANCE,
  WIRE_CONDUCTANCE,
  computeLdrResistance,
  computeThermistorResistance,
  evaluateWaveform,
} from './mnaSolver';
export {
  SILICON_DIODE_PARAMS,
  getLedDiodeParams,
  pnjlim,
  evaluateShockley,
  evaluateZener,
  evaluateBenchPsu,
  evaluateBjtCurrents,
  evaluateMosfetNCurrent,
  ledCurrentToBrightness,
} from './nonlinearModels';
export {
  ThermalFailureEngine,
  AMBIENT_TEMP_C,
  isFailurePermanent,
  type ComponentThermalState,
  type WireThermalState,
} from './thermalModel';
export { LabAudioSynth } from './audioSynth';
