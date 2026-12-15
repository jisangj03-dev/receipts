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
