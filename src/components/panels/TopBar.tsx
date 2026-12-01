import { platformBridge } from '../../platform/nativeBridge';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Command,
  Download,
  FolderOpen,
  Moon,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  SkipForward,
  Sun,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { triggerExportPng, useSimulatorStore } from '../../store/useSimulatorStore';
import { telemetryBus } from '../../store/telemetryBus';
import { CIRCUIT_PRESETS } from '../../data/presets';
import { PRACTICE_CHALLENGES } from '../../data/challenges';
import { TimeScale } from '../../types/circuit';
import './panels.css';

function formatSimTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.00 s';
  if (seconds < 1e-3) return `${(seconds * 1e6).toFixed(0)} µs`;
  if (seconds < 1) return `${Number((seconds * 1e3).toFixed(1))} ms`;
  if (seconds < 60) return `${seconds.toFixed(2)} s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

const TIME_SCALE_OPTIONS: { value: TimeScale; label: string }[] = [
  { value: 1, label: '1×' },
  { value: 0.1, label: '0.1×' },
  { value: 0.001, label: '1 ms/s' },
];

export const TopBar: React.FC = () => {
  const isRunning = useSimulatorStore((s) => s.isRunning);
  const timeScale = useSimulatorStore((s) => s.timeScale);
  const activePresetId = useSimulatorStore((s) => s.activePresetId);
  const solvedCount = useSimulatorStore((s) => s.solvedChallengeIds.length);
  const challengesOpen = useSimulatorStore((s) => s.challengesOpen);
  const canUndo = useSimulatorStore((s) => s.canUndo);
  const canRedo = useSimulatorStore((s) => s.canRedo);
  const theme = useSimulatorStore((s) => s.theme);
  const soundEnabled = useSimulatorStore((s) => s.soundEnabled);
  const simulation = useSimulatorStore((s) => s.simulation);
  const components = useSimulatorStore((s) => s.circuit.components);
  const draftStatus = useSimulatorStore((s) => s.draftStatus);
  const recoveryDraft = useSimulatorStore((s) => s.recoveryDraft);

  const toggleRunning = useSimulatorStore((s) => s.toggleRunning);
  const resetSimulation = useSimulatorStore((s) => s.resetSimulation);
  const setTimeScale = useSimulatorStore((s) => s.setTimeScale);
  const loadPreset = useSimulatorStore((s) => s.loadPreset);
  const setChallengesOpen = useSimulatorStore((s) => s.setChallengesOpen);
  const setCommandPaletteOpen = useSimulatorStore((s) => s.setCommandPaletteOpen);
  const repairAllDamaged = useSimulatorStore((s) => s.repairAllDamaged);
  const toggleSound = useSimulatorStore((s) => s.toggleSound);
  const undo = useSimulatorStore((s) => s.undo);
  const redo = useSimulatorStore((s) => s.redo);
  const clearBoard = useSimulatorStore((s) => s.clearBoard);
  const exportCircuitJson = useSimulatorStore((s) => s.exportCircuitJson);
  const importCircuitJson = useSimulatorStore((s) => s.importCircuitJson);
  const toggleTheme = useSimulatorStore((s) => s.toggleTheme);
  const recoverDraft = useSimulatorStore((s) => s.recoverDraft);
  const stepSimulation = useSimulatorStore((s) => s.stepSimulation);

  const [presetsOpen, setPresetsOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const projectMenuRef = useRef<HTMLDetailsElement>(null);

  const [projectOpen, setProjectOpen] = useState(false);
  useEffect(() => {
    if (presetsOpen) return platformBridge.registerBack(() => {
      setPresetsOpen(false);
      dropdownRef.current?.querySelector('button')?.focus();
      return true;
    });
  }, [presetsOpen]);
  useEffect(() => {
    if (projectOpen) return platformBridge.registerBack(() => {
      const menu = projectMenuRef.current;
      if (!menu?.open) return false;
      menu.open = false;
      menu.querySelector('summary')?.focus();
      return true;
    });
  }, [projectOpen]);

  const clockRef = useRef<HTMLDivElement>(null);

  // Count damaged components + melted wires to conditionally show pulsing "Reparar (N)"
  const damagedCount = useMemo(() => {
    let count = 0;
    const counted = new Set<string>();
    for (const c of components) {
      const t = simulation.componentTelemetry[c.id];
      const fm = t?.failureMode;
      if (
        c.properties.burned ||
        t?.status === 'burned' ||
        fm === 'burned' ||
        fm === 'exploded' ||
        fm === 'blown'
      ) {
        counted.add(c.id);
        count++;
      }
    }
    if (simulation.wireTelemetry) {
      for (const wid in simulation.wireTelemetry) {
        if (simulation.wireTelemetry[wid]?.melted) count++;
      }
    }
    if (count === 0 && simulation.hasDamagedParts) count = 1;
    return count;
  }, [components, simulation.componentTelemetry, simulation.wireTelemetry, simulation.hasDamagedParts]);

  // Zero-React-rerender live simulation clock via telemetryBus DOM ref
  useEffect(() => {
    let lastText = '';
    const updateClock = (simTime: number) => {
      const next = formatSimTime(simTime);
      if (next !== lastText && clockRef.current) {
        lastText = next;
        clockRef.current.textContent = next;
      }
    };
    updateClock(telemetryBus.getResult().simTime);
    return telemetryBus.subscribe((snap) => {
      updateClock(snap.result.simTime);
    });
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setPresetsOpen(false);
      }
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        projectMenuRef.current.open = false;
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPresetsOpen(false);
      if (projectMenuRef.current?.open) {
        projectMenuRef.current.open = false;
        projectMenuRef.current.querySelector('summary')?.focus();
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!importError) return;
    const t = window.setTimeout(() => setImportError(null), 3500);
    return () => window.clearTimeout(t);
  }, [importError]);

  const activePreset = CIRCUIT_PRESETS.find((p) => p.id === activePresetId);
  const presetButtonLabel = activePreset ? activePreset.name : 'Ejemplos';
  const draftLabel = draftStatus === 'saved' ? 'Borrador guardado' :
    draftStatus === 'unavailable' ? 'Guardado local no disponible' : 'Guardado automático';

  const projectFile = () => ({filename: `protolab-${activePresetId ?? 'circuito'}.json`,
    mimeType: 'application/json', content: exportCircuitJson()});
  const reportError = (error: unknown) => setImportError(String(error));
  const handleExport = () => platformBridge.saveFile(projectFile()).catch(reportError);
  const handleImport = async () => {
    try {
      const file = await platformBridge.openJsonDocument();
      if (!file) return;
      const result = importCircuitJson(file.content);
      if (!result.ok) setImportError(result.error ?? 'Error al importar JSON');
    } catch (error) { reportError(error); }
  };
  return (
    <header className="pl-topbar">
      {/* Left: Brand + Full Unclipped Presets Trigger + Retos */}
      <div className="pl-topbar-left">
        <div className="pl-brand">
          <div className="pl-brand-mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none">
              <rect x="2" y="3" width="16" height="14" rx="2" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="6.5" cy="7.5" r="1.4" fill="currentColor" />
              <circle cx="10" cy="7.5" r="1.4" fill="#888888" />
              <circle cx="13.5" cy="7.5" r="1.4" fill="#888888" />
              <circle cx="6.5" cy="12.5" r="1.4" fill="#888888" />
              <circle cx="10" cy="12.5" r="1.4" fill="currentColor" />
              <circle cx="13.5" cy="12.5" r="1.4" fill="currentColor" />
              <path d="M6.5 7.5 L10 12.5 L13.5 12.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            </svg>
          </div>
          <span className="pl-brand-title">ProtoLab</span>
        </div>

        <div className="pl-dropdown-wrap" ref={dropdownRef}>
          <button
            type="button"
            className={`pl-preset-trigger ${presetsOpen ? 'is-active' : ''}`}
            onClick={() => setPresetsOpen((v) => !v)}
            aria-expanded={presetsOpen}
            title={presetButtonLabel}
          >
            <FolderOpen size={13} style={{ flexShrink: 0, opacity: 0.78 }} />
            <span className="pl-preset-label">{presetButtonLabel}</span>
            <span className="pl-preset-compact-label">Ejemplos</span>
            <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.65 }} />
          </button>

          {presetsOpen && (
            <div className="pl-dropdown-menu" role="group" aria-label="Circuitos de ejemplo">
              <div
                style={{
                  padding: '4px 8px 6px',
                  fontSize: 10.5,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: 'var(--text-muted)',
                  borderBottom: '1px solid var(--border-subtle)',
                  marginBottom: 4,
                }}
              >
                Circuitos de Ejemplo ({CIRCUIT_PRESETS.length})
              </div>
              {CIRCUIT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-current={preset.id === activePresetId ? 'true' : undefined}
                  className={`pl-preset-item ${preset.id === activePresetId ? 'is-selected' : ''}`}
                  onClick={() => {
                    loadPreset(preset.id);
                    setPresetsOpen(false);
                  }}
                >
                  <div className="pl-preset-top">
                    <span className="pl-preset-name">{preset.name}</span>
                    <div className="pl-preset-meta">
                      <span className="pl-tag">{preset.category}</span>
                      <span
                        className={`pl-badge ${
                          preset.difficulty === 'Avanzado'
                            ? 'pl-badge-coral'
                            : preset.difficulty === 'Intermedio'
                              ? 'pl-badge-amber'
                              : ''
                        }`}
                      >
                        {preset.difficulty}
                      </span>
                    </div>
                  </div>
                  <div className="pl-preset-desc">{preset.description}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`pl-btn pl-btn-ghost ${challengesOpen ? 'is-active' : ''}`}
          onClick={() => setChallengesOpen(!challengesOpen)}
          title="Abrir retos guiados de práctica"
        >
          <Trophy size={13} style={{ opacity: 0.85 }} />
          <span>Retos</span>
          <span className="pl-badge pl-retos-count">
            {solvedCount}/{PRACTICE_CHALLENGES.length}
          </span>
        </button>

        {importError && (
          <span className="pl-import-error" role="alert">
            {importError}
          </span>
        )}
      </div>

      {/* Center: Transport Pill + Conditional Pulsing Repair Button */}
      <div className="pl-topbar-center">
        <div className="pl-transport-pill" role="group" aria-label="Control de simulación">
          <button
            type="button"
            className={`pl-sim-btn ${isRunning ? 'is-running' : 'is-paused'}`}
            onClick={toggleRunning}
            title={isRunning ? 'Pausar simulación' : 'Iniciar simulación'}
          >
            <span
              className={`pl-status-led ${isRunning ? 'running animate-pulse-led' : 'paused'}`}
            />
            {isRunning ? <Pause size={12} /> : <Play size={12} />}
            <span>{isRunning ? 'Pausar' : 'Reanudar'}</span>
          </button>

          {!isRunning && (
            <button type="button" className="pl-sim-btn" aria-label="Avanzar un paso"
              title={`Avanzar ${formatSimTime(0.016 * timeScale)}`}
              onClick={() => stepSimulation(0.016)}>
              <SkipForward size={13} /> +{formatSimTime(0.016 * timeScale)}
            </button>
          )}
          <button
            type="button"
            className="pl-sim-btn"
            onClick={resetSimulation}
            title="Reiniciar estado eléctrico y tiempo"
            style={{ padding: '0 7px' }}
            aria-label="Reiniciar simulación"
          >
            <RotateCcw size={12} />
          </button>

          <div ref={clockRef} className="pl-sim-clock" title="Tiempo simulado transcurrido">
            0.00 s
          </div>

          <select
            className="pl-timescale-select"
            aria-label="Escala de tiempo de simulación"
            value={String(timeScale)}
            onChange={(e) => setTimeScale(Number(e.target.value) as TimeScale)}
            title="Escala de tiempo (1× tiempo real, 0.1× cámara lenta, 1 ms/s micro-paso)"
          >
            {TIME_SCALE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {damagedCount > 0 && (
          <button
            type="button"
            className="pl-repair-btn animate-pulse-repair"
            onClick={repairAllDamaged}
            title="Reemplazar todas las piezas quemadas, explotadas o fundidas"
          >
            <Wrench size={13} />
            <span>Reparar ({damagedCount})</span>
          </button>
        )}
      </div>

      <div className="pl-topbar-right">
        <button type="button" className="pl-btn pl-btn-ghost pl-btn-icon"
          onClick={undo} disabled={!canUndo} title="Deshacer (Ctrl+Z)" aria-label="Deshacer">
          <Undo2 size={15} />
        </button>
        <button type="button" className="pl-btn pl-btn-ghost pl-btn-icon"
          onClick={redo} disabled={!canRedo} title="Rehacer (Ctrl+Y)" aria-label="Rehacer">
          <Redo2 size={15} />
        </button>
        <span className={`pl-draft-status is-${draftStatus}`} role="status" title={draftLabel}>
          {draftStatus === 'saved' ? 'Guardado' : draftStatus === 'unavailable' ? 'Sin guardar' : 'Auto'}
        </span>

        <details className="pl-project" ref={projectMenuRef} onToggle={e => setProjectOpen(e.currentTarget.open)}>
          <summary className="pl-btn"><span>Proyecto</span><ChevronDown size={13} /></summary>
          <div className="pl-project-menu" onClick={(event) => {
            if ((event.target as HTMLElement).closest('button:not(:disabled)') && projectMenuRef.current) {
              projectMenuRef.current.open = false;
              projectMenuRef.current.querySelector('summary')?.focus();
            }
          }}>
            <p className={`pl-project-status is-${draftStatus}`}>{draftLabel}</p>
            <button type="button" className="pl-btn" aria-label="Importar JSON" onClick={handleImport}>
              <Upload size={14} /> Importar JSON
            </button>
            <button type="button" className="pl-btn" aria-label="Exportar JSON" onClick={handleExport}>
              <Download size={14} /> Exportar JSON
            </button>
            <button type="button" className="pl-btn" aria-label="Exportar PNG" onClick={triggerExportPng}>
              <Camera size={14} /> Exportar PNG
            </button>
            {platformBridge.canShare && <button type="button" className="pl-btn" onClick={() =>
              platformBridge.shareFile(projectFile()).catch(reportError)}>Compartir</button>}
            {recoveryDraft && (
              <button type="button" className="pl-btn" onClick={recoverDraft}>
                <RotateCcw size={14} /> Recuperar borrador anterior
              </button>
            )}
            <button type="button" className="pl-btn" onClick={() => setCommandPaletteOpen(true)}>
              <Command size={14} /> Comandos rápidos
            </button>
            <button type="button" className="pl-btn" onClick={toggleSound}>
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {soundEnabled ? 'Silenciar efectos' : 'Activar efectos'}
            </button>
            <button type="button" className="pl-btn" aria-label="Cambiar tema claro u oscuro" onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              {theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
            </button>
            <button type="button" className="pl-btn pl-btn-danger" aria-label="Limpiar protoboard" onClick={clearBoard}>
              <Trash2 size={14} /> Limpiar protoboard
            </button>
          </div>
        </details>

      </div>
    </header>
  );
};
