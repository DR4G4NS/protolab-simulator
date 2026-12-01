import React from 'react';
import { ComponentType } from '../../types/circuit';

interface ComponentThumbSvgProps {
  type: ComponentType;
  size?: number;
}

/**
 * Custom precision hardware miniature SVG icons for all 32 ProtoLab components.
 * Styled to match the Braun / Teenage Engineering / Keysight lab aesthetic.
 */
export const ComponentThumbSvg: React.FC<ComponentThumbSvgProps> = ({
  type,
  size = 42,
}) => {
  const h = Math.round(size * 0.62);
  return (
    <svg
      width={size}
      height={h}
      viewBox="0 0 56 34"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      {renderThumb(type)}
    </svg>
  );
};

function renderThumb(type: ComponentType): React.ReactNode {
  switch (type) {
    case 'resistor':
      return (
        <>
          <line x1="3" y1="17" x2="14" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="42" y1="17" x2="53" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="13" y="10" width="30" height="14" rx="4" fill="#D8BC90" stroke="#9A7E56" strokeWidth="1.2" />
          <rect x="17.5" y="10.5" width="3" height="13" fill="#DC2626" />
          <rect x="23" y="10.5" width="3" height="13" fill="#DC2626" />
          <rect x="28.5" y="10.5" width="3" height="13" fill="#78350F" />
          <rect x="35.5" y="10.5" width="2.5" height="13" fill="#D97706" />
        </>
      );

    case 'potentiometer':
      return (
        <>
          <line x1="18" y1="26" x2="18" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="28" y1="26" x2="28" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="38" y1="26" x2="38" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="13" y="5" width="30" height="22" rx="4" fill="#2563EB" stroke="#1E40AF" strokeWidth="1.2" />
          <circle cx="28" cy="16" r="7.5" fill="#ECEAE4" stroke="#52535A" strokeWidth="1.2" />
          <line x1="28" y1="16" x2="33" y2="11" stroke="#FF5C1A" strokeWidth="2.3" strokeLinecap="round" />
        </>
      );

    case 'capacitor_ceramic':
      return (
        <>
          <line x1="22" y1="22" x2="22" y2="31" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="34" y1="22" x2="34" y2="31" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="28" cy="13.5" rx="11" ry="9" fill="#D97706" stroke="#92400E" strokeWidth="1.2" />
          <text x="28" y="16" textAnchor="middle" fontSize="7" fontWeight="700" fill="#FEF3C7" fontFamily="monospace">
            104
          </text>
        </>
      );

    case 'capacitor_electrolytic':
      return (
        <>
          <line x1="22" y1="25" x2="22" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="34" y1="25" x2="34" y2="31" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="16" y="5" width="24" height="21" rx="3" fill="#202228" stroke="#52535A" strokeWidth="1.2" />
          <rect x="33" y="5.6" width="6.4" height="19.8" rx="1.5" fill="#D4D4D8" />
          <ellipse cx="28" cy="5.5" rx="11.5" ry="2.5" fill="#A1A1AA" />
          <text x="36.2" y="18" textAnchor="middle" fontSize="8" fontWeight="700" fill="#18191D">
            −
          </text>
          <text x="22" y="18" textAnchor="middle" fontSize="8" fontWeight="700" fill="#A1A1AA">
            +
          </text>
        </>
      );

    case 'inductor':
      return (
        <>
          <line x1="4" y1="18" x2="11" y2="18" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="45" y1="18" x2="52" y2="18" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <path
            d="M11 18 C11 9, 19.5 9, 19.5 18 C19.5 9, 28 9, 28 18 C28 9, 36.5 9, 36.5 18 C36.5 9, 45 9, 45 18"
            stroke="#EA580C"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
          <line x1="12" y1="23" x2="44" y2="23" stroke="#71717A" strokeWidth="1.5" strokeLinecap="round" />
        </>
      );

    case 'fuse':
      return (
        <>
          <line x1="3" y1="17" x2="11" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="45" y1="17" x2="53" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="10" y="10.5" width="8" height="13" rx="1.5" fill="#D4D4D8" stroke="#71717A" strokeWidth="1.1" />
          <rect x="38" y="10.5" width="8" height="13" rx="1.5" fill="#D4D4D8" stroke="#71717A" strokeWidth="1.1" />
          <rect x="18" y="11.5" width="20" height="11" fill="rgba(255,250,240,0.14)" stroke="#A1A1AA" strokeWidth="1" />
          <path d="M18 17 Q23 14.5 28 17 T38 17" stroke="#FF5C1A" strokeWidth="1.6" fill="none" />
        </>
      );

    case 'ldr':
      return (
        <>
          <line x1="22" y1="24" x2="22" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="34" y1="24" x2="34" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <circle cx="28" cy="14" r="10.5" fill="#E7E5E4" stroke="#A8A29E" strokeWidth="1.3" />
          <path
            d="M21 11 H35 L21 14.5 H35 L21 18 H35"
            stroke="#B45309"
            strokeWidth="1.5"
            fill="none"
            strokeLinejoin="round"
          />
          <path d="M9 6 L14 11 M12 4 L17 9" stroke="#EAB308" strokeWidth="1.3" strokeLinecap="round" />
        </>
      );

    case 'thermistor':
      return (
        <>
          <line x1="22" y1="23" x2="22" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="34" y1="23" x2="34" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <circle cx="28" cy="14" r="9.5" fill="#15803D" stroke="#166534" strokeWidth="1.2" />
          <text x="28" y="16.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#DCFCE7" fontFamily="monospace">
            NTC
          </text>
        </>
      );

    case 'led':
      return (
        <>
          <line x1="23" y1="23" x2="23" y2="32" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="33" y1="23" x2="33" y2="30" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <path d="M19 22 V13 A9 9 0 0 1 37 13 V22 Z" fill="#EF4444" stroke="#991B1B" strokeWidth="1.2" />
          <rect x="17.5" y="21" width="21" height="3" rx="1" fill="#DC2626" />
          <ellipse cx="25" cy="11" rx="2.5" ry="4" fill="rgba(255,255,255,0.45)" transform="rotate(-18 25 11)" />
        </>
      );

    case 'led_rgb':
      return (
        <>
          <line x1="17" y1="23" x2="17" y2="31" stroke="#9CA3AF" strokeWidth="1.7" />
          <line x1="24" y1="23" x2="24" y2="32" stroke="#9CA3AF" strokeWidth="1.7" />
          <line x1="31" y1="23" x2="31" y2="31" stroke="#9CA3AF" strokeWidth="1.7" />
          <line x1="38" y1="23" x2="38" y2="31" stroke="#9CA3AF" strokeWidth="1.7" />
          <path d="M18 22 V13 A10 10 0 0 1 38 13 V22 Z" fill="#F4F4F5" stroke="#71717A" strokeWidth="1.2" />
          <circle cx="24" cy="15" r="2.6" fill="#EF4444" />
          <circle cx="28" cy="12" r="2.6" fill="#10B981" />
          <circle cx="32" cy="15" r="2.6" fill="#3B82F6" />
          <rect x="16.5" y="21" width="23" height="3" rx="1" fill="#D4D4D8" />
        </>
      );

    case 'diode':
      return (
        <>
          <line x1="4" y1="17" x2="15" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="41" y1="17" x2="52" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="14" y="10.5" width="28" height="13" rx="2.5" fill="#202228" stroke="#52535A" strokeWidth="1.2" />
          <rect x="35" y="11" width="4" height="12" fill="#D4D4D8" />
        </>
      );

    case 'zener':
      return (
        <>
          <line x1="4" y1="17" x2="15" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <line x1="41" y1="17" x2="52" y2="17" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" />
          <rect x="14" y="10.5" width="28" height="13" rx="3" fill="#EA580C" stroke="#9A3412" strokeWidth="1.2" />
          <rect x="35" y="11" width="4" height="12" fill="#111215" />
        </>
      );

    case 'bjt_npn':
    case 'bjt_pnp':
    case 'mosfet_n': {
      const badge = type === 'bjt_npn' ? 'NPN' : type === 'bjt_pnp' ? 'PNP' : 'FET';
      const accent = type === 'mosfet_n' ? '#FF5C1A' : type === 'bjt_pnp' ? '#EAB308' : '#D4D4D8';
      return (
        <>
          <line x1="20" y1="22" x2="20" y2="32" stroke="#9CA3AF" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="28" y1="22" x2="28" y2="32" stroke="#9CA3AF" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="36" y1="22" x2="36" y2="32" stroke="#9CA3AF" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M16 22 V12 C16 6.5, 40 6.5, 40 12 V22 Z" fill="#202228" stroke="#52535A" strokeWidth="1.2" />
          <text x="28" y="17.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={accent} fontFamily="monospace">
            {badge}
          </text>
        </>
      );
    }

    case 'seven_segment':
      return (
        <>
          <rect x="16" y="3" width="24" height="28" rx="2.5" fill="#111215" stroke="#52535A" strokeWidth="1.2" />
          <line x1="23" y1="8" x2="31" y2="8" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="32.5" y1="9.5" x2="32" y2="15.5" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="31.5" y1="18.5" x2="31" y2="24.5" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="22" y1="26" x2="30" y2="26" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="22.5" y1="9.5" x2="22" y2="15.5" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="21.5" y1="18.5" x2="21" y2="24.5" stroke="#3F3F46" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="23" y1="17" x2="30.5" y2="17" stroke="#EF4444" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="35.5" cy="26" r="1.4" fill="#EF4444" />
        </>
      );

    case 'buzzer':
      return (
        <>
          <circle cx="28" cy="17" r="12.5" fill="#202228" stroke="#52535A" strokeWidth="1.3" />
          <circle cx="28" cy="17" r="4.5" fill="#101114" stroke="#71717A" strokeWidth="1" />
          <text x="19" y="13" fontSize="6.5" fontWeight="700" fill="#A1A1AA">
            +
          </text>
          <path d="M43 12 Q46.5 17 43 22 M46.5 9.5 Q51 17 46.5 24.5" stroke="#FF5C1A" strokeWidth="1.4" strokeLinecap="round" />
        </>
      );

    case 'dc_motor':
      return (
        <>
          <line x1="4" y1="14" x2="12" y2="14" stroke="#EF4444" strokeWidth="1.9" strokeLinecap="round" />
          <line x1="4" y1="20" x2="12" y2="20" stroke="#71717A" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="29" cy="17" r="12.5" fill="#A1A1AA" stroke="#52535A" strokeWidth="1.3" />
          <circle cx="29" cy="17" r="9.5" fill="#202228" />
          {/* Rotor blades */}
          <path d="M29 17 L29 9.5 M29 17 L35.5 20.8 M29 17 L22.5 20.8" stroke="#E4E4E7" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="29" cy="17" r="3" fill="#FF5C1A" />
        </>
      );

    case 'relay_spdt':
      return (
        <>
          <line x1="17" y1="4" x2="17" y2="8" stroke="#D4D4D8" strokeWidth="1.8" />
          <line x1="39" y1="4" x2="39" y2="8" stroke="#D4D4D8" strokeWidth="1.8" />
          <line x1="17" y1="26" x2="17" y2="30" stroke="#D4D4D8" strokeWidth="1.8" />
          <line x1="28" y1="26" x2="28" y2="30" stroke="#D4D4D8" strokeWidth="1.8" />
          <line x1="39" y1="26" x2="39" y2="30" stroke="#D4D4D8" strokeWidth="1.8" />
          <rect x="12" y="7.5" width="32" height="19" rx="2.5" fill="#1D4ED8" stroke="#1E3A8A" strokeWidth="1.2" />
          <rect x="16" y="13" width="7" height="8" rx="1" stroke="#DBEAFE" strokeWidth="1.1" fill="none" />
          <path d="M27 17 L36 12.5 M36 21.5 H40" stroke="#FF5C1A" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="27" cy="17" r="1.4" fill="#DBEAFE" />
        </>
      );

    case 'pushbutton':
      return (
        <>
          <rect x="16" y="6" width="24" height="22" rx="3" fill="#D4D4D8" stroke="#71717A" strokeWidth="1.2" />
          <circle cx="28" cy="17" r="6.5" fill="#202228" stroke="#111215" strokeWidth="1.2" />
          <circle cx="28" cy="17" r="4" fill="#FF5C1A" />
          <circle cx="19" cy="9" r="1.2" fill="#52535A" />
          <circle cx="37" cy="9" r="1.2" fill="#52535A" />
          <circle cx="19" cy="25" r="1.2" fill="#52535A" />
          <circle cx="37" cy="25" r="1.2" fill="#52535A" />
        </>
      );

    case 'switch_spdt':
      return (
        <>
          <line x1="19" y1="24" x2="19" y2="31" stroke="#9CA3AF" strokeWidth="1.8" />
          <line x1="28" y1="24" x2="28" y2="31" stroke="#9CA3AF" strokeWidth="1.8" />
          <line x1="37" y1="24" x2="37" y2="31" stroke="#9CA3AF" strokeWidth="1.8" />
          <rect x="13" y="10" width="30" height="14" rx="2.5" fill="#27282E" stroke="#52535A" strokeWidth="1.2" />
          <rect x="17" y="5" width="9" height="6" rx="1.5" fill="#F2EFE9" stroke="#52535A" strokeWidth="1" />
        </>
      );

    case 'dip_switch_4':
      return (
        <>
          <rect x="11" y="7" width="34" height="20" rx="2.5" fill="#DC2626" stroke="#991B1B" strokeWidth="1.2" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={`translate(${14.5 + i * 7.5}, 10)`}>
              <rect x="0" y="0" width="5" height="14" rx="1" fill="#7F1D1D" />
              <rect x="0.6" y={i === 0 ? 1 : 7} width="3.8" height="6" rx="0.8" fill="#FAF9F6" />
            </g>
          ))}
        </>
      );

    case 'battery_9v':
      return (
        <>
          <rect x="14" y="8" width="28" height="21" rx="3" fill="#202228" stroke="#52535A" strokeWidth="1.2" />
          <rect x="14" y="8" width="28" height="7" rx="2" fill="#D97706" />
          <rect x="20" y="4" width="5" height="4" rx="1" fill="#D4D4D8" />
          <rect x="31" y="4" width="5" height="4" rx="1" fill="#D4D4D8" />
          <text x="28" y="24" textAnchor="middle" fontSize="8" fontWeight="700" fill="#F2EFE9" fontFamily="monospace">
            9V
          </text>
        </>
      );

    case 'power_rail_source':
      return (
        <>
          <rect x="10" y="6" width="36" height="22" rx="3.5" fill="#17181C" stroke="#EF4444" strokeWidth="1.3" />
          <circle cx="19" cy="17" r="4.5" fill="#EF4444" />
          <circle cx="37" cy="17" r="4.5" fill="#3B82F6" />
          <text x="19" y="19.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#FFF">
            +
          </text>
          <text x="37" y="19.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#FFF">
            −
          </text>
        </>
      );

    case 'func_gen_source':
      return (
        <>
          <rect x="8" y="6" width="40" height="22" rx="3" fill="#0A0A0A" stroke="#888888" strokeWidth="1.2" />
          <path
            d="M14 17 Q19 9 24 17 T34 17 T42 17"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case 'ic_555':
    case 'ic_lm358':
    case 'ic_74hc00':
    case 'ic_74hc08':
    case 'ic_74hc32':
    case 'ic_74hc04':
    case 'ic_74hc74':
    case 'ic_74hc86': {
      const is14 = type.startsWith('ic_74');
      const label =
        type === 'ic_555'
          ? 'NE555'
          : type === 'ic_lm358'
            ? 'LM358'
            : type.replace('ic_', '').toUpperCase();
      const pinCount = is14 ? 7 : 4;
      const bodyX = is14 ? 7 : 13;
      const bodyW = is14 ? 42 : 30;
      const step = bodyW / (pinCount + 1);
      return (
        <>
          {Array.from({ length: pinCount }).map((_, idx) => {
            const px = bodyX + step * (idx + 1);
            return (
              <g key={idx}>
                <line x1={px} y1="4" x2={px} y2="9" stroke="#D4D4D8" strokeWidth="1.8" />
                <line x1={px} y1="25" x2={px} y2="30" stroke="#D4D4D8" strokeWidth="1.8" />
              </g>
            );
          })}
          <rect x={bodyX} y="8.5" width={bodyW} height="17" rx="2" fill="#202228" stroke="#52535A" strokeWidth="1.2" />
          <path d={`M${bodyX} 14 A3 3 0 0 1 ${bodyX} 20`} fill="#101114" stroke="#71717A" strokeWidth="0.9" />
          <text
            x={bodyX + bodyW / 2 + 1}
            y="19.5"
            textAnchor="middle"
            fontSize={is14 ? '6.5' : '7'}
            fontWeight="700"
            fill="#F2EFE9"
            fontFamily="monospace"
          >
            {label}
          </text>
        </>
      );
    }

    default:
      return <rect x="14" y="8" width="28" height="18" rx="3" fill="#27282E" />;
  }
}
