<!-- SPDX-License-Identifier: Apache-2.0 -->

# Long sessions and the campaign

What breaks after an hour of editing, and what a slightly broken file does. Neither is a gate:
both are started by hand and look for faults that the ordinary suites are too short to meet.

## Long sessions

`e2e/web/long-session.spec.ts` works in one tab of one editor (Docs, Sheets, Slides, PDF,
Design, Image, Music, SVG Vector, Website, Video, Audio) in Chromium. A seed picks the edits, by keys and mouse as a person makes
them: typing, formatting, erasing, copy and paste, moving, drawing, rows. It is skipped unless
`GLADOFFICE_LONG_SESSION` gives the number of edits.

1. Forty edits (ten in PDF, whose history holds 20 steps), undone to the start:
   the document is what was opened. Redone: it is what was edited.
2. More edits, until their number or the minutes are reached. Every 40, up to 15 steps are
   undone and redone, which changes nothing. At each twelfth of the edits or of the minutes,
   whichever is further, the document is saved, the file opened in a second tab and compared
   with the first, and the memory measured after a forced collection (`a session that ends by its
minutes has its checks at the twelfths of the time`, `tools/tests/long-session.test.mjs`).
3. At the end edits are made until one is seen, and the recovery copy after it is opened and
   compared. An edit may do nothing (a click beside the text), and the page drawn at another zoom is
   no edit, so what was shown before and after is compared as the editor's script does (`alike`).

A fault is a difference, an uncaught error or rejection, a crash, or an edit that gets no answer
in a minute. Each is printed with the seed, the number of edits before it and the last eight
edits; a file that differs is kept with the report. The run stops after five.

The memory is printed, not judged: undo steps, caches and compiled code grow at first. Read the
last half of `memory` in the report. Listeners and elements that rise with every edit, or
megabytes that rise in a straight line after some 200 edits (the history of Slides, Design,
Sheets and Image holds 100 steps), are a leak.

```bash
GLADOFFICE_LONG_SESSION=400 GLADOFFICE_LONG_MINUTES=5 GLADOFFICE_LONG_SEED=1 \
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test -c e2e/web/playwright.config.ts \
  long-session --project=chromium --workers=1 -g 'sheets:'
```

An editor's script is one file in `e2e/web/long-session/`: a file to open, its edits with their
weights, and `shows`, the document as text. `shows` reads what a user would see, and gives the
same text for the same document: it waits for what is computed later, such as a formula's value.
Website and Video are documents of the Design editor: they have its edits (`artboard.ts`) and a
`title` of their own for `-g`. Four scripts go through the document to read it, and then back:

| Session   | Edits besides the editor's own typing, moving, copying, erasing              | What is compared                                                |
| --------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `svg`     | shapes, pen, sizes, colours, groups, order, a place at the animation's end   | every layer as designed, and at the animation's end             |
| `website` | other pages and widths, a page added or deleted, an element hidden on phones | every page at the design's width and the phone's                |
| `video`   | bars, clips and captions moved and trimmed, splits, keyframes, scenes        | each scene's canvas and rows; clips, captions and scene lengths |
| `audio`   | parts cut and pasted, splits, effects, labels, volume, mute, tracks          | the waveforms, the labels, the tracks' names and controls       |

## Damaged files

`tools/fuzz-campaign.mjs`: [`../spec/quality.md`](../spec/quality.md), Fuzz campaign.

## On GitHub

`.github/workflows/campaign.yml`, started by hand, runs both: a job per editor and a job per
group of formats, at most 8 at once and 40 minutes each. One campaign runs and one waits. A job
fails on a fault; other differences after a round trip are in the summary, for a person to read.

```bash
gh workflow run campaign.yml --ref main -f what=both -f seed=2 -f minutes=20
gh workflow run campaign.yml --ref main -f what=sessions -f editor=sheets -f seed=2
gh workflow run campaign.yml --ref main -f what=files -f kinds=docx -f seed=2
```

GitHub offers it once the file is on `main`. Use a new seed each time: an old one finds the same
again. The faults are in the run's summary and their files in its artifacts, kept 14 days.
