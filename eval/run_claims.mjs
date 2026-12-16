// Benchmark for the claim checker: node eval/run_claims.mjs [nli-model-id]
import fs from 'node:fs';
import * as T from '@huggingface/transformers';
import { invertedToText, norm } from '../core.js';
import { createAI, MODELS } from '../ai.js';
const here = new URL('.', import.meta.url);
const ds = JSON.parse(fs.readFileSync(new URL('claims_dataset.json', here), 'utf8'));
const cache = JSON.parse(fs.readFileSync(new URL('cache.json', here), 'utf8'));
const abstracts = {};
for (const v of Object.values(cache)) for (const w of (v.results || (v.title ? [v] : []))) {
  if (!w.title || !w.abstract_inverted_index) continue;
  for (const [k, t] of Object.entries(ds.papers)) if (!abstracts[k] && norm(w.title) === norm(t)) abstracts[k] = invertedToText(w.abstract_inverted_index);
}
// Abstracts are not stored in this repository: any not in cache.json are fetched live from OpenAlex.
for (const [k, t] of Object.entries(ds.papers)) {
  if (abstracts[k]) continue;
  const r = await fetch(`https://api.openalex.org/works?filter=title.search:${encodeURIComponent(t.replace(/[,:]/g, ' '))}&select=title,abstract_inverted_index&per_page=10`);
  const w = r.ok && (await r.json()).results.find(w => norm(w.title) === norm(t) && w.abstract_inverted_index);
  if (w) abstracts[k] = invertedToText(w.abstract_inverted_index); else console.log('no abstract found for', k);
}
const nli = process.argv[2] || MODELS.nli;
const t0 = Date.now();
const ai = await createAI(T, { nli });
console.log('loaded', nli, ((Date.now() - t0) / 1000).toFixed(1) + 's');
const rows = []; let ok = 0;
const t1 = Date.now();
for (const c of ds.claims) {
  const r = await ai.checkClaim(c.claim, abstracts[c.paper]);
  const hit = r.verdict === c.expect; ok += hit;
  rows.push({ ...c, got: r.verdict, p: +(r.p ?? 0).toFixed(2), sim: r.top?.[0]?.sim, evidence: r.evidence });
  console.log(hit ? 'ok ' : 'XX ', c.expect.padEnd(12), r.verdict.padEnd(12), (r.p ?? 0).toFixed(2), '|', c.claim.slice(0, 70));
}
const per = ((Date.now() - t1) / ds.claims.length / 1000).toFixed(2);
const summary = { model: nli, accuracy: `${ok}/${ds.claims.length}`, sec_per_claim: per,
  by_class: Object.fromEntries(['supported', 'contradicted', 'unclear'].map(k => [k, `${rows.filter(r => r.expect === k && r.got === k).length}/${rows.filter(r => r.expect === k).length}`])) };
console.log(summary, 'abstracts found:', Object.keys(abstracts).length);
fs.writeFileSync(new URL(`results_claims_${nli.split('/')[1]}.json`, here), JSON.stringify({ summary, rows }, null, 1));
