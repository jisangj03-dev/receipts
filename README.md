# Receipts — does your citation actually say that?

**Live:** https://jisangj03-dev.github.io/receipts/ · [![test](https://github.com/jisangj03-dev/receipts/actions/workflows/test.yml/badge.svg)](https://github.com/jisangj03-dev/receipts/actions/workflows/test.yml)

Paste a paragraph and its reference list. Receipts checks three things for every citation:

1. **Does the source exist?** It looks each reference up in OpenAlex (250M+ works) and Crossref.
2. **Are the details right?** First author, year and DOI are compared with the real record.
3. **Does the paper back the sentence?** An on-device AI model reads the paper's abstract and says whether it supports the sentence that cites it, seems to contradict it, or doesn't discuss it — and shows the abstract sentence it based that on.

Everything runs in your browser. There is no server of our own, no account and no key. Your text stays in the tab; for each reference, only its title, first author, year and DOI are sent to the two public indexes.

## Why

AI writing tools invent references that look perfect. Walters & Wilder (2023, *Scientific Reports*) found that 55% of the citations GPT‑3.5 produced were fabricated (18% for GPT‑4), and that 43% of GPT‑3.5's real citations had substantive errors (24% for GPT‑4). The hard case is the **chimera**: a real paper title with the wrong authors or year, or a real paper cited for something it never says. A link checker can't catch that, and checking 40 references by hand is slow.

## Who it's for

- **Students** checking their own draft before they submit it.
- **Teaching assistants and reviewers** who need to know which 3 of 40 references deserve a closer look.

## What the verdicts mean

| Verdict | Meaning |
|---|---|
| **Verified** | A record with this title (≥ 85% word overlap), the same first author and the year ±1 exists. |
| **Real title, wrong details** | The title exists, but the first author or the year differs. The real record is shown. |
| **Close, not exact** | The nearest record shares 60–85% of the title's words. It may be a different paper. |
| **No matching record** | Nothing above 60% title overlap. Fabricated, or a book, thesis or very new paper the indexes lack. |
| **Broken DOI** / **Wrong DOI** | The DOI does not resolve, or belongs to another paper, while the title matches a real one. |
| **Supported by abstract** | The model scores an abstract passage as entailing the sentence (≥ 0.5). |
| **Abstract says otherwise** | The model scores an abstract passage as contradicting the sentence. Read the passage: this is the verdict the model gets wrong most often (see Evaluation). |
| **Not stated in abstract** / **Not discussed in abstract** | Neither, or no abstract sentence is on the claim's topic. Open the paper. |
| **Numbers match — check wording** | The model leaned to "contradicted", but every number in the claim appears in one abstract sentence, so Receipts does not accuse. |

## How it compares

- **Crossref Simple Text Query** and reference managers turn a reference string into a DOI. They don't tell you that the author or year is wrong, or whether the paper supports your sentence.
- **scite** Reference Check reads an uploaded manuscript on scite's servers and reports how *other* papers have cited each reference (supporting or contrasting statements, retractions). That tells you whether a source is disputed, not whether your sentence matches it.
- **Receipts** checks your own sentences against the cited abstract, in the browser, for free — at the cost of a small model that only sees abstracts.

## How the AI works

| Step | What runs | Where |
|---|---|---|
| Parse | Rule-based parser for APA, MLA, IEEE, Harvard, Vancouver; extracts numeric `[1–3]` / `(1)`, parenthetical `(A, 2020; B & C, 2019)`, MLA `(Smith 12)` and narrative `Smith et al. (2020)` citations | browser |
| Find | OpenAlex DOI lookup → title search (sorted by citations); Crossref bibliographic search with title, first author and year | public APIs |
| Match | Score = title word overlap × 0.7 + first author 0.15 (listed but not first: 0.07) + year ±1 0.15 + a tiny citation-count tie-break; corrigendum/erratum/reply notices −0.4. Verdict thresholds on title overlap: 0.85 and 0.6 | browser |
| Retrieve evidence | `all-MiniLM-L6-v2` sentence embeddings pick the 3 abstract sentences closest to the claim | browser (Web Worker) |
| Judge | `nli-deberta-v3-xsmall` natural-language inference: entailment / contradiction / neutral for each evidence sentence and the top two read together | browser (Web Worker) |
| Guard rails | If no abstract sentence is on the claim's topic (similarity < 0.5), say "Not discussed" instead of guessing. A contradiction counts only if the model is confident (≥ 0.95, and at least 0.9 above its best entailment score) and the passage is on topic (similarity ≥ 0.55); weaker ones are shown as "May disagree — read the passage". These cut-offs were chosen on the SciFact train split. If every number in the claim appears together in one abstract sentence, never say "contradicted" | browser |

The models (≈120 MB, quantised ONNX) download once from the Hugging Face hub via [Transformers.js](https://github.com/huggingface/transformers.js) and are then cached. The first check takes 20–40 s on a laptop; later ones take about a second per reference and claim.

## Evaluation

All datasets, scripts and raw results are in [`eval/`](eval/) (except SciFact, which you download yourself — see below).

| Test | Set | Result |
|---|---|---|
| Reference verdicts, hand-built | 20 real papers, 10 chimeras, 10 invented, 3 wrong DOIs | **43/43** (Crossref alone: 41/43 — two famous papers have look-alike records) |
| Reference verdicts, held-out | 24 random Crossref journal articles formatted APA without DOI, plus 24 single-error chimeras made from them (12 with another paper's authors, 12 with the year +3) | **47/48** — 23/24 real verified (the miss is a record whose title runs two words together: "Caused by*Enterobacter*"), 24/24 chimeras flagged. Crossref alone: 22/24 real (one lookup error), 24/24 |
| Claim judgements, independent | SciFact dev split (Wadden et al., 2020): 340 claim–abstract pairs annotated by experts, never used to choose settings | **210/340 (62%)**. *Supported by abstract* is right 65/73 times (89%); *Abstract says otherwise* 25/39 (64%); 7 of 138 real supports are wrongly called contradicted. Of the 71 real contradictions, 25 are caught outright and 21 more are shown as "May disagree" (77 pairs get that label in all). With the earlier cut-offs (chosen on the 18 development claims) it was 191/340, and *says otherwise* was right only 46/116 (40%) |
| Claim judgements, development | 18 claims over 5 papers (8 supported, 6 contradicted, 4 not in abstract) | 13/18 — supported 7/8, not stated 4/4, contradicted 2/6 (the other 4 are shown as "May disagree"). The supported miss is arithmetic: "a majority … were fabricated" vs "55%" |

The held-out reference set was drawn after the matcher was written and was not used to tune it.

**The claim checker is the weak part.** The 18-claim set is a development set: the model and the guard rails were chosen while looking at it (it scored 17/18 with the earlier cut-offs), and one label ("Testing works only when…") was changed between runs, so it says little. SciFact is the honest number: *Supported by abstract* is usually right, while *Abstract says otherwise* is right about two times in three — so the page treats it as a reason to read the passage, not as a finding.

Reproduce:

```bash
npm install
node eval/parse_test.mjs        # parser unit checks
node eval/run_refs.mjs          # 43 hand-built references (live APIs, results cached in eval/cache.json)
node eval/run_heldout.mjs       # 48 held-out references
node eval/run_claims.mjs        # 18 development claims, downloads the NLI model on first run
# SciFact (Wadden et al., 2020; CC BY-NC 4.0, not redistributed here)
curl -L https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz | tar xz
node eval/run_scifact.mjs data dev
```

`NO_OA_SEARCH=1` runs the reference evals as if the OpenAlex search budget were used up (Crossref alone).

## Limits — read before acting on a result

- **Abstracts, not full texts.** "Not stated in abstract" means the abstract doesn't say it. The paper body might. Open the paper.
- **"Abstract says otherwise" is a prompt to read, not a finding.** On SciFact it was right 25 of 39 times, and "May disagree" was right about a quarter of the time. Read the passage before changing anything.
- **Coverage.** Books, chapters, theses, very new papers and non-English sources may be missing from the indexes. "No record" is a prompt to check, not proof of fabrication.
- **Abstract availability.** Some publishers don't share abstracts with OpenAlex/Crossref; then Receipts checks the reference but not the claim.
- **Numbers.** The small model is weak with arithmetic. The numbers guard prevents some false accusations but does not make it understand percentages.
- **Web sources** (reports, sites, grey literature) are listed but not judged.
- **Search budget.** Without a key, OpenAlex allows about 100 title searches a day per network IP, shared with everyone on it. When it runs out, Receipts says so and searches Crossref alone. DOI lookups and the built-in sample (bundled responses) are not affected. A free OpenAlex key can be pasted under "Options"; it is stored in your browser only.
- **Scores are model scores**, not calibrated probabilities.
- **Not an AI-writing detector.** Receipts never guesses who or what wrote a text. A flagged reference is a reason to look, never evidence of misconduct on its own.
- **No user study yet.** It has been tested on benchmarks, not with students in a class.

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

- [OpenAlex API](https://openalex.org) (data CC0) and [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) — free.
- [Transformers.js 4.3.2](https://github.com/huggingface/transformers.js) from jsDelivr; models from the Hugging Face hub.
- Models: [`Xenova/nli-deberta-v3-xsmall`](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) (from `cross-encoder/nli-deberta-v3-xsmall`, Apache-2.0) and [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2) (Apache-2.0).
- Fonts: Cabinet Grotesk and Satoshi from Fontshare.

## Licence

MIT — see [LICENSE](LICENSE).
