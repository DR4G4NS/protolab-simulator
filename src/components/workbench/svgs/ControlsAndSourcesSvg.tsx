import React from 'react';
import { ComponentSvgProps } from './PassivesSvg';

export const PushbuttonSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
  onUpdateProperty,
}) => {
  if (pins.length < 4) return null;
  const xs = pins.map((p) => p.x);
  const ys = pins.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const pressed = Boolean(component.properties.pressed);

  const handleDown = (e: React.PointerEvent<SVGGElement>) => {
    if (isGhost || !onUpdateProperty) return;
    e.stopPropagation();
    if (e.shiftKey) {
      // Shift+click toggles latched state
      onUpdateProperty('pressed', !pressed);
      return;
    }
    onUpdateProperty('pressed', true);
    const release = () => {
      onUpdateProperty('pressed', false);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  };

  return (
    <g>
      {/* 4 bent metallic gull-wing legs */}
      {pins.map((p) => (
        <g key={p.id}>
          <line
            x1={p.x}
            y1={p.y}
            x2={cx + (p.x > cx ? 14 : -14)}
            y2={cy + (p.y > cy ? 14 : -14)}
            stroke="#b3c2ca"
            strokeWidth={2.8}
            strokeLinecap="round"
          />
          <circle cx={p.x} cy={p.y} r={2.6} fill="#94A3B8" stroke="#334155" strokeWidth={0.8} />
        </g>
      ))}

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && (
          <rect x={-19} y={-19} width={38} height={38} rx={4.5} fill="rgba(0,0,0,0.45)" transform="translate(0, 3)" />
        )}
        {/* Dark molded base */}
        <rect x={-19} y={-19} width={38} height={38} rx={3.5} fill="#1A1A1A" stroke="#555555" strokeWidth={1.1} />
        {/* Brushed stainless-steel top bezel */}
        <rect
          x={-16.5}
          y={-16.5}
          width={33}
          height={33}
          rx={3.5}
          fill="url(#protolab-metal-cap)"
          stroke="#64748B"
          strokeWidth={0.85}
        />
        {/* 4 corner plastic heat-staked rivets */}
        {[
          [-12, -12],
          [12, -12],
          [-12, 12],
          [12, 12],
        ].map(([rx, ry], idx) => (
          <circle key={idx} cx={rx} cy={ry} r={2.3} fill="#1E293B" stroke="#475569" strokeWidth={0.6} />
        ))}

        {/* Tactile actuator button */}
        <g
          onPointerDown={handleDown}
          style={{ cursor: isGhost ? 'default' : 'pointer' }}
        >
          <circle cx={0} cy={pressed ? 0.5 : 2} r={10.5} fill="rgba(0,0,0,0.5)" />
          <circle
            cx={0}
            cy={pressed ? 0.8 : 0}
            r={pressed ? 9.6 : 10.2}
            fill={pressed ? '#06B6D4' : '#262B36'}
            stroke={pressed ? '#67E8F9' : '#475569'}
            strokeWidth={1.1}
          />
          <circle
            cx={0}
            cy={pressed ? 0.8 : 0}
            r={6.4}
            fill={pressed ? '#0891B2' : '#181B22'}
            stroke={pressed ? '#A5F3FC' : '#334155'}
            strokeWidth={0.7}
          />
        </g>
      </g>
    </g>
  );
};

export const SwitchSpdtSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
  onUpdateProperty,
}) => {
  if (pins.length < 3) return null;
  const [pA, pCom, pB] = pins;
  const cx = pCom.x;
  const cy = pCom.y;
  const angle = (Math.atan2(pB.y - pA.y, pB.x - pA.x) * 180) / Math.PI;
  const state = (component.properties.switchState as 'A' | 'B' | undefined) ?? 'A';
  const isB = state === 'B';
  const canToggle = !isGhost && Boolean(onUpdateProperty);
  const toggle = () => onUpdateProperty?.('switchState', isB ? 'A' : 'B');

  const handleToggle = (e: React.PointerEvent<SVGGElement>) => {
    if (!canToggle || e.button !== 0) return;
    e.stopPropagation();
    toggle();
  };

  return (
    <g>
      {pins.map((p) => (
        <g key={p.id}>
          <circle cx={p.x} cy={p.y} r={2.5} fill="#94A3B8" stroke="#334155" strokeWidth={0.8} />
        </g>
      ))}

      <g
        transform={`translate(${cx}, ${cy}) rotate(${angle})`}
        onPointerDown={handleToggle}
        className="workbench-switch-control"
        role={canToggle ? 'button' : undefined}
        tabIndex={canToggle ? 0 : undefined}
        aria-label={canToggle ? `${component.label}, posición ${state}. Cambiar de posición` : undefined}
        onKeyDown={(event) => {
          if (!canToggle || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          event.stopPropagation();
          toggle();
        }}
        style={{ cursor: canToggle ? 'pointer' : 'default' }}
      >
        {!isGhost && (
          <rect x={-23} y={-9} width={46} height={18} rx={3} fill="rgba(0,0,0,0.45)" transform="translate(0, 2.5)" />
        )}
        {/* Metallic housing */}
        <rect
          x={-23}
          y={-9}
          width={46}
          height={18}
          rx={3}
          fill="url(#protolab-metal-cap)"
          stroke="#475569"
          strokeWidth={1}
        />
        {/* Recessed dark track */}
        <rect x={-16} y={-4.8} width={32} height={9.6} rx={2} fill="#0F172A" stroke="#334155" strokeWidth={0.7} />

        {/* Active side indicator dot */}
        <circle cx={-19.5} cy={0} r={1.6} fill={!isB ? '#10B981' : '#475569'} />
        <circle cx={19.5} cy={0} r={1.6} fill={isB ? '#F59E0B' : '#475569'} />

        {/* Knurled tactile slider knob */}
        <g transform={`translate(${isB ? 6 : -6}, 0)`}>
          <rect
            x={-8}
            y={-6.5}
            width={16}
            height={13}
            rx={2}
            fill="#1E293B"
            stroke={isB ? '#F59E0B' : '#10B981'}
            strokeWidth={1.1}
          />
          <line x1={-3.5} y1={-4} x2={-3.5} y2={4} stroke="#64748B" strokeWidth={1} />
          <line x1={0} y1={-4} x2={0} y2={4} stroke="#94A3B8" strokeWidth={1} />
          <line x1={3.5} y1={-4} x2={3.5} y2={4} stroke="#64748B" strokeWidth={1} />
        </g>
      </g>
    </g>
  );
};

export const DipSwitch4Svg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
  onUpdateProperty,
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
  const states: [boolean, boolean, boolean, boolean] = Array.isArray(component.properties.dipStates)
    ? [
        Boolean(component.properties.dipStates[0]),
        Boolean(component.properties.dipStates[1]),
        Boolean(component.properties.dipStates[2]),
        Boolean(component.properties.dipStates[3]),
      ]
    : [true, false, false, false];

  const boxW = maxX - minX + 18;
  const boxH = maxY - minY - 6;

  const toggleIndex = (idx: number, e: React.PointerEvent<SVGGElement>) => {
    if (isGhost || !onUpdateProperty) return;
    e.stopPropagation();
    const next: [boolean, boolean, boolean, boolean] = [...states] as [boolean, boolean, boolean, boolean];
    next[idx] = !next[idx];
    onUpdateProperty('dipStates', next);
  };

  return (
    <g>
      {/* Brushed silver pins */}
      {pins.map((p) => (
        <g key={p.id}>
          <rect
            x={p.x - 2.2}
            y={p.y < cy ? p.y - 1 : p.y - 7}
            width={4.4}
            height={8}
            rx={0.9}
            fill="url(#protolab-metal-lead)"
            stroke="#475569"
            strokeWidth={0.6}
          />
        </g>
      ))}

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && (
          <rect
            x={-boxW / 2}
            y={-boxH / 2 + 3}
            width={boxW}
            height={boxH}
            rx={3.5}
            fill="rgba(0,0,0,0.48)"
          />
        )}
        {/* Iconic industrial vermilion-red DIP housing */}
        <rect
          x={-boxW / 2}
          y={-boxH / 2}
          width={boxW}
          height={boxH}
          rx={3.5}
          fill="#B91C1C"
          stroke="#7F1D1D"
          strokeWidth={1.1}
        />
        <rect
          x={-boxW / 2 + 2}
          y={-boxH / 2 + 2}
          width={boxW - 4}
          height={boxH - 4}
          rx={2.5}
          fill="none"
          stroke="#EF4444"
          strokeOpacity={0.45}
          strokeWidth={0.8}
        />

        {/* Crisp white silkscreen ON + arrow */}
        <text
          x={-boxW / 2 + 7}
          y={-boxH / 2 + 8.5}
          fontSize={5.8}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#FEF2F2"
        >
          ON ▲
        </text>

        {/* 4 individually clickable miniature white rockers */}
        {[0, 1, 2, 3].map((i) => {
          const sx = (i - 1.5) * 18;
          const isOn = states[i];
          return (
            <g
              key={i}
              transform={`translate(${sx}, 0)`}
              onPointerDown={(e) => toggleIndex(i, e)}
              style={{ cursor: isGhost ? 'default' : 'pointer' }}
            >
              {/* Recessed switch well */}
              <rect
                x={-5.2}
                y={-11.5}
                width={10.4}
                height={23}
                rx={1.8}
                fill="#1E1B18"
                stroke="#7F1D1D"
                strokeWidth={0.7}
              />
              {/* White rocker actuator */}
              <rect
                x={-4}
                y={isOn ? -10 : 1}
                width={8}
                height={9}
                rx={1.2}
                fill={isOn ? '#FFFFFF' : '#CBD5E1'}
                stroke={isOn ? '#10B981' : '#64748B'}
                strokeWidth={0.9}
              />
              {/* Tiny channel number below */}
              <text
                x={0}
                y={boxH / 2 - 3.5}
                textAnchor="middle"
                fontSize={6.2}
                fontWeight={700}
                fontFamily="var(--font-mono)"
                fill="#FEE2E2"
              >
                {i + 1}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
};

export const Battery9VSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pPos, pNeg] = pins;
  const cx = (pPos.x + pNeg.x) / 2;
  const cy = (pPos.y + pNeg.y) / 2;
  const angle = (Math.atan2(pNeg.y - pPos.y, pNeg.x - pPos.x) * 180) / Math.PI;
  const voltage = Number(component.properties.voltage ?? 9);

  return (
    <g>
      {/* Polarized wire leads into holes */}
      <line x1={pPos.x} y1={pPos.y} x2={cx} y2={cy} stroke="#EF4444" strokeWidth={2.8} strokeLinecap="round" />
      <line x1={pNeg.x} y1={pNeg.y} x2={cx} y2={cy} stroke="#1E293B" strokeWidth={2.8} strokeLinecap="round" />
      <circle cx={pPos.x} cy={pPos.y} r={2.8} fill="#EF4444" stroke="#7F1D1D" strokeWidth={0.8} />
      <circle cx={pNeg.x} cy={pNeg.y} r={2.8} fill="#334155" stroke="#0F172A" strokeWidth={0.8} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <rect x={-23} y={-14} width={46} height={28} rx={5} fill="rgba(0,0,0,0.48)" transform="translate(0, 3)" />
        )}
        {/* Industrial matte dark casing + iconic copper/amber top collar */}
        <rect x={-23} y={-14} width={46} height={28} rx={4} fill="#1A1A1A" stroke="#555555" strokeWidth={1.15} />
        <path
          d="M -23 -9 A 5 5 0 0 1 -18 -14 H -8 V 14 H -18 A 5 5 0 0 1 -23 9 Z"
          fill="url(#protolab-copper-coil)"
        />
        <text x={-15.5} y={3} textAnchor="middle" fontSize={8.5} fontWeight={800} fill="#1C1917">
          +
        </text>
        <text x={17} y={3} textAnchor="middle" fontSize={9} fontWeight={800} fill="#94A3B8">
          −
        </text>
        <text
          x={3}
          y={-1.5}
          textAnchor="middle"
          fontSize={8.2}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#F8FAFC"
        >
          {voltage.toFixed(1)}V
        </text>
        <text
          x={3}
          y={8}
          textAnchor="middle"
          fontSize={5.5}
          fontWeight={600}
          fontFamily="var(--font-mono)"
          fill="#94A3B8"
          letterSpacing={0.6}
        >
          DC CELL
        </text>
      </g>
    </g>
  );
};

export const PowerRailSourceSvg: React.FC<ComponentSvgProps> = ({
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pPos, pNeg] = pins;
  const cx = (pPos.x + pNeg.x) / 2;
  const cy = (pPos.y + pNeg.y) / 2;
  const angle = (Math.atan2(pNeg.y - pPos.y, pNeg.x - pPos.x) * 180) / Math.PI;
  const voltage = telemetry?.voltageDrop ?? 0;
  const active = Math.abs(voltage) > 0.05;

  return (
    <g>
      <circle cx={pPos.x} cy={pPos.y} r={3} fill="#D97706" stroke="#78350F" strokeWidth={0.8} />
      <circle cx={pNeg.x} cy={pNeg.y} r={3} fill="#D97706" stroke="#78350F" strokeWidth={0.8} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <rect x={-23} y={-12} width={46} height={24} rx={4} fill="rgba(0,0,0,0.45)" transform="translate(0, 2.5)" />
        )}
        {/* Precision matte PCB header module */}
        <rect x={-23} y={-12} width={46} height={24} rx={3.5} fill="#141414" stroke="#555555" strokeWidth={1.15} />
        <rect x={-21} y={-10} width={42} height={20} rx={2.5} fill="none" stroke="#1E293B" strokeWidth={0.8} />

        {/* Gold plated terminal rings */}
        <circle cx={-16} cy={0} r={3.5} fill="#EF4444" stroke="#FCD34D" strokeWidth={1} />
        <circle cx={16} cy={0} r={3.5} fill="#1E293B" stroke="#FCD34D" strokeWidth={1} />

        {/* Live status LED */}
        <circle
          cx={0}
          cy={-5.5}
          r={2.3}
          fill={active ? '#10B981' : '#334155'}
        />
        <text
          x={0}
          y={5.5}
          textAnchor="middle"
          fontSize={6.8}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#E2E8F0"
        >
          PSU
        </text>
      </g>
    </g>
  );
};

export const FuncGenSourceSvg: React.FC<ComponentSvgProps> = ({
  pins,
  telemetry,
  isGhost,
}) => {
  if (pins.length < 2) return null;
  const [pOut, pGnd] = pins;
  const cx = (pOut.x + pGnd.x) / 2;
  const cy = (pOut.y + pGnd.y) / 2;
  const angle = (Math.atan2(pGnd.y - pOut.y, pGnd.x - pOut.x) * 180) / Math.PI;
  const active = telemetry ? Math.abs(telemetry.voltageDrop) > 0.01 || Math.abs(telemetry.current) > 1e-6 : false;

  return (
    <g>
      <circle cx={pOut.x} cy={pOut.y} r={3} fill="#06B6D4" stroke="#164E63" strokeWidth={0.8} />
      <circle cx={pGnd.x} cy={pGnd.y} r={3} fill="#475569" stroke="#0F172A" strokeWidth={0.8} />

      <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
        {!isGhost && (
          <rect x={-24} y={-13} width={48} height={26} rx={4.5} fill="rgba(0,0,0,0.45)" transform="translate(0, 2.5)" />
        )}
        {/* Precision BNC-to-pin signal terminal header */}
        <rect x={-24} y={-13} width={48} height={26} rx={4.5} fill="#0F172A" stroke="#0891B2" strokeWidth={1.1} />

        {/* Mini BNC coax turret visual */}
        <circle cx={-15} cy={0} r={4.2} fill="url(#protolab-metal-cap)" stroke="#64748B" strokeWidth={0.8} />
        <circle cx={-15} cy={0} r={1.8} fill="#F59E0B" />

        {/* Sine wave icon */}
        <path
          d="M -6 0 C -4 -5, -1 -5, 1 0 C 3 5, 6 5, 8 0"
          fill="none"
          stroke={active ? '#22D3EE' : '#64748B'}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        <text
          x={1}
          y={9}
          textAnchor="middle"
          fontSize={5.8}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#67E8F9"
        >
          AWG
        </text>

        {/* GND lug */}
        <circle cx={16} cy={0} r={3.2} fill="#1E293B" stroke="#94A3B8" strokeWidth={0.9} />
      </g>
    </g>
  );
};

export const RelaySpdtSvg: React.FC<ComponentSvgProps> = ({
  component,
  pins,
  isSelected,
  isHovered,
  isGhost,
}) => {
  if (pins.length < 5) return null;
  const xs = pins.map((p) => p.x);
  const ys = pins.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const boxW = maxX - minX + 18;
  const boxH = maxY - minY - 4;
  const coilV = Number(component.properties.coilVoltage ?? 5);

  return (
    <g>
      {/* Brushed silver relay pins */}
      {pins.map((p) => (
        <g key={p.id}>
          <rect
            x={p.x - 2.4}
            y={p.y < cy ? p.y - 1 : p.y - 7}
            width={4.8}
            height={8}
            rx={0.9}
            fill="url(#protolab-metal-lead)"
            stroke="#475569"
            strokeWidth={0.6}
          />
        </g>
      ))}

      <g transform={`translate(${cx}, ${cy})`}>
        {!isGhost && (
          <rect
            x={-boxW / 2}
            y={-boxH / 2 + 3.5}
            width={boxW}
            height={boxH}
            rx={4}
            fill="rgba(0,0,0,0.48)"
          />
        )}
        {/* Iconic industrial cobalt-blue relay enclosure */}
        <rect
          x={-boxW / 2}
          y={-boxH / 2}
          width={boxW}
          height={boxH}
          rx={4}
          fill="url(#protolab-relay-body)"
          stroke={isSelected ? '#FF5C1A' : '#1D4ED8'}
          strokeWidth={isSelected ? 1.5 : 1.1}
        />
        <rect
          x={-boxW / 2 + 2.5}
          y={-boxH / 2 + 2.5}
          width={boxW - 5}
          height={boxH - 5}
          rx={2.5}
          fill="none"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth={0.75}
        />

        {/* Crisp white silkscreen schematic & rating */}
        <text
          x={-boxW / 2 + 12}
          y={-boxH / 2 + 12}
          fontSize={7.2}
          fontWeight={700}
          fontFamily="var(--font-mono)"
          fill="#EFF6FF"
        >
          SRD-{coilV}VDC
        </text>
        <text
          x={-boxW / 2 + 12}
          y={-boxH / 2 + 21}
          fontSize={5.4}
          fontWeight={600}
          fontFamily="var(--font-mono)"
          fill="#BFDBFE"
        >
          SPDT · 10A
        </text>

        {/* Coil symbol on left */}
        <rect
          x={-boxW / 2 + 8}
          y={6}
          width={14}
          height={10}
          rx={1.5}
          fill="none"
          stroke="#DBEAFE"
          strokeWidth={1}
        />
        <line x1={-boxW / 2 + 8} y1={16} x2={-boxW / 2 + 22} y2={6} stroke="#DBEAFE" strokeWidth={0.9} />

        {/* Contact terminals schematic on right (live switched arm drawn at 60fps on LiveOverlayCanvas) */}
        <circle cx={4} cy={10} r={2} fill="#EFF6FF" />
        <circle cx={24} cy={4} r={2} fill="#93C5FD" />
        <circle cx={24} cy={16} r={2} fill="#FDE68A" />
        <text x={31} y={6} fontSize={5.2} fontFamily="var(--font-mono)" fill="#BFDBFE">
          NC
        </text>
        <text x={31} y={18} fontSize={5.2} fontFamily="var(--font-mono)" fill="#FDE68A">
          NO
        </text>
      </g>

      {/* Hover/select pin labels */}
      {!isGhost && (isHovered || isSelected) && (
        <g style={{ pointerEvents: 'none' }}>
          {pins.map((p) => {
            const isTop = p.y < cy;
            return (
              <g key={p.id} transform={`translate(${p.x}, ${isTop ? p.y - 12 : p.y + 13})`}>
                <rect x={-11} y={-6} width={22} height={11} rx={3} fill="rgba(16,17,20,0.94)" stroke="#FF5C1A" strokeWidth={0.75} />
                <text x={0} y={2.3} textAnchor="middle" fontSize={6} fontWeight={700} fontFamily="var(--font-mono)" fill="#F2EFE9">
                  {p.name}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
};
