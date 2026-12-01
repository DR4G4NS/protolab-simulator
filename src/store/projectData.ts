import { COMPONENT_CATALOG, findLiftedContact, isPlacementInBounds, isValidHole } from '../data/componentCatalog';
import { TERMINAL_ROWS } from '../types/circuit';
import type {
  BoardSize, CircuitData, ComponentInstance, ComponentType, DeepPartialInstrumentConfig,
  InstrumentConfig, ProbePlacement, Wire,
} from '../types/circuit';

export const CIRCUIT_FORMAT = 'protolab-circuit-v3';

export function fitsBoard(circuit: CircuitData, probes: Partial<ProbePlacement>, board: BoardSize): boolean {
  const validHole = (hole: string) => isValidHole(hole, board);
  const connections = [probes.psu, probes.funcGen, probes.oscilloscope];
  const validMeter = (group: ProbePlacement['multimeter'] | undefined) =>
    Object.values(group ?? {}).every(h => h === null || validHole(h) || !!findLiftedContact(circuit.components, h));
  return circuit.components.every((part) => (
    isPlacementInBounds(part.type, part.col, part.row, part.rotation, part.span, board) &&
    Object.values(part.pinOverrides ?? {}).every(validHole)
  )) && circuit.wires.every((wire) => validHole(wire.fromHole) && validHole(wire.toHole)) &&
    validMeter(probes.multimeter) && validMeter(probes.multimeter2) &&
    connections.every((group) => Object.values(group ?? {}).every((hole) => hole === null || validHole(hole))) &&
    (probes.logicAnalyzer?.channels ?? []).every((hole) => hole === null || validHole(hole)) &&
    (probes.voltageFlags ?? []).every(validHole);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isHole = (value: unknown) => typeof value === 'string' && isValidHole(value);
const isNullableHole = (value: unknown) => value === null || isHole(value);
const isProperty = (value: unknown) =>
  isFiniteNumber(value) || typeof value === 'string' || typeof value === 'boolean' ||
  (Array.isArray(value) && value.every((entry) => typeof entry === 'boolean'));

function isComponent(value: unknown): value is ComponentInstance {
  if (!isObject(value)) return false;
  const { id, type, label, col, row, rotation, span, properties, pinOverrides, liftedPins } = value;
  return typeof id === 'string' && id.length > 0 &&
    typeof type === 'string' && Object.hasOwn(COMPONENT_CATALOG, type) &&
    typeof label === 'string' && Number.isInteger(col) &&
    TERMINAL_ROWS.some((name) => name === row) &&
    [0, 90, 180, 270].some((angle) => angle === rotation) &&
    (span === undefined || (isFiniteNumber(span) && Number.isInteger(span) && span >= 1)) &&
    isObject(properties) && Object.values(properties).every(isProperty) &&
    (properties.dipStates === undefined || (Array.isArray(properties.dipStates) &&
      properties.dipStates.length === 4 && properties.dipStates.every((state) => typeof state === 'boolean'))) &&
    (liftedPins === undefined || (Array.isArray(liftedPins) && new Set(liftedPins).size === liftedPins.length &&
      liftedPins.every(id => COMPONENT_CATALOG[type as ComponentType].pins.some(pin => pin.id === id)))) &&
    (pinOverrides === undefined || (isObject(pinOverrides) && Object.values(pinOverrides).every(isHole)));
}

function isWire(value: unknown): value is Wire {
  if (!isObject(value)) return false;
  const { id, fromHole, toHole, color, style, waypoints, maxCurrent } = value;
  return typeof id === 'string' && id.length > 0 && isHole(fromHole) && isHole(toHole) &&
    typeof color === 'string' &&
    (style === undefined || ['curved', 'orthogonal', 'straight', 'rigid'].some((name) => name === style)) &&
    (maxCurrent === undefined || (isFiniteNumber(maxCurrent) && maxCurrent > 0)) &&
    (waypoints === undefined || (Array.isArray(waypoints) &&
      waypoints.every((point) => isObject(point) && isFiniteNumber(point.x) && isFiniteNumber(point.y))));
}

function validProbes(value: unknown): value is Partial<ProbePlacement> {
  if (!isObject(value)) return false;
  const probeGroups = ['psu', 'multimeter', 'multimeter2', 'funcGen', 'oscilloscope'];
  const analyzer = value.logicAnalyzer;
  return probeGroups.every((key) => value[key] === undefined ||
    (isObject(value[key]) && Object.values(value[key]).every(h => isNullableHole(h) ||
      ((key === 'multimeter' || key === 'multimeter2') && typeof h === 'string' && h.startsWith('leg:'))))) &&
    (analyzer === undefined || (isObject(analyzer) && Array.isArray(analyzer.channels) &&
      analyzer.channels.length === 4 && analyzer.channels.every(isNullableHole))) &&
    (value.voltageFlags === undefined || (Array.isArray(value.voltageFlags) && value.voltageFlags.every(isHole)));
}

const selections: Record<string, readonly unknown[]> = {
  waveform: ['sine', 'square', 'triangle', 'sawtooth'],
  mode: ['vdc', 'vac', 'idc', 'ohm', 'continuity', 'diode'],
  triggerEdge: ['rising', 'falling'],
  triggerChannel: [1, 2],
};

function validInstruments(value: unknown, defaults: InstrumentConfig): value is DeepPartialInstrumentConfig {
  if (!isObject(value)) return false;
  return Object.entries(defaults).every(([key, group]) => {
    const imported = value[key];
    if (imported === undefined) return true;
    if (!isObject(imported)) return false;
    return Object.entries(group).every(([field, fallback]) => {
      const entry = imported[field];
      if (entry === undefined) return true;
      const allowed = selections[field];
      if (allowed) return allowed.includes(entry);
      if (typeof fallback !== 'number') return typeof entry === typeof fallback;
      return isFiniteNumber(entry) &&
        (!['timeDiv', 'ch1VDiv', 'ch2VDiv', 'sampleRate', 'currentLimit', 'frequency'].includes(field) || entry > 0);
    });
  });
}

function hasUniqueIds(entries: Array<{ id: string }>): boolean {
  return new Set(entries.map(({ id }) => id)).size === entries.length;
}

export function parseProjectData(value: unknown, defaults: InstrumentConfig) {
  if (!isObject(value) || (value.format !== undefined && value.format !== CIRCUIT_FORMAT)) {
    throw new Error('La versión de este proyecto no es compatible.');
  }
  const { circuit, probes = {}, instruments = {} } = value;
  if (!isObject(circuit) || !Array.isArray(circuit.components) || !Array.isArray(circuit.wires) ||
      !circuit.components.every(isComponent) || !circuit.wires.every(isWire) ||
      !hasUniqueIds(circuit.components) || !hasUniqueIds(circuit.wires) ||
      (circuit.boardSize !== undefined && circuit.boardSize !== '400' && circuit.boardSize !== '830') ||
      (circuit.bridgeSplitRails !== undefined && typeof circuit.bridgeSplitRails !== 'boolean')) {
    throw new Error('El archivo contiene componentes, cables o una placa que no son válidos.');
  }
  if (!validProbes(probes) || !validInstruments(instruments, defaults)) {
    throw new Error('El archivo contiene puntas o ajustes de instrumentos que no son válidos.');
  }
  const data: CircuitData = {
    boardSize: circuit.boardSize ?? '830',
    bridgeSplitRails: circuit.bridgeSplitRails ?? true,
    components: circuit.components,
    wires: circuit.wires,
  };
  if (!fitsBoard(data, probes, '830')) {
    throw new Error('El archivo contiene conexiones fuera de la protoboard.');
  }
  // Earlier versions could save a 400-hole board with pieces outside its bounds.
  if (data.boardSize === '400' && !fitsBoard(data, probes, '400')) data.boardSize = '830';
  return { circuit: data, probes, instruments, metadata: value };
}
