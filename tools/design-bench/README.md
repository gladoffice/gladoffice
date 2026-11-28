<!-- SPDX-License-Identifier: Apache-2.0 -->

# Design-guide benchmark

Measures how much a design guide improves a one-shot AI deck. Each arm is a design text
appended to the system message: `N` (none), `OURS` (the app's `DESIGN_GUIDE`,
`packages/artboard/src/agent/design-guide.ts`), our candidate variants in `arms/*.md`, and
other projects' prompts in `arms/third-party/*.md` (local only, see below). The arm list is
whatever these files are; `node arms.mjs` prints it.

## Method

1. **Same brief, one shot.** Every arm gets the same system message (`SYSTEM`, a bare
   "answer with one self-contained HTML file, each slide a 1920×1080 `<section class="slide">`,
   no JavaScript") plus its text, and the same brief as the user message. One call to DeepSeek
   `deepseek-v4-pro` at `max_tokens` 393216 (the API maximum, as the app sends since 2026-11-09; rounds before r27 used 32768), no follow-up turn. A slot whose answer is not a
   complete deck (too few slides or no `</html>`) is tried once more; `meta.json` records both.
2. **Render.** Each slide is rendered in Chromium at 1920×1080 to a PNG, plus a 3-column
   contact sheet of the whole deck.
3. **Blind folders.** Every deck is copied to a folder with a random id (`sheet.png` and
   `slide-NN.png`); the key (id → run) stays outside the folder.
4. **Two independent reviewers.** Two Opus subagents, each in a fresh context, with the
   prompts in `reviewers/`: A is a senior presentation designer, B an art director. They see
   only the blind folder and the brief and score every deck 1-10 on seven dimensions:
   hierarchy, layout, originality, aesthetics, content, defects, overall, with a one-line problem.
5. **Averages per arm** over both reviewers and all the arm's decks (`tally.mjs`).

Scores are relative to the decks a reviewer sees together. **Compare arms only within one
round**: a deck scored 7 in one round and a deck scored 6 in another say nothing about each
other. Re-run the arms you want to compare (including `OURS` as the reference) in the same
round, three slots per arm at least; the spread between slots of one arm is often a point.

## Running a round

All commands run from the checkout root. Outputs go to `../tmp/design-bench/<round>/` next to
the checkout (set `DESIGN_BENCH_OUT` for another base folder). They are one-off files: never
commit them, and delete the round folder once the result is written up.

```bash
bun install                                         # Playwright for rendering
node tools/design-bench/arms.mjs                    # the arms and their sizes
node tools/design-bench/arms.mjs OURS > /dev/null   # check one arm resolves

# 1. generate: node run.mjs <round> <ARM> <slot>; slots in parallel are fine
for arm in OURS P2 IMP; do for n in 1 2 3; do
  node tools/design-bench/run.mjs r22 $arm $n &
done; done; wait

# 2. render every run of the round (or name runs: OURS1 P2_2 ...)
TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/design-bench/render.mjs r22

# 3. blind folder, key and the two filled-in reviewer prompts
node tools/design-bench/blind.mjs r22
```

4. Start two Opus subagents, one with `../tmp/design-bench/r22/reviewer-A.txt` and one with
   `reviewer-B.txt` as the whole prompt, in parallel. Each writes `scores-a.json` or
   `scores-b.json` in the round folder. Check that both files list every deck.

```bash
# 5. per-arm table
node tools/design-bench/tally.mjs ../tmp/design-bench/r22/blind-key.json \
  ../tmp/design-bench/r22/scores-a.json ../tmp/design-bench/r22/scores-b.json
```

Per run, `runs/<RUN>/` holds `deck.html`, `raw-answer.txt`, `reasoning.txt`, `meta.json`
(finish reason, tokens, slide count, attempts), `png/`, `contact-sheet.png` and `render.json`
(section sizes and the web fonts that loaded). Run ids are the arm plus the slot, with `_`
when the arm name has a digit: `OURS2`, `P2_3`.

Settings, all optional:

| Variable            | Default                             | Effect                                                   |
| ------------------- | ----------------------------------- | -------------------------------------------------------- |
| `DESIGN_BENCH_OUT`  | `../tmp/design-bench`               | base folder of the rounds                                |
| `BRIEF`             | `briefs/brief.txt`                  | the user message                                         |
| `FORMAT`            | `deck`                              | `poster`: one 1080×1350 page (below)                     |
| `SYSTEM`            | the instruction of `FORMAT`         | the system message before the arm text                   |
| `MIN_SLIDES`        | 6 (`poster`: 1)                     | fewer slides counts as incomplete (retry)                |
| `W`, `H`            | 1920, 1080 (`poster`: 1080, 1350)   | render and check size                                    |
| `BRIEF_LANG`        | none                                | `blind.mjs`: the pieces' language, said to the reviewers |
| `DEEPSEEK_KEY_FILE` | `~/.config/gladoffice/deepseek.key` | the API key, read into memory only                       |

Never print, log or copy the key.

`briefs/` holds the Harbor Notes launch deck (`brief.txt`, used in every round so far), the
same brief with a style name (`brief-risograph.txt`), a Chinese six-slide deck
(`brief-zh-deck.txt`), a restaurant opening deck (`brief-restaurant.txt`), a poster
(`brief-poster.txt`), a non-profit's annual report with a process to diagram, terms and data to chart
(`brief-impact.txt`) and a creative exhibition deck of 5-6 slides with few facts that asks for
something bold (`brief-creative.txt`; run it with `MIN_SLIDES=5`). Run every step of a poster round (`run`, `review`, `render`, `blind`) with
`FORMAT=poster`: the system message asks for one 1080×1350 `<section class="slide">`, a draft
of one page is complete, and `blind.mjs` writes the reviewer prompts from
`reviewers/{A,B}-poster.txt`. For a deck in another language set `BRIEF_LANG` (`Chinese`) when
running `blind.mjs`. Keep A and B the same across the arms of a round.

## Third-party arms

The prompts of other projects (IMP Impeccable, TASTE taste-skill, HUASHU huashu-design, OD
open-design, HALL Hallmark) are not committed; `arms/third-party/` is ignored. To recreate one,
shallow-clone the repository at the commit in `arms/SOURCES.md`, concatenate the listed files
in the listed order, each preceded by a `<!-- ===== path ===== -->` line, drop the parts
`SOURCES.md` names, and save it as `arms/third-party/<ARM>.md`. Keep each arm near 80 KB.
A new arm is just a new file: `arms/<NAME>.md` for ours (it starts with the SPDX line, which
`arms.mjs` strips before sending), `arms/third-party/<NAME>.md` for others, plus an entry in
`SOURCES.md`.

## The design review on decks

`review.mjs` applies the app's design review (`docs/spec/ai.md`, Design review and Review
before finishing) to decks a round already made, so a reviewed arm can be scored against its
one-shot drafts:

```bash
REVIEW_ARM=NEWREV TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/design-bench/review.mjs r23 OURS1 OURS2
SHEET_TILE=960 SHEET_PAD=0 TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/design-bench/render.mjs r23 NEWREV1 NEWREV2
```

Per draft and round (at most 2): `check.mjs` renders the deck and measures it (text off the
slide, clipped or out of its box, text over text, lines, rules, SVG strokes (sampled along
their length, dashes and gaps alike), dots and shapes crossing or touching text over or behind
it, leftovers and notes to the maker (`LEFTOVER_TEXT`), contrast, small text, web buttons, the
cover's name, hollow cards and boxes, an empty lower half, missing fonts; tested by
`TMPDIR=~/.cache/gladoffice-e2e-tmp node --test tools/tests/design-bench-check.test.mjs`);
`factCheck` and `reviewMeasures` from `packages/artboard/src/agent/design-review.ts` give the
facts and `badness`. `deepseek-flash` sees a numbered contact sheet and close views (1280 wide, at
most 8) of the slides with findings and of those with lines near text, findings boxed, and
writes the app's critique (defects first, a removed fact's space tidied with small moves, then at most one small move a slide); `deepseek-v4-pro` continues the
draft's conversation with the app's round message (the arm's text in the system message, plus
`REVIEW_SHEET` when the arm lacks it) and answers with the Review line and the whole fixed
deck. The fixed deck is measured again and the lower `badness` wins (`keepFixes`); only on
equal badness `deepseek-flash` picks the better of the two contact sheets, shown blind in
random order, and without a pick the earlier version stays. The kept version starts the next round. The output
run (`REVIEW_ARM` plus the draft's slot, default the arm plus `R`) holds `deck.html`, the
`round-N/` files and `meta.json` (measures, the decisions and why, Review lines, tokens, wall
time).
The critique and the round message carry one more sentence by default (rounds r34 and later,
and the app's review since P2 was adopted on 2026-11-09): a line, drawing or shape crossing text
is moved or scaled, never deleted, and an area a fix empties is used again. `REVIEW_KEEP_ART=0`
leaves it out, to reproduce rounds before r34. An arm with its own section 11 keeps it instead of getting the
app's `REVIEW_SHEET` appended.

`blind.mjs` also takes decks rendered elsewhere as `NAME=DIR`, for example an older round's
blind folder, so a new arm can join decks that were already scored; `SHEET_TILE=960
SHEET_PAD=0` renders sheets like those of rounds 1-21.

## History

Blind rounds 1-21 ran on 2026-11-08 and 2026-11-09. Variants V2-V8b of the guide were
superseded by V1b-V1d and are not kept. On 2026-11-28 the guide and the short rules were rewritten
clean-room (docs/spec/ai.md, Design rules) and replaced the old ones after rounds gdeck, gpost,
gsite, grule and grule2 (decks, posters, a five-screen website, the rules alone on decks; five
slots per arm); the older variants P1 and V1b-V1d, which carried the old text, were deleted.
A self-review
experiment (render, measure, send the findings back for one fixing turn) used the same
drafts; its proposal and scripts stay outside the repository until the owner decides on it.
