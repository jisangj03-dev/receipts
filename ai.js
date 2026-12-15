// Claim-vs-abstract checking with two small open models, run locally
// (browser: WebGPU/WASM via transformers.js; Node: onnxruntime) — no API, no upload.
//  1. all-MiniLM-L6-v2 embeddings pick the abstract sentences closest to the claim.
//  2. nli-deberta-v3 (natural language inference) scores whether those sentences
//     entail or contradict the claim.
import { splitAbstract, claimVerdict, numberGuard } from './core.js';

export const MODELS = {
  nli: 'Xenova/nli-deberta-v3-xsmall',
  emb: 'Xenova/all-MiniLM-L6-v2',
};

// Below this cosine similarity the closest abstract sentence is on a different topic.
export const TOPIC_MIN = 0.5;

export async function createAI(T, { nli = MODELS.nli, emb = MODELS.emb, dtype = 'q8', device, progress } = {}) {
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

  // Returns {verdict,label,evidence,p,top:[{sentence,sim,entail,contra}]}
  async function checkClaim(claim, abstract) {
    const sents = splitAbstract(abstract);
    if (!sents.length) return claimVerdict([]);
    const top = (await rank(claim, sents)).slice(0, 3);
    // Single closest sentences, plus the top-2 read together (claims often span two sentences).
    const premises = top.map(t => t.s);
    if (top.length > 1) premises.push(top[0].s + ' ' + top[1].s);
    const sc = await nliScores(premises, claim);
    const scored = premises.map((p, i) => ({ sentence: p, ...sc[i], sim: top[i]?.sim ?? top[0].sim }));
    // If no abstract sentence is even about the claim's topic, NLI scores are noise: don't accuse.
    const v = top[0].sim < TOPIC_MIN ? { verdict: 'unclear', label: 'Not discussed in abstract', evidence: top[0].s, p: 0, offTopic: true } : numberGuard(claim, claimVerdict(scored), sents);
    return { ...v, raw: scored.map(x => ({ entail: x.entail, contra: x.contra, sim: x.sim })), top: scored.slice(0, 3).map(x => ({ sentence: x.sentence, sim: +x.sim.toFixed(2), entail: +x.entail.toFixed(2), contra: +x.contra.toFixed(2) })) };
  }

  return { checkClaim, nliScores };
}
