import {platformBridge} from './platform/nativeBridge';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createWorkerSimulator } from './engine';
import {
  beginEditGesture, endEditGesture, registerWorkerClient,
  useSimulatorStore,
} from './store/useSimulatorStore';
import { WorkbenchCanvas } from './components/workbench';
import {
  ChallengesDrawer,
  CommandPalette,
  ComponentPalette,
  InspectorPanel,
  TopBar,
} from './components/panels';
import { InstrumentsDock } from './components/instruments';

export const App: React.FC = () => {
  const isRunning = useSimulatorStore((s) => s.isRunning);
  const theme = useSimulatorStore((s) => s.theme);

  // Sync theme attribute on root HTML element
  useLayoutEffect(() => {
    platformBridge.setTheme(theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const [background, setBackground] = useState(() => document.hidden || platformBridge.paused);
  useEffect(() => {
    const visibility = () => setBackground(document.hidden || platformBridge.paused);
    const key = (e: KeyboardEvent) => { if (!e.repeat) beginEditGesture(); };
    window.addEventListener('protolab-lifecycle', visibility);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pointerdown', beginEditGesture, true);
    window.addEventListener('pointerup', endEditGesture);
    window.addEventListener('pointercancel', endEditGesture);
    window.addEventListener('blur', endEditGesture);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', endEditGesture);
    return () => {
      window.removeEventListener('protolab-lifecycle', visibility);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pointerdown', beginEditGesture, true);
      window.removeEventListener('pointerup', endEditGesture);
      window.removeEventListener('pointercancel', endEditGesture);
      window.removeEventListener('blur', endEditGesture);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', endEditGesture);
    };
  }, []);
  // Global power-user shortcuts: Ctrl+K (Command Palette), Ctrl+C/V/D (Clipboard), F (Flip selected)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      // Ctrl/Cmd + K always toggles Command Palette
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const st = useSimulatorStore.getState();
        st.setCommandPaletteOpen(!st.commandPaletteOpen);
        return;
      }

      if (isEditable) return;

      const st = useSimulatorStore.getState();
      const key = e.key.toLowerCase();

      if (mod && key === 'c') {
        if (st.selectedComponentId || st.selectedComponentIds.length > 0) {
          e.preventDefault();
          st.copySelected();
        }
        return;
      }

      if (mod && key === 'v') {
        if (st.clipboard.length > 0) {
          e.preventDefault();
          st.pasteClipboard();
        }
        return;
      }

      if (mod && key === 'd') {
        if (st.selectedComponentId || st.selectedComponentIds.length > 0) {
          e.preventDefault();
          st.duplicateSelected();
        }
        return;
      }

      // Flip selected component with 'F' (when nothing is selected, WorkbenchCanvas 'F' fits board)
      if (!mod && !e.altKey && key === 'f' && st.selectedComponentId) {
        e.preventDefault();
        e.stopPropagation();
        st.flipComponent(st.selectedComponentId);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Mount off-main-thread Web Worker simulator & subscribe results into telemetryBus + throttled store
  useEffect(() => {
    const client = createWorkerSimulator();
    registerWorkerClient(client);

    let audioEnabled: boolean | undefined;
    let lastEffects: boolean | undefined;
    let advancing = true;
    const syncAudio = () => {
      const next = useSimulatorStore.getState().isRunning && !document.hidden && !platformBridge.paused;
      if (advancing && !next) client.clearPendingStep();
      advancing = next;
      const s = useSimulatorStore.getState();
      const enabled = s.isRunning && !document.hidden && !platformBridge.paused &&
        Boolean(s.soundEnabled || s.instruments.multimeter.soundEnabled || s.instruments.multimeter2?.soundEnabled);
      if (enabled !== audioEnabled || s.soundEnabled !== lastEffects) client.setAudioEnabled(enabled, s.soundEnabled);
      lastEffects = s.soundEnabled;
      audioEnabled = enabled;
    };
    syncAudio();
    const stopAudio = useSimulatorStore.subscribe(syncAudio);
    window.addEventListener('protolab-lifecycle', syncAudio);
    document.addEventListener('visibilitychange', syncAudio);
    const unsubscribe = client.onResult((result) => {
      useSimulatorStore.getState().ingestSimulationResult(result);
    });

    const { isRunning: running, timeScale } = useSimulatorStore.getState();
    client.requestStep(running ? 0.016 * timeScale : 0);

    return () => {
      stopAudio();
      window.removeEventListener('protolab-lifecycle', syncAudio);
      document.removeEventListener('visibilitychange', syncAudio);
      unsubscribe();
      registerWorkerClient(null);
      client.dispose();
    };
  }, []);

  // 60fps non-blocking simulation clock (dispatches to Web Worker; coalesced in-flight)
  useEffect(() => {
    platformBridge.setRunningState(isRunning && !background);
    if (!isRunning || background) return;

    let rafId = 0;
    let lastFrameTime = performance.now();

    const tick = (now: number) => {
      if (document.hidden || platformBridge.paused || !useSimulatorStore.getState().isRunning) return;
      const delta = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      useSimulatorStore.getState().stepSimulation(delta);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isRunning, background]);

  return (
    <div className="protolab-app">
      <TopBar />
      <div className="protolab-workspace">
        <ComponentPalette />
        <div className="protolab-center-column">
          <div className="protolab-canvas-stage">
            <WorkbenchCanvas />
          </div>
          <InstrumentsDock />
        </div>
        <InspectorPanel />
      </div>
      <ChallengesDrawer />
      <CommandPalette />
    </div>
  );
};

export default App;
