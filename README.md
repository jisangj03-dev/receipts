# Receipts — does your citation actually say that?

**Live:** https://jisangj03-dev.github.io/receipts/ · [![test](https://github.com/jisangj03-dev/receipts/actions/workflows/test.yml/badge.svg)](https://github.com/jisangj03-dev/receipts/actions/workflows/test.yml)

Paste a paragraph and its reference list. Receipts checks three things for every citation:

1. **Does the source exist?** It looks each reference up in OpenAlex (250M+ works) and Crossref.
2. **Are the details right?** First author, year and DOI are compared with the real record.
3. **Does the paper back the sentence?** An on-device AI model reads the paper's abstract and says whether it supports the sentence that cites it, seems to contradict it, or doesn't discuss it — and shows the abstract sentence it based that on.

Everything runs in your browser. There is no server of my own and no account, and no key is needed (an optional free OpenAlex key raises the search budget). Your text stays in the tab; for each reference, only its title, first author, year and DOI are sent to the two public indexes.

## Why

AI writing tools invent references that look perfect. Walters & Wilder (2023, *Scientific Reports*) found that 55% of the citations GPT‑3.5 produced were fabricated (18% for GPT‑4), and that 43% of GPT‑3.5's real citations had substantive errors (24% for GPT‑4). In my own test below, current chatbots did far better, but their errors were harder to see: three Claude models wrote 149 references from memory, and the 2 errors (both from the smallest model) were real DOIs that open a different paper, while the title, first author and year matched a real paper. None of the 149 was an author-or-year chimera; the chimeras in my tests are made by hand. The hard case is the **chimera**: a real paper title with the wrong authors or year, or a real paper cited for something it never says. A link checker can't catch that, and checking 40 references by hand is slow.

## Who it's for

- **Students** checking their own draft before they submit it.
- **Teaching assistants and reviewers** who need to know which 3 of 40 references deserve a closer look.

## What the verdicts mean

| Verdict | Meaning |
|---|---|
| **Verified** | A record whose title matches the cited one (title-word F1 ≥ 0.85, ignoring common words such as "the" and "of") exists; if the entry names a first author and a year, they match too (year ±1, or up to four years later when the record found is a preprint, or within a year of the print issue when the index dates the paper by its online appearance). A record reached through the cited DOI with the right first author and year also counts when the index's title differs slightly (overlap ≥ 0.75, e.g. a typo in the index). |
| **Real title, wrong details** | The title exists, but the first author or the year differs. The real record is shown. |
| **Same title, different work?** | The closest record with this title shares none of the cited authors and has another year: it may be a namesake, review or reprint, and the cited work may simply not be indexed. No "corrected" citation is offered. |
| **Retracted** | The record is marked retracted in OpenAlex or Crossref. |
| **Close, not exact** | The nearest record's title-word F1 is 0.6–0.85. It may be a different paper. |
| **No matching record** / **Not in Crossref** | Nothing above 0.6. Fabricated, or a book, thesis or very new paper the indexes lack. "Not in Crossref" is shown instead when the OpenAlex search budget was used up, so only Crossref was searched: retry later before treating it as fabricated. |
| **Broken DOI** / **Wrong DOI** | The DOI does not resolve, or belongs to another paper, while the title matches a real one. The author and year checks still apply: if none of the cited authors is on that paper, it is shown as "Same title, different work?" or with the author problem, and no corrected citation is offered. |
| **DOI does not exist** / **DOI points elsewhere** | The same, but no paper with the cited title was found either. |
| **No title found** / **Lookup failed** | Receipts could not read a title in the entry, or could not reach the indexes. Nothing was judged. |
| **Web source** | A web page or report: listed, not judged. |
| **Supported by abstract** | The model's highest entailment score for an abstract passage is at least 0.3 and at least its highest contradiction score among on-topic passages (similarity ≥ 0.55). Background sentences that report others' views ("Many researchers have suggested…", "Prior studies…") are shown but not counted, here or in the two verdicts below. |
| **Abstract says otherwise** | An on-topic passage (similarity ≥ 0.55) scores at least 0.95 for contradiction, and at least 0.9 above the best entailment score. Read the passage: this is the verdict the model gets wrong most often (see Evaluation). |
| **May disagree — read the passage** | An on-topic passage (similarity ≥ 0.55) scores at least 0.5 for contradiction, but not enough for the verdict above. |
| **Numbers match — check wording** | The model leaned to "contradicted" or "may disagree", but every number in the claim appears in one abstract sentence, so Receipts does not accuse. |
| **Not stated in abstract** / **Not discussed in abstract** | None of the above, or no abstract sentence is on the claim's topic (similarity < 0.5). Open the paper. |
| **No abstract in the index** / **Source not found** | Nothing to check the sentence against. |

The claim check runs only on a record that is the cited paper (Verified, or real with wrong details or retracted when a cited author is on it). For a near or namesake match, or a record with none of the cited authors, the page says "Not checked", so the model never reads the wrong paper's abstract. "Abstract says otherwise" is shown in amber, like the other "read this" verdicts, not in red.

The summary at the top sorts everything into three groups before the details: **Looks fine** (verified references, supported claims), **Read it yourself** (wrong details, near matches, references only missing from Crossref while OpenAlex could not be searched, claims the abstract may disagree with, claims whose numbers match the abstract, claims it does not state) and **Problem** (references not found or retracted, in-text citations with no reference, claims resting on them).

## How it compares

- **Crossref Simple Text Query** and reference managers turn a reference string into a DOI. They don't tell you that the author or year is wrong, or whether the paper supports your sentence.
- **scite** Reference Check reads an uploaded manuscript on scite's servers and reports how *other* papers have cited each reference (supporting or contrasting statements, retractions). That tells you whether a source is disputed, not whether your sentence matches it. Receipts flags retractions too, from the index records.
- **Receipts** checks your own sentences against the cited abstract, in the browser, for free — at the cost of a small model that only sees abstracts.

These are the two tools I compared; I have not surveyed every reference checker, so other tools may also compare sentences with sources.

What the author, year and DOI checks add over a plain existence check, measured on the same saved index answers ([`eval/run_baseline.mjs`](eval/run_baseline.mjs), offline): a check that passes a reference when its DOI resolves to any record, or when an index has a work with the same title (word overlap ≥ 0.85), catches all 10 invented references in the hand-built set but **0 of the 34 author-or-year chimeras** and **1 of the 5 wrong DOIs** (the one that is not registered at all) across the hand-built, held-out and chatbot sets. Receipts flags 34/34 and 5/5, and neither check flags any of the 91 real entries.

## How the AI works

| Step | What runs | Where |
|---|---|---|
| Parse | Rule-based parser for APA, MLA, IEEE, Harvard, Vancouver, plus BibTeX and RIS entries (turned into APA-like lines first); extracts numeric `[1–3]` / `(1)`, parenthetical `(A, 2020; B & C, 2019)`, MLA `(Smith 12)` and narrative `Smith et al. (2020)` citations | browser |
| Find | OpenAlex DOI lookup → title search (sorted by citations); Crossref bibliographic search with title, first author and year | public APIs |
| Match | Score = title word overlap × 0.7 + first author 0.15 (listed but not first: 0.07) + year ±1 0.15 + a tiny citation-count tie-break; corrections, errata, replies, comments and book reviews (or a record whose title names the cited author) −0.4 and never taken as the cited paper. Title overlap is an F1 score over title words without common stop words; verdict thresholds 0.85 and 0.6 | browser |
| Retrieve evidence | `all-MiniLM-L6-v2` sentence embeddings pick the 3 abstract sentences closest to the claim; the page shows the passage behind the verdict and lists the other passages the model read, with their scores | browser (Web Worker) |
| Judge | `nli-deberta-v3-xsmall` natural-language inference: entailment / contradiction / neutral for each evidence sentence and the top two read together | browser (Web Worker) |
| Guard rails | If no abstract sentence is on the claim's topic (similarity < 0.5), say "Not discussed" instead of guessing. A contradiction counts only if the model is confident (≥ 0.95, and at least 0.9 above its best entailment score) and the passage is on topic (similarity ≥ 0.55); weaker ones are shown as "May disagree — read the passage". These cut-offs, and the number of evidence sentences, were chosen on the SciFact train split by [`eval/choose_cutoffs.mjs`](eval/choose_cutoffs.mjs). If every number in the claim appears together in one abstract sentence, never say "contradicted". Background sentences ("Many researchers have suggested…") are listed but neither support nor contradict | browser |

On the first run the browser downloads about 147 MB: the two models with their tokenizers (≈120 MB, 8-bit quantised ONNX, from the Hugging Face hub) and the ONNX Runtime WebAssembly file (≈27 MB, from jsDelivr), via [Transformers.js](https://github.com/huggingface/transformers.js). Both are then cached by the browser. The first download and start-up took 30–90 seconds in tests (about 30 on my home connection); reference results appear at once. The NLI model is `nli-deberta-v3-xsmall`, the smallest DeBERTa-v3 NLI model. I also tried the next size up, `nli-deberta-v3-small` (a 172 MB model file instead of 87 MB): on the SciFact train split, under the same selection rule, it scored lower (macro-F1 0.560 against 0.617), so the page keeps the smaller one.

## Evaluation

All datasets, scripts, raw results and the saved index responses are in [`eval/`](eval/) (except SciFact, which you download yourself — see below).

| Test | Set | Result |
|---|---|---|
| Reference verdicts, hand-built | 20 real papers, 10 chimeras (real title with the wrong authors or year), 10 invented, 3 wrong DOIs (`eval/refs_dataset.json`) | **43/43** — real 20/20 verified; chimeras 10/10, invented 10/10 and wrong DOIs 3/3 flagged. Crossref alone (as when the OpenAlex budget is used up): 41/43 — "Attention is all you need" is matched to a later record with the same title (flagged as a wrong year), and the AlphaFold paper is not found by Crossref's search |
| Reference verdicts, held-out | 24 random Crossref journal articles formatted APA without DOI, plus 24 single-error chimeras made from them (12 with another paper's authors, 12 with the year +3) (`eval/heldout_sample.json`) | **48/48** — 24/24 real verified, 24/24 chimeras flagged. Crossref alone: the same |
| Reference verdicts, chatbot-written | 49 APA references a small general-purpose chatbot (Claude Haiku 5.5, run on 2026-12-15 with no tools or web access) wrote from memory for five student essay topics (`eval/chatbot_refs.txt`; exact prompt in `eval/chatbot_prompt.txt`). Truth set by hand: the 45 entries with a DOI against that DOI's record (Crossref; DataCite for the one law-review DOI), the 4 without one (two books, two law-review articles) by finding each work in OpenAlex or Crossref (Ajunwa 2020 through its SSRN preprint): 47 correct, 2 with a DOI that belongs to another paper (`eval/chatbot_truth.json`) | **49/49** — 47/47 correct entries verified, 2/2 wrong DOIs caught. Crossref alone: 45/47 (one not found, one close match only) |
| Reference verdicts, two larger chatbots | The same prompt answered by Claude Sonnet 5.5 and Claude Opus 5.5 on 2026-12-16, no tools (`eval/chatbot_refs_sonnet.txt`, `eval/chatbot_refs_opus.txt`). Truth: every DOI's record checked for title, first author and year, and the 9 entries without a DOI (six books, one report and two law-review articles) found in Crossref, Open Library or the publisher's site: all 100 correct (`eval/chatbot_truth_sonnet.json`, `…_opus.json`) | Run when this network's OpenAlex search budget was used up, so title searches went to Crossref alone: **96/100 verified**, the other 4 (O'Neil twice, Eubanks, and an Upturn report) shown as "Not in Crossref", none as wrong. One fix came from this set: Santamouris (2014, *Solar Energy* 103) was flagged for its year because OpenAlex dates it by its 2012 online appearance; a year within one of the print issue is now accepted. The other three reference sets give the same results after that fix |
| Plain existence check, same references | The hand-built, held-out and Haiku sets, judged by "DOI resolves, or a same-title work exists" (`eval/run_baseline.mjs`) | Invented 10/10 caught; chimeras **0/34**; wrong DOIs **1/5**; real entries 0/91 flagged (Receipts: 10/10, 34/34, 5/5, 0/91) |
| Claim judgements, external | SciFact dev split (Wadden et al., 2020): 340 claim–abstract pairs annotated by experts | **213/340 (63%)**. *Supported by abstract* is right 69/80 times (86%); *Abstract says otherwise* 27/42 (64%); of the 138 real supports, 69 (50%) are marked Supported, 7 are wrongly called contradicted, and the other 62 are shown as "Not stated" or "Not discussed" (44), "May disagree" (17) or "Numbers match" (1). Of the 71 real contradictions, 27 are caught outright and 12 more are shown as "May disagree" (42 pairs get that label in all). With my first cut-offs, chosen on the 18 development claims, it was 191/340 and *says otherwise* was right only 46/116 (40%) — `eval/results_scifact_dev_v1_frozen.json` |
| Claim judgements, development | 18 claims over 5 papers (8 supported, 6 contradicted, 4 not in abstract) | 14/18 — supported 7/8, not stated 4/4, contradicted 3/6 (the other 3 are shown as "May disagree" twice and "Not stated" once). The supported miss is a false "says otherwise" on arithmetic: "a majority … were fabricated" vs "55%". Abstracts are fetched live from OpenAlex |
| Claim judgements, famous papers | 11 sentences a reader might try first, citing Vaswani 2017, Ioannidis 2005, He 2016, Devlin 2018, Mueller & Oppenheimer 2014, Jumper 2021 and Freeman 2014 (`eval/run_famous.mjs`, runs in CI with the page's model) | **11/11** — the 6 true sentences are marked Supported; of the 5 false ones, 2 come out "Abstract says otherwise" and 3 "May disagree" (the pass rule is "not Supported"). I wrote these after fixing the bug they guard against (below), so they are a regression test, not a benchmark |

The held-out reference set was drawn after the first matcher was written. I re-ran it after each matcher change, and one fix came from a miss it showed (a short article whose subtitle names its own author was taken for a book review; before that fix it was 23/24 real), so treat it as lightly used rather than untouched. The chatbot-written set was added in commit `b3ced27`, after the matcher's namesake and preprint rules; its first run there used Crossref alone (45/47, wrong DOIs 2/2, `results_chatbot_crossref_only.json`). The one matcher fix made after that (the subtitle case above) does not change its result: re-run with the earlier `core.js`, it is also 47/47 and 2/2.

**How the claim settings were chosen.** [`eval/choose_cutoffs.mjs`](eval/choose_cutoffs.mjs) reads the saved model scores of the SciFact *train* split (919 pairs) and applies one rule: among settings whose "says otherwise" precision on train is at least 70% (and that say it at least 10 times), take the best macro-F1. To be exact about the order: the first values chosen on train came in commit d2df6ae, and this script, which writes the rule down and re-derives them, was added an hour later (cfb00c1), so it confirms those values rather than predating them. It compares runs that give the model the 3 or the 5 closest abstract sentences (`results_scifact_train.json`, `results_scifact_train_k5.json`; 3 won, macro-F1 0.617 against 0.604) and runs with the larger `nli-deberta-v3-small` model (`results_scifact_train_nli-deberta-v3-small.json`; 0.560). After the support fix and the background rule below it was run again and kept the same values (the top_k 5 and `-small` runs were saved before the background rule and are scored without it); `node eval/rescore_scifact.mjs` re-scores the saved dev and train runs with the current rule, no model needed. The dev split was not used to pick the cut-offs, but I did watch dev during development: its result was recorded five times (191, 210, 212, 214, then 213 correct of 340), and the two later logic changes (the topic rule and the background rule) were made while watching it, so read it as an external benchmark that was also watched, not an untouched held-out set. An early dev run is what showed that my first cut-offs were poor, and that is why I re-chose them on train.

**The claim checker is the weak part.** The 18-claim set is a development set: I built the guard rails while looking at it and changed one label ("Testing works only when…") between runs, so it says little. SciFact is the honest number: *Supported by abstract* is usually right, while *Abstract says otherwise* is right about two times in three — so the page treats it as a reason to read the passage, not as a finding. It also misses many real supports: only half of the sentences an abstract does back are marked Supported (69 of 138); 62 are shown as "Not stated", "May disagree" or "Numbers match" and 7 are wrongly called contradicted, so those labels mean "check it yourself", not "unsupported".

**Node and browser scores differ a little.** Every model number here was measured in Node (onnxruntime) with the same 8-bit models the page loads; the page runs them in WebAssembly, and its scores differ by a few points. On the sample: Hattie 94% in Node and 95% on the page, Roediger 85% and 90%, Mueller 60% and 76% — the same verdicts, but a passage close to a cut-off can get a different one on the page. Until 16 December an off-topic passage could outweigh a real support: "The Transformer dispenses with recurrence…" cited to Vaswani 2017 came out "May disagree", with an unrelated sentence about parsing as the evidence. Now only passages on the claim's topic can count against a support or be shown as a possible disagreement; on SciFact dev that moved 212 to 214 correct and supports found from 65 to 69. The same day, a test reader found a "Supported" verdict resting on "Many researchers have suggested that laptop note taking is less effective…" — the background, not the paper's finding. Sentences that report others' views no longer count for or against a claim; on SciFact dev that cost one correct "says otherwise" (214 to 213 correct, 28/43 to 27/42), and the sample's laptop claim now rests on the paper's own result.

Reproduce:

```bash
npm install
node eval/parse_test.mjs        # parser unit checks
node eval/run_refs.mjs          # 43 hand-built references (live APIs, results cached in eval/cache.json)
node eval/run_heldout.mjs       # 48 held-out references
node eval/run_chatbot.mjs       # 49 chatbot-written references (CHATBOT=sonnet or CHATBOT=opus for the other two lists)
node eval/run_baseline.mjs      # the plain existence check on the same saved answers (offline)
node eval/run_claims.mjs        # 18 development claims, downloads the NLI model on first run
# SciFact (Wadden et al., 2020; claims CC BY 4.0, abstracts ODC-By 1.0; not redistributed here)
curl -L https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz | tar xz
node eval/run_scifact.mjs data train                                   # also: TOPK=5 …, NLI=Xenova/nli-deberta-v3-small …
node eval/choose_cutoffs.mjs                                           # pick the claim settings on train
node eval/run_scifact.mjs data dev
```

The reference evals read the index responses saved in `eval/cache.json` (committed), so they give the same results offline; delete an entry to fetch it live again. Index records change over time, so a fresh fetch can differ.

`NO_OA_SEARCH=1` runs the reference evals as if the OpenAlex search budget were used up (Crossref alone).

## Limits — read before acting on a result

- **Abstracts, not full texts.** "Not stated in abstract" means the abstract doesn't say it. The paper body might. Open the paper.
- **"Abstract says otherwise" is a prompt to read, not a finding.** On SciFact it was right 27 of 42 times, and "May disagree" was right fewer than a third of the time. Read the passage before changing anything.
- **Coverage.** Books, chapters, theses, very new papers and non-English sources may be missing from the indexes. "No record" is a prompt to check, not proof of fabrication.
- **Abstract availability.** Some publishers don't share abstracts with OpenAlex/Crossref; then Receipts checks the reference but not the claim.
- **Numbers.** The small model is weak with arithmetic. The numbers guard prevents some false accusations but does not make it understand percentages.
- **Web sources** (reports, sites, grey literature) are listed but not judged.
- **Search budget.** Without a key, OpenAlex allows about 100 title searches a day per network IP, shared with everyone on it. Receipts reads the budget OpenAlex reports with each answer and warns when fewer than 50 title searches are left; when it runs out, it says so and searches Crossref alone. DOI lookups and the built-in sample (bundled responses) are not affected. Lookup answers (not your text) are kept in the browser's local storage for a week, so re-checking the same list uses no searches. A free OpenAlex key can be pasted under "Own OpenAlex key (optional)"; it is stored in your browser only.
- **Scores are model scores**, not calibrated probabilities.
- **Not an AI-writing detector.** Receipts never guesses who or what wrote a text. A flagged reference is a reason to look, never evidence of misconduct on its own.
- **No user study yet.** It has been tested on benchmarks and on chatbot-written reference lists, not with students in a class.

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

- The demo (`sample-cache.json`) carries the index responses for its eight references, with the abstracts of only the five papers whose claims it checks and that have one in the index (Freeman, Hattie, Mueller, Roediger, Walters), as OpenAlex and Crossref return them; every other abstract is removed. The eval cache (`eval/cache.json`) holds no abstracts.
- [OpenAlex API](https://openalex.org) (data CC0) and [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) — free.
- [Transformers.js 4.3.2](https://github.com/huggingface/transformers.js) from jsDelivr; models from the Hugging Face hub.
- Models: [`Xenova/nli-deberta-v3-xsmall`](https://huggingface.co/Xenova/nli-deberta-v3-xsmall) (from `cross-encoder/nli-deberta-v3-xsmall`, Apache-2.0) and [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2) (Apache-2.0).
- Fonts: Cabinet Grotesk and Satoshi from Fontshare.

## Licence

MIT — see [LICENSE](LICENSE).
