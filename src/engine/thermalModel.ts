// ============================================================================
// ProtoLab v3 — Real-Time Thermal ODE & Physical Failure / Explosion Engine
// Zero-allocation thermal & damage tracker for all 32 component types & wires:
// - Resistor overpower heating, thermal glow, charring & open-circuit burnout
// - Electrolytic capacitor reverse-polarity / overvoltage heating & EXPLOSION
// - Glass fuse I²t overcurrent trip & blow
// - LED / RGB / 7-Segment overcurrent thermal damage
// - IC (NE555, LM358, 74HCxx) reverse supply / overvoltage magic smoke burnout
// - BJT / MOSFET / Diode / Zener thermal overload burnout
// - Relay SPDT coil hysteresis & mechanical click events
// - DC Motor armature inertia & signed RPM integration
// - Wire short-circuit heating, electric arc sparks & melting
// ============================================================================

import {
  ComponentType,
  FailureMode,
  HoleId,
  ThermalEvent,
  ThermalEventKind,
} from '../types/circuit';

export const AMBIENT_TEMP_C = 25.0;

export interface ComponentThermalState {
  tempC: number;
  stress: number;
  failureMode: FailureMode;
  /** Fuse I²t thermal integral */
  fuseI2t: number;
  /** DC motor signed angular velocity in RPM */
  motorRpm: number;
  /** SPDT relay coil engagement state (with hysteresis) */
  relayEngaged: boolean;
}

export interface WireThermalState {
  tempC: number;
  stress: number;
  shorted: boolean;
  melted: boolean;
  sparkCooldown: number;
}

export class ThermalFailureEngine {
  private compStates = new Map<string, ComponentThermalState>();
  private wireStates = new Map<string, WireThermalState>();
  private eventSeq = 0;

  public reset(): void {
    this.compStates.clear();
    this.wireStates.clear();
    this.eventSeq = 0;
  }

  public repairComponent(componentId: string): boolean {
    const st = this.compStates.get(componentId);
    if (!st) return false;
    const wasDamaged = isFailurePermanent(st.failureMode);
    st.tempC = AMBIENT_TEMP_C;
    st.stress = 0;
    st.failureMode = 'none';
    st.fuseI2t = 0;
    return wasDamaged;
  }

  public repairAll(): boolean {
    let anyRepaired = false;
    for (const st of this.compStates.values()) {
      if (isFailurePermanent(st.failureMode) || st.tempC > 40) {
        anyRepaired = true;
      }
      st.tempC = AMBIENT_TEMP_C;
      st.stress = 0;
      st.failureMode = 'none';
      st.fuseI2t = 0;
    }
    for (const ws of this.wireStates.values()) {
      if (ws.melted || ws.shorted || ws.tempC > 40) {
        anyRepaired = true;
      }
      ws.tempC = AMBIENT_TEMP_C;
      ws.stress = 0;
      ws.shorted = false;
      ws.melted = false;
      ws.sparkCooldown = 0;
    }
    return anyRepaired;
  }

  public getOrCreateComp(id: string): ComponentThermalState {
    let st = this.compStates.get(id);
    if (!st) {
      st = {
        tempC: AMBIENT_TEMP_C,
        stress: 0,
        failureMode: 'none',
        fuseI2t: 0,
        motorRpm: 0,
        relayEngaged: false,
      };
      this.compStates.set(id, st);
    }
    return st;
  }

  public getComp(id: string): ComponentThermalState | undefined {
    return this.compStates.get(id);
  }

  public getOrCreateWire(id: string): WireThermalState {
    let ws = this.wireStates.get(id);
    if (!ws) {
      ws = {
        tempC: AMBIENT_TEMP_C,
        stress: 0,
        shorted: false,
        melted: false,
        sparkCooldown: 0,
      };
      this.wireStates.set(id, ws);
    }
    return ws;
  }

  public getWire(id: string): WireThermalState | undefined {
    return this.wireStates.get(id);
  }

  public isComponentOpenFailed(id: string): boolean {
    const st = this.compStates.get(id);
    return st !== undefined && isFailurePermanent(st.failureMode);
  }

  public isWireMelted(id: string): boolean {
    const ws = this.wireStates.get(id);
    return ws !== undefined && ws.melted;
  }

  public markComponentBurned(id: string): void {
    const st = this.getOrCreateComp(id);
    if (!isFailurePermanent(st.failureMode)) {
      st.failureMode = 'burned';
      st.tempC = Math.max(st.tempC, 210);
      st.stress = 1;
    }
  }

  public hasAnyDamagedParts(): boolean {
    for (const st of this.compStates.values()) {
      if (isFailurePermanent(st.failureMode)) return true;
    }
    for (const ws of this.wireStates.values()) {
      if (ws.melted) return true;
    }
    return false;
  }

  public hasActiveThermalDynamics(): boolean {
    for (const st of this.compStates.values()) {
      if (!isFailurePermanent(st.failureMode)) {
        if (st.failureMode === 'overheating' || st.fuseI2t > 0.001 || st.tempC > AMBIENT_TEMP_C + 1.5) {
          return true;
        }
      }
      if (Math.abs(st.motorRpm) > 1) return true;
    }
    for (const ws of this.wireStates.values()) {
      if (!ws.melted && (ws.shorted || ws.tempC > AMBIENT_TEMP_C + 1.5)) {
        return true;
      }
    }
    return false;
  }

  public prune(activeCompIds: Set<string>, activeWireIds: Set<string>): void {
    for (const id of this.compStates.keys()) {
      if (!activeCompIds.has(id)) this.compStates.delete(id);
    }
    for (const id of this.wireStates.keys()) {
      if (!activeWireIds.has(id)) this.wireStates.delete(id);
    }
  }

  /**
   * Advances thermal ODE, fuse I²t, relay switching, and motor RPM for a single component.
   * Returns true if the component's static electrical topology changed (e.g., burned/exploded/blown/relay switched).
   */
  public stepComponent(
    id: string,
    type: ComponentType,
    dt: number,
    simTime: number,
    voltage: number,
    current: number,
    power: number,
    params: {
      wattage: number;
      ratedVoltage: number;
      ratedCurrent: number;
      coilVoltage: number;
      maxLedChannelCurrent?: number;
      icSupplyVoltage?: number;
    },
    anchorHole: HoleId | undefined,
    eventsOut: ThermalEvent[],
  ): boolean {
    if (dt <= 0) return false;
    const st = this.getOrCreateComp(id);
    let topologyChanged = false;

    // Permanent failure cools slowly toward ambient while remaining open/damaged
    if (isFailurePermanent(st.failureMode)) {
      const coolAlpha = 1 - Math.exp(-dt / 4.5);
      st.tempC += (AMBIENT_TEMP_C + 15 - st.tempC) * coolAlpha;
      st.stress = 1;
      if (type === 'dc_motor') {
        st.motorRpm *= Math.exp(-dt / 0.25);
        if (Math.abs(st.motorRpm) < 0.5) st.motorRpm = 0;
      }
      return false;
    }

    const pushEvent = (kind: ThermalEventKind) => {
      eventsOut.push({
        id: `ev_${++this.eventSeq}`,
        kind,
        componentId: id,
        holeId: anchorHole,
        timestamp: simTime,
      });
    };

    switch (type) {
      case 'resistor': {
        const rating = Math.max(0.05, params.wattage);
        const ratio = power / rating;
        const targetTemp = AMBIENT_TEMP_C + Math.min(480, 65 * ratio);
        const tau = ratio > 4 ? 0.35 : ratio > 1 ? 0.9 : 2.2;
        const alpha = 1 - Math.exp(-dt / tau);
        st.tempC += (targetTemp - st.tempC) * alpha;
        st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 195);

        if ((ratio > 6 && st.tempC >= 165) || st.tempC >= 220) {
          st.failureMode = 'burned';
          st.stress = 1;
          pushEvent('burn');
          topologyChanged = true;
        } else if (st.tempC >= 95 || ratio > 1.05) {
          st.failureMode = 'overheating';
        } else {
          st.failureMode = 'none';
        }
        break;
      }

      case 'capacitor_electrolytic': {
        const ratedV = Math.max(2.5, params.ratedVoltage);
        const isReverse = voltage < -1.0;
        const isOverVolt = voltage > ratedV * 1.15;

        if (isReverse || isOverVolt) {
          const severity = isReverse
            ? Math.max(1.2, Math.abs(voltage) / 2.5)
            : Math.max(1.0, (voltage - ratedV) / Math.max(1.0, ratedV * 0.25));
          st.tempC = Math.min(300, st.tempC + 210 * severity * dt);
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 150);
          if (st.tempC >= 175) {
            st.failureMode = 'exploded';
            st.stress = 1;
            pushEvent('explosion');
            topologyChanged = true;
          } else {
            st.failureMode = 'overheating';
          }
        } else {
          const coolAlpha = 1 - Math.exp(-dt / 2.0);
          st.tempC += (AMBIENT_TEMP_C - st.tempC) * coolAlpha;
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 150);
          st.failureMode = st.tempC >= 70 ? 'overheating' : 'none';
        }
        break;
      }

      case 'fuse': {
        const ratedI = Math.max(0.01, params.ratedCurrent);
        const absI = Math.abs(current);
        const ratio = absI / ratedI;

        if (ratio > 1.15) {
          st.fuseI2t += (ratio * ratio - 1) * dt;
          st.tempC = Math.min(260, AMBIENT_TEMP_C + st.fuseI2t * 520);
          st.stress = clamp01(st.fuseI2t / 0.35);
          if (st.fuseI2t >= 0.35 || ratio >= 8) {
            st.failureMode = 'blown';
            st.tempC = 220;
            st.stress = 1;
            pushEvent('fuse_blow');
            topologyChanged = true;
          } else {
            st.failureMode = 'overheating';
          }
        } else {
          st.fuseI2t = Math.max(0, st.fuseI2t - dt * 0.5);
          const targetTemp = AMBIENT_TEMP_C + 25 * ratio * ratio;
          st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 1.0));
          st.stress = clamp01(st.fuseI2t / 0.35);
          st.failureMode = 'none';
        }
        break;
      }

      case 'led':
      case 'led_rgb':
      case 'seven_segment': {
        const iPeak = Math.max(0, params.maxLedChannelCurrent ?? current);
        if (type === 'led' && iPeak > 0.12) {
          st.tempC = 240;
          st.stress = 1;
          st.failureMode = iPeak > 0.3 ? 'exploded' : 'burned';
          pushEvent(iPeak > 0.3 ? 'explosion' : 'burn');
          topologyChanged = true;
        } else if (iPeak > 0.045) {
          st.tempC = Math.min(260, st.tempC + 1350 * (iPeak / 0.045) * dt);
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
          if (st.tempC >= 180) {
            st.failureMode = 'burned';
            st.stress = 1;
            pushEvent('burn');
            topologyChanged = true;
          } else {
            st.failureMode = 'overheating';
          }
        } else if (iPeak > 0.025) {
          const targetTemp = AMBIENT_TEMP_C + 115 * (iPeak / 0.03);
          st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 0.8));
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
          st.failureMode = 'overheating';
        } else {
          const targetTemp = AMBIENT_TEMP_C + 18 * (iPeak / 0.02);
          st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 1.5));
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
          st.failureMode = st.tempC >= 80 ? 'overheating' : 'none';
        }
        break;
      }

      case 'ic_555':
      case 'ic_lm358':
      case 'ic_74hc00':
      case 'ic_74hc08':
      case 'ic_74hc32':
      case 'ic_74hc04':
      case 'ic_74hc74':
      case 'ic_74hc86': {
        const vSup = params.icSupplyVoltage ?? 0;
        const maxV = type.startsWith('ic_74hc') ? 7.0 : 18.0;
        const isRev = vSup < -0.6;
        const isOverV = vSup > maxV;
        const isOverP = power > 0.65;

        if (isRev || isOverV || isOverP) {
          const rate = isRev ? 320 : isOverV ? 240 : 160;
          st.tempC = Math.min(280, st.tempC + rate * dt);
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
          if (st.tempC >= 180) {
            st.failureMode = 'burned';
            st.stress = 1;
            pushEvent('burn');
            topologyChanged = true;
          } else {
            st.failureMode = 'overheating';
          }
        } else {
          const targetTemp = AMBIENT_TEMP_C + Math.min(45, power * 90);
          st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 2.0));
          st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
          st.failureMode = st.tempC >= 85 ? 'overheating' : 'none';
        }
        break;
      }

      case 'bjt_npn':
      case 'bjt_pnp':
      case 'mosfet_n':
      case 'diode':
      case 'zener': {
        const maxP = type === 'mosfet_n' ? 0.8 : 0.5;
        const ratio = power / maxP;
        const targetTemp = AMBIENT_TEMP_C + Math.min(350, 95 * ratio);
        const tau = ratio > 3 ? 0.45 : 1.4;
        st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / tau));
        st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);

        if (st.tempC >= 180 || ratio > 7) {
          st.failureMode = 'burned';
          st.stress = 1;
          pushEvent('burn');
          topologyChanged = true;
        } else if (st.tempC >= 95 || ratio > 1.2) {
          st.failureMode = 'overheating';
        } else {
          st.failureMode = 'none';
        }
        break;
      }

      case 'relay_spdt': {
        const vCoilNom = Math.max(1.5, params.coilVoltage);
        const absV = Math.abs(voltage);
        const pullIn = 0.7 * vCoilNom;
        const dropOut = 0.55 * vCoilNom;

        let nextEngaged = st.relayEngaged;
        if (!st.relayEngaged && absV >= pullIn) {
          nextEngaged = true;
        } else if (st.relayEngaged && absV < dropOut) {
          nextEngaged = false;
        }

        if (nextEngaged !== st.relayEngaged) {
          st.relayEngaged = nextEngaged;
          pushEvent('relay_click');
          topologyChanged = true;
        }

        const ratio = power / Math.max(0.5, (vCoilNom * vCoilNom) / 70 * 2.2);
        const targetTemp = AMBIENT_TEMP_C + Math.min(240, 45 * ratio);
        st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 1.8));
        st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
        if (st.tempC >= 180) {
          st.failureMode = 'burned';
          st.relayEngaged = false;
          pushEvent('burn');
          topologyChanged = true;
        } else {
          st.failureMode = st.tempC >= 95 ? 'overheating' : 'none';
        }
        break;
      }

      case 'dc_motor': {
        const ratedV = Math.max(3, params.ratedVoltage);
        const targetRpm = Math.abs(voltage) < 0.35 ? 0 : (voltage / ratedV) * 3000;
        const tauMech = 0.22;
        st.motorRpm += (targetRpm - st.motorRpm) * (1 - Math.exp(-dt / tauMech));
        if (Math.abs(st.motorRpm) < 0.5 && targetRpm === 0) st.motorRpm = 0;

        const overV = Math.abs(voltage) > ratedV * 1.8;
        const targetTemp = AMBIENT_TEMP_C + Math.min(280, overV ? 220 : Math.abs(voltage / ratedV) * 28);
        const tauTh = overV ? 0.8 : 2.5;
        st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / tauTh));
        st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
        if (st.tempC >= 180) {
          st.failureMode = 'burned';
          st.stress = 1;
          pushEvent('burn');
          topologyChanged = true;
        } else {
          st.failureMode = st.tempC >= 95 ? 'overheating' : 'none';
        }
        break;
      }

      default: {
        // Other passives / controls / sources: mild proportional warming
        const targetTemp = AMBIENT_TEMP_C + Math.min(140, power * 45);
        st.tempC += (targetTemp - st.tempC) * (1 - Math.exp(-dt / 2.0));
        st.stress = clamp01((st.tempC - AMBIENT_TEMP_C) / 155);
        st.failureMode = st.tempC >= 95 ? 'overheating' : 'none';
        break;
      }
    }

    return topologyChanged;
  }

  /**
   * Advances wire thermal state, emits electric sparks on short circuits,
   * and melts wires under sustained extreme overcurrent (> 3.5 A).
   * Returns true if the wire melted (topology change).
   */
  public stepWire(
    wireId: string,
    fromHole: HoleId,
    current: number,
    maxCurrent: number,
    psuShortActive: boolean,
    dt: number,
    simTime: number,
    eventsOut: ThermalEvent[],
  ): boolean {
    if (dt <= 0) return false;
    const ws = this.getOrCreateWire(wireId);

    if (ws.melted) {
      ws.tempC += (AMBIENT_TEMP_C + 10 - ws.tempC) * (1 - Math.exp(-dt / 4.0));
      ws.shorted = false;
      ws.stress = 1;
      return false;
    }

    const absI = Math.abs(current);
    const iLimit = Math.max(0.5, maxCurrent);
    const ratio = absI / iLimit;
    const isShorted = absI > Math.max(1.5, iLimit) || (psuShortActive && absI > 0.42);
    ws.shorted = isShorted;

    const targetTemp = AMBIENT_TEMP_C + Math.min(360, 65 * ratio * ratio);
    const tau = ratio > 1.2 ? 0.55 : 2.0;
    ws.tempC += (targetTemp - ws.tempC) * (1 - Math.exp(-dt / tau));
    ws.stress = clamp01((ws.tempC - AMBIENT_TEMP_C) / 215);

    if (ws.sparkCooldown > 0) {
      ws.sparkCooldown = Math.max(0, ws.sparkCooldown - dt);
    }

    if (isShorted && ws.sparkCooldown <= 0) {
      ws.sparkCooldown = 0.28;
      eventsOut.push({
        id: `ev_${++this.eventSeq}`,
        kind: 'spark',
        wireId,
        holeId: fromHole,
        timestamp: simTime,
      });
    }

    if (absI > 3.5 && ws.tempC >= 235) {
      ws.melted = true;
      ws.shorted = false;
      ws.stress = 1;
      eventsOut.push({
        id: `ev_${++this.eventSeq}`,
        kind: 'spark',
        wireId,
        holeId: fromHole,
        timestamp: simTime,
      });
      return true;
    }

    return false;
  }
}

export function isFailurePermanent(mode: FailureMode): boolean {
  return mode === 'burned' || mode === 'exploded' || mode === 'blown';
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}
