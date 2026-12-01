import React, { useEffect, useRef } from 'react';
import { BoardSize, BreadboardFinish, TERMINAL_ROWS } from '../../types/circuit';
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

export const CANVAS_PAD = 18;

export interface BreadboardCanvasProps {
  boardSize: BoardSize;
  bridgeSplitRails: boolean;
  psuAutoConnectRails: boolean;
  psuEnabled: boolean;
  theme: 'dark' | 'light';
  finish: BreadboardFinish;
  detailed: boolean;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export const BreadboardCanvas: React.FC<BreadboardCanvasProps> = React.memo(
  ({ boardSize, bridgeSplitRails, psuAutoConnectRails, psuEnabled, theme, finish, detailed }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const width = getBoardWidth(boardSize);
    const cssWidth = width + CANVAS_PAD * 2;
    const cssHeight = BOARD_HEIGHT + CANVAS_PAD * 2;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(2.5, Math.max(2, window.devicePixelRatio || 1));
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      ctx.translate(CANVAS_PAD, CANVAS_PAD);

      const cs = getComputedStyle(document.documentElement);
      const token = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;

      const cols = getBoardColumns(boardSize);
      const railCount = getRailHolesCount(boardSize);
      const holes = getAllBoardHoles(boardSize);
      const firstRailX = getRailHoleX(1, boardSize);
      const lastRailX = getRailHoleX(railCount, boardSize);
      const midLeftRailX = boardSize === '830' ? getRailHoleX(25, boardSize) : lastRailX;
      const midRightRailX = boardSize === '830' ? getRailHoleX(26, boardSize) : firstRailX;
      const trenchTopY = getTerminalRowY('e') + 12;
      const trenchHeight = getTerminalRowY('f') - getTerminalRowY('e') - 24;

      const drawColumns = (ink: string) => {
        ctx.save();
        ctx.fillStyle = ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let col = 1; col <= cols; col++) {
          const major = col === 1 || col === cols || col % 5 === 0;
          const x = getTerminalColX(col);
          for (const y of [TOP_ROWS_START_Y - 14.5, BOT_ROWS_START_Y + 4 * PITCH + 15]) {
            if (major || detailed) {
              ctx.font = major ? '600 8.5px monospace' : '400 7px monospace';
              ctx.globalAlpha = major ? 1 : 0.75;
              ctx.fillText(String(col), x, y);
            } else {
              ctx.globalAlpha = 0.35;
              ctx.fillRect(x - 0.4, y - 1.5, 0.8, 3);
            }
          }
        }
        ctx.restore();
      };

      if (finish === 'precision') {
        // ====================================================================
        // PRECISION BREADBOARD MATRIX (Strict design.md Technical Minimalism)
        // ====================================================================
        const isDark = theme === 'dark';
        const slabBg = token('--bb-prec-body', isDark ? '#141414' : '#ffffff');
        const slabEdge = token('--bb-prec-edge', isDark ? '#3a3a3a' : '#a3a3a3');
        const trenchBg = token('--bb-prec-trench', isDark ? '#0a0a0a' : '#ebebea');
        const holeBg = token('--bb-prec-hole', isDark ? '#000000' : '#1a1a1a');
        const channelBorder = slabEdge;
        const holeBorder = token('--bb-prec-hole-border', '#39454a');
        const holeMetal = token('--bb-prec-hole-metal', '#566268');
        const silk = token('--bb-prec-silk', '#a3adb0');
        const dividerLine = isDark ? 'rgba(174, 198, 200, 0.09)' : 'rgba(38, 64, 67, 0.13)';
        const railPos = token('--bb-prec-rail-pos', '#cb8882');
        const railNeg = token('--bb-prec-rail-neg', '#83a7c2');

        // 1. Machined rectangular interlock tabs (left & right, 1px hairline)
        ctx.fillStyle = slabBg;
        ctx.strokeStyle = slabEdge;
        ctx.lineWidth = 1;
        const drawTab = (x: number, dir: -1 | 1, y: number) => {
          ctx.beginPath();
          ctx.rect(dir < 0 ? x - 6 : x, y, 6, 22);
          ctx.fill();
          ctx.stroke();
        };
        drawTab(0, -1, 114);
        drawTab(0, -1, 256);
        drawTab(width, 1, 114);
        drawTab(width, 1, 256);

        // 2. Main machined slab (#141414 dark / #ffffff light, 4px corners, ZERO drop shadow)
        drawRoundedRect(ctx, 0.5, 0.5, width - 1, BOARD_HEIGHT - 1, 4);
        ctx.fillStyle = slabBg;
        ctx.fill();
        ctx.strokeStyle = slabEdge;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 3. Recessed rail channel wells (#0a0a0a, crisp hairline border)
        ctx.fillStyle = trenchBg;
        ctx.strokeStyle = channelBorder;
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, 14.5, 16.5, width - 29, 59, 2);
        ctx.fill();
        ctx.stroke();
        drawRoundedRect(ctx, 14.5, BOARD_HEIGHT - 77.5, width - 29, 59, 2);
        ctx.fill();
        ctx.stroke();

        // 4. Center DIP IC Trench (#0a0a0a with crisp 1px border)
        drawRoundedRect(ctx, 14.5, trenchTopY + 0.5, width - 29, trenchHeight - 1, 2);
        ctx.fillStyle = trenchBg;
        ctx.fill();
        ctx.strokeStyle = channelBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        // 5. Segmented precision hairline power rail tracks
        const railTracks = [
          { y: RAIL_TOP_POS_Y - 12, color: railPos },
          { y: RAIL_TOP_NEG_Y + 12, color: railNeg },
          { y: RAIL_BOT_POS_Y - 12, color: railPos },
          { y: RAIL_BOT_NEG_Y + 12, color: railNeg },
        ];
        ctx.lineCap = 'butt';
        ctx.lineWidth = 1;
        for (const line of railTracks) {
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = line.color;
          if (boardSize === '830' && !bridgeSplitRails) {
            ctx.beginPath();
            ctx.moveTo(firstRailX - 6, line.y + 0.5);
            ctx.lineTo(midLeftRailX + 6, line.y + 0.5);
            ctx.moveTo(midRightRailX - 6, line.y + 0.5);
            ctx.lineTo(lastRailX + 6, line.y + 0.5);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.moveTo(firstRailX - 6, line.y + 0.5);
            ctx.lineTo(lastRailX + 6, line.y + 0.5);
            ctx.stroke();
          }
        }

        ctx.globalAlpha = 1;

        // 6. Stark polarity signifiers (+ in #ffffff, − in #b0b0b0) + micro signal dot on left end
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const marks = [
          { y: RAIL_TOP_POS_Y, sign: '+', color: railPos, dot: '#ef4444' },
          { y: RAIL_TOP_NEG_Y, sign: '−', color: railNeg, dot: '#3b82f6' },
          { y: RAIL_BOT_POS_Y, sign: '+', color: railPos, dot: '#ef4444' },
          { y: RAIL_BOT_NEG_Y, sign: '−', color: railNeg, dot: '#3b82f6' },
        ];
        for (const m of marks) {
          ctx.fillStyle = m.color;
          ctx.fillText(m.sign, 31, m.y + 0.5);
          ctx.fillText(m.sign, width - 31, m.y + 0.5);

          ctx.fillStyle = m.dot;
          ctx.globalAlpha = psuAutoConnectRails && psuEnabled ? 0.95 : 0.45;
          ctx.beginPath();
          ctx.arc(21, m.y, psuAutoConnectRails && psuEnabled ? 2.4 : 1.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        // 7. Crisp JetBrains Mono row labels (A–E, F–J)
        ctx.fillStyle = silk;
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const row of TERMINAL_ROWS) {
          const y = getTerminalRowY(row);
          const lbl = row.toUpperCase();
          ctx.fillText(lbl, 29, y + 0.5);
          ctx.fillText(lbl, width - 29, y + 0.5);
        }

        drawColumns(silk);

        // 9. Crisp 5-column pitch hairlines
        ctx.strokeStyle = dividerLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let col = 5; col < cols; col += 5) {
          const x = Math.round(BOARD_PAD_X + (col - 0.5) * PITCH) + 0.5;
          ctx.moveTo(x, TOP_ROWS_START_Y - 6);
          ctx.lineTo(x, TOP_ROWS_START_Y + 4 * PITCH + 6);
          ctx.moveTo(x, BOT_ROWS_START_Y - 6);
          ctx.lineTo(x, BOT_ROWS_START_Y + 4 * PITCH + 6);
        }
        ctx.stroke();

        // 10. All 830 / 400 Precision Square Pin Sockets
        // Deep #000000 contact cavity
        ctx.fillStyle = holeBg;
        for (let i = 0; i < holes.length; i++) {
          const h = holes[i];
          ctx.fillRect(h.x - 4.2, h.y - 4.2, 8.4, 8.4);
        }

        // Crisp machined white/silver full square aperture rim (unmistakable at 90-100% zoom!)
        ctx.strokeStyle = holeBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < holes.length; i++) {
          const h = holes[i];
          const rx = Math.round(h.x - 4.5) + 0.5;
          const ry = Math.round(h.y - 4.5) + 0.5;
          ctx.rect(rx, ry, 8, 8);
        }
        ctx.stroke();

        // Visible inner metallic dual vertical spring-clips
        ctx.strokeStyle = holeMetal;
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        for (let i = 0; i < holes.length; i++) {
          const h = holes[i];
          ctx.moveTo(h.x - 1.85, h.y - 2.1);
          ctx.lineTo(h.x - 1.85, h.y + 2.1);
          ctx.moveTo(h.x + 1.85, h.y - 2.1);
          ctx.lineTo(h.x + 1.85, h.y + 2.1);
        }
        ctx.stroke();

        ctx.restore();
        return;
      }

      // ======================================================================
      // CLASSIC IVORY ABS BREADBOARD FINISH (1-click toggleable companion)
      // ======================================================================
      const bbBody = token('--bb-body', theme === 'dark' ? '#e8e5dd' : '#fbfaf7');
      const bbEdge = token('--bb-body-edge', theme === 'dark' ? '#cfc9bc' : '#d4d0c5');
      const bbTrench = token('--bb-trench', theme === 'dark' ? '#d6d1c5' : '#e6e2d8');
      const bbTrenchInner = token('--bb-trench-inner', theme === 'dark' ? '#bcb6a8' : '#cbc5b7');
      const bbHoleOuter = token('--bb-hole-outer', '#25272d');
      const bbHoleInner = token('--bb-hole-inner', '#111216');
      const bbHoleMetal = token('--bb-hole-metal', '#82868f');
      const bbSilk = token('--bb-silk', '#4b4d54');
      const bbRailPos = token('--bb-rail-pos', '#dc2626');
      const bbRailNeg = token('--bb-rail-neg', '#2563eb');

      // Interlocking ABS dovetail side tabs
      ctx.fillStyle = bbEdge;
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 0.85;
      const drawDovetail = (x: number, dir: -1 | 1, y: number) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dir * 7, y + 4);
        ctx.lineTo(x + dir * 7, y + 22);
        ctx.lineTo(x, y + 26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      };
      drawDovetail(0, -1, 112);
      drawDovetail(0, -1, 254);
      drawDovetail(width, 1, 112);
      drawDovetail(width, 1, 254);

      // Outer ABS chassis bevel (crisp machined edge, zero muddy blur shadow)
      drawRoundedRect(ctx, 0.5, 0.5, width - 1, BOARD_HEIGHT - 1, 6);
      ctx.fillStyle = bbEdge;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();

      drawRoundedRect(ctx, 3, 3, width - 6, BOARD_HEIGHT - 8, 4.5);
      ctx.fillStyle = bbBody;
      ctx.fill();

      // Recessed power rail channels
      ctx.fillStyle = 'rgba(0,0,0,0.03)';
      ctx.strokeStyle = bbTrenchInner;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.9;
      drawRoundedRect(ctx, 14, 16, width - 28, 60, 3);
      ctx.fill();
      ctx.stroke();
      drawRoundedRect(ctx, 14, BOARD_HEIGHT - 78, width - 28, 60, 3);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Center DIP IC trench
      drawRoundedRect(ctx, 14, trenchTopY, width - 28, trenchHeight, 3);
      ctx.fillStyle = bbTrench;
      ctx.fill();
      ctx.strokeStyle = bbTrenchInner;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Power rail colored stripes
      const railLines = [
        { y: RAIL_TOP_POS_Y - 12, color: bbRailPos },
        { y: RAIL_TOP_NEG_Y + 12, color: bbRailNeg },
        { y: RAIL_BOT_POS_Y - 12, color: bbRailPos },
        { y: RAIL_BOT_NEG_Y + 12, color: bbRailNeg },
      ];
      ctx.lineCap = 'round';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      for (const line of railLines) {
        ctx.strokeStyle = line.color;
        if (boardSize === '830' && !bridgeSplitRails) {
          ctx.beginPath();
          ctx.moveTo(firstRailX - 6, line.y);
          ctx.lineTo(midLeftRailX + 6, line.y);
          ctx.moveTo(midRightRailX - 6, line.y);
          ctx.lineTo(lastRailX + 6, line.y);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(firstRailX - 6, line.y);
          ctx.lineTo(lastRailX + 6, line.y);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const marks = [
        { y: RAIL_TOP_POS_Y, sign: '+', color: bbRailPos },
        { y: RAIL_TOP_NEG_Y, sign: '−', color: bbRailNeg },
        { y: RAIL_BOT_POS_Y, sign: '+', color: bbRailPos },
        { y: RAIL_BOT_NEG_Y, sign: '−', color: bbRailNeg },
      ];
      for (const m of marks) {
        ctx.fillStyle = m.color;
        ctx.fillText(m.sign, 31, m.y + 0.5);
        ctx.fillText(m.sign, width - 31, m.y + 0.5);
      }

      if (psuAutoConnectRails) {
        const dots = [
          { y: RAIL_TOP_POS_Y, color: '#ef4444' },
          { y: RAIL_TOP_NEG_Y, color: '#3b82f6' },
          { y: RAIL_BOT_POS_Y, color: '#ef4444' },
          { y: RAIL_BOT_NEG_Y, color: '#3b82f6' },
        ];
        for (const d of dots) {
          ctx.fillStyle = psuEnabled ? d.color : '#64748b';
          ctx.globalAlpha = psuEnabled ? 0.95 : 0.35;
          ctx.beginPath();
          ctx.arc(20, d.y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = bbSilk;
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      for (const row of TERMINAL_ROWS) {
        const y = getTerminalRowY(row);
        ctx.fillText(row, 29, y + 0.5);
        ctx.fillText(row, width - 29, y + 0.5);
      }

      drawColumns(bbSilk);

      ctx.save();
      ctx.strokeStyle = bbSilk;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([2, 2]);
      for (let col = 5; col < cols; col += 5) {
        const x = BOARD_PAD_X + (col - 0.5) * PITCH;
        ctx.beginPath();
        ctx.moveTo(x, TOP_ROWS_START_Y - 6);
        ctx.lineTo(x, TOP_ROWS_START_Y + 4 * PITCH + 6);
        ctx.moveTo(x, BOT_ROWS_START_Y - 6);
        ctx.lineTo(x, BOT_ROWS_START_Y + 4 * PITCH + 6);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = bbHoleOuter;
      for (let i = 0; i < holes.length; i++) {
        const h = holes[i];
        ctx.fillRect(h.x - 4.1, h.y - 4.1, 8.2, 8.2);
      }

      ctx.fillStyle = bbHoleInner;
      for (let i = 0; i < holes.length; i++) {
        const h = holes[i];
        ctx.fillRect(h.x - 2.8, h.y - 2.8, 5.6, 5.6);
      }

      ctx.strokeStyle = bbHoleMetal;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      for (let i = 0; i < holes.length; i++) {
        const h = holes[i];
        ctx.moveTo(h.x - 1.8, h.y - 1.8);
        ctx.lineTo(h.x - 1.8, h.y + 1.8);
        ctx.moveTo(h.x + 1.8, h.y - 1.8);
        ctx.lineTo(h.x + 1.8, h.y + 1.8);
      }
      ctx.stroke();

      ctx.restore();
    }, [
      detailed,
      boardSize,
      bridgeSplitRails,
      psuAutoConnectRails,
      psuEnabled,
      theme,
      finish,
      width,
      cssWidth,
      cssHeight,
    ]);

    return (
      <canvas
        ref={canvasRef}
        className="workbench-breadboard-canvas"
        style={{
          position: 'absolute',
          left: -CANVAS_PAD,
          top: -CANVAS_PAD,
          width: cssWidth,
          height: cssHeight,
          pointerEvents: 'none',
        }}
      />
    );
  },
);

BreadboardCanvas.displayName = 'BreadboardCanvas';
