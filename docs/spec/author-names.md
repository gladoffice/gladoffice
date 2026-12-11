<!-- SPDX-License-Identifier: Apache-2.0 -->

# Author names of models

Templates, pictures, music pieces, sound effects, instruments, SVG assets, SVG samples and 3D
scenes name the model that made them in an author field. This page is the one rule for how
a Claude model is named there (owner decision, 2026-11-30).

## The form

- A Claude model is written `Claude <Family> <version> <effort>`: the word `Claude`, the
  family (`Fable`, `Opus`, `Sonnet`, `Haiku`), the version and the reasoning effort it ran
  at (`low`, `medium`, `high`, `xhigh` or `max`), single spaces:
  `Claude Fable 5.2 medium`, `Claude Opus 5.5 xhigh`, `Claude Sonnet 5.5 high`.
- A work made by two models names both, joined by `+`, each in its own full form:
  `Claude Fable 5.2 high + Claude Opus 5.5 high`, `Claude Opus 5.5 medium + GPT 6.1 Sol high`.
- The effort is the one the model actually ran at, taken from evidence (the session records,
  a delivery's report). An author with no recorded effort means medium (owner, 2026-12-01:
  our Claude models ran at medium unless an effort was set), so `Opus 5.5` is written
  `Claude Opus 5.5 medium`. No item may skip the rule.
- Other makers keep their own forms (`GPT 6.2 Astra xhigh`, `Kimi K3 max`, a composer's name).
  A person named Claude (`Claude Debussy`) is not a model: only a name with a family word, or
  `Claude` alone, is checked.
- An author names the model, never the tool it ran in (owner decision, 2026-12-10): Gemini
  models run in the Antigravity CLI are `Gemini 4 Neon xhigh`, `Gemini 4 Carbon medium`,
  `Gemini 4 Hydrogen xhigh`, never `Antigravity …` (`toolNameProblem`).

## Where it is enforced

- `tools/author-names.mjs` holds the rules (`claudeNameProblem`, `toolNameProblem`).
- `bun run check:author-names` (`tools/check-author-names.mjs`) reads every template, the
  picture manifest, the music library's pieces and catalogues, the SVG library index and
  bundles (when fetched), the SVG samples and the 3D scenes, and fails on a Claude name that
  breaks the form or a name of a tool instead of its model. The music library import refuses
  a tool's name too.
- The template validator (`packages/templates/scripts/validate-core.mjs`, `authorProblem`),
  the music library import (`authorName`) and the SVG asset import refuse such a name when
  they write it; the sound effects and instruments are checked by music-core's tests.

## The template library's "Made with" filter

The filter lists each model once by default: the author without its effort
(`Claude Fable 5.2`, `GPT 6 Astra`; both parts of a two-model name lose theirs), its count
summed over the efforts. One pressed-state button in the filter's popover, "Split by effort"
(`aria-pressed`), lists the full authors instead (`Claude Fable 5.2 medium`,
`Claude Fable 5.2 high`, …). Turning it on or off keeps the choice: a chosen model becomes
its efforts in scope, chosen efforts become their model. An address that names a full
author (the preview's author link) opens with the button pressed. The choice of model
matches every template whose author, or whose author without its effort, is chosen
(docs/spec/shell.md, Gallery filters › Model).

Other libraries: the music library's author filter lists composers as written (it has no
split button); the SVG asset picker, the picture browser and the 3D model browser have no
author filter.

## Acceptance (test names)

- `tools/tests/check-author-names.test.mjs`: `a Claude name needs the family, the version
and the effort`, `a two-model name is checked part by part`, `other makers and people
named Claude pass`, `a model run in a coding tool is named by the model, not the tool`,
  `every library in the repository passes`.
- `packages/artboard/src/gallery/models.test.ts`: `a model is its author without the
effort`, `lists each model once with the count summed over its efforts`, `the effort
button lists the full authors`, `a chosen model keeps every effort of it`, `turning the
effort button keeps the choice`; `packages/artboard/src/gallery/filters.test.ts`: `the
model filter lists each model once and splits by effort on request`.
- `packages/templates/src/author-format.test.ts`: `names a Claude model in full, with its
effort`.
- `packages/music-library/tests/import.test.ts`: `the import refuses a Claude name without
its effort`.
- `packages/music-core/tests/sfx.test.ts`: `every Claude author of a sound or an instrument
is in full`.
- `tools/svg-assets/tests/import.test.mjs`: `the import refuses a Claude author without
its effort`.
