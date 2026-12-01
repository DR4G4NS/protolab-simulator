// ============================================================================
// ProtoLab v3 — Shared Circuit, Breadboard, Thermal, Instrument & Sim Contracts
// Single source of truth used by @engine, @workbench, @instruments, @architect
// ============================================================================

export type BoardSize = '830' | '400';

export type TerminalRow = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j';

export const TERMINAL_ROWS: readonly TerminalRow[] = [
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
] as const;

export const TOP_TERMINAL_ROWS: readonly TerminalRow[] = ['a', 'b', 'c', 'd', 'e'] as const;
export const BOTTOM_TERMINAL_ROWS: readonly TerminalRow[] = ['f', 'g', 'h', 'i', 'j'] as const;

export type RailTrack = 'top-pos' | 'top-neg' | 'bot-pos' | 'bot-neg';

export const RAIL_TRACKS: readonly RailTrack[] = [
  'top-pos',
  'top-neg',
  'bot-pos',
  'bot-neg',
] as const;

/**
 * Canonical breadboard hole identifier:
 * - Terminal strip hole: `c${col}-${row}` (e.g. "c12-e", "c12-f", "c1-a", "c63-j")
 * - Power rail hole:     `rail-${track}-${index}` (e.g. "rail-top-pos-5", "rail-bot-neg-25")
 *   where index is 1..50 for 830-pt board (10 groups of 5) and 1..25 for 400-pt board (5 groups of 5).
 */
export type HoleId = string;

export interface ParsedTerminalHole {
  kind: 'terminal';
  col: number;
  row: TerminalRow;
  rowIndex: number; // 0..9
  half: 'top' | 'bottom'; // a-e = top, f-j = bottom
}

export interface ParsedRailHole {
  kind: 'rail';
  track: RailTrack;
  index: number; // 1..50 (830) or 1..25 (400)
  polarity: 'pos' | 'neg';
  side: 'top' | 'bot';
  half: 'left' | 'right'; // 1..25 = left, 26..50 = right
}

export type ParsedHole = ParsedTerminalHole | ParsedRailHole;

export type Rotation = 0 | 90 | 180 | 270;

export type ComponentCategory =
  | 'passives'
  | 'semiconductors'
  | 'controls'
  | 'ics'
  | 'sources';

export type ComponentType =
  // Passives & Protection
  | 'resistor'
  | 'potentiometer'
  | 'capacitor_ceramic'
  | 'capacitor_electrolytic'
  | 'inductor'
  | 'ldr'
  | 'thermistor'
  | 'fuse'
  // Semiconductors, Opto & Actuators
  | 'led'
  | 'led_rgb'
  | 'diode'
  | 'zener'
  | 'bjt_npn'
  | 'bjt_pnp'
  | 'mosfet_n'
  | 'seven_segment'
  | 'buzzer'
  | 'dc_motor'
  // Interactive Controls & Electromechanical
  | 'pushbutton'
  | 'switch_spdt'
  | 'dip_switch_4'
  | 'relay_spdt'
  // Power & Signal Sources
  | 'battery_9v'
  | 'power_rail_source'
  | 'func_gen_source'
  // Integrated Circuits
  | 'ic_555'
  | 'ic_lm358'
  | 'ic_74hc00'
  | 'ic_74hc08'
  | 'ic_74hc32'
  | 'ic_74hc04'
  | 'ic_74hc74'
  | 'ic_74hc86';

export type LedColor = 'red' | 'green' | 'blue' | 'yellow' | 'amber' | 'white';

export type WaveformType = 'sine' | 'square' | 'triangle' | 'sawtooth';

export type FailureMode =
  | 'none'
  | 'overheating'
  | 'burned'
  | 'exploded'
  | 'shorted'
  | 'blown';

export type WireStyle = 'curved' | 'orthogonal' | 'straight' | 'rigid';

export interface PinDefinition {
  /** Machine pin id (e.g. "1", "2", "A", "K", "E", "B", "C", "wiper", "COIL+") */
  id: string;
  /** Short silkscreen/tooltip label (e.g. "TRIG", "OUT", "Ánodo") */
  name: string;
  /** Pin offset in columns from component anchor col when rotation === 0 */
  dx: number;
  /** Pin offset in TERMINAL_ROWS index from component anchor row when rotation === 0 */
  dy: number;
  /** Optional Spanish hint shown in tooltips / pinout popover */
  description?: string;
}

export interface ComponentPropertyOption {
  label: string;
  value: number | string;
}

export interface ComponentPropertySpec {
  key: string;
  label: string;
  kind: 'number' | 'select' | 'boolean' | 'color' | 'dip4';
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  logScale?: boolean;
  presets?: ComponentPropertyOption[];
  options?: { label: string; value: string }[];
}

export interface ComponentProperties {
  resistance?: number; // Ohms
  capacitance?: number; // Farads
  inductance?: number; // Henries
  color?: LedColor;
  wiper?: number; // 0..1
  pressed?: boolean;
  switchState?: 'A' | 'B';
  dipStates?: [boolean, boolean, boolean, boolean];
  voltage?: number; // Volts (e.g. battery_9v = 9)
  frequency?: number; // Hz
  amplitude?: number; // V peak
  offset?: number; // V DC
  waveform?: WaveformType;
  lightLevel?: number; // 0..100 %
  temperature?: number; // °C (-10..100) for NTC sensor
  beta?: number; // BJT hFE
  vZener?: number; // Zener breakdown voltage (V)
  vThreshold?: number; // MOSFET Vth (V)
  /** Rated max power dissipation in Watts (e.g. 0.125, 0.25, 0.5, 1, 5) */
  wattage?: number;
  /** Legacy alias for wattage kept for backwards compatibility */
  powerRating?: number;
  /** Rated max working voltage in Volts (electrolytic caps / motors) */
  ratedVoltage?: number;
  /** Rated trip current in Amperes (fuses) */
  ratedCurrent?: number;
  /** Nominal relay coil activation voltage in Volts */
  coilVoltage?: number;
  /** Visual/electrical mirror flag */
  flipped?: boolean;
  commonAnode?: boolean;
  burned?: boolean;
  [key: string]: number | string | boolean | boolean[] | undefined;
}

export interface ComponentCatalogEntry {
  type: ComponentType;
  name: string;
  shortName: string;
  /** Crisp miniature hardware spec badge shown on palette cards (e.g. "1/4W", "DIP-8", "16V") */
  specBadge: string;
  category: ComponentCategory;
  description: string;
  prefix: string;
  /** True for DIP ICs, 4-pin pushbuttons, DIP switches, 7-seg displays, SPDT relays */
  straddlesTrench: boolean;
  /** Default pin span in columns for 2-pin axial components */
  defaultSpan?: number;
  minSpan?: number;
  maxSpan?: number;
  allowedRotations: Rotation[];
  pins: PinDefinition[];
  defaultProperties: ComponentProperties;
  propertySpecs: ComponentPropertySpec[];
}

export interface ComponentInstance {
  id: string;
  type: ComponentType;
  label: string;
  col: number;
  row: TerminalRow;
  rotation: Rotation;
  /** Column/row span for 2-pin axial components (defaults to catalog.defaultSpan) */
  span?: number;
  /** Optional explicit hole overrides by pin id */
  pinOverrides?: Record<string, HoleId>;
  /** Pins physically lifted out of their mounting holes. */
  liftedPins?: string[];
  properties: ComponentProperties;
}

export interface WireWaypoint {
  x: number;
  y: number;
}

export interface Wire {
  id: string;
  fromHole: HoleId;
  toHole: HoleId;
  color: string;
  style?: WireStyle;
  maxCurrent?: number;
  waypoints?: WireWaypoint[];
}

export interface CircuitData {
  boardSize: BoardSize;
  /** When true, left (1..25) and right (26..50) halves of each 830-pt power rail are internally bridged */
  bridgeSplitRails: boolean;
  components: ComponentInstance[];
  wires: Wire[];
}

// ============================================================================
// Probes & Virtual Lab Instruments (v3 Expanded Draggable Leads + Dual PSU/DMM)
// ============================================================================

export interface ProbePlacement {
  psu: {
    ch1Pos: HoleId | null;
    ch1Neg: HoleId | null;
    ch2Pos: HoleId | null;
    ch2Neg: HoleId | null;
  };
  multimeter: {
    redHole: HoleId | null;
    blackHole: HoleId | null;
  };
  multimeter2: {
    redHole: HoleId | null;
    blackHole: HoleId | null;
  };
  funcGen: {
    outHole: HoleId | null;
    gndHole: HoleId | null;
  };
  oscilloscope: {
    ch1Hole: HoleId | null;
    ch2Hole: HoleId | null;
    gndHole: HoleId | null;
  };
  logicAnalyzer: {
    channels: [HoleId | null, HoleId | null, HoleId | null, HoleId | null];
  };
  /** Unlimited pinned live voltage tags directly on breadboard holes */
  voltageFlags: HoleId[];
}

export type ActiveProbeTarget =
  | 'psu1-pos'
  | 'psu1-neg'
  | 'psu2-pos'
  | 'psu2-neg'
  | 'dmm-red'
  | 'dmm-black'
  | 'dmm2-red'
  | 'dmm2-black'
  | 'awg-out'
  | 'awg-gnd'
  | 'scope-ch1'
  | 'scope-ch2'
  | 'scope-gnd'
  | 'logic-0'
  | 'logic-1'
  | 'logic-2'
  | 'logic-3'
  | 'vflag'
  | null;

export type MultimeterMode = 'vdc' | 'vac' | 'idc' | 'ohm' | 'continuity' | 'diode';

export interface PsuConfig {
  voltage: number; // 0..24 V
  currentLimit: number; // 0.01..5.0 A
  enabled: boolean;
  /** When true (CH1), PSU + connects to top-pos & bot-pos rails, and PSU - (GND) to top-neg & bot-neg */
  autoConnectRails: boolean;
}

export interface FuncGenConfig {
  waveform: WaveformType;
  frequency: number; // 1..50000 Hz
  amplitude: number; // 0.1..12 V (peak)
  offset: number; // -12..12 V
  dutyCycle: number; // 0.05..0.95
  enabled: boolean;
}

export interface MultimeterConfig {
  mode: MultimeterMode;
  hold: boolean;
  rel: boolean;
  relOffset: number;
  soundEnabled: boolean;
  /** Used for DMM 2 Dual Mode visibility/activation */
  enabled?: boolean;
}

export interface OscilloscopeConfig {
  timeDiv: number; // seconds per division (e.g. 0.001 = 1ms/div)
  ch1VDiv: number; // volts per division (e.g. 2 = 2V/div)
  ch2VDiv: number;
  ch1Offset: number; // divisions offset (-4..4)
  ch2Offset: number;
  triggerLevel: number; // Volts
  triggerEdge: 'rising' | 'falling';
  triggerChannel: 1 | 2;
  running: boolean;
  ch1Enabled: boolean;
  ch2Enabled: boolean;
}

export interface LogicAnalyzerConfig {
  enabled: boolean;
  sampleRate: number; // Hz
  thresholdVoltage: number; // Volts (default 2.5V for 5V CMOS)
}

export interface InstrumentConfig {
  psu: PsuConfig;
  psu2: PsuConfig;
  funcGen: FuncGenConfig;
  multimeter: MultimeterConfig;
  multimeter2: MultimeterConfig;
  oscilloscope: OscilloscopeConfig;
  logicAnalyzer: LogicAnalyzerConfig;
}

// ============================================================================
// Simulation Telemetry, Thermal Physics & Failure Events
// ============================================================================

export type ComponentStatus = 'ok' | 'warning' | 'burned' | 'short';

export interface ComponentTelemetry {
  pinVoltages: Record<string, number>;
  current: number; // Amperes
  voltageDrop: number; // Volts
  power: number; // Watts
  status: ComponentStatus;
  statusMessage?: string;
  /** Live thermal model temperature in °C (ambient 25°C) */
  temperatureC?: number;
  /** Normalized thermal stress 0..1 (>=0.6 overheating, >=1.0 failure) */
  thermalStress?: number;
  /** Specific physical failure state */
  failureMode?: FailureMode;
  /** Signed angular velocity in RPM for dc_motor */
  motorRpm?: number;
  /** True when relay_spdt coil is energized (COM connected to NO) */
  relayEngaged?: boolean;
  /** 0..1 optical intensity for single LEDs */
  brightness?: number;
  /** [R, G, B] 0..1 optical intensities for RGB LED */
  rgbBrightness?: [number, number, number];
  /** 8 booleans for 7-segment display: [a, b, c, d, e, f, g, dp] */
  segmentStates?: boolean[];
  /** 8 normalized brightness values 0..1 for [a, b, c, d, e, f, g, dp] */
  segmentBrightness?: number[];
  /** -1..1 normalized charge ratio for capacitors */
  chargeRatio?: number;
  /** Active tone frequency in Hz for piezo buzzer (0 when silent) */
  buzzerFreq?: number;
  /** Internal state snapshot for ICs */
  icState?: Record<string, unknown>;
}

export interface WireTelemetry {
  current: number;
  temperatureC: number;
  thermalStress: number;
  shorted: boolean;
  melted: boolean;
}

export type ThermalEventKind =
  | 'explosion'
  | 'spark'
  | 'burn'
  | 'fuse_blow'
  | 'relay_click';

export interface ThermalEvent {
  id: string;
  kind: ThermalEventKind;
  holeId?: HoleId;
  componentId?: string;
  wireId?: string;
  timestamp: number;
}

export interface PsuTelemetry {
  actualVoltage: number;
  actualCurrent: number;
  mode: 'CV' | 'CC' | 'OFF';
  power: number;
}

export interface MultimeterReading {
  value: number | null;
  formatted: string;
  unit: string;
  overload: boolean;
  continuityBeep: boolean;
  status?: 'missing-probes' | 'energized';
  min?: number | null;
  max?: number | null;
}

export interface ChannelStats {
  vpp: number;
  vrms: number;
  vmax: number;
  vmin: number;
  vavg: number;
  freq: number | null;
  duty: number | null;
}

export type ScopeChannelStatus = 'ready' | 'missing-probe' | 'missing-reference' | 'acquiring' | 'undersampled';

export interface ScopeBuffer {
  ch1: number[];
  ch2: number[];
  /** Optional zero-copy Float64Array views for 60fps imperative canvas rendering */
  ch1F64?: Float64Array;
  ch2F64?: Float64Array;
  sampleDt: number;
  triggerIndex: number;
  triggered: boolean;
  status: { ch1: ScopeChannelStatus; ch2: ScopeChannelStatus };
  stats: {
    ch1: ChannelStats;
    ch2: ChannelStats;
  };
}

export type LogicState = 'H' | 'L' | 'Z';

export interface LogicBuffer {
  channels: [number[], number[], number[], number[]];
  states: [LogicState, LogicState, LogicState, LogicState];
  sampleDt: number;
  status: 'ready' | 'acquiring' | 'undersampled';
}

export interface DiagnosticMessage {
  wireId?: string;
  id: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  componentId?: string;
}

export interface SimulationResult {
  nodeVoltages: Record<HoleId, number>;
  holeToNet: Record<HoleId, string>;
  wireCurrents: Record<string, number>;
  wireTelemetry?: Record<string, WireTelemetry>;
  componentTelemetry: Record<string, ComponentTelemetry>;
  psuTelemetry: PsuTelemetry;
  psu2Telemetry?: PsuTelemetry;
  multimeterReading: MultimeterReading;
  multimeter2Reading?: MultimeterReading;
  scopeBuffer: ScopeBuffer;
  logicBuffer: LogicBuffer;
  diagnostics: DiagnosticMessage[];
  events?: ThermalEvent[];
  hasDamagedParts?: boolean;
  simTime: number;
  converged: boolean;
  /** True when the DC circuit has settled to steady-state (allows skipping redundant UI/MNA work) */
  steadyState?: boolean;
}

/**
 * Synchronous engine interface implemented by `src/engine` (tests and direct simulation).
 */
export interface ISimulatorEngine {
  step(
    circuit: CircuitData,
    instruments: InstrumentConfig,
    probes: ProbePlacement,
    dt: number,
  ): SimulationResult;
  reset(): void;
  resetBurned?(componentId?: string): void;
  repairAll?(): void;
  getConnectedHoles(holeId: HoleId, circuit: CircuitData): HoleId[];
  setAudioEnabled?(enabled: boolean): void;
}

/**
 * Off-main-thread Web Worker simulator client interface implemented by `src/engine/workerClient.ts`.
 */
export interface IWorkerSimulatorClient {
  clearPendingStep(): void;
  readonly workerReady?: boolean;
  readonly isWorkerBacked: boolean;
  syncState(circuit: CircuitData, instruments: InstrumentConfig, probes: ProbePlacement): void;
  requestStep(dt: number): void;
  onResult(listener: (result: SimulationResult) => void): () => void;
  reset(): void;
  resetBurned(componentId?: string): void;
  repairAll?(): void;
  setAudioEnabled(enabled: boolean, effectsEnabled?: boolean): void;
  getConnectedHoles(holeId: HoleId, circuit: CircuitData): HoleId[];
  dispose(): void;
}

// ============================================================================
// Presets, Practice Challenges & UI State Types
// ============================================================================

export type ToolMode = 'select' | 'wire' | 'pan' | 'place' | 'probe';
export type TimeScale = 1 | 0.1 | 0.001;
export type InstrumentTab = 'psu' | 'multimeter' | 'oscilloscope' | 'funcgen' | 'logic';
export type ThemeMode = 'dark' | 'light';
export type BreadboardFinish = 'precision' | 'classic';

export interface DeepPartialInstrumentConfig {
  psu?: Partial<PsuConfig>;
  psu2?: Partial<PsuConfig>;
  funcGen?: Partial<FuncGenConfig>;
  multimeter?: Partial<MultimeterConfig>;
  multimeter2?: Partial<MultimeterConfig>;
  oscilloscope?: Partial<OscilloscopeConfig>;
  logicAnalyzer?: Partial<LogicAnalyzerConfig>;
}

export interface CircuitPreset {
  id: string;
  name: string;
  category: string;
  difficulty: 'Básico' | 'Intermedio' | 'Avanzado';
  description: string;
  circuit: CircuitData;
  probes: ProbePlacement;
  instruments: DeepPartialInstrumentConfig;
  recommendedTimeScale?: TimeScale;
  recommendedInstrumentTab?: InstrumentTab;
  recommendedDockOpen?: boolean;
}

export interface ChallengeEvaluation {
  passed: boolean;
  progress?: number; // 0..100
  hint: string;
}

export interface PracticeChallenge {
  id: string;
  title: string;
  difficulty: 'Básico' | 'Intermedio' | 'Avanzado';
  category: string;
  description: string;
  objective: string;
  starterPresetId?: string;
  starterCircuit?: CircuitData;
  prepareStarter?: (circuit: CircuitData, instruments: InstrumentConfig, probes: ProbePlacement) => void;
  starterProbes?: ProbePlacement;
  starterInstruments?: DeepPartialInstrumentConfig;
  evaluate: (
    result: SimulationResult,
    circuit: CircuitData,
    instruments: InstrumentConfig,
    probes: ProbePlacement,
  ) => ChallengeEvaluation;
}
