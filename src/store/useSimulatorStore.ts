import { create } from 'zustand';
import {
  ActiveProbeTarget,
  BoardSize,
  BreadboardFinish,
  CircuitData,
  ComponentInstance,
  ComponentType,
  DeepPartialInstrumentConfig,
  FuncGenConfig,
  HoleId,
  ISimulatorEngine,
  IWorkerSimulatorClient,
  InstrumentConfig,
  InstrumentTab,
  LogicAnalyzerConfig,
  MultimeterConfig,
  OscilloscopeConfig,
  ProbePlacement,
  PsuConfig,
  Rotation,
  SimulationResult,
  TERMINAL_ROWS,
  TerminalRow,
  ThemeMode,
  TimeScale,
  ToolMode,
  Wire,
  WireStyle,
  WireWaypoint,
} from '../types/circuit';
import {
  COMPONENT_CATALOG,
  WIRE_COLORS,
  getBoardColumns,
  findLiftedContact,
  isValidHole,
  getStripHoles,
  isPlacementInBounds,
} from '../data/componentCatalog';
import { CIRCUIT_PRESETS, getPresetById } from '../data/presets';
import { PRACTICE_CHALLENGES } from '../data/challenges';
import { telemetryBus } from './telemetryBus';
import { CIRCUIT_FORMAT, fitsBoard, parseProjectData } from './projectData';

// ============================================================================
// Default Initial States
// ============================================================================

export function createDefaultInstruments(): InstrumentConfig {
  return {
    psu: {
      voltage: 5.0,
      currentLimit: 0.5,
      enabled: true,
      autoConnectRails: true,
    },
    psu2: {
      voltage: 5.0,
      currentLimit: 0.5,
      enabled: false,
      autoConnectRails: false,
    },
    funcGen: {
      waveform: 'sine',
      frequency: 160,
      amplitude: 3.0,
      offset: 0,
      dutyCycle: 0.5,
      enabled: false,
    },
    multimeter: {
      mode: 'vdc',
      hold: false,
      rel: false,
      relOffset: 0,
      soundEnabled: false,
      enabled: true,
    },
    multimeter2: {
      mode: 'vdc',
      hold: false,
      rel: false,
      relOffset: 0,
      soundEnabled: false,
      enabled: false,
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
    },
    logicAnalyzer: {
      enabled: false,
      sampleRate: 1000,
      thresholdVoltage: 2.5,
    },
  };
}

export function createEmptyProbes(): ProbePlacement {
  return {
    psu: { ch1Pos: null, ch1Neg: null, ch2Pos: null, ch2Neg: null },
    multimeter: { redHole: null, blackHole: null },
    multimeter2: { redHole: null, blackHole: null },
    funcGen: { outHole: null, gndHole: null },
    oscilloscope: { ch1Hole: null, ch2Hole: null, gndHole: null },
    logicAnalyzer: { channels: [null, null, null, null] },
    voltageFlags: [],
  };
}

export function createEmptySimulationResult(): SimulationResult {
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

function mergeInstruments(
  base: InstrumentConfig,
  patch?: DeepPartialInstrumentConfig,
): InstrumentConfig {
  if (!patch) return base;
  return {
    psu: { ...base.psu, ...patch.psu },
    psu2: { ...base.psu2, ...patch.psu2 },
    funcGen: { ...base.funcGen, ...patch.funcGen },
    multimeter: { ...base.multimeter, ...patch.multimeter },
    multimeter2: { ...base.multimeter2, ...patch.multimeter2 },
    oscilloscope: { ...base.oscilloscope, ...patch.oscilloscope },
    logicAnalyzer: { ...base.logicAnalyzer, ...patch.logicAnalyzer },
  };
}

function cloneComponent(c: ComponentInstance): ComponentInstance {
  return {
    ...c,
    liftedPins: c.liftedPins ? [...c.liftedPins] : undefined,
    pinOverrides: c.pinOverrides ? { ...c.pinOverrides } : undefined,
    properties: {
      ...c.properties,
      dipStates: c.properties.dipStates
        ? ([...c.properties.dipStates] as [boolean, boolean, boolean, boolean])
        : undefined,
    },
  };
}

function cloneCircuit(circuit: CircuitData): CircuitData {
  return {
    boardSize: circuit.boardSize,
    bridgeSplitRails: circuit.bridgeSplitRails,
    components: circuit.components.map(cloneComponent),
    wires: circuit.wires.map((w) => ({
      ...w,
      waypoints: w.waypoints ? w.waypoints.map((pt) => ({ ...pt })) : undefined,
    })),
  };
}

function releaseMissingLeads(probes: ProbePlacement, components: ComponentInstance[]): ProbePlacement {
  const next = cloneProbes(probes);
  for (const meter of [next.multimeter, next.multimeter2]) {
    for (const end of ['redHole', 'blackHole'] as const) {
      const contact = meter[end];
      if (contact?.startsWith('leg:') && !findLiftedContact(components, contact)) meter[end] = null;
    }
  }
  return next;
}

function cloneProbes(probes: Partial<ProbePlacement>): ProbePlacement {
  const empty = createEmptyProbes();
  return {
    psu: { ...empty.psu, ...probes.psu },
    multimeter: { ...empty.multimeter, ...probes.multimeter },
    multimeter2: { ...empty.multimeter2, ...probes.multimeter2 },
    funcGen: { ...empty.funcGen, ...probes.funcGen },
    oscilloscope: { ...empty.oscilloscope, ...probes.oscilloscope },
    logicAnalyzer: {
      channels: probes.logicAnalyzer?.channels
        ? ([...probes.logicAnalyzer.channels] as [
            HoleId | null,
            HoleId | null,
            HoleId | null,
            HoleId | null,
          ])
        : [...empty.logicAnalyzer.channels],
    },
    voltageFlags: Array.isArray(probes.voltageFlags) ? [...probes.voltageFlags] : [],
  };
}

function nextComponentLabel(type: ComponentType, existing: ComponentInstance[]): string {
  const prefix = COMPONENT_CATALOG[type].prefix;
  let maxNum = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const comp of existing) {
    const m = re.exec(comp.label);
    if (m) {
      maxNum = Math.max(maxNum, Number(m[1]));
    }
  }
  return `${prefix}${maxNum + 1}`;
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// ============================================================================
// Engine, Worker & PNG Export Bridge + Low-Frequency React UI Throttle
// ============================================================================

let activeEngine: ISimulatorEngine | null = null;
let activeWorkerClient: IWorkerSimulatorClient | null = null;
let exportPngHandler: (() => void) | null = null;

/** Throttle React Zustand `simulation` commits to ~8-10 Hz (110ms) */
const UI_COMMIT_INTERVAL_MS = 110;
let lastUiCommitMs = 0;
let uiCommitDirty = true;
let lastSteadyUiDigest = '';

function computeUiDigest(r: SimulationResult): string {
  const psu = r.psuTelemetry;
  const psu2 = r.psu2Telemetry;
  const dmm = r.multimeterReading;
  const dmm2 = r.multimeter2Reading;
  const lg = r.logicBuffer.states;
  let maxTemp = 25;
  let damagedCount = 0;
  for (const k in r.componentTelemetry) {
    const t = r.componentTelemetry[k];
    if (t.temperatureC !== undefined && t.temperatureC > maxTemp) maxTemp = t.temperatureC;
    if (
      t.status === 'burned' ||
      t.failureMode === 'burned' ||
      t.failureMode === 'exploded' ||
      t.failureMode === 'blown'
    ) {
      damagedCount++;
    }
  }
  return `${psu.mode}|${psu.actualVoltage.toFixed(3)}|${psu.actualCurrent.toFixed(4)}|${psu2?.mode ?? 'OFF'}|${(psu2?.actualVoltage ?? 0).toFixed(2)}|${dmm.formatted}|${dmm.status ?? ''}|${dmm2?.formatted ?? ''}|${dmm2?.status ?? ''}|${lg[0]}${lg[1]}${lg[2]}${lg[3]}|${r.diagnostics.length}|${damagedCount}|${Math.round(maxTemp)}|${r.hasDamagedParts ? 1 : 0}`;
}

function markSimulationDirty(): void {
  uiCommitDirty = true;
  lastSteadyUiDigest = '';
}

function syncWorkerNow(state: {
  circuit: CircuitData;
  instruments: InstrumentConfig;
  probes: ProbePlacement;
}): void {
  markSimulationDirty();
  activeWorkerClient?.syncState(state.circuit, state.instruments, state.probes);
  const current = useSimulatorStore.getState();
  if (!current.isRunning) {
    if (activeWorkerClient) activeWorkerClient.requestStep(0);
    else if (activeEngine) {
      current.ingestSimulationResult(activeEngine.step(state.circuit, state.instruments, state.probes, 0), true);
    }
  }
}

export function registerSimulatorEngine(engine: ISimulatorEngine): void {
  activeEngine = engine;
}

export function getSimulatorEngine(): ISimulatorEngine | null {
  return activeEngine;
}

export function registerWorkerClient(client: IWorkerSimulatorClient | null): void {
  activeWorkerClient = client;
  if (client) {
    const s = useSimulatorStore.getState();

    client.syncState(s.circuit, s.instruments, s.probes);
  }
}

export function getWorkerClient(): IWorkerSimulatorClient | null {
  return activeWorkerClient;
}

export function registerExportPngHandler(handler: (() => void) | null): void {
  exportPngHandler = handler;
}

export function triggerExportPng(): void {
  exportPngHandler?.();
}

// ============================================================================
// Zustand Store Definition (ProtoLab v3)
// ============================================================================

const MAX_HISTORY = 50;
const INITIAL_PRESET = CIRCUIT_PRESETS[0];

type ProjectSnapshot = Pick<SimulatorStoreState,
  'circuit' | 'probes' | 'instruments' | 'activePresetId' | 'activeChallengeId' |
  'timeScale' | 'activeInstrumentTab' | 'dockOpen' | 'isRunning'
>;

export interface SimulatorStoreState {
  // Core circuit & instrumentation state
  circuit: CircuitData;
  probes: ProbePlacement;
  instruments: InstrumentConfig;
  simulation: SimulationResult;

  // Transport & timing
  simEpoch: number;
  isRunning: boolean;
  timeScale: TimeScale;

  // Interactive workbench tools & selection
  toolMode: ToolMode;
  placingComponentType: ComponentType | null;
  placingRotation: Rotation;
  wireColor: string;
  wireStyle: WireStyle;
  activeProbeTarget: ActiveProbeTarget;
  selectedComponentId: string | null;
  selectedComponentIds: string[];
  selectedWireId: string | null;
  hoveredHoleId: HoleId | null;
  clipboard: ComponentInstance[];

  // Presets & Challenges
  activePresetId: string | null;
  activeChallengeId: string | null;
  solvedChallengeIds: string[];

  // UI Chrome & Preferences
  theme: ThemeMode;
  breadboardFinish: BreadboardFinish;
  activeInstrumentTab: InstrumentTab;
  pinnedInstruments: InstrumentTab[];
  dockOpen: boolean;
  dockHeight: number;
  paletteOpen: boolean;
  inspectorOpen: boolean;
  challengesOpen: boolean;
  commandPaletteOpen: boolean;
  showCurrentFlow: boolean;
  showVoltageMap: boolean;
  showThermalMap: boolean;
  showGrid: boolean;
  soundEnabled: boolean;

  // History
  historyPast: ProjectSnapshot[];
  historyFuture: ProjectSnapshot[];
  recoveryDraft: ProjectSnapshot | null;
  draftStatus: 'idle' | 'saved' | 'unavailable';
  canUndo: boolean;
  canRedo: boolean;

  // Simulation actions
  stepSimulation: (realDt: number) => void;
  ingestSimulationResult: (result: SimulationResult, forceUiCommit?: boolean) => void;
  toggleRunning: () => void;
  setRunning: (running: boolean) => void;
  resetSimulation: () => void;
  setTimeScale: (scale: TimeScale) => void;

  // Circuit editing actions
  addComponent: (
    type: ComponentType,
    col: number,
    row: TerminalRow,
    rotation?: Rotation,
    span?: number,
  ) => string | null;
  moveComponent: (id: string, col: number, row: TerminalRow) => void;
  moveSelectedComponentsBy: (dCol: number, dRow: number) => void;
  rotateComponent: (id: string) => void;
  flipComponent: (id: string) => void;
  updateComponentProperty: (
    id: string,
    key: string,
    value: number | string | boolean | boolean[],
  ) => void;
  toggleLiftedPin: (id: string, pinId: string) => void;
  updateComponentSpan: (id: string, span: number) => void;
  resetBurnedComponent: (id: string) => void;
  repairAllDamaged: () => void;
  removeComponent: (id: string) => void;
  addWire: (
    fromHole: HoleId,
    toHole: HoleId,
    color?: string,
    waypoints?: WireWaypoint[],
    style?: WireStyle,
  ) => string | null;
  moveWireEndpoint: (wireId: string, end: 'from' | 'to', newHole: HoleId) => void;
  updateWireWaypoints: (wireId: string, waypoints: WireWaypoint[]) => void;
  updateWireStyle: (wireId: string, style: WireStyle) => void;
  reverseWire: (wireId: string) => void;
  removeWire: (id: string) => void;
  updateWireColor: (id: string, color: string) => void;
  setBoardSize: (size: BoardSize) => boolean;
  setBridgeSplitRails: (bridge: boolean) => void;
  clearBoard: () => void;
  undo: () => void;
  redo: () => void;

  // Multi-select & Clipboard
  selectMultipleComponents: (ids: string[]) => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;

  // Presets, Challenges & JSON I/O
  loadPreset: (presetId: string, challengeId?: string) => void;
  loadChallengeStarter: (challengeId: string) => void;
  exportCircuitJson: () => string;
  importCircuitJson: (jsonText: string) => { ok: boolean; error?: string };
  recoverDraft: () => void;

  // Tools & Selection
  setToolMode: (mode: ToolMode) => void;
  startPlacingComponent: (type: ComponentType) => void;
  rotatePlacementPreview: () => void;
  cancelTool: () => void;
  setWireColor: (color: string) => void;
  setWireStyle: (style: WireStyle) => void;
  selectComponent: (id: string | null) => void;
  selectWire: (id: string | null) => void;
  clearSelection: () => void;
  setHoveredHole: (holeId: HoleId | null) => void;
  deleteSelected: () => void;

  // Probes, Voltage Flags & Instruments
  startPlacingProbe: (target: ActiveProbeTarget) => void;
  setProbeHole: (target: Exclude<ActiveProbeTarget, null>, holeId: HoleId | null) => void;
  toggleVoltageFlag: (holeId: HoleId) => void;
  clearVoltageFlags: () => void;
  updatePsu: (partial: Partial<PsuConfig>) => void;
  updatePsu2: (partial: Partial<PsuConfig>) => void;
  updateFuncGen: (partial: Partial<FuncGenConfig>) => void;
  updateMultimeter: (partial: Partial<MultimeterConfig>) => void;
  updateMultimeter2: (partial: Partial<MultimeterConfig>) => void;
  updateOscilloscope: (partial: Partial<OscilloscopeConfig>) => void;
  updateLogicAnalyzer: (partial: Partial<LogicAnalyzerConfig>) => void;

  // UI Chrome
  setActiveInstrumentTab: (tab: InstrumentTab) => void;
  togglePinnedInstrument: (tab: InstrumentTab) => void;
  setDockOpen: (open: boolean) => void;
  setDockHeight: (height: number) => void;
  setPaletteOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setChallengesOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleBreadboardFinish: () => void;
  setBreadboardFinish: (finish: BreadboardFinish) => void;
  toggleCurrentFlow: () => void;
  toggleVoltageMap: () => void;
  toggleThermalMap: () => void;
  toggleGrid: () => void;
  toggleSound: () => void;

  // Connectivity helper for hover highlighting
  getConnectedHoles: (holeId: HoleId) => HoleId[];
}

function projectSnapshot(state: SimulatorStoreState): ProjectSnapshot {
  const { circuit, probes, instruments, activePresetId, activeChallengeId, timeScale,
    activeInstrumentTab, dockOpen, isRunning } = state;
  return { circuit, probes, instruments, activePresetId, activeChallengeId, timeScale,
    activeInstrumentTab, dockOpen, isRunning };
}

let editing = false;
let lastEditKey = '';
const parameterEdits = new WeakSet<CircuitData>();
export function beginEditGesture() { editing = true; lastEditKey = ''; }
export function endEditGesture() { editing = false; lastEditKey = ''; }
function editHistory(state: SimulatorStoreState, key: string) {
  if (editing && lastEditKey === key) return {};
  const history = pushHistory(state);
  lastEditKey = key;
  return history;
}
function pushHistory(state: SimulatorStoreState) {
  lastEditKey = '';
  const nextPast = [...state.historyPast.slice(-(MAX_HISTORY - 1)), projectSnapshot(state)];
  return {
    historyPast: nextPast,
    historyFuture: [],
    canUndo: nextPast.length > 0,
    canRedo: false,
  };
}

function replaceProject(snapshot: ProjectSnapshot, patch: Partial<SimulatorStoreState>): void {
  activeWorkerClient?.reset();
  activeEngine?.reset();
  telemetryBus.reset();
  useSimulatorStore.setState({
    ...patch,
    ...snapshot,
    simEpoch: useSimulatorStore.getState().simEpoch + 1,
    simulation: createEmptySimulationResult(),
    selectedComponentId: null,
    selectedComponentIds: [],
    selectedWireId: null,
    hoveredHoleId: null,
    inspectorOpen: false,
    toolMode: 'select',
    placingComponentType: null,
    activeProbeTarget: null,
  });
  syncWorkerNow(snapshot);
}

function decodeProject(data: unknown): ProjectSnapshot {
  const defaults = createDefaultInstruments();
  const { circuit, probes, instruments, metadata } = parseProjectData(data, defaults);
  const preset = typeof metadata.activePresetId === 'string' ? getPresetById(metadata.activePresetId) : undefined;
  const activeChallengeId = PRACTICE_CHALLENGES.find((challenge) => challenge.id === metadata.activeChallengeId)?.id ?? null;
  const instrumentTabs: InstrumentTab[] = ['psu', 'multimeter', 'oscilloscope', 'funcgen', 'logic'];
  return {
    circuit,
    probes: cloneProbes(probes),
    instruments: mergeInstruments(defaults, instruments),
    activePresetId: preset?.id ?? null,
    activeChallengeId,
    activeInstrumentTab: instrumentTabs.find((tab) => tab === metadata.activeInstrumentTab) ?? 'psu',
    dockOpen: metadata.dockOpen === true,
    timeScale: metadata.timeScale === 0.1 || metadata.timeScale === 0.001 ? metadata.timeScale : 1,
    isRunning: metadata.isRunning !== false,
  };
}

export const useSimulatorStore = create<SimulatorStoreState>((set, get) => ({
  circuit: cloneCircuit(INITIAL_PRESET.circuit),
  probes: cloneProbes(INITIAL_PRESET.probes),
  instruments: mergeInstruments(createDefaultInstruments(), INITIAL_PRESET.instruments),
  simulation: createEmptySimulationResult(),

  simEpoch: 0,
  isRunning: true,
  timeScale: INITIAL_PRESET.recommendedTimeScale ?? 1,

  toolMode: 'select',
  placingComponentType: null,
  placingRotation: 0,
  wireColor: WIRE_COLORS[2].hex, // Signal Orange default for new jumpers
  wireStyle: 'curved',
  activeProbeTarget: null,
  selectedComponentId: null,
  selectedComponentIds: [],
  selectedWireId: null,
  hoveredHoleId: null,
  clipboard: [],

  activePresetId: INITIAL_PRESET.id,
  activeChallengeId: null,
  solvedChallengeIds: [],

  theme: 'dark',
  breadboardFinish: 'precision',
  activeInstrumentTab: INITIAL_PRESET.recommendedInstrumentTab ?? 'psu',
  pinnedInstruments: [],
  dockOpen: INITIAL_PRESET.recommendedDockOpen ?? false,
  dockHeight: 244,
  paletteOpen: true,
  inspectorOpen: false,
  challengesOpen: false,
  commandPaletteOpen: false,
  showCurrentFlow: true,
  showVoltageMap: false,
  showThermalMap: false,
  showGrid: true,
  soundEnabled: false,

  historyPast: [],
  historyFuture: [],
  recoveryDraft: null,
  draftStatus: 'idle',
  canUndo: false,
  canRedo: false,

  // --------------------------------------------------------------------------
  // Simulation Ingestion (60fps Imperative Bus + ~8-10Hz Throttled React UI)
  // --------------------------------------------------------------------------
  ingestSimulationResult: (result, forceUiCommit = false) => {
    telemetryBus.publish(result);

    const hasEvents = Boolean(result.events && result.events.length > 0);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const shouldCheckCommit =
      forceUiCommit ||
      uiCommitDirty ||
      hasEvents ||
      now - lastUiCommitMs >= UI_COMMIT_INTERVAL_MS;
    if (!shouldCheckCommit) return;

    const digest = computeUiDigest(result);
    if (
      !forceUiCommit &&
      !uiCommitDirty &&
      !hasEvents &&
      result.steadyState &&
      digest === lastSteadyUiDigest
    ) {
      lastUiCommitMs = now;
      return;
    }

    lastUiCommitMs = now;
    uiCommitDirty = false;
    lastSteadyUiDigest = result.steadyState ? digest : '';

    const state = get();
    const challenge = PRACTICE_CHALLENGES.find((entry) => entry.id === state.activeChallengeId);
    const solved = result.converged && challenge && !state.solvedChallengeIds.includes(challenge.id) &&
      challenge.evaluate(result, state.circuit, state.instruments, state.probes).passed
      ? [...state.solvedChallengeIds, challenge.id] : state.solvedChallengeIds;

    set({
      simulation: result,
      ...(solved !== state.solvedChallengeIds ? { solvedChallengeIds: solved } : {}),
    });
  },

  stepSimulation: (realDt) => {
    const state = get();
    const clampedDt = Math.max(0.001, Math.min(0.05, realDt));
    const effectiveDt = clampedDt * state.timeScale;

    if (activeWorkerClient) {
      activeWorkerClient.requestStep(effectiveDt);
      return;
    }

    const engine = activeEngine;
    if (!engine) return;
    const result = engine.step(state.circuit, state.instruments, state.probes, effectiveDt);
    state.ingestSimulationResult(result);
  },

  toggleRunning: () => set((s) => ({ isRunning: !s.isRunning })),
  setRunning: (running) => set({ isRunning: running }),

  resetSimulation: () => {
    activeWorkerClient?.reset();
    activeEngine?.reset();
    telemetryBus.reset();
    markSimulationDirty();
    const state = get();
    const cleanedComponents = state.circuit.components.map((c) =>
      c.properties.burned ? { ...c, properties: { ...c.properties, burned: false } } : c,
    );
    const nextCircuit = { ...state.circuit, components: cleanedComponents };
    set({
      circuit: nextCircuit,
      simEpoch: state.simEpoch + 1,
      simulation: createEmptySimulationResult(),
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  setTimeScale: (timeScale) => set({ timeScale }),

  // --------------------------------------------------------------------------
  // Circuit Editing
  // --------------------------------------------------------------------------
  addComponent: (type, col, row, rotation, span) => {
    const state = get();
    const entry = COMPONENT_CATALOG[type];
    const effectiveRow: TerminalRow = entry.straddlesTrench ? 'e' : row;
    const effectiveRot: Rotation =
      rotation !== undefined && entry.allowedRotations.includes(rotation)
        ? rotation
        : entry.allowedRotations[0];
    const effectiveSpan = span ?? entry.defaultSpan;

    if (
      !isPlacementInBounds(
        type,
        col,
        effectiveRow,
        effectiveRot,
        effectiveSpan,
        state.circuit.boardSize,
      )
    ) {
      return null;
    }

    const id = makeUid(entry.prefix.toLowerCase());
    const label = nextComponentLabel(type, state.circuit.components);
    const defaultProps = {
      ...entry.defaultProperties,
      ...(entry.defaultProperties.dipStates
        ? {
            dipStates: [...entry.defaultProperties.dipStates] as [
              boolean,
              boolean,
              boolean,
              boolean,
            ],
          }
        : {}),
    };

    const instance: ComponentInstance = {
      id,
      type,
      label,
      col,
      row: effectiveRow,
      rotation: effectiveRot,
      ...(effectiveSpan !== undefined ? { span: effectiveSpan } : {}),
      properties: defaultProps,
    };

    const nextCircuit = {
      ...state.circuit,
      components: [...state.circuit.components, instance],
    };

    set({
      ...pushHistory(state),
      circuit: nextCircuit,
      selectedComponentId: id,
      selectedComponentIds: [id],
      selectedWireId: null,
      inspectorOpen: true,
      activePresetId: null,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
    return id;
  },

  moveComponent: (id, col, row) => {
    const state = get();
    const comp = state.circuit.components.find((c) => c.id === id);
    if (!comp) return;
    const entry = COMPONENT_CATALOG[comp.type];
    const effectiveRow: TerminalRow = entry.straddlesTrench ? 'e' : row;
    if (comp.col === col && comp.row === effectiveRow) return;
    if (
      !isPlacementInBounds(
        comp.type,
        col,
        effectiveRow,
        comp.rotation,
        comp.span,
        state.circuit.boardSize,
      )
    ) {
      return;
    }
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.id === id ? { ...c, col, row: effectiveRow } : c,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  moveSelectedComponentsBy: (dCol, dRow) => {
    if (dCol === 0 && dRow === 0) return;
    const state = get();
    const ids =
      state.selectedComponentIds.length > 0
        ? state.selectedComponentIds
        : state.selectedComponentId
          ? [state.selectedComponentId]
          : [];
    if (ids.length === 0) return;
    const idSet = new Set(ids);

    // Validate all targets fit within bounds before committing
    const targets = new Map<string, { col: number; row: TerminalRow }>();
    for (const c of state.circuit.components) {
      if (!idSet.has(c.id)) continue;
      const entry = COMPONENT_CATALOG[c.type];
      const nextCol = c.col + dCol;
      const curRowIdx = TERMINAL_ROWS.indexOf(c.row);
      const nextRowIdx = entry.straddlesTrench
        ? 4
        : Math.max(0, Math.min(TERMINAL_ROWS.length - 1, curRowIdx + dRow));
      const nextRow = TERMINAL_ROWS[nextRowIdx];
      if (
        !isPlacementInBounds(
          c.type,
          nextCol,
          nextRow,
          c.rotation,
          c.span,
          state.circuit.boardSize,
        )
      ) {
        return;
      }
      targets.set(c.id, { col: nextCol, row: nextRow });
    }

    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) => {
        const t = targets.get(c.id);
        return t ? { ...c, col: t.col, row: t.row } : c;
      }),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  rotateComponent: (id) => {
    const state = get();
    const comp = state.circuit.components.find((c) => c.id === id);
    if (!comp) return;
    const entry = COMPONENT_CATALOG[comp.type];
    const idx = entry.allowedRotations.indexOf(comp.rotation);
    const nextRot = entry.allowedRotations[(idx + 1) % entry.allowedRotations.length];

    let col = comp.col;
    let row = comp.row;
    if (!isPlacementInBounds(comp.type, col, row, nextRot, comp.span, state.circuit.boardSize)) {
      if (nextRot === 90 || nextRot === 270) {
        const span = comp.span ?? entry.defaultSpan ?? 2;
        const maxRowIdx = Math.max(0, 9 - span);
        row = TERMINAL_ROWS[Math.min(TERMINAL_ROWS.indexOf(row), maxRowIdx)];
      } else {
        const maxCol = getBoardColumns(state.circuit.boardSize);
        const span = comp.span ?? entry.defaultSpan ?? 2;
        col = Math.min(col, Math.max(1, maxCol - span));
      }
    }

    if (!isPlacementInBounds(comp.type, col, row, nextRot, comp.span, state.circuit.boardSize)) {
      return;
    }

    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.id === id ? { ...c, col, row, rotation: nextRot } : c,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  flipComponent: (id) => {
    const state = get();
    const comp = state.circuit.components.find((c) => c.id === id);
    if (!comp) return;
    const entry = COMPONENT_CATALOG[comp.type];
    const flippedRot = ((comp.rotation + 180) % 360) as Rotation;
    const nextRot = entry.allowedRotations.includes(flippedRot) ? flippedRot : comp.rotation;
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.id === id
          ? {
              ...c,
              rotation: nextRot,
              properties: { ...c.properties, flipped: !c.properties.flipped },
            }
          : c,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  updateComponentProperty: (id, key, value) => {
    const state = get();
    const comp = state.circuit.components.find(c => c.id === id);
    if (!comp || comp.properties[key] === value) return;
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) => {
        if (c.id !== id) return c;
        const extra: Record<string, number | string | boolean | boolean[]> = {};
        if (key === 'wattage' && typeof value === 'number') extra.powerRating = value;
        if (key === 'powerRating' && typeof value === 'number') extra.wattage = value;
        return {
          ...c,
          properties: {
            ...c.properties,
            [key]: value,
            ...extra,
          },
        };
      }),
    };
    parameterEdits.add(nextCircuit);
    set({ ...editHistory(state, `property:${id}:${key}`), circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  toggleLiftedPin: (id, pinId) => {
    const state = get();
    const comp = state.circuit.components.find(c => c.id === id);
    if (!comp || !COMPONENT_CATALOG[comp.type].pins.some(p => p.id === pinId)) return;
    const existing = comp.liftedPins ?? [];
    const liftedPins = existing.includes(pinId) ? existing.filter(p => p !== pinId) : [...existing, pinId];
    const components = state.circuit.components.map(c => c.id === id ? { ...c, liftedPins } : c);
    const circuit = { ...state.circuit, components };
    const probes = releaseMissingLeads(state.probes, components);
    set({ ...pushHistory(state), circuit, probes });
    syncWorkerNow({ circuit, probes, instruments: state.instruments });
  },

  updateComponentSpan: (id, span) => {
    const state = get();
    const comp = state.circuit.components.find((c) => c.id === id);
    if (!comp) return;
    const entry = COMPONENT_CATALOG[comp.type];
    const clamped = Math.max(entry.minSpan ?? 1, Math.min(entry.maxSpan ?? 12, span));
    if (
      !isPlacementInBounds(
        comp.type,
        comp.col,
        comp.row,
        comp.rotation,
        clamped,
        state.circuit.boardSize,
      )
    ) {
      return;
    }
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.id === id ? { ...c, span: clamped } : c,
      ),
    };
    if (comp.span === clamped) return;
    set({
      ...editHistory(state, `span:${id}`),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  resetBurnedComponent: (id) => {
    activeWorkerClient?.resetBurned(id);
    activeEngine?.resetBurned?.(id);
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.id === id ? { ...c, properties: { ...c.properties, burned: false } } : c,
      ),
    };
    set({ circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  repairAllDamaged: () => {
    if (activeWorkerClient?.repairAll) {
      activeWorkerClient.repairAll();
    } else {
      activeWorkerClient?.resetBurned();
    }
    if (activeEngine?.repairAll) {
      activeEngine.repairAll();
    } else {
      activeEngine?.resetBurned?.();
    }
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.map((c) =>
        c.properties.burned ? { ...c, properties: { ...c.properties, burned: false } } : c,
      ),
    };
    set({ circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  removeComponent: (id) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      components: state.circuit.components.filter((c) => c.id !== id),
    };
    const nextSelectedIds = state.selectedComponentIds.filter((x) => x !== id);
    const wasSelected = state.selectedComponentId === id;
    const probes = releaseMissingLeads(state.probes, nextCircuit.components);
    set({
      probes,
      ...pushHistory(state),
      circuit: nextCircuit,
      selectedComponentId: wasSelected ? (nextSelectedIds[0] ?? null) : state.selectedComponentId,
      selectedComponentIds: nextSelectedIds,
      inspectorOpen: wasSelected && nextSelectedIds.length === 0 ? false : state.inspectorOpen,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes });
  },

  addWire: (fromHole, toHole, color, waypoints, style) => {
    if (!fromHole || !toHole || fromHole === toHole) return null;
    const state = get();
    const id = makeUid('w');
    const wire: Wire = {
      id,
      fromHole,
      toHole,
      color: color ?? state.wireColor,
      style: style ?? state.wireStyle,
      ...(waypoints && waypoints.length > 0 ? { waypoints } : {}),
    };
    const nextCircuit = {
      ...state.circuit,
      wires: [...state.circuit.wires, wire],
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
      selectedWireId: id,
      selectedComponentId: null,
      selectedComponentIds: [],
      inspectorOpen: true,
      activePresetId: null,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
    return id;
  },

  moveWireEndpoint: (wireId, end, newHole) => {
    const state = get();
    const wire = state.circuit.wires.find((w) => w.id === wireId);
    if (!wire) return;
    const otherHole = end === 'from' ? wire.toHole : wire.fromHole;
    const currentHole = end === 'from' ? wire.fromHole : wire.toHole;
    if (!newHole || newHole === otherHole || newHole === currentHole) return;
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.map((w) =>
        w.id === wireId
          ? end === 'from'
            ? { ...w, fromHole: newHole }
            : { ...w, toHole: newHole }
          : w,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
      activePresetId: null,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  updateWireWaypoints: (wireId, waypoints) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.map((w) =>
        w.id === wireId
          ? { ...w, waypoints: waypoints.length > 0 ? waypoints : undefined }
          : w,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  updateWireStyle: (wireId, style) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.map((w) => (w.id === wireId ? { ...w, style } : w)),
    };
    set({ circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  reverseWire: (wireId) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.map((w) =>
        w.id === wireId
          ? {
              ...w,
              fromHole: w.toHole,
              toHole: w.fromHole,
              waypoints: w.waypoints ? [...w.waypoints].reverse() : undefined,
            }
          : w,
      ),
    };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  removeWire: (id) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.filter((w) => w.id !== id),
    };
    const wasSelected = state.selectedWireId === id;
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
      selectedWireId: wasSelected ? null : state.selectedWireId,
      inspectorOpen: wasSelected ? false : state.inspectorOpen,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  updateWireColor: (id, color) => {
    const state = get();
    const nextCircuit = {
      ...state.circuit,
      wires: state.circuit.wires.map((w) => (w.id === id ? { ...w, color } : w)),
    };
    set({ circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  setBoardSize: (boardSize) => {
    const state = get();
    if (state.circuit.boardSize === boardSize) return true;
    if (!fitsBoard(state.circuit, state.probes, boardSize)) return false;
    const nextCircuit = { ...state.circuit, boardSize };
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
    return true;
  },

  setBridgeSplitRails: (bridgeSplitRails) => {
    const state = get();
    if (state.circuit.bridgeSplitRails === bridgeSplitRails) return;
    const nextCircuit = { ...state.circuit, bridgeSplitRails };
    set({ ...pushHistory(state), circuit: nextCircuit });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  clearBoard: () => {
    const state = get();
    replaceProject({
      ...projectSnapshot(state),
      circuit: { ...state.circuit, components: [], wires: [] },
      probes: createEmptyProbes(),
      activePresetId: null,
      activeChallengeId: null,
    }, {
      ...pushHistory(state),
      recoveryDraft: projectSnapshot(state),
    });
  },

  undo: () => {
    const state = get();
    if (state.historyPast.length === 0) return;
    const previous = state.historyPast[state.historyPast.length - 1];
    const nextPast = state.historyPast.slice(0, -1);
    const nextFuture = [projectSnapshot(state), ...state.historyFuture].slice(0, MAX_HISTORY);
    replaceProject(previous, {
      historyPast: nextPast,
      historyFuture: nextFuture,
      canUndo: nextPast.length > 0,
      canRedo: nextFuture.length > 0,
    });
  },

  redo: () => {
    const state = get();
    if (state.historyFuture.length === 0) return;
    const next = state.historyFuture[0];
    const nextFuture = state.historyFuture.slice(1);
    const nextPast = [...state.historyPast, projectSnapshot(state)].slice(-MAX_HISTORY);
    replaceProject(next, {
      historyPast: nextPast,
      historyFuture: nextFuture,
      canUndo: nextPast.length > 0,
      canRedo: nextFuture.length > 0,
    });
  },

  // --------------------------------------------------------------------------
  // Multi-Select & Clipboard (Copy / Paste / Duplicate)
  // --------------------------------------------------------------------------
  selectMultipleComponents: (ids) => {
    set({
      selectedComponentIds: ids,
      selectedComponentId: ids.length === 1 ? ids[0] : ids[0] ?? null,
      selectedWireId: null,
      inspectorOpen: ids.length === 1,
    });
  },

  copySelected: () => {
    const state = get();
    const ids =
      state.selectedComponentIds.length > 0
        ? state.selectedComponentIds
        : state.selectedComponentId
          ? [state.selectedComponentId]
          : [];
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const copied = state.circuit.components.filter((c) => idSet.has(c.id)).map(cloneComponent);
    set({ clipboard: copied });
  },

  pasteClipboard: () => {
    const state = get();
    if (state.clipboard.length === 0) return;
    const maxCol = getBoardColumns(state.circuit.boardSize);
    const existing = [...state.circuit.components];
    const created: ComponentInstance[] = [];

    for (const src of state.clipboard) {
      const entry = COMPONENT_CATALOG[src.type];
      let targetCol = Math.min(maxCol, src.col + 2);
      const targetRow = entry.straddlesTrench ? 'e' : src.row;
      while (
        targetCol > 1 &&
        !isPlacementInBounds(
          src.type,
          targetCol,
          targetRow,
          src.rotation,
          src.span,
          state.circuit.boardSize,
        )
      ) {
        targetCol--;
      }
      if (
        !isPlacementInBounds(
          src.type,
          targetCol,
          targetRow,
          src.rotation,
          src.span,
          state.circuit.boardSize,
        )
      ) {
        continue;
      }
      const id = makeUid(entry.prefix.toLowerCase());
      const label = nextComponentLabel(src.type, [...existing, ...created]);
      created.push({
        ...cloneComponent(src),
        id,
        label,
        col: targetCol,
        row: targetRow,
        properties: { ...cloneComponent(src).properties, burned: false },
      });
    }

    if (created.length === 0) return;
    const nextCircuit = {
      ...state.circuit,
      components: [...existing, ...created],
    };
    const newIds = created.map((c) => c.id);
    set({
      ...pushHistory(state),
      circuit: nextCircuit,
      clipboard: created.map(cloneComponent),
      selectedComponentIds: newIds,
      selectedComponentId: newIds[0],
      selectedWireId: null,
      inspectorOpen: newIds.length === 1,
      activePresetId: null,
    });
    syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes: state.probes });
  },

  duplicateSelected: () => {
    get().copySelected();
    get().pasteClipboard();
  },

  // --------------------------------------------------------------------------
  // Presets, Challenges & JSON Export/Import
  // --------------------------------------------------------------------------
  loadPreset: (presetId, challengeId) => {
    const preset = getPresetById(presetId);
    if (!preset) return;
    const state = get();
    const challenge = PRACTICE_CHALLENGES.find((entry) => entry.id === challengeId && entry.starterPresetId === presetId);
    const circuit = cloneCircuit(preset.circuit);
    const probes = cloneProbes(preset.probes);
    const instruments = mergeInstruments(createDefaultInstruments(), preset.instruments);
    challenge?.prepareStarter?.(circuit, instruments, probes);
    replaceProject({
      circuit,
      probes,
      instruments,
      activePresetId: preset.id,
      activeChallengeId: challenge?.id ?? null,
      timeScale: preset.recommendedTimeScale ?? 1,
      activeInstrumentTab: preset.recommendedInstrumentTab ?? state.activeInstrumentTab,
      dockOpen: preset.recommendedDockOpen ?? false,
      isRunning: true,
    }, {
      ...pushHistory(state),
      recoveryDraft: projectSnapshot(state),
    });
  },

  loadChallengeStarter: (challengeId) => {
    const ch = PRACTICE_CHALLENGES.find((c) => c.id === challengeId);
    if (!ch) return;
    if (ch.starterPresetId) {
      get().loadPreset(ch.starterPresetId, ch.id);
    } else if (ch.starterCircuit) {
      const state = get();
      const nextCircuit = cloneCircuit(ch.starterCircuit);
      const nextProbes = ch.starterProbes ? cloneProbes(ch.starterProbes) : createEmptyProbes();
      const nextInstruments = mergeInstruments(createDefaultInstruments(), ch.starterInstruments);
      ch.prepareStarter?.(nextCircuit, nextInstruments, nextProbes);
      replaceProject({
        ...projectSnapshot(state),
        circuit: nextCircuit,
        probes: nextProbes,
        instruments: nextInstruments,
        activePresetId: null,
        activeChallengeId: challengeId,
        isRunning: true,
      }, {
        ...pushHistory(state),
        recoveryDraft: projectSnapshot(state),
      });
    }
  },

  exportCircuitJson: () => {
    const state = get();
    return JSON.stringify(
      {
        format: CIRCUIT_FORMAT,
        exportedAt: new Date().toISOString(),
        ...projectSnapshot(state),
        activeChallengeId: null,
      },
      null,
      2,
    );
  },

  importCircuitJson: (jsonText) => {
    try {
      const decoded = decodeProject(JSON.parse(jsonText));
      const state = get();
      replaceProject({ ...decoded, activeChallengeId: null }, {
        ...pushHistory(state),
        recoveryDraft: projectSnapshot(state),
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error && !(error instanceof SyntaxError)
        ? error.message
        : 'No se pudo leer el archivo JSON.' };
    }
  },

  recoverDraft: () => {
    const state = get();
    if (!state.recoveryDraft) return;
    replaceProject(state.recoveryDraft, {
      ...pushHistory(state),
      recoveryDraft: projectSnapshot(state),
    });
  },

  // --------------------------------------------------------------------------
  // Tools & Selection
  // --------------------------------------------------------------------------
  setToolMode: (toolMode) =>
    set({
      toolMode,
      ...(toolMode !== 'place' ? { placingComponentType: null } : {}),
      ...(toolMode !== 'probe' ? { activeProbeTarget: null } : {}),
    }),

  startPlacingComponent: (type) => {
    const entry = COMPONENT_CATALOG[type];
    set({
      toolMode: 'place',
      placingComponentType: type,
      placingRotation: entry.allowedRotations[0],
      activeProbeTarget: null,
      selectedComponentId: null,
      selectedComponentIds: [],
      selectedWireId: null,
    });
  },

  rotatePlacementPreview: () => {
    const state = get();
    if (!state.placingComponentType) return;
    const entry = COMPONENT_CATALOG[state.placingComponentType];
    const idx = entry.allowedRotations.indexOf(state.placingRotation);
    const nextRot = entry.allowedRotations[(idx + 1) % entry.allowedRotations.length];
    set({ placingRotation: nextRot });
  },

  cancelTool: () =>
    set({
      toolMode: 'select',
      placingComponentType: null,
      activeProbeTarget: null,
    }),

  setWireColor: (wireColor) => set({ wireColor }),
  setWireStyle: (wireStyle) => set({ wireStyle }),

  selectComponent: (id) =>
    set({
      selectedComponentId: id,
      selectedComponentIds: id ? [id] : [],
      selectedWireId: null,
      inspectorOpen: Boolean(id),
    }),

  selectWire: (id) =>
    set({
      selectedWireId: id,
      selectedComponentId: null,
      selectedComponentIds: [],
      inspectorOpen: Boolean(id),
    }),

  clearSelection: () =>
    set({
      selectedComponentId: null,
      selectedComponentIds: [],
      selectedWireId: null,
      inspectorOpen: false,
    }),

  setHoveredHole: (hoveredHoleId) => set({ hoveredHoleId }),

  deleteSelected: () => {
    const state = get();
    if (state.selectedComponentIds.length > 1) {
      const idSet = new Set(state.selectedComponentIds);
      const nextCircuit = {
        ...state.circuit,
        components: state.circuit.components.filter((c) => !idSet.has(c.id)),
      };
      const probes = releaseMissingLeads(state.probes, nextCircuit.components);
      set({
        probes,
        ...pushHistory(state),
        circuit: nextCircuit,
        selectedComponentId: null,
        selectedComponentIds: [],
        inspectorOpen: false,
      });
      syncWorkerNow({ circuit: nextCircuit, instruments: state.instruments, probes });
    } else if (state.selectedComponentId) {
      state.removeComponent(state.selectedComponentId);
    } else if (state.selectedWireId) {
      state.removeWire(state.selectedWireId);
    }
  },

  // --------------------------------------------------------------------------
  // Probes, Voltage Flags & Instruments
  // --------------------------------------------------------------------------
  startPlacingProbe: (target) =>
    set({
      activeProbeTarget: target,
      toolMode: target ? 'probe' : 'select',
      placingComponentType: null,
    }),

  setProbeHole: (target, holeId) => {
    const state = get();
    if (holeId !== null && !isValidHole(holeId, state.circuit.boardSize) &&
        !(target.startsWith('dmm') && findLiftedContact(state.circuit.components, holeId))) return;
    if (target === 'vflag') {
      if (holeId) state.toggleVoltageFlag(holeId);
      set({
        activeProbeTarget: null,
        toolMode: state.toolMode === 'probe' ? 'select' : state.toolMode,
      });
      return;
    }
    const next = cloneProbes(state.probes);
    switch (target) {
      case 'psu1-pos':
        next.psu.ch1Pos = holeId;
        break;
      case 'psu1-neg':
        next.psu.ch1Neg = holeId;
        break;
      case 'psu2-pos':
        next.psu.ch2Pos = holeId;
        break;
      case 'psu2-neg':
        next.psu.ch2Neg = holeId;
        break;
      case 'dmm-red':
        next.multimeter.redHole = holeId;
        break;
      case 'dmm-black':
        next.multimeter.blackHole = holeId;
        break;
      case 'dmm2-red':
        next.multimeter2.redHole = holeId;
        break;
      case 'dmm2-black':
        next.multimeter2.blackHole = holeId;
        break;
      case 'awg-out':
        next.funcGen.outHole = holeId;
        break;
      case 'awg-gnd':
        next.funcGen.gndHole = holeId;
        break;
      case 'scope-ch1':
        next.oscilloscope.ch1Hole = holeId;
        break;
      case 'scope-ch2':
        next.oscilloscope.ch2Hole = holeId;
        break;
      case 'scope-gnd':
        next.oscilloscope.gndHole = holeId;
        break;
      case 'logic-0':
        next.logicAnalyzer.channels[0] = holeId;
        break;
      case 'logic-1':
        next.logicAnalyzer.channels[1] = holeId;
        break;
      case 'logic-2':
        next.logicAnalyzer.channels[2] = holeId;
        break;
      case 'logic-3':
        next.logicAnalyzer.channels[3] = holeId;
        break;
    }
    set({
      ...pushHistory(state),
      probes: next,
      activeProbeTarget: null,
      toolMode: state.toolMode === 'probe' ? 'select' : state.toolMode,
    });
    syncWorkerNow({ circuit: state.circuit, instruments: state.instruments, probes: next });
  },

  toggleVoltageFlag: (holeId) => {
    const state = get();
    const exists = state.probes.voltageFlags.includes(holeId);
    const nextFlags = exists
      ? state.probes.voltageFlags.filter((h) => h !== holeId)
      : [...state.probes.voltageFlags, holeId];
    const nextProbes = { ...cloneProbes(state.probes), voltageFlags: nextFlags };
    set({ ...pushHistory(state), probes: nextProbes });
    syncWorkerNow({ circuit: state.circuit, instruments: state.instruments, probes: nextProbes });
  },

  clearVoltageFlags: () => {
    const state = get();
    const nextProbes = { ...cloneProbes(state.probes), voltageFlags: [] };
    set({ ...pushHistory(state), probes: nextProbes });
    syncWorkerNow({ circuit: state.circuit, instruments: state.instruments, probes: nextProbes });
  },

  updatePsu: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      psu: { ...state.instruments.psu, ...partial },
    };
    if (Object.entries(partial).every(([k,v]) => Reflect.get(state.instruments.psu ?? {}, k) === v)) return;
    set({ ...editHistory(state, 'psu:' + Object.keys(partial).join(',')), instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updatePsu2: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      psu2: { ...state.instruments.psu2, ...partial },
    };
    if (Object.entries(partial).every(([k,v]) => Reflect.get(state.instruments.psu2 ?? {}, k) === v)) return;
    set({ ...editHistory(state, 'psu2:' + Object.keys(partial).join(',')), instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updateFuncGen: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      funcGen: { ...state.instruments.funcGen, ...partial },
    };
    if (Object.entries(partial).every(([k,v]) => Reflect.get(state.instruments.funcGen ?? {}, k) === v)) return;
    set({ ...editHistory(state, 'funcGen:' + Object.keys(partial).join(',')), instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updateMultimeter: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      multimeter: { ...state.instruments.multimeter, ...partial },
    };
    set({ instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updateMultimeter2: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      multimeter2: { ...state.instruments.multimeter2, ...partial },
    };
    set({ instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updateOscilloscope: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      oscilloscope: { ...state.instruments.oscilloscope, ...partial },
    };
    set({ instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  updateLogicAnalyzer: (partial) => {
    const state = get();
    const nextInstruments = {
      ...state.instruments,
      logicAnalyzer: { ...state.instruments.logicAnalyzer, ...partial },
    };
    set({ instruments: nextInstruments });
    syncWorkerNow({ circuit: state.circuit, instruments: nextInstruments, probes: state.probes });
  },

  // --------------------------------------------------------------------------
  // UI Chrome & Theme
  // --------------------------------------------------------------------------
  setActiveInstrumentTab: (activeInstrumentTab) =>
    set({ activeInstrumentTab, dockOpen: true }),

  togglePinnedInstrument: (tab) =>
    set((s) => {
      const exists = s.pinnedInstruments.includes(tab);
      const next = exists
        ? s.pinnedInstruments.filter((t) => t !== tab)
        : [...s.pinnedInstruments.slice(-1), tab];
      return { pinnedInstruments: next, dockOpen: true };
    }),

  setDockOpen: (dockOpen) => set({ dockOpen }),
  setDockHeight: (dockHeight) => set({ dockHeight: Math.max(180, Math.min(440, dockHeight)) }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  setChallengesOpen: (challengesOpen) => set({ challengesOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', next);
    }
    set({ theme: next });
  },

  setTheme: (theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    set({ theme });
  },

  toggleBreadboardFinish: () =>
    set((s) => ({
      breadboardFinish: s.breadboardFinish === 'precision' ? 'classic' : 'precision',
    })),

  setBreadboardFinish: (breadboardFinish) => set({ breadboardFinish }),

  toggleCurrentFlow: () => set((s) => ({ showCurrentFlow: !s.showCurrentFlow })),
  toggleVoltageMap: () => set((s) => ({ showVoltageMap: !s.showVoltageMap })),
  toggleThermalMap: () => set((s) => ({ showThermalMap: !s.showThermalMap })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),

  toggleSound: () => {
    const next = !get().soundEnabled;

    activeEngine?.setAudioEnabled?.(next);
    set({ soundEnabled: next });
  },

  // --------------------------------------------------------------------------
  // Connectivity Lookup
  // --------------------------------------------------------------------------
  getConnectedHoles: (holeId) => {
    const state = get();
    if (activeWorkerClient) {
      return activeWorkerClient.getConnectedHoles(holeId, state.circuit);
    }
    if (activeEngine) {
      return activeEngine.getConnectedHoles(holeId, state.circuit);
    }
    const visited = new Set<HoleId>();
    const queue: HoleId[] = [holeId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      for (const h of getStripHoles(curr, state.circuit.boardSize, state.circuit.bridgeSplitRails)) {
        if (!visited.has(h)) {
          visited.add(h);
          for (const w of state.circuit.wires) {
            if (w.fromHole === h && !visited.has(w.toHole)) queue.push(w.toHole);
            if (w.toHole === h && !visited.has(w.fromHole)) queue.push(w.fromHole);
          }
        }
      }
    }
    return Array.from(visited);
  },
}));

const DRAFT_KEY = 'protolab-project-draft-v1';

export function connectProjectDraft(storage: Pick<Storage, 'getItem' | 'setItem'>): () => void {
  const store = useSimulatorStore;
  try {
    const saved = storage.getItem(DRAFT_KEY);
    if (saved) {
      const { version, current, recovery, solved, theme } = JSON.parse(saved);
      if (version !== 1) throw new Error('Versión de borrador desconocida.');
      const project = decodeProject(current);
      const recoveryDraft = recovery ? decodeProject(recovery) : null;
      replaceProject(project, {
        recoveryDraft,
        historyPast: [], historyFuture: [], canUndo: false, canRedo: false,
        solvedChallengeIds: PRACTICE_CHALLENGES.filter(({ id }) => Array.isArray(solved) && solved.includes(id)).map(({ id }) => id),
        theme: theme === 'light' ? 'light' : 'dark',
        draftStatus: 'saved',
      });
    }
  } catch {
    store.setState({ draftStatus: 'unavailable' });
  }

  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const state = store.getState();
    let draftStatus: SimulatorStoreState['draftStatus'] = 'saved';
    try {
      storage.setItem(DRAFT_KEY, JSON.stringify({
        version: 1,
        current: projectSnapshot(state),
        recovery: state.recoveryDraft,
        solved: state.solvedChallengeIds,
        theme: state.theme,
      }));
    } catch {
      draftStatus = 'unavailable';
    }
    if (state.draftStatus !== draftStatus) store.setState({ draftStatus });
  };
  const hidden = () => { if (document.hidden) flush(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    window.addEventListener('protolab-lifecycle', flush);
    document.addEventListener('visibilitychange', hidden);
  }
  const unsubscribe = store.subscribe((state, prior) => {
    if (
      state.circuit === prior.circuit && state.probes === prior.probes && state.instruments === prior.instruments &&
      state.activePresetId === prior.activePresetId && state.activeChallengeId === prior.activeChallengeId &&
      state.timeScale === prior.timeScale && state.recoveryDraft === prior.recoveryDraft &&
      state.activeInstrumentTab === prior.activeInstrumentTab && state.dockOpen === prior.dockOpen &&
      state.isRunning === prior.isRunning && state.theme === prior.theme && state.solvedChallengeIds === prior.solvedChallengeIds
    ) return;

    dirty = true;
    if (state.recoveryDraft !== prior.recoveryDraft || state.probes !== prior.probes ||
        (state.circuit !== prior.circuit && !parameterEdits.has(state.circuit))) flush();
    else { clearTimeout(timer); timer = setTimeout(flush, 250); }
  });
  return () => {
    unsubscribe();
    flush();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('protolab-lifecycle', flush);
      document.removeEventListener('visibilitychange', hidden);
    }
  };
}

if (typeof window !== 'undefined') {
  try {
    connectProjectDraft(window.localStorage);
  } catch {
    useSimulatorStore.setState({ draftStatus: 'unavailable' });
  }
}
