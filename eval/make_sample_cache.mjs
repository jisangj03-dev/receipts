// Records the real OpenAlex/Crossref answers for the built-in sample into sample-cache.json,
// so the demo works offline and does not spend the visitor's API quota.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseReferences, extractCitations, linkCitations, checkReference } from '../core.js';
import { SAMPLE_TEXT, SAMPLE_REFS } from '../sample.js';

const cache = {};
// Optional seed: an earlier sample-cache.json, so unchanged URLs are not fetched again.
const seed = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
async function fetchJson(url) {
  if (url in seed) { cache[url] = seed[url]; return seed[url]; }
  let r;
  for (let t = 0; t < 4; t++) {
    r = await fetch(url, { headers: { 'User-Agent': 'receipts-demo (citation checker)' } });
    if (r.status !== 429) break;
    const wait = (await r.clone().json().catch(() => ({}))).retryAfter;
    if (!wait || wait > 120) break;
    await new Promise(res => setTimeout(res, (wait + 2) * 1000));
  }
  const j = r.status === 404 ? { __status: 404 } : r.ok ? await r.json() : null;
  if (!j) throw new Error('HTTP ' + r.status);
  cache[url] = url.includes('api.crossref.org') ? slim(j) : j; return j;
}
// Keep only the Crossref fields core.js reads (the full records carry long reference lists).
const KEEP = ['title', 'subtitle', 'issued', 'published-print', 'author', 'DOI', 'container-title', 'type', 'abstract', 'is-referenced-by-count', 'volume', 'issue', 'page'];
const pick = i => Object.fromEntries(KEEP.filter(k => k in i).map(k => [k, i[k]]));
function slim(j) {
  if (!j?.message) return j;
  return { message: j.message.items ? { items: j.message.items.map(pick) } : pick(j.message) };
}
const refs = parseReferences(SAMPLE_REFS);
const claims = extractCitations(SAMPLE_TEXT);
const link = linkCitations(claims, refs);
for (const ref of refs) {
  const res = await checkReference(ref, fetchJson);
  console.log(`[${ref.num}] ${ref.firstAuthor} ${ref.year} → ${res.verdict} ${res.label} | abstract:${!!res.match?.abstract}`);
}
console.log('dangling', link.dangling.map(d => d.cite), 'unused', link.unused);
writeFileSync(new URL('../sample-cache.json', import.meta.url), JSON.stringify(cache));
console.log('cached', Object.keys(cache).length, 'urls');
