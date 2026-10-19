<!-- SPDX-License-Identifier: Apache-2.0 -->

# Taste: the style catalogue and the taste test

Owner decisions, 2026-10-19 (byeskills DECISIONS B42, B43): the design module of
byeskills, its style catalogue, palettes, prompt fragments, search keywords, stimulus
pictures and the taste test that compiles a `STYLE.md` for any AI, moves into
GladOffice as `packages/taste`. byeskills drops it. `packages/taste` becomes the single
source of the style vocabulary that templates use (template-semantics.md → Styles).

Order of work: A import and generate the vocabulary (this branch, `feat/taste`), then B
the catalogue in the gallery, C the taste test, D the profile in AI and templates, E
picture hosting and the person pictures. B–E get their own sections in this file before
their code is written.

## What moves

From byeskills (`~/githubprojects/glad-ai/byeskills`), with history:

| byeskills                                                                                                                          | GladOffice                                             |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `src/design/core/*.ts` (session engine, specimen, palette, colour maths, compiler, profile and share code)                         | `packages/taste/src/core/`                             |
| `src/design/app/*` (Svelte 5 quiz, catalogues, result view)                                                                        | `packages/taste/src/app/`                              |
| `data/design/*.json` (1,074 styles, 408 palettes, voices, layouts, shapes, motion, bans, temperament, coverage)                    | `packages/taste/data/`                                 |
| `data/design/fragments/<lang>/<dimension>/<id>.md` (6 languages)                                                                   | `packages/taste/ai/prompts/<lang>/<dimension>/<id>.md` |
| `data/design/keywords/<lang>.json` (20 languages, once delivered)                                                                  | `packages/taste/data/keywords/`                        |
| `stimuli/plan.json`, `stimuli/manifest.json` (no pictures)                                                                         | `packages/taste/stimuli/`                              |
| `tools/images/*`, `tools/catalogue-*.ts`, `tools/design-simulate.ts`, `tools/lib/{fragments,keywords,coverage,validate-design}.ts` | `packages/taste/tools/`                                |
| design unit tests (`compile`, `palette`, `profiles`, `session`, `specimen`, `keywords`)                                            | `packages/taste/src/**/*.test.ts`                      |

Not moved: the byeskills site (routes, cards, cart), its fonts, its Chinese handoff
documents (their content is summarised here in English), and every picture.

- **No pictures or fonts in git history.** The import runs `git filter-repo` on a fresh
  clone of byeskills (never on the byeskills working repository, never on GladOffice),
  keeps only the paths above, drops every `png`, `webp`, `avif`, `jpg` and `woff2`, moves
  the paths into `packages/taste/`, and is merged into `feat/taste` with
  `--allow-unrelated-histories`. GladOffice history is not rewritten.
- **Fragments sit under `ai/prompts/`** because they are runtime prompt text in six
  languages; `check:english-comments` already exempts that path.
- **Data loads on demand.** `packages/taste/data` (about 30 MB of JSON) never enters the
  first-load bundle or the precache; the gallery and the test fetch the slices they need.
- **Pictures** (2,148 stimuli and thumbnails, 347 MB, CC0-1.0) become an asset pack
  served from our own domain (section E). Until then the catalogue shows each style's
  swatch composition, as byeskills does for styles without pictures.
- **Fonts.** The test's twelve "voices" use `packages/fonts` families instead of their
  own subsets; a voice with no catalogue family names its nearest one in
  `packages/taste/data/voices.json`.

## Licences

- Code, data and fragments: Apache-2.0, except the files below.
- Adapted from third-party skills: `packages/taste/data/bans.json` and the base fragments
  `packages/taste/ai/prompts/<lang>/base/*.md` rewrite rules from pbakaus/impeccable
  (Apache-2.0) and leonxlnx/taste-skill (MIT). They stay Apache-2.0 (impeccable) and keep
  both notices in `packages/taste/NOTICE`; `NOTICE` at the root names `packages/taste`.
- The limited-colour paper and ink values in `palettes.json` come from
  yanliudesign/mono-color-skill (MIT), noted in `packages/taste/NOTICE`.
- Pictures: CC0-1.0, recorded per picture in `stimuli/manifest.json`.
- New files carry the SPDX line; JSON data is covered by `packages/taste/LICENSE`.

## A. The style vocabulary is generated from the catalogue

`packages/templates/styles/` stays where it is, with the same formats, but is written by
`bun run taste:vocabulary` (`packages/taste/tools/vocabulary.ts`) instead of by hand.

- **Sources in `packages/taste/data/`:**
  - `styles.json`: the full catalogue (1,074 styles with family, names, temperament,
    tags, prompt, regions…).
  - `gladoffice-styles.json`: the 51 GladOffice-only ids (`group` `layout`, `medium`,
    `visual` and the rest), `{id, group, en, zh}` each, until each gets a full catalogue
    entry and pictures.
  - `names/<lang>.json`: the 25 per-language label and term lists now in
    `packages/templates/styles/i18n/`, moved verbatim, plus the 17 new styles.
  - `aliases.json`: the 261 old spellings, moved verbatim.
- **Output, unchanged formats:** `styles.json` (array of `{id, group, en, zh,
byeskills}`, `group` = catalogue family, `byeskills: true` for catalogue entries),
  `aliases.json`, `i18n/<lang>.json` (`{id: [label, ...terms]}`); `zh-TW` is still made by
  `tools/zh-tw.mjs`. English tag ids and keywords do not enter these files.
- **New styles.** The 17 styles added on 2026-10-19 (`child-drawing-mono`,
  `child-drawing-color`, `deep-fried`, `ai-brainrot`, `cursed-image`,
  `photogrammetry-melt`, `gaussian-splat`, `photo-screen-moire`, `elder-meme`,
  `cyber-temple`, `maillard`, `dopamine`, `y3k-acid`, `blind-box`, `soft-grunge`,
  `photo-webcam`, `quiet-luxury`) get labels in the 24 `names/` languages other than
  `zh` from Codex `gpt-6.1-sol` at xhigh (AGENTS.md → translations).
- **Readers unchanged:** `scripts/validate-core.mjs`, `scripts/style-names.mjs`,
  `build-lexicon.mjs` (concept and style coverage ≥ 95 %) and the gallery `StyleMenu`
  read the generated files as today.

Tests:

- `the generated vocabulary is byte-identical to the committed one for every existing id`
- `the generated vocabulary adds exactly the 17 new styles`
- `every catalogue style and every GladOffice-only id has a label in every names language`
- `every alias points to a vocabulary id`
- `catalogue checks pass: unique ids, tags agree with temperament, every style has a fragment in every prompt language` (the byeskills `validate-design` checks, moved)
- `keywords align with English: same count in tr, at most five extra, no duplicates` (once delivered)
- `the taste core passes its moved unit tests` (compile, palette, session, specimen; the
  profile snapshots of the ten typical profiles stay byte-identical to byeskills)

## B–E (to be specified before their code)

- **B Catalogue in the gallery.** "Browse by style" on Home's template shelf and the
  artboard gallery `StyleMenu`: each style with its pictures (or swatch), names, summary
  and keywords; choosing one filters templates. Keyword search in the template lexicon
  is wired by the GladOffice lead after this branch is merged.
- **C Taste test.** The byeskills quiz (opening questions, ten rounds, result) as a
  GladOffice view, using `@gladoffice/ui` tokens; interface strings in all 21 interface
  languages (Codex); `STYLE.md` fragments stay in en, zh, fr, es, ja, ko, and other
  interface languages get the English `STYLE.md` with an instruction to answer in the
  user's language. The profile is stored in `platform.settings`.
- **D Profile in AI and templates.** Template ranking by the profile
  (`artboard/src/agent/templates.ts`), `STYLE.md` as an on-demand guide for the editor
  agents and as `gladoffice guide style` in the CLI and `skills/gladoffice`, palettes and
  voices as the default theme and Slides master of new documents.
- **E Pictures.** The stimulus pack on our own domain (no third-party requests), loaded
  on demand; a third "person" picture for about 395 styles (photo, painting, drawing,
  print, art movements, animation and comics, genre, East Asian painting): one fixed
  adult reading by a window, only the rendering changes; never for regional folk crafts.
  Generated by Dot, never committed.
