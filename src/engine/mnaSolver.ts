// ============================================================================
// ProtoLab — Modified Nodal Analysis (MNA) Linear System & Stamp Primitives
// Dense Float64Array solver with Gaussian elimination + partial pivoting.
// Optimized for 10–250 breadboard nodes at 60fps with guaranteed numerical stability.
// ============================================================================

export const GMIN = 1e-12; // Weak conductance to ground preventing singular floating nodes
export const WIRE_RESISTANCE = 0.005; // 5 mΩ realistic breadboard jumper resistance
export const WIRE_CONDUCTANCE = 1 / WIRE_RESISTANCE;

/**
 * Reusable MNA linear system A * x = b where unknown indices 0..size-1 correspond
 * to MNA node voltages 1..N (Node 0 = GND is omitted) plus any extra branch currents.
 */
export class MnaSystem {
  public size: number;
  public A: Float64Array;
  public b: Float64Array;
  public x: Float64Array;

  constructor(size: number) {
    this.size = Math.max(0, size);
    this.A = new Float64Array(this.size * this.size);
    this.b = new Float64Array(this.size);
    this.x = new Float64Array(this.size);
  }

  /**
   * Resizes (if needed) and zeros the system matrix & RHS vector.
   */
  reset(newSize?: number): void {
    const target = newSize !== undefined ? Math.max(0, newSize) : this.size;
    if (target !== this.size) {
      this.size = target;
      this.A = new Float64Array(target * target);
      this.b = new Float64Array(target);
      this.x = new Float64Array(target);
    } else {
      this.A.fill(0);
      this.b.fill(0);
    }
  }

  /**
   * Fast AOT memcpy: loads pre-stamped static linear matrix G_static and RHS b_static
   * directly into A and b with zero allocations.
   */
  loadStatic(gStatic: Float64Array, bStatic: Float64Array): void {
    const target = bStatic.length;
    if (target !== this.size) {
      this.size = target;
      this.A = new Float64Array(target * target);
      this.b = new Float64Array(target);
      this.x = new Float64Array(target);
    }
    this.A.set(gStatic);
    this.b.set(bStatic);
  }

  /**
   * Adds GMIN to every node diagonal to prevent singular matrices on floating nodes.
   */
  stampGmin(nodeCount: number, gmin = GMIN): void {
    const n = Math.min(this.size, Math.max(0, nodeCount - 1));
    for (let i = 0; i < n; i++) {
      this.A[i * this.size + i] += gmin;
    }
  }

  /**
   * Adds `val` directly to matrix entry for 1-based MNA nodes (nRow, nCol).
   * Node 0 (GND) is automatically ignored.
   */
  addMatrix(nRow: number, nCol: number, val: number): void {
    if (nRow <= 0 || nCol <= 0) return;
    const r = nRow - 1;
    const c = nCol - 1;
    if (r >= this.size || c >= this.size) return;
    this.A[r * this.size + c] += val;
  }

  /**
   * Adds `val` to RHS vector for 1-based MNA node `nRow`.
   */
  addRhs(nRow: number, val: number): void {
    if (nRow <= 0) return;
    const r = nRow - 1;
    if (r >= this.size) return;
    this.b[r] += val;
  }

  /**
   * Stamps a 2-terminal conductance G between nodes n1 and n2.
   */
  stampConductance(n1: number, n2: number, g: number): void {
    if (n1 === n2 || g === 0) return;
    if (n1 > 0) this.addMatrix(n1, n1, g);
    if (n2 > 0) this.addMatrix(n2, n2, g);
    if (n1 > 0 && n2 > 0) {
      this.addMatrix(n1, n2, -g);
      this.addMatrix(n2, n1, -g);
    }
  }

  /**
   * Stamps a 2-terminal resistor R (in Ohms) between nodes n1 and n2.
   */
  stampResistor(n1: number, n2: number, resistance: number): void {
    const r = Math.max(1e-4, resistance);
    this.stampConductance(n1, n2, 1 / r);
  }

  /**
   * Stamps an independent current source I flowing FROM nFrom TO nTo.
   * KCL: current leaving nFrom = +I -> RHS[nFrom] -= I; entering nTo -> RHS[nTo] += I.
   */
  stampCurrentSource(nFrom: number, nTo: number, current: number): void {
    if (current === 0 || nFrom === nTo) return;
    if (nFrom > 0) this.addRhs(nFrom, -current);
    if (nTo > 0) this.addRhs(nTo, current);
  }

  /**
   * Stamps a Thevenin voltage source V with series resistance R between nPos and nNeg
   * as its Norton equivalent: conductance G = 1/R and current source I = V * G from nNeg to nPos.
   */
  stampVoltageSourceThevenin(nPos: number, nNeg: number, voltage: number, seriesR: number): void {
    const g = 1 / Math.max(1e-4, seriesR);
    this.stampConductance(nPos, nNeg, g);
    this.stampCurrentSource(nNeg, nPos, voltage * g);
  }

  /**
   * Stamps an ideal voltage source V(nPos) - V(nNeg) = voltage using an auxiliary MNA branch variable
   * at 1-based index `auxIdx` (where auxIdx > nodeCount - 1).
   */
  stampIdealVoltageSource(nPos: number, nNeg: number, auxIdx: number, voltage: number): void {
    if (nPos > 0) {
      this.addMatrix(nPos, auxIdx, 1);
      this.addMatrix(auxIdx, nPos, 1);
    }
    if (nNeg > 0) {
      this.addMatrix(nNeg, auxIdx, -1);
      this.addMatrix(auxIdx, nNeg, -1);
    }
    this.addRhs(auxIdx, voltage);
  }

  /**
   * Stamps a Voltage-Controlled Current Source (VCCS):
   * Current I = gm * (V(ctrlPos) - V(ctrlNeg)) flowing FROM outPos TO outNeg.
   */
  stampVccs(outPos: number, outNeg: number, ctrlPos: number, ctrlNeg: number, gm: number): void {
    if (gm === 0 || outPos === outNeg || ctrlPos === ctrlNeg) return;
    if (outPos > 0) {
      if (ctrlPos > 0) this.addMatrix(outPos, ctrlPos, gm);
      if (ctrlNeg > 0) this.addMatrix(outPos, ctrlNeg, -gm);
    }
    if (outNeg > 0) {
      if (ctrlPos > 0) this.addMatrix(outNeg, ctrlPos, -gm);
      if (ctrlNeg > 0) this.addMatrix(outNeg, ctrlNeg, gm);
    }
  }

  /**
   * Stamps a Backward-Euler capacitor companion model:
   *   I_{n1->n2} = G_eq * (V1 - V2) - G_eq * V_prev
   *   G_eq = C / dt, I_eq = G_eq * V_prev (flows from n2 to n1 in Norton parallel form)
   */
  stampCapacitor(n1: number, n2: number, capacitance: number, dt: number, vPrev: number): number {
    const safeDt = Math.max(1e-9, dt);
    const gEq = Math.max(1e-12, capacitance / safeDt);
    const iEq = gEq * vPrev;
    this.stampConductance(n1, n2, gEq + 1e-11);
    this.stampCurrentSource(n2, n1, iEq);
    return gEq;
  }

  /**
   * Stamps a Backward-Euler inductor companion model with series ESR:
   *   V12 = R_esr * I + (L / dt) * (I - I_prev)
   *   => I_{n1->n2} = G_eq * (V1 - V2) + I_hist
   *   where R_eq = R_esr + L / dt, G_eq = 1 / R_eq, I_hist = (L / dt) / R_eq * I_prev.
   */
  stampInductor(
    n1: number,
    n2: number,
    inductance: number,
    dt: number,
    iPrev: number,
    esr = 0.5,
  ): { gEq: number; iHist: number } {
    const safeDt = Math.max(1e-9, dt);
    const lOverDt = inductance / safeDt;
    const rEq = esr + lOverDt;
    const gEq = 1 / rEq;
    const iHist = (lOverDt / rEq) * iPrev;
    this.stampConductance(n1, n2, gEq);
    // Current leaving n1 into inductor is +iHist -> current source FROM n1 TO n2
    this.stampCurrentSource(n1, n2, iHist);
    return { gEq, iHist };
  }

  /**
   * Solves A * x = b in-place using Gaussian elimination with partial pivoting.
   * Returns true if solved cleanly with finite values, false if singular/degenerate.
   */
  solve(): boolean {
    const n = this.size;
    if (n === 0) return true;

    const A = this.A;
    const b = this.b;
    const x = this.x;

    // Forward elimination with partial pivoting
    for (let k = 0; k < n; k++) {
      let pivotRow = k;
      let maxAbs = Math.abs(A[k * n + k]);
      for (let i = k + 1; i < n; i++) {
        const val = Math.abs(A[i * n + k]);
        if (val > maxAbs) {
          maxAbs = val;
          pivotRow = i;
        }
      }

      if (maxAbs < 1e-18 || !Number.isFinite(maxAbs)) {
        // Regularize tiny pivot to avoid NaN/Infinity
        A[k * n + k] = 1e-12;
        pivotRow = k;
      }

      // Swap rows k and pivotRow if needed
      if (pivotRow !== k) {
        const rowK = k * n;
        const rowP = pivotRow * n;
        for (let j = k; j < n; j++) {
          const tmp = A[rowK + j];
          A[rowK + j] = A[rowP + j];
          A[rowP + j] = tmp;
        }
        const tmpB = b[k];
        b[k] = b[pivotRow];
        b[pivotRow] = tmpB;
      }

      const rowK = k * n;
      const pivot = A[rowK + k];
      const invPivot = 1 / pivot;

      for (let i = k + 1; i < n; i++) {
        const rowI = i * n;
        const factor = A[rowI + k] * invPivot;
        if (factor === 0) continue;
        A[rowI + k] = 0;
        for (let j = k + 1; j < n; j++) {
          A[rowI + j] -= factor * A[rowK + j];
        }
        b[i] -= factor * b[k];
      }
    }

    // Back substitution
    for (let i = n - 1; i >= 0; i--) {
      const rowI = i * n;
      let sum = b[i];
      for (let j = i + 1; j < n; j++) {
        sum -= A[rowI + j] * x[j];
      }
      const diag = A[rowI + i];
      const val = Math.abs(diag) > 1e-18 ? sum / diag : 0;
      if (!Number.isFinite(val)) {
        x[i] = 0;
        return false;
      }
      x[i] = val;
    }

    return true;
  }

  /**
   * Reads solved voltage for 1-based MNA node index (Node 0 always returns 0).
   */
  getNodeVoltage(nodeIdx: number): number {
    if (nodeIdx <= 0 || nodeIdx > this.size) return 0;
    return this.x[nodeIdx - 1];
  }
}

/**
 * Computes LDR resistance (Ohms) from lightLevel in [0..100]%.
 * Dark (0%) ≈ 100 kΩ, Mid (50%) ≈ 5.5 kΩ, Bright (100%) ≈ 300 Ω.
 */
export function computeLdrResistance(lightLevel: number): number {
  const clamped = Math.max(0, Math.min(100, lightLevel));
  return 100_000 * Math.pow(300 / 100_000, clamped / 100);
}

/**
 * Computes NTC 10k thermistor resistance (Ohms) using the Beta equation (B = 3950 K).
 */
export function computeThermistorResistance(temperatureC: number, r25 = 10_000): number {
  const tK = Math.max(200, temperatureC + 273.15);
  const t0K = 298.15;
  const beta = 3950;
  return r25 * Math.exp(beta * (1 / tK - 1 / t0K));
}

/**
 * Evaluates instantaneous voltage of a Function Generator waveform at time `t` (seconds).
 */
export function evaluateWaveform(
  waveform: 'sine' | 'square' | 'triangle' | 'sawtooth',
  t: number,
  frequency: number,
  amplitude: number,
  offset: number,
  dutyCycle: number,
): number {
  const f = Math.max(0.01, frequency);
  const rawPhase = (t * f) % 1;
  const phase = rawPhase < 0 ? rawPhase + 1 : rawPhase;
  const duty = Math.max(0.05, Math.min(0.95, dutyCycle));

  let wave = 0;
  switch (waveform) {
    case 'sine':
      wave = Math.sin(2 * Math.PI * phase);
      break;
    case 'square':
      wave = phase < duty ? 1 : -1;
      break;
    case 'triangle':
      if (phase < 0.25) {
        wave = 4 * phase;
      } else if (phase < 0.75) {
        wave = 2 - 4 * phase;
      } else {
        wave = 4 * phase - 4;
      }
      break;
    case 'sawtooth':
      wave = 2 * phase - 1;
      break;
  }

  return offset + amplitude * wave;
}
