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
  control, as speech to text is not. A build without the pack has no This device, and there the item
  waits for a provider that can be asked, as the other AI controls do (`translatesHere`,
  `packages/platform/src/ai-mode.ts`).
- **Translate with**: AI, or This device. Asked only when a provider is set; without one the
  device translates.
- **Translate from**, on the device only, as each pair of languages is a model of its own: the
  language found in the document's first words is chosen, and can be changed. When none is found the
  field is empty, and Translate waits until it is chosen.
- Both lists hold only the languages whose models this build has.
- The dialog says how many MB come first, when the models are not here yet. **Translate** downloads
  them, with progress, then translates; Cancel stops either. Afterwards it works offline.
- No terms on the device: the engine has no place for them. They come back with AI.
- When the pair cannot be translated here, or this build has not its models, the dialog says so and
  Translate is off. A failed download is said, and Translate tries again.
- Translating a selection or one slide stays with the AI provider.

## Languages

The first set (decision 2026-12-31): English with Chinese (Simplified), French, German and Spanish,
each to and from English by its own model. Two others go by way of English (Chinese to French:
`zh-en`, `en-fr`), which costs some quality. Mozilla has models for the app's other languages too;
`tools/translate/pin.mjs` names the languages. Not between Simplified and Traditional Chinese:
English in between would only spoil the text.

The language of a text is told by its script, else by its commonest words
(`packages/translate/src/detect.ts`).

## What stays

- A text that is surely in the wanted language already. Not from Japanese into Chinese: a Japanese
  heading can be all Chinese characters.
- A paragraph in a script that the document's language is not written in. It does not go to the
  engine. In the script of the wanted language it simply stays (English words in a Chinese document,
  into English); in another the result lists it as not translated (Chinese in a German document, into
  French).
- An address (`https://…`, `www.…`, e-mail), a `{{field}}` or a product code (`AB-1234`) alone. When one
  inside a sentence is not in the translation letter by letter, the original stays and is listed.
  A code stands alone, in capitals with three digits or more. `COVID-19`, `Q3`, `FY2026` and a word
  joined to a code (`ISO-9001-Zertifizierung`) are translated: languages write them in their own way.

## Files

- The pack `translate` (group of `tools/packs`, 228 MB, optional): `engine.wasm` (1.9 MB packed) and
  eight models of 25 to 38 MB, gzipped. A pair takes 27 to 65 MB with the engine.
- For each pair the model that Mozilla calls base-memory, else tiny; never its larger base.
- The build cuts them into pieces under `models/<sha>/`, listed in `downloads.json` and kept in
  Cache Storage `gladoffice-models`, as speech to text's are. Each piece is checked against the list.
- `tools/translate/models.json` pins each of Mozilla's files by size and SHA-256.
  `pin.mjs` writes it anew from Remote Settings, `fetch.mjs` downloads and checks. Nothing of this
  runs in the product, and nothing asks Mozilla at runtime.
- Licence: MPL-2.0, engine and models. No CC-BY weights. What Mozilla trained them on is in
  `NOTICE.md`.
- **Tuned on a language model's output.** Mozilla's English to Chinese (Simplified and Traditional) and
  English to Japanese models are named `llmaat_finetune10M_qe8_f2` in its model registry: tuned on
  about ten million English sentences translated by a language model. Mozilla's data store
  (`releng-translations-dev/data/llm/`) holds output of one model for these three pairs,
  Qwen3-235B-A22B (Apache-2.0), and its guide (`docs/training/llm-synthetic.md`) has that model in its
  example. No page of Mozilla's says it of the released files themselves. English to Japanese and to
  Traditional Chinese are held back until that is accepted.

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

One worker for the page, ended after two and a half minutes without a request
(`packages/heavy-files/src/worker-client.ts`, shared with speech to text). It keeps the engine of
the last route (about 350 MB of memory for one model). Texts go one at a time, so a Cancel waits for one text. Sentences are split by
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
- `a Japanese heading in Chinese characters alone is translated into Chinese`
- `a paragraph in a script of neither language is kept and listed`
- `words in the script of the wanted language alone stay, and are not listed`
- `a word joined to a code, an illness, a quarter and a year are translated`
- `a line break ends an address`
- `an address, a field or a code alone stays as it is`
- `a sentence whose address, field or code was spoiled is kept and listed`

`packages/heavy-files/tests/worker-client.test.ts`: `the worker ends after two and a half
minutes with no request, and the next request starts another`.

`packages/ai-web/tests/translate-document-dialog.test.ts`:

- `without a provider the device translates, from the language found, after its download`
- `with a provider the device is a choice, and has no terms`
- `a language that is not recognised is asked for`
- `the device offers only the languages whose models are listed`
- `a build without the translate pack has no This device`
- `says why the device cannot translate`
- `a failed download is said, and Translate tries again`

Editors: Translate document… is there without a provider (Docs, Sheets, Slides, Design and PDF), but not in
a build without the pack. PDF: `the device translates a PDF, from the language of its first pages`. CLI:
`translate writes a copy in the other language`.

## Size budget

`packages/translate/src` without the vendored script: 930 lines. The dialog: 160 more. The CLI: 150.

## Not covered

The app's other languages; terms on the device; between the two Chinese scripts; PDF in the CLI; a better model for the desktop app
([../research/beta-plans/desktop-translation.md](../research/beta-plans/desktop-translation.md)).
