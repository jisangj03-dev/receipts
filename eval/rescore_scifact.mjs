// Re-scores the saved SciFact runs (results_scifact_{dev,train}.json) with the current claimVerdict and
// number guard, from the model scores already stored in each row. No model or data download needed.
// Use it after changing the verdict rule (not the model): node eval/rescore_scifact.mjs
import fs from 'node:fs';
import { claimVerdict } from '../core.js';

const K = ['supported', 'contradicted', 'unclear'];
for (const split of ['dev', 'train']) {
  const url = new URL(`results_scifact_${split}.json`, import.meta.url);
  const j = JSON.parse(fs.readFileSync(url, 'utf8'));
  const cm = Object.fromEntries(K.map(e => [e, Object.fromEntries(K.map(g => [g, 0]))]));
  // Same steps as ai.js checkClaim: off-topic -> unclear; the number guard turns "says otherwise"
  // and "may disagree" into "Numbers match" when every number in the claim is in one sentence.
  for (const r of j.rows) {
    let v = r.off || !r.raw?.length ? { verdict: 'unclear' } : claimVerdict(r.raw.map(x => ({ entail: x.e, contra: x.c, sim: x.s, bg: !!x.b })));
    r.num = false;
    if (!r.off && r.nh && (v.verdict === 'contradicted' || v.maybe)) { v = { verdict: 'unclear' }; r.num = true; }
    r.got = v.verdict; r.maybe = !!v.maybe; cm[r.expect][r.got]++;
  }
  const n = k => K.reduce((a, e) => a + cm[e][k], 0), shown = e => {
    const rs = j.rows.filter(r => r.expect === e);
    return { supported: rs.filter(r => r.got === 'supported').length, says_otherwise: rs.filter(r => r.got === 'contradicted').length,
      may_disagree: rs.filter(r => r.maybe).length, numbers_match: rs.filter(r => r.num).length, not_stated: rs.filter(r => r.got === 'unclear' && !r.maybe && !r.num).length };
  };
  j.summary = { ...j.summary, confusion_rows_expected_cols_got: cm, accuracy: `${K.reduce((a, k) => a + cm[k][k], 0)}/${j.rows.length}`,
    contradicted_precision: `${cm.contradicted.contradicted}/${n('contradicted')}`, supported_precision: `${cm.supported.supported}/${n('supported')}`,
    may_disagree_by_expected: Object.fromEntries(K.map(e => [e, j.rows.filter(r => r.maybe && r.expect === e).length])),
    real_support_wrongly_contradicted: `${cm.supported.contradicted}/${K.reduce((a, g) => a + cm.supported[g], 0)}`,
    shown_by_expected: Object.fromEntries(K.map(e => [e, shown(e)])) };
  fs.writeFileSync(url, JSON.stringify(j, null, 1));
  console.log(split, JSON.stringify(j.summary, null, 1));
}
