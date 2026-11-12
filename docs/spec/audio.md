<!-- SPDX-License-Identifier: Apache-2.0 -->

# Audio editor

Owner decisions, 2026-11-11 (Alpha). A waveform editor for sound files, with its own Home
card **Audio** after Picture. JavaScript only; small encoders loaded on use. The rules for
every viewer (viewers.md: keep it simple and light, everything loads on use, licences, no
third-party requests) hold here too.

## Packages

- `packages/audio-core` (Apache-2.0, DOM-free, tested without a browser): the document model,
  the edits and effects on `Float32Array` channels, WAV reading and writing, the FLAC
  encoder, peaks for the waveform.
- `apps/audio` (Apache-2.0, Svelte 5): the editor, mounted in the shell page (`pageEditors`),
  kind `audio`. It decodes with the browser (`AudioContext.decodeAudioData`) and plays
  through Web Audio.

Kind colour, teal (owner decision, 2026-11-11): base `#0097A7`, accent light `#007E8A`
(the owner's `#00838F` darkened by the smallest step that reads 4.5:1 on the grey panel),
hover `#006064`, on-accent `#FFFFFF`; accent dark `#4DD0E1`, hover `#80DEEA`, on-accent
`#18191D` (`--kind-audio*`; shell.md, Kind colours, with the measured ratios). Tile glyph: lucide
`audio-lines`.

## Formats

- **Opens** mp3, wav, m4a, aac, flac, ogg and opus, and the sound of an mp4 or webm
  chosen through the editor's Import (those extensions route to the Video viewer), as far
  as the browser decodes them; a file it cannot decode says so.
- **Save** writes the opened file's own format when the editor encodes it, else the
  document becomes a WAV of the same name, unsaved, as the picture editor does with
  formats it only opens. **Save As**: WAV (16-bit or 24-bit PCM, own writer; ids `wav`
  and `wav24`), FLAC (`flac`: the music editor's own encoder,
  `@gladoffice/music-core/flac`, fixed and LPC predictors and Rice coding, verified by
  decoding in the browser), MP3 (`mp3`: the rusty_mp3 WASM, Apache-2.0, loaded on Save
  As MP3; never an LGPL one), M4A/AAC (`m4a`) and OGG/Opus (`ogg`) where the browser
  encodes them (WebCodecs `AudioEncoder` with our own small MP4 writer and the Ogg
  muxer; a format the browser cannot encode is not listed). The MP3, Opus and Ogg code is
  shared with the music editor in `@gladoffice/audio-core/encoders/*`. WAV, FLAC and MP3
  encode in a Worker.
- A new document is empty stereo at 48 kHz, named "Untitled audio" (`untitled_audio`),
  and saves as WAV.

## Document

Tracks, each a list of clips (a slice of decoded samples at a position; gain and fades
are effects that write new samples). One track for an opened file. The mix is the sum of
the tracks with each track's volume, mute and solo. Edits are undoable operations that keep sample buffers by
reference (an undo step stores ranges, never copies of a whole long file where a slice
suffices). Sample rate and channel count are the first file's; other files are resampled
on import.

## Editor

- The File row (File menu: Open, Save, Save As; Quick access: Save, Undo, Redo), then a
  toolbar, the tracks with their waveforms (peaks drawn on a canvas, zoom and scroll, a
  time ruler), and a transport (play, pause, stop, loop the selection, the time).
- **Selection**: drag on a track to select a time range; click to place the cursor;
  Shift extends; Ctrl/⌘A selects all.
- **Edit**: Cut, Copy, Paste, Delete, Trim (keep only the selection), Split at the
  cursor, Join (import a file after the end), Silence (replace the selection).
- **Effects** on the selection or everything, each one undo step, each with a preview:
  Gain, Normalize, Fade in, Fade out, Loudness match (to a target in LUFS, ITU-R BS.1770
  gating), Noise reduction (spectral subtraction from a noise profile taken from a
  selection), Remove silence (threshold and minimum length), Tempo without pitch (WSOLA),
  Pitch (tempo change then resampling), EQ (low shelf, three peaks, high shelf:
  biquads), Reverse.
- **Record** from the microphone into a new track at the cursor (asks the browser for
  the microphone only on Record; a level meter while recording).
- **Tracks**: Add track, Import audio into a track, remove, volume, mute, solo, and
  **Ducking** (a track lowers the others while it sounds: amount, attack and release).
- Keys: Space plays and pauses; Home and End; the usual cut, copy, paste, undo and redo.
- Playing reports `EditorContext.onPlaying` so the tab shows its speaker.

## Linked tabs

"Edit in the Audio editor" on a page's background music or a voice clip in the design
editor opens it in an Audio tab linked to that sound (shell.md, Linked tabs): Save
writes it back as one undoable change there. This needs `EditorContext.openLinked`, which
the picture editor's linked tab brings; until it is merged this item stays open in
`TODO.md`.

## Budgets

viewers.md, Budgets: the editor's first open at most 150 KiB Brotli; the MP3 encoder,
the FLAC encoder, the muxers, noise reduction and the tempo and pitch code each load on
first use and stay out of the first open.

## Acceptance

`packages/audio-core/tests/`:

- `wav.test.ts`: `a 16-bit and a 24-bit WAV read back sample for sample`, `a float and
an extensible WAV open`
- `edit.test.ts`: `cut removes the range and paste inserts it at the cursor`, `trim keeps
only the selection`, `undo restores the samples without copying the file`
- `effects.test.ts`: `gain and normalize reach the asked peak`, `fades start and end at
zero`, `loudness match lands within 0.5 LU of the target`, `remove silence drops quiet
stretches longer than the minimum`, `tempo changes the length and keeps the pitch of a
sine`, `pitch moves a sine's frequency and keeps the length`, `noise reduction lowers
the noise floor and keeps the tone`, `the EQ boosts its band and leaves the others`
- `mix.test.ts`: `tracks mix with volume, mute and solo`, `ducking lowers the other
tracks while the voice sounds`
- `flac.test.ts`: `the FLAC stream has a valid STREAMINFO and frame CRCs`, `a FLAC
decodes to the same samples`

`apps/audio/tests/`: `the File row has File and Quick access`, `Save As lists only the
formats this browser encodes`, `a selection plays as a loop`, `record adds a track`.

E2E (`e2e/web/audio.spec.ts`): `Home's Audio card opens an empty editor`, `a WAV opens,
cuts a part, undoes and saves as FLAC`.
