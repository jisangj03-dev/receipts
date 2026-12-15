// Runs the two models off the main thread so the page stays responsive.
import * as T from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
import { createAI } from './ai.js';

T.env.allowLocalModels = false;
let ai = null, queue = Promise.resolve();

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      ai = await createAI(T, { progress: p => self.postMessage({ type: 'progress', p }) });
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'fail', error: String(e?.message || e) });
    }
  } else if (data.type === 'check') {
    // One claim at a time: overlapping runs on the same ONNX session can stall.
    queue = queue.then(async () => {
      try {
        self.postMessage({ type: 'result', id: data.id, r: await ai.checkClaim(data.claim, data.abstract) });
      } catch (e) {
        self.postMessage({ type: 'result', id: data.id, r: { verdict: 'error', label: 'AI check failed', error: String(e?.message || e) } });
      }
    });
  }
};
