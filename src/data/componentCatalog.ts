import {
  BoardSize,
  ComponentCatalogEntry,
  ComponentCategory,
  ComponentInstance,
  ComponentType,
  HoleId,
  ParsedHole,
  PinDefinition,
  RailTrack,
  Rotation,
  TERMINAL_ROWS,
  TerminalRow,
} from '../types/circuit';

// ============================================================================
// Wire Color Palette (10 realistic PVC jumper insulation colors)
// ============================================================================

export interface WireColorOption {
  name: string;
  hex: string;
}

export const WIRE_COLORS: readonly WireColorOption[] = [
  { name: 'Rojo (+V)', hex: '#EF4444' },
  { name: 'Negro (GND)', hex: '#1E222B' },
  { name: 'Naranja', hex: '#FF5C1A' },
  { name: 'Ámbar', hex: '#EAB308' },
  { name: 'Esmeralda', hex: '#10B981' },
  { name: 'Azul', hex: '#3B82F6' },
  { name: 'Cian', hex: '#06B6D4' },
  { name: 'Violeta', hex: '#A855F7' },
  { name: 'Blanco', hex: '#E5E7EB' },
  { name: 'Lima', hex: '#84CC16' },
] as const;

export const CATEGORY_LABELS: Record<ComponentCategory, string> = {
  passives: 'Pasivos',
  semiconductors: 'Semis',
  controls: 'Control',
  ics: 'ICs',
  sources: 'Fuentes',
};

// ============================================================================
// Breadboard Geometry & Hole Coordinate Utilities (Single Source of Truth)
// ============================================================================

export function getBoardColumns(boardSize: BoardSize): number {
  return boardSize === '830' ? 63 : 30;
}

export function getRailHolesCount(boardSize: BoardSize): number {
  return boardSize === '830' ? 50 : 25;
}

export function makeTerminalHole(col: number, row: TerminalRow): HoleId {
  return `c${col}-${row}`;
}

export function makeRailHole(track: RailTrack, index: number): HoleId {
  return `rail-${track}-${index}`;
}

const TERMINAL_RE = /^c(\d+)-([a-j])$/;
const RAIL_RE = /^rail-(top-pos|top-neg|bot-pos|bot-neg)-(\d+)$/;

export function parseHoleId(holeId: HoleId): ParsedHole | null {
  const tm = TERMINAL_RE.exec(holeId);
  if (tm) {
    const col = Number(tm[1]);
    const row = tm[2] as TerminalRow;
    const rowIndex = TERMINAL_ROWS.indexOf(row);
    return {
      kind: 'terminal',
      col,
      row,
      rowIndex,
      half: rowIndex < 5 ? 'top' : 'bottom',
    };
  }
  const rm = RAIL_RE.exec(holeId);
  if (rm) {
    const track = rm[1] as RailTrack;
    const index = Number(rm[2]);
    return {
      kind: 'rail',
      track,
      index,
      polarity: track.endsWith('pos') ? 'pos' : 'neg',
      side: track.startsWith('top') ? 'top' : 'bot',
      half: index <= 25 ? 'left' : 'right',
    };
  }
  return null;
}

export function isValidHole(holeId: HoleId, boardSize: BoardSize = '830'): boolean {
  const parsed = parseHoleId(holeId);
  if (!parsed) return false;
  if (parsed.kind === 'terminal') {
    const maxCol = getBoardColumns(boardSize);
    return parsed.col >= 1 && parsed.col <= maxCol;
  }
  const maxRail = getRailHolesCount(boardSize);
  return parsed.index >= 1 && parsed.index <= maxRail;
}

export function getBreadboardStripId(
  holeId: HoleId,
  bridgeSplitRails = true,
): string | null {
  const parsed = parseHoleId(holeId);
  if (!parsed) return null;
  if (parsed.kind === 'terminal') {
    return `strip-c${parsed.col}-${parsed.half}`;
  }
  if (bridgeSplitRails) {
    return `strip-rail-${parsed.track}`;
  }
  return `strip-rail-${parsed.track}-${parsed.half}`;
}

export function getStripHoles(
  holeId: HoleId,
  boardSize: BoardSize = '830',
  bridgeSplitRails = true,
): HoleId[] {
  const parsed = parseHoleId(holeId);
  if (!parsed) return [];
  if (parsed.kind === 'terminal') {
    const rows: readonly TerminalRow[] =
      parsed.half === 'top' ? ['a', 'b', 'c', 'd', 'e'] : ['f', 'g', 'h', 'i', 'j'];
    return rows.map((r) => makeTerminalHole(parsed.col, r));
  }
  const maxRail = getRailHolesCount(boardSize);
  const start = bridgeSplitRails ? 1 : parsed.half === 'left' ? 1 : 26;
  const end = bridgeSplitRails
    ? maxRail
    : parsed.half === 'left'
      ? Math.min(25, maxRail)
      : maxRail;
  const out: HoleId[] = [];
  for (let i = start; i <= end; i++) {
    out.push(makeRailHole(parsed.track, i));
  }
  return out;
}

// ============================================================================
// Component Pin Footprint Definitions (32 Components)
// ============================================================================

function makeDipPins(
  totalPins: 8 | 14,
  pinNames: string[],
  pinDescriptions?: string[],
): PinDefinition[] {
  const half = totalPins / 2;
  const pins: PinDefinition[] = [];
  for (let i = 0; i < half; i++) {
    pins.push({
      id: String(i + 1),
      name: pinNames[i] ?? `P${i + 1}`,
      dx: i,
      dy: 1,
      description: pinDescriptions?.[i],
    });
  }
  for (let i = 0; i < half; i++) {
    const pinNum = half + 1 + i;
    pins.push({
      id: String(pinNum),
      name: pinNames[pinNum - 1] ?? `P${pinNum}`,
      dx: half - 1 - i,
      dy: 0,
      description: pinDescriptions?.[pinNum - 1],
    });
  }
  return pins;
}

export const COMPONENT_CATALOG: Record<ComponentType, ComponentCatalogEntry> = {
  // --------------------------------------------------------------------------
  // PASSIVES & PROTECTION
  // --------------------------------------------------------------------------
  resistor: {
    type: 'resistor',
    name: 'Resistencia',
    shortName: 'Resistencia',
    specBadge: '1/4W',
    category: 'passives',
    description: 'Resistencia axial de película metálica con código EIA de 4 bandas y modelo térmico real.',
    prefix: 'R',
    straddlesTrench: false,
    defaultSpan: 4,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'T1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'T2', dx: 4, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { resistance: 220, wattage: 0.25, powerRating: 0.25 },
    propertySpecs: [
      {
        key: 'resistance',
        label: 'Resistencia',
        kind: 'number',
        unit: 'Ω',
        min: 1,
        max: 10_000_000,
        logScale: true,
        presets: [
          { label: '15 Ω', value: 15 },
          { label: '47 Ω', value: 47 },
          { label: '100 Ω', value: 100 },
          { label: '220 Ω', value: 220 },
          { label: '330 Ω', value: 330 },
          { label: '1 kΩ', value: 1000 },
          { label: '4.7 kΩ', value: 4700 },
          { label: '10 kΩ', value: 10000 },
          { label: '47 kΩ', value: 47000 },
          { label: '100 kΩ', value: 100000 },
        ],
      },
      {
        key: 'wattage',
        label: 'Potencia nominal',
        kind: 'number',
        unit: 'W',
        min: 0.125,
        max: 5,
        step: 0.125,
        presets: [
          { label: '1/8 W', value: 0.125 },
          { label: '1/4 W', value: 0.25 },
          { label: '1/2 W', value: 0.5 },
          { label: '1 W', value: 1 },
          { label: '5 W', value: 5 },
        ],
      },
    ],
  },

  potentiometer: {
    type: 'potentiometer',
    name: 'Potenciómetro',
    shortName: 'Potenciómetro',
    specBadge: '10kΩ',
    category: 'passives',
    description: 'Resistencia variable lineal de 3 terminales con cursor ajustable en vivo.',
    prefix: 'RV',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'T1', dx: 0, dy: 0, description: 'Extremo izquierdo (0%)' },
      { id: '2', name: 'W', dx: 1, dy: 0, description: 'Cursor central (Wiper)' },
      { id: '3', name: 'T2', dx: 2, dy: 0, description: 'Extremo derecho (100%)' },
    ],
    defaultProperties: { resistance: 10000, wiper: 0.5 },
    propertySpecs: [
      {
        key: 'resistance',
        label: 'Resistencia total',
        kind: 'number',
        unit: 'Ω',
        min: 100,
        max: 1_000_000,
        logScale: true,
        presets: [
          { label: '1 kΩ', value: 1000 },
          { label: '10 kΩ', value: 10000 },
          { label: '50 kΩ', value: 50000 },
          { label: '100 kΩ', value: 100000 },
        ],
      },
      {
        key: 'wiper',
        label: 'Posición del cursor',
        kind: 'number',
        unit: '%',
        min: 0,
        max: 1,
        step: 0.01,
      },
    ],
  },

  capacitor_ceramic: {
    type: 'capacitor_ceramic',
    name: 'Condensador Cerámico',
    shortName: 'Cap. Cerámico',
    specBadge: '100nF',
    category: 'passives',
    description: 'Condensador no polarizado ideal para desacoplo y filtros de señal.',
    prefix: 'C',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'T1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'T2', dx: 2, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { capacitance: 100e-9 },
    propertySpecs: [
      {
        key: 'capacitance',
        label: 'Capacitancia',
        kind: 'number',
        unit: 'F',
        min: 1e-12,
        max: 10e-6,
        logScale: true,
        presets: [
          { label: '1 nF', value: 1e-9 },
          { label: '10 nF', value: 10e-9 },
          { label: '100 nF', value: 100e-9 },
          { label: '1 µF', value: 1e-6 },
        ],
      },
    ],
  },

  capacitor_electrolytic: {
    type: 'capacitor_electrolytic',
    name: 'Condensador Electrolítico',
    shortName: 'Cap. Electrolít.',
    specBadge: '16V',
    category: 'passives',
    description: 'Condensador polarizado de alta capacidad. ¡Explota si se invierte la polaridad o se supera su voltaje nominal!',
    prefix: 'C',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: '+', dx: 0, dy: 0, description: 'Ánodo positivo (+)' },
      { id: '2', name: '-', dx: 2, dy: 0, description: 'Cátodo negativo (−, franja)' },
    ],
    defaultProperties: { capacitance: 10e-6, ratedVoltage: 16 },
    propertySpecs: [
      {
        key: 'capacitance',
        label: 'Capacitancia',
        kind: 'number',
        unit: 'F',
        min: 1e-6,
        max: 4700e-6,
        logScale: true,
        presets: [
          { label: '1 µF', value: 1e-6 },
          { label: '10 µF', value: 10e-6 },
          { label: '47 µF', value: 47e-6 },
          { label: '100 µF', value: 100e-6 },
          { label: '470 µF', value: 470e-6 },
        ],
      },
      {
        key: 'ratedVoltage',
        label: 'Tensión máx.',
        kind: 'number',
        unit: 'V',
        min: 6.3,
        max: 50,
        step: 0.1,
        presets: [
          { label: '6.3 V', value: 6.3 },
          { label: '16 V', value: 16 },
          { label: '25 V', value: 25 },
          { label: '50 V', value: 50 },
        ],
      },
    ],
  },

  inductor: {
    type: 'inductor',
    name: 'Inductor / Bobina',
    shortName: 'Inductor',
    specBadge: '10mH',
    category: 'passives',
    description: 'Bobina inductiva para filtros RL/RLC y almacenamiento de energía magnética.',
    prefix: 'L',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'L1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'L2', dx: 3, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { inductance: 10e-3 },
    propertySpecs: [
      {
        key: 'inductance',
        label: 'Inductancia',
        kind: 'number',
        unit: 'H',
        min: 1e-6,
        max: 10,
        logScale: true,
        presets: [
          { label: '100 µH', value: 100e-6 },
          { label: '1 mH', value: 1e-3 },
          { label: '10 mH', value: 10e-3 },
          { label: '100 mH', value: 100e-3 },
        ],
      },
    ],
  },

  ldr: {
    type: 'ldr',
    name: 'Fotorresistencia (LDR)',
    shortName: 'Sensor LDR',
    specBadge: 'CdS',
    category: 'passives',
    description: 'Resistor dependiente de la luz (CdS). Reduce su resistencia al aumentar la iluminación.',
    prefix: 'LDR',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'T1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'T2', dx: 2, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { lightLevel: 50 },
    propertySpecs: [
      {
        key: 'lightLevel',
        label: 'Nivel de luz',
        kind: 'number',
        unit: '%',
        min: 0,
        max: 100,
        step: 1,
      },
    ],
  },

  thermistor: {
    type: 'thermistor',
    name: 'Termistor NTC 10k',
    shortName: 'Termistor NTC',
    specBadge: '10k NTC',
    category: 'passives',
    description: 'Sensor de temperatura NTC: su resistencia baja al subir la temperatura.',
    prefix: 'TH',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'T1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'T2', dx: 2, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { temperature: 25, resistance: 10000 },
    propertySpecs: [
      {
        key: 'temperature',
        label: 'Temperatura',
        kind: 'number',
        unit: '°C',
        min: -10,
        max: 100,
        step: 1,
      },
    ],
  },

  fuse: {
    type: 'fuse',
    name: 'Fusible de Vidrio',
    shortName: 'Fusible',
    specBadge: '250mA',
    category: 'passives',
    description: 'Protección térmica I²t: abre el circuito instantáneamente si la corriente supera su límite nominal.',
    prefix: 'F',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '1', name: 'F1', dx: 0, dy: 0, description: 'Terminal 1' },
      { id: '2', name: 'F2', dx: 3, dy: 0, description: 'Terminal 2' },
    ],
    defaultProperties: { ratedCurrent: 0.25 },
    propertySpecs: [
      {
        key: 'ratedCurrent',
        label: 'Corriente nominal',
        kind: 'number',
        unit: 'A',
        min: 0.05,
        max: 2.0,
        step: 0.05,
        presets: [
          { label: '50 mA', value: 0.05 },
          { label: '100 mA', value: 0.1 },
          { label: '250 mA', value: 0.25 },
          { label: '500 mA', value: 0.5 },
          { label: '1 A', value: 1.0 },
          { label: '2 A', value: 2.0 },
        ],
      },
    ],
  },

  // --------------------------------------------------------------------------
  // SEMICONDUCTORS, OPTO & ACTUATORS
  // --------------------------------------------------------------------------
  led: {
    type: 'led',
    name: 'Diodo LED 5mm',
    shortName: 'LED 5mm',
    specBadge: '20mA',
    category: 'semiconductors',
    description: 'Diodo emisor de luz con caída directa según color, sobrecalentamiento y ruptura por sobrecorriente.',
    prefix: 'LED',
    straddlesTrench: false,
    defaultSpan: 1,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'A', name: 'Ánodo (+)', dx: 0, dy: 0, description: 'Terminal positivo (pata larga)' },
      { id: 'K', name: 'Cátodo (−)', dx: 1, dy: 0, description: 'Terminal negativo (lado plano)' },
    ],
    defaultProperties: { color: 'red' },
    propertySpecs: [
      {
        key: 'color',
        label: 'Color del LED',
        kind: 'color',
        options: [
          { label: 'Rojo (1.9V)', value: 'red' },
          { label: 'Ámbar (2.0V)', value: 'amber' },
          { label: 'Amarillo (2.0V)', value: 'yellow' },
          { label: 'Verde (2.2V)', value: 'green' },
          { label: 'Azul (3.0V)', value: 'blue' },
          { label: 'Blanco (3.1V)', value: 'white' },
        ],
      },
    ],
  },

  led_rgb: {
    type: 'led_rgb',
    name: 'LED RGB (Cátodo Común)',
    shortName: 'LED RGB',
    specBadge: 'RGB',
    category: 'semiconductors',
    description: 'LED tricolor de 4 terminales con mezcla óptica aditiva de Rojo, Verde y Azul.',
    prefix: 'RGB',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'R', name: 'R', dx: 0, dy: 0, description: 'Ánodo Rojo' },
      { id: 'COM', name: 'GND', dx: 1, dy: 0, description: 'Cátodo común' },
      { id: 'G', name: 'G', dx: 2, dy: 0, description: 'Ánodo Verde' },
      { id: 'B', name: 'B', dx: 3, dy: 0, description: 'Ánodo Azul' },
    ],
    defaultProperties: { commonAnode: false },
    propertySpecs: [],
  },

  diode: {
    type: 'diode',
    name: 'Diodo Rectificador 1N4007',
    shortName: 'Diodo 1N4007',
    specBadge: '1A',
    category: 'semiconductors',
    description: 'Diodo de silicio de propósito general con caída directa de ~0.7 V.',
    prefix: 'D',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'A', name: 'Ánodo', dx: 0, dy: 0, description: 'Ánodo (+)' },
      { id: 'K', name: 'Cátodo', dx: 3, dy: 0, description: 'Cátodo (−, banda plateada)' },
    ],
    defaultProperties: {},
    propertySpecs: [],
  },

  zener: {
    type: 'zener',
    name: 'Diodo Zener',
    shortName: 'Diodo Zener',
    specBadge: '5.1V',
    category: 'semiconductors',
    description: 'Diodo regulador que estabiliza la tensión en polarización inversa a Vz.',
    prefix: 'DZ',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 1,
    maxSpan: 12,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'A', name: 'Ánodo', dx: 0, dy: 0, description: 'Ánodo' },
      { id: 'K', name: 'Cátodo', dx: 3, dy: 0, description: 'Cátodo (banda negra, conectar al + para regular)' },
    ],
    defaultProperties: { vZener: 5.1 },
    propertySpecs: [
      {
        key: 'vZener',
        label: 'Tensión Zener (Vz)',
        kind: 'number',
        unit: 'V',
        min: 2.4,
        max: 18,
        step: 0.1,
        presets: [
          { label: '3.3 V', value: 3.3 },
          { label: '5.1 V', value: 5.1 },
          { label: '6.8 V', value: 6.8 },
          { label: '9.1 V', value: 9.1 },
          { label: '12 V', value: 12 },
        ],
      },
    ],
  },

  bjt_npn: {
    type: 'bjt_npn',
    name: 'Transistor NPN (2N2222)',
    shortName: 'NPN 2N2222',
    specBadge: 'TO-92',
    category: 'semiconductors',
    description: 'Transistor bipolar NPN TO-92 para conmutación y amplificación de señal.',
    prefix: 'Q',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'E', name: 'E', dx: 0, dy: 0, description: 'Emisor' },
      { id: 'B', name: 'B', dx: 1, dy: 0, description: 'Base' },
      { id: 'C', name: 'C', dx: 2, dy: 0, description: 'Colector' },
    ],
    defaultProperties: { beta: 150 },
    propertySpecs: [
      {
        key: 'beta',
        label: 'Ganancia (hFE / β)',
        kind: 'number',
        unit: '',
        min: 20,
        max: 500,
        step: 10,
        presets: [
          { label: '100', value: 100 },
          { label: '150', value: 150 },
          { label: '250', value: 250 },
        ],
      },
    ],
  },

  bjt_pnp: {
    type: 'bjt_pnp',
    name: 'Transistor PNP (2N3906)',
    shortName: 'PNP 2N3906',
    specBadge: 'TO-92',
    category: 'semiconductors',
    description: 'Transistor bipolar PNP TO-92 complementario de conmutación en lado alto.',
    prefix: 'Q',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'E', name: 'E', dx: 0, dy: 0, description: 'Emisor' },
      { id: 'B', name: 'B', dx: 1, dy: 0, description: 'Base' },
      { id: 'C', name: 'C', dx: 2, dy: 0, description: 'Colector' },
    ],
    defaultProperties: { beta: 150 },
    propertySpecs: [
      {
        key: 'beta',
        label: 'Ganancia (hFE / β)',
        kind: 'number',
        unit: '',
        min: 20,
        max: 500,
        step: 10,
      },
    ],
  },

  mosfet_n: {
    type: 'mosfet_n',
    name: 'MOSFET Canal-N (2N7000)',
    shortName: 'MOSFET-N',
    specBadge: 'Vth 2V',
    category: 'semiconductors',
    description: 'Transistor de efecto de campo controlado por voltaje en compuerta (Gate).',
    prefix: 'M',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'G', name: 'G', dx: 0, dy: 0, description: 'Compuerta (Gate)' },
      { id: 'D', name: 'D', dx: 1, dy: 0, description: 'Drenador (Drain)' },
      { id: 'S', name: 'S', dx: 2, dy: 0, description: 'Fuente (Source)' },
    ],
    defaultProperties: { vThreshold: 2.0 },
    propertySpecs: [
      {
        key: 'vThreshold',
        label: 'Tensión umbral (Vth)',
        kind: 'number',
        unit: 'V',
        min: 0.8,
        max: 4.5,
        step: 0.1,
      },
    ],
  },

  seven_segment: {
    type: 'seven_segment',
    name: 'Display 7 Segmentos',
    shortName: '7 Segmentos',
    specBadge: '5161AS',
    category: 'semiconductors',
    description: 'Display LED de 7 segmentos + punto decimal (cátodo común 5161AS). Se monta sobre el canal central.',
    prefix: 'DISP',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: [
      { id: 'e', name: 'e', dx: 0, dy: 1, description: 'Pin 1: Segmento E (inferior izq.)' },
      { id: 'd', name: 'd', dx: 1, dy: 1, description: 'Pin 2: Segmento D (inferior)' },
      { id: 'COM1', name: 'COM', dx: 2, dy: 1, description: 'Pin 3: Cátodo común (GND)' },
      { id: 'c', name: 'c', dx: 3, dy: 1, description: 'Pin 4: Segmento C (inferior der.)' },
      { id: 'dp', name: 'dp', dx: 4, dy: 1, description: 'Pin 5: Punto decimal' },
      { id: 'b', name: 'b', dx: 4, dy: 0, description: 'Pin 6: Segmento B (superior der.)' },
      { id: 'a', name: 'a', dx: 3, dy: 0, description: 'Pin 7: Segmento A (superior)' },
      { id: 'COM2', name: 'COM', dx: 2, dy: 0, description: 'Pin 8: Cátodo común (GND)' },
      { id: 'f', name: 'f', dx: 1, dy: 0, description: 'Pin 9: Segmento F (superior izq.)' },
      { id: 'g', name: 'g', dx: 0, dy: 0, description: 'Pin 10: Segmento G (central)' },
    ],
    defaultProperties: { color: 'red', commonAnode: false },
    propertySpecs: [
      {
        key: 'color',
        label: 'Color de segmentos',
        kind: 'color',
        options: [
          { label: 'Rojo', value: 'red' },
          { label: 'Ámbar', value: 'amber' },
          { label: 'Verde', value: 'green' },
          { label: 'Azul', value: 'blue' },
        ],
      },
    ],
  },

  buzzer: {
    type: 'buzzer',
    name: 'Zumbador Piezoeléctrico',
    shortName: 'Buzzer Piezo',
    specBadge: '2.4kHz',
    category: 'semiconductors',
    description: 'Transductor acústico piezoeléctrico con indicador visual y sonido opcional.',
    prefix: 'BZ',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 2,
    maxSpan: 6,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '+', name: '+', dx: 0, dy: 0, description: 'Terminal positivo (+)' },
      { id: '-', name: '−', dx: 3, dy: 0, description: 'Terminal negativo (−)' },
    ],
    defaultProperties: { frequency: 2400 },
    propertySpecs: [
      {
        key: 'frequency',
        label: 'Frecuencia nominal',
        kind: 'number',
        unit: 'Hz',
        min: 200,
        max: 6000,
        step: 100,
      },
    ],
  },

  dc_motor: {
    type: 'dc_motor',
    name: 'Motor DC con Rotor',
    shortName: 'Motor DC',
    specBadge: '5–12V',
    category: 'semiconductors',
    description: 'Motor de corriente continua con inercia de giro y velocidad/sentido proporcional al voltaje aplicado.',
    prefix: 'M',
    straddlesTrench: false,
    defaultSpan: 3,
    minSpan: 2,
    maxSpan: 8,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '+', name: 'M+', dx: 0, dy: 0, description: 'Borne positivo (giro horario)' },
      { id: '-', name: 'M−', dx: 3, dy: 0, description: 'Borne negativo' },
    ],
    defaultProperties: { ratedVoltage: 9 },
    propertySpecs: [
      {
        key: 'ratedVoltage',
        label: 'Voltaje nominal',
        kind: 'number',
        unit: 'V',
        min: 3,
        max: 24,
        step: 1,
        presets: [
          { label: '5 V', value: 5 },
          { label: '9 V', value: 9 },
          { label: '12 V', value: 12 },
        ],
      },
    ],
  },

  // --------------------------------------------------------------------------
  // CONTROLS & ELECTROMECHANICAL
  // --------------------------------------------------------------------------
  pushbutton: {
    type: 'pushbutton',
    name: 'Pulsador Táctil',
    shortName: 'Pulsador',
    specBadge: 'NO 4p',
    category: 'controls',
    description: 'Interruptor momentáneo de 4 pines sobre el canal central. Mantén presionado para cerrar.',
    prefix: 'BTN',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: [
      { id: '1a', name: '1A', dx: 0, dy: 0, description: 'Contacto superior izq. (unido a 1B)' },
      { id: '1b', name: '1B', dx: 2, dy: 0, description: 'Contacto superior der. (unido a 1A)' },
      { id: '2a', name: '2A', dx: 0, dy: 1, description: 'Contacto inferior izq. (unido a 2B)' },
      { id: '2b', name: '2B', dx: 2, dy: 1, description: 'Contacto inferior der. (unido a 2A)' },
    ],
    defaultProperties: { pressed: false },
    propertySpecs: [
      {
        key: 'pressed',
        label: 'Mantener presionado',
        kind: 'boolean',
      },
    ],
  },

  switch_spdt: {
    type: 'switch_spdt',
    name: 'Interruptor Deslizante SPDT',
    shortName: 'Switch SPDT',
    specBadge: 'SPDT',
    category: 'controls',
    description: 'Conmutador de 1 polo y 2 tiros (A ↔ COM ↔ B). Haz clic directo en la protoboard.',
    prefix: 'SW',
    straddlesTrench: false,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'A', name: 'A', dx: 0, dy: 0, description: 'Posición A' },
      { id: 'COM', name: 'COM', dx: 1, dy: 0, description: 'Terminal común' },
      { id: 'B', name: 'B', dx: 2, dy: 0, description: 'Posición B' },
    ],
    defaultProperties: { switchState: 'A' },
    propertySpecs: [
      {
        key: 'switchState',
        label: 'Posición',
        kind: 'select',
        options: [
          { label: 'Posición A (Izq.)', value: 'A' },
          { label: 'Posición B (Der.)', value: 'B' },
        ],
      },
    ],
  },

  dip_switch_4: {
    type: 'dip_switch_4',
    name: 'Interruptor DIP ×4',
    shortName: 'DIP Switch',
    specBadge: '4 vías',
    category: 'controls',
    description: 'Bloque de 4 interruptores independientes montados sobre el canal central (e ↔ f).',
    prefix: 'DIP',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: [
      { id: '1a', name: 'S1-A', dx: 0, dy: 0, description: 'Switch 1 superior' },
      { id: '2a', name: 'S2-A', dx: 1, dy: 0, description: 'Switch 2 superior' },
      { id: '3a', name: 'S3-A', dx: 2, dy: 0, description: 'Switch 3 superior' },
      { id: '4a', name: 'S4-A', dx: 3, dy: 0, description: 'Switch 4 superior' },
      { id: '1b', name: 'S1-B', dx: 0, dy: 1, description: 'Switch 1 inferior' },
      { id: '2b', name: 'S2-B', dx: 1, dy: 1, description: 'Switch 2 inferior' },
      { id: '3b', name: 'S3-B', dx: 2, dy: 1, description: 'Switch 3 inferior' },
      { id: '4b', name: 'S4-B', dx: 3, dy: 1, description: 'Switch 4 inferior' },
    ],
    defaultProperties: { dipStates: [true, false, false, false] },
    propertySpecs: [
      {
        key: 'dipStates',
        label: 'Interruptores 1–4',
        kind: 'dip4',
      },
    ],
  },

  relay_spdt: {
    type: 'relay_spdt',
    name: 'Relé Electromecánico SPDT',
    shortName: 'Relé 5V',
    specBadge: '5V SPDT',
    category: 'controls',
    description: 'Relé con bobina de 5 V (70 Ω) y contactos aislados COM/NC/NO sobre el canal central. Emite clic al conmutar.',
    prefix: 'K',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: [
      { id: 'COIL+', name: 'C+', dx: 0, dy: 0, description: 'Bobina entrada (+)' },
      { id: 'COIL-', name: 'C−', dx: 0, dy: 1, description: 'Bobina retorno (−)' },
      { id: 'COM', name: 'COM', dx: 2, dy: 0, description: 'Contacto común' },
      { id: 'NC', name: 'NC', dx: 4, dy: 0, description: 'Normalmente Cerrado (reposo)' },
      { id: 'NO', name: 'NO', dx: 4, dy: 1, description: 'Normalmente Abierto (activado)' },
    ],
    defaultProperties: { coilVoltage: 5 },
    propertySpecs: [
      {
        key: 'coilVoltage',
        label: 'Tensión de bobina',
        kind: 'number',
        unit: 'V',
        min: 3,
        max: 24,
        step: 0.5,
        presets: [
          { label: '3.3 V', value: 3.3 },
          { label: '5 V', value: 5 },
          { label: '12 V', value: 12 },
        ],
      },
    ],
  },

  // --------------------------------------------------------------------------
  // SOURCES
  // --------------------------------------------------------------------------
  battery_9v: {
    type: 'battery_9v',
    name: 'Batería DC 9V',
    shortName: 'Batería 9V',
    specBadge: '9V DC',
    category: 'sources',
    description: 'Fuente portátil independiente de corriente continua (voltaje configurable).',
    prefix: 'BAT',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 4,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '+', name: '+V', dx: 0, dy: 0, description: 'Borne positivo (+)' },
      { id: '-', name: '−', dx: 2, dy: 0, description: 'Borne negativo (− / GND)' },
    ],
    defaultProperties: { voltage: 9 },
    propertySpecs: [
      {
        key: 'voltage',
        label: 'Voltaje',
        kind: 'number',
        unit: 'V',
        min: 1.5,
        max: 24,
        step: 0.5,
        presets: [
          { label: '3.0 V', value: 3 },
          { label: '5.0 V', value: 5 },
          { label: '9.0 V', value: 9 },
          { label: '12.0 V', value: 12 },
        ],
      },
    ],
  },

  power_rail_source: {
    type: 'power_rail_source',
    name: 'Módulo de Fuente de Banco',
    shortName: 'Terminal PSU',
    specBadge: 'CH1',
    category: 'sources',
    description: 'Inyecta la salida de la Fuente de Alimentación en cualquier punto de la protoboard.',
    prefix: 'PSU',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 4,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: '+', name: 'VCC', dx: 0, dy: 0, description: 'Salida positiva de Fuente de Banco' },
      { id: '-', name: 'GND', dx: 2, dy: 0, description: 'Referencia negativa (GND)' },
    ],
    defaultProperties: {},
    propertySpecs: [],
  },

  func_gen_source: {
    type: 'func_gen_source',
    name: 'Terminal Generador de Señal',
    shortName: 'Terminal AWG',
    specBadge: 'AWG',
    category: 'sources',
    description: 'Conecta la salida del Generador de Funciones (senoidal, cuadrada, triangular, sierra) a la protoboard.',
    prefix: 'AWG',
    straddlesTrench: false,
    defaultSpan: 2,
    minSpan: 1,
    maxSpan: 4,
    allowedRotations: [0, 90, 180, 270],
    pins: [
      { id: 'OUT', name: 'SIG', dx: 0, dy: 0, description: 'Salida de señal del Generador' },
      { id: 'GND', name: 'GND', dx: 2, dy: 0, description: 'Masa común (GND)' },
    ],
    defaultProperties: {},
    propertySpecs: [],
  },

  // --------------------------------------------------------------------------
  // INTEGRATED CIRCUITS (DIP-8 & DIP-14)
  // --------------------------------------------------------------------------
  ic_555: {
    type: 'ic_555',
    name: 'Temporizador NE555',
    shortName: 'NE555',
    specBadge: 'DIP-8',
    category: 'ics',
    description: 'Circuito integrado temporizador y oscilador astable/monoestable con modelo interno real.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(
      8,
      ['GND', 'TRIG', 'OUT', 'RST', 'CTRL', 'THRS', 'DIS', 'VCC'],
      [
        'Pin 1: Tierra (GND)',
        'Pin 2: Disparo (Trigger < 1/3 Vcc)',
        'Pin 3: Salida (Output)',
        'Pin 4: Reset (activo en bajo)',
        'Pin 5: Voltaje de control (2/3 Vcc)',
        'Pin 6: Umbral (Threshold > 2/3 Vcc)',
        'Pin 7: Descarga (colector abierto)',
        'Pin 8: Alimentación (VCC)',
      ],
    ),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_lm358: {
    type: 'ic_lm358',
    name: 'Op-Amp Dual LM358',
    shortName: 'LM358',
    specBadge: 'DIP-8',
    category: 'ics',
    description: 'Doble amplificador operacional de fuente única para amplificadores, buffers y comparadores.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(
      8,
      ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC'],
      [
        'Pin 1: Salida Op-Amp A',
        'Pin 2: Entrada inversora (−) A',
        'Pin 3: Entrada no inversora (+) A',
        'Pin 4: Tierra / V−',
        'Pin 5: Entrada no inversora (+) B',
        'Pin 6: Entrada inversora (−) B',
        'Pin 7: Salida Op-Amp B',
        'Pin 8: Alimentación V+',
      ],
    ),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc00: {
    type: 'ic_74hc00',
    name: '74HC00 Cuádruple NAND',
    shortName: '74HC00 NAND',
    specBadge: 'DIP-14',
    category: 'ics',
    description: '4 compuertas lógicas CMOS NAND de 2 entradas (DIP-14). Pin 14 VCC, Pin 7 GND.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
      '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc08: {
    type: 'ic_74hc08',
    name: '74HC08 Cuádruple AND',
    shortName: '74HC08 AND',
    specBadge: 'DIP-14',
    category: 'ics',
    description: '4 compuertas lógicas CMOS AND de 2 entradas (DIP-14). Pin 14 VCC, Pin 7 GND.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
      '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc32: {
    type: 'ic_74hc32',
    name: '74HC32 Cuádruple OR',
    shortName: '74HC32 OR',
    specBadge: 'DIP-14',
    category: 'ics',
    description: '4 compuertas lógicas CMOS OR de 2 entradas (DIP-14). Pin 14 VCC, Pin 7 GND.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
      '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc04: {
    type: 'ic_74hc04',
    name: '74HC04 Séxtuple NOT',
    shortName: '74HC04 NOT',
    specBadge: 'DIP-14',
    category: 'ics',
    description: '6 inversores lógicos CMOS (NOT) en encapsulado DIP-14. Pin 14 VCC, Pin 7 GND.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND',
      '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc74: {
    type: 'ic_74hc74',
    name: '74HC74 Doble biestable D',
    shortName: '74HC74 Doble D',
    specBadge: 'DIP-14',
    category: 'ics',
    description: 'Dos biestables D disparados por flanco de subida, con set y reset asíncronos activos en bajo.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '/CLR1', 'D1', 'CLK1', '/PRE1', 'Q1', '/Q1', 'GND',
      '/Q2', 'Q2', '/PRE2', 'CLK2', 'D2', '/CLR2', 'VCC',
    ], [
      'Reset 1 activo en bajo', 'Datos 1', 'Flanco ascendente 1', 'Set 1 activo en bajo',
      'Salida 1', 'Complemento 1', 'Tierra',
      'Complemento 2', 'Salida 2', 'Set 2 activo en bajo', 'Flanco ascendente 2',
      'Datos 2', 'Reset 2 activo en bajo', 'Alimentación',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },

  ic_74hc86: {
    type: 'ic_74hc86',
    name: '74HC86 Cuádruple XOR',
    shortName: '74HC86 XOR',
    specBadge: 'DIP-14',
    category: 'ics',
    description: '4 compuertas lógicas CMOS XOR de 2 entradas (DIP-14). Pin 14 VCC, Pin 7 GND.',
    prefix: 'U',
    straddlesTrench: true,
    allowedRotations: [0, 180],
    pins: makeDipPins(14, [
      '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
      '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC',
    ]),
    defaultProperties: {},
    propertySpecs: [],
  },
};

export const COMPONENT_CATALOG_LIST: readonly ComponentCatalogEntry[] =
  Object.values(COMPONENT_CATALOG);

// ============================================================================
// Unified Pin-to-Hole Mapper (Used identically by @engine & @workbench)
// ============================================================================

/** A lifted lead keeps its identity when its component moves or rotates. */
export function liftedContactId(componentId: string, pinId: string): string {
  return `leg:${componentId}:${pinId}`;
}

export function findLiftedContact(components: ComponentInstance[], contact: string) {
  if (!contact.startsWith('leg:')) return null;
  const split = contact.lastIndexOf(':');
  const pinId = contact.slice(split + 1);
  const component = components.find(c => c.id === contact.slice(4, split));
  return component?.liftedPins?.includes(pinId) ? { component, pinId } : null;
}

export interface ResolvedPin {
  pin: PinDefinition;
  holeId: HoleId;
  col: number;
  row: TerminalRow | null;
}

export function getComponentPinHoles(
  instance: ComponentInstance,
  boardSize: BoardSize = '830',
): ResolvedPin[] {
  const entry = COMPONENT_CATALOG[instance.type];
  const baseRowIdx = entry.straddlesTrench ? 4 : TERMINAL_ROWS.indexOf(instance.row);
  const effectiveSpan = instance.span ?? entry.defaultSpan;

  const pinOffsets = entry.pins.map((pin, idx) => {
    const dx =
      effectiveSpan !== undefined && entry.pins.length === 2 && idx === 1
        ? effectiveSpan
        : pin.dx;
    return { pin, dx, dy: pin.dy };
  });

  let maxDx = 0;
  let maxDy = 0;
  for (const p of pinOffsets) {
    if (p.dx > maxDx) maxDx = p.dx;
    if (p.dy > maxDy) maxDy = p.dy;
  }

  const maxCol = getBoardColumns(boardSize);
  const rot: Rotation = entry.allowedRotations.includes(instance.rotation)
    ? instance.rotation
    : entry.allowedRotations[0];

  return pinOffsets.map(({ pin, dx, dy }) => {
    const override = instance.pinOverrides?.[pin.id];
    if (override) {
      const parsed = parseHoleId(override);
      return {
        pin,
        holeId: override,
        col: parsed?.kind === 'terminal' ? parsed.col : instance.col,
        row: parsed?.kind === 'terminal' ? parsed.row : null,
      };
    }

    let c = instance.col;
    let r = baseRowIdx;

    if (rot === 0) {
      c = instance.col + dx;
      r = baseRowIdx + dy;
    } else if (rot === 90) {
      c = instance.col + dy;
      r = baseRowIdx + dx;
    } else if (rot === 180) {
      c = instance.col + (maxDx - dx);
      r = baseRowIdx + (maxDy - dy);
    } else {
      c = instance.col + (maxDy - dy);
      r = baseRowIdx + (maxDx - dx);
    }

    const clampedCol = Math.max(1, Math.min(maxCol, c));
    const clampedRowIdx = Math.max(0, Math.min(TERMINAL_ROWS.length - 1, r));
    const row = TERMINAL_ROWS[clampedRowIdx];

    return {
      pin,
      holeId: makeTerminalHole(clampedCol, row),
      col: clampedCol,
      row,
    };
  });
}

export function isPlacementInBounds(
  type: ComponentType,
  col: number,
  row: TerminalRow,
  rotation: Rotation,
  span?: number,
  boardSize: BoardSize = '830',
): boolean {
  const entry = COMPONENT_CATALOG[type];
  const baseRowIdx = entry.straddlesTrench ? 4 : TERMINAL_ROWS.indexOf(row);
  const effectiveSpan = span ?? entry.defaultSpan;
  const maxCol = getBoardColumns(boardSize);

  const offsets = entry.pins.map((p, idx) => ({
    dx: effectiveSpan !== undefined && entry.pins.length === 2 && idx === 1 ? effectiveSpan : p.dx,
    dy: p.dy,
  }));

  let maxDx = 0;
  let maxDy = 0;
  for (const o of offsets) {
    if (o.dx > maxDx) maxDx = o.dx;
    if (o.dy > maxDy) maxDy = o.dy;
  }

  for (const { dx, dy } of offsets) {
    let c = col;
    let r = baseRowIdx;
    if (rotation === 0) {
      c = col + dx;
      r = baseRowIdx + dy;
    } else if (rotation === 90) {
      c = col + dy;
      r = baseRowIdx + dx;
    } else if (rotation === 180) {
      c = col + (maxDx - dx);
      r = baseRowIdx + (maxDy - dy);
    } else {
      c = col + (maxDy - dy);
      r = baseRowIdx + (maxDx - dx);
    }
    if (c < 1 || c > maxCol || r < 0 || r >= TERMINAL_ROWS.length) {
      return false;
    }
  }
  return true;
}

export function formatEngineering(value: number, unit: string, decimals = 2): string {
  if (!Number.isFinite(value)) return `— ${unit}`;
  const abs = Math.abs(value);
  if (abs === 0) return `0 ${unit}`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(decimals).replace(/\.?0+$/, '')} M${unit}`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(decimals).replace(/\.?0+$/, '')} k${unit}`;
  if (abs >= 1) return `${value.toFixed(decimals).replace(/\.?0+$/, '')} ${unit}`;
  if (abs >= 1e-3) return `${(value * 1e3).toFixed(decimals).replace(/\.?0+$/, '')} m${unit}`;
  if (abs >= 1e-6) return `${(value * 1e6).toFixed(decimals).replace(/\.?0+$/, '')} µ${unit}`;
  if (abs >= 1e-9) return `${(value * 1e9).toFixed(decimals).replace(/\.?0+$/, '')} n${unit}`;
  return `${(value * 1e12).toFixed(decimals).replace(/\.?0+$/, '')} p${unit}`;
}
