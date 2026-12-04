import { buildBalanceSuggestions } from './scheduleBalance';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ plan: buildBalanceSuggestions(data) });
  } catch {
    self.postMessage({ error: 'No se pudo calcular el balance.' });
  }
};
