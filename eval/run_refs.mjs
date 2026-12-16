// Benchmark for the reference checker. Responses are cached in eval/cache.json (committed, minus
// abstracts) so re-runs are offline; a URL not in the cache is fetched live.
import fs from 'node:fs';
import { parseReferences, checkReference } from '../core.js';
const here = new URL('.', import.meta.url);
const ds = JSON.parse(fs.readFileSync(new URL('refs_dataset.json', here), 'utf8'));
const cachePath = new URL('cache.json', here);
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchJson(url) {
  // NO_OA_SEARCH=1 simulates a used-up OpenAlex search budget (DOI lookups still work).
  if (process.env.NO_OA_SEARCH && url.includes('api.openalex.org/works?')) throw new Error('HTTP 429');
  if (url in cache) return cache[url];
  await sleep(250);
  let r;
  for (let t = 0; t < 4; t++) { // OpenAlex 429 with a short retryAfter = briefly busy, not out of budget
    r = await fetch(url, { headers: { 'User-Agent': 'Receipts-eval/1.0' } });
    if (r.status !== 429) break;
    const wait = (await r.clone().json().catch(() => ({}))).retryAfter;
    if (!wait || wait > 120) break;
    await sleep((wait + 2) * 1000);
  }
  const v = r.status === 404 ? { __status: 404 } : r.ok ? await r.json() : (() => { throw new Error('HTTP ' + r.status); })();
  cache[url] = v; return v;
}
const rows = [];
for (const it of ds.items) {
  const ref = parseReferences(it.raw)[0];
  const res = await checkReference(ref, fetchJson);
  rows.push({ kind: it.kind, verdict: res.verdict, label: res.label, title: ref.title, match: res.match?.title, issues: res.issues });
  console.log(it.kind.padEnd(10), res.verdict.padEnd(9), '|', ref.title?.slice(0, 50), '→', (res.match?.title || '').slice(0, 50), res.issues?.length ? '| ' + res.issues[0].slice(0, 90) : '');
}
// Publisher abstracts in Crossref records are not ours to redistribute; reference checks do not need them.
for (const v of Object.values(cache)) { if (v?.message?.abstract) delete v.message.abstract; for (const i of v?.message?.items || []) delete i.abstract; delete v?.abstract_inverted_index; for (const r of v?.results || []) delete r.abstract_inverted_index; }
fs.writeFileSync(cachePath, JSON.stringify(cache));
// A lookup that failed ("error") is not a catch: it is counted apart and never as correct.
const flagged = v => !['verified', 'error', 'web'].includes(v);
const by = k => rows.filter(r => r.kind === k);
const summary = {
  real_verified: `${by('real').filter(r => r.verdict === 'verified').length}/${by('real').length}`,
  chimera_flagged: `${by('chimera').filter(r => flagged(r.verdict)).length}/${by('chimera').length}`,
  fabricated_flagged: `${by('fabricated').filter(r => flagged(r.verdict)).length}/${by('fabricated').length}`,
  wrongdoi_flagged: `${by('wrongdoi').filter(r => flagged(r.verdict)).length}/${by('wrongdoi').length}`,
  lookup_failed: rows.filter(r => r.verdict === 'error').length,
};
console.log(summary);
fs.writeFileSync(new URL(process.env.NO_OA_SEARCH ? 'results_refs_crossref_only.json' : 'results_refs.json', here), JSON.stringify({ summary, rows }, null, 1));
