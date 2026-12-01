// ============================================================================
// ProtoLab — Breadboard Electrical Connectivity Graph (Union-Find / DSU)
// Maps 830-pt and 400-pt breadboard strips, jumper wires, and component pins
// into canonical electrical nets and integer MNA node indices (Node 0 = GND).
// ============================================================================

import {
  BoardSize,
  CircuitData,
  ComponentInstance,
  HoleId,
  InstrumentConfig,
  ProbePlacement,
  RAIL_TRACKS,
  TERMINAL_ROWS,
} from '../types/circuit';
import {
  getBoardColumns,
  getBreadboardStripId,
  getComponentPinHoles,
  liftedContactId,
  getRailHolesCount,
  getStripHoles,
  makeRailHole,
  makeTerminalHole,
  ResolvedPin,
} from '../data/componentCatalog';

export interface ComponentPinNodes {
  component: ComponentInstance;
  resolvedPins: ResolvedPin[];
  /** Map from pin.id -> integer MNA node index (0 = GND) */
  pinToNode: Record<string, number>;
  /** Map from pin.id -> breadboard HoleId */
  pinToHole: Record<string, HoleId>;
}

export interface BreadboardTopology {
  boardSize: BoardSize;
  bridgeSplitRails: boolean;
  /** Number of MNA strip nodes INCLUDING Node 0 (GND). Indices: 0 .. nodeCount-1 */
  nodeCount: number;
  /** Map from metallic breadboard stripId -> integer MNA node index (0 = GND) */
  stripToNode: Map<string, number>;
  /** Reverse map from integer MNA node index -> stripIds belonging to that MNA node */
  nodeToStrips: string[][];
  /** Map from HoleId -> canonical DSU net label (merging strips + wires) */
  holeToNet: Record<HoleId, string>;
  /** Map from HoleId -> integer MNA node index */
  holeToNode: Map<HoleId, number>;
  /** All valid holes on this breadboard */
  allHoles: HoleId[];
  /** Strips that have at least one component pin, wire, or active PSU rail connection */
  activeStrips: Set<string>;
  /** Per-component resolved pins & node IDs */
  componentPins: Map<string, ComponentPinNodes>;
  /** Wire endpoints mapped to their MNA node indices */
  wireNodes: Array<{
    wireId: string;
    fromHole: HoleId;
    toHole: HoleId;
    fromNode: number;
    toNode: number;
  }>;
  /** Positive PSU rail MNA nodes when autoConnectRails is enabled */
  psuPosRailNodes: number[];
  /** Ground strip IDs (for diagnostics & net naming) */
  groundNode: number;
  /** DSU root -> list of all holes in that electrical net (strips + wires) */
  netToHoles: Map<string, HoleId[]>;
}

/**
 * Simple Disjoint Set Union (Union-Find) over string keys.
 */
class StringDSU {
  private parent = new Map<string, string>();
  private rank = new Map<string, number>();

  add(x: string): void {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
    }
  }

  find(x: string): string {
    let p = this.parent.get(x);
    if (p === undefined) {
      this.add(x);
      return x;
    }
    let root = x;
    while (p !== root) {
      root = p;
      p = this.parent.get(root)!;
    }
    // Path compression
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    const rankA = this.rank.get(ra) ?? 0;
    const rankB = this.rank.get(rb) ?? 0;
    if (rankA < rankB) {
      this.parent.set(ra, rb);
    } else if (rankA > rankB) {
      this.parent.set(rb, ra);
    } else {
      this.parent.set(rb, ra);
      this.rank.set(ra, rankA + 1);
    }
  }
}

/**
 * Enumerates all valid holes and metallic strips for a given breadboard size.
 */
export function enumerateBoardHoles(
  boardSize: BoardSize,
  bridgeSplitRails: boolean,
): { allHoles: HoleId[]; allStrips: string[]; stripToHoles: Map<string, HoleId[]> } {
  const maxCol = getBoardColumns(boardSize);
  const maxRail = getRailHolesCount(boardSize);
  const allHoles: HoleId[] = [];
  const stripToHoles = new Map<string, HoleId[]>();

  const registerHole = (hole: HoleId) => {
    allHoles.push(hole);
    const strip = getBreadboardStripId(hole, bridgeSplitRails);
    if (strip) {
      let arr = stripToHoles.get(strip);
      if (!arr) {
        arr = [];
        stripToHoles.set(strip, arr);
      }
      arr.push(hole);
    }
  };

  for (let col = 1; col <= maxCol; col++) {
    for (const row of TERMINAL_ROWS) {
      registerHole(makeTerminalHole(col, row));
    }
  }

  for (const track of RAIL_TRACKS) {
    for (let idx = 1; idx <= maxRail; idx++) {
      registerHole(makeRailHole(track, idx));
    }
  }

  return {
    allHoles,
    allStrips: Array.from(stripToHoles.keys()),
    stripToHoles,
  };
}

/**
 * Returns all holes electrically connected to `holeId` via breadboard strips and jumper wires.
 * Fast standalone helper implementing ISimulatorEngine.getConnectedHoles.
 */
export function computeConnectedHoles(holeId: HoleId, circuit: CircuitData): HoleId[] {
  const { boardSize, bridgeSplitRails, wires } = circuit;
  const startStrip = getBreadboardStripId(holeId, bridgeSplitRails);
  if (!startStrip) return [];

  const dsu = new StringDSU();
  dsu.add(startStrip);

  const wireStrips = new Set<string>();
  wireStrips.add(startStrip);

  for (const wire of wires) {
    const sA = getBreadboardStripId(wire.fromHole, bridgeSplitRails);
    const sB = getBreadboardStripId(wire.toHole, bridgeSplitRails);
    if (sA && sB) {
      dsu.add(sA);
      dsu.add(sB);
      dsu.union(sA, sB);
      wireStrips.add(sA);
      wireStrips.add(sB);
    }
  }

  const targetRoot = dsu.find(startStrip);
  const connectedHoles = new Set<HoleId>();

  for (const strip of wireStrips) {
    if (dsu.find(strip) === targetRoot) {
      // Expand strip into its holes
      const repHole = representativeHoleForStrip(strip);
      if (repHole) {
        for (const h of getStripHoles(repHole, boardSize, bridgeSplitRails)) {
          connectedHoles.add(h);
        }
      }
    }
  }

  return Array.from(connectedHoles);
}

function representativeHoleForStrip(stripId: string): HoleId | null {
  const termMatch = /^strip-c(\d+)-(top|bottom)$/.exec(stripId);
  if (termMatch) {
    const col = Number(termMatch[1]);
    const row = termMatch[2] === 'top' ? 'a' : 'f';
    return makeTerminalHole(col, row);
  }
  const railSplitMatch = /^strip-rail-(top-pos|top-neg|bot-pos|bot-neg)-(left|right)$/.exec(stripId);
  if (railSplitMatch) {
    const track = railSplitMatch[1] as (typeof RAIL_TRACKS)[number];
    const idx = railSplitMatch[2] === 'left' ? 1 : 26;
    return makeRailHole(track, idx);
  }
  const railFullMatch = /^strip-rail-(top-pos|top-neg|bot-pos|bot-neg)$/.exec(stripId);
  if (railFullMatch) {
    const track = railFullMatch[1] as (typeof RAIL_TRACKS)[number];
    return makeRailHole(track, 1);
  }
  return null;
}

/**
 * Builds the complete electrical connectivity graph and integer MNA node assignment.
 *
 * Design:
 * - Each metallic breadboard strip is an equipotential MNA node.
 * - Jumper wires connect two strips via a tiny wire resistance (5 mΩ) in MNA so we get
 *   exact per-wire currents (even in parallel wire loops) without singular matrices.
 * - Simultaneously, a DSU merges strips joined by wires to produce clean `holeToNet`
 *   labels and `netToHoles` connectivity maps for UI highlighting and diagnostics.
 * - Node 0 is always the canonical Ground (GND) reference.
 */
export function buildBreadboardTopology(
  circuit: CircuitData,
  instruments: InstrumentConfig,
  probes?: ProbePlacement,
): BreadboardTopology {
  const { boardSize, bridgeSplitRails, components, wires } = circuit;
  const { allHoles, stripToHoles } = enumerateBoardHoles(boardSize, bridgeSplitRails);

  const dsu = new StringDSU();
  for (const strip of stripToHoles.keys()) {
    dsu.add(strip);
  }

  const activeStrips = new Set<string>();

  // Collect power rail strips for autoConnectRails
  const negRailStrips: string[] = [];
  const posRailStrips: string[] = [];
  for (const strip of stripToHoles.keys()) {
    if (strip.startsWith('strip-rail-top-neg') || strip.startsWith('strip-rail-bot-neg')) {
      negRailStrips.push(strip);
    } else if (strip.startsWith('strip-rail-top-pos') || strip.startsWith('strip-rail-bot-pos')) {
      posRailStrips.push(strip);
    }
  }

  // Ground strip candidates (in priority order)
  const hardGroundStrips = new Set<string>();

  if (instruments.psu.autoConnectRails) {
    for (const s of negRailStrips) {
      hardGroundStrips.add(s);
      activeStrips.add(s);
    }
    for (const s of posRailStrips) {
      activeStrips.add(s);
    }
    // Union neg rails and pos rails in DSU so net highlighting reflects bench PSU rails
    for (let i = 1; i < negRailStrips.length; i++) {
      dsu.union(negRailStrips[0], negRailStrips[i]);
    }
    for (let i = 1; i < posRailStrips.length; i++) {
      dsu.union(posRailStrips[0], posRailStrips[i]);
    }
  }

  // Resolve all component pin holes
  const resolvedByComp = new Map<string, ResolvedPin[]>();
  const batteryNegStrips: string[] = [];
  const funcGenGndStrips: string[] = [];
  const icGndStrips: string[] = [];

  for (const comp of components) {
    const resolved = getComponentPinHoles(comp, boardSize).map(rp => {
      if (!comp.liftedPins?.includes(rp.pin.id)) return rp;
      const contact = liftedContactId(comp.id, rp.pin.id);
      stripToHoles.set(contact, [contact]);
      allHoles.push(contact);
      return { ...rp, holeId: contact };
    });
    resolvedByComp.set(comp.id, resolved);
    for (const rp of resolved) {
      const strip = stripToHoles.has(rp.holeId) ? rp.holeId : getBreadboardStripId(rp.holeId, bridgeSplitRails);
      if (!strip) continue;
      dsu.add(strip);
      activeStrips.add(strip);

      if (comp.type === 'power_rail_source' && rp.pin.id === '-') {
        hardGroundStrips.add(strip);
      } else if (comp.type === 'battery_9v' && rp.pin.id === '-') {
        batteryNegStrips.push(strip);
      } else if (comp.type === 'func_gen_source' && rp.pin.id === 'GND') {
        funcGenGndStrips.push(strip);
      } else if (
        (comp.type === 'ic_555' && rp.pin.id === '1') ||
        (comp.type === 'ic_lm358' && rp.pin.id === '4') ||
        (comp.type.startsWith('ic_74hc') && rp.pin.id === '7')
      ) {
        icGndStrips.push(strip);
      }
    }
  }

  // Register wires in DSU
  const validWires: Array<{ wireId: string; fromHole: HoleId; toHole: HoleId; sA: string; sB: string }> = [];
  for (const wire of wires) {
    const sA = getBreadboardStripId(wire.fromHole, bridgeSplitRails);
    const sB = getBreadboardStripId(wire.toHole, bridgeSplitRails);
    if (sA && sB) {
      dsu.add(sA);
      dsu.add(sB);
      dsu.union(sA, sB);
      activeStrips.add(sA);
      activeStrips.add(sB);
      validWires.push({ wireId: wire.id, fromHole: wire.fromHole, toHole: wire.toHole, sA, sB });
    }
  }

  // Register draggable power/signal/meter probe holes so their strips always receive MNA nodes
  const psuProbeNegStrips: string[] = [];
  const fgProbeGndStrips: string[] = [];
  if (probes) {
    const registerProbeHole = (h: HoleId | null | undefined): string | null => {
      if (!h) return null;
      const strip = getBreadboardStripId(h, bridgeSplitRails);
      if (strip) {
        dsu.add(strip);
        activeStrips.add(strip);
      }
      return strip;
    };

    registerProbeHole(probes.psu?.ch1Pos);
    const sCh1Neg = registerProbeHole(probes.psu?.ch1Neg);
    if (sCh1Neg) psuProbeNegStrips.push(sCh1Neg);
    registerProbeHole(probes.psu?.ch2Pos);
    registerProbeHole(probes.psu?.ch2Neg);

    registerProbeHole(probes.funcGen?.outHole);
    const sFgGnd = registerProbeHole(probes.funcGen?.gndHole);
    if (sFgGnd) fgProbeGndStrips.push(sFgGnd);

    registerProbeHole(probes.multimeter?.redHole);
    registerProbeHole(probes.multimeter?.blackHole);
    registerProbeHole(probes.multimeter2?.redHole);
    registerProbeHole(probes.multimeter2?.blackHole);
  }

  // Fallback ground reference when PSU autoConnectRails is off and no power_rail_source exists
  if (hardGroundStrips.size === 0) {
    if (psuProbeNegStrips.length > 0) {
      hardGroundStrips.add(psuProbeNegStrips[0]);
    } else if (batteryNegStrips.length > 0) {
      hardGroundStrips.add(batteryNegStrips[0]);
    } else if (funcGenGndStrips.length > 0) {
      hardGroundStrips.add(funcGenGndStrips[0]);
    } else if (fgProbeGndStrips.length > 0) {
      hardGroundStrips.add(fgProbeGndStrips[0]);
    } else if (icGndStrips.length > 0) {
      hardGroundStrips.add(icGndStrips[0]);
    } else if (negRailStrips.length > 0) {
      hardGroundStrips.add(negRailStrips[0]);
    }
  }

  // Assign integer MNA nodes ONLY to active strips (plus ground), keeping the MNA matrix tiny & fast!
  // All inactive/unused breadboard strips don't need matrix rows; they sit at 0V.
  const stripToNode = new Map<string, number>();
  const nodeToStrips: string[][] = [[]]; // index 0 = GND

  // All hard ground strips share MNA Node 0
  for (const gs of hardGroundStrips) {
    stripToNode.set(gs, 0);
    nodeToStrips[0].push(gs);
  }

  let nextNode = 1;
  for (const strip of activeStrips) {
    if (!stripToNode.has(strip)) {
      stripToNode.set(strip, nextNode);
      nodeToStrips.push([strip]);
      nextNode++;
    }
  }

  // Map component pins -> MNA nodes
  const componentPins = new Map<string, ComponentPinNodes>();
  for (const comp of components) {
    const resolvedPins = resolvedByComp.get(comp.id) ?? [];
    const pinToNode: Record<string, number> = {};
    const pinToHole: Record<string, HoleId> = {};
    for (const rp of resolvedPins) {
      pinToHole[rp.pin.id] = rp.holeId;
      const strip = stripToHoles.has(rp.holeId) ? rp.holeId : getBreadboardStripId(rp.holeId, bridgeSplitRails);
      pinToNode[rp.pin.id] = strip ? (stripToNode.get(strip) ?? 0) : 0;
    }
    componentPins.set(comp.id, { component: comp, resolvedPins, pinToNode, pinToHole });
  }

  // Map wires -> MNA nodes
  const wireNodes = validWires.map((w) => ({
    wireId: w.wireId,
    fromHole: w.fromHole,
    toHole: w.toHole,
    fromNode: stripToNode.get(w.sA) ?? 0,
    toNode: stripToNode.get(w.sB) ?? 0,
  }));

  // Map positive PSU rail strips -> unique MNA nodes
  const psuPosRailNodesSet = new Set<number>();
  if (instruments.psu.autoConnectRails) {
    for (const s of posRailStrips) {
      const n = stripToNode.get(s);
      if (n !== undefined) {
        psuPosRailNodesSet.add(n);
      }
    }
  }

  // Build DSU net names & holeToNet / holeToNode maps
  const groundRoots = new Set<string>();
  for (const gs of hardGroundStrips) {
    groundRoots.add(dsu.find(gs));
  }
  const posRoots = new Set<string>();
  if (instruments.psu.autoConnectRails) {
    for (const ps of posRailStrips) {
      posRoots.add(dsu.find(ps));
    }
  }

  const rootToNetName = new Map<string, string>();
  let netCounter = 1;
  const holeToNet: Record<HoleId, string> = {};
  const holeToNode = new Map<HoleId, number>();
  const netToHoles = new Map<string, HoleId[]>();

  for (const [strip, holes] of stripToHoles.entries()) {
    const root = dsu.find(strip);
    let netName = rootToNetName.get(root);
    if (!netName) {
      if (groundRoots.has(root)) {
        netName = 'GND';
      } else if (posRoots.has(root)) {
        netName = 'VCC';
      } else {
        netName = `N${netCounter++}`;
      }
      rootToNetName.set(root, netName);
    }

    const nodeIdx = stripToNode.get(strip) ?? -1;
    let bucket = netToHoles.get(netName);
    if (!bucket) {
      bucket = [];
      netToHoles.set(netName, bucket);
    }
    for (const h of holes) {
      holeToNet[h] = netName;
      holeToNode.set(h, nodeIdx);
      bucket.push(h);
    }
  }

  return {
    boardSize,
    bridgeSplitRails,
    nodeCount: nextNode,
    stripToNode,
    nodeToStrips,
    holeToNet,
    holeToNode,
    allHoles,
    activeStrips,
    componentPins,
    wireNodes,
    psuPosRailNodes: Array.from(psuPosRailNodesSet),
    groundNode: 0,
    netToHoles,
  };
}
