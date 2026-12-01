import { createPortal } from 'react-dom';
import React, { useRef } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Flag,
  FlipHorizontal2,
  RotateCw,
  Spline,
  Trash2,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  ActiveProbeTarget,
  ComponentInstance,
  HoleId,
  Wire,
  WireStyle,
} from '../../types/circuit';
import { COMPONENT_CATALOG, WIRE_COLORS } from '../../data/componentCatalog';
import { formatHoleLabel } from './geometry';

export type ContextMenuTarget =
  | { kind: 'hole'; holeId: HoleId; x: number; y: number }
  | { kind: 'component'; component: ComponentInstance; isDamaged: boolean; x: number; y: number }
  | { kind: 'wire'; wire: Wire; x: number; y: number };

export interface ContextMenuProps {
  target: ContextMenuTarget | null;
  voltageFlags: HoleId[];
  onClose: () => void;
  // Hole actions
  onConnectHoleToRail: (holeId: HoleId, polarity: 'pos' | 'neg') => void;
  onStartBridgeFromHole: (holeId: HoleId) => void;
  onToggleVoltageFlag: (holeId: HoleId) => void;
  onAttachProbeToHole: (probe: Exclude<ActiveProbeTarget, null | 'vflag'>, holeId: HoleId) => void;
  // Component actions
  onDuplicateComponent: (id: string) => void;
  onRotateComponent: (id: string) => void;
  onFlipComponent: (id: string) => void;
  onRepairComponent: (id: string) => void;
  onDeleteComponent: (id: string) => void;
  // Wire actions
  onChangeWireColor: (id: string, color: string) => void;
  onChangeWireStyle: (id: string, style: WireStyle) => void;
  onReverseWire: (id: string) => void;
  onClearWireWaypoints: (id: string) => void;
  onDeleteWire: (id: string) => void;
}

const WIRE_STYLE_OPTIONS: { style: WireStyle; label: string }[] = [
  { style: 'curved', label: 'Curvo' },
  { style: 'orthogonal', label: 'Ortogonal' },
  { style: 'straight', label: 'Recto' },
  { style: 'rigid', label: 'Puente rígido' },
];

const QUICK_PROBES: { target: Exclude<ActiveProbeTarget, null | 'vflag'>; label: string; dot: string }[] = [
  { target: 'dmm-red', label: 'DMM1 +', dot: '#EF4444' },
  { target: 'dmm-black', label: 'DMM1 COM', dot: '#52525B' },
  { target: 'dmm2-red', label: 'DMM2 +', dot: '#F43F5E' },
  { target: 'dmm2-black', label: 'DMM2 COM', dot: '#52525B' },
  { target: 'scope-ch1', label: 'Scope CH1', dot: '#EAB308' },
  { target: 'scope-ch2', label: 'Scope CH2', dot: '#22D3EE' },
  { target: 'scope-gnd', label: 'Scope GND', dot: '#64748B' },
  { target: 'psu1-pos', label: 'PSU1 +', dot: '#DC2626' },
  { target: 'psu1-neg', label: 'PSU1 −', dot: '#3F3F46' },
  { target: 'psu2-pos', label: 'PSU2 +', dot: '#FF5C1A' },
  { target: 'psu2-neg', label: 'PSU2 −', dot: '#3F3F46' },
  { target: 'awg-out', label: 'AWG OUT', dot: '#14B8A6' },
  { target: 'awg-gnd', label: 'AWG GND', dot: '#52525B' },
  { target: 'logic-0', label: 'Lógico D0', dot: '#10B981' },
];

export const ContextMenu: React.FC<ContextMenuProps> = ({
  target,
  voltageFlags,
  onClose,
  onConnectHoleToRail,
  onStartBridgeFromHole,
  onToggleVoltageFlag,
  onAttachProbeToHole,
  onDuplicateComponent,
  onRotateComponent,
  onFlipComponent,
  onRepairComponent,
  onDeleteComponent,
  onChangeWireColor,
  onChangeWireStyle,
  onReverseWire,
  onClearWireWaypoints,
  onDeleteWire,
}) => {
  const menuPress = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const close = useRef(onClose);
  close.current = onClose;
  React.useLayoutEffect(() => {
    if (!target) return;
    const previous = document.activeElement;
    const menu = menuRef.current!;
    const position = () => {
      const rect = menu.getBoundingClientRect();
      menu.style.left = Math.max(0, Math.min(target.x, innerWidth - rect.width)) + 'px';
      menu.style.top = Math.max(0, Math.min(target.y, innerHeight - rect.height)) + 'px';
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    window.addEventListener('resize', position);
    menuPress.current = false;
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        close.current();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab') {
        const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(index + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [target]);

  if (!target) return null;

  // Keep menu cleanly inside viewport
  const { x: left, y: top } = target;

  return createPortal(
    <div
      role="group" aria-label="Acciones del tablero"
      ref={menuRef}
      className="workbench-ctx-menu"
      style={{ left, top, maxHeight: '100dvh', maxWidth: '100vw', overflowY: 'auto' }}
      onPointerDown={(e) => { menuPress.current = true; e.stopPropagation(); }}
      onMouseDown={e => { if (!menuPress.current) e.preventDefault(); }}
      onClickCapture={e => {
        if (e.detail && !menuPress.current) { e.preventDefault(); e.stopPropagation(); }
        menuPress.current = false;
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {target.kind === 'hole' && (() => {
        const hasFlag = voltageFlags.includes(target.holeId);
        return (
          <>
            <div className="workbench-ctx-header">
              <span>Orificio {formatHoleLabel(target.holeId).toUpperCase()}</span>
            </div>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onConnectHoleToRail(target.holeId, 'pos');
                onClose();
              }}
            >
              <Zap size={13} style={{ color: '#EF4444' }} />
              <span>Puente rápido a +VCC</span>
            </button>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onConnectHoleToRail(target.holeId, 'neg');
                onClose();
              }}
            >
              <Zap size={13} style={{ color: '#3B82F6' }} />
              <span>Puente rápido a GND (−)</span>
            </button>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onStartBridgeFromHole(target.holeId);
                onClose();
              }}
            >
              <Spline size={13} />
              <span>Cablear desde aquí</span>
            </button>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onToggleVoltageFlag(target.holeId);
                onClose();
              }}
            >
              <Flag size={13} style={{ color: '#EAB308' }} />
              <span>{hasFlag ? 'Quitar etiqueta de voltaje' : 'Fijar etiqueta de voltaje'}</span>
            </button>
            <div className="workbench-ctx-sep" />
            <div className="workbench-ctx-subhead">Conectar sonda aquí</div>
            <div className="workbench-ctx-probe-grid">
              {QUICK_PROBES.map((p) => (
                <button
                  key={p.target}
                  type="button"
                  className="workbench-ctx-probe-chip"
                  onClick={() => {
                    onAttachProbeToHole(p.target, target.holeId);
                    onClose();
                  }}
                >
                  <span className="workbench-ctx-dot" style={{ background: p.dot }} />
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </>
        );
      })()}

      {target.kind === 'component' && (() => {
        const entry = COMPONENT_CATALOG[target.component.type];
        return (
          <>
            <div className="workbench-ctx-header">
              <span>
                {target.component.label} · {entry.shortName}
              </span>
            </div>
            {target.isDamaged && (
              <button
                type="button"
                className="workbench-ctx-item accent"
                onClick={() => {
                  onRepairComponent(target.component.id);
                  onClose();
                }}
              >
                <Wrench size={13} />
                <span>Reparar pieza dañada</span>
              </button>
            )}
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onDuplicateComponent(target.component.id);
                onClose();
              }}
            >
              <Copy size={13} />
              <span>Duplicar</span>
              <kbd>Ctrl+D</kbd>
            </button>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onRotateComponent(target.component.id);
                onClose();
              }}
            >
              <RotateCw size={13} />
              <span>Rotar</span>
              <kbd>R</kbd>
            </button>
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onFlipComponent(target.component.id);
                onClose();
              }}
            >
              <FlipHorizontal2 size={13} />
              <span>Voltear / Invertir</span>
              <kbd>F</kbd>
            </button>
            <div className="workbench-ctx-sep" />
            <button
              type="button"
              className="workbench-ctx-item danger"
              onClick={() => {
                onDeleteComponent(target.component.id);
                onClose();
              }}
            >
              <Trash2 size={13} />
              <span>Eliminar componente</span>
              <kbd>Supr</kbd>
            </button>
          </>
        );
      })()}

      {target.kind === 'wire' && (
        <>
          <div className="workbench-ctx-header">
            <span>
              Cable {formatHoleLabel(target.wire.fromHole).toUpperCase()} ↔{' '}
              {formatHoleLabel(target.wire.toHole).toUpperCase()}
            </span>
          </div>
          <div className="workbench-ctx-subhead">Color de aislamiento</div>
          <div className="workbench-ctx-swatches">
            {WIRE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                className={`workbench-wire-swatch ${target.wire.color === c.hex ? 'active' : ''}`}
                style={{ backgroundColor: c.hex }}
                title={c.name}
                onClick={() => {
                  onChangeWireColor(target.wire.id, c.hex);
                  onClose();
                }}
              />
            ))}
          </div>
          <div className="workbench-ctx-subhead">Estilo de trazado</div>
          <div className="workbench-ctx-style-grid">
            {WIRE_STYLE_OPTIONS.map((opt) => (
              <button
                key={opt.style}
                type="button"
                className={`workbench-ctx-probe-chip ${(target.wire.style ?? 'curved') === opt.style ? 'active' : ''}`}
                onClick={() => {
                  onChangeWireStyle(target.wire.id, opt.style);
                  onClose();
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="workbench-ctx-sep" />
          <button
            type="button"
            className="workbench-ctx-item"
            onClick={() => {
              onReverseWire(target.wire.id);
              onClose();
            }}
          >
            <ArrowLeftRight size={13} />
            <span>Invertir extremos</span>
          </button>
          {target.wire.waypoints && target.wire.waypoints.length > 0 && (
            <button
              type="button"
              className="workbench-ctx-item"
              onClick={() => {
                onClearWireWaypoints(target.wire.id);
                onClose();
              }}
            >
              <Spline size={13} />
              <span>Limpiar vértices ({target.wire.waypoints.length})</span>
            </button>
          )}
          <button
            type="button"
            className="workbench-ctx-item danger"
            onClick={() => {
              onDeleteWire(target.wire.id);
              onClose();
            }}
          >
            <Trash2 size={13} />
            <span>Eliminar cable</span>
            <kbd>Supr</kbd>
          </button>
        </>
      )}
    </div>, document.body
  );
};
