<!-- SPDX-License-Identifier: Apache-2.0 -->

# Offline translation

Translate document without an AI provider: Mozilla's Bergamot engine and models, as in Firefox,
run on the user's device, on the web, in the desktop app and in the CLI (decision 2026-12-31). The
text never leaves the device; the models are downloaded once from our own origin.

Related: [translate-document.md](translate-document.md) (the dialog, what is translated, the
marks), [stt.md](stt.md) (models kept the same way), [i18n.md](i18n.md) (the languages).

## What the user does

- **Where.** The same dialog. Its menu item no longer waits for an AI provider
  ([translate-document.md](translate-document.md), Where). Translating on the device is not an AI
  control, as speech to text is not.
- **Translate with**: AI, or This device. Asked only when a provider is set; without one the
  device translates.
- **Translate from**, on the device only, as each pair of languages is a model of its own: the
  language found in the document's first words is chosen, and can be changed.
- The dialog says how many MB come first, when the models are not here yet. **Translate** downloads
  them, with progress, then translates; Cancel stops either. Afterwards it works offline.
- No terms on the device: the engine has no place for them. They come back with AI.
- When the pair cannot be translated here, or this build has not its models, the dialog says so and
  Translate is off. A failed download is said, and Translate tries again.
- Translating a selection or one slide stays with the AI provider.

## Languages

All 21, each to and from English by its own model. Two others go by way of English (Chinese to
French: `zh-en`, `en-fr`), which costs some quality. Not between Simplified and Traditional
Chinese: English in between would only spoil the text.

The language of a text is told by its script, else by its commonest words
(`packages/translate/src/detect.ts`). A text that is surely in the wanted language already stays as
it is.

## Files

- The pack `translate` (group of `tools/packs`, 1.0 GB, optional): `engine.wasm` (1.9 MB packed) and
  forty models of 14 to 38 MB, gzipped. A pair takes 16 to 77 MB.
- For each pair the model that Mozilla calls base-memory, else tiny; never its larger base.
- The build cuts them into pieces under `models/<sha>/`, listed in `downloads.json` and kept in
  Cache Storage `gladoffice-models`, as speech to text's are. Each piece is checked against the list.
- `tools/translate/models.json` pins each of Mozilla's files by size and SHA-256.
  `pin.mjs` writes it anew from Remote Settings, `fetch.mjs` downloads and checks. Nothing of this
  runs in the product, and nothing asks Mozilla at runtime.
- Licence: MPL-2.0, engine and models. No CC-BY weights.

## Marks

A paragraph's formats are marks (translate-document.md, Keeping the formatting). The engine must
bring each back once.

- **Most languages.** The marks go to the engine as HTML tags, and it puts them around the words they
  belong to.
- **Into Chinese, Japanese and Thai** it takes a sentence for one word, so tags would all go around
  the sentence. Instead the sentence goes without formats, and each format's words are translated
  alone and looked for in it: a term or a number keeps its bold when the same words come back. A
  bold word that is not found leaves nothing bold. What is not text (a tab, a picture, a note mark)
  goes as `[7]`, which the engine keeps.
- A text whose marks came back wrong is asked again, by each format's words alone: worse sentences,
  but every mark in its place.
- The engine writes half-width punctuation in Chinese; it is made full-width beside Chinese.

## The worker

One worker for the page. It keeps the engine of the last route (about 350 MB of memory for one
model). Texts go one at a time, so a Cancel waits for one text. Sentences are split by
`Intl.Segmenter`, but not after an abbreviation such as `Dr.`. Speed: 80 to 250 words a second,
measured on a busy machine.

## CLI and MCP

`gladoffice translate <file> --to <language> [--from <language>] [--out <file>] [--force]` writes a
copy of a .docx, .xlsx, .xlsm, .pptx or .glad in the other language, beside the file as `<name>-<to>.<ext>` by
default, and lists what stayed. The models are read from `GLADOFFICE_TRANSLATE_DIR` or a checkout's
`packages/translate/files/`; nothing is downloaded. MCP has no tool for it: an assistant translates
better itself (`texts`, `writeTexts`).

## Acceptance

`packages/translate/tests`: `engine.test.ts` (real models), and

- `a format goes where its words stand, and the rest keeps the format of the paragraph`
- `a bold word that is not found makes nothing else bold`
- `a thing in the line that was lost or doubled refuses the translation`
- `keeps the engine of a route, and opens another for another`
- `a cancel stops between two texts and keeps the engine`

`packages/ai-web/tests/translate-document-dialog.test.ts`:

- `without a provider the device translates, from the language found, after its download`
- `with a provider the device is a choice, and has no terms`
- `says why the device cannot translate`
- `a failed download is said, and Translate tries again`

Editors: Translate document… is there without a provider (Docs, Sheets, Slides and Design). CLI:
`translate writes a copy in the other language`.

## Size budget

`packages/translate/src` without the vendored script: 850 lines. The dialog: 130 more. The CLI: 150.

## Not covered

Terms on the device; between the two Chinese scripts; PDF; a better model for the desktop app
([../research/beta-plans/desktop-translation.md](../research/beta-plans/desktop-translation.md)).
