import { measureFrequencyResponse } from './frequencyResponse';

self.onmessage = (event: MessageEvent<Parameters<typeof measureFrequencyResponse>>) => {
  try {
    self.postMessage({ points: measureFrequencyResponse(...event.data) });
  } catch {
    self.postMessage({ error: 'No se pudo calcular el barrido con este circuito.' });
  }
};
