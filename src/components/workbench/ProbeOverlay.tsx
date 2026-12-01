import React, { useEffect, useRef } from 'react';
import {
  ActiveProbeTarget,
  BoardSize,
  ComponentInstance,
  HoleId,
  ProbePlacement,
  Wire,
} from '../../types/circuit';
import { telemetryBus } from '../../store/telemetryBus';
import { LOGIC_CHANNEL_COLORS, SCOPE_CHANNEL_COLORS } from '../../data/instrumentColors';
import {
  BOARD_HEIGHT,
  Point2D,
  getBoardWidth,
  getComponentPinCoords,
  getTerminalRowY,
  formatContactLabel,
  getHolePosition,
  pointAlongCurve,
  sampleWireCurve,
} from './geometry';

export type DraggableProbeTarget = Exclude<ActiveProbeTarget, null | 'vflag'>;

export interface ProbeOverlayProps {
  probes: ProbePlacement;
  boardSize: BoardSize;
  components: ComponentInstance[];
  markers: ReturnType<typeof layoutProbeLabels>;
  activeProbeTarget: ActiveProbeTarget;
  draggingProbe: ActiveProbeTarget;
  onStartDragProbe: (target: DraggableProbeTarget, e: React.PointerEvent) => void;
  onDetachProbe?: (target: DraggableProbeTarget) => void;
  onRemoveVoltageFlag?: (holeId: HoleId) => void;
}

export interface ProbeMeta {
  target: DraggableProbeTarget;
  label: string;
  color: string;
  accent: string;
  anchorFraction: number;
}

export const METER_GRIP = 'M7 -2.4 Q8 -3.1 10 -2.5 L18 -2 Q20 -2 20 0 Q20 2 18 2 L10 2.5 Q8 3.1 7 2.4 Z';

export const PROBE_META: ProbeMeta[] = [
  // Bench PSU CH1 & CH2 draggable power leads
  { target: 'psu1-pos', label: 'PSU1+', color: '#DC2626', accent: '#FCA5A5', anchorFraction: 0.06 },
  { target: 'psu1-neg', label: 'PSU1−', color: '#27272A', accent: '#D4D4D8', anchorFraction: 0.11 },
  { target: 'psu2-pos', label: 'PSU2+', color: '#FF5C1A', accent: '#FDBA74', anchorFraction: 0.16 },
  { target: 'psu2-neg', label: 'PSU2−', color: '#3F3F46', accent: '#D4D4D8', anchorFraction: 0.21 },
  // Logic Analyzer D0..D3
  { target: 'logic-0', label: 'D0', color: LOGIC_CHANNEL_COLORS[0], accent: '#A7F3D0', anchorFraction: 0.27 },
  { target: 'logic-1', label: 'D1', color: LOGIC_CHANNEL_COLORS[1], accent: '#BFDBFE', anchorFraction: 0.32 },
  { target: 'logic-2', label: 'D2', color: LOGIC_CHANNEL_COLORS[2], accent: '#E9D5FF', anchorFraction: 0.37 },
  { target: 'logic-3', label: 'D3', color: LOGIC_CHANNEL_COLORS[3], accent: '#FED7AA', anchorFraction: 0.42 },
  // Function Generator AWG OUT / GND
  { target: 'awg-out', label: 'AWG', color: '#14B8A6', accent: '#99F6E4', anchorFraction: 0.48 },
  { target: 'awg-gnd', label: 'AGND', color: '#52525B', accent: '#D4D4D8', anchorFraction: 0.53 },
  // Oscilloscope CH1 / CH2 / GND
  { target: 'scope-ch1', label: 'CH1', color: SCOPE_CHANNEL_COLORS.ch1, accent: '#FEF08A', anchorFraction: 0.59 },
  { target: 'scope-ch2', label: 'CH2', color: SCOPE_CHANNEL_COLORS.ch2, accent: '#A5F3FC', anchorFraction: 0.65 },
  { target: 'scope-gnd', label: 'GND', color: '#64748B', accent: '#CBD5E1', anchorFraction: 0.71 },
  // Dual Multimeters DMM1 & DMM2
  { target: 'dmm-red', label: 'DMM1+', color: '#EF4444', accent: '#FCA5A5', anchorFraction: 0.78 },
  { target: 'dmm-black', label: 'COM1', color: '#272930', accent: '#CBD5E1', anchorFraction: 0.84 },
  { target: 'dmm2-red', label: 'DMM2+', color: '#F43F5E', accent: '#FDA4AF', anchorFraction: 0.90 },
  { target: 'dmm2-black', label: 'COM2', color: '#3B3E47', accent: '#E4E4E7', anchorFraction: 0.95 },
];

export function getProbeMeta(target: DraggableProbeTarget): ProbeMeta {
  return PROBE_META.find((m) => m.target === target) ?? PROBE_META[0];
}

function getProbeHole(probes: ProbePlacement, target: DraggableProbeTarget): HoleId | null {
  switch (target) {
    case 'psu1-pos':
      return probes.psu?.ch1Pos ?? null;
    case 'psu1-neg':
      return probes.psu?.ch1Neg ?? null;
    case 'psu2-pos':
      return probes.psu?.ch2Pos ?? null;
    case 'psu2-neg':
      return probes.psu?.ch2Neg ?? null;
    case 'dmm-red':
      return probes.multimeter.redHole;
    case 'dmm-black':
      return probes.multimeter.blackHole;
    case 'dmm2-red':
      return probes.multimeter2?.redHole ?? null;
    case 'dmm2-black':
      return probes.multimeter2?.blackHole ?? null;
    case 'awg-out':
      return probes.funcGen?.outHole ?? null;
    case 'awg-gnd':
      return probes.funcGen?.gndHole ?? null;
    case 'scope-ch1':
      return probes.oscilloscope.ch1Hole;
    case 'scope-ch2':
      return probes.oscilloscope.ch2Hole;
    case 'scope-gnd':
      return probes.oscilloscope.gndHole;
    case 'logic-0':
      return probes.logicAnalyzer.channels[0];
    case 'logic-1':
      return probes.logicAnalyzer.channels[1];
    case 'logic-2':
      return probes.logicAnalyzer.channels[2];
    case 'logic-3':
      return probes.logicAnalyzer.channels[3];
  }
}

export function getProbeBottomAnchor(meta: ProbeMeta, boardW: number): Point2D {
  return { x: boardW * meta.anchorFraction, y: BOARD_HEIGHT + 44 };
}

export function placedProbes(probes: ProbePlacement, boardSize: BoardSize, liftedContacts: ReadonlyMap<string, Point2D>) {
  return PROBE_META.flatMap(meta => {
    const hole = getProbeHole(probes, meta.target);
    const tip = hole && (liftedContacts.get(hole) ?? getHolePosition(hole, boardSize));
    return tip ? [{ meta, hole, tip }] : [];
  });
}

export function ProbeLeads({ markers, boardSize, draggingProbe }: Pick<ProbeOverlayProps, 'markers' | 'boardSize' | 'draggingProbe'>) {
  return (
    <g className="workbench-probe-leads" pointerEvents="none">
      {markers.filter(p => p.meta.target !== draggingProbe).map(({ meta, tip, gripAngle }) => {
        const anchor = getProbeBottomAnchor(meta, getBoardWidth(boardSize));
        const common = meta.label.includes('GND') || meta.label.includes('COM') || meta.target.endsWith('-neg');
        const meter = meta.target.startsWith('dmm');
        const dx = Math.cos(gripAngle), dy = Math.sin(gripAngle);
        const start = meter ? { x: tip.x + 19 * dx, y: tip.y + 19 * dy } : tip;
        const ctrl = meter ? { x: start.x + 45 * dx, y: start.y + 45 * dy } :
          { x: tip.x + (anchor.x - tip.x) * 0.4, y: tip.y + 6 };
        return <path key={meta.target} d={`M ${start.x} ${start.y} C ${ctrl.x} ${ctrl.y}, ${anchor.x} ${anchor.y - 36}, ${anchor.x} ${anchor.y}`}
          fill="none" stroke={common ? '#8794a0' : meta.color} opacity="0.72" strokeWidth="2"
          strokeDasharray={common ? '5 2' : undefined} />;
      })}
    </g>
  );
}

export function layoutProbeLabels(probes: ProbePlacement, boardSize: BoardSize, components: ComponentInstance[], wires: Wire[], liftedContacts: ReadonlyMap<string, Point2D>) {
  const placed = placedProbes(probes, boardSize, liftedContacts);
  if (!placed.length) return [];
  const occupied = components.flatMap(c => {
    const pins = getComponentPinCoords(c, boardSize);
    if (!pins.length) return [];
    const xs = pins.map(p => p.x), ys = pins.map(p => p.y);
    return [{ left: Math.min(...xs) - 11, right: Math.max(...xs) + 11,
      top: Math.min(...ys) - 18, bottom: Math.max(...ys) + 11 }];
  });
  for (const wire of wires) {
    const from = getHolePosition(wire.fromHole, boardSize), to = getHolePosition(wire.toHole, boardSize);
    if (!from || !to) continue;
    const curve = sampleWireCurve(from, to, wire.waypoints, wire.style);
    const steps = Math.min(128, Math.max(1, Math.ceil(curve.totalLen / 8)));
    for (let i = 0; i <= steps; i++) {
      const { x, y } = pointAlongCurve(curve, curve.totalLen * i / steps);
      occupied.push({ left: x - 3, right: x + 3, top: y - 3, bottom: y + 3 });
    }
  }
  for (const { tip } of placed) {
    occupied.push({ left: tip.x - 5, right: tip.x + 5, top: tip.y - 5, bottom: tip.y + 5 });
  }
  return placed.map(p => {
    const { tip, meta } = p;
    const nearby = occupied.filter(r => r.right >= tip.x - 65 && r.left <= tip.x + 65 &&
      r.bottom >= tip.y - 56 && r.top <= tip.y + 56);
    const meter = meta.target.startsWith('dmm');
    const width = meta.label.length * 4.9 + 9;
    // Route toward the nearest rail margin or the DIP trench first.
    const down = (tip.y >= getTerminalRowY('c') && tip.y <= getTerminalRowY('e')) || tip.y >= getTerminalRowY('h') ? 1 : -1;
    let best = { x: 0, y: 0 }, lowest = Infinity;
    for (const distance of (meter ? [20, 32, 46] : [14, 30, 46])) {
      for (const side of [down, -down]) {
        for (const direction of [1, -1]) {
          const x = direction * (width / 2 + 6), y = side * distance;
          const left = tip.x + x - width / 2, top = tip.y + y - 7;
          const overlap = nearby.reduce((sum, r) => sum +
            Math.max(0, Math.min(left + width, r.right) - Math.max(left, r.left)) *
            Math.max(0, Math.min(top + 14, r.bottom) - Math.max(top, r.top)), 0);
          // Count occupied space along the grip as well as under the badge.
          const gripX = tip.x + direction * 5, gripY = tip.y + side * 10;
          const gripBlocked = meter && nearby.some(r => gripX > r.left && gripX < r.right &&
            gripY > r.top && gripY < r.bottom);
          const score = overlap + (gripBlocked ? 80 : 0) + (distance - 14) * 0.1;
          if (score < lowest) { lowest = score; best = { x, y }; }
        }
      }
    }
    occupied.push({ left: tip.x + best.x - width / 2 - 2, right: tip.x + best.x + width / 2 + 2,
      top: tip.y + best.y - 8, bottom: tip.y + best.y + 8 });
    const nearEdge = best.x - Math.sign(best.x) * (width / 2 - 2);
    return { ...p, badge: best, width, nearEdge, gripAngle: Math.atan2(best.y, nearEdge) };
  });
}

/**
 * Memoized SVG layer for all 17 draggable measurement/source probes AND unlimited pinned Voltage Flags.
 * Live voltage flag text updates imperatively via telemetryBus DOM refs (0 React re-renders/tick!).
 */
export const ProbeOverlay: React.FC<ProbeOverlayProps> = React.memo(
  ({
    probes,
    boardSize,
    components,
    markers,
    activeProbeTarget,
    draggingProbe,
    onStartDragProbe,
    onDetachProbe,
    onRemoveVoltageFlag,
  }) => {
    const flagsGroupRef = useRef<SVGGElement | null>(null);
    const voltageFlags = probes.voltageFlags ?? [];

    // Imperatively refresh pinned voltage flag readouts from telemetryBus (0 React re-renders!)
    useEffect(() => {
      if (voltageFlags.length === 0) return;

      const updateFlags = () => {
        const g = flagsGroupRef.current;
        if (!g) return;
        const nodes = g.querySelectorAll<SVGTextElement>('text[data-vflag-hole]');
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          const hid = el.getAttribute('data-vflag-hole');
          if (!hid) continue;
          const v = telemetryBus.getHoleVoltage(hid);
          el.textContent =
            v !== undefined && Number.isFinite(v)
              ? `${v >= 0 ? '+' : ''}${v.toFixed(2)}V`
              : 'FLT';
        }
      };

      updateFlags();
      let lastMs = 0;
      return telemetryBus.subscribe(() => {
        const now = performance.now();
        if (now - lastMs > 85) {
          lastMs = now;
          updateFlags();
        }
      });
    }, [voltageFlags]);

    return (
      <g className="protolab-probe-overlay">
        {markers.map(({ meta, tip, hole, badge, width, nearEdge, gripAngle }) => {
          if (draggingProbe === meta.target) return null;
          return (
            <g key={meta.target} data-probe={meta.target} transform={`translate(${tip.x}, ${tip.y})`}
              onPointerDown={e => { onStartDragProbe(meta.target, e); }}
              onDoubleClick={e => { e.stopPropagation(); onDetachProbe?.(meta.target); }}
              onClick={e => e.stopPropagation()}
              style={{ cursor: 'grab', pointerEvents: activeProbeTarget ? 'none' : 'auto' }}>
              <title>{meta.label} · {formatContactLabel(hole, components)} · Arrastrar para mover</title>
              <line x2={nearEdge} y2={badge.y} stroke={meta.accent} strokeWidth="1.2" />
              <circle style={{transform: 'scale(var(--hit-scale, 1))'}} r="6.5" fill="transparent" />
              {meta.target.startsWith('dmm') ? (
                <g transform={`rotate(${gripAngle * 180 / Math.PI})`}>
                  <path d="M0 0 L8 -1.3 L8 1.3 Z" fill="#dce5e8" stroke="#55616a" strokeWidth=".55" />
                  <path d={METER_GRIP} fill={meta.color} stroke={meta.accent} strokeWidth=".85" />
                  <path d="M8 -3.8 V3.8 M12 -1.6 H17" fill="none" stroke={meta.accent} strokeWidth="1.25" strokeLinecap="round" />
                </g>
              ) : <>
                <circle r="3.7" fill="#182027" stroke={meta.accent} strokeWidth="1.2" />
                <circle r="1.65" fill={meta.accent} />
              </>}
              <g transform={`translate(${badge.x}, ${badge.y})`}>
                <rect x={-width / 2} y="-6.7" width={width} height="13.4" rx="3"
                  fill="#192128" stroke={activeProbeTarget === meta.target ? '#fff' : meta.accent} strokeOpacity="0.75" strokeWidth="0.8" />
                <text y="0.4" dominantBaseline="middle" textAnchor="middle" fontSize="7.8" fontWeight="600"
                  fontFamily="ui-monospace, monospace" fill={meta.accent}>{meta.label}</text>
              </g>
            </g>
          );
        })}

        {/* Unlimited Pinned Live Voltage Flags */}
        {voltageFlags.length > 0 && (
          <g ref={flagsGroupRef}>
            {voltageFlags.map((holeId) => {
              const pos = getHolePosition(holeId, boardSize);
              if (!pos) return null;
              return (
                <g key={`vflag-${holeId}`} transform={`translate(${pos.x}, ${pos.y})`}>
                  {/* Vertical pin needle */}
                  <line x1={0} y1={0} x2={0} y2={-16} stroke="#EAB308" strokeWidth={1.5} />
                  <circle cx={0} cy={0} r={3.2} fill="#EAB308" stroke="#101114" strokeWidth={0.9} />

                  {/* Crisp machined voltage flag tag */}
                  <g transform="translate(0, -24)">
                    <rect
                      x={-28}
                      y={-8.5}
                      width={56}
                      height={16}
                      rx={4}
                      fill="rgba(16, 17, 20, 0.95)"
                      stroke="#EAB308"
                      strokeWidth={1.1}
                    />
                    <text
                      data-vflag-hole={holeId}
                      x={-5}
                      y={2.6}
                      textAnchor="middle"
                      fontSize={8}
                      fontWeight={700}
                      fontFamily="var(--font-mono)"
                      fill="#FEF08A"
                    >
                      0.00V
                    </text>
                    {/* Tiny × unpin button */}
                    <g
                      transform="translate(21, -0.5)"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveVoltageFlag?.(holeId);
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <circle style={{transform: 'scale(var(--hit-scale, 1))'}} r={5.5} fill="transparent" />
                      <text
                        x={0}
                        y={2.8}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fill="#A19F9A"
                      >
                        ×
                      </text>
                    </g>
                  </g>
                </g>
              );
            })}
          </g>
        )}
      </g>
    );
  },
);

ProbeOverlay.displayName = 'ProbeOverlay';
