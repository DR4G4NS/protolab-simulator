import React, { useEffect, useId, useRef } from 'react';
import { telemetryBus } from '../../../store/telemetryBus';
import { LedColor } from '../../../types/circuit';
import { ComponentSvgProps } from './PassivesSvg';
import { LED_PALETTES } from './colorCodes';

function LeadPin({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#b3c2ca" strokeWidth={2.4} strokeLinecap="round" />
      <circle cx={x1} cy={y1} r={2.4} fill="#94A3B8" stroke="#334155" strokeWidth={0.8} />
    </g>
  );
}

/** The emitting surface stays inside the package, below its markings and the probes. */
function LedLensLight({ id, color, rgb = false }: { id: string; color: string; rgb?: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const gradientId = useId();

  useEffect(() => {
    const lens = ref.current;
    if (!lens) return;
    let previousOpacity = '';
    let previousColor = '';
    const update = () => {
      const t = telemetryBus.getSnapshot().result.componentTelemetry[id];
      const channels = t?.rgbBrightness;
      const level = rgb ? Math.max(...(channels ?? [0])) : t?.brightness ?? 0;
      const failed = t?.status === 'burned' || t?.failureMode === 'exploded';
      const intensity = Math.min(1, Math.max(0, level));
      const opacity = failed || intensity <= 0.02 ? '0' : Math.sqrt(intensity).toFixed(2);
      if (opacity !== previousOpacity) {
        lens.setAttribute('opacity', opacity);
        previousOpacity = opacity;
      }
      if (rgb && channels && opacity !== '0') {
        const mixed = 'rgb(' + channels.map(v => Math.round(255 * v / level)).join(',') + ')';
        if (mixed !== previousColor) {
          lens.setAttribute('color', mixed);
          previousColor = mixed;
        }
      }
    };
    update();
    return telemetryBus.subscribe(update);
  }, [id, rgb]);

  return (
    <g ref={ref} data-led-emission="" opacity="0" color={color} pointerEvents="none">
      <defs>
        <radialGradient id={gradientId} cx="46%" cy="44%" r="60%">
          <stop offset="0" stopColor="#fffbef" />
          <stop offset="0.22" stopColor="currentColor" />
          <stop offset="0.75" stopColor="currentColor" stopOpacity="0.92" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.24" />
        </radialGradient>
      </defs>
      <circle r={rgb ? 11 : 8.2} fill={`url(#${gradientId})`} />
    </g>
  );
}

export const LedSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pA, pK] = pins;
  const cx = (pA.x + pK.x) / 2;
  const cy = (pA.y + pK.y) / 2;
  const angle = (Math.atan2(pK.y - pA.y, pK.x - pA.x) * 180) / Math.PI;

  const color = (component.properties.color as LedColor | undefined) ?? 'red';
  const pal = LED_PALETTES[color] ?? LED_PALETTES.red;
  const isBurned = telemetry?.status === 'burned' || component.properties.burned;
  const brightness = isBurned ? 0 : Math.max(0, Math.min(1, telemetry?.brightness ?? 0));

  return (
    <g>
      <LeadPin x1={pA.x} y1={pA.y} x2={cx} y2={cy} />
      <LeadPin x1={pK.x} y1={pK.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {/* Base shadow */}
        {!isGhost && <circle cx={0} cy={2.5} r={11.2} fill="rgba(0,0,0,0.42)" />}

        {/* Outer epoxy rim with authentic flat cathode edge on right (+x) side */}
        <path
          d="M 8.6 -6.8 A 11 11 0 1 0 8.6 6.8 L 8.6 -6.8 Z"
          fill={isBurned ? '#292524' : pal.bodyOff}
          stroke={brightness > 0.15 ? pal.ring : '#1E293B'}
          strokeWidth={1.1}
        />

        {/* Inner translucent domed lens */}
        <circle
          cx={-0.4}
          cy={0}
          r={8.4}
          fill={isBurned ? '#1C1917' : pal.bodyTint}
          opacity={isBurned ? 0.95 : 0.38}
        />

        {/* Internal metallic anvil (cathode cup) & post visible through dome */}
        <path
          d="M 1.2 -3.6 L 5.2 -2.4 L 5.2 2.4 L 1.2 3.6 Z"
          fill="#64748B"
          opacity={0.45 * (1 - brightness * 0.6)}
        />
        <rect
          x={-5.2}
          y={-1.8}
          width={3.6}
          height={3.6}
          rx={0.8}
          fill="#94A3B8"
          opacity={0.45 * (1 - brightness * 0.6)}
        />

        {!isGhost && !isBurned && <LedLensLight id={component.id} color={pal.glow} />}

        {/* Specular dome highlight */}
        <ellipse
          cx={-3.2}
          cy={-3.4}
          rx={3.4}
          ry={1.8}
          fill="#FFFFFF"
          opacity={isBurned ? 0.15 : 0.45}
          transform="rotate(-28 -3.2 -3.4)"
        />

        {/* Polarity micro hints on rim */}
        <text x={-7.5} y={2} fontSize={5.5} fontWeight={700} fill="#FFFFFF" opacity={0.75} textAnchor="middle">
          +
        </text>
      </g>

      {/* Burned smoke/scorch icon */}
      {!isGhost && isBurned && (
        <g transform={`translate(${cx}, ${cy - 14})`} style={{ pointerEvents: 'none' }}>
          <path
            d="M -3 4 C -5 0, 1 -2, -1 -6 M 2 3 C 0 -1, 6 -3, 3 -7"
            fill="none"
            stroke="#94A3B8"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.85}
          />
          <circle cx={7} cy={2} r={5.5} fill="#EF4444" stroke="#FEF2F2" strokeWidth={1} />
          <text x={7} y={4.8} textAnchor="middle" fontSize={7.5} fontWeight={800} fill="#FFFFFF">
            ✕
          </text>
        </g>
      )}
    </g>
  );
};

export const LedRgbSvg: React.FC<ComponentSvgProps> = ({ component, pins, isGhost }) => {
  if (pins.length < 4) return null;
  const cx = (pins[0].x + pins[3].x) / 2;
  const cy = (pins[0].y + pins[3].y) / 2;
  return (
    <g>
      {pins.map((p) => (
        <LeadPin key={p.id} x1={p.x} y1={p.y} x2={cx} y2={cy} />
      ))}

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && <circle cx={0} cy={3} r={13} fill="rgba(0,0,0,0.42)" />}
        {/* Diffused crystal dome */}
        <circle
          cx={0}
          cy={0}
          r={12.5}
          fill="#8e9ba6"
          fillOpacity={0.8}
          stroke="#475569"
          strokeWidth={1.1}
        />
        <g opacity={0.55}>
          <circle cx={-4.5} cy={1} r={1.8} fill="#EF4444" />
          <circle cx={0} cy={-3.5} r={1.8} fill="#22C55E" />
          <circle cx={4.5} cy={1} r={1.8} fill="#3B82F6" />
        </g>
        {!isGhost && !component.properties.burned && <LedLensLight id={component.id} color="#ffffff" rgb />}
        <ellipse cx={-4} cy={-4} rx={4} ry={2.1} fill="#FFFFFF" opacity={0.6} transform="rotate(-30 -4 -4)" />
      </g>
    </g>
  );
};

export const DiodeSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pA, pK] = pins;
  const cx = (pA.x + pK.x) / 2;
  const cy = (pA.y + pK.y) / 2;
  const dist = Math.hypot(pK.x - pA.x, pK.y - pA.y);
  const angle = (Math.atan2(pK.y - pA.y, pK.x - pA.x) * 180) / Math.PI;
  const isZener = component.type === 'zener';
  const bodyLen = Math.min(Math.max(dist - 12, 22), 36);
  const bodyH = isZener ? 10 : 12;

  return (
    <g>
      <LeadPin x1={pA.x} y1={pA.y} x2={cx} y2={cy} />
      <LeadPin x1={pK.x} y1={pK.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <rect
            x={-bodyLen / 2}
            y={-bodyH / 2 + 2.5}
            width={bodyLen}
            height={bodyH}
            rx={3}
            fill="rgba(0,0,0,0.4)"
          />
        )}
        {/* Epoxy (1N4007) or Glass (Zener) body */}
        <rect
          x={-bodyLen / 2}
          y={-bodyH / 2}
          width={bodyLen}
          height={bodyH}
          rx={isZener ? 3.5 : 2.5}
          fill={isZener ? 'url(#protolab-zener-glass)' : 'url(#protolab-diode-body)'}
          stroke={isZener ? '#9A3412' : '#555555'}
          strokeWidth={1}
        />
        {/* Cathode band on K (+x) side */}
        <rect
          x={bodyLen / 2 - 7.5}
          y={-bodyH / 2 + 0.5}
          width={3.8}
          height={bodyH - 1}
          fill={isZener ? '#111827' : '#CBD5E1'}
        />
        {/* Cylindrical highlight */}
        <line
          x1={-bodyLen / 2 + 2}
          y1={-bodyH / 2 + 2.4}
          x2={bodyLen / 2 - 2}
          y2={-bodyH / 2 + 2.4}
          stroke="#FFFFFF"
          strokeWidth={1.3}
          strokeLinecap="round"
          opacity={isZener ? 0.55 : 0.25}
        />
      </g>
    </g>
  );
};

export const TransistorSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isHovered,
  isSelected,
  isGhost,
}) => {
  if (pins.length < 3) return null;
  const [p0, p1, p2] = pins;
  const cx = p1.x;
  const cy = p1.y;
  const angle = (Math.atan2(p2.y - p0.y, p2.x - p0.x) * 180) / Math.PI;
  const isMosfet = component.type === 'mosfet_n';
  const partText =
    component.type === 'bjt_npn'
      ? '2N2222'
      : component.type === 'bjt_pnp'
        ? '2N3906'
        : '2N7000';

  return (
    <g>
      {pins.map((p) => (
        <LeadPin key={p.id} x1={p.x} y1={p.y} x2={p.x} y2={p.y - 6} />
      ))}

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <path
            d="M -17 4 L 17 4 L 17 -4 A 17 15 0 0 0 -17 -4 Z"
            fill="rgba(0,0,0,0.45)"
            transform="translate(0, 3)"
          />
        )}

        {isMosfet ? (
          /* Sleek mini TO-220 tab style for MOSFET visual distinction */
          <g>
            <rect
              x={-16}
              y={-21}
              width={32}
              height={7}
              rx={1.5}
              fill="url(#protolab-metal-cap)"
              stroke="#475569"
              strokeWidth={0.8}
            />
            <circle cx={0} cy={-17.5} r={2.2} fill="#1E293B" />
            <rect
              x={-18}
              y={-15}
              width={36}
              height={17}
              rx={2.5}
              fill="#1A1A1A"
              stroke="#555555"
              strokeWidth={1}
            />
          </g>
        ) : (
          /* Authentic D-shaped TO-92 epoxy package for BJT */
          <path
            d="M -18 2 L 18 2 L 18 -4 A 18 16 0 0 0 -18 -4 Z"
            fill="#1A1A1A"
            stroke="#555555"
            strokeWidth={1.05}
          />
        )}

        {/* Laser-etched silkscreen marking */}
        <text
          x={0}
          y={-4.5}
          textAnchor="middle"
          fontSize={6.2}
          fontWeight={600}
          fontFamily="var(--font-mono)"
          fill="#CBD5E1"
          letterSpacing={0.4}
        >
          {partText}
        </text>
      </g>

      {/* Crisp pinout labels (E B C or G D S) on hover or select */}
      {!isGhost && (isHovered || isSelected) && (
        <g style={{ pointerEvents: 'none' }}>
          {pins.map((p) => (
            <g key={p.id} transform={`translate(${p.x}, ${p.y + 13})`}>
              <rect x={-7} y={-6} width={14} height={11} rx={3} fill="#0F172A" stroke="#06B6D4" strokeWidth={0.8} />
              <text
                x={0}
                y={2.5}
                textAnchor="middle"
                fontSize={7.2}
                fontWeight={700}
                fontFamily="var(--font-mono)"
                fill="#E0F2FE"
              >
                {p.name}
              </text>
            </g>
          ))}
        </g>
      )}
    </g>
  );
};

// 7-Segment Display (straddles center trench e..f)
export const SevenSegmentSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 10) return null;
  const xs = pins.map((p) => p.x);
  const ys = pins.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const color = (component.properties.color as LedColor | undefined) ?? 'red';
  const pal = LED_PALETTES[color] ?? LED_PALETTES.red;
  const segStates = telemetry?.segmentStates ?? [false, false, false, false, false, false, false, false];
  const segBright = telemetry?.segmentBrightness;

  const getSegOp = (idx: number) => {
    if (isGhost) return 0.25;
    if (segBright && segBright[idx] !== undefined) return Math.max(0, Math.min(1, segBright[idx]));
    return segStates[idx] ? 1 : 0;
  };

  // Segment polygons centered in local space (-24..24 x -30..30)
  const segments: { d: string; idx: number }[] = [
    // a (top)
    { idx: 0, d: 'M -11 -22 L 11 -22 L 8 -18 L -8 -18 Z' },
    // b (top-right)
    { idx: 1, d: 'M 12 -21 L 12 -2 L 8 -5 L 8 -17 Z' },
    // c (bot-right)
    { idx: 2, d: 'M 12 2 L 12 21 L 8 17 L 8 5 Z' },
    // d (bottom)
    { idx: 3, d: 'M -11 22 L 11 22 L 8 18 L -8 18 Z' },
    // e (bot-left)
    { idx: 4, d: 'M -12 2 L -12 21 L -8 17 L -8 5 Z' },
    // f (top-left)
    { idx: 5, d: 'M -12 -21 L -12 -2 L -8 -5 L -8 -17 Z' },
    // g (middle)
    { idx: 6, d: 'M -10 0 L -7 -2.3 L 7 -2.3 L 10 0 L 7 2.3 L -7 2.3 Z' },
  ];

  const dpOp = getSegOp(7);
  const boxW = maxX - minX + 18;
  const boxH = maxY - minY + 14;

  return (
    <g>
      {/* Brushed silver pins seated into e and f rows */}
      {pins.map((p) => (
        <g key={p.id}>
          <rect x={p.x - 2} y={p.y - 2} width={4} height={4} rx={1} fill="#CBD5E1" stroke="#475569" strokeWidth={0.7} />
        </g>
      ))}

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && (
          <rect
            x={-boxW / 2}
            y={-boxH / 2 + 3}
            width={boxW}
            height={boxH}
            rx={5}
            fill="rgba(0,0,0,0.5)"
          />
        )}
        {/* Sleek matte obsidian housing */}
        <rect
          x={-boxW / 2}
          y={-boxH / 2}
          width={boxW}
          height={boxH}
          rx={3}
          fill="#111111"
          stroke="#444748"
          strokeWidth={1.2}
        />
        {/* Dark glass display recess */}
        <rect
          x={-boxW / 2 + 5}
          y={-boxH / 2 + 5}
          width={boxW - 10}
          height={boxH - 10}
          rx={2.5}
          fill="#07090D"
          stroke="#1E293B"
          strokeWidth={0.8}
        />

        {/* Slight italic slant for authentic 7-segment display */}
        <g transform="skewX(-6)">
          {segments.map(({ idx, d }) => {
            const op = getSegOp(idx);
            return (
              <g key={idx}>
                {/* Unlit recess */}
                <path d={d} fill="#1E2430" />
                {op > 0.05 && (
                  <>
                    <path d={d} fill={pal.glow} opacity={op * 0.45} />
                    <path d={d} fill={pal.coreLit} opacity={0.55 + op * 0.45} />
                  </>
                )}
              </g>
            );
          })}
          {/* Decimal point */}
          <circle cx={19} cy={20} r={2.6} fill="#1E2430" />
          {dpOp > 0.05 && (
            <>
              <circle cx={19} cy={20} r={4.5} fill={pal.glow} opacity={dpOp * 0.45} />
              <circle cx={19} cy={20} r={2.5} fill={pal.coreLit} opacity={0.6 + dpOp * 0.4} />
            </>
          )}
        </g>
      </g>
    </g>
  );
};

export const BuzzerSvg: React.FC<ComponentSvgProps> = ({
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pPos, pNeg] = pins;
  const cx = (pPos.x + pNeg.x) / 2;
  const cy = (pPos.y + pNeg.y) / 2;
  const angle = (Math.atan2(pNeg.y - pPos.y, pNeg.x - pPos.x) * 180) / Math.PI;
  const active = !isGhost && (telemetry?.buzzerFreq ?? 0) > 0;

  return (
    <g>
      <LeadPin x1={pPos.x} y1={pPos.y} x2={cx} y2={cy} />
      <LeadPin x1={pNeg.x} y1={pNeg.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {/* Pulsing concentric acoustic rings when active */}
        {active && (
          <g style={{ pointerEvents: 'none' }}>
            <circle
              cx={0}
              cy={0}
              r={16}
              fill="none"
              stroke="#06B6D4"
              strokeWidth={1.8}
              style={{ animation: 'acoustic-ring 0.9s ease-out infinite' }}
            />
            <circle
              cx={0}
              cy={0}
              r={16}
              fill="none"
              stroke="#F59E0B"
              strokeWidth={1.4}
              style={{ animation: 'acoustic-ring 0.9s ease-out 0.45s infinite' }}
            />
          </g>
        )}

        {!isGhost && <circle cx={0} cy={3} r={17} fill="rgba(0,0,0,0.48)" />}
        {/* Matte dark circular piezo housing */}
        <circle
          cx={0}
          cy={0}
          r={16.5}
          fill="#1A1A1A"
          stroke={active ? '#FFFFFF' : '#555555'}
          strokeWidth={1.2}
        />
        <circle cx={0} cy={0} r={12.5} fill="none" stroke="#1E293B" strokeWidth={0.9} />
        {/* Brass/gold piezo diaphragm visible inside center port */}
        <circle cx={0} cy={0} r={5.2} fill="#090B0E" stroke="#475569" strokeWidth={0.8} />
        <circle cx={0} cy={0} r={3.4} fill={active ? '#FBBF24' : '#B45309'} opacity={0.85} />
        {/* + polarity mark */}
        <text x={-10.5} y={2.5} fontSize={8} fontWeight={800} fill="#F8FAFC" textAnchor="middle">
          +
        </text>
      </g>
    </g>
  );
};

export const DcMotorSvg: React.FC<ComponentSvgProps> = ({
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pPos, pNeg] = pins;
  const cx = (pPos.x + pNeg.x) / 2;
  const cy = (pPos.y + pNeg.y) / 2;
  const angle = (Math.atan2(pNeg.y - pPos.y, pNeg.x - pPos.x) * 180) / Math.PI;

  return (
    <g>
      {/* Polarized braided motor leads into breadboard holes */}
      <line x1={pPos.x} y1={pPos.y} x2={cx} y2={cy} stroke="#EF4444" strokeWidth={2.6} strokeLinecap="round" />
      <line x1={pNeg.x} y1={pNeg.y} x2={cx} y2={cy} stroke="#27272A" strokeWidth={2.6} strokeLinecap="round" />
      <circle cx={pPos.x} cy={pPos.y} r={2.6} fill="#EF4444" stroke="#7F1D1D" strokeWidth={0.8} />
      <circle cx={pNeg.x} cy={pNeg.y} r={2.6} fill="#3F3F46" stroke="#18181B" strokeWidth={0.8} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && <circle cx={0} cy={3.5} r={21} fill="rgba(0,0,0,0.48)" />}
        {/* Machined brushed-aluminum stator housing */}
        <circle
          cx={0}
          cy={0}
          r={20}
          fill="url(#protolab-metal-cap)"
          stroke="#475569"
          strokeWidth={1.2}
        />
        {/* Recessed matte anodized stator face */}
        <circle cx={0} cy={0} r={16.5} fill="#18191D" stroke="#3F3F46" strokeWidth={0.9} />
        {/* Cooling vent slots */}
        <path
          d="M -11 -9 A 14 14 0 0 1 11 -9 M -11 9 A 14 14 0 0 0 11 9"
          fill="none"
          stroke="#52525B"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        {/* Resting rotor indicator cross (live spinning blades overlay on LiveOverlayCanvas!) */}
        <g opacity={0.35}>
          <rect x={-12} y={-1.8} width={24} height={3.6} rx={1.8} fill="#A1A1AA" />
          <rect x={-1.8} y={-12} width={3.6} height={24} rx={1.8} fill="#A1A1AA" />
        </g>
        {/* Center brass shaft boss */}
        <circle cx={0} cy={0} r={4.2} fill="url(#protolab-copper-coil)" stroke="#18191D" strokeWidth={1} />
        <circle cx={0} cy={0} r={1.6} fill="#FDE68A" />
        {/* Polarity lugs */}
        <text x={-13.5} y={2.4} fontSize={7.5} fontWeight={800} fill="#EF4444" textAnchor="middle">
          +
        </text>
        <text x={13.5} y={2.4} fontSize={8} fontWeight={800} fill="#A1A1AA" textAnchor="middle">
          −
        </text>
      </g>
    </g>
  );
};
