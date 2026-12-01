import React from 'react';
import { ComponentType } from '../../../types/circuit';
import { ComponentSvgProps } from './PassivesSvg';

interface IcSpec {
  marking: string;
  sublabel: string;
  dateCode: string;
}

const IC_SPECS: Partial<Record<ComponentType, IcSpec>> = {
  ic_555: { marking: 'NE555P', sublabel: 'TIMER', dateCode: 'TI 48A' },
  ic_lm358: { marking: 'LM358N', sublabel: 'DUAL OP-AMP', dateCode: 'ST 24K' },
  ic_74hc00: { marking: 'SN74HC00N', sublabel: 'QUAD NAND', dateCode: 'HC 74' },
  ic_74hc08: { marking: 'SN74HC08N', sublabel: 'QUAD AND', dateCode: 'HC 74' },
  ic_74hc32: { marking: 'SN74HC32N', sublabel: 'QUAD OR', dateCode: 'HC 74' },
  ic_74hc04: { marking: 'SN74HC04N', sublabel: 'HEX INV', dateCode: 'HC 74' },
  ic_74hc74: { marking: '74HC74', sublabel: 'DUAL D-TYPE', dateCode: 'HC 74' },
  ic_74hc86: { marking: 'SN74HC86N', sublabel: 'QUAD XOR', dateCode: 'HC 74' },
};

export const DipIcSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  telemetry,
  isSelected,
  isHovered,
  isGhost,
}) => {
  if (pins.length < 8) return null;
  const xs = pins.map((p) => p.x);
  const ys = pins.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const bodyW = maxX - minX + 16;
  const bodyH = maxY - minY - 10; // sits snugly across rows e..f while exposing silver pin shoulders
  const rotated180 = component.rotation === 180;
  const spec = IC_SPECS[component.type] ?? {
    marking: component.label,
    sublabel: 'DIP IC',
    dateCode: 'PL',
  };

  return (
    <g>
      {/* Brushed silver gull-wing IC pins seated into rows e and f */}
      {pins.map((p) => {
        const isTop = p.y < cy;
        const v = telemetry?.pinVoltages?.[p.id];
        const isHigh = v !== undefined && v > 2.4;
        return (
          <g key={p.id}>
            {/* Wide pin shoulder near body */}
            <rect
              x={p.x - 3.2}
              y={isTop ? p.y + 1.5 : p.y - 8.5}
              width={6.4}
              height={7}
              rx={0.8}
              fill="url(#protolab-metal-lead)"
              stroke="#475569"
              strokeWidth={0.55}
            />
            {/* Narrow pin tip entering socket */}
            <rect
              x={p.x - 1.8}
              y={p.y - 2}
              width={3.6}
              height={4}
              rx={0.6}
              fill="#CBD5E1"
              stroke="#334155"
              strokeWidth={0.55}
            />
            {/* Subtle live logic/voltage micro-dot when hovered or selected */}
            {!isGhost && (isHovered || isSelected) && v !== undefined && (
              <circle
                cx={p.x}
                cy={isTop ? cy - bodyH / 2 + 4 : cy + bodyH / 2 - 4}
                r={1.7}
                fill={isHigh ? '#10B981' : '#475569'}
              />
            )}
          </g>
        );
      })}

      {/* Machined #1a1a1a DIP silicon package with crisp 1px #444748 contrast border */}
      <g transform={`translate(${cx}, ${cy})`}>
        {/* Outer machined edge */}
        <rect
          x={-bodyW / 2}
          y={-bodyH / 2}
          width={bodyW}
          height={bodyH}
          rx={2.5}
          fill="#1A1A1A"
          stroke={isSelected ? '#FFFFFF' : '#444748'}
          strokeWidth={isSelected ? 1.4 : 1.1}
        />

        {/* Inner top matte molded plateau */}
        <rect
          x={-bodyW / 2 + 2.5}
          y={-bodyH / 2 + 2.5}
          width={bodyW - 5}
          height={bodyH - 5}
          rx={1.5}
          fill="#141414"
          stroke="#2E2E2E"
          strokeWidth={0.75}
        />

        {/* Pin-1 semicircular notch & dimple dot */}
        <g transform={rotated180 ? 'rotate(180)' : undefined}>
          <path
            d={`M ${-bodyW / 2} -6 A 6 6 0 0 1 ${-bodyW / 2} 6 Z`}
            fill="#050505"
            stroke="#444748"
            strokeWidth={0.85}
          />
          {/* Molded Pin-1 orientation dimple (bottom-left of notch = Pin 1) */}
          <circle
            cx={-bodyW / 2 + 8}
            cy={bodyH / 2 - 8}
            r={2.5}
            fill="#050505"
            stroke="#8E9192"
            strokeWidth={0.8}
          />
        </g>

        {/* Stark #ffffff laser-etched silkscreen part marking */}
        <text
          x={2}
          y={-2}
          textAnchor="middle"
          fontSize={pins.length >= 14 ? 9.5 : 8.5}
          fontWeight={600}
          fontFamily="var(--font-mono)"
          fill="#FFFFFF"
          letterSpacing={0.6}
        >
          {spec.marking}
        </text>
        <text
          x={2}
          y={8}
          textAnchor="middle"
          fontSize={5.8}
          fontWeight={500}
          fontFamily="var(--font-mono)"
          fill="#888888"
          letterSpacing={0.5}
        >
          {spec.sublabel} · {spec.dateCode}
        </text>
      </g>

      {/* Clean non-overlapping floating pinout badges aligned 1:1 with each pin on hover/select */}
      {!isGhost && (isHovered || isSelected) && (
        <g style={{ pointerEvents: 'none' }}>
          {pins.map((p) => {
            const isTop = p.y < cy;
            const badgeY = isTop ? p.y - 14 : p.y + 15;
            const v = telemetry?.pinVoltages?.[p.id];
            const isHigh = v !== undefined && v > 2.4;
            const shortName = p.name.length > 4 ? p.name.slice(0, 4) : p.name;
            return (
              <g key={p.id} transform={`translate(${p.x}, ${badgeY})`}>
                <rect
                  x={-8.2}
                  y={-7.5}
                  width={16.4}
                  height={15}
                  rx={2}
                  fill="#050505"
                  stroke={isHigh ? '#FFFFFF' : '#444748'}
                  strokeWidth={0.8}
                />
                <text
                  x={0}
                  y={-1.5}
                  textAnchor="middle"
                  fontSize={4.8}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="#888888"
                >
                  {p.id}
                </text>
                <text
                  x={0}
                  y={5}
                  textAnchor="middle"
                  fontSize={4.9}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="#FFFFFF"
                >
                  {shortName}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
};
