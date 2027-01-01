<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/i18n

The small typed language core every app and package shares: the 21 interface languages,
string formatting with `{name}` placeholders and ICU plurals, keyboard key names and
platform shortcut notation, and CJK font-family names. It holds no dictionaries of the
interface: each app and package keeps its own strings and loads them through this core.
The shell's live language store lives in `apps/web`, not here.

## Public API

The parts of `.` (`src/index.ts`) that matter; the subpaths are under Layout:

- `Lang`, `LANGS` (the menu order), `isLang`, `normalizeLang`, `htmlLang`, `htmlDir`, `isRtlLang`.
- `format(template, params, lang)`: placeholders and `{n, plural, …}` via `Intl.PluralRules`.
- `platformShortcuts`, `macShortcutsToWin`, `IS_MAC`, `joinList`.
- `createI18n`, `defineStrings`, `LangDicts`: typed dictionaries (used by `packages/docs-core`).
- The font-name exports of `src/font-names.ts`.

## Layout

- `src/index.ts`: languages, formatting, shortcuts, dictionary helpers.
- `src/key-names.ts`: localized key names per language, with their Microsoft sources.
- `src/font-names.ts`: CJK font-family spellings per script (read by `@gladoffice/ui` `font-list`).
- `src/translate-languages.ts`, `src/translate-texts.ts`: the languages a document is translated
  into, and the marks, check and batches of Translate document (docs/spec/translate-document.md).
- `src/search-rank.ts` (`@gladoffice/i18n/search-rank`): the one ranking of every search over
  named things, with per-language stop words (docs/spec/command-search.md, Ranking), which the
  libraries' query expander reuses (`stopWord`, `dictionaryApart`; libraries.md, 9).
- `src/region-name.ts` (`@gladoffice/i18n/region-name`): what a country or region is called in
  the interface language (docs/spec/i18n.md, Names of countries and regions).
- `src/lazy-strings.ts`: a small editor's or viewer's dictionaries, each language fetched when first needed.
- `src/calendar.ts` (dates), `src/numbering.ts` (Roman numerals and letters), `src/ocr-languages.ts`
  (the text recognition languages), `src/texts-op.ts` (an agent's reading and writing of every text).
- `tests/`: the unit tests.

## Test

- `bun run --filter @gladoffice/i18n test` and `bun run --filter @gladoffice/i18n typecheck`

E2E: `e2e/web/i18n.spec.ts` and `e2e/web/i18n-layout.spec.ts`.

## Rules

- `src/index.ts` and `src/font-names.ts` come from GenOffice (Apache-2.0, `Modified by GladOffice.`).
- Translations are never written by hand by coding agents; Traditional Chinese is generated
  from Simplified Chinese by `tools/zh-tw.mjs` (see the spec).

Spec: [docs/spec/i18n.md](../../docs/spec/i18n.md) (Runtime, Dictionaries, Keyboard key names).
