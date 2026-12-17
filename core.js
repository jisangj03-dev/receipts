// Receipts core: parse references + in-text citations, look them up in open
// scholarly indexes (OpenAlex, Crossref) and decide what checks out.
// Pure ES module, no dependencies: runs in the browser and in Node (eval/).

const STOP = new Set(('a an the of and or in on for to with by from at as is are was were be via ' +
  'into its it this that these those using use based toward towards versus vs').split(' '));

export function norm(s) {
  return (s || '').replace(/<[^>]+>/g, ' ').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export function tokens(s) {
  return norm(s).split(' ').filter(t => t && !STOP.has(t));
}

// Token F1 between two titles (order-free, robust to punctuation/case).
export function titleSim(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.length || !B.length) return 0;
  const setB = new Set(B);
  let hit = 0;
  const seen = new Set();
  for (const t of A) if (setB.has(t) && !seen.has(t)) { hit++; seen.add(t); }
  const p = hit / new Set(A).size, r = hit / setB.size;
  return p + r ? (2 * p * r) / (p + r) : 0;
}

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const YEAR_RE = /\b(1[89]\d{2}|20\d{2})[a-z]?\b/;

export function cleanDoi(d) {
  return d ? d.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/[.,;)\]]+$/, '').toLowerCase() : null;
}

// Best-effort title extraction for APA, MLA, Chicago, IEEE, Harvard, Vancouver.
export function guessTitle(raw) {
  let s = raw.replace(/^\s*(\[\d+\]|\d+[.)])\s*/, '').trim();
  // APA / Harvard: "(2020). Title. Venue" or "(2020) Title." or "2020. Title."
  const apa = s.match(/\(\s*(?:1[89]\d{2}|20\d{2})[a-z]?(?:,[^)]*)?\)\.?\s+(.+)/) ||
              s.match(/(?:^|[.,]\s)(?:1[89]\d{2}|20\d{2})[a-z]?\.\s+(.+)/);
  if (apa) {
    const rest = apa[1];
    // Harvard (UK): (2007) 'The power of feedback', Review of ... — closing quote must be followed by , or .
    const qs = rest.match(/^[‘']\s*(.{8,}?)[’'](?=[,.](\s|$))/);
    if (qs) return qs[1].trim();
    const end = rest.search(/(?<![A-Z]\.[A-Z])\.(?=\s|$)(?![^“"]*[”"])/); // not the "S." of "U.S." 
    const t = (end > 0 ? rest.slice(0, end) : rest).replace(/[“”"]/g, '').trim();
    if (tokens(t).length >= 2) return t;
  }
  // IEEE / MLA / Chicago put the title in quotes.
  const q = s.match(/[“"]([^”"]{8,})[”"]/);
  if (q) return q[1].replace(/[,.]\s*$/, '').trim();
  // Vancouver / other: "Authors. Title. Journal. 2020;..." -> first segment after the author block
  const segs = s.split(/(?<=[A-Za-z0-9)\]])\.\s+(?=[A-Z0-9“"])/);
  const looksAuthors = x => /^[A-Z][\w'’\-]+(,?\s+[A-Z]{1,3}\.?)(,|\s|$)/.test(x) || /\bet al\b/.test(x);
  if (segs.length >= 2 && looksAuthors(segs[0]) && tokens(segs[1]).length >= 2) return segs[1].trim();
  return segs.reduce((a, b) => (tokens(b).length > tokens(a).length ? b : a), '').trim();
}

// First author's surname: first capitalised word that is not an initial.
// A question/exclamation inside the title often ends it ("... too big? Proceedings of ...").
export function shortTitle(t) {
  const m = (t || '').match(/^(.+?[?!])\s+\S/);
  return m && tokens(m[1]).length >= 2 ? m[1] : null;
}
const refTitleSim = (ref, title) => Math.max(titleSim(ref.title || ref.raw, title), ref.titleShort ? titleSim(ref.titleShort, title) : 0);

export function guessFirstAuthor(raw) {
  let s = raw.replace(/^\s*(\[\d+\]|\d+[.)])\s*/, '');
  const cut = s.search(/[“"(]|\b(1[89]\d{2}|20\d{2})\b/);
  const head = cut > 0 ? s.slice(0, cut) : s.slice(0, 80);
  const words = head.match(/\p{Lu}[\p{L}'’\-]+/gu) || [];
  const w = words.find(x => x.replace(/[.\-’']/g, '').length >= 2 && !/^(And|The|In)$/.test(x));
  return w ? w.replace(/[’']s$/, '') : null;
}

export function isWebSource(raw) {
  return !DOI_RE.test(raw) && /(https?:\/\/|www\.|retrieved from|accessed)/i.test(raw);
}

// Split a pasted reference list into entries. Accepts numbered lists ([1], 1.)
// or one reference per line / paragraph.
// ---- BibTeX / RIS: turned into APA-like lines, then parsed like any pasted list ----
const ACC = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '"': '\u0308', '=': '\u0304', '.': '\u0307' };
const unTex = v => v.replace(/\\([`'^"~=.])\{?([A-Za-z])\}?/g, (_, a, c) => (c + ACC[a]).normalize('NFC')).replace(/\\&/g, '&').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
function apaLine(f) {
  const names = f.authors.map(a => {
    const [last, first = ''] = a.includes(',') ? a.split(/,\s*/) : [a.split(' ').pop(), a.split(' ').slice(0, -1).join(' ')];
    const ini = first.split(/[\s.-]+/).filter(Boolean).map(x => x[0] + '.').join(' ');
    return ini ? `${last}, ${ini}` : last;
  });
  const au = names.length > 1 ? names.slice(0, -1).join(', ') + ', & ' + names.at(-1) : names[0] || '';
  const vol = f.volume ? `, ${f.volume}${f.issue ? `(${f.issue})` : ''}` : '';
  const pages = f.pages ? `, ${f.pages.replace(/-+/, '–')}` : '';
  const doi = f.doi ? ` https://doi.org/${f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}` : '';
  return `${au} (${f.year || 'n.d.'}). ${f.title}.${f.venue ? ` ${f.venue}${vol}${pages}.` : ''}${doi}`;
}
function fromBibtex(t) {
  const out = [];
  for (const m of t.matchAll(/@(\w+)\s*\{\s*[^,]*,/g)) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue;
    const f = {};
    let i = m.index + m[0].length;
    while (i < t.length) {
      const k = /^\s*([\w-]+)\s*=\s*/.exec(t.slice(i, i + 80)); if (!k) break;
      i += k[0].length;
      let v = '';
      if (t[i] === '{') { let d = 0, j = i; for (; j < t.length; j++) { if (t[j] === '{') d++; else if (t[j] === '}' && --d === 0) break; } v = t.slice(i + 1, j); i = j + 1; }
      else if (t[i] === '"') { const j = t.indexOf('"', i + 1); v = t.slice(i + 1, j); i = j + 1; }
      else { const r = /^[^,}\s]+/.exec(t.slice(i)); v = r ? r[0] : ''; i += v.length; }
      f[k[1].toLowerCase()] = unTex(v);
      const c = /^\s*,?/.exec(t.slice(i)); i += c[0].length;
      if (/^\s*\}/.test(t.slice(i))) break;
    }
    if (!f.title) continue;
    out.push(apaLine({ authors: (f.author || '').split(/\s+and\s+/).map(a => a.trim()).filter(Boolean), year: (f.year || f.date || '').slice(0, 4),
      title: f.title, venue: f.journal || f.journaltitle || f.booktitle || f.publisher || '', volume: f.volume, issue: f.number || f.issue, pages: f.pages, doi: f.doi }));
  }
  return out;
}
function fromRis(t) {
  const out = []; let f = null;
  for (const line of t.split('\n')) {
    const m = /^([A-Z][A-Z0-9])  -\s?(.*)$/.exec(line.trim().length ? line : ''); if (!m) continue;
    const [, tag, v] = m;
    if (tag === 'TY') f = { authors: [] };
    else if (!f) continue;
    else if (tag === 'ER') { if (f.title) out.push(apaLine(f)); f = null; }
    else if (/^A[U1]$/.test(tag)) f.authors.push(v.trim());
    else if (/^(PY|Y1|DA)$/.test(tag) && !f.year) f.year = (v.match(/\d{4}/) || [''])[0];
    else if (/^(TI|T1)$/.test(tag)) f.title = v.trim();
    else if (/^(JO|JF|T2|JA)$/.test(tag) && !f.venue) f.venue = v.trim();
    else if (tag === 'VL') f.volume = v.trim(); else if (tag === 'IS') f.issue = v.trim();
    else if (tag === 'SP') f.pages = v.trim(); else if (tag === 'EP' && f.pages) f.pages += '–' + v.trim();
    else if (tag === 'DO') f.doi = v.trim();
  }
  return out;
}
export function fromBibOrRis(text) {
  if (/@\w+\s*\{[^,]*,/.test(text)) { const r = fromBibtex(text); if (r.length) return r.join('\n\n'); }
  if (/^TY  - /m.test(text)) { const r = fromRis(text); if (r.length) return r.join('\n\n'); }
  return text;
}

export function parseReferences(text) {
  const t = fromBibOrRis((text || '').replace(/\r/g, '')).trim();
  if (!t) return [];
  let parts;
  if (/^\s*\[\d+\]/m.test(t)) parts = t.split(/\n?\s*(?=\[\d+\]\s)/);
  else if (/^\s*\d+\.\s+\S/m.test(t) && (t.match(/^\s*\d+\.\s/gm) || []).length >= 2) parts = t.split(/\n\s*(?=\d+\.\s)/);
  else if (/\n\s*\n/.test(t)) parts = t.split(/\n\s*\n/);
  else {
    // One entry per line — but PDFs wrap long entries. A line with no year ("Review of
    // Educational Research, 77(1), 81–112.") continues the entry above it.
    parts = [];
    for (const line of t.split(/\n/)) {
      if (parts.length && line.trim() && !/\b(1[89]\d{2}|20\d{2})\b|n\.d\./.test(line)) parts[parts.length - 1] += ' ' + line;
      else parts.push(line);
    }
  }
  return parts.map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(p => p.length > 15).map((raw, i) => {
    const num = (raw.match(/^\s*\[(\d+)\]/) || raw.match(/^\s*(\d+)[.)]\s/) || [])[1];
    const doi = cleanDoi((raw.match(DOI_RE) || [])[1]);
    const ym = raw.match(/\((1[89]\d{2}|20\d{2})[a-z]?[^)]*\)/) || raw.match(YEAR_RE);
    return {
      id: i + 1, num: num ? +num : i + 1, numbered: !!num, raw, doi,
      year: ym ? +ym[1] : null,
      firstAuthor: guessFirstAuthor(raw),
      title: guessTitle(raw),
      titleShort: shortTitle(guessTitle(raw)),
      web: isWebSource(raw),
    };
  });
}

// ---- in-text citations -----------------------------------------------------
export function splitSentences(text) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const protectedT = t.replace(/\bet al\./g, 'et al․').replace(/\b(e\.g|i\.e|cf|vs|Fig|Eq|No|pp)\./g, '$1․')
    .replace(/\b([A-Z])\.(?=\s?[A-Z])/g, '$1․');
  return protectedT.split(/(?<=[.!?])\s+(?=[A-Z“"(\[])|(?<=[)\]][.!?])\s+(?=[a-z0-9])/).map(s => s.replace(/․/g, '.').trim()).filter(Boolean);
}

function expandNums(s) {
  const out = [];
  for (const part of s.split(/\s*,\s*/)) {
    const m = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (m) for (let k = +m[1]; k <= +m[2] && out.length < 50; k++) out.push(k);
    else if (/^\d+$/.test(part)) out.push(+part);
  }
  return out;
}

// Returns [{sentence, claim, cites:[{kind:'num',n}|{kind:'ay',author,year}]}]
export function extractCitations(text) {
  const res = [];
  for (const sentence of splitSentences(text)) {
    const cites = [];
    let claim = sentence;
    for (const m of sentence.matchAll(/\[(\d+(?:\s*[-–,]\s*\d+)*)\]/g)) {
      for (const n of expandNums(m[1])) cites.push({ kind: 'num', n });
      claim = claim.replace(m[0], '');
    }
    // Parenthetical: (Smith, 2020; Lee & Kim, 2019a)
    for (const m of sentence.matchAll(/\(([^()]*?\b(?:1[89]\d{2}|20\d{2})[a-z]?[^()]*)\)/g)) {
      let any = false;
      for (const piece of m[1].split(/;/)) {
        const a = piece.match(/(\p{Lu}[\p{L}'’\-]+)[^,\d]*?,?\s*((?:1[89]|20)\d{2})/u);
        if (a) { cites.push({ kind: 'ay', author: a[1], year: +a[2] }); any = true; }
      }
      if (any) claim = claim.replace(m[0], '');
    }
    // Vancouver: (1), (1-3), (2, 5). Only linked when the reference list is numbered.
    for (const m of claim.matchAll(/\((\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\)/g)) {
      for (const n of expandNums(m[1])) cites.push({ kind: 'num', n, paren: true });
      claim = claim.replace(m[0], '');
    }
    // MLA: (Freeman et al. 8412), (Hattie and Timperley 81), (Okafor). No year inside.
    for (const m of claim.matchAll(/\((?!(?:Table|Figure|Fig|Eq|Appendix|Chapter|Section|Study|Experiment|Phase|Step|Grade|Level|Version|Part|Box|Note)\b)(\p{Lu}[\p{L}'’\-]+)(?:\s+et al\.?|\s+(?:and|&)\s+\p{Lu}[\p{L}'’\-]+)?(\s+\d+(?:\s*[-–]\s*\d+)?)?\)/gu)) {
      cites.push({ kind: 'a', author: m[1], page: !!m[2] });
      claim = claim.replace(m[0], '');
    }
    // Narrative: Smith (2020), Smith et al. (2020), Smith and Lee (2020)
    for (const m of sentence.matchAll(/(\p{Lu}[\p{L}'’\-]+)(?:\s+et al\.?|\s+(?:and|&)\s+\p{Lu}[\p{L}'’\-]+)?\s+\(((?:1[89]|20)\d{2})[a-z]?\)/gu)) {
      cites.push({ kind: 'ay', author: m[1], year: +m[2] });
      claim = claim.replace(m[0], m[0].replace(/\s*\(\d{4}[a-z]?\)/, ''));
    }
    if (cites.length) res.push({ sentence, claim: claim.replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim(), cites });
  }
  return res;
}

// Link in-text citations to reference entries; report dangling + unused.
export function linkCitations(claims, refs) {
  const used = new Set();
  const dangling = [];
  for (const c of claims) {
    c.links = [];
    for (const ct of c.cites) {
      let ref = null, note = null;
      if (ct.kind === 'num') {
        if (ct.paren && !refs.some(r => r.numbered)) continue; // "(2)" in prose, not a Vancouver citation
        ref = refs.find(r => r.num === ct.n);
      } else if (ct.kind === 'a') {
        ref = refs.find(r => r.firstAuthor && norm(r.firstAuthor) === norm(ct.author)) || null;
        if (!ref && !ct.page) continue; // "(NASA)" without a page number is not a citation
      } else {
        const same = refs.filter(r => r.firstAuthor && norm(r.firstAuthor) === norm(ct.author));
        ref = same.find(r => r.year === ct.year) || null;
        if (!ref && same.length) { ref = same[0]; note = `In-text year ${ct.year} ≠ reference year ${same[0].year}`; }
      }
      if (ref) { used.add(ref.id); c.links.push({ ref: ref.id, note }); }
      else dangling.push({ sentence: c.sentence, cite: ct.kind === 'num' ? `[${ct.n}]` : ct.kind === 'a' ? ct.author : `${ct.author} ${ct.year}` });
    }
  }
  const unused = refs.filter(r => !used.has(r.id)).map(r => r.id);
  return { dangling, unused };
}

// ---- lookups ---------------------------------------------------------------
const OA = 'https://api.openalex.org/works';
const OA_SEL = 'id,doi,title,publication_year,authorships,abstract_inverted_index,type,primary_location,cited_by_count,is_retracted';
const CR = 'https://api.crossref.org/works';

export function invertedToText(inv) {
  if (!inv) return null;
  const words = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
  return words.filter(Boolean).join(' ');
}
function family(name) {
  const parts = (name || '').trim().split(/\s+/);
  return parts.length ? parts[parts.length - 1] : '';
}
// Retracted papers keep their record, often with "RETRACTED: " glued to the title.
const RETRACTED = /^\s*(retracted( article)?)\s*[:.\-–]\s*/i;
function fromOpenAlex(w) {
  return {
    source: 'OpenAlex', title: (w.title || '').replace(RETRACTED, ''), retracted: !!w.is_retracted || RETRACTED.test(w.title || ''), year: w.publication_year || null,
    authors: (w.authorships || []).map(a => a.author?.display_name || '').filter(Boolean),
    doi: cleanDoi(w.doi), venue: w.primary_location?.source?.display_name || null,
    type: w.type || null, abstract: invertedToText(w.abstract_inverted_index),
    url: w.doi || w.id, cited: w.cited_by_count ?? null,
  };
}
function fromCrossref(i) {
  const y = i.issued?.['date-parts']?.[0]?.[0] || i['published-print']?.['date-parts']?.[0]?.[0] || null;
  return {
    // Crossref keeps subtitles apart: "On the Dangers of Stochastic Parrots" + "Can Language Models Be Too Big?"
    source: 'Crossref', title: [(i.title || [''])[0], (i.subtitle || [])[0]].filter(Boolean).join(': ').replace(RETRACTED, ''), year: y,
    retracted: (i['updated-by'] || []).some(u => /retraction/i.test(u.type || '')) || RETRACTED.test((i.title || [''])[0]),
    authors: (i.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name || '').filter(Boolean),
    doi: cleanDoi(i.DOI), venue: (i['container-title'] || [])[0] || null, type: i.type || null,
    abstract: i.abstract ? i.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : null,
    url: i.DOI ? 'https://doi.org/' + i.DOI : null, cited: i['is-referenced-by-count'] ?? null,
    volume: i.volume || null, issue: i.issue || null, pages: i.page ? i.page.replace('-', '–') : null,
  };
}

async function safe(fetchJson, url) {
  try { return await fetchJson(url); } catch (e) { return { __error: String(e && e.message || e) }; }
}

export function authorMatches(surname, authors) {
  if (!surname || !authors?.length) return { first: false, any: false };
  const s = norm(surname);
  const fam = authors.map(a => norm(family(a)));
  const all = authors.map(a => norm(a).split(' '));
  return { first: fam[0] === s || all[0].includes(s), any: fam.includes(s) || all.some(t => t.includes(s)) };
}

const hasWords = (text, words) => ` ${norm(text || '')} `.includes(` ${norm(words)} `);
// Main title = text before ": " (subtitles are often dropped in one record and kept in the other).
const mainTitle = t => { const m = (t || '').split(/:\s/)[0]; return m !== t && tokens(m).length >= 3 ? m : null; };
export function scoreCandidate(ref, c) {
  const cm = mainTitle(c.title), rm = mainTitle(ref.title);
  const tSim = Math.max(refTitleSim(ref, c.title), cm ? refTitleSim(ref, cm) : 0, rm ? titleSim(rm, c.title) : 0);
  const am = authorMatches(ref.firstAuthor, c.authors);
  // A preprint (SSRN, arXiv…) often appears years before the published version that gets cited.
  const preprint = c.type === 'posted-content' || c.type === 'preprint' || /\b(ssrn|arxiv|biorxiv|medrxiv|research square)\b/i.test(`${c.venue || ''} ${c.doi || ''}`);
  const yOk = ref.year && c.year ? Math.abs(ref.year - c.year) <= 1 || (preprint && ref.year > c.year && ref.year - c.year <= 4) : null;
  // Notices (corrigenda, errata, replies) and reviews share the title of the work they discuss.
  const NOTICE = /^(corrigendum|erratum|correction|retraction|notice of retraction|reply|response|comment|book review|review of|faculty opinions recommendation)\b/i;
  const notice = (NOTICE.test(c.title || '') || /^(peer|book)-review$/.test(c.type || '')) && !NOTICE.test(ref.title || '') && !/^review/i.test(ref.title || '') ||
    // Book reviews are often titled "Kahneman, D., Thinking, fast and slow" (and written by someone else).
    (!!ref.firstAuthor && !am.any && hasWords(c.title, ref.firstAuthor) && !hasWords(ref.title, ref.firstAuthor));
  const fame = Math.log10(1 + (c.cited || 0)) / 100; // tiny tie-break toward the canonical record
  return { tSim, am, yOk, notice, score: tSim * 0.7 + (am.first ? 0.15 : am.any ? 0.07 : 0) + (yOk ? 0.15 : 0) + fame - (notice ? 0.4 : 0) };
}

// fetchJson(url) -> parsed JSON, throws on network error, returns {__status:404} for 404s.
export async function checkReference(ref, fetchJson) {
  if (ref.web) return { verdict: 'web', label: 'Web source', why: 'Web pages and grey literature are not in scholarly indexes, so Receipts does not judge them.' };
  const cands = [];
  let doiStatus = null, oaDown = false;
  if (ref.doi) {
    const oa = await safe(fetchJson, `${OA}/https://doi.org/${encodeURIComponent(ref.doi)}?select=${OA_SEL}`);
    if (oa && oa.title) { cands.push({ ...fromOpenAlex(oa), via: 'doi' }); doiStatus = 'ok'; }
    else {
      const cr = await safe(fetchJson, `${CR}/${encodeURIComponent(ref.doi)}`);
      if (cr && cr.message) { cands.push({ ...fromCrossref(cr.message), via: 'doi' }); doiStatus = 'ok'; }
      else if (cr && (cr.__status === 404 || (oa && oa.__status === 404))) doiStatus = 'missing';
      else if (cr?.__error || oa?.__error) doiStatus = 'error';
      else doiStatus = 'missing';
    }
  }
  const doiCand = cands[0];
  const doiGood = doiCand && refTitleSim(ref, doiCand.title) >= 0.75;
  if (!doiGood) {
    // Only title, first author and year go out; the rest of the entry and your text stay in the tab.
    const q = (ref.titleShort || ref.title || '').replace(/[,:;|()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!q) return { verdict: 'error', label: 'No title found', why: 'Receipts could not find a title in this entry, so it did not search for it.' };
    const [oa, cr] = await Promise.all([
      safe(fetchJson, `${OA}?filter=title.search:${encodeURIComponent(q)}&per-page=5&sort=cited_by_count:desc&select=${OA_SEL}`),
      safe(fetchJson, `${CR}?query.bibliographic=${encodeURIComponent([q, ref.firstAuthor, ref.year].filter(Boolean).join(' '))}&rows=5`),
    ]);
    if (oa?.results) cands.push(...oa.results.map(fromOpenAlex));
    else oaDown = true;
    if (cr?.message?.items) cands.push(...cr.message.items.map(fromCrossref));
    if (!cands.length && cr?.__error) return { verdict: 'error', label: 'Lookup failed', why: 'Could not reach OpenAlex/Crossref. Check your connection and retry.' };
  }
  const scored = cands.map(c => ({ c, ...scoreCandidate(ref, c) })).sort((a, b) => b.score - a.score);
  // A notice or review is never "the paper"; it can only be listed as a nearby title.
  const best = scored.find(s => !s.notice);
  const result = { candidates: scored.slice(0, 3).map(s => ({ ...s.c, tSim: +s.tSim.toFixed(2) })), match: best ? best.c : null };
  if (best && !best.c.abstract && best.c.doi && best.c.source === 'Crossref') {
    const oa = await safe(fetchJson, `${OA}/https://doi.org/${encodeURIComponent(best.c.doi)}?select=abstract_inverted_index`);
    if (oa?.abstract_inverted_index) best.c.abstract = invertedToText(oa.abstract_inverted_index);
  }

  // A "corrected citation" needs volume, issue and pages; OpenAlex search results lack them.
  const fill = async () => {
    if (!best?.c.doi || best.c.volume) return;
    const m = (await safe(fetchJson, `${CR}/${encodeURIComponent(best.c.doi)}`))?.message;
    if (m) Object.assign(best.c, { volume: m.volume || null, issue: m.issue || null, pages: m.page ? m.page.replace('-', '–') : null, venue: best.c.venue || (m['container-title'] || [])[0] || null });
  };

  // A bad DOI with a real title found elsewhere still goes through the author and year checks below,
  // so a wrong DOI on a namesake ("Deep learning", Nature) never offers someone else's paper as the fix.
  let doiIssue = null, doiLabel = null;
  if (ref.doi && doiStatus === 'missing') {
    if (!best || best.tSim < 0.85) return { ...result, verdict: 'notfound', label: 'DOI does not exist', issues: [`The DOI ${ref.doi} is not registered, and no paper with this title was found.`] };
    doiIssue = `The DOI ${ref.doi} does not resolve, but a paper with this title exists${best.c.doi ? ' (DOI ' + best.c.doi + ')' : ''}.`; doiLabel = 'Broken DOI';
  }
  if (ref.doi && doiCand && !doiGood) {
    const issue = `The DOI ${ref.doi} belongs to a different work: “${doiCand.title}”.`;
    if (!best || best.c === doiCand || best.tSim < 0.85) return { ...result, match: doiCand, verdict: 'notfound', label: 'DOI points elsewhere', issues: [issue + ' No paper with the cited title was found.'] };
    doiIssue = issue; doiLabel = 'Wrong DOI';
  }
  if (!best || best.tSim < 0.6) return oaDown
    ? { ...result, verdict: 'notfound', label: 'Not in Crossref', issues: ['OpenAlex could not be searched just now, and Crossref has no work with this title. Conference papers, preprints and books are often only in OpenAlex, so retry later (or add a free OpenAlex key) before treating this as fabricated.'] }
    : { ...result, verdict: 'notfound', label: 'No matching record', issues: ['No indexed work matches this title. It may be fabricated — or a book, chapter, thesis or very new paper that OpenAlex and Crossref do not index yet.'] };
  // OpenAlex dates a paper by its first online appearance; its print issue can come a year or two later
  // (Santamouris, Solar Energy 103: online 2012, issue 2014). Accept the year of the print issue too.
  if (best.yOk === false && best.c.doi && ref.year) {
    const m = (await safe(fetchJson, `${CR}/${encodeURIComponent(best.c.doi)}`))?.message;
    const printYear = (m?.['published-print'] || m?.issued)?.['date-parts']?.[0]?.[0];
    if (printYear && Math.abs(ref.year - printYear) <= 1) best.yOk = true;
  }
  // A DOI that resolves to this title (≥ 75%) with the right first author and year is the paper,
  // even if the index has a typo in the title ("The energetic basic of the urban heat island").
  const viaDoi = best.c.via === 'doi' && best.am.first && best.yOk;
  if (best.tSim < 0.85 && !viaDoi) return { ...result, verdict: 'partial', label: 'Close, not exact', issues: [`Closest real title: “${best.c.title}” (${Math.round(best.tSim * 100)}% word overlap).`] };
  const authorsList = `${best.c.authors.slice(0, 3).join(', ')}${best.c.authors.length > 3 ? ', …' : ''}`;
  // Same title, none of the cited authors and a different year: as likely a namesake, review or reprint
  // as a mis-cited paper. Say so, and offer no "corrected" citation.
  if (ref.firstAuthor && best.c.authors.length && !best.am.any && best.yOk === false) return { ...result, verdict: 'otherwork', label: 'Same title, different work?',
    issues: [...(doiIssue ? [doiIssue] : []), `The closest record with this title is by ${authorsList} (${best.c.year}), not ${ref.firstAuthor} (${ref.year}). Either your entry has the wrong authors and year, or that record is a different work with the same title (a review, reprint or namesake), and the work you cited is not indexed. Check before changing your citation.`] };
  const issues = [];
  if (ref.firstAuthor && !best.am.first && best.c.authors.length) issues.push(best.am.any
    ? `${ref.firstAuthor} is an author, but not the first author (first author: ${best.c.authors[0]}).`
    : `No author named ${ref.firstAuthor} on this paper (authors: ${authorsList}).`);
  if (best.yOk === false) issues.push(`Year cited as ${ref.year}, but the record found is from ${best.c.year}${best.am.first ? ' (if it is a reprint or later edition, your year may be right)' : ''}.`);
  const retracted = best.c.retracted ? `This paper has been retracted. Do not cite it as evidence, except when writing about the retraction.` : null;
  if (doiIssue) issues.unshift(doiIssue);
  if (issues.length) { await fill(); return { ...result, verdict: retracted ? 'retracted' : 'mismatch', label: retracted ? 'Retracted' : doiLabel || 'Real title, wrong details', issues: retracted ? [retracted, ...issues] : issues }; }
  if (retracted) return { ...result, verdict: 'retracted', label: 'Retracted', issues: [retracted] };
  return { ...result, verdict: 'verified', label: 'Verified', issues: [] };
}

// Combine NLI scores over abstract passages into a claim verdict.
// Cut-offs chosen on the SciFact train split by eval/choose_cutoffs.mjs (rule written there before
// looking: best macro-F1 among settings whose "says otherwise" precision on train is at least 70%).
// A false "says otherwise" is the costly error, so it needs a confident contradiction from a passage
// on the claim's topic, clearly stronger than any support.
export const CLAIM = { entail: 0.3, contra: 0.95, margin: 0.9, sim: 0.55 };
// A sentence reporting what others think ("Many researchers have suggested that…", "Prior studies
// focused on…") is background, not the paper's finding, so it can neither back nor contradict a claim.
export const BACKGROUND = /\b(?:many|several|some|most|previous|prior|earlier|past) (?:researchers|studies|authors|scholars|investigators|work|research|reports)\b|\b(?:has|have) been (?:suggested|proposed|argued|hypothesi[sz]ed|claimed|assumed|thought|believed)\b|\bit (?:is|was|has been) (?:widely |commonly |often |generally )?(?:believed|thought|assumed|argued|claimed|suggested|hypothesi[sz]ed)\b|\b(?:is|are) (?:widely|commonly|often|generally) (?:believed|thought|assumed)\b/i;
export function claimVerdict(scores, P = CLAIM) {
  // scores: [{entail, contra, sentence, sim, bg}] (bg: the passage contains a background sentence)
  if (!scores.length) return { verdict: 'noabstract', label: 'No abstract to check' };
  const own = scores.filter(s => !s.bg);
  const top = (k, xs) => xs.reduce((a, b) => (b[k] > a[k] ? b : a), { [k]: 0, sentence: '' });
  // Only passages on the claim's topic can outweigh a support or be shown as a possible disagreement:
  // an off-topic sentence ("We used Adam with β1 = 0.9") contradicting the claim means nothing.
  const e = top('entail', own), c = top('contra', own.filter(s => (s.sim ?? 1) >= P.sim));
  if (e.entail >= P.entail && e.entail >= c.contra) return { verdict: 'supported', label: 'Supported by abstract', evidence: e.sentence, p: e.entail };
  const strong = own.filter(s => s.contra >= P.contra && (s.sim ?? 1) >= P.sim);
  if (strong.length) {
    const ev = strong.reduce((a, b) => (b.contra > a.contra ? b : a));
    // The strongest contradiction decides and is shown. If a passage closer to the claim's topic also leans
    // against it, it is shown too: it is often the one a reader expects (the result itself, not a side finding).
    const near = own.filter(s => s.contra >= 0.5 && (s.sim ?? 1) >= P.sim).reduce((a, b) => ((b.sim ?? 1) > (a.sim ?? 1) ? b : a), ev);
    const also = near.sentence !== ev.sentence && !ev.sentence.includes(near.sentence) ? { sentence: near.sentence, contra: near.contra } : undefined;
    if (ev.contra - e.entail >= P.margin) return { verdict: 'contradicted', label: 'Abstract says otherwise', evidence: ev.sentence, p: ev.contra, also };
  }
  // Weaker contradictions are wrong too often to accuse; point at the passage instead.
  if (c.contra >= 0.5) return { verdict: 'unclear', label: 'May disagree — read the passage', evidence: c.sentence, p: c.contra, maybe: true };
  return { verdict: 'unclear', label: 'Not stated in abstract', evidence: e.sentence || top('sim', scores).sentence, p: e.entail };
}

export function splitAbstract(abs) {
  return splitSentences(abs || '').filter(s => tokens(s).length >= 4).slice(0, 25);
}

// Small NLI models misread numbers ("55% of A but 18% of B" → "contradicts 55% of A").
// If every number in the claim appears together in one abstract sentence, never accuse:
// downgrade "contradicted" (or "may disagree") to "unclear" and point the reader at that sentence.
export function numbersIn(s) {
  return [...new Set((s.match(/(?<![A-Za-z\d.-])\d+(?:\.\d+)?/g) || []).filter(n => !/^(1[89]|20)\d{2}$/.test(n)))];
}
export function numberGuard(claim, v, sentences) {
  const nums = numbersIn(claim);
  if ((v.verdict !== 'contradicted' && !v.maybe) || !nums.length) return v;
  const hit = sentences.find(s => nums.every(n => new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(s)));
  return hit ? { verdict: 'unclear', label: 'Numbers match — check wording', evidence: hit, p: v.p, numbersMatch: true } : v;
}
