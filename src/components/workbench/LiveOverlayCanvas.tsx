import React, { useEffect, useMemo, useRef } from 'react';
import {
  ActiveProbeTarget,
  BoardSize,
  ComponentInstance,
  HoleId,
  LedColor,
  Wire,
  WireStyle,
  WireWaypoint,
} from '../../types/circuit';
import { telemetryBus } from '../../store/telemetryBus';
import {
  BOARD_HEIGHT,
  Point2D,
  SampledWireCurve,
  getAllBoardHoles,
  getAutoWireWaypoints,
  getBoardWidth,
  getComponentPinCoords,
  getHolePosition,
  getTwoPointWireControl,
  pointAlongCurve,
  sampleWireCurve,
} from './geometry';
import { LED_PALETTES, temperatureToIronbow, voltageToHeatColor } from './svgs/colorCodes';
import { DraggableProbeTarget, METER_GRIP, getProbeBottomAnchor, getProbeMeta } from './ProbeOverlay';

export const OVERLAY_PAD = 64;

export interface DraggingWireState {
  wire: Wire;
  mode: 'from' | 'to' | 'waypoint';
  waypointIndex?: number;
}

export interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LiveInteractionRefs {
  hoveredHole: React.MutableRefObject<HoleId | null>;
  connectedHoles: React.MutableRefObject<HoleId[]>;
  cursorBoardPos: React.MutableRefObject<Point2D | null>;
  wireStartHole: React.MutableRefObject<HoleId | null>;
  wireWaypoints: React.MutableRefObject<WireWaypoint[]>;
  wireColor: React.MutableRefObject<string>;
  wireStyle: React.MutableRefObject<WireStyle>;
  draggingWire: React.MutableRefObject<DraggingWireState | null>;
  draggingProbe: React.MutableRefObject<DraggableProbeTarget | null>;
  activeProbeTarget: React.MutableRefObject<ActiveProbeTarget>;
  marqueeRect: React.MutableRefObject<MarqueeRect | null>;
  interactionVersion: React.MutableRefObject<number>;
}

export interface LiveOverlayCanvasProps {
  boardSize: BoardSize;
  components: ComponentInstance[];
  wires: Wire[];
  isRunning: boolean;
  showProbeLeads: boolean;
  showCurrentFlow: boolean;
  showVoltageMap: boolean;
  showThermalMap: boolean;
  theme: 'dark' | 'light';
  refs: LiveInteractionRefs;
  underCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  overCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
}

interface PrecomputedWire {
  wire: Wire;
  curve: SampledWireCurve;
  midX: number;
  midY: number;
}

interface PrecomputedComp {
  comp: ComponentInstance;
  cx: number;
  cy: number;
  angleRad: number;
  bodyLen: number;
  maxX: number;
  minY: number;
}

interface Particle {
  active: boolean;
  kind: 'smoke' | 'spark' | 'debris' | 'shockwave';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const MAX_PARTICLES = 220;

const SEVEN_SEG_POLYS: readonly [number, number][][] = [
  [[-11, -22], [11, -22], [8, -18], [-8, -18]],
  [[12, -21], [12, -2], [8, -5], [8, -17]],
  [[12, 2], [12, 21], [8, 17], [8, 5]],
  [[-11, 22], [11, 22], [8, 18], [-8, 18]],
  [[-12, 2], [-12, 21], [-8, 17], [-8, 5]],
  [[-12, -21], [-12, -2], [-8, -5], [-8, -17]],
  [[-10, 0], [-7, -2.3], [7, -2.3], [10, 0], [7, 2.3], [-7, 2.3]],
];

function drawPoly(ctx: CanvasRenderingContext2D, pts: readonly [number, number][]) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

function drawStyledWireCanvas(
  ctx: CanvasRenderingContext2D,
  start: Point2D,
  end: Point2D,
  waypoints: WireWaypoint[] | undefined,
  style: WireStyle,
) {
  const effectiveWps = getAutoWireWaypoints(start, end, waypoints, style);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  if (effectiveWps.length === 0 && style === 'curved') {
    const ctrl = getTwoPointWireControl(start, end);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y);
  } else {
    for (let i = 0; i < effectiveWps.length; i++) {
      ctx.lineTo(effectiveWps[i].x, effectiveWps[i].y);
    }
    ctx.lineTo(end.x, end.y);
  }
  ctx.stroke();
}

/**
 * 60fps imperative dual-canvas driver (underlay + overlay) subscribed directly to telemetryBus.
 * Renders: voltage heatmap, hover net highlights, current-flow particles, optical LED/RGB/7-seg
 * blooms, spinning DC motor rotor, relay contact armature, FLIR thermal camera halos + °C badges,
 * smoke/spark/explosion particle FX, authentic physical failure overlays, and live rubber-bands.
 * Zero React re-renders per simulation tick or pointer move!
 */
export const LiveOverlayStage: React.FC<
  LiveOverlayCanvasProps & { children: React.ReactNode }
> = ({
  boardSize,
  components,
  wires,
  isRunning,
  showProbeLeads,
  showCurrentFlow,
  showVoltageMap,
  showThermalMap,
  theme,
  refs,
  underCanvasRef,
  overCanvasRef,
  children,
}) => {
  const internalUnderRef = useRef<HTMLCanvasElement | null>(null);
  const internalOverRef = useRef<HTMLCanvasElement | null>(null);

  const setUnderEl = (el: HTMLCanvasElement | null) => {
    internalUnderRef.current = el;
    if (underCanvasRef) underCanvasRef.current = el;
  };
  const setOverEl = (el: HTMLCanvasElement | null) => {
    internalOverRef.current = el;
    if (overCanvasRef) overCanvasRef.current = el;
  };

  const boardW = getBoardWidth(boardSize);
  const cssW = boardW + OVERLAY_PAD * 2;
  const cssH = BOARD_HEIGHT + OVERLAY_PAD * 2;

  const holeMap = useMemo(() => {
    const map = new Map<HoleId, Point2D>();
    for (const h of getAllBoardHoles(boardSize)) {
      map.set(h.id, { x: h.x, y: h.y });
    }
    return map;
  }, [boardSize]);

  const precomputedWires = useMemo<PrecomputedWire[]>(() => {
    const out: PrecomputedWire[] = [];
    for (const w of wires) {
      const s = getHolePosition(w.fromHole, boardSize);
      const e = getHolePosition(w.toHole, boardSize);
      if (s && e) {
        const curve = sampleWireCurve(s, e, w.waypoints, w.style ?? 'curved');
        const mid = pointAlongCurve(curve, curve.totalLen * 0.5);
        out.push({ wire: w, curve, midX: mid.x, midY: mid.y });
      }
    }
    return out;
  }, [wires, boardSize]);

  const precomputedComps = useMemo<PrecomputedComp[]>(() => {
    const out: PrecomputedComp[] = [];
    for (const comp of components) {
      const pins = getComponentPinCoords(comp, boardSize);
      if (pins.length === 0) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pins) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      let angleRad = 0;
      let bodyLen = 28;
      if (pins.length >= 2) {
        const dx = pins[1].x - pins[0].x;
        const dy = pins[1].y - pins[0].y;
        angleRad = Math.atan2(dy, dx);
        bodyLen = Math.min(Math.max(Math.hypot(dx, dy) - 14, 24), 48);
      }
      out.push({ comp, cx, cy, angleRad, bodyLen, maxX, minY });
    }
    return out;
  }, [components, boardSize]);

  const propsRef = useRef({
    boardSize,
    boardW,
    isRunning,
    showCurrentFlow,
    showVoltageMap,
    showThermalMap,
    theme,
    holeMap,
    precomputedWires,
    precomputedComps,
  });

  useEffect(() => {
    propsRef.current = {
      boardSize,
      boardW,
      isRunning,
      showCurrentFlow,
      showVoltageMap,
      showThermalMap,
      theme,
      holeMap,
      precomputedWires,
      precomputedComps,
    };
  }, [
    boardSize,
    boardW,
    isRunning,
    showCurrentFlow,
    showVoltageMap,
    showThermalMap,
    theme,
    holeMap,
    precomputedWires,
    precomputedComps,
  ]);

  useEffect(() => {
    const dpr = Math.min(document.documentElement.dataset.platform === 'android' ? 1.5 : 2, window.devicePixelRatio || 1);
    const wPx = Math.round(cssW * dpr);
    const hPx = Math.round(cssH * dpr);
    for (const c of [internalUnderRef.current, internalOverRef.current]) {
      if (c) {
        c.width = wPx;
        c.height = hPx;
      }
    }
  }, [cssW, cssH]);

  // Unified 60fps imperative loop + zero-alloc particle pool
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastUnderSig = '';
    let lastOverTelVer = -1;
    let lastOverIntVer = -1;
    let needsForcePaint = true;
    let voltageMapRevision = 0;
    let lastVoltages: Record<string, number> | undefined;
    const heatCanvas = document.createElement('canvas');
    let heatRevision = -1;

    const wirePhase = new Map<string, number>();
    const motorAngle = new Map<string, number>();
    const seenEvents = new Set<string>();
    let smokeEmitTimer = 0;

    // Pre-allocated particle ring pool (zero GC in 60fps loop!)
    const pool: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: 'smoke',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 4,
      color: '#94A3B8',
    }));
    let poolCursor = 0;

    const spawnParticle = (
      kind: Particle['kind'],
      x: number,
      y: number,
      vx: number,
      vy: number,
      maxLife: number,
      size: number,
      color: string,
    ) => {
      const p = pool[poolCursor];
      poolCursor = (poolCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.life = 0;
      p.maxLife = maxLife;
      p.size = size;
      p.color = color;
    };

    const spawnExplosion = (x: number, y: number) => {
      spawnParticle('shockwave', x, y, 0, 0, 0.42, 34, '#FF5C1A');
      for (let i = 0; i < 22; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 45 + Math.random() * 115;
        spawnParticle(
          'spark',
          x,
          y,
          Math.cos(a) * spd,
          Math.sin(a) * spd - 15,
          0.32 + Math.random() * 0.35,
          2.4,
          i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FEF08A' : '#FF5C1A',
        );
      }
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 30 + Math.random() * 65;
        spawnParticle(
          'debris',
          x,
          y,
          Math.cos(a) * spd,
          Math.sin(a) * spd - 20,
          0.55 + Math.random() * 0.3,
          3.2,
          '#CBD5E1',
        );
      }
      for (let i = 0; i < 10; i++) {
        spawnParticle(
          'smoke',
          x + (Math.random() - 0.5) * 14,
          y + (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 18,
          -18 - Math.random() * 24,
          1.1 + Math.random() * 0.8,
          7 + Math.random() * 6,
          i % 2 === 0 ? '#52525B' : '#94A3B8',
        );
      }
    };

    const spawnSparks = (x: number, y: number, count = 8) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 35 + Math.random() * 85;
        spawnParticle(
          'spark',
          x + (Math.random() - 0.5) * 4,
          y + (Math.random() - 0.5) * 4,
          Math.cos(a) * spd,
          Math.sin(a) * spd,
          0.18 + Math.random() * 0.22,
          2,
          i % 2 === 0 ? '#E0F2FE' : '#FDE047',
        );
      }
    };

    const spawnSmokePuff = (x: number, y: number, dark = false) => {
      spawnParticle(
        'smoke',
        x + (Math.random() - 0.5) * 8,
        y - 4,
        (Math.random() - 0.5) * 10,
        -16 - Math.random() * 14,
        0.95 + Math.random() * 0.65,
        4.5 + Math.random() * 4.5,
        dark ? '#52525B' : '#A1A1AA',
      );
    };

    const wake = () => { if (!rafId) rafId = requestAnimationFrame(tick); };
    const unsub = telemetryBus.subscribe((snap) => {
      wake();
      const evs = snap.result.events;
      if (!evs || evs.length === 0) return;
      const { precomputedComps: pComps, precomputedWires: pWires, holeMap: hMap } = propsRef.current;

      for (let i = 0; i < evs.length; i++) {
        const ev = evs[i];
        if (seenEvents.has(ev.id)) continue;
        seenEvents.add(ev.id);
        if (seenEvents.size > 200) {
          const first = seenEvents.values().next().value;
          if (first) seenEvents.delete(first);
        }

        let ex: number | null = null;
        let ey: number | null = null;
        if (ev.componentId) {
          const found = pComps.find((c) => c.comp.id === ev.componentId);
          if (found) {
            ex = found.cx;
            ey = found.cy;
          }
        } else if (ev.wireId) {
          const found = pWires.find((w) => w.wire.id === ev.wireId);
          if (found) {
            ex = found.midX;
            ey = found.midY;
          }
        } else if (ev.holeId) {
          const pos = hMap.get(ev.holeId);
          if (pos) {
            ex = pos.x;
            ey = pos.y;
          }
        }
        if (ex === null || ey === null) continue;

        if (ev.kind === 'explosion') {
          spawnExplosion(ex, ey);
        } else if (ev.kind === 'spark') {
          spawnSparks(ex, ey, 10);
        } else if (ev.kind === 'burn' || ev.kind === 'fuse_blow') {
          spawnSparks(ex, ey, 9);
          spawnSmokePuff(ex, ey, true);
          spawnSmokePuff(ex, ey, false);
        }
      }
    });

    const paintUnder = (ctx: CanvasRenderingContext2D, dpr: number) => {
      const { showVoltageMap: vMap, holeMap: hMap, theme: curTheme } = propsRef.current;
      const result = telemetryBus.getResult();
      const hovered = refs.hoveredHole.current;
      const connected = refs.connectedHoles.current;
      const wireStart = refs.wireStartHole.current;
      const focusStroke = curTheme === 'dark' ? '#FFFFFF' : '#131313';
      const netStroke = curTheme === 'dark' ? '#E5E2E1' : '#333333';
      const netFill = curTheme === 'dark' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(19, 19, 19, 0.12)';
      const hoverFill = curTheme === 'dark' ? 'rgba(255, 255, 255, 0.28)' : 'rgba(19, 19, 19, 0.20)';

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.translate(OVERLAY_PAD, OVERLAY_PAD);

      // 1. Optional Voltage Heatmap overlay on powered holes
      if (vMap) {
        if (heatRevision !== voltageMapRevision) {
          const wPx = Math.round(cssW * dpr), hPx = Math.round(cssH * dpr);
          if (heatCanvas.width !== wPx) heatCanvas.width = wPx;
          if (heatCanvas.height !== hPx) heatCanvas.height = hPx;
          const heat = heatCanvas.getContext('2d')!;
          heat.setTransform(dpr, 0, 0, dpr, OVERLAY_PAD*dpr, OVERLAY_PAD*dpr);
          heat.clearRect(-OVERLAY_PAD, -OVERLAY_PAD, cssW, cssH);
          heat.globalAlpha = 0.36;
          const voltages = result.nodeVoltages;
          for (const [holeId,pos] of hMap) {
            const color = voltageToHeatColor(voltages[holeId] ?? 0);
            if (color === 'transparent') continue;
            heat.fillStyle = color;
            heat.beginPath();
            heat.arc(pos.x, pos.y, 6.8, 0, Math.PI * 2);
            heat.fill();
          }
          heatRevision = voltageMapRevision;
        }
        ctx.drawImage(heatCanvas, -OVERLAY_PAD, -OVERLAY_PAD, cssW, cssH);
      }

      // 2. Hovered strip & connected jumper net highlights (stands out sharply over resting sockets)
      if (connected.length > 0) {
        ctx.fillStyle = netFill;
        ctx.strokeStyle = netStroke;
        ctx.lineWidth = 1.25;
        for (let i = 0; i < connected.length; i++) {
          const hid = connected[i];
          if (hid === hovered || hid === wireStart) continue;
          const pos = hMap.get(hid);
          if (!pos) continue;
          ctx.beginPath();
          ctx.roundRect(pos.x - 6.2, pos.y - 6.2, 12.4, 12.4, 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 3. Directly hovered snapping pin ring (stark 1.6px #ffffff / #131313)
      if (hovered) {
        const pos = hMap.get(hovered);
        if (pos) {
          ctx.fillStyle = hoverFill;
          ctx.strokeStyle = focusStroke;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(pos.x - 6.8, pos.y - 6.8, 13.6, 13.6, 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 4. Wire-start anchor ring
      if (wireStart) {
        const pos = hMap.get(wireStart);
        if (pos) {
          ctx.fillStyle = hoverFill;
          ctx.strokeStyle = focusStroke;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(pos.x - 6.8, pos.y - 6.8, 13.6, 13.6, 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    const meterGrip = new Path2D(METER_GRIP);
    const paintOver = (ctx: CanvasRenderingContext2D, dpr: number, dtSec: number, nowMs: number) => {
      const {
        boardSize: bSize,
        boardW: bW,
        isRunning: running,
        showCurrentFlow: showFlow,
        showThermalMap: showThermal,
        precomputedWires: pWires,
        precomputedComps: pComps,
      } = propsRef.current;

      const result = telemetryBus.getResult();
      const wireCurrents = result.wireCurrents;
      const wireTelMap = result.wireTelemetry;
      const compTelemetry = result.componentTelemetry;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.translate(OVERLAY_PAD, OVERLAY_PAD);

      // Periodic smoke / spark emission for hot or shorted parts
      smokeEmitTimer += dtSec;
      const shouldEmitContinuous = running && smokeEmitTimer >= 0.12;
      if (shouldEmitContinuous) smokeEmitTimer = 0;

      // 1. Wires: Current-flow glowing particles + Thermal/Short/Melted overlays
      const draggingWireId = refs.draggingWire.current?.wire.id ?? null;
      for (let i = 0; i < pWires.length; i++) {
        const pw = pWires[i];
        if (pw.wire.id === draggingWireId) continue;
        const wTel = wireTelMap?.[pw.wire.id];
        const curr = wTel?.current ?? wireCurrents[pw.wire.id] ?? 0;
        const absI = Math.abs(curr);
        const wTemp = wTel?.temperatureC ?? 25;

        // Wire thermal glow (FLIR camera OR genuinely hot/shorted wire!)
        if ((showThermal && wTemp > 27) || wTemp > 65 || wTel?.shorted) {
          ctx.save();
          ctx.strokeStyle = showThermal ? temperatureToIronbow(wTemp) : '#FF5C1A';
          ctx.globalAlpha = showThermal ? 0.55 : Math.min(0.75, (wTemp - 55) / 110);
          ctx.lineWidth = showThermal ? 9.5 : 7.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const s = getHolePosition(pw.wire.fromHole, bSize);
          const e = getHolePosition(pw.wire.toHole, bSize);
          if (s && e) {
            drawStyledWireCanvas(ctx, s, e, pw.wire.waypoints, pw.wire.style ?? 'curved');
          }
          ctx.restore();
        }

        // Melted wire open-circuit scorch mark
        if (wTel?.melted) {
          ctx.save();
          ctx.fillStyle = '#18181B';
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pw.midX, pw.midY, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FEF2F2';
          ctx.font = '800 8px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✕', pw.midX, pw.midY + 0.3);
          ctx.restore();
        }

        // Continuous sparks on actively shorted wire
        if (shouldEmitContinuous && wTel?.shorted && !wTel.melted && Math.random() < 0.65) {
          spawnSparks(pw.midX, pw.midY, 4);
        }

        // Animated current-flow particles along wire
        if (running && showFlow && !wTel?.melted && absI > 1e-5 && pw.curve.totalLen >= 4) {
          const spacing = 24;
          const speedPxPerSec =
            14 + Math.min(1, Math.max(0.1, Math.log10(absI * 1e5 + 1) / 4.8)) * 58;
          const dir = curr >= 0 ? 1 : -1;
          let phase = (wirePhase.get(pw.wire.id) ?? 0) + dir * speedPxPerSec * dtSec;
          phase = ((phase % spacing) + spacing) % spacing;
          wirePhase.set(pw.wire.id, phase);

          for (let d = phase; d < pw.curve.totalLen; d += spacing) {
            const pt = pointAlongCurve(pw.curve, d);
            ctx.fillStyle = wTel?.shorted ? '#FCA5A5' : 'rgba(255, 244, 199, 0.85)';
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 1.45, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 2. 60fps Dynamic Component Optical, Mechanical, Thermal & Failure Effects
      for (let i = 0; i < pComps.length; i++) {
        const pc = pComps[i];
        const comp = pc.comp;
        const tel = compTelemetry[comp.id];
        const tempC = tel?.temperatureC ?? 25;
        const stress = tel?.thermalStress ?? 0;
        const failure = tel?.failureMode ?? (tel?.status === 'burned' ? 'burned' : 'none');
        const isBurned = failure === 'burned' || Boolean(comp.properties.burned);
        const isExploded = failure === 'exploded';
        const isBlown = failure === 'blown';

        // Continuous rising smoke from overheating / burned / exploded parts
        if (shouldEmitContinuous && (stress > 0.62 || failure === 'overheating' || isBurned || isExploded)) {
          if (Math.random() < (isBurned || isExploded ? 0.35 : 0.65)) {
            spawnSmokePuff(pc.cx, pc.cy, isBurned || isExploded);
          }
        }

        // Cherry-red incandescent thermal glow on overheating parts (even without FLIR mode!)
        if (!showThermal && tempC > 75 && !isExploded) {
          const glowAlpha = Math.min(0.68, (tempC - 75) / 135);
          ctx.save();
          const grad = ctx.createRadialGradient(pc.cx, pc.cy, 2, pc.cx, pc.cy, 22);
          grad.addColorStop(0, `rgba(255, 92, 26, ${glowAlpha})`);
          grad.addColorStop(0.55, `rgba(239, 68, 68, ${glowAlpha * 0.45})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pc.cx, pc.cy, 22, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (tel) {
          // LED 5mm
          if (comp.type === 'led') {
            if (isBurned || isExploded) {
              ctx.save();
              ctx.translate(pc.cx, pc.cy);
              ctx.fillStyle = 'rgba(18, 16, 15, 0.88)';
              ctx.beginPath();
              ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
              ctx.fill();
              // Shattered/scorched crack lines
              ctx.strokeStyle = '#71717A';
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              ctx.moveTo(-5, -4);
              ctx.lineTo(1, 0);
              ctx.lineTo(6, -3);
              ctx.moveTo(1, 0);
              ctx.lineTo(-2, 6);
              ctx.stroke();
              ctx.restore();
            }
          } else if (comp.type === 'seven_segment') {
            const segStates = tel.segmentStates;
            const segBright = tel.segmentBrightness;
            if ((segStates || segBright) && !isBurned) {
              const color = (comp.properties.color as LedColor | undefined) ?? 'red';
              const pal = LED_PALETTES[color] ?? LED_PALETTES.red;

              ctx.save();
              ctx.translate(pc.cx, pc.cy);
              ctx.transform(1, 0, -0.105, 1, 0, 0);
              for (let s = 0; s < 7; s++) {
                const op =
                  segBright?.[s] !== undefined
                    ? Math.max(0, Math.min(1, segBright[s]))
                    : segStates?.[s]
                      ? 1
                      : 0;
                if (op <= 0.05) continue;
                ctx.shadowColor = pal.glow;
                ctx.shadowBlur = 7 * op;
                ctx.fillStyle = pal.coreLit;
                ctx.globalAlpha = 0.55 + op * 0.45;
                drawPoly(ctx, SEVEN_SEG_POLYS[s]);
              }
              const dpOp =
                segBright?.[7] !== undefined
                  ? Math.max(0, Math.min(1, segBright[7]))
                  : segStates?.[7]
                    ? 1
                    : 0;
              if (dpOp > 0.05) {
                ctx.shadowColor = pal.glow;
                ctx.shadowBlur = 7 * dpOp;
                ctx.fillStyle = pal.coreLit;
                ctx.globalAlpha = 0.6 + dpOp * 0.4;
                ctx.beginPath();
                ctx.arc(19, 20, 2.6, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.restore();
            }
          } else if (comp.type === 'buzzer') {
            if (running && (tel.buzzerFreq ?? 0) > 0 && !isBurned) {
              const t1 = (nowMs % 900) / 900;
              const t2 = ((nowMs + 450) % 900) / 900;
              ctx.save();
              for (const [t, col] of [
                [t1, '#FF5C1A'],
                [t2, '#EAB308'],
              ] as const) {
                ctx.strokeStyle = col;
                ctx.globalAlpha = (1 - t) * 0.85;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.arc(pc.cx, pc.cy, 12 + t * 18, 0, Math.PI * 2);
                ctx.stroke();
              }
              ctx.restore();
            }
          } else if (comp.type === 'dc_motor') {
            // Smooth 60fps spinning DC motor turbine rotor!
            const rpm = tel.motorRpm ?? 0;
            const prevA = motorAngle.get(comp.id) ?? 0;
            const nextA = running && !isBurned ? prevA + (rpm / 60) * Math.PI * 2 * dtSec : prevA;
            motorAngle.set(comp.id, nextA);

            ctx.save();
            ctx.translate(pc.cx, pc.cy);
            // Motion blur ring at high speed
            if (Math.abs(rpm) > 120 && running) {
              ctx.strokeStyle = rpm > 0 ? 'rgba(16, 185, 129, 0.45)' : 'rgba(255, 92, 26, 0.45)';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.rotate(nextA);
            // 4 machined turbine blades
            ctx.fillStyle = Math.abs(rpm) > 20 ? '#F2EFE9' : '#A1A1AA';
            for (let b = 0; b < 4; b++) {
              ctx.rotate(Math.PI / 2);
              ctx.beginPath();
              ctx.roundRect(-2, -13.5, 4, 10, 1.8);
              ctx.fill();
            }
            // Center shaft cap
            ctx.fillStyle = '#FF5C1A';
            ctx.beginPath();
            ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Compact live RPM pill when spinning
            if (Math.abs(rpm) >= 10) {
              const txt = `${Math.round(Math.abs(rpm))} RPM ${rpm > 0 ? '↻' : '↺'}`;
              ctx.save();
              ctx.fillStyle = 'rgba(16, 17, 20, 0.9)';
              ctx.strokeStyle = '#10B981';
              ctx.lineWidth = 0.85;
              ctx.beginPath();
              ctx.roundRect(pc.cx - 28, pc.cy + 21, 56, 13, 6.5);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = '#A7F3D0';
              ctx.font = '700 7.2px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(txt, pc.cx, pc.cy + 27.6);
              ctx.restore();
            }
          } else if (comp.type === 'relay_spdt') {
            // Live relay switching armature & energized LED
            const engaged = Boolean(tel.relayEngaged);
            ctx.save();
            ctx.translate(pc.cx, pc.cy);
            // Active status LED on top-right of relay body
            ctx.fillStyle = engaged ? '#10B981' : '#3F3F46';
            ctx.beginPath();
            ctx.arc(24, -13, 2.8, 0, Math.PI * 2);
            ctx.fill();
            // Armature switching arm (COM -> NO when engaged, COM -> NC when resting)
            ctx.strokeStyle = engaged ? '#FEF08A' : '#DBEAFE';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(4, 10);
            ctx.lineTo(24, engaged ? 16 : 4);
            ctx.stroke();
            ctx.restore();
          } else if (comp.type === 'fuse') {
            if (isBlown || isBurned) {
              // Soot cloud inside glass + visibly broken tungsten filament!
              ctx.save();
              ctx.translate(pc.cx, pc.cy);
              ctx.rotate(pc.angleRad);
              ctx.fillStyle = 'rgba(15, 15, 18, 0.75)';
              ctx.beginPath();
              ctx.ellipse(0, 0, 7.5, 4.8, 0, 0, Math.PI * 2);
              ctx.fill();
              // Snap gap obscuring intact SVG wire
              ctx.fillStyle = '#18181B';
              ctx.fillRect(-3.5, -2.5, 7, 5);
              // Curled broken filament tips
              ctx.strokeStyle = '#F97316';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(-6, 0);
              ctx.lineTo(-3.5, -2);
              ctx.moveTo(6, 0);
              ctx.lineTo(3.5, 2.2);
              ctx.stroke();
              ctx.restore();
            }
          } else if (comp.type === 'capacitor_electrolytic') {
            if (isExploded) {
              // Burst peeled metallic aluminum vent petals + charred blast crater!
              ctx.save();
              ctx.translate(pc.cx, pc.cy);
              ctx.fillStyle = 'rgba(12, 10, 9, 0.88)';
              ctx.beginPath();
              ctx.arc(0, 0, 14.5, 0, Math.PI * 2);
              ctx.fill();
              // 4 peeled silver aluminum vent flaps folded outward
              ctx.fillStyle = '#CBD5E1';
              ctx.strokeStyle = '#475569';
              ctx.lineWidth = 0.8;
              for (let p = 0; p < 4; p++) {
                ctx.rotate(Math.PI / 2);
                ctx.beginPath();
                ctx.moveTo(2, 2);
                ctx.lineTo(12, 5);
                ctx.lineTo(5, 12);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
              }
              // Dark blown core crater
              ctx.fillStyle = '#09090B';
              ctx.beginPath();
              ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            } else {
              const charge = tel.chargeRatio ?? 0;
              if (Math.abs(charge) > 0.05) {
                ctx.save();
                ctx.strokeStyle = charge < 0 ? '#EF4444' : '#22D3EE';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.arc(
                  pc.cx,
                  pc.cy,
                  14.5,
                  -Math.PI / 2,
                  -Math.PI / 2 + Math.min(1, Math.abs(charge)) * Math.PI * 2,
                );
                ctx.stroke();
                ctx.restore();
              }
            }
          } else if (comp.type === 'power_rail_source') {
            if (Math.abs(tel.voltageDrop) > 0.05) {
              ctx.save();
              ctx.translate(pc.cx, pc.cy);
              ctx.rotate(pc.angleRad);
              ctx.fillStyle = '#10B981';
              ctx.beginPath();
              ctx.arc(0, -5.5, 2.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }

          // Charred scorch overlay on burned resistors, ICs, diodes, transistors
          if (
            isBurned &&
            comp.type !== 'led' &&
            comp.type !== 'fuse' &&
            comp.type !== 'capacitor_electrolytic'
          ) {
            ctx.save();
            ctx.translate(pc.cx, pc.cy);
            ctx.rotate(pc.angleRad);
            ctx.fillStyle = 'rgba(18, 16, 15, 0.78)';
            ctx.beginPath();
            ctx.ellipse(0, 0, Math.min(20, pc.bodyLen * 0.48), 8, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Damage / warning corner indicator badge
          if (isExploded || isBurned || isBlown || tel.status === 'short' || tel.status === 'warning') {
            const isCritical = isExploded || isBurned || isBlown || tel.status === 'short';
            const bx = pc.cx + 11;
            const by = pc.cy - 13;
            ctx.save();
            ctx.fillStyle = isCritical ? '#EF4444' : '#EAB308';
            ctx.strokeStyle = '#101114';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = isCritical ? '#FFFFFF' : '#101114';
            ctx.font = '800 8.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(isExploded ? '✦' : isBlown || isBurned ? '✕' : '!', bx, by + 0.3);
            ctx.restore();
          }
        }

        // 3. FLIR Thermal Camera Overlay (Ironbow halo + crisp °C badge on components)
        if (showThermal) {
          const heatColor = temperatureToIronbow(tempC);
          const radius = 20 + Math.min(24, Math.max(0, (tempC - 25) * 0.16));
          ctx.save();
          const grad = ctx.createRadialGradient(pc.cx, pc.cy, 2, pc.cx, pc.cy, radius);
          grad.addColorStop(0, heatColor);
          grad.addColorStop(0.55, heatColor);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = tempC > 35 ? 0.62 : 0.32;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(pc.cx, pc.cy, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Live °C tag
          const tLabel = `${Math.round(tempC)}°C`;
          ctx.save();
          ctx.fillStyle = 'rgba(10, 11, 14, 0.92)';
          ctx.strokeStyle = heatColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(pc.cx - 18, pc.cy - 22, 36, 13, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = tempC > 95 ? '#FEF08A' : '#F2EFE9';
          ctx.font = '700 7.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tLabel, pc.cx, pc.cy - 15.2);
          ctx.restore();
        }
      }

      // 4. Update & Paint 60fps Particle Pool (Shockwaves, Smoke, Sparks, Debris)
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.life += dtSec;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        const t = p.life / p.maxLife;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;

        if (p.kind === 'shockwave') {
          ctx.save();
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = (1 - t) * 0.85;
          ctx.lineWidth = 3.5 * (1 - t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4 + t * p.size, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (p.kind === 'smoke') {
          p.vx *= 0.96;
          ctx.save();
          ctx.fillStyle = p.color;
          ctx.globalAlpha = (1 - t) * 0.45;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.7 + t * 1.35), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'spark') {
          p.vy += 140 * dtSec;
          ctx.save();
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = 1 - t;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
          ctx.restore();
        } else {
          p.vy += 170 * dtSec;
          ctx.save();
          ctx.fillStyle = p.color;
          ctx.globalAlpha = 1 - t;
          ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size * 0.7);
          ctx.restore();
        }
      }

      // 5. Draft Wire Rubber-Band (Wire mode OR Shift+Drag Quick Bridge)
      const wireStart = refs.wireStartHole.current;
      const cursorPos = refs.cursorBoardPos.current;
      if (wireStart && cursorPos) {
        const startPt = getHolePosition(wireStart, bSize);
        if (startPt) {
          const wps = refs.wireWaypoints.current;
          ctx.save();
          ctx.strokeStyle = refs.wireColor.current;
          ctx.lineWidth = 3.8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.setLineDash([6, 4]);
          ctx.globalAlpha = 0.92;
          drawStyledWireCanvas(ctx, startPt, cursorPos, wps, refs.wireStyle.current);
          ctx.setLineDash([]);

          ctx.fillStyle = '#FF5C1A';
          ctx.strokeStyle = '#FEF3C7';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(startPt.x, startPt.y, 4.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#EAB308';
          ctx.strokeStyle = '#101114';
          for (const wp of wps) {
            ctx.beginPath();
            ctx.arc(wp.x, wp.y, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 6. Live Dragging Existing Wire Endpoint or Waypoint Rubber-Band
      const dragWire = refs.draggingWire.current;
      if (dragWire && cursorPos) {
        const origStart = getHolePosition(dragWire.wire.fromHole, bSize);
        const origEnd = getHolePosition(dragWire.wire.toHole, bSize);
        if (origStart && origEnd) {
          const hoveredPos = refs.hoveredHole.current
            ? getHolePosition(refs.hoveredHole.current, bSize)
            : null;
          const snappedEnd = hoveredPos ?? cursorPos;
          const startPt = dragWire.mode === 'from' ? snappedEnd : origStart;
          const endPt = dragWire.mode === 'to' ? snappedEnd : origEnd;
          let wps = dragWire.wire.waypoints;
          if (dragWire.mode === 'waypoint' && dragWire.waypointIndex !== undefined && wps) {
            wps = wps.map((wp, idx) =>
              idx === dragWire.waypointIndex
                ? { x: Math.round(cursorPos.x / 9) * 9, y: Math.round(cursorPos.y / 9) * 9 }
                : wp,
            );
          }

          ctx.save();
          ctx.strokeStyle = '#0B0C0E';
          ctx.lineWidth = 5.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          drawStyledWireCanvas(ctx, startPt, endPt, wps, dragWire.wire.style ?? 'curved');

          ctx.strokeStyle = dragWire.wire.color;
          ctx.lineWidth = 3.8;
          drawStyledWireCanvas(ctx, startPt, endPt, wps, dragWire.wire.style ?? 'curved');

          // Highlight active grabbed endpoint with Signal Orange snap ring
          const grabPt =
            dragWire.mode === 'from'
              ? startPt
              : dragWire.mode === 'to'
                ? endPt
                : cursorPos;
          ctx.fillStyle = hoveredPos ? 'rgba(16, 185, 129, 0.3)' : 'rgba(255, 92, 26, 0.3)';
          ctx.strokeStyle = hoveredPos ? '#10B981' : '#FF5C1A';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(grabPt.x, grabPt.y, 7.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Dragging / Placing Probe OR Voltage Flag Cursor Preview
      const activeTarget = refs.draggingProbe.current ?? refs.activeProbeTarget.current;
      if (activeTarget && cursorPos) {
        if (activeTarget === 'vflag') {
          ctx.save();
          ctx.strokeStyle = '#EAB308';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cursorPos.x, cursorPos.y);
          ctx.lineTo(cursorPos.x, cursorPos.y - 16);
          ctx.stroke();
          ctx.fillStyle = 'rgba(16, 17, 20, 0.92)';
          ctx.beginPath();
          ctx.roundRect(cursorPos.x - 24, cursorPos.y - 31, 48, 15, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FEF08A';
          ctx.font = '700 7.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('FLAG V', cursorPos.x, cursorPos.y - 23.2);
          ctx.restore();
        } else {
          const meta = getProbeMeta(activeTarget);
          const anchor = getProbeBottomAnchor(meta, bW);
          ctx.save();
          if (showProbeLeads) {
            ctx.strokeStyle = meta.accent;
            ctx.globalAlpha = 0.7;
            ctx.lineWidth = 2;
            ctx.beginPath();
            if (activeTarget.startsWith('dmm')) {
              const x = cursorPos.x + 9.5, y = cursorPos.y - 19 * Math.sqrt(3) / 2;
              ctx.moveTo(x, y);
              ctx.bezierCurveTo(x + 22.5, y - 39, anchor.x, anchor.y - 36, anchor.x, anchor.y);
            } else {
              ctx.moveTo(cursorPos.x, cursorPos.y);
              ctx.bezierCurveTo(cursorPos.x + (anchor.x - cursorPos.x) * 0.4, cursorPos.y + 6,
                anchor.x, anchor.y - 36, anchor.x, anchor.y);
            }
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          if (activeTarget.startsWith('dmm')) {
            ctx.translate(cursorPos.x, cursorPos.y);
            ctx.rotate(-Math.PI / 3);
            ctx.fillStyle = '#dce5e8';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(8, -1.3);
            ctx.lineTo(8, 1.3);
            ctx.fill();
            ctx.fillStyle = meta.color;
            ctx.strokeStyle = meta.accent;
            ctx.lineWidth = 0.85;
            ctx.fill(meterGrip);
            ctx.stroke(meterGrip);
            ctx.fillStyle = meta.accent;
            ctx.fillRect(7.5, -3.8, 1.2, 7.6);
          } else {
            ctx.fillStyle = '#182027';
            ctx.strokeStyle = meta.accent;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(cursorPos.x, cursorPos.y, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = meta.accent;
            ctx.beginPath();
            ctx.arc(cursorPos.x, cursorPos.y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 8. Box Marquee Multi-Selection Rectangle (crisp 1px monochrome dashed)
      const marq = refs.marqueeRect.current;
      if (marq) {
        const rx = Math.min(marq.x1, marq.x2);
        const ry = Math.min(marq.y1, marq.y2);
        const rw = Math.abs(marq.x2 - marq.x1);
        const rh = Math.abs(marq.y2 - marq.y1);
        const isDark = propsRef.current.theme === 'dark';
        ctx.save();
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(19, 19, 19, 0.08)';
        ctx.strokeStyle = isDark ? '#FFFFFF' : '#131313';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      rafId = 0;
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const dpr = Math.min(document.documentElement.dataset.platform === 'android' ? 1.5 : 2, window.devicePixelRatio || 1);
      const snap = telemetryBus.getSnapshot();
      const intVer = refs.interactionVersion.current;
      const {
        isRunning: running,
        showCurrentFlow: showFlow,
        showVoltageMap: vMap,
        precomputedWires: pWires,
        precomputedComps: pComps,
      } = propsRef.current;

      if (vMap && lastVoltages !== snap.result.nodeVoltages) {
        lastVoltages = snap.result.nodeVoltages;
        voltageMapRevision++;
      }
      const underSig = `${propsRef.current.theme}|${refs.hoveredHole.current ?? ''}|${refs.wireStartHole.current ?? ''}|${vMap ? voltageMapRevision : 0}|${intVer}`;
      if (needsForcePaint || underSig !== lastUnderSig) {
        const uCtx = internalUnderRef.current?.getContext('2d');
        if (uCtx) paintUnder(uCtx, dpr);
        lastUnderSig = underSig;
      }

      // Check if any continuous animation is active
      let hasActiveParticles = false;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (pool[i].active) {
          hasActiveParticles = true;
          break;
        }
      }

      let hasContinuousAnim = hasActiveParticles;
      if (!hasContinuousAnim && running) {
        if (showFlow) {
          const wc = snap.result.wireCurrents;
          for (let i = 0; i < pWires.length; i++) {
            if (Math.abs(wc[pWires[i].wire.id] ?? 0) > 1e-5) {
              hasContinuousAnim = true;
              break;
            }
          }
        }
        if (!hasContinuousAnim) {
          const ct = snap.result.componentTelemetry;
          for (let i = 0; i < pComps.length; i++) {
            const t = ct[pComps[i].comp.id];
            if (!t) continue;
            if (
              (pComps[i].comp.type === 'buzzer' && (t.buzzerFreq ?? 0) > 0) ||
              (pComps[i].comp.type === 'dc_motor' && Math.abs(t.motorRpm ?? 0) > 1) ||
              (t.thermalStress ?? 0) > 0.6 ||
              t.failureMode === 'burned' ||
              t.failureMode === 'exploded'
            ) {
              hasContinuousAnim = true;
              break;
            }
          }
        }
      }

      if (needsForcePaint || hasContinuousAnim || snap.version !== lastOverTelVer || intVer !== lastOverIntVer) {
        const oCtx = internalOverRef.current?.getContext('2d');
        if (oCtx) paintOver(oCtx, dpr, dtSec, now);
        lastOverTelVer = snap.version;
        lastOverIntVer = intVer;
      }

      needsForcePaint = false;
      if (hasContinuousAnim || pool.some(p => p.active)) wake();
    };

    window.addEventListener('protolab-overlay', wake);
    window.addEventListener('resize', wake);
    wake();
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('protolab-overlay', wake);
      window.removeEventListener('resize', wake);
      unsub();
    };
  }, [cssW, cssH, theme, refs, components, wires, isRunning, showProbeLeads, showCurrentFlow, showVoltageMap, showThermalMap]);

  return (
    <>
      <canvas
        ref={setUnderEl}
        className="workbench-overlay-canvas"
        style={{ left: -OVERLAY_PAD, top: -OVERLAY_PAD, width: cssW, height: cssH }}
      />
      {children}
      <canvas
        ref={setOverEl}
        className="workbench-overlay-canvas"
        style={{ left: -OVERLAY_PAD, top: -OVERLAY_PAD, width: cssW, height: cssH }}
      />
    </>
  );
};
