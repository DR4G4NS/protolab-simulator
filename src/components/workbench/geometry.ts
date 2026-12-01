import {
  BoardSize,
  ComponentInstance,
  ComponentType,
  HoleId,
  RailTrack,
  Rotation,
  TERMINAL_ROWS,
  TerminalRow,
  WireStyle,
  WireWaypoint,
} from '../../types/circuit';
import {
  COMPONENT_CATALOG,
  getBoardColumns,
  getComponentPinHoles,
  findLiftedContact,
  liftedContactId,
  getRailHolesCount,
  makeRailHole,
  makeTerminalHole,
  parseHoleId,
} from '../../data/componentCatalog';

// ============================================================================
// Breadboard SVG Geometry Constants (0.1" = 18 SVG px)
// ============================================================================

export const PITCH = 18;
export const BOARD_PAD_X = 52;
export const BOARD_PAD_Y = 20;

export const RAIL_TOP_POS_Y = 38;
export const RAIL_TOP_NEG_Y = 56;

export const TOP_ROWS_START_Y = 98; // row 'a'
export const TRENCH_GAP = 54; // 3 * PITCH between row 'e' (170) and row 'f' (224)
export const BOT_ROWS_START_Y = TOP_ROWS_START_Y + 4 * PITCH + TRENCH_GAP; // 224 = row 'f'

export const RAIL_BOT_POS_Y = BOT_ROWS_START_Y + 4 * PITCH + 42; // 338
export const RAIL_BOT_NEG_Y = RAIL_BOT_POS_Y + PITCH; // 356

export const BOARD_HEIGHT = RAIL_BOT_NEG_Y + 36; // 392

export interface Point2D {
  x: number;
  y: number;
}

export function getBoardWidth(boardSize: BoardSize): number {
  const cols = getBoardColumns(boardSize);
  return BOARD_PAD_X * 2 + (cols - 1) * PITCH;
}

export function getTerminalColX(col: number): number {
  return BOARD_PAD_X + (col - 1) * PITCH;
}

export function getTerminalRowY(row: TerminalRow): number {
  const idx = TERMINAL_ROWS.indexOf(row);
  if (idx < 5) {
    return TOP_ROWS_START_Y + idx * PITCH;
  }
  return BOT_ROWS_START_Y + (idx - 5) * PITCH;
}

export function getRailY(track: RailTrack): number {
  switch (track) {
    case 'top-pos':
      return RAIL_TOP_POS_Y;
    case 'top-neg':
      return RAIL_TOP_NEG_Y;
    case 'bot-pos':
      return RAIL_BOT_POS_Y;
    case 'bot-neg':
      return RAIL_BOT_NEG_Y;
  }
}

/**
 * Computes exact X coordinate for a power rail hole (1..50 on 830-pt, 1..25 on 400-pt).
 * Groups of 5 holes separated by 1-pitch spaces, with a center split gap on 830-pt boards.
 */
export function getRailHoleX(index: number, boardSize: BoardSize): number {
  const zeroIdx = index - 1;
  const group = Math.floor(zeroIdx / 5);
  const inGroup = zeroIdx % 5;

  if (boardSize === '830') {
    const splitExtra = group >= 5 ? 1 : 0;
    const colOffset = 1.5 + group * 6 + inGroup + splitExtra;
    return BOARD_PAD_X + colOffset * PITCH;
  }
  // 400-pt: 5 groups of 5 centered across 30 cols (0..29)
  const colOffset = 0.5 + group * 6 + inGroup;
  return BOARD_PAD_X + colOffset * PITCH;
}

export function getHolePosition(holeId: HoleId, boardSize: BoardSize): Point2D | null {
  const parsed = parseHoleId(holeId);
  if (!parsed) return null;
  if (parsed.kind === 'terminal') {
    const maxCol = getBoardColumns(boardSize);
    if (parsed.col < 1 || parsed.col > maxCol) return null;
    return {
      x: getTerminalColX(parsed.col),
      y: getTerminalRowY(parsed.row),
    };
  }
  const maxRail = getRailHolesCount(boardSize);
  if (parsed.index < 1 || parsed.index > maxRail) return null;
  return {
    x: getRailHoleX(parsed.index, boardSize),
    y: getRailY(parsed.track),
  };
}

/**
 * Enumerates all valid holes with coordinates for hit-testing or rendering.
 */
export interface HoleDescriptor {
  id: HoleId;
  x: number;
  y: number;
  kind: 'terminal' | 'rail';
  col?: number;
  row?: TerminalRow;
  track?: RailTrack;
  index?: number;
}

const holeCache = new Map<BoardSize, HoleDescriptor[]>();

export function getAllBoardHoles(boardSize: BoardSize): HoleDescriptor[] {
  const cached = holeCache.get(boardSize);
  if (cached) return cached;

  const holes: HoleDescriptor[] = [];
  const cols = getBoardColumns(boardSize);
  const railCount = getRailHolesCount(boardSize);
  const tracks: RailTrack[] = ['top-pos', 'top-neg', 'bot-pos', 'bot-neg'];

  for (const track of tracks) {
    const y = getRailY(track);
    for (let i = 1; i <= railCount; i++) {
      holes.push({
        id: makeRailHole(track, i),
        x: getRailHoleX(i, boardSize),
        y,
        kind: 'rail',
        track,
        index: i,
      });
    }
  }

  for (let c = 1; c <= cols; c++) {
    const x = getTerminalColX(c);
    for (const row of TERMINAL_ROWS) {
      holes.push({
        id: makeTerminalHole(c, row),
        x,
        y: getTerminalRowY(row),
        kind: 'terminal',
        col: c,
        row,
      });
    }
  }

  holeCache.set(boardSize, holes);
  return holes;
}

// For each horizontal row, precompute its nearest hole at each half-pitch
// midpoint interval. Exact midpoint ties use the original enumeration order.
const rowIndexes = new Map<BoardSize, {y: number; cells: number[]}[]>();
export function findNearestHole(x: number, y: number, boardSize: BoardSize, maxDist = 14): HoleDescriptor | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const holes = getAllBoardHoles(boardSize);
  let rows = rowIndexes.get(boardSize);
  if (!rows) {
    const groups = new Map<number, number[]>();
    holes.forEach((h, i) => {
      const group = groups.get(h.y) ?? [];
      group.push(i);
      groups.set(h.y, group);
    });
    rows = Array.from(groups, ([rowY, indices]) => {
      const cells: number[] = [];
      let index = 0;
      for (let px = 0; px <= getBoardWidth(boardSize); px++) {
        while (index + 1 < indices.length &&
          2 * px >= holes[indices[index]].x + holes[indices[index + 1]].x) index++;
        cells.push(indices[index]);
      }
      return {y: rowY, cells};
    });
    rowIndexes.set(boardSize, rows);
  }
  let distance = maxDist * maxDist;
  let best = -1;
  for (const row of rows) {
    const i = row.cells[Math.max(0, Math.min(row.cells.length - 1, Math.floor(x)))];
    const d = (holes[i].x - x) ** 2 + (row.y - y) ** 2;
    if (d < distance || (d === distance && i > best)) { best = i; distance = d; }
  }
  return holes[best] ?? null;
}

/**
 * Finds the nearest valid (col, row) anchor for placing or dragging a component,
 * centering the cursor over the component's footprint and locking trench-straddling parts to row 'e'.
 */
export function snapPointToComponentAnchor(
  x: number,
  y: number,
  boardSize: BoardSize,
  type: ComponentType,
  rotation: Rotation,
  span?: number,
): { col: number; row: TerminalRow } {
  const entry = COMPONENT_CATALOG[type];
  const maxCol = getBoardColumns(boardSize);
  const effectiveSpan = span ?? entry.defaultSpan;

  let maxDx = 0;
  let maxDy = 0;
  entry.pins.forEach((p, idx) => {
    const dx = effectiveSpan !== undefined && entry.pins.length === 2 && idx === 1 ? effectiveSpan : p.dx;
    if (dx > maxDx) maxDx = dx;
    if (p.dy > maxDy) maxDy = p.dy;
  });

  const rot = entry.allowedRotations.includes(rotation) ? rotation : entry.allowedRotations[0];
  const widthCols = rot === 0 || rot === 180 ? maxDx : maxDy;
  const heightRows = rot === 0 || rot === 180 ? maxDy : maxDx;

  const rawCol = Math.round((x - BOARD_PAD_X) / PITCH) + 1 - Math.floor(widthCols / 2);
  const col = Math.max(1, Math.min(maxCol - widthCols, rawCol));

  if (entry.straddlesTrench) {
    return { col, row: 'e' };
  }

  // Pick nearest terminal row to cursor, offset by half height
  let closestRowIdx = 0;
  let minRowDist = Infinity;
  for (let r = 0; r < TERMINAL_ROWS.length; r++) {
    const ry = getTerminalRowY(TERMINAL_ROWS[r]);
    const dist = Math.abs(ry - y);
    if (dist < minRowDist) {
      minRowDist = dist;
      closestRowIdx = r;
    }
  }

  const shiftedRowIdx = Math.max(
    0,
    Math.min(TERMINAL_ROWS.length - 1 - heightRows, closestRowIdx - Math.floor(heightRows / 2)),
  );
  return { col, row: TERMINAL_ROWS[shiftedRowIdx] };
}

/**
 * Returns resolved SVG coordinates for every pin of a component instance.
 */
export interface PinCoord {
  id: string;
  name: string;
  description?: string;
  holeId: HoleId;
  x: number;
  y: number;
}

export function getComponentPinCoords(
  instance: ComponentInstance,
  boardSize: BoardSize,
): PinCoord[] {
  const resolved = getComponentPinHoles(instance, boardSize);
  const coords: PinCoord[] = [];
  for (const rp of resolved) {
    const pos = getHolePosition(rp.holeId, boardSize);
    if (pos) {
      coords.push({
        id: rp.pin.id,
        name: rp.pin.name,
        description: rp.pin.description,
        holeId: rp.holeId,
        x: pos.x,
        y: pos.y,
      });
    }
  }
  return coords;
}

export function liftedLeadGeometry(pin: Point2D, center: Point2D) {
  const dx = center.x - pin.x, dy = center.y - pin.y;
  const length = Math.hypot(dx, dy) || 1;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const x = pin.x + (horizontal ? -Math.sign(dx || 1) * 8 : 9);
  const y = pin.y + (horizontal ? -9 : -Math.sign(dy || 1) * 8);
  const startX = pin.x + 6 * dx / length, startY = pin.y + 6 * dy / length;
  const path = `M ${startX},${startY} Q ${horizontal ? startX : x},${horizontal ? y : startY} ${x},${y}`;
  return { x, y, path };
}

export function getLiftedContacts(components: ComponentInstance[], boardSize: BoardSize) {
  const points = new Map<string, Point2D>();
  for (const comp of components) {
    if (!comp.liftedPins?.length) continue;
    const pins = getComponentPinCoords(comp, boardSize);
    const xs = pins.map(p => p.x), ys = pins.map(p => p.y);
    const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    for (const pin of pins) {
      if (comp.liftedPins.includes(pin.id)) {
        points.set(liftedContactId(comp.id, pin.id), liftedLeadGeometry(pin, center));
      }
    }
  }
  return points;
}

export function formatContactLabel(contact: string, components: ComponentInstance[]): string {
  const leg = findLiftedContact(components, contact);
  return leg ? `${leg.component.label} · pata ${leg.pinId}` : formatHoleLabel(contact);
}

/**
 * Computes effective intermediate points for orthogonal / rigid wire styles when no manual waypoints exist.
 */
export function getAutoWireWaypoints(
  start: Point2D,
  end: Point2D,
  waypoints?: WireWaypoint[],
  style: WireStyle = 'curved',
): WireWaypoint[] {
  if (waypoints && waypoints.length > 0) return waypoints;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (style === 'orthogonal') {
    if (Math.abs(dx) < 2 || Math.abs(dy) < 2) return [];
    const midX = Math.round((start.x + dx * 0.5) / 9) * 9;
    return [
      { x: midX, y: start.y },
      { x: midX, y: end.y },
    ];
  }
  if (style === 'rigid') {
    // Classic flat solid-core U-staple jumper with crisp right-angle shoulder
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return [];
    if (Math.abs(dy) < 4) {
      // Same row: slight crisp U-arch above or below
      const lift = start.y < 195 ? -10 : 10;
      return [
        { x: start.x, y: start.y + lift },
        { x: end.x, y: end.y + lift },
      ];
    }
    if (Math.abs(dx) < 4) {
      return [];
    }
    return [{ x: end.x, y: start.y }];
  }
  return [];
}

/**
 * Builds a clean SVG path for a jumper wire supporting all 4 styles:
 * 'curved', 'orthogonal', 'straight', and 'rigid' (solid-core U-staple).
 */
export function buildWirePath(
  start: Point2D,
  end: Point2D,
  waypoints?: WireWaypoint[],
  style: WireStyle = 'curved',
  cornerRadius = 11,
): string {
  const effectiveWps = getAutoWireWaypoints(start, end, waypoints, style);
  const pts: Point2D[] = [start, ...effectiveWps, end];

  if (pts.length === 2) {
    if (style === 'straight' || style === 'rigid' || style === 'orthogonal') {
      return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} L ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) {
      return `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
    }
    const ctrl = getTwoPointWireControl(start, end);
    return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  }

  const rBase = style === 'rigid' ? 3.5 : style === 'straight' ? 2 : cornerRadius;

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 0.5 || len2 < 0.5) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      continue;
    }

    const r = Math.min(rBase, len1 * 0.45, len2 * 0.45);
    const p1x = curr.x + (v1x / len1) * r;
    const p1y = curr.y + (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/**
 * Evaluates the exact quadratic bezier control point for a 2-point arched jumper wire
 * (matches buildWirePath identically so canvas current-flow particles follow the exact wire).
 */
export function getTwoPointWireControl(start: Point2D, end: Point2D): Point2D {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return { x: start.x, y: start.y };
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  const sag = Math.min(22, Math.max(5, dist * 0.1));
  const nx = -dy / dist;
  const ny = dx / dist;
  const dir = ny > 0 ? -1 : 1;
  return {
    x: midX + nx * sag * 0.35 * dir,
    y: midY + ny * sag * 0.65 * dir - Math.abs(dx / dist) * sag * 0.45,
  };
}

/**
 * Samples a wire's geometry into a fast polyline with cumulative arc-length table,
 * allowing O(1)/O(log N) 60fps particle animation on <canvas> with zero DOM calls.
 */
export interface SampledWireCurve {
  points: Point2D[];
  cumLen: Float32Array;
  totalLen: number;
}

export function sampleWireCurve(
  start: Point2D,
  end: Point2D,
  waypoints?: WireWaypoint[],
  style: WireStyle = 'curved',
): SampledWireCurve {
  const effectiveWps = getAutoWireWaypoints(start, end, waypoints, style);
  const pts: Point2D[] = [];
  if (effectiveWps.length === 0 && style === 'curved') {
    const ctrl = getTwoPointWireControl(start, end);
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      pts.push({
        x: omt * omt * start.x + 2 * omt * t * ctrl.x + t * t * end.x,
        y: omt * omt * start.y + 2 * omt * t * ctrl.y + t * t * end.y,
      });
    }
  } else {
    pts.push(start, ...effectiveWps, end);
  }

  const cumLen = new Float32Array(pts.length);
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cumLen[i] = total;
  }
  return { points: pts, cumLen, totalLen: total };
}

export function pointAlongCurve(curve: SampledWireCurve, dist: number): Point2D {
  const { points, cumLen, totalLen } = curve;
  if (points.length === 0) return { x: 0, y: 0 };
  if (dist <= 0 || totalLen <= 0.001) return points[0];
  if (dist >= totalLen) return points[points.length - 1];

  // Linear scan over small polyline (<= 17 pts) is faster than binary search
  for (let i = 1; i < points.length; i++) {
    if (cumLen[i] >= dist) {
      const segStart = cumLen[i - 1];
      const segLen = cumLen[i] - segStart;
      const f = segLen > 1e-5 ? (dist - segStart) / segLen : 0;
      const p0 = points[i - 1];
      const p1 = points[i];
      return {
        x: p0.x + (p1.x - p0.x) * f,
        y: p0.y + (p1.y - p0.y) * f,
      };
    }
  }
  return points[points.length - 1];
}

/**
 * Formats a HoleId into a crisp human-readable Spanish/hardware label, e.g. "c14-e" -> "E14", "rail-top-pos-5" -> "+SUP 5".
 */
export function formatHoleLabel(holeId: HoleId): string {
  const parsed = parseHoleId(holeId);
  if (!parsed) return holeId;
  if (parsed.kind === 'terminal') {
    return `${parsed.row}${parsed.col}`;
  }
  const side = parsed.side === 'top' ? 'SUP' : 'INF';
  const sign = parsed.polarity === 'pos' ? '+' : '−';
  return `Riel ${side} ${sign}${parsed.index}`;
}
