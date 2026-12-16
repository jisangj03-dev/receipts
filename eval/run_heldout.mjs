// Held-out check on references we did not write: a random Crossref sample of
// journal articles, formatted as APA (no DOI, so the search path is tested),
// plus 24 single-error "chimeras": 12 papers given another paper's authors (true year)
// and 12 papers given a year shifted by 3 (true authors). One wrong detail each, which
// is the hard case. Sample is frozen in heldout_sample.json for reproducibility.
import fs from 'node:fs';
import { parseReferences, checkReference } from '../core.js';
const here = new URL('.', import.meta.url);
const samplePath = new URL('heldout_sample.json', here);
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
let sample;
if (fs.existsSync(samplePath)) sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
else {
  const r = await fetch('https://api.crossref.org/works?sample=60&filter=type:journal-article,from-pub-date:1990,until-pub-date:2024');
  const items = (await r.json()).message.items.filter(i => i.title?.[0] && i.title[0].split(' ').length >= 4 && i.author?.[0]?.family && /^[A-Za-z]/.test(i.title[0]) && i.issued?.['date-parts']?.[0]?.[0]);
  sample = items.slice(0, 24).map(i => ({ title: i.title[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), year: i.issued['date-parts'][0][0],
    authors: i.author.filter(a => a.family).slice(0, 3).map(a => ({ family: a.family, given: a.given || '' })), venue: (i['container-title'] || [''])[0], doi: i.DOI }));
  fs.writeFileSync(samplePath, JSON.stringify(sample, null, 1));
}
const ini = g => g.split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase() + '.').join(' ');
const apa = (authors, year, s) => `${authors.map(a => `${a.family}, ${ini(a.given)}`.replace(/, $/, '')).join(', ')} (${year}). ${s.title}. ${s.venue}.`;
const cases = [
  ...sample.map(s => ({ kind: 'real', raw: apa(s.authors, s.year, s) })),
  ...sample.slice(0, 12).map((s, i) => { const o = sample[(i + 5) % sample.length]; return { kind: 'chimera_authors', raw: apa(o.authors, s.year, s) }; }),
  ...sample.slice(12, 24).map(s => ({ kind: 'chimera_year', raw: apa(s.authors, s.year + 3, s) })),
];
const rows = [];
for (const c of cases) {
  const ref = parseReferences(c.raw)[0];
  const res = await checkReference(ref, fetchJson);
  rows.push({ ...c, verdict: res.verdict, match: res.match?.title, issues: res.issues });
}
// Publisher abstracts in Crossref records are not ours to redistribute; reference checks do not need them.
for (const v of Object.values(cache)) { if (v?.message?.abstract) delete v.message.abstract; for (const i of v?.message?.items || []) delete i.abstract; delete v?.abstract_inverted_index; for (const r of v?.results || []) delete r.abstract_inverted_index; }
fs.writeFileSync(cachePath, JSON.stringify(cache));
const by = k => rows.filter(r => r.kind === k);
const flagged = v => !['verified', 'error', 'web'].includes(v); // a failed lookup is never counted as a catch
const summary = {
  real_verified: `${by('real').filter(r => r.verdict === 'verified').length}/${by('real').length}`,
  real_breakdown: Object.fromEntries([...new Set(by('real').map(r => r.verdict))].map(v => [v, by('real').filter(r => r.verdict === v).length])),
  chimera_authors_flagged: `${by('chimera_authors').filter(r => flagged(r.verdict)).length}/${by('chimera_authors').length}`,
  chimera_year_flagged: `${by('chimera_year').filter(r => flagged(r.verdict)).length}/${by('chimera_year').length}`,
  chimera_breakdown: Object.fromEntries([...new Set(by('chimera_authors').concat(by('chimera_year')).map(r => r.verdict))].map(v => [v, rows.filter(r => r.kind.startsWith('chimera') && r.verdict === v).length])),
  lookup_failed: rows.filter(r => r.verdict === 'error').length,
};
console.log(summary);
fs.writeFileSync(new URL(process.env.NO_OA_SEARCH ? 'results_heldout_crossref_only.json' : 'results_heldout.json', here), JSON.stringify({ summary, rows }, null, 1));
