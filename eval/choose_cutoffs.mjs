// Chooses the claim cut-offs (CLAIM in core.js) from the SciFact TRAIN run, using only its saved
// model scores (eval/results_scifact_train.json), so it needs no model and no data download.
// Rule, fixed before looking at the result: among settings whose "says otherwise" precision on
// train is at least 70% (and that say it at least 10 times), take the best macro-F1.
// Usage: node eval/choose_cutoffs.mjs            -> prints the chosen setting and its train/dev scores
// (The dev file is read only to print the final number; nothing here is chosen on it.)
import fs from 'node:fs';
import { claimVerdict, CLAIM } from '../core.js';
import { TOP_K } from '../ai.js';

const K = ['supported', 'contradicted', 'unclear'];
const load = f => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8')).rows;
// Same steps as ai.js checkClaim: off-topic -> unclear; numbers guard turns "says otherwise" into unclear.
function verdict(r, P) {
  if (r.off || !r.raw?.length) return 'unclear';
  const v = claimVerdict(r.raw.map(x => ({ entail: x.e, contra: x.c, sim: x.s })), P).verdict;
  return v === 'contradicted' && r.nh ? 'unclear' : v;
}
export function stats(rows, P) {
  const cm = Object.fromEntries(K.map(a => [a, Object.fromEntries(K.map(b => [b, 0]))]));
  for (const r of rows) cm[r.expect][verdict(r, P)]++;
  const col = k => K.reduce((a, e) => a + cm[e][k], 0), row = k => K.reduce((a, g) => a + cm[k][g], 0);
  const f1 = k => { const p = cm[k][k] / (col(k) || 1), r = cm[k][k] / (row(k) || 1); return p + r ? 2 * p * r / (p + r) : 0; };
  return { correct: K.reduce((a, k) => a + cm[k][k], 0), n: rows.length, cPrec: cm.contradicted.contradicted / (col('contradicted') || 1), cN: col('contradicted'), macroF1: K.reduce((a, k) => a + f1(k), 0) / 3, cm };
}

// Each train run with a different number of evidence sentences (TOPK) is saved as results_scifact_train*.json;
// the same rule picks the number of sentences (TOP_K in ai.js) together with the cut-offs.
const dir = new URL('.', import.meta.url);
const runs = fs.readdirSync(dir).filter(f => /^results_scifact_train.*\.json$/.test(f))
  .map(f => { const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')); return { f, k: j.summary?.top_k ?? 'all', rows: j.rows }; });
const grid = [];
for (const run of runs)
  for (const entail of [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) for (const contra of [0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98])
    for (const sim of [0, 0.55, 0.6, 0.65, 0.7, 0.75]) for (const margin of [0, 0.3, 0.6, 0.9])
      grid.push({ run, P: { entail, contra, margin, sim }, ...stats(run.rows, { entail, contra, margin, sim }) });
const best = grid.filter(g => g.cPrec >= 0.7 && g.cN >= 10).sort((a, b) => b.macroF1 - a.macroF1)[0];
const fmt = s => `${s.correct}/${s.n} correct, "says otherwise" precision ${s.cm.contradicted.contradicted}/${s.cN}, macro-F1 ${s.macroF1.toFixed(3)}`;
for (const run of runs) { const b = grid.filter(g => g.run === run && g.cPrec >= 0.7 && g.cN >= 10).sort((a, b) => b.macroF1 - a.macroF1)[0]; console.log(`  ${run.f} (top_k ${run.k}): best ${JSON.stringify(b.P)} -> ${fmt(b)}`); }
console.log('chosen on train:', `top_k ${best.run.k}`, JSON.stringify(best.P), '->', fmt(best));
console.log('in code:        ', `top_k ${TOP_K}`, JSON.stringify(CLAIM), JSON.stringify(CLAIM) === JSON.stringify(best.P) && TOP_K === best.run.k ? '(same)' : '(DIFFERENT)');
if (fs.existsSync(new URL('results_scifact_dev.json', import.meta.url))) console.log('dev with these: ', fmt(stats(load('results_scifact_dev.json'), best.P)));
