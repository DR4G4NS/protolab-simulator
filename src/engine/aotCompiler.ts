// ============================================================================
// ProtoLab v3 — AOT Circuit Netlist Compiler & Static Linear Matrix Pre-Stamper
// Compiles CircuitData + Draggable Probes + Thermal Failure/Relay State into
// flat typed arrays and pre-stamped static linear matrices (gStatic, bStatic).
// ============================================================================

import {
  CircuitData,
  ComponentType,
  HoleId,
  InstrumentConfig,
  ProbePlacement,
} from '../types/circuit';
import {
  BreadboardTopology,
  buildBreadboardTopology,
} from './breadboardGraph';
import {
  GMIN,
  MnaSystem,
  WIRE_CONDUCTANCE,
  computeLdrResistance,
  computeThermistorResistance,
} from './mnaSolver';
import { DiodeParams, getLedDiodeParams } from './nonlinearModels';
import { ThermalFailureEngine } from './thermalModel';

export const SEVEN_SEG_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

export interface CompiledComponent {
  index: number;
  id: string;
  label: string;
  type: ComponentType;
  pinOffset: number;
  pinCount: number;
  juncOffset: number;
  ledParams: DiodeParams | null;
  /** First pin's breadboard HoleId (anchor for explosion/smoke particles) */
  anchorHole: HoleId | undefined;
  /** True when component is permanently burned, exploded, or blown */
  isFailed: boolean;
  /** Relay engagement snapshot baked into G_static */
  relayEngaged: boolean;
  resistance: number;
  capacitance: number;
  inductance: number;
  wiper: number;
  beta: number;
  vZener: number;
  vThreshold: number;
  voltage: number;
  wattage: number;
  ratedVoltage: number;
  ratedCurrent: number;
  coilVoltage: number;
  lightLevel: number;
  temperature: number;
  pressed: boolean;
  switchIsA: boolean;
  commonAnode: boolean;
  dipStates: [boolean, boolean, boolean, boolean];
  buzzerFreq: number;
  pinIds: string[];
  pinNodeValues: Int32Array;
}

export interface CompiledCircuit {
  topologyHash: string;
  staticStampHash: string;
  topology: BreadboardTopology;
  totalNodes: number;
  unknownCount: number;
  /** Bench PSU CH1 internal positive node (-1 if unconnected) */
  psuPosNode: number;
  /** Bench PSU CH1 negative reference node (0 = GND or ch1Neg probe node) */
  psuNegNode: number;
  hasPsu: boolean;
  /** Bench PSU CH2 internal positive node (-1 if ch2Pos probe not placed) */
  psu2PosNode: number;
  /** Bench PSU CH2 negative reference node (0 = GND or ch2Neg probe node) */
  psu2NegNode: number;
  hasPsu2: boolean;
  /** Draggable AWG probe nodes (-1 if not placed) */
  fgProbeOutNode: number;
  fgProbeGndNode: number;

  hasNonlinear: boolean;
  hasOpAmp: boolean;
  hasReactive: boolean;
  hasOscillator: boolean;
  hasFuncGen: boolean;
  hasMotorOrRelay: boolean;

  components: CompiledComponent[];
  pinNodes: Int32Array;
  totalJunctions: number;

  capIndices: Int32Array;
  indIndices: Int32Array;
  diodeIndices: Int32Array;
  zenerIndices: Int32Array;
  ledIndices: Int32Array;
  rgbIndices: Int32Array;
  sevenSegIndices: Int32Array;
  bjtNpnIndices: Int32Array;
  bjtPnpIndices: Int32Array;
  mosfetIndices: Int32Array;
  ic555Indices: Int32Array;
  lm358Indices: Int32Array;
  logic74Indices: Int32Array;
  flipFlopIndices: Int32Array;
  funcGenIndices: Int32Array;
  buzzerIndices: Int32Array;
  batteryIndices: Int32Array;
  resistorIndices: Int32Array;
  potIndices: Int32Array;
  ldrIndices: Int32Array;
  thermistorIndices: Int32Array;
  pushbuttonIndices: Int32Array;
  spdtIndices: Int32Array;
  dipIndices: Int32Array;
  powerRailIndices: Int32Array;
  fuseIndices: Int32Array;
  relayIndices: Int32Array;
  motorIndices: Int32Array;

  wireIds: string[];
  wireFromHoles: HoleId[];
  wireFromNode: Int32Array;
  wireToNode: Int32Array;
  wireMaxCurrent: Float64Array;
  wireMelted: Uint8Array;

  gStatic: Float64Array;
  bStatic: Float64Array;

  nodeV: Float64Array;
  juncPrev: Float64Array;
  compCurrents: Float64Array;
  compPowers: Float64Array;
  ledCurrents: Float64Array;
  rgbCurrents: Float64Array;
  segCurrents: Float64Array;
  capNewV: Float64Array;
  indNewI: Float64Array;
  indGEq: Float64Array;
  indIHist: Float64Array;
  unpoweredIcFlags: Uint8Array;

  activeHoles: HoleId[];
  activeHoleNodes: Int32Array;
  baseNodeVoltages: Record<HoleId, number>;
  stripConnectionCount: Map<string, number>;
}

function getCanonicalPinOrder(type: ComponentType): readonly string[] {
  switch (type) {
    case 'resistor':
    case 'capacitor_ceramic':
    case 'capacitor_electrolytic':
    case 'inductor':
    case 'ldr':
    case 'thermistor':
    case 'fuse':
      return ['1', '2'];
    case 'potentiometer':
      return ['1', '2', '3'];
    case 'diode':
    case 'zener':
    case 'led':
      return ['A', 'K'];
    case 'led_rgb':
      return ['R', 'G', 'B', 'COM'];
    case 'seven_segment':
      return ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp', 'COM1', 'COM2'];
    case 'bjt_npn':
    case 'bjt_pnp':
      return ['C', 'B', 'E'];
    case 'mosfet_n':
      return ['G', 'D', 'S'];
    case 'buzzer':
    case 'battery_9v':
    case 'power_rail_source':
    case 'dc_motor':
      return ['+', '-'];
    case 'func_gen_source':
      return ['OUT', 'GND'];
    case 'pushbutton':
      return ['1a', '1b', '2a', '2b'];
    case 'switch_spdt':
      return ['A', 'COM', 'B'];
    case 'dip_switch_4':
      return ['1a', '1b', '2a', '2b', '3a', '3b', '4a', '4b'];
    case 'relay_spdt':
      return ['COIL+', 'COIL-', 'COM', 'NC', 'NO'];
    case 'ic_555':
    case 'ic_lm358':
      return ['1', '2', '3', '4', '5', '6', '7', '8'];
    case 'ic_74hc00':
    case 'ic_74hc08':
    case 'ic_74hc32':
    case 'ic_74hc04':
    case 'ic_74hc74':
    case 'ic_74hc86':
      return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'];
  }
}

function getJunctionCount(type: ComponentType): number {
  switch (type) {
    case 'diode':
    case 'zener':
    case 'led':
      return 1;
    case 'bjt_npn':
    case 'bjt_pnp':
      return 2;
    case 'led_rgb':
      return 3;
    case 'seven_segment':
      return 8;
    default:
      return 0;
  }
}

export function computeTopologyHash(
  circuit: CircuitData,
  instruments: InstrumentConfig,
  probes?: ProbePlacement,
): string {
  let h = `${circuit.boardSize}|${circuit.bridgeSplitRails ? 1 : 0}|${instruments.psu.autoConnectRails ? 1 : 0}`;
  if (probes) {
    h += `|PR:${probes.psu?.ch1Pos ?? ''},${probes.psu?.ch1Neg ?? ''},${probes.psu?.ch2Pos ?? ''},${probes.psu?.ch2Neg ?? ''},${probes.funcGen?.outHole ?? ''},${probes.funcGen?.gndHole ?? ''},${probes.multimeter?.redHole ?? ''},${probes.multimeter?.blackHole ?? ''},${probes.multimeter2?.redHole ?? ''},${probes.multimeter2?.blackHole ?? ''}`;
  }
  h += '|C:';
  const comps = circuit.components;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    h += `${c.id},${c.type},${c.col},${c.row},${c.rotation},${c.span ?? -1}`;
    if (c.liftedPins?.length) h += '{lift:' + c.liftedPins.join(',') + '}';
    if (c.pinOverrides) {
      for (const [k, v] of Object.entries(c.pinOverrides)) {
        h += `[${k}=${v}]`;
      }
    }
    h += ';';
  }
  h += '|W:';
  const wires = circuit.wires;
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    h += `${w.id},${w.fromHole}>${w.toHole};`;
  }
  return h;
}

function effectiveCapacitance(component: CircuitData['components'][number]): number {
  return Math.max(1e-12, component.properties.capacitance ??
    (component.type === 'capacitor_electrolytic' ? 10e-6 : 100e-9));
}

export function computeStaticStampHash(
  topologyHash: string,
  circuit: CircuitData,
  instruments: InstrumentConfig,
  dmmRedNode: number,
  dmmBlackNode: number,
  dmm2RedNode: number,
  dmm2BlackNode: number,
  thermal: ThermalFailureEngine,
): string {
  const psu2En = instruments.psu2?.enabled ? 1 : 0;
  const dmm2Idc =
    instruments.multimeter2?.enabled !== false && instruments.multimeter2?.mode === 'idc'
      ? `${dmm2RedNode},${dmm2BlackNode}`
      : '0';

  let h = `${topologyHash}|PSU:${instruments.psu.enabled ? 1 : 0}|PSU2:${psu2En}|DMM:${
    instruments.multimeter.mode === 'idc' ? `${dmmRedNode},${dmmBlackNode}` : '0'
  }|DMM2:${dmm2Idc}|WM:`;

  for (let i = 0; i < circuit.wires.length; i++) {
    const w = circuit.wires[i];
    h += thermal.isWireMelted(w.id) ? '1' : '0';
  }

  h += '|P:';
  const comps = circuit.components;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    const p = c.properties;
    const failed = thermal.isComponentOpenFailed(c.id) || p.burned === true ? 1 : 0;
    const relayOn = c.type === 'relay_spdt' && thermal.getComp(c.id)?.relayEngaged ? 1 : 0;
    h += `${failed}`;
    switch (c.type) {
      case 'resistor':
        h += `,${p.resistance ?? 220},${p.wattage ?? p.powerRating ?? 0.25};`;
        break;
      case 'potentiometer':
        h += `,${p.resistance ?? 10000},${p.wiper ?? 0.5};`;
        break;
      case 'ldr':
        h += `,${p.lightLevel ?? 50};`;
        break;
      case 'thermistor':
        h += `,${p.temperature ?? 25},${p.resistance ?? 10000};`;
        break;
      case 'fuse':
        h += `,${p.ratedCurrent ?? 0.25};`;
        break;
      case 'relay_spdt':
        h += `,${p.coilVoltage ?? 5},${relayOn};`;
        break;
      case 'dc_motor':
        h += `,${p.ratedVoltage ?? 9};`;
        break;
      case 'pushbutton':
        h += `,${p.pressed ? 1 : 0};`;
        break;
      case 'switch_spdt':
        h += `,${p.switchState ?? 'A'};`;
        break;
      case 'dip_switch_4': {
        const d = p.dipStates ?? [true, false, false, false];
        h += `,${d[0] ? 1 : 0}${d[1] ? 1 : 0}${d[2] ? 1 : 0}${d[3] ? 1 : 0};`;
        break;
      }
      case 'battery_9v':
        h += `,${p.voltage ?? 9};`;
        break;
      case 'led':
        h += `,${p.color ?? 'red'};`;
        break;
      case 'led_rgb':
      case 'seven_segment':
        h += `,${p.color ?? 'red'},${p.commonAnode ? 1 : 0};`;
        break;
      case 'capacitor_ceramic':
      case 'capacitor_electrolytic':
        h += `,${effectiveCapacitance(c)},${p.ratedVoltage ?? 16};`;
        break;
      case 'inductor':
        h += `,${p.inductance ?? 10e-3};`;
        break;
      case 'zener':
        h += `,${p.vZener ?? 5.1};`;
        break;
      case 'bjt_npn':
      case 'bjt_pnp':
        h += `,${p.beta ?? 150};`;
        break;
      case 'mosfet_n':
        h += `,${p.vThreshold ?? 2.0};`;
        break;
      case 'buzzer':
        h += `,${p.frequency ?? 2400};`;
        break;
      default:
        h += ';';
    }
  }
  return h;
}

export function compileCircuitAot(
  circuit: CircuitData,
  instruments: InstrumentConfig,
  probes: ProbePlacement,
  thermal: ThermalFailureEngine,
  existingTopology?: BreadboardTopology,
  topologyHash?: string,
): CompiledCircuit {
  const topoHash = topologyHash ?? computeTopologyHash(circuit, instruments, probes);
  const topology = existingTopology ?? buildBreadboardTopology(circuit, instruments, probes);

  const hasPowerRailSource = circuit.components.some((c) => c.type === 'power_rail_source');
  const ch1PosProbeNode = probes.psu?.ch1Pos
    ? (topology.holeToNode.get(probes.psu.ch1Pos) ?? -1)
    : -1;
  const ch1NegProbeNode = probes.psu?.ch1Neg
    ? (topology.holeToNode.get(probes.psu.ch1Neg) ?? -1)
    : -1;
  const ch2PosProbeNode = probes.psu?.ch2Pos
    ? (topology.holeToNode.get(probes.psu.ch2Pos) ?? -1)
    : -1;
  const ch2NegProbeNode = probes.psu?.ch2Neg
    ? (topology.holeToNode.get(probes.psu.ch2Neg) ?? -1)
    : -1;

  const fgProbeOutNode = probes.funcGen?.outHole
    ? (topology.holeToNode.get(probes.funcGen.outHole) ?? -1)
    : -1;
  const fgProbeGndNode = probes.funcGen?.gndHole
    ? (topology.holeToNode.get(probes.funcGen.gndHole) ?? 0)
    : 0;

  const hasPsu = instruments.psu.autoConnectRails || hasPowerRailSource || ch1PosProbeNode >= 0;
  const hasPsu2 = ch2PosProbeNode >= 0;

  let nextExtraNode = topology.nodeCount;
  const psuPosNode = hasPsu ? nextExtraNode++ : -1;
  const psuNegNode =
    !instruments.psu.autoConnectRails && !hasPowerRailSource && ch1NegProbeNode >= 0
      ? ch1NegProbeNode
      : 0;

  const psu2PosNode = hasPsu2 ? nextExtraNode++ : -1;
  const psu2NegNode = ch2NegProbeNode >= 0 ? ch2NegProbeNode : 0;

  const totalNodes = nextExtraNode;
  const unknownCount = Math.max(0, totalNodes - 1);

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

  const staticStampHash = computeStaticStampHash(
    topoHash,
    circuit,
    instruments,
    dmmRedNode,
    dmmBlackNode,
    dmm2RedNode,
    dmm2BlackNode,
    thermal,
  );

  let totalPins = 0;
  let totalJunctions = 0;
  for (let i = 0; i < circuit.components.length; i++) {
    const c = circuit.components[i];
    totalPins += getCanonicalPinOrder(c.type).length;
    totalJunctions += getJunctionCount(c.type);
  }

  const pinNodes = new Int32Array(totalPins);
  const components: CompiledComponent[] = new Array(circuit.components.length);

  const buckets: Record<string, number[]> = {
    cap: [],
    ind: [],
    diode: [],
    zener: [],
    led: [],
    rgb: [],
    sevenSeg: [],
    bjtNpn: [],
    bjtPnp: [],
    mosfet: [],
    ic555: [],
    lm358: [],
    logic74: [],
    flipFlop: [],
    funcGen: [],
    buzzer: [],
    battery: [],
    resistor: [],
    pot: [],
    ldr: [],
    thermistor: [],
    pushbutton: [],
    spdt: [],
    dip: [],
    powerRail: [],
    fuse: [],
    relay: [],
    motor: [],
  };

  let pinCursor = 0;
  let juncCursor = 0;

  for (let i = 0; i < circuit.components.length; i++) {
    const comp = circuit.components[i];
    const cp = topology.componentPins.get(comp.id);
    const p2n = cp?.pinToNode ?? {};
    const order = getCanonicalPinOrder(comp.type);
    const pinOffset = pinCursor;

    for (let p = 0; p < order.length; p++) {
      pinNodes[pinCursor++] = p2n[order[p]] ?? 0;
    }

    const juncCount = getJunctionCount(comp.type);
    const juncOffset = juncCursor;
    juncCursor += juncCount;

    const pinIds = cp ? cp.resolvedPins.map((rp) => rp.pin.id) : [...order];
    const pinNodeValues = new Int32Array(pinIds.length);
    for (let k = 0; k < pinIds.length; k++) {
      pinNodeValues[k] = p2n[pinIds[k]] ?? 0;
    }

    const props = comp.properties;
    const dipRaw = props.dipStates ?? [true, false, false, false];
    const isFailed = thermal.isComponentOpenFailed(comp.id) || props.burned === true;
    const relayEngaged =
      comp.type === 'relay_spdt' && !isFailed && Boolean(thermal.getComp(comp.id)?.relayEngaged);

    const compiledComp: CompiledComponent = {
      index: i,
      id: comp.id,
      label: comp.label,
      type: comp.type,
      pinOffset,
      pinCount: order.length,
      juncOffset,
      ledParams:
        comp.type === 'led' || comp.type === 'seven_segment'
          ? getLedDiodeParams(props.color ?? 'red')
          : null,
      anchorHole: cp?.resolvedPins[0]?.holeId,
      isFailed,
      relayEngaged,
      resistance: Math.max(
        0.01,
        props.resistance ??
          (comp.type === 'potentiometer' || comp.type === 'thermistor' ? 10000 : 220),
      ),
      capacitance: effectiveCapacitance(comp),
      inductance: Math.max(1e-9, props.inductance ?? 10e-3),
      wiper: Math.max(0, Math.min(1, props.wiper ?? 0.5)),
      beta: Math.max(5, props.beta ?? 150),
      vZener: Math.max(1.5, props.vZener ?? 5.1),
      vThreshold: props.vThreshold ?? 2.0,
      voltage: props.voltage ?? 9,
      wattage: Math.max(0.05, props.wattage ?? props.powerRating ?? 0.25),
      ratedVoltage: Math.max(2.5, props.ratedVoltage ?? (comp.type === 'dc_motor' ? 9 : 16)),
      ratedCurrent: Math.max(0.01, props.ratedCurrent ?? 0.25),
      coilVoltage: Math.max(1.5, props.coilVoltage ?? 5),
      lightLevel: props.lightLevel ?? 50,
      temperature: props.temperature ?? 25,
      pressed: props.pressed === true,
      switchIsA: (props.switchState ?? 'A') === 'A',
      commonAnode: props.commonAnode === true,
      dipStates: [Boolean(dipRaw[0]), Boolean(dipRaw[1]), Boolean(dipRaw[2]), Boolean(dipRaw[3])],
      buzzerFreq: props.frequency ?? 2400,
      pinIds,
      pinNodeValues,
    };
    components[i] = compiledComp;

    switch (comp.type) {
      case 'resistor':
        buckets.resistor.push(i);
        break;
      case 'potentiometer':
        buckets.pot.push(i);
        break;
      case 'ldr':
        buckets.ldr.push(i);
        break;
      case 'thermistor':
        buckets.thermistor.push(i);
        break;
      case 'fuse':
        buckets.fuse.push(i);
        break;
      case 'relay_spdt':
        buckets.relay.push(i);
        break;
      case 'dc_motor':
        buckets.motor.push(i);
        break;
      case 'capacitor_ceramic':
      case 'capacitor_electrolytic':
        buckets.cap.push(i);
        break;
      case 'inductor':
        buckets.ind.push(i);
        break;
      case 'diode':
        buckets.diode.push(i);
        break;
      case 'zener':
        buckets.zener.push(i);
        break;
      case 'led':
        buckets.led.push(i);
        break;
      case 'led_rgb':
        buckets.rgb.push(i);
        break;
      case 'seven_segment':
        buckets.sevenSeg.push(i);
        break;
      case 'bjt_npn':
        buckets.bjtNpn.push(i);
        break;
      case 'bjt_pnp':
        buckets.bjtPnp.push(i);
        break;
      case 'mosfet_n':
        buckets.mosfet.push(i);
        break;
      case 'ic_555':
        buckets.ic555.push(i);
        break;
      case 'ic_lm358':
        buckets.lm358.push(i);
        break;
      case 'ic_74hc00':
      case 'ic_74hc08':
      case 'ic_74hc32':
      case 'ic_74hc04':
      case 'ic_74hc86':
        buckets.logic74.push(i);
        break;
      case 'ic_74hc74':
        buckets.flipFlop.push(i);
        break;
      case 'func_gen_source':
        buckets.funcGen.push(i);
        break;
      case 'buzzer':
        buckets.buzzer.push(i);
        break;
      case 'battery_9v':
        buckets.battery.push(i);
        break;
      case 'pushbutton':
        buckets.pushbutton.push(i);
        break;
      case 'switch_spdt':
        buckets.spdt.push(i);
        break;
      case 'dip_switch_4':
        buckets.dip.push(i);
        break;
      case 'power_rail_source':
        buckets.powerRail.push(i);
        break;
    }
  }

  // Flat wire arrays
  const wireById = new Map(circuit.wires.map((w) => [w.id, w]));
  const wireCount = topology.wireNodes.length;
  const wireIds = new Array<string>(wireCount);
  const wireFromHoles = new Array<HoleId>(wireCount);
  const wireFromNode = new Int32Array(wireCount);
  const wireToNode = new Int32Array(wireCount);
  const wireMaxCurrent = new Float64Array(wireCount);
  const wireMelted = new Uint8Array(wireCount);

  for (let i = 0; i < wireCount; i++) {
    const w = topology.wireNodes[i];
    const orig = wireById.get(w.wireId);
    wireIds[i] = w.wireId;
    wireFromHoles[i] = w.fromHole;
    wireFromNode[i] = w.fromNode;
    wireToNode[i] = w.toNode;
    wireMaxCurrent[i] = orig?.maxCurrent ?? 1.5;
    wireMelted[i] = thermal.isWireMelted(w.wireId) ? 1 : 0;
  }

  // Active holes & base nodeVoltages template
  const activeHolesList: HoleId[] = [];
  const activeNodesList: number[] = [];
  const baseNodeVoltages: Record<HoleId, number> = {};
  for (let i = 0; i < topology.allHoles.length; i++) {
    const h = topology.allHoles[i];
    baseNodeVoltages[h] = 0;
    const nIdx = topology.holeToNode.get(h) ?? -1;
    if (nIdx > 0 && nIdx < totalNodes) {
      activeHolesList.push(h);
      activeNodesList.push(nIdx);
    }
  }

  const stripConnectionCount = computeStripConnectionCount(circuit, topology, instruments, probes);

  // Pre-stamp ALL static linear elements into gStatic / bStatic ONCE!
  const gStatic = new Float64Array(unknownCount * unknownCount);
  const bStatic = new Float64Array(unknownCount);
  const staticMna = new MnaSystem(unknownCount);
  staticMna.stampGmin(totalNodes, GMIN);

  // 1. Jumper wires (melted wires open to 1e8 Ω)
  for (let i = 0; i < wireCount; i++) {
    const a = wireFromNode[i];
    const b = wireToNode[i];
    if (a !== b) {
      if (wireMelted[i] === 1) {
        staticMna.stampResistor(a, b, 1e8);
      } else {
        staticMna.stampConductance(a, b, WIRE_CONDUCTANCE);
      }
    }
  }

  // 2. PSU CH1 rail & probe ties
  if (psuPosNode > 0) {
    for (let i = 0; i < topology.psuPosRailNodes.length; i++) {
      const rn = topology.psuPosRailNodes[i];
      if (rn !== psuPosNode) {
        staticMna.stampConductance(psuPosNode, rn, WIRE_CONDUCTANCE);
      }
    }
    if (ch1PosProbeNode >= 0 && ch1PosProbeNode !== psuPosNode) {
      staticMna.stampConductance(psuPosNode, ch1PosProbeNode, WIRE_CONDUCTANCE);
    }
    if (ch1NegProbeNode > 0 && ch1NegProbeNode !== psuNegNode) {
      staticMna.stampConductance(ch1NegProbeNode, psuNegNode, WIRE_CONDUCTANCE);
    }
    if (!instruments.psu.enabled) {
      staticMna.stampResistor(psuPosNode, psuNegNode, 1e7);
    }
  }

  // 3. PSU CH2 probe ties
  if (psu2PosNode > 0) {
    if (ch2PosProbeNode >= 0 && ch2PosProbeNode !== psu2PosNode) {
      staticMna.stampConductance(psu2PosNode, ch2PosProbeNode, WIRE_CONDUCTANCE);
    }
    if (!instruments.psu2?.enabled) {
      staticMna.stampResistor(psu2PosNode, psu2NegNode, 1e7);
    }
  }

  // 4. DMM1 & DMM2 ammeter shunts when in IDC mode
  if (
    instruments.multimeter.mode === 'idc' &&
    dmmRedNode >= 0 &&
    dmmBlackNode >= 0 &&
    dmmRedNode !== dmmBlackNode
  ) {
    staticMna.stampResistor(dmmRedNode, dmmBlackNode, 0.1);
  }
  if (
    instruments.multimeter2?.enabled !== false &&
    instruments.multimeter2?.mode === 'idc' &&
    dmm2RedNode >= 0 &&
    dmm2BlackNode >= 0 &&
    dmm2RedNode !== dmm2BlackNode
  ) {
    staticMna.stampResistor(dmm2RedNode, dmm2BlackNode, 0.1);
  }

  // 5. Static linear components (respecting failed/blown/exploded states)
  for (let i = 0; i < components.length; i++) {
    const c = components[i];
    const off = c.pinOffset;

    if (c.isFailed) {
      // Permanently failed components open-circuit cleanly
      if (c.pinCount >= 2) {
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], 1e8);
      }
      if (c.type === 'relay_spdt') {
        // Contacts remain at rest (NC closed, NO open) when coil burned
        staticMna.stampResistor(pinNodes[off + 2], pinNodes[off + 3], 0.05);
        staticMna.stampResistor(pinNodes[off + 2], pinNodes[off + 4], 1e8);
      }
      continue;
    }

    switch (c.type) {
      case 'resistor':
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], c.resistance);
        break;
      case 'potentiometer': {
        const rA = Math.max(0.1, c.wiper * c.resistance);
        const rB = Math.max(0.1, (1 - c.wiper) * c.resistance);
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], rA);
        staticMna.stampResistor(pinNodes[off + 1], pinNodes[off + 2], rB);
        break;
      }
      case 'ldr':
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], computeLdrResistance(c.lightLevel));
        break;
      case 'thermistor':
        staticMna.stampResistor(
          pinNodes[off],
          pinNodes[off + 1],
          computeThermistorResistance(c.temperature, c.resistance),
        );
        break;
      case 'fuse':
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], 0.05);
        break;
      case 'dc_motor':
        // Realistic small DC hobby motor armature resistance (~15 Ω)
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], 15.0);
        break;
      case 'relay_spdt': {
        // Pins: [0:COIL+, 1:COIL-, 2:COM, 3:NC, 4:NO]
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], 70.0);
        staticMna.stampResistor(pinNodes[off + 2], pinNodes[off + 3], c.relayEngaged ? 1e8 : 0.05);
        staticMna.stampResistor(pinNodes[off + 2], pinNodes[off + 4], c.relayEngaged ? 0.05 : 1e8);
        break;
      }
      case 'pushbutton': {
        const n1a = pinNodes[off];
        const n1b = pinNodes[off + 1];
        const n2a = pinNodes[off + 2];
        const n2b = pinNodes[off + 3];
        staticMna.stampResistor(n1a, n1b, 0.05);
        staticMna.stampResistor(n2a, n2b, 0.05);
        const rSw = c.pressed ? 0.05 : 1e8;
        staticMna.stampResistor(n1a, n2a, rSw);
        staticMna.stampResistor(n1b, n2b, rSw);
        break;
      }
      case 'switch_spdt': {
        const nA = pinNodes[off];
        const nCom = pinNodes[off + 1];
        const nB = pinNodes[off + 2];
        staticMna.stampResistor(nCom, nA, c.switchIsA ? 0.05 : 1e8);
        staticMna.stampResistor(nCom, nB, c.switchIsA ? 1e8 : 0.05);
        break;
      }
      case 'dip_switch_4': {
        for (let k = 0; k < 4; k++) {
          const r = c.dipStates[k] ? 0.05 : 1e8;
          staticMna.stampResistor(pinNodes[off + k * 2], pinNodes[off + k * 2 + 1], r);
        }
        break;
      }
      case 'buzzer':
        staticMna.stampResistor(pinNodes[off], pinNodes[off + 1], 1000);
        break;
      case 'battery_9v':
        staticMna.stampVoltageSourceThevenin(pinNodes[off], pinNodes[off + 1], c.voltage, 0.1);
        break;
      case 'power_rail_source': {
        if (psuPosNode > 0) {
          const nPos = pinNodes[off];
          const nNeg = pinNodes[off + 1];
          if (nPos !== psuPosNode) staticMna.stampConductance(psuPosNode, nPos, WIRE_CONDUCTANCE);
          if (nNeg !== psuNegNode) staticMna.stampConductance(nNeg, psuNegNode, WIRE_CONDUCTANCE);
        }
        break;
      }
      case 'seven_segment': {
        staticMna.stampResistor(pinNodes[off + 8], pinNodes[off + 9], 0.05);
        break;
      }
      case 'ic_555': {
        const nGnd = pinNodes[off + 0];
        const nTrig = pinNodes[off + 1];
        const nRst = pinNodes[off + 3];
        const nCtrl = pinNodes[off + 4];
        const nThrs = pinNodes[off + 5];
        const nVcc = pinNodes[off + 7];
        staticMna.stampResistor(nVcc, nCtrl, 5000);
        staticMna.stampResistor(nCtrl, nGnd, 10000);
        staticMna.stampResistor(nTrig, nGnd, 1e7);
        staticMna.stampResistor(nThrs, nGnd, 1e7);
        staticMna.stampResistor(nRst, nVcc, 1e6);
        break;
      }
      default:
        break;
    }
  }

  gStatic.set(staticMna.A);
  bStatic.set(staticMna.b);

  const hasNonlinear =
    (psuPosNode > 0 && instruments.psu.enabled) ||
    (psu2PosNode > 0 && Boolean(instruments.psu2?.enabled)) ||
    buckets.diode.length > 0 ||
    buckets.zener.length > 0 ||
    buckets.led.length > 0 ||
    buckets.rgb.length > 0 ||
    buckets.sevenSeg.length > 0 ||
    buckets.bjtNpn.length > 0 ||
    buckets.bjtPnp.length > 0 ||
    buckets.mosfet.length > 0 ||
    buckets.lm358.length > 0 ||
    buckets.logic74.length > 0 ||
    buckets.flipFlop.length > 0;

  const compCount = components.length;

  return {
    topologyHash: topoHash,
    staticStampHash,
    topology,
    totalNodes,
    unknownCount,
    psuPosNode,
    psuNegNode,
    hasPsu,
    psu2PosNode,
    psu2NegNode,
    hasPsu2,
    fgProbeOutNode,
    fgProbeGndNode,

    hasNonlinear,
    hasOpAmp: buckets.lm358.length > 0,
    hasReactive: buckets.cap.length > 0 || buckets.ind.length > 0,
    hasOscillator: buckets.ic555.length > 0,
    hasFuncGen: buckets.funcGen.length > 0 || fgProbeOutNode >= 0,
    hasMotorOrRelay: buckets.motor.length > 0 || buckets.relay.length > 0,

    components,
    pinNodes,
    totalJunctions,

    capIndices: Int32Array.from(buckets.cap),
    indIndices: Int32Array.from(buckets.ind),
    diodeIndices: Int32Array.from(buckets.diode),
    zenerIndices: Int32Array.from(buckets.zener),
    ledIndices: Int32Array.from(buckets.led),
    rgbIndices: Int32Array.from(buckets.rgb),
    sevenSegIndices: Int32Array.from(buckets.sevenSeg),
    bjtNpnIndices: Int32Array.from(buckets.bjtNpn),
    bjtPnpIndices: Int32Array.from(buckets.bjtPnp),
    mosfetIndices: Int32Array.from(buckets.mosfet),
    ic555Indices: Int32Array.from(buckets.ic555),
    lm358Indices: Int32Array.from(buckets.lm358),
    logic74Indices: Int32Array.from(buckets.logic74),
    flipFlopIndices: Int32Array.from(buckets.flipFlop),
    funcGenIndices: Int32Array.from(buckets.funcGen),
    buzzerIndices: Int32Array.from(buckets.buzzer),
    batteryIndices: Int32Array.from(buckets.battery),
    resistorIndices: Int32Array.from(buckets.resistor),
    potIndices: Int32Array.from(buckets.pot),
    ldrIndices: Int32Array.from(buckets.ldr),
    thermistorIndices: Int32Array.from(buckets.thermistor),
    pushbuttonIndices: Int32Array.from(buckets.pushbutton),
    spdtIndices: Int32Array.from(buckets.spdt),
    dipIndices: Int32Array.from(buckets.dip),
    powerRailIndices: Int32Array.from(buckets.powerRail),
    fuseIndices: Int32Array.from(buckets.fuse),
    relayIndices: Int32Array.from(buckets.relay),
    motorIndices: Int32Array.from(buckets.motor),

    wireIds,
    wireFromHoles,
    wireFromNode,
    wireToNode,
    wireMaxCurrent,
    wireMelted,

    gStatic,
    bStatic,

    nodeV: new Float64Array(totalNodes),
    juncPrev: new Float64Array(totalJunctions),
    compCurrents: new Float64Array(compCount),
    compPowers: new Float64Array(compCount),
    ledCurrents: new Float64Array(compCount),
    rgbCurrents: new Float64Array(compCount * 3),
    segCurrents: new Float64Array(compCount * 8),
    capNewV: new Float64Array(compCount),
    indNewI: new Float64Array(compCount),
    indGEq: new Float64Array(compCount),
    indIHist: new Float64Array(compCount),
    unpoweredIcFlags: new Uint8Array(compCount),

    activeHoles: activeHolesList,
    activeHoleNodes: Int32Array.from(activeNodesList),
    baseNodeVoltages,
    stripConnectionCount,
  };
}

function computeStripConnectionCount(
  circuit: CircuitData,
  topology: BreadboardTopology,
  instruments: InstrumentConfig,
  probes: ProbePlacement,
): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (strip: string) => {
    counts.set(strip, (counts.get(strip) ?? 0) + 1);
  };

  if (instruments.psu.autoConnectRails) {
    const gndStrips = topology.nodeToStrips[0];
    if (gndStrips) {
      for (let i = 0; i < gndStrips.length; i++) bump(gndStrips[i]);
    }
    for (let i = 0; i < topology.psuPosRailNodes.length; i++) {
      const strips = topology.nodeToStrips[topology.psuPosRailNodes[i]];
      if (strips) {
        for (let j = 0; j < strips.length; j++) bump(strips[j]);
      }
    }
  }

  for (let i = 0; i < topology.wireNodes.length; i++) {
    const w = topology.wireNodes[i];
    const sA = topology.nodeToStrips[w.fromNode];
    const sB = topology.nodeToStrips[w.toNode];
    if (sA) for (let j = 0; j < sA.length; j++) bump(sA[j]);
    if (sB) for (let j = 0; j < sB.length; j++) bump(sB[j]);
  }

  for (let i = 0; i < circuit.components.length; i++) {
    const cp = topology.componentPins.get(circuit.components[i].id);
    if (!cp) continue;
    for (const nIdx of Object.values(cp.pinToNode)) {
      const strips = topology.nodeToStrips[nIdx];
      if (strips && strips[0]) bump(strips[0]);
    }
  }

  const countShunt = (ends: ProbePlacement['multimeter']) => {
    const red = ends?.redHole && topology.holeToNode.get(ends.redHole);
    const black = ends?.blackHole && topology.holeToNode.get(ends.blackHole);
    if (typeof red === 'number' && typeof black === 'number' && red >= 0 && black >= 0 && red !== black) {
      for (const node of [red, black]) for (const strip of topology.nodeToStrips[node]) bump(strip);
    }
  };
  if (instruments.multimeter.mode === 'idc') countShunt(probes.multimeter);
  if (instruments.multimeter2?.enabled !== false && instruments.multimeter2?.mode === 'idc') countShunt(probes.multimeter2);

  return counts;
}
