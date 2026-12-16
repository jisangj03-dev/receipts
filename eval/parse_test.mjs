import assert from 'node:assert';
import { parseReferences, extractCitations, linkCitations } from '../core.js';
const refs = parseReferences(`[1] A. Vaswani, N. Shazeer, et al., "Attention is all you need," in Advances in Neural Information Processing Systems, 2017.
[2] LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436–444. https://doi.org/10.1038/nature14539
[3] Smith J, Lee K. Machine learning for crop yield prediction in Ghana. J Agric Inform. 2019;10(2):1-12.
[4] OECD (2023). Education at a Glance. Retrieved from https://www.oecd.org/education`);
for (const r of refs) console.log(r.num, '|', r.firstAuthor, '|', r.year, '|', r.title, '|', r.doi, '|', r.web);
assert.equal(refs.length, 4);
assert.equal(refs[0].title, 'Attention is all you need');
assert.equal(refs[0].firstAuthor, 'Vaswani');
assert.equal(refs[1].title, 'Deep learning');
assert.equal(refs[1].doi, '10.1038/nature14539');
assert.equal(refs[1].firstAuthor, 'LeCun');
assert.equal(refs[2].title, 'Machine learning for crop yield prediction in Ghana');
assert.equal(refs[3].web, true);
const apa = parseReferences(`Hattie, J., & Timperley, H. (2007). The power of feedback. Review of Educational Research, 77(1), 81–112.
Kim, S. (2021). A made up study of everything. Journal of Imaginary Results, 3, 1-9.`);
assert.equal(apa[0].title, 'The power of feedback'); assert.equal(apa[0].firstAuthor, 'Hattie'); assert.equal(apa[0].year, 2007);
const cl = extractCitations('Transformers rely only on attention [1]. Deep nets learn representations (LeCun et al., 2015; Hattie & Timperley, 2007). Hattie and Timperley (2007) found feedback matters. No cite here. E.g. this is fine [2-3].');
console.log(JSON.stringify(cl.map(c => [c.claim, c.cites])));
assert.equal(cl.length, 4);
assert.deepEqual(cl[3].cites.map(c=>c.n), [2,3]);
assert.equal(cl[1].cites.length, 2);
const all = [...refs, ...apa.map((r,i)=>({...r,id:10+i,num:10+i}))];
const L = linkCitations(cl, all);
console.log(JSON.stringify(L));
console.log('parse ok');

// ---- added 12/16: every pattern the matcher or parser once got wrong ----
import { shortTitle, titleSim, scoreCandidate, claimVerdict, numberGuard, numbersIn } from '../core.js';
// MLA in-text: author + page, no year
const mla = extractCitations('Active learning cuts failure rates (Freeman et al. 8412). Feedback is powerful (Hattie and Timperley 81). See the results (Table 2). The agency agreed (NASA).');
assert.deepEqual(mla.map(c => c.cites.map(x => x.author)), [['Freeman'], ['Hattie'], ['NASA']]);
// "(Table 2)" is skipped; "(NASA)" has no page number, so it is never flagged when no reference matches
const mlaRefs = parseReferences(`Freeman, Scott, et al. "Active Learning Increases Student Performance in Science, Engineering, and Mathematics." PNAS, vol. 111, no. 23, 2014, pp. 8410-15.
Hattie, John, and Helen Timperley. "The Power of Feedback." Review of Educational Research, vol. 77, no. 1, 2007, pp. 81-112.`).map((r, i) => ({ ...r, id: i }));
const mlaLink = linkCitations(mla, mlaRefs);
assert.deepEqual(mlaLink.dangling, []); assert.deepEqual(mlaLink.unused, []);
assert.equal(mlaRefs[0].title, 'Active Learning Increases Student Performance in Science, Engineering, and Mathematics');
// Vancouver in-text: (1), (1-2); "(2)" in prose is ignored when the list is not numbered
const van = extractCitations('Deep nets learn representations (1). Both effects replicate (1-2).');
const vanRefs = parseReferences(`1. LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521(7553):436-44.
2. Hattie J, Timperley H. The power of feedback. Rev Educ Res. 2007;77(1):81-112.`).map((r, i) => ({ ...r, id: i }));
assert.deepEqual(van.map(c => c.cites.map(x => x.n)), [[1], [1, 2]]);
assert.deepEqual(linkCitations(van, vanRefs), { dangling: [], unused: [] });
assert.deepEqual(linkCitations(extractCitations('There are two groups (2).'), apa.map((r, i) => ({ ...r, id: i }))).dangling, []);
// In-text year that disagrees with the reference year
const yr = extractCitations('Feedback matters (Hattie & Timperley, 2009).');
linkCitations(yr, apa.map((r, i) => ({ ...r, id: i })));
assert.match(yr[0].links[0].note, /2009 ≠ reference year 2007/);
// Dangling: cited but not in the list
assert.deepEqual(linkCitations(extractCitations('Tutors double speed (Okafor, 2022).'), apa.map((r, i) => ({ ...r, id: i }))).dangling.map(d => d.cite), ['Okafor 2022']);
// Titles cut at a question mark, HTML tags in index titles
assert.equal(shortTitle('Does feedback help? A meta-analysis of classroom studies'), 'Does feedback help?');
assert.equal(titleSim('Deep learning', '<i>Deep</i> learning'), 1);
// Corrections and errata share the title of the paper they correct: they must lose
const ref = { title: 'Deep learning', firstAuthor: 'LeCun', year: 2015 };
const real = scoreCandidate(ref, { title: 'Deep learning', authors: ['Yann LeCun'], year: 2015, cited: 50000 });
const fix = scoreCandidate(ref, { title: 'Correction: Deep learning', authors: ['Yann LeCun'], year: 2015, cited: 0 });
assert.ok(real.score > fix.score + 0.3);
// Claim verdicts and the numbers guard
assert.equal(claimVerdict([]).verdict, 'noabstract');
assert.equal(claimVerdict([{ entail: 0.9, contra: 0.05, sentence: 'a' }]).verdict, 'supported');
assert.equal(claimVerdict([{ entail: 0.01, contra: 0.98, sentence: 'b', sim: 0.7 }]).verdict, 'contradicted');
assert.equal(claimVerdict([{ entail: 0.1, contra: 0.8, sentence: 'b' }]).label, 'May disagree — read the passage');
assert.equal(claimVerdict([{ entail: 0.01, contra: 0.98, sentence: 'b', sim: 0.4 }]).verdict, 'unclear');
assert.equal(claimVerdict([{ entail: 0.2, contra: 0.3, sentence: 'c' }]).verdict, 'unclear');
assert.deepEqual(numbersIn('In 2023, GPT-4 made 18% errors versus 55%.'), ['18', '55']);
const sents = ['Of the citations, 55% (GPT-3.5) and 18% (GPT-4) were fabricated.'];
assert.equal(numberGuard('GPT-3.5 fabricated 55% of citations.', { verdict: 'contradicted', p: 0.9 }, sents).verdict, 'unclear');
assert.equal(numberGuard('GPT-3.5 fabricated 55% of citations.', { verdict: 'unclear', maybe: true, p: 0.7 }, sents).label, 'Numbers match — check wording');
assert.equal(numberGuard('GPT-3.5 fabricated 70% of citations.', { verdict: 'contradicted', p: 0.9 }, sents).verdict, 'contradicted');
assert.equal(numberGuard('GPT-4 produced no fabricated citations.', { verdict: 'contradicted', p: 0.9 }, sents).verdict, 'contradicted');
console.log('extended ok');
// Subtitles: one record keeps them, the other drops them
assert.ok(scoreCandidate({ title: 'On the Dangers of Stochastic Parrots' }, { title: 'On the Dangers of Stochastic Parrots: Can Language Models Be Too Big?', authors: [] }).tSim === 1);
assert.ok(scoreCandidate({ title: 'On the Dangers of Stochastic Parrots: Can Language Models Be Too Big?' }, { title: 'On the Dangers of Stochastic Parrots', authors: [] }).tSim === 1);
console.log('subtitle ok');
// Harvard (UK) single-quoted titles, including an apostrophe inside the title
const hv = parseReferences(`Hattie, J. and Timperley, H. (2007) 'The power of feedback', Review of Educational Research, 77(1), pp. 81-112.
Mueller, P.A. and Oppenheimer, D.M. (2014) 'The pen is mightier than the keyboard: advantages of longhand over laptop note taking', Psychological Science, 25(6), pp. 1159-1168.
Smith, A. (2019) 'Children's reading at home', Literacy, 53(2), pp. 1-9.`);
assert.deepEqual(hv.map(r => r.title), ['The power of feedback', 'The pen is mightier than the keyboard: advantages of longhand over laptop note taking', "Children's reading at home"]);
// Entries wrapped across lines (copied from a PDF)
const wrapped = parseReferences(`Hattie, J., & Timperley, H. (2007). The power of feedback.
Review of Educational Research, 77(1), 81–112.
LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature,
521(7553), 436–444.`);
assert.equal(wrapped.length, 2); assert.equal(wrapped[1].title, 'Deep learning');
// "(2)" in prose is not a citation when the reference list is not numbered
assert.deepEqual(linkCitations(extractCitations('There are two groups (2).'), apa.map((r, i) => ({ ...r, id: i }))), { dangling: [], unused: [0, 1] });
console.log('harvard/wrap ok');

// ---- checkReference with saved-style responses (offline) ----
import { checkReference, splitSentences } from '../core.js';
const cr = items => ({ message: { items } });
const item = (title, family, year, extra = {}) => ({ title: [title], author: [{ given: 'A.', family }], issued: { 'date-parts': [[year]] }, DOI: '10.1/' + family, ...extra });
const fake = (oa, crossref) => async url => url.includes('api.openalex.org/works?') ? (oa instanceof Error ? (() => { throw oa; })() : oa) : crossref;
const one = raw => parseReferences(raw)[0];
// Same title, none of the cited authors, other year: a namesake, not a correction
let r = await checkReference(one('Brown, T. (2020). Language models are few-shot learners. NeurIPS.'), fake({ results: [] }, cr([item('Language Models are Few-Shot Learners', 'Malakar', 2026)])));
assert.equal(r.verdict, 'otherwork');
// Real title, wrong year, right author: still a correction
r = await checkReference(one('Hochreiter, S. (1995). Long short-term memory. Neural Computation.'), fake({ results: [] }, cr([item('Long Short-Term Memory', 'Hochreiter', 1997)])));
assert.equal(r.verdict, 'mismatch');
// Retracted paper (Crossref "updated-by" retraction, "RETRACTED:" title prefix)
r = await checkReference(one('Wakefield, A. (1998). Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children. The Lancet.'),
  fake({ results: [] }, cr([item('RETRACTED: Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children', 'Wakefield', 1998, { 'updated-by': [{ type: 'retraction' }] })])));
assert.equal(r.verdict, 'retracted');
// A book review is never taken as the book
r = await checkReference(one('Kahneman, D. (2011). Thinking, fast and slow. Farrar, Straus and Giroux.'), fake({ results: [] }, cr([item('Kahneman, D., Thinking, Fast and Slow', 'Galli', 2012)])));
assert.equal(r.verdict, 'notfound');
// OpenAlex unreachable and nothing in Crossref: say so, don't call it fabricated
r = await checkReference(one('Kingma, D. (2015). Adam: A method for stochastic optimization. ICLR.'), fake(new Error('HTTP 429'), cr([])));
assert.equal(r.label, 'Not in Crossref');
// Network down everywhere: a failed lookup, never a verdict
r = await checkReference(one('Smith, J. (2020). A study of things that matter. Journal.'), async () => { throw new Error('offline'); });
assert.equal(r.verdict, 'error');
// A sentence that starts in lower case after a citation is still a new sentence
assert.equal(splitSentences('Fast thinking misleads (Kahneman, 2011). t-SNE maps high-dimensional data (van der Maaten & Hinton, 2008).').length, 2);
// An article whose subtitle names its own author is not a review of it
r = await checkReference(one('Corry, P. (2004). A twin track approach. Nursing Standard.'), fake({ results: [] }, cr([item('A twin track approach: Health professionals must work together. Paul Corry reports', 'Corry', 2004), item('A Twin-Track Approach to Building Desmosomes', 'Nekrasova', 2012)])));
assert.equal(r.verdict, 'verified');
console.log('checkReference ok');
// A wrong DOI still goes through the author and year checks (no "fix" pointing at a namesake)
{
  const doiFetch = (doiItem, found) => async url => url.includes('openalex.org/works/https') ? { __status: 404 }
    : url.includes('openalex.org/works?') ? { results: [] } : url.includes('query.bibliographic') ? cr(found) : { message: doiItem };
  const elsewhere = item('Massage-based bedtime routine: impact on sleep, mood and development', 'Field', 2017);
  r = await checkReference(one('Smith, J. (2019). Deep learning. Nature, 521, 436-444. https://doi.org/10.1016/j.sleep.2017.09.010'), doiFetch(elsewhere, [item('Deep learning', 'LeCun', 2015)]));
  assert.equal(r.verdict, 'otherwork'); assert.ok(r.issues[0].startsWith('The DOI 10.1016/j.sleep.2017.09.010 belongs to a different work'));
  r = await checkReference(one('LeCun, Y. (2015). Deep learning. Nature. https://doi.org/10.1016/j.sleep.2017.09.010'), doiFetch(elsewhere, [item('Deep learning', 'LeCun', 2015)]));
  assert.equal(r.verdict, 'mismatch'); assert.equal(r.label, 'Wrong DOI');
  r = await checkReference(one('Smith, J. (2015). Deep learning. Nature. https://doi.org/10.1016/j.sleep.2017.09.010'), doiFetch(elsewhere, [item('Deep learning', 'LeCun', 2015)]));
  assert.equal(r.verdict, 'mismatch'); assert.ok(r.issues.some(i => i.startsWith('No author named Smith')));
  console.log('wrong doi ok');
}

// BibTeX and RIS are read too
{
  const b = parseReferences(String.raw`@article{k, title={Test-enhanced learning}, author={Roediger, Henry L. and Karpicke, Jeffrey D.}, journal={Psychological Science}, year={2006}, doi={10.1111/j.1467-9280.2006.01693.x}}
@book{m, title={{\"U}ber {N}etze}, author={M{\"u}ller, J{\"o}rg}, year=2020}`);
  assert.equal(b.length, 2); assert.equal(b[0].firstAuthor, 'Roediger'); assert.equal(b[0].year, 2006); assert.equal(b[0].doi, '10.1111/j.1467-9280.2006.01693.x');
  assert.equal(b[1].firstAuthor, 'Müller'); assert.equal(b[1].title, 'Über Netze');
  const r2 = parseReferences('TY  - JOUR\nAU  - Hattie, John\nAU  - Timperley, Helen\nTI  - The power of feedback\nPY  - 2007\nJO  - Review of Educational Research\nER  - \n');
  assert.equal(r2.length, 1); assert.equal(r2[0].firstAuthor, 'Hattie'); assert.equal(r2[0].title, 'The power of feedback'); assert.equal(r2[0].year, 2007);
  console.log('bibtex/ris ok');
}
{ // A background sentence ("Many researchers have suggested…") never backs a claim; the paper's own finding can.
  const { claimVerdict, BACKGROUND } = await import('../core.js');
  const bg = 'Many researchers have suggested that laptop note taking is less effective than longhand note taking.';
  const own = 'In three studies, we found that students who took notes on laptops performed worse on conceptual questions.';
  assert.ok(BACKGROUND.test(bg) && !BACKGROUND.test(own) && !BACKGROUND.test('The present research suggests that laptops may impair learning.'));
  const s = (sentence, entail) => ({ sentence, entail, contra: 0, sim: 0.8, bg: BACKGROUND.test(sentence) });
  assert.equal(claimVerdict([s(bg, 0.97), s(own, 0.1)]).verdict, 'unclear');
  assert.equal(claimVerdict([s(bg, 0.97), s(own, 0.6)]).evidence, own);
  console.log('background ok');
}
