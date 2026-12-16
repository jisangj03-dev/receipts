// Claim-vs-abstract checking with two small open models, run locally
// (browser: WebAssembly via transformers.js; Node: onnxruntime) — no API, no upload.
//  1. all-MiniLM-L6-v2 embeddings measure how close each abstract sentence is to the claim's topic.
//  2. nli-deberta-v3 (natural language inference) scores whether each sentence
//     entails or contradicts the claim.
import { splitAbstract, claimVerdict, numberGuard, BACKGROUND } from './core.js';

export const MODELS = {
  nli: 'Xenova/nli-deberta-v3-xsmall',
  emb: 'Xenova/all-MiniLM-L6-v2',
};

// Below this cosine similarity the closest abstract sentence is on a different topic.
export const TOPIC_MIN = 0.5;

// How many of the abstract sentences closest to the claim the NLI model reads (chosen on SciFact train).
export const TOP_K = 3;

export async function createAI(T, { nli = MODELS.nli, emb = MODELS.emb, dtype = 'q8', device, progress, topK = TOP_K } = {}) {
  const opt = { dtype, progress_callback: progress, ...(device ? { device } : {}) };
  const [tok, model, embed] = await Promise.all([
    T.AutoTokenizer.from_pretrained(nli, { progress_callback: progress }),
    T.AutoModelForSequenceClassification.from_pretrained(nli, opt),
    T.pipeline('feature-extraction', emb, opt),
  ]);
  const labels = Object.fromEntries(Object.entries(model.config.id2label).map(([i, l]) => [l.toLowerCase(), +i]));

  async function nliScores(premises, hypothesis) {
    const inputs = tok(premises, { text_pair: premises.map(() => hypothesis), padding: true, truncation: true });
    const { logits } = await model(inputs);
    return logits.tolist().map(row => {
      const m = Math.max(...row), ex = row.map(x => Math.exp(x - m)), s = ex.reduce((a, b) => a + b, 0);
      return { entail: ex[labels.entailment] / s, contra: ex[labels.contradiction] / s, neutral: ex[labels.neutral] / s };
    });
  }

  async function rank(claim, sents) {
    const out = await embed([claim, ...sents], { pooling: 'mean', normalize: true });
    const v = out.tolist();
    return sents.map((s, i) => ({ s, sim: v[0].reduce((a, x, k) => a + x * v[i + 1][k], 0) })).sort((a, b) => b.sim - a.sim);
  }

  // Returns {verdict,label,evidence,p,raw,top}. The NLI model reads the topK sentences closest to the
  // claim, plus the two closest read together, since a claim often spans two sentences.
  async function checkClaim(claim, abstract, P) {
    const sents = splitAbstract(abstract);
    if (!sents.length) return claimVerdict([]);
    const ranked = await rank(claim, sents);
    const premises = ranked.slice(0, topK).map(t => ({ s: t.s, sim: t.sim }));
    if (ranked.length > 1) premises.push({ s: ranked[0].s + ' ' + ranked[1].s, sim: ranked[0].sim });
    const sc = await nliScores(premises.map(p => p.s), claim);
    const scored = premises.map((p, i) => ({ sentence: p.s, sim: p.sim, bg: BACKGROUND.test(p.s), ...sc[i] }));
    const numHit = numberGuard(claim, { verdict: 'contradicted' }, sents).numbersMatch || false;
    // If no abstract sentence is even about the claim's topic, NLI scores are noise: don't accuse.
    const v = ranked[0].sim < TOPIC_MIN ? { verdict: 'unclear', label: 'Not discussed in abstract', evidence: ranked[0].s, p: 0, offTopic: true } : numberGuard(claim, claimVerdict(scored, P), sents);
    const others = [...scored].sort((a, b) => Math.max(b.entail, b.contra) - Math.max(a.entail, a.contra));
    return { ...v, numHit, raw: scored.map(x => ({ entail: x.entail, contra: x.contra, sim: x.sim, bg: x.bg })), top: others.map(x => ({ sentence: x.sentence, sim: +x.sim.toFixed(2), entail: +x.entail.toFixed(2), contra: +x.contra.toFixed(2), bg: x.bg })) };
  }

  return { checkClaim, nliScores };
}
