// Regression test: sentences a reader is likely to try first, citing famous papers, run through the same
// model and rules as the page. Abstracts are fetched live from OpenAlex (not stored here).
// "supported" cases must come out Supported; "not supported" cases must NOT come out Supported
// (Says otherwise, May disagree or Not stated are all fine: each sends the reader to the passage).
// Usage: node eval/run_famous.mjs   (downloads the two models on first run, about 120 MB)
import * as T from '@huggingface/transformers';
import { createAI } from '../ai.js';
import { invertedToText } from '../core.js';

const CASES = [
  // Vaswani et al. 2017
  ['10.48550/arxiv.1706.03762', 'The Transformer dispenses with recurrence and relies entirely on attention.', 'supported'],
  ['10.48550/arxiv.1706.03762', 'The Transformer relies on recurrent layers to model sequences.', 'not supported'],
  // Ioannidis 2005
  ['10.1371/journal.pmed.0020124', 'Most published research findings are probably true.', 'not supported'],
  // He et al. 2016 (ResNet)
  ['10.1109/cvpr.2016.90', 'Residual learning makes it easier to train much deeper networks.', 'supported'],
  ['10.1109/cvpr.2016.90', 'Deeper residual networks lose accuracy compared with shallower ones.', 'not supported'],
  // Devlin et al. 2018 (BERT)
  ['10.48550/arxiv.1810.04805', 'BERT pre-trains deep bidirectional representations from unlabeled text.', 'supported'],
  // Mueller & Oppenheimer 2014
  ['10.1177/0956797614524581', 'Students who took notes on laptops did worse on conceptual questions than students who wrote by hand.', 'supported'],
  ['10.1177/0956797614524581', 'Taking notes on a laptop improves conceptual understanding.', 'not supported'],
  // Jumper et al. 2021 (AlphaFold)
  ['10.1038/s41586-021-03819-2', 'AlphaFold predicts protein structures with atomic accuracy even when no similar structure is known.', 'supported'],
  // Freeman et al. 2014
  ['10.1073/pnas.1319030111', 'Students in traditional lectures were more likely to fail than students taught with active learning.', 'supported'],
  ['10.1073/pnas.1319030111', 'Active learning lowered exam scores compared with lecturing.', 'not supported'],
];

const abstracts = new Map();
async function abstractOf(doi) {
  if (abstracts.has(doi)) return abstracts.get(doi);
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`https://api.openalex.org/works/https://doi.org/${doi}?select=abstract_inverted_index`).catch(() => null);
    if (r?.ok) { const a = invertedToText((await r.json()).abstract_inverted_index); abstracts.set(doi, a); return a; }
    await new Promise(res => setTimeout(res, 2000));
  }
  throw new Error(`could not fetch the abstract of ${doi}`);
}

const ai = await createAI(T);
let fails = 0;
for (const [doi, claim, expect] of CASES) {
  const v = await ai.checkClaim(claim, await abstractOf(doi));
  const ok = expect === 'supported' ? v.verdict === 'supported' : v.verdict !== 'supported';
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${expect}] ${claim}\n     -> ${v.label}: “${(v.evidence || '').slice(0, 110)}”`);
}
console.log(fails ? `${fails} of ${CASES.length} failed` : `all ${CASES.length} passed`);
process.exit(fails ? 1 : 0);
