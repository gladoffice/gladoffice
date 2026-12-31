<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music (`.gladmusic`, phase 1)

A music editor with notation, an in-browser synthesizer and AI editing through the same
undoable operations as the user's own edits. Phase 1 shows whether the direction works:
open a score, see it on a staff, play it, edit notes, chords, instruments and every
synthesis parameter, hear the change right away, save it and export WAV. The owner's
decisions of 2026-10-23 are in the phase 1 brief; this spec refines them and records
the decisions taken while building.

This spec is split into parts under [music/](music/). Every section keeps its
heading and its acceptance test names; the anchors below keep old links to this file working.

- [Music: packages and score model](music/score-model.md)
  - <a id="packages"></a>[Packages](music/score-model.md#packages)
  - <a id="score-model"></a>[Score model](music/score-model.md#score-model)
    - <a id="bar-integrity"></a>[Bar integrity](music/score-model.md#bar-integrity)
    - <a id="schema-2-classical-notation"></a>[Schema 2: classical notation](music/score-model.md#schema-2-classical-notation)
    - <a id="schema-3-performance-marks"></a>[Schema 3: performance marks](music/score-model.md#schema-3-performance-marks)
    - <a id="schema-4-import-fidelity-and-master-compression"></a>[Schema 4: import fidelity and master compression](music/score-model.md#schema-4-import-fidelity-and-master-compression)
      - <a id="import-fidelity"></a>[Import fidelity](music/score-model.md#import-fidelity)
      - <a id="master-compression"></a>[Master compression](music/score-model.md#master-compression)
      - <a id="lyrics-and-blended-chords"></a>[Lyrics and blended chords](music/score-model.md#lyrics-and-blended-chords)
- [Music: file format, operations, tracks, clipboard, harmonizer, check and arranger](music/format-ops.md)
  - <a id="file-format"></a>[File format](music/format-ops.md#file-format): old files keep
    opening when a later version renames or removes an instrument preset or a parameter (an
    alias table on read, a fallback preset, a `check` notice; owner decision, 2026-11-30)
  - <a id="op-catalog"></a>[Op catalog](music/format-ops.md#op-catalog)
  - <a id="tracks"></a>[Tracks](music/format-ops.md#tracks)
  - <a id="clipboard"></a>[Clipboard](music/format-ops.md#clipboard)
  - <a id="harmonizer"></a>[Harmonizer](music/format-ops.md#harmonizer)
  - <a id="check"></a>[Check](music/format-ops.md#check)
  - <a id="arranger"></a>[Arranger](music/format-ops.md#arranger)
- [Music: synthesizer](music/synthesizer.md)
  - <a id="synthesizer"></a>[Synthesizer](music/synthesizer.md#synthesizer)
    - <a id="instrument-families"></a>[Instrument families](music/synthesizer.md#instrument-families)
    - <a id="realism"></a>[Realism](music/synthesizer.md#realism)
    - <a id="incremental-rendering"></a>[Incremental rendering](music/synthesizer.md#incremental-rendering)
    - <a id="metronome-and-count-in"></a>[Metronome and count-in](music/synthesizer.md#metronome-and-count-in)
- [Music: the robot singer](music/singer.md)
- [Music: interchange](music/interchange.md)
  - <a id="interchange"></a>[Interchange](music/interchange.md#interchange)
    - <a id="classical-and-public-domain-imports"></a>[Classical and public-domain imports](music/interchange.md#classical-and-public-domain-imports)
      - <a id="lilypond-sources"></a>[LilyPond sources](music/interchange.md#lilypond-sources)
    - <a id="default-import-mix"></a>[Default import mix](music/interchange.md#default-import-mix)
    - <a id="musicxml"></a>[MusicXML](music/interchange.md#musicxml)
    - <a id="midi"></a>[MIDI](music/interchange.md#midi)
    - <a id="abc"></a>[ABC](music/interchange.md#abc)
    - <a id="audio"></a>[Audio](music/interchange.md#audio)
    - <a id="m4a-aac"></a>[M4A (AAC)](music/interchange.md#m4a-aac)
    - <a id="flac"></a>[FLAC](music/interchange.md#flac)
    - <a id="score-pdf-and-image"></a>[Score PDF and image](music/interchange.md#score-pdf-and-image)
    - <a id="editor-wiring"></a>[Editor wiring](music/interchange.md#editor-wiring)
- [Music: editor](music/editor.md)
  - <a id="editor"></a>[Editor](music/editor.md#editor)
    - <a id="progressive-playback"></a>[Progressive playback](music/editor.md#progressive-playback)
    - <a id="seeking"></a>[Seeking](music/editor.md#seeking)
    - <a id="note-entry-and-editing"></a>[Note entry and editing](music/editor.md#note-entry-and-editing)
    - <a id="one-score"></a>[One score](music/editor.md#one-score)
    - <a id="new-song"></a>[New song](music/editor.md#new-song)
    - <a id="tracks-in-the-panel"></a>[Tracks in the panel](music/editor.md#tracks-in-the-panel)
    - <a id="accompaniment-styles"></a>[Accompaniment styles](music/editor.md#accompaniment-styles)
    - <a id="suggest-chords"></a>[Suggest chords](music/editor.md#suggest-chords)
    - <a id="metronome-in-the-transport"></a>[Metronome in the transport](music/editor.md#metronome-in-the-transport)
    - <a id="piano-keyboard"></a>[Piano keyboard](music/editor.md#piano-keyboard)
    - <a id="transpose"></a>[Transpose](music/editor.md#transpose)
    - <a id="song-settings-key-time-pickup-and-tempo"></a>[Song settings: key, time, pickup and tempo](music/editor.md#song-settings-key-time-pickup-and-tempo)
    - <a id="editing-marks"></a>[Editing marks](music/editor.md#editing-marks)
    - <a id="lyrics-entry"></a>[Lyrics entry](music/editor.md#lyrics-entry)
    - <a id="zoom-and-system-spacing"></a>[Zoom and system spacing](music/editor.md#zoom-and-system-spacing)
    - <a id="phone-listen-layout"></a>[Phone listen layout](music/editor.md#phone-listen-layout)
    - <a id="agent-surface"></a>[Agent surface](music/editor.md#agent-surface)
    - <a id="shell"></a>[Shell](music/editor.md#shell)
- [Music: hum to score](music/hum.md)
  - <a id="hum-to-score"></a>[Analysis](music/hum.md#analysis)
- [Music: reference audio](music/reference.md): one recording per song to listen to while
  writing and aligning the score; the file keeps its description, the device its bytes
- [Music: command line, performance, release and acceptance](music/cli-and-acceptance.md)
  - <a id="command-line-and-mcp-phase-2"></a>[Command line and MCP (phase 2)](music/cli-and-acceptance.md#command-line-and-mcp-phase-2)
  - <a id="performance-measured"></a>[Performance (measured)](music/cli-and-acceptance.md#performance-measured)
  - <a id="out-of-scope-for-phase-1"></a>[Out of scope for phase 1](music/cli-and-acceptance.md#out-of-scope-for-phase-1)
  - <a id="beta-release"></a>[Beta release](music/cli-and-acceptance.md#beta-release)
  - <a id="acceptance-test-names"></a>[Acceptance (test names)](music/cli-and-acceptance.md#acceptance-test-names)
- [Instrument sounds as data](#instrument-sounds-as-data) (below)

## Instrument sounds as data

Owner decision, 2026-11-30: formats are final before Alpha, and after Alpha every format
change stays compatible. A track's `instrument` names a preset and its parameter values;
the sound itself was code, so a later version that changed the code changed how an old
file sounds. Every preset is now a **voice**: a description in data of how one note
sounds, which the synthesizer's engine interprets, and a file may keep the voices its
tracks play so it sounds the same in every later version.

**Voices.** A voice (`VoiceData`, `packages/music-core/src/synth/voice-data.ts`) is pure
JSON: its parameters (name → `default`, `min`, `max`, optional `step` and `unit`, the
same specs the panel shows), and a list of **nodes**, each a source or a processor of one
note's samples, evaluated in order; the last node is the voice's output. A number field of
a node is a number or `{"param": "name"}`, the played value of one of the voice's
parameters. A graph voice also says how a chord's pitches play (`pitches`: `each` pitch
on its own and summed, the whole `chord` through one graph, or `once` for a drum) and how
long a note sounds (`seconds`). The node types of engine 1 and their fields are in
[docs/format/gladmusic.md](../format/gladmusic.md) (Kept instrument sounds).

- **Fully declarative presets:** `pluck`, `pad`, `bass`, `squareLead`, `stringPad`, `kick`,
  `snare` and `hat`, the original synthesizer presets, are graphs of primitive nodes
  (oscillators, noise, envelopes, a filter, gains and a mix). Their definitions are data
  in `synth/core-voices.ts`, which the preset table (`PRESETS`) also takes its parameters
  from: one definition, not two.
- **Named model nodes:** the other 75 presets (the classic keyboards `epiano`, `organ` and
  `bell`, and every family voice in `synth/instruments/`: modal, spectral, commuted and
  physical models fitted to recordings) cannot be written as a small graph without
  rebuilding each model; their voice is one node whose type names the built-in model
  (`model:violin`), with the preset's parameter specs as data. The model's code and its
  data files are the engine's; the rule below keeps them fixed per engine version.
- **Engine version.** `ENGINE_VERSION` (1) is the version of the node vocabulary and of
  every node's sound, the named models included. A change that makes any node sound
  different, a model's included, keeps the old behaviour for files of the old engine
  version (the new behaviour gets a new engine version or a new node or model name, and a
  refitted model's data file a new file name). Changing a preset's _default_ sound is
  free: a file that keeps its voice does not follow it.

**Keeping the sounds in a file.** "Keep the instrument sounds in the file", a check box in
the panel's Master tab, is off for a new song (recommended: files stay small and follow
the app's presets, which improve). When on, every track keeps the resolved voice of its
preset (`instrument.voice`, with `instrument.engine`) in the song and in its file, and
plays that voice, so the file sounds the same after the app's presets change. Turning it
off removes the kept voices: the tracks follow the app's presets again. Its state is the
song's: on when a track keeps a voice (an opened file with kept sounds shows it on). A
track that gets a new preset, and a track added while it is on, keep their new preset's
voice. It is `setMaster {keepSounds}` in the op catalog (format-ops.md), so it is undoable
like any edit. The track's parameter sliders keep working: a kept voice holds its
parameters' specs, and the track's `params` hold the values.

**Safety.** A voice is data, never code: no expression language, no script, no worklet
from a file. The reader validates it strictly (known node types and fields, numbers in each
field's bounds, a parameter used by a field only when its whole range fits the field's
bounds, at most 32 nodes, 64 parameters and 64 KiB of JSON, inputs that name earlier
nodes only, so the graph has no cycle, and memory: every node but the last read by a later
one and at most 8 nodes' samples needed at once, as the engine drops each node's samples
after their last reader, and 64 KiB measured as UTF-8 bytes). One note's sound lasts at most
2^25 samples divided by the buffers a note needs at once: the most nodes' samples its voice
needs at once, plus two (the sum of its pitches and a node's own working buffer). That is
about 76 seconds for 8 at 44.1 kHz and 4 minutes for a single model node (Codex reviews
2026-12-03 and 12-04): a longer note is cut there, so one note's buffers stay under 256 MiB.
No library note is that long (the longest, 97 seconds, is a single-node voice). A score's
own length still sizes the engine's mix buffers, as for any long score. Malformed voice data refuses the file with the
path of the error, like any malformed field. A voice the engine cannot play, because a
node type is unknown (a newer version's), a node is a `sampler` (below) or its `engine` is
newer than this version's, is kept as written and written back; the track plays its
preset instead (or the preset's fallback, format-ops.md, Renamed and removed
instruments), and `check` says so (`voice-unplayable`). Played values are clamped to the
voice's parameter ranges, and a model node's also to the model's own.

**Sampled instruments (Beta; reserved now).** A voice node `sampler` (key and velocity
zones, loop points, references to sample files) and a `.gladmusic` package (a ZIP of the
score and a `samples/` folder, media type `application/vnd.gladoffice.music+zip`) are
reserved in the format (docs/format/gladmusic.md, Sampled instruments). This version
recognises both: a sampler voice plays its preset with the notice "this file uses sampled
instruments, which this version cannot play yet", and a package opens its score with that
notice, read-only until Save As, so the samples are never saved away. GladOffice ships no
recordings: samples in a file are the user's own, and their licence is the user's
responsibility.

Sound does not change for existing files: the library render check
(`packages/music-core/scripts/voice-render-check.ts`) renders every music library piece
with the engine before this change and after it, and compares the samples.

Tests (`packages/music-core/tests/voice-data.test.ts`): `every preset is voice data the
strict validator accepts`, `a kept voice renders exactly as its preset`, `a track that
keeps its sound round-trips through the file`, `a kept sound plays the same after the
app's preset changes`, `bad voice data is refused with its path`, `an unknown node type
keeps the voice and plays the preset with a notice`, `a newer engine keeps the voice and
plays the preset with a notice`, `a sampler voice opens with the sampled-instruments
notice`, `a .gladmusic package opens its score read-only with the sampled-instruments
notice`, `setMaster keepSounds keeps every track's voice and removes them again`, `a file
without kept sounds is written as 2.0, with them as 2.1`, `a new preset on the only track
keeps the song keeping its sounds`, `a kept voice takes its own parameters in the panel and
in setTrackInstrument`, `the reader and the JSON Schema agree on kept voices`, `a voice needs
few buffers at once and no node nobody reads`, `a package reads its one score and never past
its declared size`, `a kept voice's parameter out of its range plays clamped with a warning`,
`music_read shows a kept voice's own parameters`, `one note's buffers stay under 256 MiB: a
longer note is cut`, `the 64 KiB of a voice are UTF-8 bytes`;
(`packages/music-core/tests/voice-check-lazy.test.ts`): `a file without kept sounds never
loads the voice check; one with them loads it on open`; (`apps/music/tests/names.test.ts`):
`the issue list explains a voice it cannot play`, `a kept voice's own parameter without a
label shows its name` (its slider moves freely when the voice gives no `step`). A score a
design or video stores (background music) goes through the same gate before it renders
(`openMusicFile`, `@gladoffice/music-core/file`), and Music's offline files include the
voice check and the package reader (`onUseAfterOpen`).
