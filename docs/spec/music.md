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
- [Music: command line, performance, release and acceptance](music/cli-and-acceptance.md)
  - <a id="command-line-and-mcp-phase-2"></a>[Command line and MCP (phase 2)](music/cli-and-acceptance.md#command-line-and-mcp-phase-2)
  - <a id="performance-measured"></a>[Performance (measured)](music/cli-and-acceptance.md#performance-measured)
  - <a id="out-of-scope-for-phase-1"></a>[Out of scope for phase 1](music/cli-and-acceptance.md#out-of-scope-for-phase-1)
  - <a id="beta-release"></a>[Beta release](music/cli-and-acceptance.md#beta-release)
  - <a id="acceptance-test-names"></a>[Acceptance (test names)](music/cli-and-acceptance.md#acceptance-test-names)
