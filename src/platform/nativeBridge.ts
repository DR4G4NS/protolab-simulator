type Haptic = 'hole-snap' | 'detent' | 'click' | 'relay' | 'continuity' | 'fault' | 'explosion';
type Encoding = 'utf8' | 'base64';
type DocumentData = {filename: string; mimeType: string; content: string; encoding?: Encoding; title?: string};
type JsonDocument = {name: string; content: string};
interface NativeHost {
  haptic(kind: Haptic): void;
  saveDocument(id: string, filename: string, mime: string, content: string, encoding: Encoding): void;
  openDocument(id: string, mime: string): void;
  shareDocument(id: string, filename: string, mime: string, content: string, encoding: Encoding, title: string): void;
  setKeepScreenOn(running: boolean): void;
  setTheme(theme: 'dark' | 'light'): void;
  setCanHandleBack(active: boolean): void;
}
declare global {
  interface Window {
    ProtoLabNative?: NativeHost;
    __protolabNativeCallback(id: string, ok: boolean, payload?: unknown, error?: string): void;
    __protolabHandleBack(): boolean;
    __protolabLifecycle(state: 'pause' | 'resume'): void;
  }
}
const host = typeof window === 'undefined' ? undefined : window.ProtoLabNative;
const requests = new Map<string, (ok: boolean, payload?: unknown, error?: string) => void>();
let sequence = 0;
function request(send: (id: string) => void) {
  return new Promise<{ok: boolean; payload?: unknown}>((resolve, reject) => {
    const id = String(++sequence);
    requests.set(id, (ok, payload, error) => error && !ok && error !== 'cancelled' && error !== 'canceled'
      ? reject(new Error(error)) : resolve({ok, payload}));
    try { send(id); } catch (error) { requests.delete(id); reject(error); }
  });
}
const backHandlers = new Set<() => boolean>();
let paused = false;
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.documentElement.dataset.platform = host ? 'android' : 'desktop';
  window.__protolabNativeCallback = (id, ok, payload, error) => {
    const complete = requests.get(String(id));
    requests.delete(String(id));
    complete?.(ok, payload, error);
  };
  window.__protolabHandleBack = () => [...backHandlers].reverse().some(handle => handle());
  window.__protolabLifecycle = state => {
    paused = state === 'pause';
    window.dispatchEvent(new Event('protolab-lifecycle'));
  };
}
function file(data: DocumentData) {
  const bytes = data.encoding === 'base64' ? Uint8Array.from(atob(data.content), c => c.charCodeAt(0)) : data.content;
  return new File([bytes], data.filename, {type: data.mimeType});
}
async function saveFile(data: DocumentData) {
  if (host) return (await request(id => host.saveDocument(id, data.filename, data.mimeType, data.content, data.encoding ?? 'utf8'))).ok;
  const url = URL.createObjectURL(file(data));
  const link = document.createElement('a');
  link.download = data.filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
const lastHaptic = new Map<Haptic, number>();
export const platformBridge = {
  get paused() { return paused; },
  registerBack(handle: () => boolean) {
    backHandlers.add(handle);
    host?.setCanHandleBack(true);
    return () => { backHandlers.delete(handle); host?.setCanHandleBack(backHandlers.size > 0); };
  },
  setCanHandleBack(active: boolean) { host?.setCanHandleBack(active); },
  setTheme(theme: 'dark' | 'light') { host?.setTheme(theme); },
  setRunningState(running: boolean) { host?.setKeepScreenOn(running); },
  triggerHaptic(kind: Haptic) {
    if (!host || paused) return;
    const now = performance.now();
    if (now - (lastHaptic.get(kind) ?? -Infinity) < (kind === 'detent' || kind === 'hole-snap' ? 25 : 120)) return;
    lastHaptic.set(kind, now);
    host.haptic(kind);
  },
  saveFile,
  async openJsonDocument(): Promise<JsonDocument | null> {
    if (host) {
      const reply = await request(id => host.openDocument(id, 'application/json'));
      if (!reply.ok || reply.payload == null) return null;
      const doc = typeof reply.payload === 'string' ? JSON.parse(reply.payload) : reply.payload;
      if (typeof doc?.name !== 'string' || typeof doc.content !== 'string') throw new Error('Documento JSON inválido');
      return doc;
    }
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.oncancel = () => resolve(null);
      input.onchange = () => {
        const selected = input.files?.[0];
        if (selected) selected.text().then(content => resolve({name: selected.name, content}), reject);
        else resolve(null);
      };
      input.click();
    });
  },
  get canShare() { return !!host || typeof navigator !== 'undefined' && !!navigator.share; },
  async shareFile(data: DocumentData) {
    if (host) return (await request(id => host.shareDocument(id, data.filename, data.mimeType, data.content, data.encoding ?? 'utf8', data.title ?? data.filename))).ok;
    const files = [file(data)];
    if (!navigator.canShare?.({files})) return saveFile(data);
    try { await navigator.share({files, title: data.title}); return true; }
    catch (error) { if (error instanceof Error && error.name === 'AbortError') return false; throw error; }
  },
};
