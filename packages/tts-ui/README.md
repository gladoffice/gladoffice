<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/tts-ui

The speech dialogs and dictation. The speech dialog is shared by the Video editor (Generate narration) and the Audio editor
(Insert speech): the text, the voice, the speed, Preview, and Generate or Insert. The first
use downloads the speech files with the size, a progress bar and Cancel; a failure offers
Retry; Robot voice needs no download. The dialog changes no document: the editor puts the returned speech in through its
own undoable change.

## Public API

- `.`: `openSpeechDialog({ mode: 'narration' | 'insert', lang, text?, target?, signal? })`
  resolves with `{ speech, text, voice, speed, speechLang }` on Generate or Insert, or
  `null` on Cancel, Escape or abort. Import it on use (`await import('@gladoffice/tts-ui')`):
  the dialog and the speech client (`@gladoffice/tts/client`) load with it.

- `./transcribe`: `openTranscribeDialog({ mode: 'transcribe' | 'dictate', lang, sources?, language?,
target?, signal? })` resolves with the model, the language and the sound chosen, or `null`: Video's
  and Audio's Transcribe speech, and Docs' Dictate.
- `./dictation`: `dictate({ request, onProgress, onText, signal })`: the microphone's speech as text,
  a phrase at a time.
- `./strings`: the package's strings, for the messages an editor shows around these.

## Layout

- `src/index.ts`: `openSpeechDialog`. `src/SpeechDialog.svelte`: the dialog (a native modal
  `<dialog>` through `@gladoffice/ui/modal`). `src/play.ts`: Preview playback.
- `src/show.ts`: shows either dialog. `src/TranscribeDialog.svelte`, `src/transcribe.ts`,
  `src/dictation.ts`: speech to text.
- `src/i18n.ts`, `src/locales/`: strings (English bundled, others fetched on use).

## Test

- `bun run --filter @gladoffice/tts-ui test` and `bun run --filter @gladoffice/tts-ui typecheck`

E2E: `e2e/web/dictation.spec.ts`, `e2e/web/tts-insert-speech.spec.ts`, `e2e/web/tts-download.spec.ts`.

## Rules

- Never in an editor's first-open bundle; never starts a download the person did not ask for.
- UI strings through `src/locales/` keys; translations are not written by coding agents.
  Colours only from theme tokens (`packages/ui/src/tokens.css`).

Spec: [docs/spec/tts.md](../../docs/spec/tts.md) (6, 11);
[docs/spec/stt.md](../../docs/spec/stt.md) (4, 9, 10).
