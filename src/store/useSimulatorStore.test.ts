import { beforeEach, describe, expect, it } from 'bun:test';
import { CIRCUIT_PRESETS } from '../data/presets';
import { createWorkerSimulator } from '../engine/workerClient';
import { beginEditGesture, endEditGesture, connectProjectDraft, registerWorkerClient, useSimulatorStore } from './useSimulatorStore';

const store = useSimulatorStore;
const current = () => store.getState();

beforeEach(() => store.setState(store.getInitialState(), true));

describe('project history, import and local recovery', () => {
  it('undoes and redoes example loading as one electrical state and synchronizes the worker', () => {
    const client = createWorkerSimulator(false);
    const results: number[] = [];
    client.onResult((result) => results.push(result.psuTelemetry.actualVoltage));
    registerWorkerClient(client);
    try {
      current().updatePsu({ voltage: 8 });
      current().setTimeScale(0.1);
      const before = current();
      current().loadPreset('rc-lowpass');
      const loaded = current();
      current().undo();
      expect(current()).toMatchObject({
        circuit: before.circuit, probes: before.probes, instruments: before.instruments,
        activePresetId: before.activePresetId, timeScale: 0.1, dockOpen: before.dockOpen,
      });
      current().stepSimulation(0.016);
      expect(results.at(-1)).toBeCloseTo(8, 1);
      current().redo();
      expect(current()).toMatchObject({
        circuit: loaded.circuit, probes: loaded.probes, instruments: loaded.instruments,
        activePresetId: 'rc-lowpass', dockOpen: true,
      });
      current().clearBoard();
      expect(current().circuit.components).toHaveLength(0);
      current().undo();
      expect(current().probes).toEqual(loaded.probes);
    } finally {
      registerWorkerClient(null);
      client.dispose();
    }
  });

  it('recovers the edited project and the prior draft after a reload', () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
    };
    const stop = connectProjectDraft(storage);
    current().updatePsu({ voltage: 7 });
    current().loadPreset('rc-lowpass');
    current().updateFuncGen({ frequency: 320 });
    stop();
    store.setState(store.getInitialState(), true);

    const stopAfterReload = connectProjectDraft(storage);
    try {
      expect(current().draftStatus).toBe('saved');
      expect(current().activePresetId).toBe('rc-lowpass');
      expect(current().instruments.funcGen.frequency).toBe(320);
      current().recoverDraft();
      expect(current().activePresetId).toBe('led-basic');
      expect(current().instruments.psu.voltage).toBe(7);
    } finally {
      stopAfterReload();
    }
  });

  it('accepts all exported examples and rejects malformed projects without clearing the current one', () => {
    for (const preset of CIRCUIT_PRESETS) {
      current().loadPreset(preset.id);
      const serialized = current().exportCircuitJson();
      expect(current().importCircuitJson(serialized)).toEqual({ ok: true });
      expect(current().circuit).toEqual(preset.circuit);
    }
    const before = current();
    for (const invalid of [
      '{',
      JSON.stringify({ format: 'protolab-circuit-v99', circuit: before.circuit }),
      JSON.stringify({ circuit: { ...before.circuit, components: [null] } }),
      JSON.stringify({ circuit: before.circuit, instruments: { oscilloscope: { timeDiv: -1 } } }),
    ]) {
      expect(current().importCircuitJson(invalid).ok).toBe(false);
      expect(current()).toBe(before);
    }
    current().loadPreset('thermal-fuse-lab');
    expect(current().setBoardSize('400')).toBe(false);
    expect(current().circuit.boardSize).toBe('830');
  });

  it('preserves lifted contacts across a round trip, releases removed leads, and restores them on undo', () => {
    current().loadPreset('series-ammeter');
    current().toggleLiftedPin('r1', '1');
    current().setProbeHole('dmm-black', 'leg:r1:1');
    current().setProbeHole('dmm-red', 'c18-c');
    const saved = current().exportCircuitJson();
    expect(current().importCircuitJson(saved).ok).toBe(true);
    current().toggleLiftedPin('r1', '1');
    expect(current().probes.multimeter).toEqual({ redHole: 'c18-c', blackHole: null });
    current().undo();
    expect(current().probes.multimeter.blackHole).toBe('leg:r1:1');
    current().removeComponent('r1');
    expect(current().probes.multimeter.blackHole).toBeNull();
    current().undo();
    expect(current().probes.multimeter.blackHole).toBe('leg:r1:1');
    expect(current().importCircuitJson(saved.replace('leg:r1:1', 'leg:r1:2')).ok).toBe(false);
    current().redo();
    expect(current().probes.multimeter.blackHole).toBeNull();
  });

  it('awards the LED challenge only after the user corrects its starter circuit', () => {
    const client = createWorkerSimulator(false);
    const stop = client.onResult((result) => current().ingestSimulationResult(result, true));
    registerWorkerClient(client);
    try {
      current().stepSimulation(0.016);
      expect(current().solvedChallengeIds).toEqual([]);
      current().loadChallengeStarter('challenge-led-safe');
      current().stepSimulation(0.016);
      expect(current().solvedChallengeIds).toEqual([]);
      const resistor = current().circuit.components.find((part) => part.type === 'resistor')!;
      current().updateComponentProperty(resistor.id, 'resistance', 220);
      current().stepSimulation(0.016);
      expect(current().solvedChallengeIds).toEqual(['challenge-led-safe']);
    } finally {
      stop();
      registerWorkerClient(null);
      client.dispose();
    }
  });
});

it('groups each PSU and component property gesture into its own undo entry', () => {
  const before = current();
  const id = before.circuit.components[0].id;
  beginEditGesture();
  for (const voltage of [3,3.2,3.3]) current().updatePsu({voltage});
  endEditGesture();
  beginEditGesture();
  for (const value of [100,120,150]) current().updateComponentProperty(id,'resistance',value);
  endEditGesture();
  expect(current().historyPast.length).toBe(before.historyPast.length+2);
  current().undo();
  expect(current().circuit.components).toEqual(before.circuit.components);
  expect(current().instruments.psu.voltage).toBe(3.3);
  current().undo();
  expect(current().instruments.psu).toEqual(before.instruments.psu);
});

it('invalidates captures on reset and every successful project replacement', () => {
  const json = current().exportCircuitJson();
  for (const action of [() => current().resetSimulation(), () => current().loadPreset('rc-lowpass'),
    () => current().clearBoard(), () => current().undo(), () => current().redo(),
    () => current().importCircuitJson(json)]) {
    const before = current().simEpoch;
    action();
    expect(current().simEpoch).toBe(before + 1);
  }
});
