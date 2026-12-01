import React, { useState } from 'react';
import { BoardSize, Wire } from '../../types/circuit';
import { Point2D, buildWirePath, getHolePosition } from './geometry';

export interface WireLayerProps {
  wires: Wire[];
  boardSize: BoardSize;
  selectedWireId: string | null;
  draggingWireId: string | null;
  interactive: boolean;
  onSelectWire: (wireId: string, e: React.MouseEvent) => void;
  onHoverWire?: (wire: Wire | null, midPos: Point2D | null) => void;
  onStartDragEndpoint: (wire: Wire, end: 'from' | 'to', e: React.PointerEvent) => void;
  onStartDragWaypoint: (wire: Wire, wpIndex: number, e: React.PointerEvent) => void;
  onDoubleClickWire: (wire: Wire, e: React.MouseEvent) => void;
  onContextMenuWire: (wire: Wire, e: React.MouseEvent) => void;
}

/**
 * Memoized PVC jumper wire layer supporting 4 hardware wire styles
 * ('curved', 'orthogonal', 'straight', 'rigid'), draggable terminal endpoints,
 * draggable waypoints, and right-click context menu.
 * Zero per-tick simulation re-renders: animated current flow, thermal wire glow,
 * electric sparks, and endpoint drag rubber-band render at 60fps on LiveOverlayStage.
 */
export const WireLayer: React.FC<WireLayerProps> = React.memo(
  ({
    wires,
    boardSize,
    selectedWireId,
    draggingWireId,
    interactive,
    onSelectWire,
    onHoverWire,
    onStartDragEndpoint,
    onStartDragWaypoint,
    onDoubleClickWire,
    onContextMenuWire,
  }) => {
    const [hoveredWireId, setHoveredWireId] = useState<string | null>(null);

    return (
      <g className="protolab-wire-layer">
        {wires.map((wire) => {
          if (wire.id === draggingWireId) return null;
          const start = getHolePosition(wire.fromHole, boardSize);
          const end = getHolePosition(wire.toHole, boardSize);
          if (!start || !end) return null;

          const style = wire.style ?? 'curved';
          const pathD = buildWirePath(start, end, wire.waypoints, style);
          const isSelected = wire.id === selectedWireId;
          const isHovered = wire.id === hoveredWireId;
          const showHandles = interactive && (isSelected || isHovered);
          const midPos = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
          const strokeWidth = style === 'rigid' ? 4.2 : 3.8;
          // Ensure dark/black insulation wires pop with crisp contrast against #141414 precision breadboard
          const isDarkWire =
            wire.color.toLowerCase() === '#1e222b' ||
            wire.color.toLowerCase() === '#000000' ||
            wire.color.toLowerCase() === '#18181b';

          return (
            <g
              key={wire.id}
              data-wire-id={wire.id}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectWire(wire.id, e);
              }}
              onDoubleClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onDoubleClickWire(wire, e);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onContextMenuWire(wire, e);
              }}
              onPointerEnter={() => {
                setHoveredWireId(wire.id);
                onHoverWire?.(wire, midPos);
              }}
              onPointerLeave={() => {
                setHoveredWireId((prev) => (prev === wire.id ? null : prev));
                onHoverWire?.(null, null);
              }}
              style={{ cursor: interactive ? 'pointer' : 'default' }}
            >
              {/* Generous invisible hit path */}
              <path d={pathD} fill="none" stroke="transparent" style={{strokeWidth: 'calc(13px * var(--hit-scale, 1))'}} strokeLinecap="round" />

              {/* Selection or hover crisp 1px monochrome outline (zero muddy glow) */}
              {(isSelected || isHovered) && (
                <path
                  d={pathD}
                  fill="none"
                  stroke={isSelected ? 'var(--border-focus)' : 'var(--outline)'}
                  strokeWidth={strokeWidth + 3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={isSelected ? 0.95 : 0.55}
                />
              )}

              {/* Crisp contrast jacket border (elevated #52525b rim for dark GND wires on #141414 matrix) */}
              <path
                d={pathD}
                fill="none"
                stroke={isDarkWire ? '#7C8595' : '#000000'}
                strokeWidth={strokeWidth + (isDarkWire ? 2.4 : 1.4)}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={isDarkWire ? 0.95 : 0.82}
              />

              {/* Main PVC jumper insulation */}
              <path
                d={pathD}
                fill="none"
                stroke={wire.color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Specular highlight */}
              <path
                d={pathD}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={style === 'rigid' ? 1.2 : 1.0}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={wire.color.toLowerCase() === '#e5e7eb' ? 0.55 : isDarkWire ? 0.22 : 0.28}
              />

              {/* Metallic pin tips / draggable terminal endpoint handles */}
              {([
                { pt: start, endKey: 'from' as const },
                { pt: end, endKey: 'to' as const },
              ]).map(({ pt, endKey }) => (
                <g
                  key={endKey}
                  transform={`translate(${pt.x}, ${pt.y})`}
                  onPointerDown={(e) => {
                    if (!interactive || e.button !== 0) return;
                    e.stopPropagation();
                    onStartDragEndpoint(wire, endKey, e);
                  }}
                  style={{ cursor: interactive ? 'grab' : 'default' }}
                >
                  {/* Generous invisible hit circle for easy endpoint grabbing */}
                  <circle style={{transform: 'scale(var(--hit-scale, 1))'}} r={showHandles ? 9 : 6.5} fill="transparent" />
                  {showHandles ? (
                    <>
                      <rect
                        x={-5.5}
                        y={-5.5}
                        width={11}
                        height={11}
                        rx={2}
                        fill="var(--bg-inset)"
                        stroke="var(--border-focus)"
                        strokeWidth={1.3}
                      />
                      <circle r={2.2} fill="var(--border-focus)" />
                    </>
                  ) : (
                    <>
                      <circle r={3.5} fill="#1E2026" stroke="#444748" strokeWidth={0.8} />
                      <circle r={1.9} fill="#CBD5E1" />
                      <circle cx={-0.6} cy={-0.6} r={0.7} fill="#FFFFFF" />
                    </>
                  )}
                </g>
              ))}

              {/* Draggable manual waypoint handles when wire is hovered or selected */}
              {showHandles &&
                wire.waypoints &&
                wire.waypoints.map((wp, wpIdx) => (
                  <g
                    key={wpIdx}
                    transform={`translate(${wp.x}, ${wp.y})`}
                    onPointerDown={(e) => {
                      if (!interactive || e.button !== 0) return;
                      e.stopPropagation();
                      onStartDragWaypoint(wire, wpIdx, e);
                    }}
                    style={{ cursor: 'move' }}
                  >
                    <circle style={{transform: 'scale(var(--hit-scale, 1))'}} r={8} fill="transparent" />
                    <rect
                      x={-3.8}
                      y={-3.8}
                      width={7.6}
                      height={7.6}
                      rx={1}
                      transform="rotate(45)"
                      fill="var(--bg-inset)"
                      stroke="var(--border-focus)"
                      strokeWidth={1.3}
                    />
                  </g>
                ))}
            </g>
          );
        })}
      </g>
    );
  },
);

WireLayer.displayName = 'WireLayer';
