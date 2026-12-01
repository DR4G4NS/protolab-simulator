import React, { useMemo } from 'react';
import { BoardSize, HoleId, TERMINAL_ROWS } from '../../types/circuit';
import { getBoardColumns, getRailHolesCount } from '../../data/componentCatalog';
import {
  BOARD_HEIGHT,
  BOARD_PAD_X,
  BOT_ROWS_START_Y,
  PITCH,
  RAIL_BOT_NEG_Y,
  RAIL_BOT_POS_Y,
  RAIL_TOP_NEG_Y,
  RAIL_TOP_POS_Y,
  TOP_ROWS_START_Y,
  getAllBoardHoles,
  getBoardWidth,
  getRailHoleX,
  getTerminalColX,
  getTerminalRowY,
} from './geometry';
import { voltageToHeatColor } from './svgs/colorCodes';

export interface BreadboardSVGProps {
  boardSize: BoardSize;
  bridgeSplitRails: boolean;
  psuAutoConnectRails: boolean;
  psuEnabled: boolean;
  hoveredHole: HoleId | null;
  highlightedHoles: Set<HoleId>;
  wireStartHole: HoleId | null;
  showVoltageMap: boolean;
  nodeVoltages: Record<HoleId, number>;
  onHolePointerEnter: (holeId: HoleId) => void;
  onHolePointerLeave: () => void;
  onHoleClick: (holeId: HoleId, e: React.MouseEvent) => void;
}

export const BreadboardSVG: React.FC<BreadboardSVGProps> = React.memo(
  ({
    boardSize,
    bridgeSplitRails,
    psuAutoConnectRails,
    psuEnabled,
    hoveredHole,
    highlightedHoles,
    wireStartHole,
    showVoltageMap,
    nodeVoltages,
    onHolePointerEnter,
    onHolePointerLeave,
    onHoleClick,
  }) => {
    const width = getBoardWidth(boardSize);
    const cols = getBoardColumns(boardSize);
    const railCount = getRailHolesCount(boardSize);
    const holes = useMemo(() => getAllBoardHoles(boardSize), [boardSize]);

    const firstRailX = getRailHoleX(1, boardSize);
    const lastRailX = getRailHoleX(railCount, boardSize);
    const midLeftRailX = boardSize === '830' ? getRailHoleX(25, boardSize) : lastRailX;
    const midRightRailX = boardSize === '830' ? getRailHoleX(26, boardSize) : firstRailX;

    // Column numbers marked every 5 columns (1, 5, 10, 15, ... 60) like authentic precision boards
    const labeledCols = useMemo(() => {
      const list: number[] = [1];
      for (let c = 5; c <= cols; c += 5) {
        list.push(c);
      }
      return list;
    }, [cols]);

    const trenchTopY = getTerminalRowY('e') + 12;
    const trenchHeight = getTerminalRowY('f') - getTerminalRowY('e') - 24;

    return (
      <g className="protolab-breadboard">
        {/* Soft physical elevation shadow underneath ABS breadboard */}
        <rect
          x={2}
          y={7}
          width={width - 4}
          height={BOARD_HEIGHT - 2}
          rx={12}
          fill="var(--bb-body-shadow)"
          filter="url(#protolab-board-shadow)"
        />

        {/* Interlocking ABS dovetail side tabs (left & right industrial detail) */}
        <path
          d={`M 0 112 L -7 116 L -7 134 L 0 138 Z M 0 254 L -7 258 L -7 276 L 0 280 Z`}
          fill="var(--bb-body-edge)"
          stroke="rgba(0,0,0,0.16)"
          strokeWidth={0.8}
        />
        <path
          d={`M ${width} 112 L ${width + 7} 116 L ${width + 7} 134 L ${width} 138 Z M ${width} 254 L ${width + 7} 258 L ${width + 7} 276 L ${width} 280 Z`}
          fill="var(--bb-body-edge)"
          stroke="rgba(0,0,0,0.16)"
          strokeWidth={0.8}
        />

        {/* Outer ABS chassis bevel */}
        <rect
          x={0}
          y={0}
          width={width}
          height={BOARD_HEIGHT}
          rx={11}
          fill="var(--bb-body-edge)"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={1}
        />

        {/* Main matte cream/ceramic ABS upper deck */}
        <rect
          x={3}
          y={3}
          width={width - 6}
          height={BOARD_HEIGHT - 9}
          rx={8.5}
          fill="var(--bb-body)"
        />

        {/* Subtle recessed power rail channels (top & bottom) */}
        <rect
          x={14}
          y={16}
          width={width - 28}
          height={60}
          rx={5}
          fill="rgba(0,0,0,0.03)"
          stroke="var(--bb-trench-inner)"
          strokeOpacity={0.45}
          strokeWidth={0.9}
        />
        <rect
          x={14}
          y={BOARD_HEIGHT - 78}
          width={width - 28}
          height={60}
          rx={5}
          fill="rgba(0,0,0,0.03)"
          stroke="var(--bb-trench-inner)"
          strokeOpacity={0.45}
          strokeWidth={0.9}
        />

        {/* Center DIP IC Trench with realistic recessed inner shading */}
        <rect
          x={14}
          y={trenchTopY}
          width={width - 28}
          height={trenchHeight}
          rx={4}
          fill="var(--bb-trench)"
          stroke="var(--bb-trench-inner)"
          strokeWidth={1}
        />
        <line
          x1={18}
          y1={trenchTopY + 1.5}
          x2={width - 18}
          y2={trenchTopY + 1.5}
          stroke="rgba(0,0,0,0.14)"
          strokeWidth={1.6}
        />
        <line
          x1={18}
          y1={trenchTopY + trenchHeight - 1}
          x2={width - 18}
          y2={trenchTopY + trenchHeight - 1}
          stroke="rgba(255,255,255,0.4)"
          strokeWidth={1}
        />

        {/* Subtle ProtoLab embossed brand stamp inside center trench */}
        <text
          x={width / 2}
          y={trenchTopY + trenchHeight / 2 + 3.5}
          textAnchor="middle"
          fontSize={9}
          fontWeight={700}
          fontFamily="var(--font-display)"
          letterSpacing={3.2}
          fill="var(--bb-silk)"
          opacity={0.28}
          style={{ userSelect: 'none', pointerEvents: 'none' }}
        >
          PROTOLAB · {boardSize} PTS
        </text>

        {/* Power Rail Colored Stripe Lines (Red + / Blue −) */}
        {[
          { y: RAIL_TOP_POS_Y - 12, color: 'var(--bb-rail-pos)', sign: '+' },
          { y: RAIL_TOP_NEG_Y + 12, color: 'var(--bb-rail-neg)', sign: '−' },
          { y: RAIL_BOT_POS_Y - 12, color: 'var(--bb-rail-pos)', sign: '+' },
          { y: RAIL_BOT_NEG_Y + 12, color: 'var(--bb-rail-neg)', sign: '−' },
        ].map((line, idx) => (
          <g key={idx}>
            {boardSize === '830' && !bridgeSplitRails ? (
              <>
                <line
                  x1={firstRailX - 6}
                  y1={line.y}
                  x2={midLeftRailX + 6}
                  y2={line.y}
                  stroke={line.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  opacity={0.85}
                />
                <line
                  x1={midRightRailX - 6}
                  y1={line.y}
                  x2={lastRailX + 6}
                  y2={line.y}
                  stroke={line.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  opacity={0.85}
                />
              </>
            ) : (
              <line
                x1={firstRailX - 6}
                y1={line.y}
                x2={lastRailX + 6}
                y2={line.y}
                stroke={line.color}
                strokeWidth={2}
                strokeLinecap="round"
                opacity={0.85}
              />
            )}
          </g>
        ))}

        {/* Power rail polarity symbols (+ / −) on left & right ends */}
        {[
          { y: RAIL_TOP_POS_Y + 3.5, sign: '+', color: 'var(--bb-rail-pos)' },
          { y: RAIL_TOP_NEG_Y + 3.5, sign: '−', color: 'var(--bb-rail-neg)' },
          { y: RAIL_BOT_POS_Y + 3.5, sign: '+', color: 'var(--bb-rail-pos)' },
          { y: RAIL_BOT_NEG_Y + 3.5, sign: '−', color: 'var(--bb-rail-neg)' },
        ].map((mark, idx) => (
          <g key={idx} style={{ userSelect: 'none', pointerEvents: 'none' }}>
            <text
              x={31}
              y={mark.y}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fontFamily="var(--font-mono)"
              fill={mark.color}
            >
              {mark.sign}
            </text>
            <text
              x={width - 31}
              y={mark.y}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fontFamily="var(--font-mono)"
              fill={mark.color}
            >
              {mark.sign}
            </text>
          </g>
        ))}

        {/* Live PSU auto-connected rail LED indicators on left power rail edge */}
        {psuAutoConnectRails && (
          <g style={{ pointerEvents: 'none' }}>
            {[
              { y: RAIL_TOP_POS_Y, color: '#EF4444' },
              { y: RAIL_TOP_NEG_Y, color: '#3B82F6' },
              { y: RAIL_BOT_POS_Y, color: '#EF4444' },
              { y: RAIL_BOT_NEG_Y, color: '#3B82F6' },
            ].map((dot, idx) => (
              <circle
                key={idx}
                cx={20}
                cy={dot.y}
                r={2.6}
                fill={psuEnabled ? dot.color : '#64748B'}
                opacity={psuEnabled ? 0.95 : 0.35}
                filter={psuEnabled ? 'url(#protolab-glow-soft)' : undefined}
              />
            ))}
          </g>
        )}

        {/* Razor-sharp Silkscreen Row Labels (a-e, f-j) on left & right */}
        <g style={{ userSelect: 'none', pointerEvents: 'none' }}>
          {TERMINAL_ROWS.map((row) => {
            const y = getTerminalRowY(row) + 3.2;
            return (
              <g key={row}>
                <text
                  x={29}
                  y={y}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="var(--bb-silk)"
                >
                  {row}
                </text>
                <text
                  x={width - 29}
                  y={y}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="var(--bb-silk)"
                >
                  {row}
                </text>
              </g>
            );
          })}
        </g>

        {/* Razor-sharp Silkscreen Column Numbers (1, 5, 10, ... 60) above row a & below row j */}
        <g style={{ userSelect: 'none', pointerEvents: 'none' }}>
          {labeledCols.map((col) => {
            const x = getTerminalColX(col);
            return (
              <g key={col}>
                <text
                  x={x}
                  y={TOP_ROWS_START_Y - 12}
                  textAnchor="middle"
                  fontSize={8.5}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="var(--bb-silk)"
                >
                  {col}
                </text>
                <text
                  x={x}
                  y={BOT_ROWS_START_Y + 4 * PITCH + 18}
                  textAnchor="middle"
                  fontSize={8.5}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                  fill="var(--bb-silk)"
                >
                  {col}
                </text>
              </g>
            );
          })}
          {/* Subtle micro-tick marks on unlabeled columns */}
          {Array.from({ length: cols }, (_, i) => i + 1).map((col) => {
            if (col === 1 || col % 5 === 0) return null;
            const x = getTerminalColX(col);
            return (
              <g key={`tick-${col}`} opacity={0.3}>
                <line
                  x1={x}
                  y1={TOP_ROWS_START_Y - 15}
                  x2={x}
                  y2={TOP_ROWS_START_Y - 13}
                  stroke="var(--bb-silk)"
                  strokeWidth={0.9}
                />
                <line
                  x1={x}
                  y1={BOT_ROWS_START_Y + 4 * PITCH + 12}
                  x2={x}
                  y2={BOT_ROWS_START_Y + 4 * PITCH + 14}
                  stroke="var(--bb-silk)"
                  strokeWidth={0.9}
                />
              </g>
            );
          })}
        </g>

        {/* Subtle vertical strip guide lines between every 5 columns */}
        <g opacity={0.14} style={{ pointerEvents: 'none' }}>
          {Array.from({ length: Math.floor(cols / 5) }, (_, idx) => (idx + 1) * 5).map((col) => {
            if (col >= cols) return null;
            const x = BOARD_PAD_X + (col - 0.5) * PITCH;
            return (
              <g key={`div-${col}`}>
                <line
                  x1={x}
                  y1={TOP_ROWS_START_Y - 6}
                  x2={x}
                  y2={TOP_ROWS_START_Y + 4 * PITCH + 6}
                  stroke="var(--bb-silk)"
                  strokeWidth={0.8}
                  strokeDasharray="2 2"
                />
                <line
                  x1={x}
                  y1={BOT_ROWS_START_Y - 6}
                  x2={x}
                  y2={BOT_ROWS_START_Y + 4 * PITCH + 6}
                  stroke="var(--bb-silk)"
                  strokeWidth={0.8}
                  strokeDasharray="2 2"
                />
              </g>
            );
          })}
        </g>

        {/* Recessed metallic pin sockets + highlights + voltage heatmap */}
        <g>
          {holes.map((hole) => {
            const isHighlighted = highlightedHoles.has(hole.id);
            const isHovered = hoveredHole === hole.id;
            const isWireStart = wireStartHole === hole.id;
            const voltage = nodeVoltages[hole.id];
            const heatColor = showVoltageMap ? voltageToHeatColor(voltage) : 'transparent';

            return (
              <g
                key={hole.id}
                transform={`translate(${hole.x}, ${hole.y})`}
                onPointerEnter={() => onHolePointerEnter(hole.id)}
                onPointerLeave={onHolePointerLeave}
                onClick={(e) => onHoleClick(hole.id, e)}
                style={{ cursor: 'crosshair' }}
              >
                {/* Invisible generous hit area */}
                <rect x={-8.5} y={-8.5} width={17} height={17} fill="transparent" />

                {/* Voltage map halo */}
                {showVoltageMap && heatColor !== 'transparent' && (
                  <circle
                    cx={0}
                    cy={0}
                    r={6.8}
                    fill={heatColor}
                    opacity={0.34}
                  />
                )}

                {/* Connected strip / net luminous accent ring */}
                {(isHighlighted || isHovered || isWireStart) && (
                  <rect
                    x={-6.4}
                    y={-6.4}
                    width={12.8}
                    height={12.8}
                    rx={3}
                    fill={
                      isWireStart
                        ? 'rgba(245, 158, 11, 0.28)'
                        : isHovered
                          ? 'rgba(6, 182, 212, 0.32)'
                          : 'rgba(6, 182, 212, 0.17)'
                    }
                    stroke={isWireStart ? '#F59E0B' : '#06B6D4'}
                    strokeWidth={isHovered || isWireStart ? 1.5 : 1}
                  />
                )}

                {/* Chamfered dark ABS socket bevel */}
                <rect
                  x={-4.1}
                  y={-4.1}
                  width={8.2}
                  height={8.2}
                  rx={1.5}
                  fill="var(--bb-hole-outer)"
                />
                {/* Recessed inner contact cavity */}
                <rect
                  x={-2.9}
                  y={-2.9}
                  width={5.8}
                  height={5.8}
                  rx={0.9}
                  fill="var(--bb-hole-inner)"
                />
                {/* Metallic spring clip glint inside socket */}
                <line
                  x1={-1.8}
                  y1={-1.8}
                  x2={-1.8}
                  y2={1.8}
                  stroke="var(--bb-hole-metal)"
                  strokeWidth={0.95}
                  opacity={0.65}
                />
                <line
                  x1={1.8}
                  y1={-1.8}
                  x2={1.8}
                  y2={1.8}
                  stroke="var(--bb-hole-metal)"
                  strokeWidth={0.95}
                  opacity={0.65}
                />
              </g>
            );
          })}
        </g>
      </g>
    );
  },
);

BreadboardSVG.displayName = 'BreadboardSVG';
