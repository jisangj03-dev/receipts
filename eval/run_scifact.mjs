// Independent check of the claim checker on SciFact (Wadden et al., 2020), dev split.
// The data is not in this repository (annotations CC BY 4.0, abstract corpus ODC-By 1.0). Get it with:
//   curl -L https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz | tar xz
// then: node eval/run_scifact.mjs path/to/data
// Each (claim, cited abstract) pair is one case: SUPPORT -> supported,
// CONTRADICT -> contradicted, no rationale -> unclear (SciFact "not enough info").
// The claim cut-offs (CLAIM in core.js) are chosen from the train run by eval/choose_cutoffs.mjs.
// Usage: node eval/run_scifact.mjs <data dir> [dev|train]
import fs from 'node:fs';
import path from 'node:path';
import * as T from '@huggingface/transformers';
import { createAI, MODELS, TOP_K } from '../ai.js';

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
// TOPK=n or NLI=<model id> compare settings on train; their results get their own file name.
const ai = await createAI(T, { ...(process.env.TOPK ? { topK: +process.env.TOPK } : {}), ...(process.env.NLI ? { nli: process.env.NLI } : {}) });
const K = ['supported', 'contradicted', 'unclear'];
const cm = Object.fromEntries(K.map(e => [e, Object.fromEntries(K.map(g => [g, 0]))]));
const t0 = Date.now();
for (const [i, p] of pairs.entries()) {
  const r = await ai.checkClaim(p.claim, corpus.get(String(p.doc)));
  p.got = r.verdict; p.raw = r.raw; p.nh = !!r.numHit; p.off = !!r.offTopic; p.num = !!r.numbersMatch; p.maybe = !!r.maybe; cm[p.expect][p.got]++;
  if (i % 50 === 0) console.log(i, '/', pairs.length);
}
const n = k => K.reduce((a, e) => a + cm[e][k], 0);
const summary = {
  model: process.env.NLI || MODELS.nli, top_k: process.env.TOPK ? +process.env.TOPK : TOP_K, pairs: pairs.length, sec_per_pair: ((Date.now() - t0) / pairs.length / 1000).toFixed(2),
  confusion_rows_expected_cols_got: cm,
  accuracy: `${K.reduce((a, k) => a + cm[k][k], 0)}/${pairs.length}`,
  contradicted_precision: `${cm.contradicted.contradicted}/${n('contradicted')}`,
  supported_precision: `${cm.supported.supported}/${n('supported')}`,
  may_disagree_by_expected: Object.fromEntries(K.map(e => [e, pairs.filter(p => p.maybe && p.expect === e).length])),
  real_support_wrongly_contradicted: `${cm.supported.contradicted}/${K.reduce((a, g) => a + cm.supported[g], 0)}`,
};
console.log(JSON.stringify(summary, null, 1));
fs.writeFileSync(new URL(`results_scifact_${split}${process.env.TOPK ? "_k" + process.env.TOPK : ""}${process.env.NLI ? "_" + process.env.NLI.split("/").pop() : ""}.json`, import.meta.url), JSON.stringify({ summary, rows: pairs.map(({ id, doc, expect, got, raw, off, num, nh, maybe }) => ({ id, doc, expect, got, off, num, nh, maybe, raw: raw?.map(x => ({ e: +x.entail.toFixed(6), c: +x.contra.toFixed(6), s: +x.sim.toFixed(6), ...(x.bg ? { b: 1 } : {}) })) })) }, null, 1));
