// ============================================================================
// ProtoLab — Nonlinear Semiconductor & Bench PSU Models for Newton-Raphson MNA
// Includes SPICE pnjlim step limiting, Shockley diodes, LEDs, Zener diodes,
// Ebers-Moll NPN/PNP BJTs, smooth N-MOSFET, and C∞ CV/CC Bench PSU.
// ============================================================================

import { LedColor } from '../types/circuit';
import { MnaSystem } from './mnaSolver';

export interface DiodeParams {
  is: number;
  nVt: number;
  rs: number;
  gLeak: number;
  vCrit: number;
}

export interface DiodeEval {
  current: number;
  conductance: number;
  vLimited: number;
  limited: boolean;
}

function makeDiodeParams(vfNom: number, iNom: number, nVt: number, rs: number, gLeak = 1e-11): DiodeParams {
  const is = iNom * Math.exp(-vfNom / nVt);
  const vCrit = nVt * Math.log(nVt / (is * rs));
  return { is, nVt, rs, gLeak, vCrit };
}

/** Silicon rectifier diode 1N4007 / 1N4148: Vf ≈ 0.68 V @ 10 mA */
export const SILICON_DIODE_PARAMS: DiodeParams = makeDiodeParams(0.68, 0.01, 0.038, 1.0, 1e-11);

/** BJT internal base-emitter / base-collector junction */
const BJT_JUNCTION_PARAMS: DiodeParams = {
  is: 1e-14,
  nVt: 0.026,
  rs: 1.0,
  gLeak: 1e-12,
  vCrit: 0.026 * Math.log(0.026 / (1e-14 * 1.0)),
};

const LED_PARAMS_BY_COLOR: Record<LedColor, DiodeParams> = {
  red: makeDiodeParams(1.9, 0.015, 0.052, 2.0, 1e-11),
  amber: makeDiodeParams(2.0, 0.015, 0.052, 2.0, 1e-11),
  yellow: makeDiodeParams(2.0, 0.015, 0.052, 2.0, 1e-11),
  green: makeDiodeParams(2.2, 0.015, 0.055, 2.0, 1e-11),
  blue: makeDiodeParams(3.0, 0.015, 0.065, 2.0, 1e-11),
  white: makeDiodeParams(3.1, 0.015, 0.065, 2.0, 1e-11),
};

export function getLedDiodeParams(color?: LedColor): DiodeParams {
  return LED_PARAMS_BY_COLOR[color ?? 'red'] ?? LED_PARAMS_BY_COLOR.red;
}

/**
 * SPICE3 pnjlim diode voltage step limiter.
 * Prevents exponential overshoot during Newton-Raphson iterations so convergence is guaranteed.
 */
export function pnjlim(vNew: number, vOld: number, nVt: number, vCrit: number): number {
  if (vNew > vCrit && Math.abs(vNew - vOld) > 2 * nVt) {
    if (vOld > 0) {
      const arg = 1 + (vNew - vOld) / nVt;
      if (arg > 0) {
        return vOld + nVt * Math.log(arg);
      }
      return vCrit;
    }
    // Cold-start jump to just below knee (vCrit - 2*nVt) so high-Vf LEDs (green/blue/white)
    // converge cleanly in 2–4 iterations without stalling near 0V.
    return Math.min(vNew, Math.max(nVt * Math.log(Math.max(1e-12, vNew / nVt)), vCrit - 2 * nVt));
  }
  return vNew;
}

/**
 * Evaluates a C¹-smooth Shockley diode branch (with linear slope extension above vCrit).
 */
export function evaluateShockley(v: number, params: DiodeParams): { i: number; g: number } {
  const { is, nVt, rs, gLeak, vCrit } = params;
  if (v <= vCrit) {
    const arg = Math.max(-80, v / nVt);
    const expVal = Math.exp(arg);
    return {
      i: is * (expVal - 1) + gLeak * v,
      g: (is / nVt) * expVal + gLeak,
    };
  }
  const gMax = 1 / rs;
  const iAtCrit = nVt / rs - is;
  return {
    i: iAtCrit + gMax * (v - vCrit) + gLeak * v,
    g: gMax + gLeak,
  };
}

/**
 * Stamps a nonlinear diode (1N4007 or LED) into MNA and returns its current & limited voltage.
 */
export function stampDiode(
  mna: MnaSystem,
  nA: number,
  nK: number,
  vRaw: number,
  vPrevIter: number,
  params: DiodeParams,
  useLimiting: boolean,
): DiodeEval {
  const v = useLimiting ? pnjlim(vRaw, vPrevIter, params.nVt, params.vCrit) : vRaw;
  const { i, g } = evaluateShockley(v, params);
  const iEq = i - g * v;
  mna.stampConductance(nA, nK, g);
  mna.stampCurrentSource(nA, nK, iEq);
  return { current: i, conductance: g, vLimited: v, limited: Math.abs(v - vRaw) > 1e-4 };
}

/**
 * Evaluates a Zener diode: forward silicon diode + reverse avalanche breakdown at `vZener`.
 */
export function evaluateZener(vAK: number, vZener: number): { i: number; g: number } {
  const fwd = evaluateShockley(vAK, SILICON_DIODE_PARAMS);

  // Reverse breakdown branch: conducts strongly when vKA = -vAK approaches vZener
  const vz = Math.max(1.5, vZener);
  const vKA = -vAK;
  const vShift = vKA - vz;
  const iNom = 0.005; // 5 mA at nominal Vz
  const nVtZ = 0.035;
  const rsZ = 3.0;
  const vShiftCrit = nVtZ * Math.log(nVtZ / (iNom * rsZ));

  let iRev = 0;
  let gRev = 0;
  if (vShift <= vShiftCrit) {
    const arg = Math.max(-80, vShift / nVtZ);
    const expVal = Math.exp(arg);
    iRev = iNom * expVal;
    gRev = (iNom / nVtZ) * expVal;
  } else {
    const gMax = 1 / rsZ;
    const iAtCrit = nVtZ / rsZ;
    iRev = iAtCrit + gMax * (vShift - vShiftCrit);
    gRev = gMax;
  }

  return {
    i: fwd.i - iRev,
    g: fwd.g + gRev,
  };
}

/**
 * Stamps a Zener diode into MNA with bidirectional pnjlim step limiting.
 */
export function stampZener(
  mna: MnaSystem,
  nA: number,
  nK: number,
  vRaw: number,
  vPrevIter: number,
  vZener: number,
  useLimiting: boolean,
): DiodeEval {
  let v = vRaw;
  if (useLimiting) {
    if (vRaw > 0) {
      v = pnjlim(vRaw, vPrevIter, SILICON_DIODE_PARAMS.nVt, SILICON_DIODE_PARAMS.vCrit);
    } else if (vRaw < -(vZener - 0.5)) {
      // Limit reverse breakdown excursion similarly
      const vRevNew = -vRaw - vZener;
      const vRevOld = -vPrevIter - vZener;
      const limitedRev = pnjlim(vRevNew + 0.7, vRevOld + 0.7, 0.035, 0.73) - 0.7;
      v = -(limitedRev + vZener);
    }
  }
  const { i, g } = evaluateZener(v, vZener);
  const iEq = i - g * v;
  mna.stampConductance(nA, nK, g);
  mna.stampCurrentSource(nA, nK, iEq);
  return { current: i, conductance: g, vLimited: v, limited: Math.abs(v - vRaw) > 1e-4 };
}

/**
 * Maps LED forward current (Amperes) to optical brightness in [0..1].
 * Smooth perceptual gamma curve: ~0 at <0.2 mA, ~0.83 at 15 mA, 1.0 at >=20 mA.
 */
export function ledCurrentToBrightness(current: number): number {
  if (current <= 0.0002) return 0;
  return Math.max(0, Math.min(1, Math.pow(current / 0.02, 0.65)));
}

export interface BjtEval {
  iC: number;
  iB: number;
  iE: number;
  vBeLimited: number;
  vBcLimited: number;
  limited: boolean;
}

/**
 * Stamps an NPN BJT (2N2222) using the full Ebers-Moll linearized companion model.
 * Handles cutoff, forward-active (Ic = beta * Ib), and saturation (Vce_sat ~ 0.2V).
 */
export function stampBjtNpn(
  mna: MnaSystem,
  nC: number,
  nB: number,
  nE: number,
  vBeRaw: number,
  vBcRaw: number,
  vBePrev: number,
  vBcPrev: number,
  beta: number,
  useLimiting: boolean,
): BjtEval {
  const betaF = Math.max(5, beta);
  const betaR = 2;
  const alphaF = betaF / (betaF + 1);
  const alphaR = betaR / (betaR + 1);

  const vBe = useLimiting
    ? pnjlim(vBeRaw, vBePrev, BJT_JUNCTION_PARAMS.nVt, BJT_JUNCTION_PARAMS.vCrit)
    : vBeRaw;
  const vBc = useLimiting
    ? pnjlim(vBcRaw, vBcPrev, BJT_JUNCTION_PARAMS.nVt, BJT_JUNCTION_PARAMS.vCrit)
    : vBcRaw;

  const fwd = evaluateShockley(vBe, BJT_JUNCTION_PARAMS);
  const rev = evaluateShockley(vBc, BJT_JUNCTION_PARAMS);

  const iF0 = fwd.i - fwd.g * vBe;
  const iR0 = rev.i - rev.g * vBc;

  // Base-Emitter diode fraction: (1 - alphaF) * I_F from B -> E
  mna.stampConductance(nB, nE, (1 - alphaF) * fwd.g);
  mna.stampCurrentSource(nB, nE, (1 - alphaF) * iF0);

  // Collector-Emitter forward transfer: alphaF * I_F from C -> E
  mna.stampVccs(nC, nE, nB, nE, alphaF * fwd.g);
  mna.stampCurrentSource(nC, nE, alphaF * iF0);

  // Base-Collector diode fraction: (1 - alphaR) * I_R from B -> C
  mna.stampConductance(nB, nC, (1 - alphaR) * rev.g);
  mna.stampCurrentSource(nB, nC, (1 - alphaR) * iR0);

  // Emitter-Collector reverse transfer: alphaR * I_R from E -> C
  mna.stampVccs(nE, nC, nB, nC, alphaR * rev.g);
  mna.stampCurrentSource(nE, nC, alphaR * iR0);

  // Early/leakage conductance between C and E
  mna.stampConductance(nC, nE, 1e-10);

  const iC = alphaF * fwd.i - rev.i;
  const iB = (1 - alphaF) * fwd.i + (1 - alphaR) * rev.i;
  const iE = -fwd.i + alphaR * rev.i;

  return {
    iC,
    iB,
    iE,
    vBeLimited: vBe,
    vBcLimited: vBc,
    limited: Math.abs(vBe - vBeRaw) > 1e-4 || Math.abs(vBc - vBcRaw) > 1e-4,
  };
}

/**
 * Stamps a PNP BJT (2N3906) using the complementary Ebers-Moll model.
 */
export function stampBjtPnp(
  mna: MnaSystem,
  nC: number,
  nB: number,
  nE: number,
  vEbRaw: number,
  vCbRaw: number,
  vEbPrev: number,
  vCbPrev: number,
  beta: number,
  useLimiting: boolean,
): BjtEval {
  const betaF = Math.max(5, beta);
  const betaR = 2;
  const alphaF = betaF / (betaF + 1);
  const alphaR = betaR / (betaR + 1);

  const vEb = useLimiting
    ? pnjlim(vEbRaw, vEbPrev, BJT_JUNCTION_PARAMS.nVt, BJT_JUNCTION_PARAMS.vCrit)
    : vEbRaw;
  const vCb = useLimiting
    ? pnjlim(vCbRaw, vCbPrev, BJT_JUNCTION_PARAMS.nVt, BJT_JUNCTION_PARAMS.vCrit)
    : vCbRaw;

  const fwd = evaluateShockley(vEb, BJT_JUNCTION_PARAMS);
  const rev = evaluateShockley(vCb, BJT_JUNCTION_PARAMS);

  const iF0 = fwd.i - fwd.g * vEb;
  const iR0 = rev.i - rev.g * vCb;

  // Emitter-Base diode fraction: (1 - alphaF) * I_F from E -> B
  mna.stampConductance(nE, nB, (1 - alphaF) * fwd.g);
  mna.stampCurrentSource(nE, nB, (1 - alphaF) * iF0);

  // Emitter-Collector forward transfer: alphaF * I_F from E -> C controlled by V_EB
  mna.stampVccs(nE, nC, nE, nB, alphaF * fwd.g);
  mna.stampCurrentSource(nE, nC, alphaF * iF0);

  // Collector-Base diode fraction: (1 - alphaR) * I_R from C -> B
  mna.stampConductance(nC, nB, (1 - alphaR) * rev.g);
  mna.stampCurrentSource(nC, nB, (1 - alphaR) * iR0);

  // Collector-Emitter reverse transfer: alphaR * I_R from C -> E controlled by V_CB
  mna.stampVccs(nC, nE, nC, nB, alphaR * rev.g);
  mna.stampCurrentSource(nC, nE, alphaR * iR0);

  mna.stampConductance(nC, nE, 1e-10);

  const iC = -(alphaF * fwd.i - rev.i);
  const iB = -((1 - alphaF) * fwd.i + (1 - alphaR) * rev.i);
  const iE = fwd.i - alphaR * rev.i;

  return {
    iC,
    iB,
    iE,
    vBeLimited: vEb,
    vBcLimited: vCb,
    limited: Math.abs(vEb - vEbRaw) > 1e-4 || Math.abs(vCb - vCbRaw) > 1e-4,
  };
}

/**
 * Stamps a smooth N-Channel MOSFET (2N7000) supporting cutoff, triode, and saturation.
 * Uses softplus overdrive so Newton-Raphson transitions smoothly across Vth.
 */
export function stampMosfetN(
  mna: MnaSystem,
  nG: number,
  nD: number,
  nS: number,
  vG: number,
  vD: number,
  vS: number,
  vThreshold = 2.0,
): { iD: number } {
  const reversed = vD < vS;
  const d = reversed ? nS : nD;
  const s = reversed ? nD : nS;
  const vDrain = reversed ? vS : vD;
  const vSource = reversed ? vD : vS;

  const vGs = vG - vSource;
  const vDs = Math.max(0, vDrain - vSource);

  const kp = 0.25; // A/V² (2N7000 realistic transconductance)
  const lambda = 0.01;
  const delta = 0.05; // Softplus smoothing width (V)

  const diff = vGs - vThreshold;
  const root = Math.sqrt(diff * diff + delta * delta);
  const vOv = 0.5 * (diff + root);
  const dVovDvgs = 0.5 * (1 + diff / root);

  let iD = 0;
  let gm = 0;
  let gds = 0;

  if (vDs < vOv) {
    // Triode (linear) region
    const iBase = kp * (vOv * vDs - 0.5 * vDs * vDs);
    const mod = 1 + lambda * vDs;
    iD = iBase * mod;
    gm = kp * vDs * mod * dVovDvgs;
    gds = kp * (vOv - vDs) * mod + iBase * lambda;
  } else {
    // Saturation region
    const iBase = 0.5 * kp * vOv * vOv;
    const mod = 1 + lambda * vDs;
    iD = iBase * mod;
    gm = kp * vOv * mod * dVovDvgs;
    gds = iBase * lambda;
  }

  const iEq = iD - gm * vGs - gds * vDs;

  mna.stampConductance(d, s, gds + 1e-10);
  mna.stampVccs(d, s, nG, s, gm);
  mna.stampCurrentSource(d, s, iEq);
  // High-impedance gate leakage for numerical stability
  mna.stampConductance(nG, s, 1e-11);

  return { iD: reversed ? -iD : iD };
}

export interface PsuEval {
  current: number;
  inCC: boolean;
}

/**
 * Stamps the Bench Power Supply with smooth C∞ Constant-Voltage (CV) / Constant-Current (CC) limiting.
 * Never oscillates between CV and CC modes and handles dead short circuits cleanly.
 */
export function stampBenchPsu(
  mna: MnaSystem,
  nPos: number,
  nNeg: number,
  vOut: number,
  vSet: number,
  iLimit: number,
): PsuEval {
  const rInt = 0.05; // 50 mΩ internal source impedance in CV mode
  const gCv = 1 / rInt;
  const gCc = 1e-5; // Tiny parallel slope in CC mode for numerical conditioning
  const eps = 0.002; // 2 mA transition softness

  const safeLimit = Math.max(0.005, iLimit);
  const iCv = (vSet - vOut) * gCv;
  const u = iCv - safeLimit;
  const s = Math.sqrt(u * u + eps * eps);

  // Smooth min(iCv, safeLimit)
  const iOut = 0.5 * (iCv + safeLimit - s) + gCc * (vSet - vOut);
  const gEff = 0.5 * (1 - u / s) * gCv + gCc;
  const iNorton = iOut + gEff * vOut;

  mna.stampConductance(nPos, nNeg, gEff);
  // Norton current flows from nNeg to nPos
  mna.stampCurrentSource(nNeg, nPos, iNorton);

  const inCC = iCv > safeLimit + 0.002 && iOut >= safeLimit * 0.96;
  return { current: iOut, inCC };
}

/**
 * Pure zero-alloc PSU current & CV/CC mode evaluation for post-solve telemetry.
 */
export function evaluateBenchPsu(vOut: number, vSet: number, iLimit: number): PsuEval {
  const gCv = 20; // 1 / 0.05 Ω
  const gCc = 1e-5;
  const eps = 0.002;
  const safeLimit = Math.max(0.005, iLimit);
  const iCv = (vSet - vOut) * gCv;
  const u = iCv - safeLimit;
  const s = Math.sqrt(u * u + eps * eps);
  const iOut = 0.5 * (iCv + safeLimit - s) + gCc * (vSet - vOut);
  const inCC = iCv > safeLimit + 0.002 && iOut >= safeLimit * 0.96;
  return { current: iOut, inCC };
}

/**
 * Pure zero-alloc Ebers-Moll BJT current evaluation for post-solve telemetry.
 */
export function evaluateBjtCurrents(
  vBeOrEb: number,
  vBcOrCb: number,
  beta: number,
  isPnp: boolean,
): { iC: number; iB: number } {
  const betaF = Math.max(5, beta);
  const alphaF = betaF / (betaF + 1);
  const alphaR = 2 / 3;
  const iF = evaluateShockley(vBeOrEb, BJT_JUNCTION_PARAMS).i;
  const iR = evaluateShockley(vBcOrCb, BJT_JUNCTION_PARAMS).i;
  const iC = alphaF * iF - iR;
  const iB = (1 - alphaF) * iF + (1 - alphaR) * iR;
  return isPnp ? { iC: -iC, iB: -iB } : { iC, iB };
}

/**
 * Pure zero-alloc N-MOSFET drain current evaluation for post-solve telemetry.
 */
export function evaluateMosfetNCurrent(
  vG: number,
  vD: number,
  vS: number,
  vThreshold = 2.0,
): number {
  const reversed = vD < vS;
  const vDrain = reversed ? vS : vD;
  const vSource = reversed ? vD : vS;
  const vGs = vG - vSource;
  const vDs = Math.max(0, vDrain - vSource);
  const kp = 0.25;
  const lambda = 0.01;
  const delta = 0.05;
  const diff = vGs - vThreshold;
  const vOv = 0.5 * (diff + Math.sqrt(diff * diff + delta * delta));
  const mod = 1 + lambda * vDs;
  const iD =
    vDs < vOv
      ? kp * (vOv * vDs - 0.5 * vDs * vDs) * mod
      : 0.5 * kp * vOv * vOv * mod;
  return reversed ? -iD : iD;
}
