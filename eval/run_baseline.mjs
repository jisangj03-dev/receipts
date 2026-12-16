// What a plain "does this reference exist?" check catches, next to Receipts, on the same references.
// The plain check: if the entry has a DOI, it passes when the DOI resolves to any record; otherwise it
// passes when OpenAlex or Crossref has a work with (nearly) the same title (word overlap >= 85%).
// It never compares authors, year, or whether the DOI's record is the cited paper.
// Offline: it reads only the index answers already saved in eval/cache.json (the same URLs Receipts asks).
import fs from 'node:fs';
import { parseReferences, titleSim } from '../core.js';
const here = new URL('.', import.meta.url);
const read = n => JSON.parse(fs.readFileSync(new URL(n, here), 'utf8'));
const cache = read('cache.json');
const OA = 'https://api.openalex.org/works', CR = 'https://api.crossref.org/works';
const OA_SEL = 'id,doi,title,publication_year,authorships,abstract_inverted_index,type,primary_location,cited_by_count,is_retracted';
const get = url => { if (!(url in cache)) throw new Error('not in cache: ' + url); return cache[url]; };

function plainCheck(raw) {
  const ref = parseReferences(raw)[0];
  if (ref.doi) {
    const oa = get(`${OA}/https://doi.org/${encodeURIComponent(ref.doi)}?select=${OA_SEL}`);
    if (oa?.title) return 'pass';
    const cr = get(`${CR}/${encodeURIComponent(ref.doi)}`);
    return cr?.message ? 'pass' : 'flag';
  }
  const q = (ref.titleShort || ref.title || '').replace(/[,:;|()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const oa = get(`${OA}?filter=title.search:${encodeURIComponent(q)}&per-page=5&sort=cited_by_count:desc&select=${OA_SEL}`);
  const cr = get(`${CR}?query.bibliographic=${encodeURIComponent([q, ref.firstAuthor, ref.year].filter(Boolean).join(' '))}&rows=5`);
  const titles = [...(oa?.results || []).map(w => w.title), ...(cr?.message?.items || []).map(w => (w.title || [])[0])].filter(Boolean);
  const mine = [ref.title, ref.titleShort].filter(Boolean); // the parsed title, with and without trailing venue text
  return titles.some(t => mine.some(m => titleSim(m, t) >= 0.85)) ? 'pass' : 'flag';
}

const flagged = v => !['verified', 'error', 'web'].includes(v);
const sets = [];
{ const ds = read('refs_dataset.json').items, res = read('results_refs.json').rows;
  sets.push(['hand-built set', ds.map((it, i) => ({ kind: it.kind, raw: it.raw, receipts: res[i].verdict }))]); }
{ const res = read('results_heldout.json').rows;
  sets.push(['random sample + altered copies', res.map(r => ({ kind: r.kind.startsWith('chimera') ? 'chimera' : r.kind, raw: r.raw, receipts: r.verdict }))]); }
{ const lines = fs.readFileSync(new URL('chatbot_refs.txt', here), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('##'));
  const res = read('results_chatbot.json').rows;
  sets.push(['chatbot list (Haiku)', lines.map((raw, i) => ({ kind: res[i].truth === 'ok' ? 'real' : res[i].truth, raw, receipts: res[i].verdict }))]); }

const out = {};
for (const [name, items] of sets) {
  const kinds = {};
  for (const it of items) {
    const k = kinds[it.kind] ??= { n: 0, receipts_flagged: 0, plain_flagged: 0 };
    k.n++; if (flagged(it.receipts)) k.receipts_flagged++;
    if (plainCheck(it.raw) === 'flag') k.plain_flagged++;
  }
  out[name] = kinds;
  console.log(name);
  for (const [k, v] of Object.entries(kinds)) console.log(`  ${k.padEnd(11)} n=${String(v.n).padStart(2)}  flagged by Receipts ${v.receipts_flagged}, by the plain check ${v.plain_flagged}`);
}
fs.writeFileSync(new URL('results_baseline.json', here), JSON.stringify(out, null, 1));
