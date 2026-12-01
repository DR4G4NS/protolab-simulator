import { platformBridge } from '../../platform/nativeBridge';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Flag,
  Flame,
  Grid,
  Hand,
  Layers,
  Maximize2,
  MousePointer2,
  SlidersHorizontal,
  Spline,
  Thermometer,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ActiveProbeTarget,
  ComponentInstance,
  ComponentType,
  HoleId,
  TERMINAL_ROWS,
  TerminalRow,
  Wire,
  WireStyle,
  WireWaypoint,
} from '../../types/circuit';
import {
  COMPONENT_CATALOG,
  WIRE_COLORS,
  formatEngineering,
  isPlacementInBounds,
  isValidHole,
  makeRailHole,
  makeTerminalHole,
  parseHoleId,
} from '../../data/componentCatalog';
import {
  registerExportPngHandler,
  useSimulatorStore,
} from '../../store/useSimulatorStore';
import { telemetryBus } from '../../store/telemetryBus';
import {
  BOARD_HEIGHT,
  PITCH,
  PinCoord,
  Point2D,
  findNearestHole,
  formatHoleLabel,
  formatContactLabel,
  getLiftedContacts,
  getBoardWidth,
  getComponentPinCoords,
  getHolePosition,
  snapPointToComponentAnchor,
} from './geometry';
import { BreadboardCanvas, CANVAS_PAD } from './BreadboardCanvas';
import {
  DraggingWireState,
  LiveOverlayStage,
  MarqueeRect,
  OVERLAY_PAD,
} from './LiveOverlayCanvas';
import { ComponentRenderer } from './ComponentRenderer';
import { WireLayer } from './WireLayer';
import { DraggableProbeTarget, layoutProbeLabels, placedProbes, ProbeLeads, ProbeOverlay } from './ProbeOverlay';
import { ContextMenu, ContextMenuTarget } from './ContextMenu';
import { temperatureToIronbow, voltageToHeatColor } from './svgs/colorCodes';
import './WorkbenchCanvas.css';

const MIN_ZOOM = 0.18;
const MAX_ZOOM = 2.8;
const SVG_MARGIN = 80;

const PROBE_LABELS: Record<Exclude<ActiveProbeTarget, null>, string> = {
  'psu1-pos': 'Fuente CH1 Positivo (+)',
  'psu1-neg': 'Fuente CH1 Negativo (−)',
  'psu2-pos': 'Fuente CH2 Positivo (+)',
  'psu2-neg': 'Fuente CH2 Negativo (−)',
  'dmm-red': 'Multímetro 1 Roja (+)',
  'dmm-black': 'Multímetro 1 Negra (COM)',
  'dmm2-red': 'Multímetro 2 Roja (+)',
  'dmm2-black': 'Multímetro 2 Negra (COM)',
  'awg-out': 'Generador Señal (OUT)',
  'awg-gnd': 'Generador Masa (GND)',
  'scope-ch1': 'Osciloscopio CH1',
  'scope-ch2': 'Osciloscopio CH2',
  'scope-gnd': 'Osciloscopio GND',
  'logic-0': 'Canal Lógico D0',
  'logic-1': 'Canal Lógico D1',
  'logic-2': 'Canal Lógico D2',
  'logic-3': 'Canal Lógico D3',
  vflag: 'Etiqueta de Voltaje',
};

const WIRE_STYLES: { style: WireStyle; label: string }[] = [
  { style: 'curved', label: 'Curvo' },
  { style: 'orthogonal', label: 'Ortogonal' },
  { style: 'straight', label: 'Recto' },
  { style: 'rigid', label: 'Puente' },
];

interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export const WorkbenchCanvas: React.FC = () => {
  // Structural & UI store subscriptions ONLY — NEVER subscribes to Zustand `simulation`!
  const circuit = useSimulatorStore((s) => s.circuit);
  const probes = useSimulatorStore((s) => s.probes);
  const psuAutoConnectRails = useSimulatorStore((s) => s.instruments.psu.autoConnectRails);
  const psuEnabled = useSimulatorStore((s) => s.instruments.psu.enabled);
  const isRunning = useSimulatorStore((s) => s.isRunning);
  const theme = useSimulatorStore((s) => s.theme);

  const toolMode = useSimulatorStore((s) => s.toolMode);
  const placingComponentType = useSimulatorStore((s) => s.placingComponentType);
  const placingRotation = useSimulatorStore((s) => s.placingRotation);
  const wireColor = useSimulatorStore((s) => s.wireColor);
  const wireStyle = useSimulatorStore((s) => s.wireStyle);
  const activeProbeTarget = useSimulatorStore((s) => s.activeProbeTarget);
  const selectedComponentId = useSimulatorStore((s) => s.selectedComponentId);
  const selectedComponentIds = useSimulatorStore((s) => s.selectedComponentIds);
  const selectedWireId = useSimulatorStore((s) => s.selectedWireId);

  const showCurrentFlow = useSimulatorStore((s) => s.showCurrentFlow);
  const showVoltageMap = useSimulatorStore((s) => s.showVoltageMap);
  const showThermalMap = useSimulatorStore((s) => s.showThermalMap);
  const showGrid = useSimulatorStore((s) => s.showGrid);
  const breadboardFinish = useSimulatorStore((s) => s.breadboardFinish);

  // Store actions
  const addComponent = useSimulatorStore((s) => s.addComponent);
  const moveComponent = useSimulatorStore((s) => s.moveComponent);
  const moveSelectedComponentsBy = useSimulatorStore((s) => s.moveSelectedComponentsBy);
  const rotateComponent = useSimulatorStore((s) => s.rotateComponent);
  const flipComponent = useSimulatorStore((s) => s.flipComponent);
  const updateComponentProperty = useSimulatorStore((s) => s.updateComponentProperty);
  const updateComponentSpan = useSimulatorStore((s) => s.updateComponentSpan);
  const resetBurnedComponent = useSimulatorStore((s) => s.resetBurnedComponent);
  const removeComponent = useSimulatorStore((s) => s.removeComponent);
  const addWire = useSimulatorStore((s) => s.addWire);
  const moveWireEndpoint = useSimulatorStore((s) => s.moveWireEndpoint);
  const updateWireWaypoints = useSimulatorStore((s) => s.updateWireWaypoints);
  const updateWireColor = useSimulatorStore((s) => s.updateWireColor);
  const updateWireStyle = useSimulatorStore((s) => s.updateWireStyle);
  const reverseWire = useSimulatorStore((s) => s.reverseWire);
  const removeWire = useSimulatorStore((s) => s.removeWire);
  const setBoardSize = useSimulatorStore((s) => s.setBoardSize);
  const setActiveInstrumentTab = useSimulatorStore((s) => s.setActiveInstrumentTab);
  const activePresetId = useSimulatorStore((s) => s.activePresetId);
  const setToolMode = useSimulatorStore((s) => s.setToolMode);
  const rotatePlacementPreview = useSimulatorStore((s) => s.rotatePlacementPreview);
  const cancelTool = useSimulatorStore((s) => s.cancelTool);
  const setWireColor = useSimulatorStore((s) => s.setWireColor);
  const setWireStyle = useSimulatorStore((s) => s.setWireStyle);
  const selectComponent = useSimulatorStore((s) => s.selectComponent);
  const selectMultipleComponents = useSimulatorStore((s) => s.selectMultipleComponents);
  const selectWire = useSimulatorStore((s) => s.selectWire);
  const clearSelection = useSimulatorStore((s) => s.clearSelection);
  const deleteSelected = useSimulatorStore((s) => s.deleteSelected);
  const duplicateSelected = useSimulatorStore((s) => s.duplicateSelected);
  const startPlacingProbe = useSimulatorStore((s) => s.startPlacingProbe);
  const setProbeHole = useSimulatorStore((s) => s.setProbeHole);
  const toggleVoltageFlag = useSimulatorStore((s) => s.toggleVoltageFlag);
  const toggleCurrentFlow = useSimulatorStore((s) => s.toggleCurrentFlow);
  const toggleVoltageMap = useSimulatorStore((s) => s.toggleVoltageMap);
  const toggleThermalMap = useSimulatorStore((s) => s.toggleThermalMap);
  const toggleGrid = useSimulatorStore((s) => s.toggleGrid);
  const toggleBreadboardFinish = useSimulatorStore((s) => s.toggleBreadboardFinish);
  const undo = useSimulatorStore((s) => s.undo);
  const redo = useSimulatorStore((s) => s.redo);
  const getConnectedHoles = useSimulatorStore((s) => s.getConnectedHoles);

  // Direct DOM refs for 0-React-rerender pan/zoom, grid, zoom readout, HUD & PNG export
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageTransformRef = useRef<HTMLDivElement | null>(null);
  const svgLayerRef = useRef<SVGSVGElement | null>(null);
  const underCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomReadoutRef = useRef<HTMLSpanElement | null>(null);
  const holeHudRef = useRef<HTMLDivElement | null>(null);
  const holeHudSwatchRef = useRef<HTMLSpanElement | null>(null);
  const holeHudCoordRef = useRef<HTMLSpanElement | null>(null);
  const holeHudVoltRef = useRef<HTMLSpanElement | null>(null);

  // Imperative viewport (NEVER triggers React renders on pan/zoom!)
  const viewportRef = useRef<Viewport>({ x: 40, y: 40, scale: 1 });
  const userManuallyAdjustedRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; vpX: number; vpY: number } | null>(
    null,
  );

  // Imperative interaction refs consumed directly by 60fps LiveOverlayStage
  const hoveredHoleRef = useRef<HoleId | null>(null);
  const connectedHolesRef = useRef<HoleId[]>([]);
  const hoveredWireRef = useRef<Wire | null>(null);
  const hoveredPinRef = useRef<{ comp: ComponentInstance; pin: PinCoord } | null>(null);
  const cursorBoardPosRef = useRef<Point2D | null>(null);
  const wireStartHoleRef = useRef<HoleId | null>(null);
  const wireWaypointsRef = useRef<WireWaypoint[]>([]);
  const wireColorRef = useRef<string>(wireColor);
  const wireStyleRef = useRef<WireStyle>(wireStyle);
  const draggingWireRef = useRef<DraggingWireState | null>(null);
  const probePressRef = useRef<{ target: DraggableProbeTarget; x: number; y: number; pointer: number } | null>(null);
  const draggingProbeRef = useRef<DraggableProbeTarget | null>(null);
  const activeProbeTargetRef = useRef<ActiveProbeTarget>(activeProbeTarget);
  const marqueeRectRef = useRef<MarqueeRect | null>(null);
  const quickBridgeActiveRef = useRef(false);
  const [spanPreview, setSpanPreview] = useState<ComponentInstance | null>(null);
  const resizingSpanRef = useRef<{ comp: ComponentInstance; lastSpan: number } | null>(null);
  const interactionVersionRef = useRef(0);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    wireColorRef.current = wireColor;
    wireStyleRef.current = wireStyle;
    activeProbeTargetRef.current = activeProbeTarget;
    interactionVersionRef.current += 1;
    window.dispatchEvent(new Event('protolab-overlay'));
  }, [wireColor, wireStyle, activeProbeTarget]);

  const overlayRefs = useMemo(
    () => ({
      hoveredHole: hoveredHoleRef,
      connectedHoles: connectedHolesRef,
      cursorBoardPos: cursorBoardPosRef,
      wireStartHole: wireStartHoleRef,
      wireWaypoints: wireWaypointsRef,
      wireColor: wireColorRef,
      wireStyle: wireStyleRef,
      draggingWire: draggingWireRef,
      draggingProbe: draggingProbeRef,
      activeProbeTarget: activeProbeTargetRef,
      marqueeRect: marqueeRectRef,
      interactionVersion: interactionVersionRef,
    }),
    [],
  );

  // Minimal discrete React state (NEVER updates on pixel mousemove!)
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanningUi, setIsPanningUi] = useState(false);
  const [wireStartUi, setWireStartUi] = useState<HoleId | null>(null);
  const [detailedBoard, setDetailedBoard] = useState(false);
  const [showProbeLeads, setShowProbeLeads] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [wirePopoverOpen, setWirePopoverOpen] = useState(false);
  const [draggingWireIdUi, setDraggingWireIdUi] = useState<string | null>(null);
  const [draggingProbeUi, setDraggingProbeUi] = useState<ActiveProbeTarget>(null);
  const [dndCompType, setDndCompType] = useState<ComponentType | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [viewMessage, setViewMessage] = useState('');
  const [coordinateError, setCoordinateError] = useState('');
  const viewMenuRef = useRef<HTMLDetailsElement>(null);

  const [placeGhostAnchor, setPlaceGhostAnchor] = useState<{ col: number; row: TerminalRow } | null>(
    null,
  );
  const [draggingComp, setDraggingComp] = useState<{
    comp: ComponentInstance;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    ghostCol: number;
    ghostRow: TerminalRow;
  } | null>(null);

  const boardW = getBoardWidth(circuit.boardSize);
  const liftedContacts = useMemo(() => getLiftedContacts(circuit.components, circuit.boardSize),
    [circuit.components, circuit.boardSize]);

  const markers = useMemo(() => layoutProbeLabels(probes, circuit.boardSize, circuit.components, circuit.wires, liftedContacts),
    [probes, circuit.boardSize, circuit.components, circuit.wires, liftedContacts]);

  const bumpOverlay = useCallback(() => {
    interactionVersionRef.current += 1;
    window.dispatchEvent(new Event('protolab-overlay'));
  }, []);

  useEffect(bumpOverlay, [bumpOverlay, selectedComponentId, selectedComponentIds, selectedWireId]);

  // Register PNG board snapshot exporter for TopBar & CommandPalette
  useEffect(() => {
    const exportPng = () => {
      const bbCanvas = containerRef.current?.querySelector(
        '.workbench-breadboard-canvas',
      ) as HTMLCanvasElement | null;
      const svgEl = svgLayerRef.current;
      if (!bbCanvas || !svgEl) return;

      const pad = 36;
      const outW = boardW + pad * 2;
      const outH = BOARD_HEIGHT + pad * 2 + 28;
      const dpr = 2;
      const out = document.createElement('canvas');
      out.width = outW * dpr;
      out.height = outH * dpr;
      const ctx = out.getContext('2d');
      if (!ctx) return;

      ctx.scale(dpr, dpr);
      const benchBg =
        getComputedStyle(document.documentElement).getPropertyValue('--bg-bench').trim() ||
        '#101114';
      ctx.fillStyle = benchBg;
      ctx.fillRect(0, 0, outW, outH);

      // Draw breadboard canvas
      ctx.drawImage(
        bbCanvas,
        pad - CANVAS_PAD,
        pad - CANVAS_PAD,
        boardW + CANVAS_PAD * 2,
        BOARD_HEIGHT + CANVAS_PAD * 2,
      );

      // Draw underlay canvas
      if (underCanvasRef.current) {
        ctx.drawImage(
          underCanvasRef.current,
          pad - OVERLAY_PAD,
          pad - OVERLAY_PAD,
          boardW + OVERLAY_PAD * 2,
          BOARD_HEIGHT + OVERLAY_PAD * 2,
        );
      }

      // Serialize SVG layer -> Image -> composite + overlay canvas -> download
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      const details = svgEl.querySelectorAll('.workbench-part-detail');
      clone.querySelectorAll<SVGTextElement>('.workbench-part-detail').forEach((label, index) => {
        const style = getComputedStyle(details[index]);
        for (const name of ['display', 'font', 'text-anchor', 'fill', 'stroke', 'stroke-width', 'paint-order']) {
          label.style.setProperty(name, style.getPropertyValue(name));
        }
      });
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const svgText = new XMLSerializer().serializeToString(clone);
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(
          img,
          pad - SVG_MARGIN,
          pad - SVG_MARGIN,
          boardW + SVG_MARGIN * 2,
          BOARD_HEIGHT + SVG_MARGIN * 2,
        );
        if (overCanvasRef.current) {
          ctx.drawImage(
            overCanvasRef.current,
            pad - OVERLAY_PAD,
            pad - OVERLAY_PAD,
            boardW + OVERLAY_PAD * 2,
            BOARD_HEIGHT + OVERLAY_PAD * 2,
          );
        }
        // Subtle hardware engineering footer watermark
        ctx.fillStyle = theme === 'dark' ? 'rgba(242,239,233,0.45)' : 'rgba(24,25,29,0.5)';
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(`PROTOLAB · ${circuit.boardSize} PTS`, pad, outH - 12);
        URL.revokeObjectURL(url);

        void platformBridge.saveFile({filename: `protolab-circuito-${Date.now().toString(36)}.png`,
          mimeType: 'image/png', content: out.toDataURL('image/png').split(',')[1], encoding: 'base64'}).catch(error => setCoordinateError(String(error)));

      };
      img.src = url;
    };

    registerExportPngHandler(exportPng);
    return () => registerExportPngHandler(null);
  }, [boardW, circuit.boardSize, theme]);

  // Imperatively apply pan/zoom transform + ESD dot-grid + zoom % readout (0 React renders)
  const applyViewportDom = useCallback(
    (vp: Viewport) => {
      viewportRef.current = vp;
      stageTransformRef.current?.style.setProperty('--hit-scale', String(1 / Math.min(1, vp.scale)));
      if (stageTransformRef.current) {
        stageTransformRef.current.style.transform = `translate(${vp.x.toFixed(1)}px, ${vp.y.toFixed(1)}px) scale(${vp.scale.toFixed(4)})`;
        const detailed = vp.scale >= 1.16;
        if (stageTransformRef.current.dataset.detail !== String(detailed)) {
          stageTransformRef.current.dataset.detail = String(detailed);
          setDetailedBoard(detailed);
        }
      }
      if (zoomReadoutRef.current) {
        zoomReadoutRef.current.textContent = `${Math.round(vp.scale * 100)}%`;
      }
      if (containerRef.current) {
        if (showGrid) {
          const spacing = Math.max(10, 24 * vp.scale);
          containerRef.current.style.backgroundImage =
            'radial-gradient(var(--bb-dot-grid) 1.25px, transparent 1.25px)';
          containerRef.current.style.backgroundSize = `${spacing.toFixed(1)}px ${spacing.toFixed(1)}px`;
          containerRef.current.style.backgroundPosition = `${(vp.x % spacing).toFixed(1)}px ${(vp.y % spacing).toFixed(1)}px`;
        } else {
          containerRef.current.style.backgroundImage = 'none';
        }
      }
    },
    [showGrid],
  );

  useEffect(() => {
    applyViewportDom(viewportRef.current);
  }, [showGrid, applyViewportDom]);

  // Imperatively update floating top-left Hole / Pin / Wire HUD pill (0 React renders!)
  const updateHoleHudDom = useCallback(() => {
    const hud = holeHudRef.current;
    if (!hud) return;

    const pinHover = hoveredPinRef.current;
    if (pinHover) {
      const res = telemetryBus.getResult();
      const tel = res.componentTelemetry[pinHover.comp.id];
      const v = tel?.pinVoltages?.[pinHover.pin.id] ?? res.nodeVoltages[pinHover.pin.holeId];
      const tempC = tel?.temperatureC;
      const vText =
        v !== undefined && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(2)} V` : 'FLT';
      const tempText = tempC !== undefined ? ` · ${Math.round(tempC)}°C` : '';
      const iText =
        tel && Math.abs(tel.current) > 1e-6 ? ` · ${formatEngineering(tel.current, 'A', 1)}` : '';
      if (holeHudSwatchRef.current) holeHudSwatchRef.current.style.display = 'none';
      if (holeHudCoordRef.current) {
        holeHudCoordRef.current.textContent = `${pinHover.comp.label} · ${pinHover.pin.name}`;
      }
      if (holeHudVoltRef.current) {
        holeHudVoltRef.current.textContent = `${vText}${iText}${tempText}`;
      }
      hud.classList.add('visible');
      return;
    }

    const wire = hoveredWireRef.current;
    if (wire) {
      const res = telemetryBus.getResult();
      const wTel = res.wireTelemetry?.[wire.id];
      const current = wTel?.current ?? res.wireCurrents[wire.id] ?? 0;
      const voltage = res.nodeVoltages[wire.fromHole];
      const iText = Math.abs(current) < 1e-6 ? '0 mA' : formatEngineering(current, 'A', 2);
      const vText =
        voltage !== undefined && Number.isFinite(voltage)
          ? `${voltage >= 0 ? '+' : ''}${voltage.toFixed(2)} V`
          : '— V';
      const tText = wTel && wTel.temperatureC > 32 ? ` · ${Math.round(wTel.temperatureC)}°C` : '';
      if (holeHudSwatchRef.current) {
        holeHudSwatchRef.current.style.display = 'inline-block';
        holeHudSwatchRef.current.style.backgroundColor = wire.color;
      }
      if (holeHudCoordRef.current) {
        holeHudCoordRef.current.textContent = `${formatHoleLabel(wire.fromHole).toUpperCase()} ↔ ${formatHoleLabel(wire.toHole).toUpperCase()}`;
      }
      if (holeHudVoltRef.current) {
        holeHudVoltRef.current.textContent = `${iText} · ${vText}${tText}`;
      }
      hud.classList.add('visible');
      return;
    }

    const hid = hoveredHoleRef.current;
    if (hid) {
      const v = telemetryBus.getHoleVoltage(hid);
      if (holeHudSwatchRef.current) holeHudSwatchRef.current.style.display = 'none';
      if (holeHudCoordRef.current) {
        holeHudCoordRef.current.textContent = formatContactLabel(hid, useSimulatorStore.getState().circuit.components).toUpperCase();
      }
      if (holeHudVoltRef.current) {
        holeHudVoltRef.current.textContent =
          v !== undefined && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(2)} V` : 'Flotante';
      }
      hud.classList.add('visible');
      return;
    }

    hud.classList.remove('visible');
  }, []);

  useEffect(() => {
    let lastHudUpdate = 0;
    return telemetryBus.subscribe(() => {
      if (!hoveredHoleRef.current && !hoveredWireRef.current && !hoveredPinRef.current) return;
      const now = performance.now();
      if (now - lastHudUpdate > 90) {
        lastHudUpdate = now;
        updateHoleHudDom();
      }
    });
  }, [updateHoleHudDom]);

  const clientToBoard = useCallback((clientX: number, clientY: number): Point2D => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const vp = viewportRef.current;
    return {
      x: (clientX - rect.left - vp.x) / vp.scale,
      y: (clientY - rect.top - vp.y) / vp.scale,
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    const focus = (event: Event) => {
      const {componentId, wireId} = (event as CustomEvent).detail;
      const comp = circuit.components.find(c => c.id === componentId);
      const wire = circuit.wires.find(w => w.id === wireId);
      const points = comp ? getComponentPinCoords(comp, circuit.boardSize) : wire ?
        [getHolePosition(wire.fromHole, circuit.boardSize), ...(wire.waypoints ?? []),
         getHolePosition(wire.toHole, circuit.boardSize)].filter((p): p is Point2D => !!p) : [];
      const stage = containerRef.current;
      if (!points.length || !stage) return;
      const start = {...viewportRef.current};
      const center = (key: 'x' | 'y') => (Math.min(...points.map(p => p[key])) + Math.max(...points.map(p => p[key]))) / 2;
      const rect = stage.getBoundingClientRect();
      let free = {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
      for (const selector of ['.pl-palette', '.pl-inspector-float']) {
        const box = stage.closest('.protolab-workspace')?.querySelector(selector)?.getBoundingClientRect();
        if (!box || box.right <= free.left || box.left >= free.right || box.bottom <= free.top || box.top >= free.bottom) continue;
        const candidates = [{...free, left: box.right}, {...free, right: box.left},
          {...free, top: box.bottom}, {...free, bottom: box.top}];
        const area = (r: typeof free) => Math.max(0, r.right-r.left) * Math.max(0, r.bottom-r.top);
        const best = candidates.reduce((a,b) => area(a) > area(b) ? a : b);
        if (area(best)) free = best;
      }
      const dx = (free.left + free.right)/2 - rect.left - center('x') * start.scale - start.x;
      const dy = (free.top + free.bottom)/2 - rect.top - center('y') * start.scale - start.y;
      const begin = performance.now();
      cancelAnimationFrame(frame);
      userManuallyAdjustedRef.current = true;
      const move = (now: number) => {
        const t = Math.min(1, (now - begin) / 220);
        const f = 1 - (1 - t) ** 3;
        applyViewportDom({...start, x: start.x + dx*f, y: start.y + dy*f});
        if (t < 1) frame = requestAnimationFrame(move);
      };
      frame = requestAnimationFrame(move);
    };
    window.addEventListener('protolab-focus', focus);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('protolab-focus', focus); };
  }, [applyViewportDom, circuit]);

  // Auto-fit breadboard LARGE & centered
  const fitBoardToView = useCallback(
    (resetManual = false, circuitOnly = false, wholeBoard = false) => {
      if (resetManual) userManuallyAdjustedRef.current = circuitOnly;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 60) return;

      const compact = rect.width < 560;
      const padX = compact ? 14 : 28;
      const padTop = compact ? 60 : 42;
      const padBottom = compact && rect.width < 360 ? 108 : 74;
      const availW = Math.max(60, rect.width - padX * 2);
      const availH = Math.max(40, rect.height - padTop - padBottom);
      let bounds = { left: 0, top: 0, right: boardW, bottom: BOARD_HEIGHT };

      const { circuit: currentCircuit, probes: currentProbes, activePresetId: preset } = useSimulatorStore.getState();
      if (!wholeBoard && (circuitOnly || compact || preset)) {
        const points = currentCircuit.components.flatMap((component) =>
          getComponentPinCoords(component, currentCircuit.boardSize));
        const wirePoints = currentCircuit.wires.flatMap((wire) => [
          getHolePosition(wire.fromHole, currentCircuit.boardSize),
          ...(wire.waypoints ?? []),
          getHolePosition(wire.toHole, currentCircuit.boardSize),
        ]);
        const probePoints = placedProbes(currentProbes, currentCircuit.boardSize, getLiftedContacts(currentCircuit.components, currentCircuit.boardSize)).map(p => p.tip);
        const flags = currentProbes.voltageFlags.map(id => getHolePosition(id, currentCircuit.boardSize));
        const circuitPoints = [...points, ...probePoints, ...wirePoints, ...flags].filter((p): p is Point2D => p !== null);
        if (circuitPoints.length) {
          const xs = circuitPoints.map((point) => point.x);
          const ys = circuitPoints.map((point) => point.y);
          bounds = { left: Math.min(...xs) - 46, right: Math.max(...xs) + 46,
            top: Math.min(...ys) - 40, bottom: Math.max(...ys) + 40 };
        }
      }

      const width = bounds.right - bounds.left;
      const height = bounds.bottom - bounds.top;
      const scale = Math.max(MIN_ZOOM, Math.min(circuitOnly ? 2.35 : 1.45, availW / width, availH / height));
      const x = (rect.width - width * scale) / 2 - bounds.left * scale;
      const y = padTop + (availH - height * scale) / 2 - bounds.top * scale;
      applyViewportDom({ x, y, scale });
    },
    [boardW, applyViewportDom],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    fitBoardToView(false);
    const ro = new ResizeObserver(() => {
      if (!userManuallyAdjustedRef.current) fitBoardToView(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitBoardToView]);

  useEffect(() => {
    fitBoardToView(true);
  }, [circuit.boardSize, fitBoardToView]);

  useEffect(() => {
    if (activePresetId) fitBoardToView(true);
  }, [activePresetId, fitBoardToView]);

  useEffect(() => {
    if (toolMode !== 'wire') {
      wireStartHoleRef.current = null;
      wireWaypointsRef.current = [];
      setWireStartUi(null);
      bumpOverlay();
    }
    if (toolMode !== 'place') setPlaceGhostAnchor(null);
  }, [toolMode, bumpOverlay]);

  useEffect(() => {
    setCoordinateError('');
  }, [toolMode, placingComponentType, activeProbeTarget]);

  useEffect(() => {
    if (!viewOpen) return;
    return platformBridge.registerBack(() => {
      const menu = viewMenuRef.current;
      if (!menu?.open) return false;
      menu.open = false;
      menu.querySelector('summary')?.focus();
      return true;
    });
  }, [viewOpen]);

  useEffect(() => {
    if (!wirePopoverOpen) return;
    const removeBack = platformBridge.registerBack(() => { setWirePopoverOpen(false); return true; });
    const onDown = () => setWirePopoverOpen(false);
    window.addEventListener('pointerdown', onDown);
    return () => { removeBack(); window.removeEventListener('pointerdown', onDown); };
  }, [wirePopoverOpen]);

  // Keyboard shortcuts (deferring Ctrl+K/C/V/D and F-flip to App.tsx cleanly!)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) && e.key !== 'Escape') return;

      if (e.code === 'Space' && !e.repeat) {
        if (e.target instanceof Element && e.target.closest('button, summary, a[href]')) return;
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === 'Escape') {
        setContextMenu(null);
        if (wireStartHoleRef.current) {
          wireStartHoleRef.current = null;
          wireWaypointsRef.current = [];
          setWireStartUi(null);
          bumpOverlay();
        } else if (toolMode !== 'select') {
          cancelTool();
        } else {
          clearSelection();
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedComponentId || selectedComponentIds.length > 0 || selectedWireId) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'r') {
        if (toolMode === 'place' && placingComponentType) {
          e.preventDefault();
          rotatePlacementPreview();
        } else if (selectedComponentId) {
          e.preventDefault();
          rotateComponent(selectedComponentId);
        }
      } else if (k === 'v') {
        setToolMode('select');
      } else if (k === 'w') {
        setToolMode('wire');
      } else if (k === 'h') {
        setToolMode('pan');
      } else if (k === '0') {
        fitBoardToView(true);
      } else if (k === 't') {
        toggleThermalMap();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    toolMode,
    placingComponentType,
    selectedComponentId,
    selectedComponentIds,
    selectedWireId,
    cancelTool,
    clearSelection,
    deleteSelected,
    rotatePlacementPreview,
    rotateComponent,
    setToolMode,
    fitBoardToView,
    toggleThermalMap,
    bumpOverlay,
    undo,
    redo,
  ]);

  // Cursor-centered imperative zoom
  const zoomAtPoint = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      userManuallyAdjustedRef.current = true;
      const cx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const cy = clientY !== undefined ? clientY - rect.top : rect.height / 2;
      const prev = viewportRef.current;
      const nextScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      applyViewportDom({
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      });
    },
    [applyViewportDom],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAtPoint(factor, e.clientX, e.clientY);
    },
    [zoomAtPoint],
  );

  // Discrete placement / drag ghost component
  const ghostInfo = useMemo<{ comp: ComponentInstance | null; valid: boolean }>(() => {
    if (draggingComp && draggingComp.moved) {
      const candidate: ComponentInstance = {
        ...draggingComp.comp,
        col: draggingComp.ghostCol,
        row: draggingComp.ghostRow,
      };
      const valid = isPlacementInBounds(
        candidate.type,
        candidate.col,
        candidate.row,
        candidate.rotation,
        candidate.span,
        circuit.boardSize,
      );
      return { comp: candidate, valid };
    }

    const activeType = dndCompType ?? (toolMode === 'place' ? placingComponentType : null);
    if (!activeType || !placeGhostAnchor) return { comp: null, valid: true };

    const entry = COMPONENT_CATALOG[activeType];
    const rot = dndCompType ? entry.allowedRotations[0] : placingRotation;
    const valid = isPlacementInBounds(
      activeType,
      placeGhostAnchor.col,
      placeGhostAnchor.row,
      rot,
      entry.defaultSpan,
      circuit.boardSize,
    );
    return {
      comp: {
        id: '__ghost__',
        type: activeType,
        label: entry.prefix,
        col: placeGhostAnchor.col,
        row: placeGhostAnchor.row,
        rotation: rot,
        span: entry.defaultSpan,
        properties: entry.defaultProperties,
      },
      valid,
    };
  }, [draggingComp, dndCompType, toolMode, placingComponentType, placingRotation, placeGhostAnchor, circuit.boardSize]);

  const probeContactAt = useCallback((point: Point2D, radius: number, target: ActiveProbeTarget) => {
    const hole = findNearestHole(point.x, point.y, circuit.boardSize, radius);
    let best = hole?.id ?? null;
    let distance = hole ? Math.hypot(point.x - hole.x, point.y - hole.y) : radius;
    if (target?.startsWith('dmm')) {
      for (const [id, tip] of liftedContacts) {
        const d = Math.hypot(point.x - tip.x, point.y - tip.y);
        if (d <= Math.min(8, distance)) { best = id; distance = d; }
      }
    }
    return best;
  }, [circuit.boardSize, liftedContacts]);

  const updateHoverFromBoardPt = useCallback(
    (boardPt: Point2D) => {
      const nextId = probeContactAt(boardPt, snapRadius(), draggingProbeRef.current ?? activeProbeTargetRef.current);
      if (nextId !== hoveredHoleRef.current) {
        hoveredHoleRef.current = nextId;
        connectedHolesRef.current = nextId ? getConnectedHoles(nextId) : [];
        bumpOverlay();
        updateHoleHudDom();
      }
    },
    [probeContactAt, getConnectedHoles, bumpOverlay, updateHoleHudDom],
  );

  const contacts = useRef(new Map<number, Point2D & {pointerType: string}>());
  const pointerKind = useRef('mouse');
  const penLift = useRef(-Infinity);
  const rejectedPointers = useRef(new Set<number>());
  const precisionPoint = useRef<Point2D | null>(null);
  const pinch = useRef<{distance: number; anchor: Point2D; scale: number} | null>(null);
  const consumed = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressOrigin = useRef<Point2D | null>(null);
  const lastSnap = useRef<HoleId | null>(null);
  const loupe = useRef<HTMLDivElement>(null);
  const snapRadius = () => pointerKind.current === 'pen' ? 8 : pointerKind.current === 'touch' ? Math.min(40, 17 / Math.max(0.35, viewportRef.current.scale)) : 12;
  function preview(point: Point2D, hole: HoleId | null, valid = !!hole) {
    const wire = draggingWireRef.current;
    if (wire && (wire.mode === 'from' || wire.mode === 'to')) {
      valid &&= hole !== wire.wire.fromHole && hole !== wire.wire.toHole;
    } else if (wireStartHoleRef.current) valid &&= hole !== wireStartHoleRef.current;
    precisionPoint.current = point;
    if (contacts.current.size && hole && valid && lastSnap.current !== hole) platformBridge.triggerHaptic('hole-snap');
    lastSnap.current = valid ? hole : null;
    const el = loupe.current, stage = containerRef.current;
    if (!el || !stage || pointerKind.current !== 'touch' || !contacts.current.size) return;
    const bb = stage.querySelector<HTMLCanvasElement>('.workbench-breadboard-canvas');
    const ctx = el.querySelector('canvas')?.getContext('2d');
    if (!bb || !ctx) return;
    const vp = viewportRef.current;
    const fingerX = point.x * vp.scale + vp.x, fingerY = point.y * vp.scale + vp.y;
    const center = hole ? getHolePosition(hole, circuit.boardSize) ?? liftedContacts.get(hole) ?? point : point;
    el.hidden = false;
    el.style.left = Math.max(0, Math.min(stage.clientWidth - 124, fingerX + 18)) + 'px';
    el.style.top = Math.max(0, Math.min(stage.clientHeight - 124, fingerY - 144)) + 'px';
    const ratio = bb.width / (boardW + 2 * CANVAS_PAD);
    const radius = 62 / (2.4 * vp.scale);
    ctx.clearRect(0,0,248,248);
    ctx.drawImage(bb, (center.x + CANVAS_PAD - radius)*ratio, (center.y + CANVAS_PAD - radius)*ratio,
      2*radius*ratio, 2*radius*ratio, 0,0,248,248);
    el.dataset.valid = String(valid);
    const voltage = hole ? telemetryBus.getHoleVoltage(hole) : undefined;
    const label = hole ? formatContactLabel(hole, circuit.components) : 'Sin contacto';
    const parsed = hole && parseHoleId(hole);
    const output = el.querySelector('output')!;
    output.dataset.label = [hole, parsed && parsed.kind === 'terminal'
      ? `Tira ${parsed.col} (${parsed.half === 'top' ? 'a-e' : 'f-j'})` : label].filter(Boolean).join(' · ');
    output.textContent = output.dataset.label + (voltage === undefined ? '' : ' · ' + voltage.toFixed(2) + ' V');
  }
  useEffect(() => telemetryBus.subscribe(({result}) => {
    const el = loupe.current, id = lastSnap.current;
    if (!el || el.hidden || !id) return;
    const output = el.querySelector('output')!;
    const label = output.dataset.label ?? id;
    const voltage = result.nodeVoltages[id];
    output.textContent = voltage === undefined ? label : label + ' · ' + voltage.toFixed(2) + ' V';
  }), []);
  const cancelDrag = useCallback(() => {
    clearTimeout(pressTimer.current);
    pressOrigin.current = null;
    probePressRef.current = null;
    draggingProbeRef.current = null;
    draggingWireRef.current = null;
    quickBridgeActiveRef.current = false;
    marqueeRectRef.current = null;
    resizingSpanRef.current = null;
    setSpanPreview(null);
    wireStartHoleRef.current = null;
    wireWaypointsRef.current = [];
    panStartRef.current = null;
    isPanningRef.current = false;
    lastSnap.current = null;
    if (loupe.current) loupe.current.hidden = true;
    setDraggingComp(null); setDraggingProbeUi(null); setDraggingWireIdUi(null);
    setWireStartUi(null); setPlaceGhostAnchor(null); setIsPanningUi(false); setSpacePressed(false);
    suppressNextClickRef.current = true;
    bumpOverlay();
  }, [bumpOverlay]);
  useEffect(() => {
    function blur() {
      contacts.current.clear();
      pinch.current = null;
      consumed.current = false;
      cancelDrag();
    }
    window.addEventListener('blur', blur);
    return () => { clearTimeout(pressTimer.current); window.removeEventListener('blur', blur); };
  }, [cancelDrag]);

  useEffect(() => {
    const sync = () => {
      const s = useSimulatorStore.getState();
      return !!(contextMenu || wireStartUi || s.commandPaletteOpen || s.challengesOpen ||
        s.activeProbeTarget || s.paletteOpen || s.inspectorOpen || s.selectedComponentId || s.selectedWireId || s.dockOpen);
    };
    let remove: (() => void) | undefined;
    function refresh() {
      if (!sync()) { remove?.(); remove = undefined; return; }
      remove ??= platformBridge.registerBack(() => {
        const s = useSimulatorStore.getState();
        if (s.commandPaletteOpen) s.setCommandPaletteOpen(false);
        else if (contextMenu) setContextMenu(null);
        else if (s.challengesOpen) s.setChallengesOpen(false);
        else if (wireStartHoleRef.current) cancelDrag();
        else if (s.activeProbeTarget) s.cancelTool();
        else if (s.inspectorOpen || s.selectedComponentId || s.selectedWireId) { s.clearSelection(); s.setInspectorOpen(false); }
        else if (s.paletteOpen) s.setPaletteOpen(false);
        else if (s.dockOpen) s.setDockOpen(false);
        else return false;
        return true;
      });
    }
    refresh();
    const stop = useSimulatorStore.subscribe(refresh);
    return () => { stop(); remove?.(); };
  }, [contextMenu, wireStartUi, cancelDrag]);

  function captureDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as Element;
    if (!e.currentTarget.contains(target) || target.closest('button, input, form, .workbench-dock-pill, .workbench-mode-pill')) return;
    rejectedPointers.current.delete(e.pointerId);
    if (e.pointerType === 'touch' && (performance.now() - penLift.current < 250 ||
        [...contacts.current.values()].some(p => p.pointerType === 'pen'))) {
      rejectedPointers.current.add(e.pointerId);
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (e.pointerType === 'pen' && contacts.current.size) {
      for (const id of contacts.current.keys()) rejectedPointers.current.add(id);
      contacts.current.clear();
      cancelDrag();
    }
    if (!contacts.current.size) { consumed.current = false; pinch.current = null; suppressNextClickRef.current = false; }
    pointerKind.current = e.pointerType;
    contacts.current.set(e.pointerId, {x:e.clientX, y:e.clientY, pointerType:e.pointerType});
    if (e.button === 0 || e.button === 1) target.setPointerCapture(e.pointerId);
    const touches = [...contacts.current.values()];
    if (touches.length >= 2) {
      cancelDrag();
      consumed.current = true;
      const [a,b] = touches;
      pinch.current = {distance: Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),
        anchor: clientToBoard((a.x+b.x)/2,(a.y+b.y)/2), scale: viewportRef.current.scale};
      e.stopPropagation(); e.preventDefault(); return;
    }
    lastSnap.current = null;
    precisionPoint.current = null;
    if (e.pointerType !== 'touch') return;
    const boardPt = clientToBoard(e.clientX, e.clientY);
    if (toolMode === 'wire' || toolMode === 'probe') {
      preview(boardPt, probeContactAt(boardPt, snapRadius(), activeProbeTarget));
    } else if (toolMode === 'place' && placingComponentType) {
      const span = COMPONENT_CATALOG[placingComponentType].defaultSpan;
      const anchor = snapPointToComponentAnchor(boardPt.x, boardPt.y, circuit.boardSize, placingComponentType, placingRotation, span);
      preview(boardPt, makeTerminalHole(anchor.col, anchor.row),
        isPlacementInBounds(placingComponentType, anchor.col, anchor.row, placingRotation, span, circuit.boardSize));
      setPlaceGhostAnchor(anchor);
    }
    const x = e.clientX, y = e.clientY;
    pressOrigin.current = {x,y};
    const wireId = target.closest('[data-wire-id]')?.getAttribute('data-wire-id');
    const wire = wireId && circuit.wires.find(w => w.id === wireId);
    pressTimer.current = setTimeout(() => {
      const board = clientToBoard(x,y);
      const near = findNearestHole(board.x, board.y, circuit.boardSize, snapRadius());
      if (!near && !target.closest('[data-component-id],[data-wire-id]')) return;
      cancelDrag(); consumed.current = true;
      if (wire) { setContextMenu({kind:'wire',wire,x,y}); return; }
      target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y}));
    },500);
  }
  function release(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    if (!contacts.current.delete(e.pointerId)) return;
    clearTimeout(pressTimer.current);
    if (e.pointerType === 'pen') penLift.current = performance.now();
    if (loupe.current) loupe.current.hidden = true;
    if (cancelled) { cancelDrag(); consumed.current = true; }
    const touchPlacement = !consumed.current && !cancelled && e.pointerType === 'touch' && precisionPoint.current &&
      !isPanningRef.current && !quickBridgeActiveRef.current && !draggingWireRef.current && !draggingProbeRef.current &&
      (toolMode === 'wire' || toolMode === 'probe' || toolMode === 'place');
    if (touchPlacement) {
      commitAt(precisionPoint.current!, e.shiftKey, true);
      suppressNextClickRef.current = true;
    } else if (!consumed.current && !cancelled) handleStagePointerUp(e);
    else suppressNextClickRef.current = true;
    if (pinch.current && contacts.current.size === 1) {
      const [finger] = contacts.current.values();
      const { x, y } = viewportRef.current;
      panStartRef.current = { clientX: finger.x, clientY: finger.y, vpX: x, vpY: y };
      clearTimeout(pressTimer.current);
      isPanningRef.current = true;
      setIsPanningUi(true);
    } else if (consumed.current && !contacts.current.size) {
      panStartRef.current = null;
      isPanningRef.current = false;
      setIsPanningUi(false);
    }
    if (contacts.current.size < 2) pinch.current = null;
  }

  // Stage pointer down: pan, Shift+drag quick bridge, or box marquee multi-select!
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.workbench-dock-pill, .workbench-mode-pill, .workbench-ctx-menu')) {
      return;
    }

    if (contextMenu) setContextMenu(null);

    // Middle click, Space+drag, or Pan tool -> pan canvas
    if (e.button === 1 || spacePressed || toolMode === 'pan') {
      e.preventDefault();
      userManuallyAdjustedRef.current = true;
      clearTimeout(pressTimer.current);
      isPanningRef.current = true;
      setIsPanningUi(true);
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        vpX: viewportRef.current.x,
        vpY: viewportRef.current.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const boardPt = clientToBoard(e.clientX, e.clientY);

    // Quick-Bridge Anywhere: Shift + drag from ANY hole (even in Select mode!)
    if (e.shiftKey && toolMode === 'select') {
      const startHole = findNearestHole(boardPt.x, boardPt.y, circuit.boardSize, snapRadius());
      if (startHole) {
        e.preventDefault();
        clearTimeout(pressTimer.current);
        quickBridgeActiveRef.current = true;
        wireStartHoleRef.current = startHole.id;
        wireWaypointsRef.current = [];
        cursorBoardPosRef.current = boardPt;
        bumpOverlay();
        return;
      }
    }

    // Empty background drag in Select mode: Box Marquee Multi-Selection!
    if (toolMode === 'select') {
      const targetEl = e.target as Element;
      const onInteractiveSvg =
        targetEl.closest('.protolab-components-layer') ||
        targetEl.closest('.protolab-wire-layer') ||
        targetEl.closest('.protolab-probe-overlay');
      if (!onInteractiveSvg) {
        // If user clicks outside the breadboard bounds -> drag-pan; inside/near -> marquee multi-select!
        const insideBoardArea =
          boardPt.x >= -24 &&
          boardPt.x <= boardW + 24 &&
          boardPt.y >= -24 &&
          boardPt.y <= BOARD_HEIGHT + 24;
        if (insideBoardArea) {
          marqueeRectRef.current = { x1: boardPt.x, y1: boardPt.y, x2: boardPt.x, y2: boardPt.y };
        } else {
          clearTimeout(pressTimer.current);
          isPanningRef.current = true;
          panStartRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            vpX: viewportRef.current.x,
            vpY: viewportRef.current.y,
          };
        }
      }
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const contact = contacts.current.get(e.pointerId);
    if (!contact && (contacts.current.size || e.pointerType === 'touch' || e.buttons)) return;
    pointerKind.current = e.pointerType;
    if (contact) { contact.x = e.clientX; contact.y = e.clientY; }
    const origin = pressOrigin.current;
    if (origin && Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>5) clearTimeout(pressTimer.current);
    if (pinch.current && contacts.current.size >= 2) {
      const [a,b] = contacts.current.values();
      const p = pinch.current, rect = e.currentTarget.getBoundingClientRect();
      const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM,p.scale*Math.hypot(a.x-b.x,a.y-b.y)/p.distance));
      userManuallyAdjustedRef.current = true;
      applyViewportDom({scale, x:(a.x+b.x)/2-rect.left-p.anchor.x*scale, y:(a.y+b.y)/2-rect.top-p.anchor.y*scale});
      return;
    }
    if (consumed.current && contact && !isPanningRef.current) return;
    const press = probePressRef.current;
    if (press && e.pointerId === press.pointer && e.buttons && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 3) {
      e.currentTarget.setPointerCapture(e.pointerId);
      clearTimeout(pressTimer.current);
      draggingProbeRef.current = press.target;
      setDraggingProbeUi(press.target);
      probePressRef.current = null;
      bumpOverlay();
    }
    if (isPanningRef.current && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        userManuallyAdjustedRef.current = true;
        if (!isPanningUi) setIsPanningUi(true);
      }
      applyViewportDom({
        scale: viewportRef.current.scale,
        x: panStartRef.current.vpX + dx,
        y: panStartRef.current.vpY + dy,
      });
      return;
    }

    const boardPt = clientToBoard(e.clientX, e.clientY);
    cursorBoardPosRef.current = boardPt;
    if (draggingWireRef.current || draggingProbeRef.current || toolMode === 'wire' || toolMode === 'probe' || quickBridgeActiveRef.current) {
      const hole = probeContactAt(boardPt, snapRadius(), draggingProbeRef.current ?? activeProbeTargetRef.current);
      preview(boardPt, hole);
    }

    // 1. Live 2-pin Component Leg-Span Resizing
    if (resizingSpanRef.current) {
      const { comp, lastSpan } = resizingSpanRef.current;
      const pins = getComponentPinCoords(comp, circuit.boardSize);
      if (pins.length === 2) {
        const entry = COMPONENT_CATALOG[comp.type];
        // Use resolved pins even for rotations or spans crossing the center trench.
        let bestSpan = lastSpan;
        let target = getComponentPinCoords({...comp, span: lastSpan}, circuit.boardSize)[1];
        if ((boardPt.x - pins[0].x) * (pins[1].x - pins[0].x) +
            (boardPt.y - pins[0].y) * (pins[1].y - pins[0].y) > 0) {
          let distance = Infinity;
          for (let span = entry.minSpan ?? 1; span <= (entry.maxSpan ?? 12); span++) {
            if (!isPlacementInBounds(comp.type, comp.col, comp.row, comp.rotation, span, circuit.boardSize)) continue;
            const pin = getComponentPinCoords({...comp, span}, circuit.boardSize)[1];
            if (!pin) continue;
            const d = Math.hypot(boardPt.x - pin.x, boardPt.y - pin.y);
            if (d < distance) { distance = d; bestSpan = span; target = pin; }
          }
        }
        if (bestSpan !== lastSpan) {
          resizingSpanRef.current.lastSpan = bestSpan;
          setSpanPreview({...comp, span: bestSpan});
        }
        preview(boardPt, target?.holeId ?? null);
      }
      return;
    }

    // 2. Box Marquee Multi-Selection drag
    if (marqueeRectRef.current) {
      if (origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 3) clearTimeout(pressTimer.current);
      marqueeRectRef.current = {
        ...marqueeRectRef.current,
        x2: boardPt.x,
        y2: boardPt.y,
      };
      bumpOverlay();
      return;
    }

    // 3. Dragging existing connected wire endpoint or waypoint
    if (draggingWireRef.current) {
      updateHoverFromBoardPt(boardPt);
      bumpOverlay();
      return;
    }

    // 4. Component drag-to-move (discrete grid cell jumps only!)
    if (draggingComp) {
      const dist = Math.hypot(
        e.clientX - draggingComp.startClientX,
        e.clientY - draggingComp.startClientY,
      );
      if (dist > 5 || draggingComp.moved) {
        if (!draggingComp.moved) e.currentTarget.setPointerCapture(e.pointerId);
        const grab = clientToBoard(draggingComp.startClientX, draggingComp.startClientY);
        const base = getHolePosition(makeTerminalHole(draggingComp.comp.col,draggingComp.comp.row), circuit.boardSize)!;
        const dx = boardPt.x - grab.x, dy = boardPt.y - grab.y;
        const row = draggingComp.comp.row;
        const nextRow = COMPONENT_CATALOG[draggingComp.comp.type].straddlesTrench ? row : TERMINAL_ROWS.reduce((best, r) =>
          Math.abs(getHolePosition(makeTerminalHole(1,r),circuit.boardSize)!.y-base.y-dy) <
          Math.abs(getHolePosition(makeTerminalHole(1,best),circuit.boardSize)!.y-base.y-dy) ? r : best,row);
        const anchor = {col: draggingComp.comp.col + Math.round(dx/PITCH), row: nextRow};
        const colShift = anchor.col - draggingComp.comp.col;
        const rowShift = TERMINAL_ROWS.indexOf(anchor.row) - TERMINAL_ROWS.indexOf(row);
        const group = selectedComponentIds.length > 1 && selectedComponentIds.includes(draggingComp.comp.id)
          ? circuit.components.filter(c => selectedComponentIds.includes(c.id)) : [draggingComp.comp];
        const valid = group.every(c => {
          const nextRow = COMPONENT_CATALOG[c.type].straddlesTrench ? 'e' :
            TERMINAL_ROWS[Math.max(0, Math.min(9, TERMINAL_ROWS.indexOf(c.row) + rowShift))];
          return isPlacementInBounds(c.type, c.col + colShift, nextRow, c.rotation, c.span, circuit.boardSize);
        });
        preview(boardPt, makeTerminalHole(anchor.col, anchor.row), valid);
        if (
          !draggingComp.moved ||
          anchor.col !== draggingComp.ghostCol ||
          anchor.row !== draggingComp.ghostRow
        ) {
          setDraggingComp((prev) =>
            prev ? { ...prev, moved: true, ghostCol: anchor.col, ghostRow: anchor.row } : null,
          );
        }
      }
      return;
    }

    // 5. Click-to-place ghost (discrete grid cell jumps only!)
    if (toolMode === 'place' && placingComponentType) {
      const entry = COMPONENT_CATALOG[placingComponentType];
      const anchor = snapPointToComponentAnchor(
        boardPt.x,
        boardPt.y,
        circuit.boardSize,
        placingComponentType,
        placingRotation,
        entry.defaultSpan,
      );
      preview(boardPt,makeTerminalHole(anchor.col,anchor.row),isPlacementInBounds(placingComponentType,anchor.col,anchor.row,placingRotation,entry.defaultSpan,circuit.boardSize));
      setPlaceGhostAnchor((prev) =>
        prev && prev.col === anchor.col && prev.row === anchor.row ? prev : anchor,
      );
    }

    // 6. Imperative hover hole + draft wire / quick-bridge / probe rubber-band
    updateHoverFromBoardPt(boardPt);
    if (wireStartHoleRef.current || draggingProbeRef.current || activeProbeTargetRef.current) {
      bumpOverlay();
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    probePressRef.current = null;
    const boardPt = clientToBoard(e.clientX, e.clientY);

    // Finish span resize
    if (resizingSpanRef.current) {
      const {comp,lastSpan} = resizingSpanRef.current;
      updateComponentSpan(comp.id, lastSpan);
      resizingSpanRef.current = null;
      setSpanPreview(null);
      suppressNextClickRef.current = true;
      return;
    }

    // Finish Shift+Drag Quick Bridge
    if (quickBridgeActiveRef.current) {
      quickBridgeActiveRef.current = false;
      const startHole = wireStartHoleRef.current;
      wireStartHoleRef.current = null;
      wireWaypointsRef.current = [];
      const targetHole = findNearestHole(boardPt.x, boardPt.y, circuit.boardSize, snapRadius());
      if (startHole && targetHole && targetHole.id !== startHole) {
        addWire(startHole, targetHole.id, wireColor, undefined, wireStyle);
      }
      suppressNextClickRef.current = true;
      bumpOverlay();
      return;
    }

    // Finish Box Marquee Multi-Selection
    if (marqueeRectRef.current) {
      const m = marqueeRectRef.current;
      marqueeRectRef.current = null;
      bumpOverlay();
      const w = Math.abs(m.x2 - m.x1);
      const h = Math.abs(m.y2 - m.y1);
      if (w > 8 || h > 8) {
        const minX = Math.min(m.x1, m.x2);
        const maxX = Math.max(m.x1, m.x2);
        const minY = Math.min(m.y1, m.y2);
        const maxY = Math.max(m.y1, m.y2);
        const hitIds: string[] = [];
        for (const comp of circuit.components) {
          const pins = getComponentPinCoords(comp, circuit.boardSize);
          if (pins.some((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)) {
            hitIds.push(comp.id);
          }
        }
        if (hitIds.length > 0) {
          selectMultipleComponents(hitIds);
        } else {
          clearSelection();
        }
        suppressNextClickRef.current = true;
        return;
      }
    }

    // Finish Dragging Existing Wire Endpoint or Waypoint
    if (draggingWireRef.current) {
      const dw = draggingWireRef.current;
      draggingWireRef.current = null;
      setDraggingWireIdUi(null);
      suppressNextClickRef.current = true;

      if (dw.mode === 'from' || dw.mode === 'to') {
        const targetHole = findNearestHole(boardPt.x, boardPt.y, circuit.boardSize, snapRadius());
        const id = e.pointerType === 'touch' ? lastSnap.current : targetHole?.id;
        if (id) {
          moveWireEndpoint(dw.wire.id, dw.mode, id);
        }
      } else if (dw.mode === 'waypoint' && dw.waypointIndex !== undefined && dw.wire.waypoints) {
        const nextWps = dw.wire.waypoints.map((wp, idx) =>
          idx === dw.waypointIndex
            ? { x: Math.round(boardPt.x / 9) * 9, y: Math.round(boardPt.y / 9) * 9 }
            : wp,
        );
        updateWireWaypoints(dw.wire.id, nextWps);
      }
      bumpOverlay();
      return;
    }

    const wasPanDrag =
      isPanningRef.current &&
      panStartRef.current &&
      Math.hypot(e.clientX - panStartRef.current.clientX, e.clientY - panStartRef.current.clientY) > 4;

    if (isPanningRef.current) {
      isPanningRef.current = false;
      panStartRef.current = null;
      setIsPanningUi(false);
    }

    // Finish component drag-to-move (single or multi-selected group!)
    if (draggingComp) {
      if (draggingComp.moved) {
        suppressNextClickRef.current = true;
        const dCol = draggingComp.ghostCol - draggingComp.comp.col;
        const dRow =
          TERMINAL_ROWS.indexOf(draggingComp.ghostRow) -
          TERMINAL_ROWS.indexOf(draggingComp.comp.row);
        if (
          selectedComponentIds.length > 1 &&
          selectedComponentIds.includes(draggingComp.comp.id)
        ) {
          moveSelectedComponentsBy(dCol, dRow);
        } else {
          moveComponent(draggingComp.comp.id, draggingComp.ghostCol, draggingComp.ghostRow);
        }
      }
      setDraggingComp(null);
      return;
    }

    // Finish dragging probe
    if (draggingProbeRef.current) {
      suppressNextClickRef.current = true;
      const target = draggingProbeRef.current;
      const contact = e.pointerType === 'touch' ? lastSnap.current : probeContactAt(boardPt, snapRadius(), target);
      if (contact) setProbeHole(target, contact);
      draggingProbeRef.current = null;
      setDraggingProbeUi(null);
      bumpOverlay();
      return;
    }

    if (wasPanDrag) {
      suppressNextClickRef.current = true;
    }
  };

  const handleStagePointerLeave = () => {
    if (hoveredHoleRef.current) {
      hoveredHoleRef.current = null;
      connectedHolesRef.current = [];
      bumpOverlay();
      updateHoleHudDom();
    }
  };

  // Stage right-click -> Context Menu on Hole (or cancel draft wire)
  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if ((e.target as HTMLElement).closest('.workbench-dock-pill, .workbench-mode-pill')) return;

    if (wireStartHoleRef.current) {
      wireStartHoleRef.current = null;
      wireWaypointsRef.current = [];
      setWireStartUi(null);
      bumpOverlay();
      return;
    }

    const boardPt = clientToBoard(e.clientX, e.clientY);
    const nearest = findNearestHole(boardPt.x, boardPt.y, circuit.boardSize, snapRadius());
    if (nearest) {
      setContextMenu({ kind: 'hole', holeId: nearest.id, x: e.clientX, y: e.clientY });
    }
  };

  // Stage click
  const connectWireAt = (holeId: HoleId) => {
    const start = wireStartHoleRef.current;
    if (start && start !== holeId) {
      addWire(start, holeId, wireColor, wireWaypointsRef.current, wireStyle);
    }
    wireStartHoleRef.current = start ? null : holeId;
    wireWaypointsRef.current = [];
    setWireStartUi(wireStartHoleRef.current);
    bumpOverlay();
  };

  const handleCoordinate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget;
    const coordinate = String(new FormData(input).get('hole')).trim().toLowerCase();
    const terminal = /^([a-j])(\d+)$/.exec(coordinate);
    const location = parseHoleId(terminal ? `c${terminal[2]}-${terminal[1]}` : coordinate);
    const holeId = location?.kind === 'terminal' ? makeTerminalHole(location.col, location.row) :
      location?.kind === 'rail' ? makeRailHole(location.track, location.index) : '';
    if (!isValidHole(holeId, circuit.boardSize)) {
      setCoordinateError('Indica un orificio de esta placa, por ejemplo A12 o rail-top-neg-5.');
      return;
    }
    if (toolMode === 'place' && placingComponentType) {
      if (location?.kind !== 'terminal' ||
          !addComponent(placingComponentType, location.col, location.row, placingRotation)) {
        setCoordinateError('La pieza no cabe en ese punto con la orientación actual.');
        return;
      }
      cancelTool();
    } else if (toolMode === 'wire') {
      if (wireStartHoleRef.current === holeId) {
        setCoordinateError('Elige un destino distinto del origen.');
        return;
      }
      connectWireAt(holeId);
    } else if (activeProbeTarget) {
      if (activeProbeTarget === 'vflag') {
        toggleVoltageFlag(holeId);
        cancelTool();
      } else {
        setProbeHole(activeProbeTarget, holeId);
      }
    }
    input.reset();
    setCoordinateError('');
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if ((e.target as HTMLElement).closest('.workbench-dock-pill, .workbench-mode-pill, .workbench-ctx-menu')) {
      return;
    }
    if (spacePressed || toolMode === 'pan') return;

    const touchPreview = pointerKind.current === 'touch' && precisionPoint.current !== null;
    const boardPt = touchPreview ? precisionPoint.current! : clientToBoard(e.clientX, e.clientY);
    commitAt(boardPt, e.shiftKey, touchPreview);
  };

  function commitAt(boardPt: Point2D, keepTool: boolean, touchPreview: boolean) {
    const nearestHole = findNearestHole(boardPt.x, boardPt.y, circuit.boardSize, snapRadius());

    // 1. Placing active probe or Voltage Flag
    if (toolMode === 'probe' && activeProbeTarget) {
      const targetHole = touchPreview ? lastSnap.current : probeContactAt(boardPt, snapRadius(), activeProbeTarget);
      if (targetHole) {
        if (activeProbeTarget === 'vflag') {
          toggleVoltageFlag(targetHole);
          if (!keepTool) cancelTool();
        } else {
          setProbeHole(activeProbeTarget, targetHole);
        }
        bumpOverlay();
      }
      return;
    }

    // 2. Placing component from palette
    if (toolMode === 'place' && placingComponentType) {
      const entry = COMPONENT_CATALOG[placingComponentType];
      const anchor = snapPointToComponentAnchor(
        boardPt.x,
        boardPt.y,
        circuit.boardSize,
        placingComponentType,
        placingRotation,
        entry.defaultSpan,
      );
      if (
        isPlacementInBounds(
          placingComponentType,
          anchor.col,
          anchor.row,
          placingRotation,
          entry.defaultSpan,
          circuit.boardSize,
        )
      ) {
        const created = addComponent(
          placingComponentType,
          anchor.col,
          anchor.row,
          placingRotation,
          entry.defaultSpan,
        );
        if (created && !keepTool) cancelTool();
      }
      return;
    }

    // 3. Wire drawing with waypoints
    if (toolMode === 'wire') {
      if (nearestHole) {
        const target = touchPreview ? lastSnap.current : nearestHole.id;
        if (target) connectWireAt(target);
      } else if (wireStartHoleRef.current) {
        wireWaypointsRef.current = [
          ...wireWaypointsRef.current,
          { x: Math.round(boardPt.x / 9) * 9, y: Math.round(boardPt.y / 9) * 9 },
        ];
        bumpOverlay();
      }
      return;
    }

    if (toolMode === 'select') {
      clearSelection();
    }
  }

  // HTML5 Drag & Drop from ComponentPalette
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const raw =
      e.dataTransfer.getData('application/x-protolab-component') ||
      e.dataTransfer.getData('text/plain');
    const activeType = raw && raw in COMPONENT_CATALOG ? (raw as ComponentType) : dndCompType;
    if (activeType && activeType !== dndCompType) setDndCompType(activeType);
    if (activeType) {
      const boardPt = clientToBoard(e.clientX, e.clientY);
      const entry = COMPONENT_CATALOG[activeType];
      const anchor = snapPointToComponentAnchor(
        boardPt.x,
        boardPt.y,
        circuit.boardSize,
        activeType,
        entry.allowedRotations[0],
        entry.defaultSpan,
      );
      setPlaceGhostAnchor((prev) =>
        prev && prev.col === anchor.col && prev.row === anchor.row ? prev : anchor,
      );
    }
  };

  const handleDragLeave = () => {
    setDndCompType(null);
    setPlaceGhostAnchor(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const raw =
      e.dataTransfer.getData('application/x-protolab-component') ||
      e.dataTransfer.getData('text/plain') ||
      dndCompType;
    setDndCompType(null);
    setPlaceGhostAnchor(null);
    if (!raw || !(raw in COMPONENT_CATALOG)) return;

    const type = raw as ComponentType;
    const entry = COMPONENT_CATALOG[type];
    const boardPt = clientToBoard(e.clientX, e.clientY);
    const anchor = snapPointToComponentAnchor(
      boardPt.x,
      boardPt.y,
      circuit.boardSize,
      type,
      entry.allowedRotations[0],
      entry.defaultSpan,
    );
    addComponent(type, anchor.col, anchor.row, entry.allowedRotations[0], entry.defaultSpan);
  };

  // Wire & Component callbacks
  const handleStartDragComponent = useCallback(
    (comp: ComponentInstance, e: React.PointerEvent) => {
      if (toolMode !== 'select' || spacePressed) return;
      e.stopPropagation();
      setDraggingComp({
        comp,
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        ghostCol: comp.col,
        ghostRow: comp.row,
      });
    },
    [toolMode, spacePressed],
  );

  const handleStartResizeSpan = useCallback((comp: ComponentInstance, e: React.PointerEvent) => {
    e.stopPropagation();
    const entry = COMPONENT_CATALOG[comp.type];
    clearTimeout(pressTimer.current);
    resizingSpanRef.current = { comp, lastSpan: comp.span ?? entry.defaultSpan ?? 2 };
  }, []);

  const handleStartDragWireEndpoint = useCallback(
    (wire: Wire, end: 'from' | 'to', e: React.PointerEvent) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      clearTimeout(pressTimer.current);
      draggingWireRef.current = { wire, mode: end };
      setDraggingWireIdUi(wire.id);
      bumpOverlay();
    },
    [bumpOverlay],
  );

  const handleStartDragWireWaypoint = useCallback(
    (wire: Wire, wpIndex: number, e: React.PointerEvent) => {
      e.stopPropagation();
      containerRef.current?.setPointerCapture(e.pointerId);
      clearTimeout(pressTimer.current);
      draggingWireRef.current = { wire, mode: 'waypoint', waypointIndex: wpIndex };
      setDraggingWireIdUi(wire.id);
      bumpOverlay();
    },
    [bumpOverlay],
  );

  const handleDoubleClickWire = useCallback(
    (wire: Wire, e: React.MouseEvent) => {
      const boardPt = clientToBoard(e.clientX, e.clientY);
      const snapped = { x: Math.round(boardPt.x / 9) * 9, y: Math.round(boardPt.y / 9) * 9 };
      const existing = wire.waypoints ?? [];
      updateWireWaypoints(wire.id, [...existing, snapped]);
    },
    [clientToBoard, updateWireWaypoints],
  );

  const handleContextMenuWire = useCallback((wire: Wire, e: React.MouseEvent) => {
    setContextMenu({ kind: 'wire', wire, x: e.clientX, y: e.clientY });
  }, []);

  const handleContextMenuComponent = useCallback((comp: ComponentInstance, e: React.MouseEvent) => {
    const tel = telemetryBus.getResult().componentTelemetry[comp.id];
    const isDamaged = Boolean(
      comp.properties.burned ||
        tel?.status === 'burned' ||
        tel?.failureMode === 'burned' ||
        tel?.failureMode === 'exploded' ||
        tel?.failureMode === 'blown',
    );
    setContextMenu({ kind: 'component', component: comp, isDamaged, x: e.clientX, y: e.clientY });
  }, []);

  const handleConnectHoleToRail = useCallback(
    (holeId: HoleId, polarity: 'pos' | 'neg') => {
      const parsed = parseHoleId(holeId);
      const maxRail = circuit.boardSize === '830' ? 50 : 25;
      const side = parsed?.kind === 'terminal' && parsed.half === 'bottom' ? 'bot' : 'top';
      const approxIdx =
        parsed?.kind === 'terminal'
          ? Math.max(1, Math.min(maxRail, Math.round((parsed.col / (circuit.boardSize === '830' ? 63 : 30)) * maxRail)))
          : 1;
      const railHole = makeRailHole(`${side}-${polarity}`, approxIdx);
      addWire(
        holeId,
        railHole,
        polarity === 'pos' ? '#EF4444' : '#1E222B',
        undefined,
        wireStyle,
      );
    },
    [circuit.boardSize, addWire, wireStyle],
  );

  const handleStartBridgeFromHole = useCallback(
    (holeId: HoleId) => {
      setToolMode('wire');
      wireStartHoleRef.current = holeId;
      wireWaypointsRef.current = [];
      setWireStartUi(holeId);
      bumpOverlay();
    },
    [setToolMode, bumpOverlay],
  );

  const handleStartDragProbe = useCallback(
    (target: DraggableProbeTarget, e: React.PointerEvent) => {
      if (spacePressed || toolMode === 'pan') return;
      e.stopPropagation();
      if (e.button !== 0 || toolMode !== 'select') return;
      probePressRef.current = { target, x: e.clientX, y: e.clientY, pointer: e.pointerId };
    },
    [spacePressed, toolMode, bumpOverlay],
  );

  const handleHoverWire = useCallback(
    (wire: Wire | null) => {
      hoveredWireRef.current = wire;
      updateHoleHudDom();
    },
    [updateHoleHudDom],
  );

  const handleHoverPin = useCallback(
    (comp: ComponentInstance | null, pin: PinCoord | null) => {
      hoveredPinRef.current = comp && pin ? { comp, pin } : null;
      updateHoleHudDom();
    },
    [updateHoleHudDom],
  );

  const handleSelectWire = useCallback(
    (id: string) => {
      if (toolMode === 'select') selectWire(id);
    },
    [toolMode, selectWire],
  );

  const handleDetachProbe = useCallback(
    (target: DraggableProbeTarget) => {
      setProbeHole(target, null);
    },
    [setProbeHole],
  );

  const cursorStyle: React.CSSProperties['cursor'] = isPanningUi
    ? 'grabbing'
    : spacePressed || toolMode === 'pan'
      ? 'grab'
      : toolMode === 'wire' || toolMode === 'probe' || toolMode === 'place'
        ? 'crosshair'
        : 'default';

  const svgWidth = boardW + SVG_MARGIN * 2;
  const svgHeight = BOARD_HEIGHT + SVG_MARGIN * 2;
  const coordinateForm = (
    <form className="workbench-coordinate-form" onSubmit={handleCoordinate}>
      <input name="hole" aria-label="Coordenada del orificio" placeholder="A12"
        autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
      <button type="submit" className="workbench-mode-cancel">
        {toolMode === 'wire' ? wireStartUi ? 'Destino' : 'Origen' : 'Fijar'}
      </button>
      {coordinateError && <span className="workbench-coordinate-error" role="alert">{coordinateError}</span>}
    </form>
  );

  return (
    <div
      ref={containerRef}
      className="workbench-root"
      style={{ cursor: cursorStyle }}
      onWheel={handleWheel}
      onPointerDownCapture={captureDown}
      onMouseDownCapture={e => {
        if (suppressNextClickRef.current && e.currentTarget.contains(e.target as Node)) e.preventDefault();
      }}
      onClickCapture={e => {
        const pointerId = (e.nativeEvent as PointerEvent).pointerId;
        if (rejectedPointers.current.delete(pointerId)) { e.preventDefault(); e.stopPropagation(); return; }
        if (suppressNextClickRef.current && !(e.target as Element).closest('.workbench-ctx-menu,button,input,form')) {
          e.preventDefault(); e.stopPropagation(); suppressNextClickRef.current = false;
        }
      }}
      onPointerDown={e => { if (contacts.current.has(e.pointerId)) handleStagePointerDown(e); }}
      onPointerMove={handleStagePointerMove}
      onPointerUp={e => release(e,false)}
      onPointerCancel={e => release(e,true)}
      onLostPointerCapture={e => { if (!(e.currentTarget.hasPointerCapture(e.pointerId))) release(e,true); }}
      onPointerLeave={handleStagePointerLeave}
      onClick={handleStageClick}
      onContextMenu={handleStageContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="workbench-loupe" ref={loupe} hidden aria-hidden="true"><canvas width={248} height={248}/><i/><output/></div>
      {/* Contextual Top-Center Mode Pill */}
      {toolMode === 'wire' && (
        <div className="workbench-mode-pill">
          <span className="workbench-mode-dot" style={{ background: wireColor }} />
          <span>
            {wireStartUi
              ? `Cable desde ${formatHoleLabel(wireStartUi).toUpperCase()} · Clic destino o vértice`
              : 'Modo Cable · Haz clic en un orificio para iniciar'}
          </span>
          {coordinateForm}
          <button
            type="button"
            className="workbench-mode-cancel"
            onClick={() => {
              wireStartHoleRef.current = null;
              wireWaypointsRef.current = [];
              setWireStartUi(null);
              bumpOverlay();
              cancelTool();
            }}
          >
            Salir
          </button>
        </div>
      )}

      {toolMode === 'place' && placingComponentType && (
        <div className="workbench-mode-pill">
          <span className="workbench-mode-dot" style={{ background: 'var(--accent-emerald)' }} />
          <span>
            Colocar <strong>{COMPONENT_CATALOG[placingComponentType].shortName}</strong> · Clic para fijar
          </span>
          {coordinateForm}
          <button type="button" className="workbench-mode-cancel" title="Rotar (R)" onClick={rotatePlacementPreview}>
            Rotar
          </button>
          <button type="button" className="workbench-mode-cancel" onClick={cancelTool}>
            Cancelar
          </button>
        </div>
      )}

      {toolMode === 'probe' && activeProbeTarget && (
        <div className="workbench-mode-pill">
          <span className="workbench-mode-dot" style={{ background: 'var(--accent-primary)' }} />
          <span>
            Conectar <strong>{PROBE_LABELS[activeProbeTarget]}</strong> · {activeProbeTarget.startsWith('dmm') ? 'Toca un orificio o una pata levantada' : 'Haz clic en un orificio'}
          </span>
          {activeProbeTarget.startsWith('dmm') && liftedContacts.size > 0 && (
            <select aria-label="Conectar a una pata levantada" className="pl-mini-select" value=""
              onChange={e => { if (e.target.value) setProbeHole(activeProbeTarget, e.target.value); }}>
              <option value="">Pata levantada…</option>
              {[...liftedContacts.keys()].map(contact => <option key={contact} value={contact}>
                {formatContactLabel(contact, circuit.components)}
              </option>)}
            </select>
          )}
          {coordinateForm}
          <button type="button" className="workbench-mode-cancel" onClick={cancelTool}>
            Cancelar
          </button>
        </div>
      )}

      {toolMode === 'select' && circuit.components.length === 0 && circuit.wires.length === 0 && (
        <div className="workbench-hint">Elige una pieza en Componentes y colócala en la placa.</div>
      )}
      {toolMode === 'select' && activePresetId === 'series-ammeter' && (
        !liftedContacts.size ? <div className="workbench-hint">Selecciona R1 y levanta la pata 1 en el inspector.</div> :
        !probes.multimeter.redHole || !probes.multimeter.blackHole ?
          <div className="workbench-hint">Conecta una punta al orificio libre y la otra a la pata levantada.</div> :
        !psuEnabled ? <button type="button" className="workbench-hint"
          onClick={() => setActiveInstrumentTab('psu')}>Abrir la fuente para encender CH1</button> : null
      )}
      {toolMode === 'select' && activePresetId === 'led-basic' && (
        <button type="button" className="workbench-hint" onClick={(event) => {
          event.stopPropagation();
          setActiveInstrumentTab('multimeter');
        }}>Medir el voltaje del LED</button>
      )}
      {viewMessage && <div className="workbench-view-message" role="status">{viewMessage}</div>}
      {(showVoltageMap || showThermalMap) && (
        <div className="workbench-map-legends">
          {showVoltageMap && (
            <div aria-label="Leyenda del mapa de voltajes">
              <strong>Voltaje</strong>
              {[[-1, '< 0 V'], [0, '≈ 0 V'], [1, '0.1–1.8 V'], [3.3, '1.8–3.6 V'], [5, '3.6–6.5 V'], [9, '≥ 6.5 V']].map(([volts, label]) => (
                <span key={label}><i style={{ background: voltageToHeatColor(Number(volts)) }} />{label}</span>
              ))}
            </div>
          )}
          {showThermalMap && (
            <div aria-label="Leyenda del mapa térmico">
              <strong>Temperatura</strong>
              {[25, 75, 125, 175, 220].map((temp) => (
                <span key={temp}><i style={{ background: temperatureToIronbow(temp) }} />
                  {temp === 220 ? '≥ ' : ''}{temp} °C
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Imperatively Updated Floating Hole / Pin / Wire HUD (0 React renders!) */}
      <div ref={holeHudRef} className="workbench-hole-hud">
        <span ref={holeHudSwatchRef} className="workbench-hole-swatch" />
        <span ref={holeHudCoordRef} className="workbench-hole-coord" />
        <span className="workbench-hole-sep">·</span>
        <span ref={holeHudVoltRef} className="workbench-hole-volt" />
      </div>

      {/* Single GPU-Accelerated Stage Transform Container */}
      <div ref={stageTransformRef} className="workbench-stage-transform" data-finish={breadboardFinish}>
        {/* Layer 1: Baked HiDPI <canvas> Breadboard (Precision Matrix or Classic ABS) */}
        <BreadboardCanvas
          boardSize={circuit.boardSize}
          bridgeSplitRails={circuit.bridgeSplitRails}
          psuAutoConnectRails={psuAutoConnectRails}
          psuEnabled={psuEnabled}
          theme={theme}
          detailed={detailedBoard}
          finish={breadboardFinish}
        />

        {/* Layers 2..4: Imperative 60fps Underlay + Memoized Hardware SVG + Imperative 60fps FX Overlay */}
        <LiveOverlayStage
          boardSize={circuit.boardSize}
          components={circuit.components}
          wires={circuit.wires}
          isRunning={isRunning}
          showProbeLeads={showProbeLeads}
          showCurrentFlow={showCurrentFlow}
          showVoltageMap={showVoltageMap}
          showThermalMap={showThermalMap}
          theme={theme}
          refs={overlayRefs}
          underCanvasRef={underCanvasRef}
          overCanvasRef={overCanvasRef}
        >
          <svg
            ref={svgLayerRef}
            className="workbench-svg-layer"
            width={svgWidth}
            height={svgHeight}
            viewBox={`${-SVG_MARGIN} ${-SVG_MARGIN} ${svgWidth} ${svgHeight}`}
          >
            <defs>
              {/* Pure CSS/Gradient Hardware Shading — ZERO expensive feGaussianBlur filters! */}
              <linearGradient id="protolab-metal-lead" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#F1F5F9" />
                <stop offset="45%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#475569" />
              </linearGradient>

              <linearGradient id="protolab-metal-cap" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="50%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#64748B" />
              </linearGradient>

              <linearGradient id="protolab-resistor-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#F4E4C8" />
                <stop offset="35%" stopColor="#E2C799" />
                <stop offset="100%" stopColor="#B89563" />
              </linearGradient>

              <linearGradient id="protolab-trimpot-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#1E3A8A" />
              </linearGradient>

              <linearGradient id="protolab-relay-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="55%" stopColor="#1D4ED8" />
                <stop offset="100%" stopColor="#1E3A8A" />
              </linearGradient>

              <radialGradient id="protolab-knob-cap" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="65%" stopColor="#CBD5E1" />
                <stop offset="100%" stopColor="#94A3B8" />
              </radialGradient>

              <radialGradient id="protolab-ceramic-cap" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="60%" stopColor="#D97706" />
                <stop offset="100%" stopColor="#9A3412" />
              </radialGradient>

              <radialGradient id="protolab-ldr-aura" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FACC15" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#FACC15" stopOpacity="0" />
              </radialGradient>

              <linearGradient id="protolab-elec-cap-body" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1E293B" />
                <stop offset="55%" stopColor="#0F172A" />
                <stop offset="100%" stopColor="#020617" />
              </linearGradient>

              <linearGradient id="protolab-copper-coil" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="45%" stopColor="#C2410C" />
                <stop offset="100%" stopColor="#7C2D12" />
              </linearGradient>

              <linearGradient id="protolab-diode-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#3F3F46" />
                <stop offset="45%" stopColor="#18181B" />
                <stop offset="100%" stopColor="#09090B" />
              </linearGradient>

              <linearGradient id="protolab-zener-glass" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FB923C" />
                <stop offset="50%" stopColor="#EA580C" />
                <stop offset="100%" stopColor="#9A3412" />
              </linearGradient>

              <linearGradient id="protolab-ic-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#2A2B31" />
                <stop offset="30%" stopColor="#1A1B20" />
                <stop offset="100%" stopColor="#0E0F12" />
              </linearGradient>
            </defs>

            {showProbeLeads && <ProbeLeads markers={markers} boardSize={circuit.boardSize} draggingProbe={draggingProbeUi} />}
            <WireLayer
              wires={circuit.wires}
              boardSize={circuit.boardSize}
              selectedWireId={selectedWireId}
              draggingWireId={draggingWireIdUi}
              interactive={toolMode === 'select'}
              onSelectWire={handleSelectWire}
              onHoverWire={handleHoverWire}
              onStartDragEndpoint={handleStartDragWireEndpoint}
              onStartDragWaypoint={handleStartDragWireWaypoint}
              onDoubleClickWire={handleDoubleClickWire}
              onContextMenuWire={handleContextMenuWire}
            />

            <ComponentRenderer
              components={spanPreview ? circuit.components.map(c => c.id === spanPreview.id ? spanPreview : c) : circuit.components}
              boardSize={circuit.boardSize}
              selectedComponentId={selectedComponentId}
              selectedComponentIds={selectedComponentIds}
              ghostComponent={ghostInfo.comp}
              ghostValid={ghostInfo.valid}
              interactive={toolMode === 'select'}
              onSelectComponent={selectComponent}
              onStartDragComponent={handleStartDragComponent}
              onStartResizeSpan={handleStartResizeSpan}
              onContextMenuComponent={handleContextMenuComponent}
              onHoverPin={handleHoverPin}
              onUpdateProperty={updateComponentProperty}
            />

            <ProbeOverlay
              markers={markers}
              components={circuit.components}
              probes={probes}
              boardSize={circuit.boardSize}
              activeProbeTarget={activeProbeTarget}
              draggingProbe={draggingProbeUi}
              onStartDragProbe={handleStartDragProbe}
              onDetachProbe={handleDetachProbe}
              onRemoveVoltageFlag={toggleVoltageFlag}
            />
          </svg>
        </LiveOverlayStage>
      </div>

      {/* Bespoke Unified Floating Bottom-Center Hardware Tool Pill */}
      <div
        className="workbench-dock-pill"
        role="group"
        aria-label="Herramientas de la protoboard"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Core Canvas Tools */}
        <button
          type="button"
          className={`workbench-pill-btn ${toolMode === 'select' ? 'active' : ''}`}
          title="Seleccionar, mover, arrastrar puntas o Shift+arrastrar puente (V)"
          onClick={() => setToolMode('select')}
        >
          <MousePointer2 size={14} />
          <span className="workbench-label-wide">Seleccionar</span>
          <span className="workbench-pill-kbd">V</span>
        </button>

        <button
          type="button"
          className={`workbench-pill-btn ${toolMode === 'wire' ? 'active-amber' : ''}`}
          title="Dibujar cable puente (W)"
          onClick={() => setToolMode('wire')}
        >
          <Spline size={14} />
          <span>Cable</span>
          <span className="workbench-pill-kbd">W</span>
        </button>

        {/* Compact Wire Color & Style Popover */}
        <div
          className="workbench-wire-color-wrap"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="workbench-wire-dot-btn"
            title="Color y estilo de cable"
            onClick={() => setWirePopoverOpen((o) => !o)}
          >
            <span className="workbench-wire-dot" style={{ backgroundColor: wireColor }} />
          </button>

          {wirePopoverOpen && (
            <div className="workbench-wire-popover" role="menu" aria-label="Color y estilo de cable">
              <div className="workbench-wire-popover-title">Color de aislamiento</div>
              <div className="workbench-wire-swatches-grid">
                {WIRE_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    className={`workbench-wire-swatch ${wireColor === c.hex ? 'active' : ''}`}
                    style={{ backgroundColor: c.hex }}
                    title={c.name}
                    onClick={() => {
                      setWireColor(c.hex);
                      setToolMode('wire');
                    }}
                  />
                ))}
              </div>
              <div className="workbench-wire-popover-title">Estilo de trazado</div>
              <div className="workbench-wire-styles-grid">
                {WIRE_STYLES.map((opt) => (
                  <button
                    key={opt.style}
                    type="button"
                    className={`workbench-wire-style-btn ${wireStyle === opt.style ? 'active' : ''}`}
                    onClick={() => {
                      setWireStyle(opt.style);
                      setToolMode('wire');
                      setWirePopoverOpen(false);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`workbench-pill-btn ${toolMode === 'pan' ? 'active' : ''}`}
          title="Desplazar mesa de trabajo (H o Espacio)"
          onClick={() => setToolMode('pan')}
        >
          <Hand size={14} />
          <span className="workbench-label-wide">Mover</span>
          <span className="workbench-pill-kbd">H</span>
        </button>

        <div className="workbench-pill-sep" />

        <button
          type="button"
          className="workbench-pill-btn"
          onClick={() => setActiveInstrumentTab('multimeter')}
          title="Medir con el multímetro"
        >
          <Zap size={14} /> <span>Medir</span>
        </button>
        <details onToggle={e => setViewOpen(e.currentTarget.open)} ref={viewMenuRef} className="workbench-view">
          <summary className="workbench-pill-btn"><SlidersHorizontal size={14} /> <span>Vista</span></summary>
          <div className="workbench-view-menu">
            <div className="workbench-view-zoom">
              <button type="button" className="workbench-pill-btn" onClick={() => zoomAtPoint(1 / 1.18)}>
                <ZoomOut size={14} /> Alejar
              </button>
              <button type="button" className="workbench-pill-btn" onClick={() => zoomAtPoint(1.18)}>
                <ZoomIn size={14} /> Acercar
              </button>
            </div>
            <button type="button" className="workbench-pill-btn" aria-pressed={showGrid} onClick={toggleGrid}>
              <Grid size={14} /> Rejilla
            </button>
            <button type="button" className="workbench-pill-btn" aria-pressed={showCurrentFlow} onClick={toggleCurrentFlow}>
              <Activity size={14} /> Flujo de corriente
            </button>
            <button type="button" className="workbench-pill-btn" aria-pressed={showProbeLeads}
              onClick={() => setShowProbeLeads(value => !value)}>
              <Spline size={14} /> Cables de sondas
            </button>
            <button type="button" className="workbench-pill-btn" aria-pressed={showVoltageMap} onClick={toggleVoltageMap}>
              <Thermometer size={14} /> Mapa de voltajes
            </button>
            <button type="button" className="workbench-pill-btn" aria-pressed={showThermalMap} onClick={toggleThermalMap}>
              <Flame size={14} /> Mapa térmico
            </button>
            <button type="button" className="workbench-pill-btn" onClick={() => {
              if (viewMenuRef.current) viewMenuRef.current.open = false;
              startPlacingProbe('vflag');
            }}><Flag size={14} /> Etiquetar voltaje</button>
            <button type="button" className="workbench-pill-btn" onClick={() => {
              const changed = setBoardSize(circuit.boardSize === '830' ? '400' : '830');
              setViewMessage(changed ? '' : 'Las conexiones actuales no caben en la placa de 400 puntos.');
              if (viewMenuRef.current) viewMenuRef.current.open = false;
            }}><Cpu size={14} /> Placa de {circuit.boardSize} puntos</button>
            <button type="button" className="workbench-pill-btn" onClick={toggleBreadboardFinish}>
              <Layers size={14} /> Acabado {breadboardFinish === 'precision' ? 'matriz' : 'ABS'}
            </button>
            <button type="button" className="workbench-pill-btn" onClick={() => {
              if (viewMenuRef.current) viewMenuRef.current.open = false;
              fitBoardToView(true, false, true);
            }}><Maximize2 size={14} /> Ver placa completa</button>
          </div>
        </details>

        <div className="workbench-pill-sep" />

        {/* Zoom & Fit Controls */}
        <button
          type="button"
          className="workbench-pill-btn icon-only"
          title="Alejar"
          onClick={() => zoomAtPoint(1 / 1.18)}
        >
          <ZoomOut size={14} />
        </button>
        <span ref={zoomReadoutRef} className="workbench-zoom-readout">
          100%
        </span>
        <button
          type="button"
          className="workbench-pill-btn icon-only"
          title="Acercar"
          onClick={() => zoomAtPoint(1.18)}
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className="workbench-pill-btn"
          title="Ajustar al circuito"
          aria-label="Ajustar al circuito"
          onClick={() => fitBoardToView(true, true)}
        >
          <Maximize2 size={13} />
          <span className="workbench-label-wide">Ajustar</span>
        </button>
      </div>

      {/* Bespoke Right-Click Context Menu */}
      <ContextMenu
        target={contextMenu}
        voltageFlags={probes.voltageFlags ?? []}
        onClose={() => setContextMenu(null)}
        onConnectHoleToRail={handleConnectHoleToRail}
        onStartBridgeFromHole={handleStartBridgeFromHole}
        onToggleVoltageFlag={toggleVoltageFlag}
        onAttachProbeToHole={(probe, holeId) => setProbeHole(probe, holeId)}
        onDuplicateComponent={(id) => {
          selectComponent(id);
          duplicateSelected();
        }}
        onRotateComponent={rotateComponent}
        onFlipComponent={flipComponent}
        onRepairComponent={resetBurnedComponent}
        onDeleteComponent={removeComponent}
        onChangeWireColor={updateWireColor}
        onChangeWireStyle={updateWireStyle}
        onReverseWire={reverseWire}
        onClearWireWaypoints={(id) => updateWireWaypoints(id, [])}
        onDeleteWire={removeWire}
      />
    </div>
  );
};
