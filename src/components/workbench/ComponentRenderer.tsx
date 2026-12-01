import React, { useId, useState } from 'react';
import { BoardSize, ComponentInstance } from '../../types/circuit';
import { COMPONENT_CATALOG, formatEngineering } from '../../data/componentCatalog';
import { PinCoord, getComponentPinCoords, liftedLeadGeometry } from './geometry';
import {
  CeramicCapacitorSvg,
  ComponentSvgProps,
  ElectrolyticCapacitorSvg,
  FuseSvg,
  InductorSvg,
  LdrSvg,
  PotentiometerSvg,
  ResistorSvg,
  ThermistorSvg,
} from './svgs/PassivesSvg';
import {
  BuzzerSvg,
  DcMotorSvg,
  DiodeSvg,
  LedRgbSvg,
  LedSvg,
  SevenSegmentSvg,
  TransistorSvg,
} from './svgs/SemiconductorsSvg';
import {
  Battery9VSvg,
  DipSwitch4Svg,
  FuncGenSourceSvg,
  PowerRailSourceSvg,
  PushbuttonSvg,
  RelaySpdtSvg,
  SwitchSpdtSvg,
} from './svgs/ControlsAndSourcesSvg';
import { DipIcSvg } from './svgs/IntegratedCircuitsSvg';

export interface ComponentRendererProps {
  components: ComponentInstance[];
  boardSize: BoardSize;
  selectedComponentId: string | null;
  selectedComponentIds: string[];
  ghostComponent?: ComponentInstance | null;
  ghostValid?: boolean;
  interactive: boolean;
  onSelectComponent: (id: string, e: React.MouseEvent) => void;
  onStartDragComponent: (component: ComponentInstance, e: React.PointerEvent) => void;
  onStartResizeSpan: (component: ComponentInstance, e: React.PointerEvent) => void;
  onContextMenuComponent: (component: ComponentInstance, e: React.MouseEvent) => void;
  onHoverPin?: (comp: ComponentInstance | null, pin: PinCoord | null) => void;
  onUpdateProperty: (
    componentId: string,
    key: string,
    value: number | string | boolean | boolean[],
  ) => void;
}

function renderComponentVisual(props: ComponentSvgProps): React.ReactNode {
  switch (props.component.type) {
    case 'resistor':
      return <ResistorSvg {...props} />;
    case 'potentiometer':
      return <PotentiometerSvg {...props} />;
    case 'capacitor_ceramic':
      return <CeramicCapacitorSvg {...props} />;
    case 'capacitor_electrolytic':
      return <ElectrolyticCapacitorSvg {...props} />;
    case 'inductor':
      return <InductorSvg {...props} />;
    case 'ldr':
      return <LdrSvg {...props} />;
    case 'thermistor':
      return <ThermistorSvg {...props} />;
    case 'fuse':
      return <FuseSvg {...props} />;
    case 'led':
      return <LedSvg {...props} />;
    case 'led_rgb':
      return <LedRgbSvg {...props} />;
    case 'diode':
    case 'zener':
      return <DiodeSvg {...props} />;
    case 'bjt_npn':
    case 'bjt_pnp':
    case 'mosfet_n':
      return <TransistorSvg {...props} />;
    case 'seven_segment':
      return <SevenSegmentSvg {...props} />;
    case 'buzzer':
      return <BuzzerSvg {...props} />;
    case 'dc_motor':
      return <DcMotorSvg {...props} />;
    case 'pushbutton':
      return <PushbuttonSvg {...props} />;
    case 'switch_spdt':
      return <SwitchSpdtSvg {...props} />;
    case 'dip_switch_4':
      return <DipSwitch4Svg {...props} />;
    case 'relay_spdt':
      return <RelaySpdtSvg {...props} />;
    case 'battery_9v':
      return <Battery9VSvg {...props} />;
    case 'power_rail_source':
      return <PowerRailSourceSvg {...props} />;
    case 'func_gen_source':
      return <FuncGenSourceSvg {...props} />;
    case 'ic_555':
    case 'ic_lm358':
    case 'ic_74hc00':
    case 'ic_74hc08':
    case 'ic_74hc32':
    case 'ic_74hc04':
    case 'ic_74hc74':
    case 'ic_74hc86':
      return <DipIcSvg {...props} />;
  }
}

function getBounds(pins: PinCoord[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pins) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function getShortValueCaption(component: ComponentInstance): string | null {
  switch (component.type) {
    case 'resistor':
      return formatEngineering(Number(component.properties.resistance ?? 220), 'Ω', 1);
    case 'potentiometer':
      return formatEngineering(Number(component.properties.resistance ?? 10000), 'Ω', 0);
    case 'inductor':
      return formatEngineering(Number(component.properties.inductance ?? 10e-3), 'H', 1);
    case 'zener':
      return `${Number(component.properties.vZener ?? 5.1).toFixed(1)}V`;
    case 'fuse': {
      const a = Number(component.properties.ratedCurrent ?? 0.25);
      return a >= 1 ? `${a}A` : `${Math.round(a * 1000)}mA`;
    }
    case 'dc_motor':
      return `${Number(component.properties.ratedVoltage ?? 9)}V`;
    case 'relay_spdt':
      return `${Number(component.properties.coilVoltage ?? 5)}V`;
    default:
      return null;
  }
}

/**
 * Memoized static 2.5D hardware component layer (all 32 types).
 * Supports multi-selection reticles, draggable 2-pin span resize handles,
 * pin hover telemetry callbacks, and right-click context menu.
 * Zero per-tick simulation re-renders: all 60fps dynamic optical, motor, relay,
 * thermal, smoke, spark, and explosion effects render on LiveOverlayStage.
 */
export const ComponentRenderer: React.FC<ComponentRendererProps> = React.memo(
  ({
    components,
    boardSize,
    selectedComponentId,
    selectedComponentIds,
    ghostComponent,
    ghostValid = true,
    interactive,
    onSelectComponent,
    onStartDragComponent,
    onStartResizeSpan,
    onContextMenuComponent,
    onHoverPin,
    onUpdateProperty,
  }) => {
    const maskPrefix = useId();
    const [hoveredId, setHoveredId] = useState<string | null>(null);

    return (
      <g className="protolab-components-layer">
        {components.map((comp, index) => {
          const pins = getComponentPinCoords(comp, boardSize);
          if (pins.length === 0) return null;

          const isSelected =
            comp.id === selectedComponentId || selectedComponentIds.includes(comp.id);
          const isPrimarySelected = comp.id === selectedComponentId;
          const isHovered = comp.id === hoveredId;
          const bounds = getBounds(pins);
          const lifted = pins.filter(p => comp.liftedPins?.includes(p.id)).map(pin => ({
            pin, ...liftedLeadGeometry(pin, { x: bounds.cx, y: bounds.cy }),
          }));
          const maskId = maskPrefix + '-leg-' + index;
          const pad =
            comp.type.startsWith('ic_') ||
            comp.type === 'seven_segment' ||
            comp.type === 'relay_spdt'
              ? 14
              : 15;
          const valueCaption = getShortValueCaption(comp);
          const entry = COMPONENT_CATALOG[comp.type];
          const canResizeSpan =
            interactive &&
            isPrimarySelected &&
            entry.pins.length === 2 &&
            entry.maxSpan !== undefined &&
            !entry.straddlesTrench;
          const switchVisualOnTop = comp.type === 'switch_spdt';
          const visual = renderComponentVisual({
            component: comp,
            pins,
            isSelected,
            isHovered,
            onUpdateProperty: interactive || !switchVisualOnTop ?
              (key, val) => onUpdateProperty(comp.id, key, val) : undefined,
          });

          const hardware = lifted.length ? (
            <>
              <defs>
                <mask id={maskId} maskUnits="userSpaceOnUse" x={bounds.minX - 80} y={bounds.minY - 80}
                  width={bounds.maxX - bounds.minX + 160} height={bounds.maxY - bounds.minY + 160}>
                  <rect x={bounds.minX - 80} y={bounds.minY - 80}
                    width={bounds.maxX - bounds.minX + 160} height={bounds.maxY - bounds.minY + 160} fill="white" />
                  {lifted.map(({ pin }) => <circle key={pin.id} cx={pin.x} cy={pin.y} r="5.8" fill="black" />)}
                </mask>
              </defs>
              <g mask={`url(#${maskId})`}>{visual}</g>
              {lifted.map(({ pin, x, y, path }) => (
                <g key={pin.id} data-lifted-pin={pin.id}>
                  <title>{comp.label} · pata {pin.id} levantada</title>
                  <path d={path} fill="none" stroke="#243139" strokeWidth="3.6" />
                  <path d={path} fill="none" stroke="#d7c19f" strokeWidth="2" />
                  <circle cx={x} cy={y} r="2.6" fill="#f6d59c" stroke="#4b3b26" strokeWidth="0.9" />
                  <circle cx={x} cy={y} r="5" fill="transparent" onPointerEnter={() => onHoverPin?.(comp, pin)} />
                </g>
              ))}
            </>
          ) : visual;

          return (
            <g
              key={comp.id}
              data-component-id={comp.id}
              data-component-type={comp.type}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectComponent(comp.id, e);
              }}
              onPointerDown={(e) => {
                if (!interactive || e.button !== 0) return;
                onStartDragComponent(comp, e);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onContextMenuComponent(comp, e);
              }}
              onPointerEnter={() => setHoveredId(comp.id)}
              onPointerLeave={() => {
                setHoveredId((prev) => (prev === comp.id ? null : prev));
                onHoverPin?.(null, null);
              }}
              style={{ cursor: interactive ? 'grab' : 'default' }}
            >
              {/* Selection / hover crisp 1px monochrome bounding reticle (zero muddy glow) */}
              {(isSelected || isHovered) && (
                <rect
                  x={bounds.minX - pad}
                  y={bounds.minY - pad}
                  width={bounds.maxX - bounds.minX + pad * 2}
                  height={bounds.maxY - bounds.minY + pad * 2}
                  rx={4}
                  fill={isSelected ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.02)'}
                  stroke={isSelected ? 'var(--border-focus)' : 'var(--outline)'}
                  strokeWidth={isSelected ? 1.2 : 0.9}
                  strokeDasharray={isSelected ? undefined : '3 3'}
                  style={{ pointerEvents: 'none' }}
                />
              )}

              {!switchVisualOnTop && hardware}

              {/* Invisible pin hover targets for live pinout + voltage + temp tooltip */}
              {onHoverPin &&
                pins.filter(p => !comp.liftedPins?.includes(p.id)).map((pin) => (
                  <circle
                    key={`hit-${pin.id}`}
                    cx={pin.x}
                    cy={pin.y}
                    r={6.5}
                    fill="transparent"
                    onPointerEnter={() => onHoverPin(comp, pin)}
                    onPointerLeave={() => onHoverPin(null, null)}
                  />
                ))}

              {switchVisualOnTop && hardware}

              {/* Draggable leg-span resize handle on Pin 2 (stark inverted monochrome) */}
              {canResizeSpan && pins.length === 2 && !comp.liftedPins?.includes(pins[1].id) && (
                <g
                  transform={`translate(${pins[1].x}, ${pins[1].y})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onStartResizeSpan(comp, e);
                  }}
                  style={{ cursor: comp.rotation === 90 || comp.rotation === 270 ? 'ns-resize' : 'ew-resize' }}
                >
                  <circle r={9} fill="transparent" />
                  <rect
                    x={-4.6}
                    y={-4.6}
                    width={9.2}
                    height={9.2}
                    rx={2}
                    fill="var(--accent-primary)"
                    stroke="var(--accent-on-primary)"
                    strokeWidth={1.2}
                  />
                  <circle r={1.6} fill="var(--accent-on-primary)" />
                </g>
              )}

              {!isSelected && !isHovered && (
                <text className="workbench-part-detail" x={bounds.cx} y={bounds.minY - (comp.type === 'led' || comp.type === 'led_rgb' ? 14 : 9)}>
                  {comp.label}
                </text>
              )}
              {/* Designator and value for selected or hovered components. */}
              {(isSelected || isHovered) && (
                <g
                  transform={`translate(${bounds.cx}, ${bounds.minY - pad - 8})`}
                  style={{ pointerEvents: 'none' }}
                >
                  {(() => {
                    const text = valueCaption
                      ? `${comp.label} · ${valueCaption}`
                      : `${comp.label} · ${entry.shortName}`;
                    const w = Math.max(48, text.length * 5.6 + 12);
                    return (
                      <>
                        <rect
                          x={-w / 2}
                          y={-9}
                          width={w}
                          height={15}
                          rx={2}
                          fill="#050505"
                          stroke={isSelected ? '#FFFFFF' : '#444748'}
                          strokeWidth={1}
                        />
                        <text
                          x={0}
                          y={1.5}
                          textAnchor="middle"
                          fontSize={8}
                          fontWeight={600}
                          fontFamily="var(--font-mono)"
                          fill="#FFFFFF"
                        >
                          {text}
                        </text>
                      </>
                    );
                  })()}
                </g>
              )}
            </g>
          );
        })}

        {/* Translucent placement / drag ghost preview */}
        {ghostComponent && (() => {
          const pins = getComponentPinCoords(ghostComponent, boardSize);
          if (pins.length === 0) return null;
          return (
            <g opacity={ghostValid ? 0.72 : 0.42} style={{ pointerEvents: 'none' }}>
              {pins.map((p) => (
                <circle
                  key={p.id}
                  cx={p.x}
                  cy={p.y}
                  r={5.8}
                  fill={ghostValid ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.34)'}
                  stroke={ghostValid ? '#10B981' : '#EF4444'}
                  strokeWidth={1.4}
                />
              ))}
              {renderComponentVisual({
                component: ghostComponent,
                pins,
                isSelected: false,
                isHovered: false,
                isGhost: true,
              })}
            </g>
          );
        })()}
      </g>
    );
  },
);

ComponentRenderer.displayName = 'ComponentRenderer';
