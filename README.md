# Receipts — does your citation actually say that?

**Live:** https://jisangj03-dev.github.io/receipts/

Paste a paragraph and its reference list. Receipts checks three things for every citation:

1. **Does the source exist?** It looks each reference up in OpenAlex (250M+ works) and Crossref.
2. **Are the details right?** First author, year and DOI are compared with the real record.
3. **Does the paper back the sentence?** An on-device AI model reads the paper's abstract and says whether it supports the sentence that cites it, contradicts it, or doesn't discuss it — and shows the abstract sentence it based that on.

Everything runs in your browser. There is no server, no account and no API key. Your text never leaves the tab; only reference titles and DOIs are sent to the two public indexes.

## Why

AI writing tools invent references that look perfect. Walters & Wilder (2023, *Scientific Reports*) found that 55% of GPT‑3.5's citations and 18% of GPT‑4's were fabricated. The harder case is the **chimera**: a real paper title with the wrong authors or year, or a real paper cited for something it never says. A link checker can't catch that, and checking every reference by hand takes a student or a teaching assistant an evening per essay.

Receipts is for:
- **students** checking their own draft before they submit it (and before an integrity process does);
- **teaching assistants and reviewers** who need to know which 3 of 40 references deserve a closer look.

## What it catches

| Problem | How Receipts shows it |
|---|---|
| Invented paper | **No record** — nearest real titles are listed so you can see it isn't a typo |
| Real title, wrong first author or year (chimera) | **Wrong details** + the real record + one-click corrected APA citation |
| DOI typo / DOI of another paper | **Broken DOI** / **Wrong DOI** with the right DOI |
| Paper cited for a claim it doesn't make | **Abstract says otherwise** or **Not stated in abstract**, with the evidence sentence |
| In-text citation with no reference, reference never cited, year mismatch between text and list | Integrity notes above the results |

Try the built-in sample: it contains a real paper cited for the opposite of its finding, a fabricated study, a chimera (*Deep learning* in *Nature* credited to "Hinton, 2012"; it is LeCun, Bengio & Hinton, 2015), a DOI with one wrong digit, a dangling citation and an unused reference.

## How the AI works

| Step | What runs | Where |
|---|---|---|
| Parse | Rule-based parser for APA, MLA, IEEE, Harvard, Vancouver; extracts numeric `[1–3]`, parenthetical `(A, 2020; B & C, 2019)` and narrative `Smith et al. (2020)` citations | browser |
| Find | OpenAlex DOI lookup → title search; Crossref bibliographic search as a second source | public APIs |
| Match | Candidates scored on title word overlap (0.7), first author (0.15), year ±1 (0.15); corrigendum/erratum notices penalised | browser |
| Retrieve evidence | `all-MiniLM-L6-v2` sentence embeddings pick the 3 abstract sentences closest to the claim | browser (Web Worker) |
| Judge | `nli-deberta-v3-xsmall` natural-language inference: entailment / contradiction / neutral for each evidence sentence and the top two read together | browser (Web Worker) |
| Guard rails | If no abstract sentence is on the claim's topic (similarity < 0.5), say "Not discussed" instead of guessing. If every number in the claim appears together in one abstract sentence, never say "contradicted" (small NLI models misread "55% of A but 18% of B") | browser |

The models (≈120 MB, quantised ONNX) download once from the Hugging Face hub via [Transformers.js](https://github.com/huggingface/transformers.js) and are then cached. The first check takes 20–40 s on a laptop; later ones take about 1 s per claim.

## Evaluation

All datasets, scripts and raw results are in [`eval/`](eval/). Numbers below are from the frozen sets in the repo.

| Test | Set | Result |
|---|---|---|
| Reference verdicts, hand-built | 20 real papers, 10 chimeras, 10 invented, 3 wrong DOIs | **43/43** correct |
| Reference verdicts, held-out | 24 random Crossref journal articles formatted APA without DOI + 12 chimeras made from them | **35/36** (23/24 real verified — the miss is a Crossref record whose title is glued to a word; 12/12 chimeras flagged) |
| Claim judgements | 18 claims over 5 papers (8 supported, 6 contradicted, 4 not in abstract) | **17/18** (the miss: "a majority … were fabricated" vs "55%" — arithmetic) |

The held-out set was drawn after the matcher was written and was not used to tune it. The claim set is small; treat 17/18 as "works on clear cases", not as a general accuracy figure.

Reproduce:

```bash
npm install
node eval/parse_test.mjs        # parser unit checks
node eval/run_refs.mjs          # 43 hand-built references (live APIs, results cached in eval/cache.json)
node eval/run_heldout.mjs       # 36 held-out references
node eval/run_claims.mjs        # 18 claims, downloads the NLI model on first run
```

## Limits — read before acting on a result

- **Abstracts, not full texts.** "Not stated in abstract" means the abstract doesn't say it. The paper body might. Open the paper.
- **Coverage.** Books, chapters, theses, very new papers and non-English sources may be missing from the indexes. "No record" is a prompt to check, not proof of fabrication.
- **Abstract availability.** Some publishers don't share abstracts with OpenAlex/Crossref; then Receipts checks the reference but not the claim.
- **Numbers.** The small model is weak with arithmetic. The numbers guard prevents false accusations but does not make it understand percentages.
- **Web sources** (reports, sites, grey literature) are listed but not judged.
- **Not an AI-writing detector.** Receipts never guesses who or what wrote a text. A flagged reference is a reason to look, never evidence of misconduct on its own.
- **Rate limits.** OpenAlex allows about 100 title searches per IP per day without a key; the built-in sample uses bundled responses so it costs nothing.

## Run locally

It is a static site — no build step.

```bash
git clone https://github.com/jisangj03-dev/receipts
cd receipts
python -m http.server 8000      # any static server; module workers need http://, not file://
# open http://localhost:8000
```

Files: `index.html`, `styles.css`, `app.js` (UI), `core.js` (parsing, lookups, matching — pure functions, also used by the Node evals), `ai.js` (model loading and claim checking), `worker.js` (runs `ai.js` off the main thread), `sample.js` + `sample-cache.json` (demo). `eval/make_sample_cache.mjs` regenerates the demo cache.

## External dependencies

- [OpenAlex API](https://openalex.org) (data CC0) and [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) — free, no key.
- [Transformers.js 4.3.2](https://github.com/huggingface/transformers.js) from jsDelivr.
- Models: [`Xenova/nli-deberta-v3-xsmall`](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) (from `cross-encoder/nli-deberta-v3-xsmall`, Apache-2.0) and [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2) (Apache-2.0).
- Fonts: Cabinet Grotesk and Satoshi from Fontshare.

## Licence

MIT — see [LICENSE](LICENSE).
