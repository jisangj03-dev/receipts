import { parseReferences, extractCitations, linkCitations, checkReference } from './core.js';
import { SAMPLE_TEXT, SAMPLE_REFS, LIVE_TEXT, LIVE_REFS } from './sample.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tone = { verified: 'ok', mismatch: 'warn', partial: 'warn', otherwork: 'warn', retracted: 'bad', notfound: 'bad', web: 'mute', error: 'mute' };
const stampText = { verified: 'Verified', mismatch: 'Wrong details', partial: 'Close match', otherwork: 'Same title, different work?', retracted: 'Retracted', notfound: 'No record', web: 'Not checked', error: 'Lookup failed' };

// ---- network: bundled answers for the built-in sample, then the live APIs ----
let sampleCache = null, oaLimited = false, oaLeft = null;
const memo = new Map();
const OA_HOST = 'https://api.openalex.org/';
async function fetchJson(url) {
  if (sampleCache && url in sampleCache) return sampleCache[url];
  if (memo.has(url)) return memo.get(url);
  // Answers are kept on this device for a week, so re-checking a list spends no OpenAlex budget.
  const stored = (() => { try { const v = JSON.parse(localStorage.getItem('rc:' + url)); return v && Date.now() - v.t < 7 * 864e5 ? v.j : null; } catch { return null; } })();
  if (stored) { memo.set(url, stored); return stored; }
  const key = url.startsWith(OA_HOST) && localStorage.getItem('oakey');
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(key ? `${url}&api_key=${encodeURIComponent(key)}` : url);
    if (r.status === 404) { memo.set(url, { __status: 404 }); return { __status: 404 }; }
    if (r.status === 429 && attempt < 2) {
      // OpenAlex sends retryAfter (seconds). A short one means it is briefly busy: wait it out.
      const wait = (await r.json().catch(() => ({}))).retryAfter;
      if (attempt === 0 || (wait && wait <= 60)) { await new Promise(res => setTimeout(res, attempt === 0 ? 1500 : (wait + 1) * 1000)); continue; }
    }
    if (r.status === 429 && url.startsWith(OA_HOST)) oaLimited = true;
    // OpenAlex reports the budget left for this network (or key) and what a title search costs.
    const left = +r.headers.get('X-RateLimit-Remaining'), cost = +r.headers.get('X-RateLimit-Credits-Required');
    if (r.ok && url.includes('title.search') && r.headers.has('X-RateLimit-Remaining') && cost > 0) oaLeft = Math.floor(left / cost);
    if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
    const j = await r.json(); memo.set(url, j);
    try { localStorage.setItem('rc:' + url, JSON.stringify({ t: Date.now(), j })); } catch { /* storage full: skip */ }
    return j;
  }
  throw new Error('Rate limited — try again in a minute');
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// ---- on-device AI (lazy, in a worker) ----
let worker = null, aiReady = null;
const pending = new Map();
function loadAI(onProgress) {
  if (aiReady) return aiReady;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const files = {};
  aiReady = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress' && data.p.status === 'progress' && data.p.total) {
        files[data.p.file + data.p.name] = [data.p.loaded, data.p.total];
        const v = Object.values(files), got = v.reduce((a, x) => a + x[0], 0), all = v.reduce((a, x) => a + x[1], 0);
        onProgress(got / all, all);
      } else if (data.type === 'ready') resolve();
      else if (data.type === 'fail') { aiReady = null; reject(new Error(data.error)); }
      else if (data.type === 'result') { pending.get(data.id)?.(data.r); pending.delete(data.id); }
    };
    worker.postMessage({ type: 'load' });
  });
  return aiReady;
}
let jobId = 0;
const askAI = (claim, abstract) => new Promise(res => { const id = ++jobId; pending.set(id, res); worker.postMessage({ type: 'check', id, claim, abstract }); });

// ---- rendering ----
const authorsShort = a => !a?.length ? 'Unknown authors' : a.length > 3 ? `${a.slice(0, 3).join(', ')} et al.` : a.join(', ');
function apaAuthor(name) {
  const p = name.trim().split(/\s+/); const fam = p.pop();
  return p.length ? `${fam}, ${p.map(x => x[0].toUpperCase() + '.').join(' ')}` : fam;
}
function apa(rec) {
  const A = rec.authors.slice(0, 20).map(apaAuthor);
  const au = A.length > 1 ? `${A.slice(0, -1).join(', ')}, & ${A[A.length - 1]}` : A[0] || '';
  const vol = rec.volume ? `, ${rec.volume}${rec.issue ? `(${rec.issue})` : ''}` : '';
  const src = rec.venue ? ` ${rec.venue}${vol}${rec.pages ? ', ' + rec.pages : ''}.` : '';
  return `${au} (${rec.year ?? 'n.d.'}). ${rec.title}.${src}${rec.doi ? ' https://doi.org/' + rec.doi : ''}`;
}
function recordHtml(rec, lead) {
  return `<div class="rec">${lead} <b>${esc(rec.title)}</b><br><span class="meta">${esc(authorsShort(rec.authors))} · ${esc(rec.year ?? 'n.d.')}${rec.venue ? ' · ' + esc(rec.venue) : ''} · ${esc(rec.source)}${rec.doi ? ` · <a href="https://doi.org/${esc(rec.doi)}" target="_blank" rel="noopener">doi:${esc(rec.doi)}</a>` : ''}</span></div>`;
}
function renderCard(li, ref, res) {
  li.className = 'card ' + (res ? (res.label === 'Not in Crossref' ? 'warn' : tone[res.verdict]) : '');
  li.querySelector('.num').textContent = `[${ref.num}] ${ref.firstAuthor || ''} ${ref.year || ''}`.trim();
  li.querySelector('.raw').textContent = ref.raw;
  const stamp = li.querySelector('.stamp');
  if (!res) { stamp.textContent = 'checking…'; return; }
  stamp.textContent = res.label && res.verdict !== 'verified' && (res.verdict !== 'notfound' || res.label === 'Not in Crossref') ? res.label : stampText[res.verdict];
  li.querySelector('.issues').innerHTML = (res.issues || (res.why ? [res.why] : [])).map(i => `<li>${esc(i)}</li>`).join('');
  const f = li.querySelector('.found');
  if (res.verdict === 'verified') f.innerHTML = recordHtml(res.match, 'Found:');
  else if (res.verdict === 'mismatch') {
    // No "corrected" citation when none of the cited authors is on the record: it may be another paper.
    if (!aiChecks(res)) f.innerHTML = recordHtml(res.match, 'Record with this title (check the authors):');
    else {
      f.innerHTML = recordHtml(res.match, 'Real record:') + `<button type="button" class="btn fix">Copy this record (APA-like)</button><p class="subnote">Only cite a paper you have read.</p>`;
      f.querySelector('.fix').onclick = e => { navigator.clipboard.writeText(apa(res.match)); e.target.textContent = 'Copied'; };
    }
  } else if (res.verdict === 'retracted') {
    f.innerHTML = recordHtml(res.match, 'Record:');
  } else if (res.verdict === 'partial' || res.verdict === 'otherwork') {
    // Titles only partly agree: this may be a different paper, so offer no "corrected" citation.
    f.innerHTML = recordHtml(res.match, 'Closest record (may be a different paper):');
  } else if (res.verdict === 'notfound') {
    const near = (res.candidates || []).filter(c => c.tSim >= 0.3);
    f.innerHTML = near.length ? `<p class="subnote">Nearest titles in the index (not a match):</p>` + near.map(c => recordHtml(c, '·')).join('') : '';
  } else f.innerHTML = '';
}

// Read the abstract only when the record found is the cited paper: verified, retracted, or the same
// paper cited with wrong details (a cited author is on it). Never a near or namesake match.
const aiChecks = res => res.verdict === 'verified' || ((res.verdict === 'mismatch' || res.verdict === 'retracted') && !(res.issues || []).some(i => i.startsWith('No author named')));
function claimChip(c, refs, results, ai) {
  const out = [];
  for (const l of c.links) {
    const ref = refs.find(r => r.id === l.ref), res = results.get(l.ref);
    const tag = `<span class="cite">[${ref.num}] ${esc(ref.firstAuthor || '')} ${esc(ref.year || '')}</span>`;
    let chip, ev = '';
    if (!res) chip = `<span class="chip mute">checking source…</span>`;
    else if (res.verdict === 'notfound') chip = res.label === 'Not in Crossref' ? `<span class="chip warn">Source not in Crossref (OpenAlex could not be searched) — not checked</span>` : `<span class="chip bad">Source not found — nothing to check against</span>`;
    else if (res.verdict === 'web' || res.verdict === 'error') chip = `<span class="chip mute">${esc(stampText[res.verdict])}</span>`;
    else if (!aiChecks(res)) chip = `<span class="chip warn">Not checked: the record found may not be the paper you cited</span> <span class="chip warn">reference: ${esc(res.label)}</span>`;
    else {
      const a = ai.get(c.idx + ':' + l.ref);
      if (a === undefined) chip = `<span class="chip mute">${$('#useAI').checked ? 'AI reading abstract…' : 'AI check off'}</span>`;
      else {
        const t = { supported: 'ok', contradicted: 'warn', unclear: 'warn', noabstract: 'mute', error: 'mute' }[a.verdict];
        chip = `<span class="chip ${t}">${esc(a.label)}</span>`;
        if (a.evidence) ev = `<blockquote class="evidence">${esc(a.evidence)}<small>closest abstract evidence · ${esc(res.match.source)}${a.verdict === 'supported' ? ` · model score: entails ${Math.round(a.p * 100)}%` : a.verdict === 'contradicted' || a.maybe ? ` · model score: contradicts ${Math.round(a.p * 100)}%` : ''}</small></blockquote>`;
        if (a.also) ev += `<blockquote class="evidence">${esc(a.also.sentence)}<small>closest to the claim's topic, also leans against it · model score: contradicts ${Math.round(a.also.contra * 100)}%</small></blockquote>`;
        const more = (a.top || []).filter(t => t.sentence !== a.evidence && t.sentence !== a.also?.sentence);
        if (more.length) ev += `<details class="more"><summary>Other passages the model read (${more.length})</summary>${more.map(t => `<p>${esc(t.sentence)} <small>${t.bg ? 'background, not counted · ' : ''}entails ${Math.round(t.entail * 100)}% · contradicts ${Math.round(t.contra * 100)}%</small></p>`).join('')}</details>`;
      }
      if (res.verdict !== 'verified') chip += ` <span class="chip warn">reference: ${esc(res.label)}</span>`;
    }
    if (l.note) chip += ` <span class="chip warn">${esc(l.note)}</span>`;
    out.push(`<div class="row">${tag}${chip}</div>${ev}`);
  }
  return out.join('');
}

function render(st) {
  const { refs, results, claims, link, ai } = st;
  const v = k => [...results.values()].filter(r => r.verdict === k).length;
  const aiv = k => [...ai.values()].filter(a => a.verdict === k).length;
  // Three groups first: what looks fine, what to read yourself, what is a problem. Zero lines are left out.
  const claimHas = f => claims.filter(c => c.links.some(l => f(ai.get(c.idx + ':' + l.ref), results.get(l.ref)))).length;
  const R = 'reference', C = 'claim', dis = claimHas(a => a?.verdict === 'contradicted' || a?.maybe);
  // OpenAlex could not be searched: "not found" then means only "not in Crossref", a lookup gap, not proof.
  const gap = [...results.values()].filter(r => r.verdict === 'notfound' && r.label === 'Not in Crossref').length;
  const tiers = [ // [count, noun, rest of the line]
    ['ok', 'Looks fine', [[v('verified'), null, `of ${refs.length} references verified`], [aiv('supported'), C, 'backed by the abstract']]],
    ['warn', 'Read it yourself', [
      [v('mismatch'), R, 'real, but cited with wrong details'],
      [v('partial') + v('otherwork'), R, 'with only a near or namesake match'],
      [gap, R, 'not in Crossref (OpenAlex could not be searched): check again later'],
      [dis, C, 'the abstract may disagree with'],
      [claimHas(a => a?.numbersMatch), C, 'whose numbers match the abstract: check the wording'],
      [claimHas(a => a?.verdict === 'unclear' && !a.maybe && !a.numbersMatch), C, 'the abstract does not state: open the paper'],
    ]],
    ['bad', 'Problem', [
      [v('notfound') - gap, R, 'not found in any index'],
      [v('retracted'), R, 'retracted'],
      [link.dangling.length, 'in-text citation', 'with no reference'],
      [claimHas((a, r) => ['notfound', 'retracted'].includes(r?.verdict) && r.label !== 'Not in Crossref'), C, 'resting on a missing or retracted source'],
    ]],
  ];
  $('#summary').innerHTML = tiers.map(([t, name, rows]) => {
    const shown = rows.filter(([n], i) => n || (t === 'ok' && i === 0));
    const line = ([n, noun, rest]) => `<p><b>${n}</b> <span>${noun ? noun + (n === 1 ? '' : 's') + ' ' : ''}${rest}</span></p>`;
    return `<div class="${t}"><h3>${name}</h3>${shown.length ? shown.map(line).join('') : '<p class="none">nothing here</p>'}</div>`;
  }).join('');
  const notes = [];
  if (link.dangling.length) notes.push(`<p class="note"><b>${link.dangling.length} in-text citation${link.dangling.length > 1 ? 's point' : ' points'} to nothing in the reference list:</b> ${link.dangling.map(d => esc(d.cite)).join(', ')}.</p>`);
  if (oaLimited) notes.push(`<p class="note"><b>OpenAlex is not answering title searches from your network right now</b> (its free daily budget is used up, or it is busy). Title searches now use Crossref alone and may be less accurate. Add your own free OpenAlex key above, or try again after midnight UTC.</p>`);
  else if (oaLeft !== null && oaLeft < 50) notes.push(`<p class="note"><b>About ${oaLeft} OpenAlex title search${oaLeft === 1 ? ' is' : 'es are'} left today for your network</b> (a free daily budget shared by everyone on it). After that, title searches use Crossref alone. Answers already checked are kept on this device for a week.</p>`);
  if (claims.length && link.unused.length) notes.push(`<p class="note"><b>${link.unused.length} reference${link.unused.length > 1 ? 's are' : ' is'} never cited in the text:</b> ${link.unused.map(id => { const r = refs.find(x => x.id === id); return `[${r.num}] ${esc(r.firstAuthor || '')} ${esc(r.year || '')}`; }).join(', ')}.</p>`);
  $('#notes').innerHTML = notes.join('');
  $('#claims').innerHTML = claims.length ? claims.map(c => `<li class="claim"><q>${esc(c.sentence)}</q>${claimChip(c, refs, results, ai) || '<div class="row"><span class="chip bad">Not in reference list</span></div>'}</li>`).join('')
    : '<li class="subnote">No in-text citations found. Use (Author, Year), Author (Year), (Author page), [n] or (n).</li>';
  const ol = $('#cards');
  if (ol.children.length !== refs.length) { ol.innerHTML = ''; for (const r of refs) ol.append($('#card-t').content.firstElementChild.cloneNode(true)); }
  refs.forEach((r, i) => renderCard(ol.children[i], r, results.get(r.id)));
}

function report(st) {
  const { refs, results, claims, ai } = st;
  const L = ['# Receipts report', '', `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by Receipts (abstract-level checks; see Limits).`, '', '## References'];
  for (const r of refs) {
    const res = results.get(r.id) || {};
    L.push(`- **[${r.num}] ${stampText[res.verdict] || 'unchecked'}** — ${r.raw}`);
    for (const i of res.issues || []) L.push(`  - ${i}`);
    if (res.match && res.verdict !== 'notfound') L.push(`  - Record: ${apa(res.match)}`);
  }
  L.push('', '## Claims');
  for (const c of claims) {
    L.push(`- “${c.sentence}”`);
    for (const l of c.links) { const a = ai.get(c.idx + ':' + l.ref); const r = refs.find(x => x.id === l.ref); L.push(`  - [${r.num}] ${a ? a.label + (a.evidence ? ` — evidence: “${a.evidence}”` : '') : stampText[results.get(l.ref)?.verdict] || 'not checked'}`); }
    if (!c.links.length) L.push('  - Cites nothing in the reference list');
  }
  return L.join('\n');
}

// ---- main flow ----
let state = null;
async function run(e) {
  e?.preventDefault();
  const refs = parseReferences($('#refs').value);
  const claims = extractCitations($('#text').value).map((c, idx) => ({ ...c, idx }));
  if (!refs.length && !claims.length) { $('#refs').focus(); return; }
  oaLimited = false; // re-learned from this run's answers
  const link = linkCitations(claims, refs);
  const st = state = { refs, claims, link, results: new Map(), ai: new Map() };
  $('#out').hidden = false; $('#go').disabled = true; $('#go').textContent = 'Checking…';
  render(st);
  $('#out').scrollIntoView({ behavior: 'smooth', block: 'start' });

  const useAI = $('#useAI').checked;
  const status = $('#ai-status');
  const aiLoad = useAI ? loadAI((f, total) => {
    status.hidden = false;
    status.innerHTML = `Loading on-device models · ${Math.round(f * 100)}% of ${(total / 1e6).toFixed(0)} MB of models, plus about 27 MB of runtime (downloaded once, then cached)<div class="bar"><i style="width:${(f * 100).toFixed(1)}%"></i></div>`;
  }).then(() => { status.hidden = true; return true; }, err => { status.hidden = false; status.textContent = `On-device AI could not start (${err.message}). Reference checks still work.`; return false; }) : Promise.resolve(false);

  const aiJobs = [];
  await pool(refs, 3, async ref => {
    let res;
    try { res = await checkReference(ref, fetchJson); } catch (err) { res = { verdict: 'error', label: 'Lookup failed', why: String(err.message || err) }; }
    if (st !== state) return;
    st.results.set(ref.id, res);
    render(st);
    const abs = res.match?.abstract;
    if (!useAI || !aiChecks(res)) return;
    for (const c of claims) for (const l of c.links) if (l.ref === ref.id) {
      if (!abs) { st.ai.set(c.idx + ':' + ref.id, { verdict: 'noabstract', label: 'No abstract in the index' }); continue; }
      aiJobs.push(aiLoad.then(async ok => {
        const r = ok ? await askAI(c.claim, abs) : { verdict: 'error', label: 'AI unavailable' };
        if (st === state) { st.ai.set(c.idx + ':' + ref.id, r); render(st); }
      }));
    }
    render(st);
  });
  await Promise.all(aiJobs);
  if (st === state) { render(st); $('#go').disabled = false; $('#go').textContent = 'Check receipts'; }
}

$('#form').addEventListener('submit', run);
$('#oakey').value = localStorage.getItem('oakey') || '';
$('#oakey').addEventListener('change', e => { const k = e.target.value.trim(); k ? localStorage.setItem('oakey', k) : localStorage.removeItem('oakey'); memo.clear(); });
$('#sample').addEventListener('click', async () => {
  if (!sampleCache) sampleCache = await fetch('sample-cache.json').then(r => r.json()).catch(() => ({}));
  $('#text').value = SAMPLE_TEXT; $('#refs').value = SAMPLE_REFS;
  run();
});
$('#live').addEventListener('click', () => {
  sampleCache = null; // live lookups only
  $('#text').value = LIVE_TEXT; $('#refs').value = LIVE_REFS;
  run();
});
$('#clear').addEventListener('click', () => { $('#text').value = ''; $('#refs').value = ''; $('#out').hidden = true; state = null; $('#go').disabled = false; $('#go').textContent = 'Check receipts'; });
$('#dl').addEventListener('click', () => {
  if (!state) return;
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([report(state)], { type: 'text/markdown' })), download: 'receipts-report.md' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#copy').addEventListener('click', e => { if (state) { navigator.clipboard.writeText($('#summary').innerText.replace(/\n(?=\D)/g, ' ').replace(/\n/g, ' · ')); e.target.textContent = 'Copied'; } });

// On a data-saver or slow connection, start with references only: the AI needs a 147 MB first download.
// Lookups are kept on the device, so ticking the box afterwards and checking again costs no new searches.
const conn = navigator.connection;
if (conn && (conn.saveData || ['slow-2g', '2g', '3g'].includes(conn.effectiveType))) $('#useAI').checked = false;
