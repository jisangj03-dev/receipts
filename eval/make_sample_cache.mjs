// Records the real OpenAlex/Crossref answers for the built-in sample into sample-cache.json,
// so the demo works offline and does not spend the visitor's API quota.
import { writeFileSync } from 'node:fs';
import { parseReferences, extractCitations, linkCitations, checkReference } from '../core.js';
import { SAMPLE_TEXT, SAMPLE_REFS } from '../sample.js';

const cache = {};
async function fetchJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'receipts-demo (citation checker)' } });
  const j = r.status === 404 ? { __status: 404 } : r.ok ? await r.json() : null;
  if (!j) throw new Error('HTTP ' + r.status);
  cache[url] = j; return j;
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
