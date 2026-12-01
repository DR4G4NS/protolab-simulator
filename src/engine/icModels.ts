// ============================================================================
// ProtoLab — Integrated Circuit Macromodels
// - NE555 Timer (DIP-8): 3×5kΩ divider, comparators, SR latch, output & discharge
// - LM358 Dual Op-Amp (DIP-8): smooth tanh rail-clamped VCVS with Jacobian
// - 74HC CMOS Digital Logic (DIP-14): 74HC00, 74HC08, 74HC32, 74HC04, 74HC86
// ============================================================================

import { ComponentType } from '../types/circuit';
import { MnaSystem } from './mnaSolver';

export interface Ic555State {
  outputHigh: boolean;
}

interface FlipFlopChannel {
  q: boolean;
  clock: boolean | null;
  bothAsserted: boolean;
}

export type Ic74hc74State = [FlipFlopChannel, FlipFlopChannel];

export function createIc74hc74State(): Ic74hc74State {
  return [
    { q: false, clock: null, bothAsserted: false },
    { q: false, clock: null, bothAsserted: false },
  ];
}

const FLIP_FLOP_PINS = [
  { clear: 0, data: 1, clock: 2, preset: 3, q: 4, notQ: 5 },
  { clear: 12, data: 11, clock: 10, preset: 9, q: 8, notQ: 7 },
] as const;

export function stampIc74hc74(
  mna: MnaSystem,
  pins: Int32Array,
  off: number,
  nodeV: Float64Array,
  state: Ic74hc74State,
): boolean {
  const ground = pins[off + 6];
  const supply = pins[off + 13];
  const powered = nodeV[supply] - nodeV[ground] >= 2;
  const outputResistance = powered ? 50 : 1e6;
  mna.stampResistor(supply, ground, 1e6);
  for (let index = 0; index < FLIP_FLOP_PINS.length; index++) {
    const pin = FLIP_FLOP_PINS[index];
    const channel = state[index];
    mna.stampResistor(pins[off + pin.clear], ground, 1e7);
    mna.stampResistor(pins[off + pin.data], ground, 1e7);
    mna.stampResistor(pins[off + pin.clock], ground, 1e7);
    mna.stampResistor(pins[off + pin.preset], ground, 1e7);

    const qRail = powered && (channel.bothAsserted || channel.q) ? supply : ground;
    const qBarRail = powered && (channel.bothAsserted || !channel.q) ? supply : ground;
    mna.stampResistor(pins[off + pin.q], qRail, outputResistance);
    mna.stampResistor(pins[off + pin.notQ], qBarRail, outputResistance);
  }
  return powered;
}

export function updateIc74hc74(
  state: Ic74hc74State,
  pins: Int32Array,
  off: number,
  nodeV: Float64Array,
): boolean {
  const vGround = nodeV[pins[off + 6]];
  const supply = nodeV[pins[off + 13]] - vGround;
  const logicLevel = (slot: number) => {
    const voltage = nodeV[pins[off + slot]] - vGround;
    if (voltage <= 0.3 * supply) return false;
    if (voltage >= 0.7 * supply) return true;
    return null;
  };
  let outputChanged = false;

  for (let index = 0; index < FLIP_FLOP_PINS.length; index++) {
    const pin = FLIP_FLOP_PINS[index];
    const channel = state[index];
    const { q: previousQ, bothAsserted: previousBoth } = channel;
    if (supply < 2) {
      channel.q = false;
      channel.clock = null;
      channel.bothAsserted = false;
      continue;
    }

    const preset = logicLevel(pin.preset);
    const clear = logicLevel(pin.clear);
    const clock = logicLevel(pin.clock) ?? channel.clock;
    channel.bothAsserted = preset === false && clear === false;
    if (!channel.bothAsserted) {
      if (clear === false) channel.q = false;
      else if (preset === false) channel.q = true;
      else if (clear === true && preset === true && channel.clock === false && clock === true) {
        channel.q = logicLevel(pin.data) ?? channel.q;
      }
    }
    channel.clock = clock;
    outputChanged ||= previousQ !== channel.q || previousBoth !== channel.bothAsserted;
  }
  return outputChanged;
}

export interface Ic555Eval {
  powered: boolean;
  outputHigh: boolean;
  vSupply: number;
  vCtrl: number;
  vTrig: number;
  vThrs: number;
  outCurrent: number;
}

/**
 * Updates the NE555 SR latch state based on current pin voltages.
 * Pin 1: GND, Pin 2: TRIG, Pin 3: OUT, Pin 4: RST, Pin 5: CTRL, Pin 6: THRS, Pin 7: DIS, Pin 8: VCC.
 */
export function updateIc555Latch(
  state: Ic555State,
  pinV: Record<string, number>,
): { powered: boolean; vSupply: number } {
  const vGnd = pinV['1'] ?? 0;
  const vTrig = pinV['2'] ?? vGnd;
  const vRst = pinV['4'] ?? vGnd;
  const vCtrl = pinV['5'] ?? vGnd;
  const vThrs = pinV['6'] ?? vGnd;
  const vVcc = pinV['8'] ?? vGnd;

  const vSupply = vVcc - vGnd;
  if (vSupply < 2.0) {
    state.outputHigh = false;
    return { powered: false, vSupply };
  }

  // Comparator references derived from actual Pin 5 (CTRL) voltage
  // Nominally vCtrl = vGnd + (2/3)*vSupply, so vTrigRef = vGnd + (1/3)*vSupply
  const vThresRef = vCtrl;
  const vTrigRef = vGnd + 0.5 * (vCtrl - vGnd);

  // Active-low Reset overrides both comparators
  if (vRst - vGnd < 0.7) {
    state.outputHigh = false;
  } else if (vTrig < vTrigRef) {
    // Trigger (< 1/3 Vcc) sets latch -> OUT HIGH, DISCH open
    state.outputHigh = true;
  } else if (vThrs > vThresRef) {
    // Threshold (> 2/3 Vcc) resets latch -> OUT LOW, DISCH pulls to GND
    state.outputHigh = false;
  }

  return { powered: true, vSupply };
}

/**
 * Stamps the NE555 internal macromodel into MNA:
 * - Internal three 5kΩ resistor chain: 5kΩ (VCC -> CTRL) + 10kΩ (CTRL -> GND)
 * - Weak pull-up on RST (1MΩ to VCC) so floating RST stays HIGH as in real NE555
 * - High-Z comparator inputs on TRIG & THRS (10MΩ to GND)
 * - Totem-pole output stage on Pin 3 (OUT) through 25Ω
 * - Open-collector discharge transistor on Pin 7 (DIS) pulling to GND through 15Ω when LOW
 */
export function stampIc555(
  mna: MnaSystem,
  pinToNode: Record<string, number>,
  pinV: Record<string, number>,
  state: Ic555State,
): Ic555Eval {
  const nGnd = pinToNode['1'] ?? 0;
  const nTrig = pinToNode['2'] ?? 0;
  const nOut = pinToNode['3'] ?? 0;
  const nRst = pinToNode['4'] ?? 0;
  const nCtrl = pinToNode['5'] ?? 0;
  const nThrs = pinToNode['6'] ?? 0;
  const nDis = pinToNode['7'] ?? 0;
  const nVcc = pinToNode['8'] ?? 0;

  // Internal 5k + 5k + 5k voltage divider (always physically present)
  mna.stampResistor(nVcc, nCtrl, 5000);
  mna.stampResistor(nCtrl, nGnd, 10000);

  // High-Z comparator inputs & weak RST pull-up
  mna.stampResistor(nTrig, nGnd, 1e7);
  mna.stampResistor(nThrs, nGnd, 1e7);
  mna.stampResistor(nRst, nVcc, 1e6);

  const vGnd = pinV['1'] ?? 0;
  const vVcc = pinV['8'] ?? 0;
  const vSupply = vVcc - vGnd;
  const powered = vSupply >= 2.0;

  let outCurrent = 0;
  if (powered) {
    const rOut = 25;
    const vHigh = vVcc - Math.min(0.8, 0.14 * vSupply);
    const vLow = vGnd + 0.1;
    const vTarget = state.outputHigh ? vHigh : vLow;

    // Drive Pin 3 relative to GND (nGnd)
    mna.stampVoltageSourceThevenin(nOut, nGnd, vTarget - vGnd, rOut);
    outCurrent = (vTarget - (pinV['3'] ?? 0)) / rOut;

    // Open-collector Discharge (Pin 7): ON when output is LOW
    if (!state.outputHigh) {
      mna.stampResistor(nDis, nGnd, 15);
    } else {
      mna.stampResistor(nDis, nGnd, 1e8);
    }
  } else {
    // Unpowered: high-Z output & discharge
    mna.stampResistor(nOut, nGnd, 1e6);
    mna.stampResistor(nDis, nGnd, 1e8);
  }

  return {
    powered,
    outputHigh: powered ? state.outputHigh : false,
    vSupply,
    vCtrl: pinV['5'] ?? 0,
    vTrig: pinV['2'] ?? 0,
    vThrs: pinV['6'] ?? 0,
    outCurrent,
  };
}

/**
 * Stamps a single Op-Amp unit (from LM358) using a smooth tanh rail-clamped VCVS
 * with exact Newton-Raphson Jacobian.
 */
function stampOpAmpUnit(
  mna: MnaSystem,
  nOut: number,
  nInMinus: number,
  nInPlus: number,
  nVNeg: number,
  vPos: number,
  vNeg: number,
  vInPlus: number,
  vInMinus: number,
  vOut: number,
  linearBootstrap: boolean,
): { outCurrent: number; vTarget: number } {
  // High input impedance (10 MΩ differential & common-mode)
  mna.stampResistor(nInPlus, nInMinus, 1e7);
  mna.stampResistor(nInPlus, nVNeg, 2e7);
  mna.stampResistor(nInMinus, nVNeg, 2e7);

  const vSupply = vPos - vNeg;
  if (vSupply < 1.5) {
    mna.stampResistor(nOut, nVNeg, 1e6);
    return { outCurrent: 0, vTarget: vNeg };
  }

  // LM358 output swing: [V- + 0.02V, V+ - 1.2V]
  const vMin = vNeg + 0.02;
  const vMax = Math.max(vMin + 0.2, vPos - 1.2);
  const vMid = 0.5 * (vMax + vMin);
  const vSpan = 0.5 * (vMax - vMin);

  const aOl = 50_000; // Open-loop DC gain
  const rOut = 50; // 50 Ω output impedance
  const gOut = 1 / rOut;

  const vDiff = vInPlus - vInMinus;
  let vTarget: number;
  let gOl: number;

  if (linearBootstrap) {
    // Bootstrap linear pass finds the exact closed-loop operating point in 1 solve,
    // avoiding cold-start rail-to-rail oscillation on the flat tanh saturation plateau.
    vTarget = vMid + aOl * vDiff;
    gOl = aOl;
  } else {
    const arg = (aOl * vDiff) / vSpan;
    const clampedArg = Math.max(-20, Math.min(20, arg));
    const th = Math.tanh(clampedArg);
    const sech2 = Math.max(1e-7, 1 - th * th);
    vTarget = vMid + vSpan * th;
    gOl = aOl * sech2; // d(vTarget)/d(vDiff)
  }

  // Direct Norton/VCVS stamp between nOut and nVNeg (current enters nVNeg, leaves nOut):
  // I_{out->vneg} = gOut * ((V_out - V_vneg) - (vTargetRel + gOl * (V_in+ - V_in- - vDiff)))
  const vTargetRel = vTarget - vNeg;
  const vTargetConst = vTargetRel - gOl * vDiff;

  mna.stampConductance(nOut, nVNeg, gOut);
  mna.stampVccs(nVNeg, nOut, nInPlus, nInMinus, gOut * gOl);
  mna.stampCurrentSource(nVNeg, nOut, gOut * vTargetConst);

  const outCurrent = (vTarget - vOut) * gOut;
  return { outCurrent, vTarget };
}

/**
 * Stamps the LM358 Dual Op-Amp (DIP-8).
 * Unit A: Pin 1 OUT1, Pin 2 IN1-, Pin 3 IN1+
 * Unit B: Pin 7 OUT2, Pin 6 IN2-, Pin 5 IN2+
 * Power:  Pin 8 VCC (V+), Pin 4 GND (V-)
 */
export function stampIcLm358(
  mna: MnaSystem,
  pinToNode: Record<string, number>,
  pinV: Record<string, number>,
  linearBootstrap = false,
): { powered: boolean; vSupply: number; out1: number; out2: number; totalCurrent: number } {
  const nOut1 = pinToNode['1'] ?? 0;
  const nIn1M = pinToNode['2'] ?? 0;
  const nIn1P = pinToNode['3'] ?? 0;
  const nVNeg = pinToNode['4'] ?? 0;
  const nIn2P = pinToNode['5'] ?? 0;
  const nIn2M = pinToNode['6'] ?? 0;
  const nOut2 = pinToNode['7'] ?? 0;
  const nVPos = pinToNode['8'] ?? 0;

  const vPos = pinV['8'] ?? 0;
  const vNeg = pinV['4'] ?? 0;
  const vSupply = vPos - vNeg;

  // Quiescent supply current (~0.7 mA at 5V -> ~7 kΩ)
  if (vSupply >= 1.5) {
    mna.stampResistor(nVPos, nVNeg, 7000);
  }

  const unitA = stampOpAmpUnit(
    mna,
    nOut1,
    nIn1M,
    nIn1P,
    nVNeg,
    vPos,
    vNeg,
    pinV['3'] ?? 0,
    pinV['2'] ?? 0,
    pinV['1'] ?? 0,
    linearBootstrap,
  );
  const unitB = stampOpAmpUnit(
    mna,
    nOut2,
    nIn2M,
    nIn2P,
    nVNeg,
    vPos,
    vNeg,
    pinV['5'] ?? 0,
    pinV['6'] ?? 0,
    pinV['7'] ?? 0,
    linearBootstrap,
  );

  return {
    powered: vSupply >= 1.5,
    vSupply,
    out1: unitA.vTarget,
    out2: unitB.vTarget,
    totalCurrent: Math.abs(unitA.outCurrent) + Math.abs(unitB.outCurrent) + (vSupply >= 1.5 ? vSupply / 7000 : 0),
  };
}

function sigmoid(x: number): number {
  if (x > 30) return 1;
  if (x < -30) return 0;
  return 1 / (1 + Math.exp(-x));
}

export interface LogicIcEval {
  powered: boolean;
  vSupply: number;
  gateOutputs: boolean[];
  totalCurrent: number;
}

const QUAD_2INPUT_GATES: ReadonlyArray<[string, string, string]> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['9', '10', '8'],
  ['12', '13', '11'],
];

const HEX_NOT_GATES: ReadonlyArray<[string, string]> = [
  ['1', '2'],
  ['3', '4'],
  ['5', '6'],
  ['9', '8'],
  ['11', '10'],
  ['13', '12'],
];

/**
 * Stamps 74HC CMOS Digital Logic ICs (DIP-14: Pin 14 VCC, Pin 7 GND):
 * - 74HC00 (Quad NAND)
 * - 74HC08 (Quad AND)
 * - 74HC32 (Quad OR)
 * - 74HC04 (Hex NOT)
 * - 74HC86 (Quad XOR)
 *
 * Reads real analog input voltages relative to (VCC + GND)/2 and drives output pins
 * through a realistic 50 Ω CMOS totem-pole output impedance.
 */
export function stampIc74hc(
  type: ComponentType,
  mna: MnaSystem,
  pinToNode: Record<string, number>,
  pinV: Record<string, number>,
): LogicIcEval {
  const nGnd = pinToNode['7'] ?? 0;
  const nVcc = pinToNode['14'] ?? 0;

  const vGnd = pinV['7'] ?? 0;
  const vVcc = pinV['14'] ?? 0;
  const vSupply = vVcc - vGnd;
  const powered = vSupply >= 1.8;

  const vMid = vGnd + 0.5 * vSupply;
  const slopeWidth = Math.max(0.05, 0.04 * vSupply);
  const rOut = 50;
  const gateOutputs: boolean[] = [];
  let totalCurrent = 0;

  if (powered) {
    // Tiny CMOS static supply path between VCC (Pin 14) and GND (Pin 7)
    mna.stampResistor(nVcc, nGnd, 1e6);
  }

  if (type === 'ic_74hc04') {
    for (const [inPin, outPin] of HEX_NOT_GATES) {
      const nIn = pinToNode[inPin] ?? 0;
      const nOut = pinToNode[outPin] ?? 0;
      // Weak CMOS input pull-down (10 MΩ) so unused inputs default cleanly to LOW
      mna.stampResistor(nIn, nGnd, 1e7);

      if (powered) {
        const a = sigmoid(((pinV[inPin] ?? vGnd) - vMid) / slopeWidth);
        const y = 1 - a;
        const vTarget = vGnd + y * vSupply;
        mna.stampVoltageSourceThevenin(nOut, nGnd, vTarget - vGnd, rOut);
        gateOutputs.push(y >= 0.5);
        totalCurrent += Math.abs((vTarget - (pinV[outPin] ?? 0)) / rOut);
      } else {
        mna.stampResistor(nOut, nGnd, 1e6);
        gateOutputs.push(false);
      }
    }
  } else {
    for (const [inA, inB, outPin] of QUAD_2INPUT_GATES) {
      const nA = pinToNode[inA] ?? 0;
      const nB = pinToNode[inB] ?? 0;
      const nOut = pinToNode[outPin] ?? 0;

      mna.stampResistor(nA, nGnd, 1e7);
      mna.stampResistor(nB, nGnd, 1e7);

      if (powered) {
        const a = sigmoid(((pinV[inA] ?? vGnd) - vMid) / slopeWidth);
        const b = sigmoid(((pinV[inB] ?? vGnd) - vMid) / slopeWidth);
        let y = 0;
        switch (type) {
          case 'ic_74hc00': // NAND
            y = 1 - a * b;
            break;
          case 'ic_74hc08': // AND
            y = a * b;
            break;
          case 'ic_74hc32': // OR
            y = a + b - a * b;
            break;
          case 'ic_74hc86': // XOR
            y = a + b - 2 * a * b;
            break;
          default:
            y = 0;
        }
        const vTarget = vGnd + y * vSupply;
        mna.stampVoltageSourceThevenin(nOut, nGnd, vTarget - vGnd, rOut);
        gateOutputs.push(y >= 0.5);
        totalCurrent += Math.abs((vTarget - (pinV[outPin] ?? 0)) / rOut);
      } else {
        mna.stampResistor(nOut, nGnd, 1e6);
        gateOutputs.push(false);
      }
    }
  }

  return { powered, vSupply, gateOutputs, totalCurrent };
}

// ============================================================================
// Zero-Allocation AOT Typed-Array Fast Paths (Used inside NR / Substep Hot Loop)
// ============================================================================

/**
 * Zero-alloc NE555 latch update reading directly from packed Int32Array pinNodes & Float64Array nodeV.
 * Canonical pin order: [1:GND, 2:TRIG, 3:OUT, 4:RST, 5:CTRL, 6:THRS, 7:DIS, 8:VCC]
 */
export function updateIc555LatchFast(
  state: Ic555State,
  pinNodes: Int32Array,
  off: number,
  nodeV: Float64Array,
): boolean {
  const vGnd = nodeV[pinNodes[off]];
  const vTrig = nodeV[pinNodes[off + 1]];
  const vRst = nodeV[pinNodes[off + 3]];
  const vCtrl = nodeV[pinNodes[off + 4]];
  const vThrs = nodeV[pinNodes[off + 5]];
  const vVcc = nodeV[pinNodes[off + 7]];

  const vSupply = vVcc - vGnd;
  if (vSupply < 2.0) {
    state.outputHigh = false;
    return false;
  }

  const vThresRef = vCtrl;
  const vTrigRef = vGnd + 0.5 * (vCtrl - vGnd);

  if (vRst - vGnd < 0.7) {
    state.outputHigh = false;
  } else if (vTrig < vTrigRef) {
    state.outputHigh = true;
  } else if (vThrs > vThresRef) {
    state.outputHigh = false;
  }
  return true;
}

/**
 * Zero-alloc NE555 dynamic stamp (static 5k/10k divider & input Z are already in G_static!).
 * Returns 1 if powered, 0 if unpowered.
 */
export function stampIc555DynamicFast(
  mna: MnaSystem,
  pinNodes: Int32Array,
  off: number,
  nodeV: Float64Array,
  state: Ic555State,
): boolean {
  const nGnd = pinNodes[off];
  const nOut = pinNodes[off + 2];
  const nDis = pinNodes[off + 6];
  const nVcc = pinNodes[off + 7];

  const vGnd = nodeV[nGnd];
  const vVcc = nodeV[nVcc];
  const vSupply = vVcc - vGnd;
  if (vSupply >= 2.0) {
    const vHigh = vVcc - Math.min(0.8, 0.14 * vSupply);
    const vLow = vGnd + 0.1;
    const vTarget = state.outputHigh ? vHigh : vLow;
    mna.stampVoltageSourceThevenin(nOut, nGnd, vTarget - vGnd, 25);
    mna.stampResistor(nDis, nGnd, state.outputHigh ? 1e8 : 15);
    return true;
  }
  mna.stampResistor(nOut, nGnd, 1e6);
  mna.stampResistor(nDis, nGnd, 1e8);
  return false;
}

/**
 * Zero-alloc LM358 Dual Op-Amp stamp reading directly from packed Int32Array pinNodes & Float64Array nodeV.
 * Canonical pin order: [1:OUT1, 2:IN1-, 3:IN1+, 4:GND, 5:IN2+, 6:IN2-, 7:OUT2, 8:VCC]
 */
export function stampIcLm358Fast(
  mna: MnaSystem,
  pinNodes: Int32Array,
  off: number,
  nodeV: Float64Array,
  linearBootstrap: boolean,
): boolean {
  const nOut1 = pinNodes[off];
  const nIn1M = pinNodes[off + 1];
  const nIn1P = pinNodes[off + 2];
  const nVNeg = pinNodes[off + 3];
  const nIn2P = pinNodes[off + 4];
  const nIn2M = pinNodes[off + 5];
  const nOut2 = pinNodes[off + 6];
  const nVPos = pinNodes[off + 7];

  const vPos = nodeV[nVPos];
  const vNeg = nodeV[nVNeg];
  const vSupply = vPos - vNeg;

  if (vSupply >= 1.5) {
    mna.stampResistor(nVPos, nVNeg, 7000);
  }

  stampOpAmpUnit(
    mna,
    nOut1,
    nIn1M,
    nIn1P,
    nVNeg,
    vPos,
    vNeg,
    nodeV[nIn1P],
    nodeV[nIn1M],
    nodeV[nOut1],
    linearBootstrap,
  );
  stampOpAmpUnit(
    mna,
    nOut2,
    nIn2M,
    nIn2P,
    nVNeg,
    vPos,
    vNeg,
    nodeV[nIn2P],
    nodeV[nIn2M],
    nodeV[nOut2],
    linearBootstrap,
  );

  return vSupply >= 1.5;
}

const QUAD_2INPUT_SLOTS: ReadonlyArray<[number, number, number]> = [
  [0, 1, 2],
  [3, 4, 5],
  [8, 9, 7],
  [11, 12, 10],
];

const HEX_NOT_SLOTS: ReadonlyArray<[number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [8, 7],
  [10, 9],
  [12, 11],
];

/**
 * Zero-alloc 74HC CMOS logic IC stamp reading directly from packed Int32Array pinNodes & Float64Array nodeV.
 */
export function stampIc74hcFast(
  type: ComponentType,
  mna: MnaSystem,
  pinNodes: Int32Array,
  off: number,
  nodeV: Float64Array,
): boolean {
  const nGnd = pinNodes[off + 6]; // Pin 7
  const nVcc = pinNodes[off + 13]; // Pin 14

  const vGnd = nodeV[nGnd];
  const vVcc = nodeV[nVcc];
  const vSupply = vVcc - vGnd;
  const powered = vSupply >= 1.8;

  const vMid = vGnd + 0.5 * vSupply;
  const invSlope = 1 / Math.max(0.05, 0.04 * vSupply);

  if (powered) {
    mna.stampResistor(nVcc, nGnd, 1e6);
  }

  if (type === 'ic_74hc04') {
    for (let i = 0; i < 6; i++) {
      const [inSlot, outSlot] = HEX_NOT_SLOTS[i];
      const nIn = pinNodes[off + inSlot];
      const nOut = pinNodes[off + outSlot];
      mna.stampResistor(nIn, nGnd, 1e7);
      if (powered) {
        const a = sigmoid((nodeV[nIn] - vMid) * invSlope);
        mna.stampVoltageSourceThevenin(nOut, nGnd, (1 - a) * vSupply, 50);
      } else {
        mna.stampResistor(nOut, nGnd, 1e6);
      }
    }
  } else {
    for (let i = 0; i < 4; i++) {
      const [slotA, slotB, outSlot] = QUAD_2INPUT_SLOTS[i];
      const nA = pinNodes[off + slotA];
      const nB = pinNodes[off + slotB];
      const nOut = pinNodes[off + outSlot];
      mna.stampResistor(nA, nGnd, 1e7);
      mna.stampResistor(nB, nGnd, 1e7);
      if (powered) {
        const a = sigmoid((nodeV[nA] - vMid) * invSlope);
        const b = sigmoid((nodeV[nB] - vMid) * invSlope);
        let y = 0;
        if (type === 'ic_74hc00') y = 1 - a * b;
        else if (type === 'ic_74hc08') y = a * b;
        else if (type === 'ic_74hc32') y = a + b - a * b;
        else if (type === 'ic_74hc86') y = a + b - 2 * a * b;
        mna.stampVoltageSourceThevenin(nOut, nGnd, y * vSupply, 50);
      } else {
        mna.stampResistor(nOut, nGnd, 1e6);
      }
    }
  }

  return powered;
}
