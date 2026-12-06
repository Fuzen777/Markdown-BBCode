import { documentToBBCodeWithWarnings } from './document-format.js';

self.onmessage = ({ data }) => {
  try {
    const result = documentToBBCodeWithWarnings(data.content, data.path, data.target);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error?.message || String(error) });
  }
};
