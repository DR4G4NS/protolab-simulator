import React from 'react';
import { ComponentInstance, ComponentTelemetry } from '../../../types/circuit';
import { formatEngineering } from '../../../data/componentCatalog';
import { PinCoord } from '../geometry';
import { getCeramicCapCode, getResistorColorBands } from './colorCodes';

export interface ComponentSvgProps {
  component: ComponentInstance;
  pins: PinCoord[];
  telemetry?: ComponentTelemetry;
  isSelected: boolean;
  isHovered: boolean;
  isGhost?: boolean;
  onUpdateProperty?: (key: string, value: number | string | boolean | boolean[]) => void;
}

// Shared realistic silver lead with recessed pin tip
function PinLead({
  x1,
  y1,
  x2,
  y2,
  thickness = 2.6,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
}) {
  return (
    <g>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#475569"
        strokeWidth={thickness + 1}
        strokeLinecap="round"
        opacity={0.45}
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#b3c2ca"
        strokeWidth={thickness}
        strokeLinecap="round"
      />
      {/* Pin seated in hole */}
      <circle cx={x1} cy={y1} r={2.6} fill="#94A3B8" stroke="#334155" strokeWidth={0.8} />
      <circle cx={x1 - 0.5} cy={y1 - 0.5} r={0.9} fill="#F8FAFC" opacity={0.85} />
    </g>
  );
}

export const ResistorSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

  const resistance = Number(component.properties.resistance ?? 220);
  const powerRating = Number(component.properties.powerRating ?? 0.25);
  const bands = getResistorColorBands(resistance);

  const bodyLen = Math.min(Math.max(dist - 14, 24), 48);
  const bodyH = 12.5;
  const halfLen = bodyLen / 2;

  const isBurned = telemetry?.status === 'burned' || component.properties.burned;
  const heatRatio = telemetry ? Math.min(1, telemetry.power / Math.max(0.05, powerRating)) : 0;

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {/* Soft drop shadow */}
        {!isGhost && (
          <rect
            x={-halfLen}
            y={-bodyH / 2 + 2.5}
            width={bodyLen}
            height={bodyH}
            rx={5}
            fill="rgba(0,0,0,0.3)"
          />
        )}

        {/* Thermal dissipation glow when running hot (zero SVG blur filters) */}
        {!isGhost && heatRatio > 0.55 && !isBurned && (
          <rect
            x={-halfLen - 4}
            y={-bodyH / 2 - 4}
            width={bodyLen + 8}
            height={bodyH + 8}
            rx={8}
            fill="#F97316"
            opacity={(heatRatio - 0.5) * 0.42}
          />
        )}

        {/* Sculpted bone-shaped axial ceramic body */}
        <path
          d={`
            M ${-halfLen + 3} ${-bodyH / 2}
            Q ${-halfLen + 7} ${-bodyH / 2 + 1.4}, 0 ${-bodyH / 2 + 1.4}
            Q ${halfLen - 7} ${-bodyH / 2 + 1.4}, ${halfLen - 3} ${-bodyH / 2}
            Q ${halfLen + 1} ${-bodyH / 2}, ${halfLen + 1} 0
            Q ${halfLen + 1} ${bodyH / 2}, ${halfLen - 3} ${bodyH / 2}
            Q ${halfLen - 7} ${bodyH / 2 - 1.4}, 0 ${bodyH / 2 - 1.4}
            Q ${-halfLen + 7} ${bodyH / 2 - 1.4}, ${-halfLen + 3} ${bodyH / 2}
            Q ${-halfLen - 1} ${bodyH / 2}, ${-halfLen - 1} 0
            Q ${-halfLen - 1} ${-bodyH / 2}, ${-halfLen + 3} ${-bodyH / 2}
            Z
          `}
          fill={isBurned ? '#272422' : 'url(#protolab-resistor-body)'}
          stroke={isBurned ? '#111111' : '#A68A64'}
          strokeWidth={0.85}
        />

        {/* EIA 4-band color stripes */}
        {!isBurned && (
          <g>
            <rect x={-halfLen + 5.5} y={-bodyH / 2 + 1.1} width={3.6} height={bodyH - 2.2} rx={0.6} fill={bands.band1} />
            <rect x={-halfLen + 11.5} y={-bodyH / 2 + 1.3} width={3.6} height={bodyH - 2.6} rx={0.6} fill={bands.band2} />
            <rect x={-halfLen + 17.5} y={-bodyH / 2 + 1.3} width={3.6} height={bodyH - 2.6} rx={0.6} fill={bands.multiplier} />
            <rect x={halfLen - 9} y={-bodyH / 2 + 1.1} width={3.2} height={bodyH - 2.2} rx={0.6} fill={bands.tolerance} />
          </g>
        )}

        {/* Cylindrical glossy highlight */}
        <line
          x1={-halfLen + 3}
          y1={-bodyH / 2 + 2.6}
          x2={halfLen - 3}
          y2={-bodyH / 2 + 2.6}
          stroke="#FFFFFF"
          strokeWidth={1.6}
          strokeLinecap="round"
          opacity={isBurned ? 0.1 : 0.42}
        />
      </g>
    </g>
  );
};

export const PotentiometerSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isSelected,
  isHovered,
  isGhost,
  onUpdateProperty,
}) => {
  if (pins.length < 3) return null;
  const [p1, pW, p2] = pins;
  const cx = pW.x;
  const cy = pW.y;
  const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const wiper = Math.max(0, Math.min(1, Number(component.properties.wiper ?? 0.5)));
  const knobAngle = -135 + wiper * 270;

  const handleKnobPointerDown = (e: React.PointerEvent<SVGGElement>) => {
    if (isGhost || !onUpdateProperty) return;
    e.stopPropagation();
    const startY = e.clientY;
    const startX = e.clientX;
    const startWiper = wiper;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const delta = (ev.clientX - startX - (ev.clientY - startY)) / 110;
      const next = Math.max(0, Math.min(1, Math.round((startWiper + delta) * 100) / 100));
      onUpdateProperty('wiper', next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <g>
      {pins.map((p) => (
        <PinLead key={p.id} x1={p.x} y1={p.y} x2={p.x} y2={p.y - 5} thickness={2.2} />
      ))}

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {/* Trimpot industrial blue body */}
        {!isGhost && (
          <rect
            x={-22}
            y={-22}
            width={44}
            height={36}
            rx={6}
            fill="rgba(0,0,0,0.4)"
            transform="translate(0, 3)"
          />
        )}
        <rect
          x={-22}
          y={-22}
          width={44}
          height={36}
          rx={6}
          fill="url(#protolab-trimpot-body)"
          stroke={isSelected ? '#06B6D4' : '#1E3A5F'}
          strokeWidth={1.2}
        />
        {/* Recessed dial ring */}
        <circle cx={0} cy={-4} r={13.5} fill="#0F172A" stroke="#38BDF8" strokeOpacity={0.35} strokeWidth={0.9} />

        {/* Scale arc ticks */}
        {[-135, -90, -45, 0, 45, 90, 135].map((deg) => {
          const rad = ((deg - 90) * Math.PI) / 180;
          const x1 = Math.cos(rad) * 11.5;
          const y1 = -4 + Math.sin(rad) * 11.5;
          const x2 = Math.cos(rad) * 14.5;
          const y2 = -4 + Math.sin(rad) * 14.5;
          return (
            <line
              key={deg}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#93C5FD"
              strokeWidth={deg === 0 ? 1.4 : 0.9}
              opacity={0.7}
            />
          );
        })}

        {/* Interactive rotatable knob */}
        <g
          transform={`translate(0, -4) rotate(${knobAngle})`}
          onPointerDown={handleKnobPointerDown}
          style={{ cursor: isGhost ? 'default' : 'ew-resize' }}
        >
          <circle
            cx={0}
            cy={0}
            r={9.8}
            fill="url(#protolab-knob-cap)"
            stroke="#E2E8F0"
            strokeWidth={0.9}
          />
          <line
            x1={0}
            y1={-2}
            x2={0}
            y2={-8.8}
            stroke="#F59E0B"
            strokeWidth={2.4}
            strokeLinecap="round"
          />
          <circle cx={0} cy={0} r={2.2} fill="#1E293B" />
        </g>

        {/* Subtle bottom pin silkscreen */}
        <text x={-18} y={11} fontSize={6.5} fill="#BAE6FD" fontFamily="var(--font-mono)" textAnchor="middle">
          1
        </text>
        <text x={0} y={11} fontSize={6.5} fill="#FDE68A" fontFamily="var(--font-mono)" textAnchor="middle">
          W
        </text>
        <text x={18} y={11} fontSize={6.5} fill="#BAE6FD" fontFamily="var(--font-mono)" textAnchor="middle">
          3
        </text>
      </g>

      {/* Compact live wiper percentage pill on hover/select */}
      {!isGhost && (isHovered || isSelected) && (
        <g transform={`translate(${cx}, ${cy - 31})`} style={{ pointerEvents: 'none' }}>
          <rect x={-26} y={-9} width={52} height={16} rx={8} fill="#0F172A" stroke="#38BDF8" strokeWidth={0.9} />
          <text
            x={0}
            y={2}
            textAnchor="middle"
            fontSize={8.5}
            fontWeight={600}
            fontFamily="var(--font-mono)"
            fill="#F8FAFC"
          >
            {Math.round(wiper * 100)}%
          </text>
        </g>
      )}
    </g>
  );
};

export const CeramicCapacitorSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const cap = Number(component.properties.capacitance ?? 100e-9);
  const code = getCeramicCapCode(cap);

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} thickness={2.2} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} thickness={2.2} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <ellipse cx={0} cy={2.5} rx={12} ry={7.5} fill="rgba(0,0,0,0.35)" />
        )}
        {/* Warm ochre/terracotta ceramic disc */}
        <ellipse
          cx={0}
          cy={0}
          rx={11.5}
          ry={7.5}
          fill="url(#protolab-ceramic-cap)"
          stroke="#9A3412"
          strokeWidth={0.9}
        />
        <ellipse cx={-2} cy={-2.5} rx={6.5} ry={2.4} fill="#FEF3C7" opacity={0.35} />
        <text
          x={0}
          y={2.5}
          textAnchor="middle"
          fontSize={6.8}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#431407"
        >
          {code}
        </text>
      </g>
    </g>
  );
};

export const ElectrolyticCapacitorSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pPos, pNeg] = pins;
  const cx = (pPos.x + pNeg.x) / 2;
  const cy = (pPos.y + pNeg.y) / 2;
  const angle = (Math.atan2(pNeg.y - pPos.y, pNeg.x - pPos.x) * 180) / Math.PI;
  const charge = telemetry?.chargeRatio ?? 0;
  const isReversed = telemetry?.status === 'warning' || telemetry?.status === 'burned';
  const cap = Number(component.properties.capacitance ?? 10e-6);

  return (
    <g>
      <PinLead x1={pPos.x} y1={pPos.y} x2={cx} y2={cy} thickness={2.3} />
      <PinLead x1={pNeg.x} y1={pNeg.y} x2={cx} y2={cy} thickness={2.3} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <circle cx={0} cy={3} r={13} fill="rgba(0,0,0,0.42)" />
        )}
        {/* Cylindrical dark navy/charcoal aluminum housing with crisp rim */}
        <circle
          cx={0}
          cy={0}
          r={13}
          fill="url(#protolab-elec-cap-body)"
          stroke="#555555"
          strokeWidth={1.15}
        />
        {/* Silver cathode polarity band on the negative (right, +x) side */}
        <path
          d="M 6.5 -11.2 A 13 13 0 0 1 6.5 11.2 L 4.2 9.2 A 10 10 0 0 0 4.2 -9.2 Z"
          fill="#CBD5E1"
          opacity={0.92}
        />
        {/* Metallic scored aluminum top vent */}
        <circle cx={0} cy={0} r={8.6} fill="url(#protolab-metal-cap)" stroke="#64748B" strokeWidth={0.7} />
        {/* K-vent score lines */}
        <line x1={-5.5} y1={0} x2={5.5} y2={0} stroke="#475569" strokeWidth={0.8} opacity={0.7} />
        <line x1={0} y1={-5.5} x2={0} y2={5.5} stroke="#475569" strokeWidth={0.8} opacity={0.7} />

        {/* Polarity + / - markings */}
        <text x={-10.2} y={2.5} fontSize={7.5} fontWeight={700} fill="#F8FAFC" textAnchor="middle">
          +
        </text>
        <text x={9.8} y={2.5} fontSize={8} fontWeight={800} fill="#0F172A" textAnchor="middle">
          −
        </text>

        {/* Live subtle charge arc around cap rim */}
        {!isGhost && Math.abs(charge) > 0.05 && (
          <circle
            cx={0}
            cy={0}
            r={14.5}
            fill="none"
            stroke={charge < 0 ? '#EF4444' : '#06B6D4'}
            strokeWidth={1.6}
            strokeDasharray={`${Math.min(1, Math.abs(charge)) * 91} 91`}
            opacity={0.85}
          />
        )}
      </g>

      {/* Reverse-polarity warning badge */}
      {!isGhost && isReversed && (
        <g transform={`translate(${cx + 10}, ${cy - 12})`}>
          <circle r={7} fill="#EF4444" stroke="#FEF2F2" strokeWidth={1.2} />
          <text x={0} y={3} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="#FFFFFF">
            !
          </text>
        </g>
      )}

      {/* Subtle value caption */}
      {!isGhost && (
        <text
          x={cx}
          y={cy + 22}
          textAnchor="middle"
          fontSize={7.2}
          fontFamily="var(--font-mono)"
          fill="var(--bb-silk)"
          opacity={0.85}
          style={{ pointerEvents: 'none' }}
        >
          {formatEngineering(cap, 'F', 0)}
        </text>
      )}
    </g>
  );
};

export const InductorSvg: React.FC<ComponentSvgProps> = ({
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const bodyLen = Math.min(Math.max(dist - 12, 26), 44);
  const coils = 6;
  const step = bodyLen / coils;

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {/* Ferrite core bar */}
        {!isGhost && (
          <rect
            x={-bodyLen / 2 - 2}
            y={-5}
            width={bodyLen + 4}
            height={12}
            rx={3}
            fill="rgba(0,0,0,0.38)"
          />
        )}
        <rect
          x={-bodyLen / 2 - 2}
          y={-5.5}
          width={bodyLen + 4}
          height={11}
          rx={2.5}
          fill="#27272A"
          stroke="#52525B"
          strokeWidth={0.8}
        />

        {/* Copper wire windings */}
        {Array.from({ length: coils }).map((_, i) => {
          const x = -bodyLen / 2 + i * step + step * 0.5;
          return (
            <g key={i}>
              <rect
                x={x - step * 0.36}
                y={-7.5}
                width={step * 0.72}
                height={15}
                rx={step * 0.34}
                fill="url(#protolab-copper-coil)"
                stroke="#7C2D12"
                strokeWidth={0.55}
              />
              <line
                x1={x - 0.8}
                y1={-5.5}
                x2={x - 0.8}
                y2={-2}
                stroke="#FDE68A"
                strokeWidth={1}
                strokeLinecap="round"
                opacity={0.55}
              />
            </g>
          );
        })}
      </g>
    </g>
  );
};

export const LdrSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isSelected,
  isHovered,
  isGhost,
  onUpdateProperty,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const lightLevel = Number(component.properties.lightLevel ?? 50);

  const handleLightClick = (e: React.PointerEvent<SVGGElement>) => {
    if (isGhost || !onUpdateProperty) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startVal = lightLevel;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(0, Math.min(100, Math.round(startVal + (ev.clientX - startX) * 0.9)));
      onUpdateProperty('lightLevel', next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} thickness={2.2} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} thickness={2.2} />

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && <circle cx={0} cy={2.5} r={11.5} fill="rgba(0,0,0,0.38)" />}
        {/* Light aura when illuminated */}
        {!isGhost && lightLevel > 20 && (
          <circle
            cx={0}
            cy={0}
            r={16}
            fill="url(#protolab-ldr-aura)"
            opacity={(lightLevel / 100) * 0.55}
          />
        )}
        {/* Ceramic rim */}
        <circle cx={0} cy={0} r={11} fill="#E7E0D2" stroke="#92400E" strokeWidth={1.1} />
        <circle cx={0} cy={0} r={9} fill="#FEF3C7" />
        {/* Iconic serpentine CdS photo-track */}
        <path
          d="M -6 -4 H 5 C 7 -4 7 -1.5 5 -1.5 H -5 C -7 -1.5 -7 1.5 -5 1.5 H 5 C 7 1.5 7 4 5 4 H -6"
          fill="none"
          stroke="#B45309"
          strokeWidth={1.65}
          strokeLinecap="round"
        />
        {/* Translucent epoxy window glare */}
        <ellipse cx={-3} cy={-3.5} rx={4.5} ry={2.2} fill="#FFFFFF" opacity={0.45} transform="rotate(-20)" />
      </g>

      {/* Interactive light slider pill on hover/select */}
      {!isGhost && (isHovered || isSelected) && (
        <g
          transform={`translate(${cx}, ${cy - 22})`}
          onPointerDown={handleLightClick}
          style={{ cursor: 'ew-resize' }}
        >
          <rect x={-30} y={-9} width={60} height={17} rx={8.5} fill="#0F172A" stroke="#F59E0B" strokeWidth={0.9} />
          <text
            x={0}
            y={2.5}
            textAnchor="middle"
            fontSize={8}
            fontWeight={600}
            fontFamily="var(--font-mono)"
            fill="#FDE68A"
          >
            ☀ {Math.round(lightLevel)}%
          </text>
        </g>
      )}
    </g>
  );
};

export const ThermistorSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isSelected,
  isHovered,
  isGhost,
  onUpdateProperty,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const temp = Number(component.properties.temperature ?? 25);
  const norm = Math.max(0, Math.min(1, (temp + 10) / 110));
  const auraColor = norm < 0.35 ? '#06B6D4' : norm < 0.65 ? '#F59E0B' : '#EF4444';

  const handleTempDrag = (e: React.PointerEvent<SVGGElement>) => {
    if (isGhost || !onUpdateProperty) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startVal = temp;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(-10, Math.min(100, Math.round(startVal + (ev.clientX - startX) * 0.8)));
      onUpdateProperty('temperature', next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} thickness={2.2} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} thickness={2.2} />

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && (
          <circle cx={0} cy={0} r={12.5} fill={auraColor} opacity={0.16} />
        )}
        {/* Glossy dark obsidian/cobalt NTC epoxy bead */}
        <ellipse cx={0} cy={0} rx={8.5} ry={7} fill="#1E293B" stroke={auraColor} strokeWidth={1.1} />
        <ellipse cx={-2.5} cy={-2.5} rx={3.2} ry={1.7} fill="#E2E8F0" opacity={0.45} transform="rotate(-25)" />
        <text x={0} y={2.5} textAnchor="middle" fontSize={5.8} fontWeight={700} fontFamily="var(--font-mono)" fill="#94A3B8">
          NTC
        </text>
      </g>

      {!isGhost && (isHovered || isSelected) && (
        <g
          transform={`translate(${cx}, ${cy - 20})`}
          onPointerDown={handleTempDrag}
          style={{ cursor: 'ew-resize' }}
        >
          <rect x={-29} y={-9} width={58} height={17} rx={8.5} fill="#0F172A" stroke={auraColor} strokeWidth={0.9} />
          <text
            x={0}
            y={2.5}
            textAnchor="middle"
            fontSize={8}
            fontWeight={600}
            fontFamily="var(--font-mono)"
            fill="#F8FAFC"
          >
            {Math.round(temp)}°C
          </text>
        </g>
      )}
    </g>
  );
};

export const FuseSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [p1, p2] = pins;
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const bodyLen = Math.min(Math.max(dist - 10, 26), 46);
  const half = bodyLen / 2;
  const ratedA = Number(component.properties.ratedCurrent ?? 0.25);
  const ratedLabel = ratedA >= 1 ? `${ratedA.toFixed(ratedA % 1 === 0 ? 0 : 1)}A` : `${Math.round(ratedA * 1000)}mA`;

  return (
    <g>
      <PinLead x1={p1.x} y1={p1.y} x2={cx} y2={cy} />
      <PinLead x1={p2.x} y1={p2.y} x2={cx} y2={cy} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <rect x={-half} y={-5.5} width={bodyLen} height={13} rx={3} fill="rgba(0,0,0,0.34)" />
        )}
        {/* Borosilicate clear glass cartridge */}
        <rect
          x={-half + 6}
          y={-5.5}
          width={bodyLen - 12}
          height={11}
          rx={1.5}
          fill="rgba(226, 232, 240, 0.24)"
          stroke="#94A3B8"
          strokeWidth={0.85}
        />
        {/* Fine metallic tungsten filament wire inside glass */}
        <line
          x1={-half + 6}
          y1={0}
          x2={half - 6}
          y2={0}
          stroke="#E2E8F0"
          strokeWidth={1.15}
          strokeDasharray="0"
        />
        {/* Specular glass reflection */}
        <line
          x1={-half + 8}
          y1={-3.2}
          x2={half - 8}
          y2={-3.2}
          stroke="#FFFFFF"
          strokeWidth={1.2}
          strokeLinecap="round"
          opacity={0.55}
        />
        {/* Machined nickel-plated end caps */}
        <rect
          x={-half}
          y={-6.2}
          width={8}
          height={12.4}
          rx={1.8}
          fill="url(#protolab-metal-cap)"
          stroke="#475569"
          strokeWidth={0.8}
        />
        <rect
          x={half - 8}
          y={-6.2}
          width={8}
          height={12.4}
          rx={1.8}
          fill="url(#protolab-metal-cap)"
          stroke="#475569"
          strokeWidth={0.8}
        />
      </g>

      {!isGhost && (
        <text
          x={cx}
          y={cy + 14.5}
          textAnchor="middle"
          fontSize={6.6}
          fontWeight={600}
          fontFamily="var(--font-mono)"
          fill="var(--bb-silk)"
          opacity={0.85}
          style={{ pointerEvents: 'none' }}
        >
          {ratedLabel}
        </text>
      )}
    </g>
  );
};
