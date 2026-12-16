// The real situation: reference lists a chatbot wrote for students. A small general-purpose chatbot
// (Claude Haiku 5.5, 2026-12-15, no tools; prompt in eval/chatbot_prompt.txt), answering from memory, was asked by five "students" for 10 APA references each
// on an essay topic (eval/chatbot_refs.txt, 49 entries; it gave 9 for one topic).
// Ground truth (eval/chatbot_truth.json) was set by hand from each DOI's Crossref record and, for the
// 4 entries without a DOI, from the publisher's page: 47 are correct, 2 carry a DOI that belongs to a
// different paper. None is invented outright.
import fs from 'node:fs';
import { parseReferences, checkReference } from '../core.js';
const here = new URL('.', import.meta.url);
// CHATBOT=sonnet or CHATBOT=opus runs the same prompt's answers from two larger models (see chatbot_prompt.txt).
const bot = process.env.CHATBOT ? '_' + process.env.CHATBOT : '';
const truth = JSON.parse(fs.readFileSync(new URL(`chatbot_truth${bot}.json`, here), 'utf8'));
const lines = fs.readFileSync(new URL(`chatbot_refs${bot}.txt`, here), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('##'));
const cachePath = new URL('cache.json', here);
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchJson(url) {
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
for (const [i, raw] of lines.entries()) {
  const ref = parseReferences(raw)[0];
  const res = await checkReference(ref, fetchJson);
  rows.push({ i, truth: truth[i], verdict: res.verdict, label: res.label, author: ref.firstAuthor, year: ref.year, issues: res.issues });
  console.log(String(i).padStart(2), truth[i].padEnd(8), res.verdict.padEnd(9), ref.firstAuthor, ref.year, (res.issues || [])[0]?.slice(0, 90) || '');
}
for (const v of Object.values(cache)) { if (v?.message?.abstract) delete v.message.abstract; for (const it of v?.message?.items || []) delete it.abstract; delete v?.abstract_inverted_index; for (const r of v?.results || []) delete r.abstract_inverted_index; }
fs.writeFileSync(cachePath, JSON.stringify(cache));
const ok = rows.filter(r => r.truth === 'ok'), bad = rows.filter(r => r.truth !== 'ok');
const summary = {
  entries: rows.length,
  correct_entries_verified: `${ok.filter(r => r.verdict === 'verified').length}/${ok.length}`,
  correct_entries_breakdown: Object.fromEntries([...new Set(ok.map(r => r.verdict))].map(v => [v, ok.filter(r => r.verdict === v).length])),
  wrong_doi_caught: `${bad.filter(r => r.verdict === 'mismatch' && r.label === 'Wrong DOI').length}/${bad.length}`,
  lookup_failed: rows.filter(r => r.verdict === 'error').length,
};
console.log(summary);
fs.writeFileSync(new URL(`results_chatbot${bot}${process.env.NO_OA_SEARCH ? '_crossref_only' : ''}.json`, here), JSON.stringify({ summary, rows }, null, 1));
