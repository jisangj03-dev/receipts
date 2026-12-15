// Independent check of the claim checker on SciFact (Wadden et al., 2020), dev split.
// The data is not in this repository (CC BY-NC 4.0). Get it with:
//   curl -L https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz | tar xz
// then: node eval/run_scifact.mjs path/to/data
// Each (claim, cited abstract) pair is one case: SUPPORT -> supported,
// CONTRADICT -> contradicted, no rationale -> unclear (SciFact "not enough info").
// The claim cut-offs (CLAIM in core.js) were chosen on the train split only; dev is the test.
// Usage: node eval/run_scifact.mjs <data dir> [dev|train]
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@huggingface/transformers';
import { createAI, MODELS } from '../ai.js';

const dir = process.argv[2], split = process.argv[3] || 'dev';
if (!dir) { console.error('usage: node eval/run_scifact.mjs <scifact data dir>'); process.exit(1); }
const jsonl = f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const corpus = new Map(jsonl('corpus.jsonl').map(d => [String(d.doc_id), d.abstract.join(' ')]));
const pairs = [];
for (const c of jsonl(`claims_${split}.jsonl`)) for (const id of c.cited_doc_ids) {
  const ev = c.evidence[String(id)];
  const expect = !ev ? 'unclear' : ev[0].label === 'SUPPORT' ? 'supported' : 'contradicted';
  pairs.push({ id: c.id, doc: id, claim: c.claim, expect });
}
const ai = await createAI(T);
const K = ['supported', 'contradicted', 'unclear'];
const cm = Object.fromEntries(K.map(e => [e, Object.fromEntries(K.map(g => [g, 0]))]));
const t0 = Date.now();
for (const [i, p] of pairs.entries()) {
  const r = await ai.checkClaim(p.claim, corpus.get(String(p.doc)));
  p.got = r.verdict; p.raw = r.raw; p.off = !!r.offTopic; p.num = !!r.numbersMatch; p.maybe = !!r.maybe; cm[p.expect][p.got]++;
  if (i % 50 === 0) console.log(i, '/', pairs.length);
}
const n = k => K.reduce((a, e) => a + cm[e][k], 0);
const summary = {
  model: MODELS.nli, pairs: pairs.length, sec_per_pair: ((Date.now() - t0) / pairs.length / 1000).toFixed(2),
  confusion_rows_expected_cols_got: cm,
  accuracy: `${K.reduce((a, k) => a + cm[k][k], 0)}/${pairs.length}`,
  contradicted_precision: `${cm.contradicted.contradicted}/${n('contradicted')}`,
  supported_precision: `${cm.supported.supported}/${n('supported')}`,
  may_disagree_by_expected: Object.fromEntries(K.map(e => [e, pairs.filter(p => p.maybe && p.expect === e).length])),
  real_support_wrongly_contradicted: `${cm.supported.contradicted}/${K.reduce((a, g) => a + cm.supported[g], 0)}`,
};
console.log(JSON.stringify(summary, null, 1));
fs.writeFileSync(new URL(`results_scifact_${split}.json`, import.meta.url), JSON.stringify({ summary, rows: pairs.map(({ id, doc, expect, got, raw, off, num, maybe }) => ({ id, doc, expect, got, off, num, maybe, raw: raw?.map(x => ({ e: +x.entail.toFixed(3), c: +x.contra.toFixed(3), s: +x.sim.toFixed(3) })) })) }, null, 1));
