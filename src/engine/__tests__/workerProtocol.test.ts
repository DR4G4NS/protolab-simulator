import {expect,test} from 'bun:test';
import {serialize} from 'bun:jsc';
import {useSimulatorStore} from '../../store/useSimulatorStore';
import {CircuitSimulator} from '../simulationRunner';
import {WorkerSimulatorClient} from '../workerClient';
import type {WorkerInboundMessage,WorkerOutboundMessage} from '../simWorker';

for (const [id,budget] of [['led-basic',2048],['rc-lowpass',20480]] as const) {
  test('real worker protocol and frame size for ' + id, async () => {
    const worker = new Worker(new URL('../simWorker.ts',import.meta.url).href);
    const next = () => new Promise<WorkerOutboundMessage>((resolve,reject) => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = reject;
    });
    try {
      expect(await next()).toEqual({type:'ready'});
      useSimulatorStore.getState().loadPreset(id);
      const {circuit,instruments,probes} = useSimulatorStore.getState();
      worker.postMessage({type:'sync',syncRev:1,circuit,instruments,probes} satisfies WorkerInboundMessage);
      const reference = new CircuitSimulator();
      let knownTopology = 0, indices: Record<string,number> = {};
      for (let seq = 1; seq <= 100; seq++) {
        const wait = next();
        worker.postMessage({type:'step',syncRev:1,dt:0.016,seq,knownTopology} satisfies WorkerInboundMessage);
        const msg = await wait;
        if (msg.type !== 'result') throw Error(JSON.stringify(msg));
        const expected = reference.step(circuit,instruments,probes,0.016);
        if (seq === 1) {
          expect(msg.topology?.holeToNet).toEqual(expected.holeToNet);
          indices = msg.topology!.indices;
        } else expect(msg.topology).toBeUndefined();
        knownTopology = msg.topologyRev;
        if (seq === 100) {
          expect(msg.result.scopeBuffer.ch1).toEqual([]);
          expect(msg.result.scopeBuffer.ch2).toEqual([]);
          expect(Array.from(msg.result.scopeBuffer.ch2F64!)).toEqual(expected.scopeBuffer.ch2);
          for (const [hole,v] of Object.entries(expected.nodeVoltages)) expect(msg.voltages[indices[hole]] ?? 0).toBe(v);
          expect(serialize(msg).byteLength).toBeLessThanOrEqual(budget);
          if (id === 'rc-lowpass') expect(msg.result.scopeBuffer.ch1F64?.length).toBe(1024);
        }
      }
    } finally { worker.terminate(); }
  });
}

test('pre-edit and pre-reset replies cannot publish or release the current step', () => {
  const oldWorker = globalThis.Worker;
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis,'window');
  const sent: WorkerInboundMessage[] = [];
  let worker!: MockWorker;
  class MockWorker {
    onmessage?: (event: {data: unknown}) => void;
    constructor() { worker = this; }
    postMessage(msg: WorkerInboundMessage) { sent.push(msg); }
    terminate() {}
  }
  Object.defineProperty(globalThis,'window',{value:{location:{href:'http://localhost/'}},configurable:true});
  globalThis.Worker = MockWorker as unknown as typeof Worker;
  const client = new WorkerSimulatorClient();
  try {
    const {circuit,instruments,probes} = useSimulatorStore.getState();
    let count = 0;
    client.onResult(() => count++);
    expect(client.isWorkerBacked).toBe(false);
    worker.onmessage?.({data:{type:'ready'}});
    expect(client.isWorkerBacked).toBe(true);
    client.syncState(circuit,instruments,probes);
    client.requestStep(.016);
    const old = sent.at(-1)!;
    for (let i = 0; i < 300; i++) {
      client.syncState({...circuit}, instruments, probes);
      client.requestStep(.016);
    }
    client.syncState({...circuit}, instruments, probes); // the last edit must preserve the pending step
    expect(sent.map(m => m.type)).toEqual(['sync','step']);
    worker.onmessage?.({data:{...old,type:'result'}});
    expect(sent.map(m => m.type)).toEqual(['sync','step','sync','step']);
    const current = sent.at(-1)!;
    expect(current.syncRev).toBe(old.syncRev + 301);
    worker.onmessage?.({data:{...old,type:'error'}});
    client.requestStep(.016);
    expect(sent).toHaveLength(4);
    client.clearPendingStep();
    worker.onmessage?.({data:{...current,type:'error'}});
    expect(sent).toHaveLength(4);
    client.requestStep(.016);
    const beforeReset = sent.at(-1)!;
    client.reset();
    worker.onmessage?.({data:{...beforeReset,type:'result'}});
    expect(count).toBe(0);
  } finally {
    client.dispose();
    globalThis.Worker = oldWorker;
    if (oldWindow) Object.defineProperty(globalThis,'window',oldWindow);
    else Reflect.deleteProperty(globalThis,'window');
  }
});
