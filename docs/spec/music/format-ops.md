<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: file format, operations, tracks, clipboard, harmonizer, check and arranger

Part of [music.md](../music.md).

## File format

`.gladmusic`, MIME `application/vnd.gladoffice.music+json`. A UTF-8 JSON document with
`"format": "gladmusic"` and `"schema": 2`: a small JSON envelope for the structure (meta,
global settings, form, tracks, master, sections) in which the notes, chords, bar marks
and auto patterns are compact text, **one string per track and bar** (owner decision,
2026-11-23, before the first public release: the JSON of one object per note event made a
large classical piece 1.77 MB). It stays plain text, so a person, an AI and git read it,
and every JSON tool still opens it. It is not a `.glad` kind: `.glad` belongs to the
artboard. It is in `textFormats` (`packages/platform/src/platform.ts`), so it is never
offered as plain text to rename. A score holds no binary media (samples are synthesized
from the instrument tables), so there is no container yet: a ZIP package for sampled
instruments is reserved for Beta (Kept instrument sounds, below).

**Schema 2: organised by bar** (owner decision, 2026-11-25, before the Alpha release). A
section's `bars` is a list of bar objects, one per bar, each holding its tracks' strings
and its own bar string. Schema 1 kept per-track lists parallel to the bar list, so a branch
that added a bar and one that added a track merged in git without a conflict into a file
the reader refused ("expected N entries, one per bar"). In schema 2 a bar holds everything
of that bar, so such a merge is a valid file (the new bar simply lacks the new track: a
full-bar rest), and the layout below makes it merge cleanly. Nothing was released before
schema 2, so the app reads no older schema: the repository's files were converted once by
`tools/gladmusic-schema1.mjs`, which stays only to convert outside deliveries (the
music library's import runs it on a schema 1 piece, docs/spec/music-library.md). The JSON
of one object per event that development used before schema 1 is not read either; the
feature groups of the score model keep the names Schema 2, 3 and 4 (score-model.md) only
as names, unrelated to the file's `schema`.

**One notation.** The event, bar and pattern strings below are also what the agent
surface prints and takes (`music_read`, `setBarNotes`; Op catalog): one grammar for the
file, the CLI, MCP and the in-app AI (owner decision, 2026-11-25).

**Versions.** Like `.gladdoc`, `.gladsheet` and the SVG editor, `.gladmusic` uses
`readVersion` from `@gladoffice/gladformat` ([Versions and extensions](../../format/README.md)).
`schema` is the major version. This version reads **2.2** (`FILE_MINOR` 2: curves of a track's volume and pan, a part's `transpose`, drum fills, clef changes, tablature; 2.1: a track's kept
sound, `instrument.engine` and `instrument.voice`, below; lyric versions; the common metadata
in `meta`, Song metadata below; a track's `part`) and writes the lowest version that holds the
song: 2.2 (`"minor": 2`) when a bar has a curve or a clef change, a track a `transpose` or `tab`, a note `strings` or the song `fills`, 2.1 (`"minor": 1`) when a track keeps its sound or names its part or the song has
`lyrics`, else 2.0 with
`minor` omitted.

- A higher major version is refused with the newer-file error every format gives
  (`NewerFormatError`, `format: "gladmusic"`; the shell words it, shell.md, A file of a newer
  version). For `"schema": 3`, its message is "This song was made with a newer GladOffice
  (file schema 3; this version reads 2). Update GladOffice to open it.". A lower major version gives
  "schema is not 2". A missing or non-integer schema gives "schema is not a number".
- An absent `minor` reads as 0. A negative or non-integer minor gives "minor is not a whole
  number of 0 or more".
- `schema` 2 with a `minor` above 0 opens with what this version does not know ignored:
  unknown keys anywhere and unknown marks in the strings (a mark that is not in this
  version's grammar; an unknown `name=value` token in a bar string). `readMusicFile` says
  so (`newer: {schema, minor}`). The editor shows "made by a newer GladOffice" and is
  read-only until the user saves a copy with Save As (Music editor, editor.md); the CLI
  reads, checks, renders and exports it, and `music apply` and `music conform --apply`
  refuse to write it back in place (`--out` writes this version's file elsewhere).
- At minor 0 (or below this version's minor) an unknown key or mark stays an error.
- The title is the file's own (`meta.title`); it is never taken from the file name, so
  renaming a file changes none of its bytes.

**Song metadata** (owner decision, 2026-12-03, Alpha). `meta` is the common metadata of
every format (docs/format/README.md, Common metadata; read with `readMetadata` from
`@gladoffice/gladformat/metadata`, every malformed value an error at `meta.<path>`) with
`title` required (at most 200 characters; like every common field, none that XML 1.0 cannot
hold, a control character or a lone surrogate, as MusicXML and the score PDF write it), plus
music's own `transcription` (docs/format/gladmusic.md, The song's
metadata). Nothing is released, so the reader reads only these fields: the earlier
`meta.composer` and `meta.source` object are unknown fields (owner decision, 2026-12-03), and
the repository's scores were rewritten. The metadata needs no `minor` of its own. The
model's `meta` is `MusicMeta` (`model.ts`); the reader and writer of `meta` are
`packages/music-core/src/file-meta.ts`. Tests (`packages/music-core/tests/file-meta.test.ts`):
`the common metadata round-trips in field order`, `the earlier composer and source object are
refused`, `a malformed meta field is refused with its path`, `a newer minor's unknown meta key
is ignored`, `a title XML cannot hold is refused`.

The envelope has a JSON Schema (2020-12), `gladmusicSchema()` in
`packages/music-core/src/file-schema.ts`, published at `gladoffice.com/schema/gladmusic.json`
(the current version) and `schema/gladmusic-2.2.json` (pinned). It checks the envelope's
structure and value types; the strings inside are checked by the grammar and the gate. The
schema is also kept as data in `packages/music-core/src/file-schema.json`
(`bun run gen:gladmusic-schema`), which the site build publishes: the schema's code reaches
packages Node cannot load while Vite loads its config. `FILE_SCHEMA` and `FILE_MINOR` live in
`file-version.ts`, which has no imports, for the same reason.

Tests (`packages/music-core/tests/file-version.test.ts`): `a newer major is refused and an
older schema is refused`, `gladmusic refuses and accepts versions exactly as readVersion does`,
`a newer minor opens with unknown keys and marks ignored and says
so`, `unknown keys stay errors at minor 0`, `the JSON Schema accepts every library piece
and the spec's examples and refuses a broken envelope`, `file-schema.json is the generated
schema`, `a bar added on one branch and a
track added on another merge in git into a valid file`; (`tools/tests/gladmusic-schema1.test.mjs`):
`the converter turns a schema 1 file into schema 2 with the same score`.

- `readMusicText(text)` (`packages/music-core/src/file-text.ts`) turns the text into the
  score model, `writeMusicText(doc)` writes it; `parseMusicFile(bytes | text)` reads and
  then runs the strict gate below, and `serialize(doc)` / `serializeText(doc)` write.
  `readMusicText(writeMusicText(doc))` deep-equals `doc` for every score the gate accepts,
  and `parseMusicFile` then `serializeText` gives the same bytes. Empty containers that
  mean the same as none (a bar's `chords: []`, an empty `patterns` or section `mix`, an
  empty `slur`) and a lyric's `verse: 1` are written as absent (its `version` never is).
- `parseMusicFile` is the strict gate: text that does not follow the grammar below,
  unknown keys (outside `extensions`, below), wrong types, an unknown `format`, a `schema` other than 2 (Versions), a bar key
  that is not a track or `bar`, a section `patterns` id that is not an auto track, duplicate ids, `form` naming an unknown section, a duration
  outside the allowed set, a tuplet group that does not close, a tie on a rest, a grace note that is a
  rest, tied or starts a tuplet, an ornament without the auxiliary its type needs,
  `hairpinText` without a starting hairpin, a two-note tremolo with no following
  event in its voice, `tempoAt` positions that are not increasing inside the bar, a
  `chordVel` whose length differs from `chord`'s, `pedalAt` positions that are not
  increasing inside their event, a lyric on a rest, two lyrics of one version and verse on a
  note, a note's lyrics out of order, a lyric of a version not in `lyrics`,
  a `blend` on a rest, a grace note, a single pitch or with `chordVel`, a chord beat
  past its bar's time signature, or a pattern
  that does not fit its role, all throw
  `MusicFileError` with the path in the score model (`sections[0].bars[3].notes.melody[2].dur`);
  a grammar error names the string in the file (`sections[0].bars[3].melody`) and the
  token. Values that are
  well-formed but questionable (a bar that is not full, a note out of an instrument's
  range, an unknown chord symbol, a parameter out of range, an instrument preset or a
  parameter name this version does not have: Renamed and removed instruments, below) open,
  and `check` reports them.
- **Renamed and removed instruments** (owner decision, 2026-11-30). A file keeps opening
  after a later version renames or removes an instrument preset or one of its parameters;
  reading is tolerant, the ops stay strict (`setTrackInstrument` takes only today's
  presets and their parameters, and refuses `params` on a track whose preset this version
  does not know: choose a preset first). The model keeps the file's instrument object as
  written, so a save loses nothing and the change can be undone by hand.
  - _Renames_: `PRESET_RENAMES` (old preset name → new) and `PARAM_RENAMES` (per preset,
    under its current name: old parameter name → new), in
    `packages/music-core/src/preset-compat.ts`, are applied by `readMusicFileText` before
    the gate: the track opens as the new preset with its parameters under their new
    names, and is saved so. A parameter whose new name the file also holds keeps both as
    written (the new name wins). Both tables start empty: no preset or parameter was
    renamed in git history before Alpha (2026-11-30), and formats need no compatibility
    before Alpha. When renaming a preset or a parameter after Alpha, add `old: 'new'` to
    the table in the same change, never reuse an old name for another sound, and keep the
    entry for good.
  - _Unknown preset_ (removed, or a newer version's): the name is kept as written with its
    `params` (docs/format/README.md, Names from a growing list) and the track plays as its
    fallback (`fallbackPreset`, `playedTrack`): the preset `REMOVED_PRESETS` names for it
    (when removing a preset after Alpha, add `old: 'nearest'`, a preset of the same family,
    in the same change), else the preset a new score's track of its role has (pad `pad`,
    arpeggio `pluck`, bass `bass`, drums `kick`), else, for a notes track, the piano. The
    file's own parameters do not play. `check` reports `unknown-preset` (warning; `preset`
    the written name, `value` the fallback): "preset “X” is not known here; the track
    plays as Y". The panel shows no parameter sliders for such a track until a preset is
    chosen.
  - _Unknown parameter_ of a known preset: kept as written in `instrument.params` and
    written back (after the preset's own, in the writer's order), but left out of the
    effective parameters (`effectiveParams`): it does not play, and it plays again if a
    later version brings the name back. `check` reports `unused-param` (warning;
    `preset`, `parameter`): "parameter “X” of preset Y is no longer used".
  - The editor lists both in its issue list (Check), the CLI's `music check` reports them,
    and the music library's gate refuses a delivery that has them (music-library.md,
    Gate).
  - _A value out of its range_ (owner decisions, 2026-11-30): an instrument parameter, the
    tempo (the song's, a bar's `tempo`, `tempoAt` or ramp target), a track's gain, pan or
    reverb send, the reverb or a master setting. The file opens and keeps the value as
    written; it plays clamped to its range (`clampTo`: instrument parameters in
    `effectiveParams`, the mix, reverb and master in `playedScore`, which the renderer
    applies, the tempo in the arranger), and `check` reports `param-range` as a warning,
    measured on the written value. The tempo plays as written from 10 to 1000 BPM
    (`playedBpm`), wider than the editor's 20 to 300: the classical library writes 10 to
    550 and a bar's `tempo` takes up to 1000, so `check` warns outside 20 to 300 while only
    a tempo past 10 to 1000 (such as 0) plays clamped. The editor's player plays it. Only a value
    that is not a finite number (which the file gate already refuses, so only a score
    changed in memory can hold one) is a `param-range` error and keeps the player from
    synthesising until it is corrected (editor.md). Tests
    (`packages/music-core/tests/preset-compat.test.ts`): `a parameter out of range plays
clamped to the range, and the file keeps its value`, `a tempo out of range plays
clamped, and the file keeps its value`, `a track mix out of range plays clamped, and the
file keeps its value`, `a reverb setting out of range plays clamped, and the file keeps
its value`, `a master setting out of range plays clamped, and the file keeps its value`;
    (`apps/music/tests/player.test.ts`): `the player plays a score whose settings are out
of range`, `a setting that is not a number blocks synthesis and recovers after
correction`.

  Tests (`packages/music-core/tests/preset-compat.test.ts`): `a file with a parameter the
preset no longer has opens, drops it and says so`, `a file with a renamed preset opens
as the new preset`, `a file with a renamed parameter opens with the new name`, `a file
with a removed preset opens as the nearest preset, keeps its name and says so`, `an
unknown preset falls back by role: the role's preset for an auto track, the piano for
notes`, `setTrackInstrument stays strict for new writes`;
  (`apps/music/tests/names.test.ts`): `the issue list explains an unknown preset and an
unused parameter`.

- **Lyric versions** (owner decision, 2026-12-03, replacing the lyric lines of 2026-12-01;
  docs/format/gladmusic.md, Lyric versions). A song's words come in versions: the song's
  optional `lyrics` (`MusicDoc.lyrics`, written after `global`) is `{default, versions}`,
  each version `{lang, name?}` under a short stable id, and every `Lyric` names its
  `version`. Each version has its own verses 1 to 8. `lyricVersionsProblem`
  (`lyric-versions.ts`) checks `lyrics` in the reader and in the version ops alike: 1 to 32
  versions, an id of 1 to 24 letters, digits and hyphens, a short BCP-47 `lang`, an
  optional `name` of 1 to 64 characters, known fields, and a `default` that is one of the
  versions; a bad one refuses the file with its path (`lyrics.default: "fr" is not one of
the versions`). The reader also refuses a lyric whose version is not in `lyrics` (and a
  lyric in a file without `lyrics`), two lyrics of one version and verse on a note, and a
  note's lyrics out of order (by version in `versions` order, then verse), so a file reads
  and writes back byte for byte. It is 2.1: written with `"minor": 1`, refused below it
  (and by the JSON Schema). Nothing was released before, so there is no `lyric=` without a
  version and no converter: the repository's seven library songs with words were regenerated
  once (2026-12-03, a job script, not kept): `classical-liliuokalani-aloha` has `haw` (its
  verse 1, the default) and `en` (its old verse 2, the translation), the German Lieder `de`,
  the English songs `en`, and `classical-hill-happy-birthday` its 14 versions
  (music-library.md, Lyrics in the interface language). Exports write the default version
  (MusicXML with `xml:lang` on each `<text>`, the score's PDF and images; MIDI carries no
  words, as before, and says so); the MusicXML import makes one version per `xml:lang` (`und`
  for lines without one) and ABC keeps all versions through comments (untagged words use `und`). Tests (`packages/music-core/tests/lyric-versions.test.ts`):
  `a song without lyrics has no lyrics and stays 2.0`, `lyric versions round-trip and make
the file 2.1`, `bad lyrics refuse the file with their path`, `a lyric of an unknown version
is refused`, `two versions of one note keep their order`, `MusicXML writes the default
version with its language and reads each language as a version`.
- **Kept instrument sounds** (owner decision, 2026-11-30; music.md, Instrument sounds as
  data). A track's `instrument` may hold `engine` (the voice engine version, a whole number
  1 to 1000) and `voice` (the full voice description); both or neither. The model keeps
  them as written (`Track.instrument.engine`, `.voice`); `writeMusicText` writes them after
  `params`, the voice's numbers and that track's `params` exactly as JSON writes them (not
  rounded to six decimals: a kept voice's step may be finer), and the file's
  `"minor": 1` when any track has them.
  - _Reading_ (`readMusicFile`, after the zod gate): a kept voice in a file below
    `"minor": 1` is refused (`a kept instrument sound needs "minor": 1`), as the JSON Schema
    refuses it, and the schema also requires `engine` and `voice` together. `validateVoice`
    (`synth/voice-check.ts`) checks a voice of this engine strictly and throws
    `MusicFileError` with the path (`tracks[2].instrument.voice.nodes[1].cutoff: 30000 is
outside 1-24000`). A voice of a newer `engine` is checked only for its size (an object
    of at most 64 KiB of JSON, nested at most 8 deep). A voice with an unknown node type or
    a `sampler` node is checked for its structure (ids, inputs, sizes) but not that node's
    fields. The check loads on use (pitfall 9, first-open budgets): a score with no kept
    voice, every 2.0 file and every library piece, never loads it. `readMusicFile` of a score
    that keeps one throws `VoiceCheckNotLoaded` until `loadVoiceCheck()` has run;
    `openMusicFile` (what the editor opens with) loads it when the score needs it and reads
    again; the CLI and `readMusicPackage` import it. A song whose sounds are kept in this
    session never opened with them, so the editor's Save loads it before reading the score
    back. The read at the end of a batch leaves kept voices out, as no op writes one, so it
    needs no check. Tests
    (`packages/music-core/tests/voice-check-lazy.test.ts`): `a file without kept sounds never
loads the voice check; one with them loads it on open`;
    (`packages/music-core/tests/voice-check-stretch.test.ts`): `music ops stretchRhythm
doubles a song that keeps its sounds in a fresh session`; (`apps/music/tests/keep-sounds-save.test.ts`):
    `saves a new song after Keep the instrument sounds is turned on`.
  - _Playing_ (`trackVoice`, `synth/voice-render.ts`): a playable kept voice plays with the
    track's `params`, defaults from the voice's specs, each value clamped to its spec's
    range; else the track's preset plays as before (`playedTrack`, `effectiveParams`). A
    playable kept voice also plays for a preset name this version does not know, so no
    `unknown-preset` is reported for it. A segment's and an event's cache keys hold the
    kept voice, so two tracks of one preset with different voices never share a render;
    the random seeds still come from the preset name, so a kept voice sounds exactly as
    its preset did.
  - _Check_: `voice-unplayable` (warning; `value` the reason `sampler`, `node` or `engine`,
    `preset` the preset that plays instead): "this file uses sampled instruments, which
    this version cannot play yet; the track plays as Y", "the kept sound uses “X”, which
    this version does not have; the track plays as Y", "the kept sound needs a newer
    GladOffice (engine N); the track plays as Y".
  - _The package_ (reserved for Beta): bytes that start with the ZIP local header `PK\3\4`
    are a package (`isMusicPackage`). `readMusicFile` refuses it; `readMusicPackage`
    (`@gladoffice/music-core/package`, its own module, so the unzipper loads only when a
    package is opened) finds exactly one `score.gladmusic` in the central directory (two
    are refused), at most 64 MiB stored and declared, and inflates it alone in 64 KiB slices,
    stopping as soon as it passes its declared size (nothing else is opened, the samples
    included), then reads it through the same gate and says so (`packaged: true`); the
    editor opens it read-only until Save As with the notice "This song uses sampled
    instruments, which this version cannot play yet…", and the CLI refuses to write it back
    in place, also through a link to it, as for a newer minor version. A package without that entry is refused ("not
    a .gladmusic package: it has no score.gladmusic").
  - Tests: music.md, Instrument sounds as data.

- **Unknown fields and `extensions`** (owner decision, 2026-11-24; the same rule as
  `.glad`). A key the format does not define is refused, and the error names its path
  (`sections[1].extra: unknown field`), except inside an `extensions` object, which the
  envelope, a track and a section may hold. Any JSON object there is kept verbatim on the
  model (`MusicDoc.extensions`, `Track.extensions`, `Section.extensions`) and written back
  on save as the object's last key, in the writer's layout (an object that fits in 96
  characters on one line, numbers exactly as JSON writes them, not rounded); an empty
  `{}` is kept too. It is never interpreted or validated beyond being a JSON object: no
  op, render, check or export reads it, and the ops carry it through untouched; a
  section or track copied by `duplicateSection` or `duplicateTrack` takes a copy of its
  `extensions`. The interchange formats (MusicXML, MIDI, ABC) and the clipboard, which
  copies bars and notes, never sections or tracks, do not carry it. A new field the
  format itself defines later raises `minor` (or `schema`, when an older reader must not
  open it at all); it never goes into `extensions`.
- A score has at most 4096 bars per section (the library's longest is 943), 64 sections and 256 form entries;
  a track writes at most 1,024 events in a bar, all voices together (a voice of 64ths over the
  longest bar; 256 until 2026-12-24, which refused real bars), and the refusal names the bar
  (`music parse opens a bar of 1,024 events and names the bar of one more`);
  structural ops reject growth past these shared file limits atomically, including
  the form entry appended when a section is added or duplicated.

### The envelope

Keys in this order, two spaces of indent. An object or array that fits in 96 characters
with its indent and key is on one line; an array that does not has one element per line,
each on one line however long (a track, a deviation). A bar object always opens up, one
key per line, each string on its line however long: its tracks' strings in the track
order, then `"bar"`, always written (`""` for a bar without chords or marks). So a change
to one track in one bar is a one-line diff, a new track adds a line to each bar that
holds it and changes none, and a new bar adds lines between two bars (at a section's end it
also turns the last `}` into `},`), which no track's line touches: git merges a bar
added on one branch with a track added on another without a conflict. The example is byte for
byte what the writer writes for a tiny song built in the test (`envelopeSong` in
`packages/music-core/tests/file-text.test.ts`), `extensions` included at all three levels.

<!-- prettier-ignore -->
```json
{
  "format": "gladmusic",
  "schema": 2,
  "synth": 1,
  "meta": {"title": "Ode", "authors": [{"name": "L. van Beethoven", "role": "composer"}]},
  "global": {"bpm": 112, "key": "D major", "timeSig": [4, 4]},
  "seed": 7,
  "form": ["a", "a"],
  "tracks": [
    {"id": "melody", "name": "Violin", "kind": "notes", "instrument": {"preset": "violin", "params": {}}, "mix": {"gainDb": 0, "pan": 0, "reverbSend": 0.2, "mute": false, "solo": false}, "extensions": {"com.example.notes": {"colour": "#c04040"}}},
    {"id": "kick", "name": "Kick", "kind": "auto", "role": "drums", "pattern": "drums steps=0.9,0,0,0,0.7,0,0,0,0.9,0,0,0,0.7,0,0,0", "instrument": {"preset": "kick", "params": {}}, "mix": {"gainDb": -3, "pan": 0, "reverbSend": 0, "mute": false, "solo": false}}
  ],
  "master": {
    "reverb": {"decay": 1.8, "preDelayMs": 20, "damping": 0.5, "wet": 0.18},
    "driveDb": 1.6,
    "gainDb": 0,
    "limiter": true
  },
  "sections": [
    {
      "id": "a",
      "name": "Theme",
      "bars": [
        {
          "melody": "F#4/4;mf;(1 F#4/4 G4/4 A4/4",
          "bar": "D A@3"
        },
        {
          "melody": "A4/4 G4/4 F#4/4 E4/4;1) v2: D4/2 C#4/2",
          "kick": "silent",
          "bar": "D A@3 repeatEnd=2"
        }
      ],
      "extensions": {"com.example.notes": {"rehearsed": true}}
    }
  ],
  "extensions": {"com.example.notes": {"revision": 3}}
}
```

- `meta`, `global`, `seed`, `form` and `master` are the score model's (score-model.md);
  `minor` follows `schema` when a file has one (Versions, above).
- A track is the model's track, except that an auto track's `pattern` is a pattern
  string (below). A track's id is never `bar`.
- A section is `id`, `name`, then its own `patterns` (pattern strings), `mix` and
  `cutTails` as in the model, then `bars`: one bar object per bar; their number is the
  section's bar count. In a bar object:
  - a notes track's id holds its event string (below) for the bar; `""` is a bar that
    holds the track with no events; a track the bar does not hold is left out (a full-bar
    rest);
  - an auto track's id holds the bar's pattern override as a pattern string (below); a
    bar that does not override the track leaves it out;
  - `bar` holds the bar string (below).
- The envelope, a track and a section end with their `extensions` when they have one
  (Unknown fields and `extensions`, above).

### Bar strings

Tokens separated by one space, in this order: the changes at the bar's start, the chord
symbols, the marks at its end. An empty string is a bar with none.

| Token                        | Model                                                   |
| ---------------------------- | ------------------------------------------------------- |
| `key=TEXT`                   | `key` (`key={B minor}`)                                 |
| `timeSig=3/4`                | `timeSig`                                               |
| `partial=96`                 | `partial` (ticks, 192 a whole)                          |
| `tempo=96`                   | `tempo` (BPM)                                           |
| `ramp=80:4`, `ramp=80:4:96`  | `ramp` (BPM : bars, then `at` in ticks when it has one) |
| `tempoAt=96:100,144:90`      | `tempoAt` (tick : BPM, …)                               |
| `segno` `coda` `repeatStart` | the flags                                               |
| `ending=1,2`                 | `ending`                                                |
| `SYMBOL` or `SYMBOL@BEAT`    | a chord at beat 1, or at `BEAT`; in their stored order  |
| `repeatEnd=2`                | `repeatEnd`                                             |
| `fine` `toCoda`              | the flags                                               |
| `jump=dc` `jump=ds`          | `jump`                                                  |

A token that is none of the marks is a chord symbol; a symbol that would read as a mark
or holds a character outside bare text is braced (`{coda}`, `{N.C. 2}@3`).

### Event strings

The events of one notes track in one bar, separated by one space: voice 1's first, then
each other voice's after `v2:` … `v8:`, each voice in its order (grace notes where they
stand). An event is one token with no space outside braced text:

```
event   = pitches "/" dur [tie] ["@" vel] *(";" mark)
pitches = "r" | pitch *("+" pitch)        ; r: a rest; pitch first, then chord, in order
pitch   = letter [accidental] octave      ; C4 = 60, B#3 = 60, C-1 = 0; # ## b bb
dur     = base *2"."                      ; 1 2 4 8 16 32 64, one or two dots
tie     = "~" [pitch *("+" pitch)]        ; ~ ties every pitch, ~E4+G4 only those
vel     = number                          ; 0 to 1; none: 1
```

Pitches are spelled as the bar's key spells them (`pitchName`, the names `music_read`
shows); any spelling of a pitch reads. A scale note takes its scale name; in a minor key
the raised sixth and seventh (melodic and harmonic minor) take the scale letter raised,
so D minor writes C♯ and B♮, G minor F♯ and E♮, G♯ minor F𝄪 (2026-12-11 trial: D minor
showed C♯ as D♭); any other note takes sharps in a sharp key and flats in a flat key.

A note written another way keeps its spelling (2026-12-24, Purcell's G minor written as B♭
major, whose F♯ was shown and saved as G♭): `NoteEvent.spelled` holds the event's pitch
names that are not the key's, such as `["F#4"]`; the file, `music_read`, the score and the
MusicXML and ABC exports write them. A pitch stays a MIDI number: a name only says how that
pitch is written, and a name of none of the event's pitches says nothing. The file has no
field for it: it writes the name, which every reader of 2.0 reads, so there is no newer
minor, and a score without such a note is written as before. An older GladOffice shows the
note by the key and saves it so. An op keeps a name it is given (`setNote`, `insertNote`,
`insertGrace`, and `setBarNotes`, whose text is the file's); a MIDI number takes the name the
note has for that pitch, else the key's. A move by semitones drops the spelling, and a new key
drops it in the bars whose key changes.

**Respelling** (2026-12-30). `respellNotes {section?, bar?, toBar?, track?, voice?, byKey?}`
names the notes that are neither in the bar's scale nor a minor key's raised sixth or seventh
from their context, in place of the names they had. The chord symbol sounding there decides
first (B♭7 in D major gives B♭ and A♭). Else each of the notes heard just before and after it, in
every pitched track, gives the letter the note would have were that one the keynote (C D♭ D E♭ E F
F♯ G A♭ A B♭ B), and most letters win; a semitone step of its own voice weighs in: up to the next
note or down from the one before asks for a sharp, the other way round for a flat. In 181 classical
pieces of the library whose names are the score's, 88 % of the chromatic notes get the score's name;
the key's side alone gives 82 %. Never a double accidental; a tied note keeps the name it began
with, over a bar line past the bars named too; a name the user gave one of the key's own notes
stays. `byKey: true` gives the key's own names again. Drum tracks are left out. A MIDI import and a
hummed or recorded melody, whose notes come without names, are named so. Nothing else respells: opening, drawing, saving, MusicXML, ABC and the other ops keep the names there
are, so `addNotesAt` and a MIDI keyboard still write the key's own name beside notes the user
has named. In the editor the bar menu's "Respell accidentals" does it for the menu's bar, or
the selected bars when it is one of them, in every notes track.
Tests: `context-spelling.test.ts`.

Steps and ornaments go from the letter the note is written on, the key's or its own: in D
minor C♯ a diatonic step up is D♯ (its offset from the key signature kept), a trill on C♯ goes
to D and a mordent to B♭; in B♭ major a kept F♯ steps up to G♯, a name it keeps too, and its
trill goes to G. A stepped note keeps the name the step gave it where that is not the key's, also
from a note the key names itself (B♭ major's B♮ steps up to C♯, not D♭), so as many single steps
back end on the note they began on. A number is written as JSON writes it, rounded to
six decimals, and read only in JSON's number syntax (`-?(0|[1-9][0-9]*)(.[0-9]+)?`, then
an optional exponent): `0x10`, `.5`, `+1`, `01` or `Infinity` is a grammar error. A
whole number (a voice, a duration, a tuplet, a slur, a verse, a beat, a tremolo, an
ending) is the same syntax without fraction or exponent, so it has no leading zero.

| Mark                                                                       | Model                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------ |
| `3:2/8`                                                                    | `tuplet` (n : m / unit) on a group's first event |
| `acciaccatura` `appoggiatura`                                              | `grace`                                          |
| `staccato` `accent` `tenuto` `fermata` `staccatissimo` `marcato`           | `art`, one mark each, in order                   |
| `pppp` … `ffff`, `sf` `sfz` `sffz` `fz` `rf` `rfz` `fp` `sfp` `sfpp` `fzp` | `dyn`                                            |
| `hairpin=cresc` `hairpin=dim` `hairpin=end`                                | `hairpin`                                        |
| `pedal=down` `pedal=up` `pedal=change`                                     | `pedal`                                          |
| `1)` … and then `(1` …                                                     | `slur.end`, then `slur.start`, each in order     |
| `hairpinText=TEXT`, then `dashes`                                          | `hairpinText`                                    |
| `trem=3`, `trem=1,pair`, `trem=2,unmeasured`                               | `trem`                                           |
| `orn=trill,upper=E5,line`; `lower=`, `accUpper=-1`, `accLower=`            | `orn` (auxiliaries as pitches)                   |
| `pizz` `arco`                                                              | `tech`                                           |
| `ottava=8va` (`8vb` `15ma` `15mb` `end`)                                   | `ottava`                                         |
| `words=TEXT`, one mark per word entry, in order                            | `words`                                          |
| `rehearsal=TEXT`                                                           | `rehearsal`                                      |
| `arp=up` `arp=down`                                                        | `arp`                                            |
| `chordVel=0.5,0.62`                                                        | `chordVel`                                       |
| `strings=2`, `strings=5,4,0`                                               | `strings` (Tracks › Tablature)                   |
| `pedalAt=48:up,96:down`                                                    | `pedalAt` (ticks into the event : pedal, …)      |
| `soundLevel=0.55`                                                          | `soundLevel` (score-model.md, Played tempo)      |
| `lyric[en]=Twin-`, `lyric[en]2=-kle_`, one per version and verse, in order | `lyric` (below)                                  |
| `blend`                                                                    | `blend`                                          |

A lyric is `lyric[ID]=` (verse 1 of version `ID`) or `lyric[ID]N=` (verse N, 2 or more),
then the syllable; verse 1 has the one spelling, so `lyric[en]1=` (or `lyric[en]02=`) is not
a mark, and neither is `lyric=` without a version: a leading `-`
for `middle` and `end`, a trailing `-` for `begin` and `middle`, then `_` for `extend`
(`Twin-` begin, `-kle-` middle, `-kle` end, `star` a whole word, `star_` a held word).

**Text.** `TEXT` (a key, a chord symbol, words, a rehearsal mark, a hairpin's words, a
lyric's syllable) is written bare when it has no space and none of `{ } \ ; , = @`
(and, for a syllable, does not start with `-` or end with `-` or `_`); otherwise it is
braced, `{Allegro, ma non troppo}`, with `\}` and `\\` inside.

### Pattern strings

An auto track's pattern (`Track.pattern`, a section's or a bar's override) is its role,
then its fields as `name=value` in the model's order; `silent` is `null` (the track is
silent there). Pitches here are MIDI numbers, lists are comma-separated.

```
silent
pad low=48
arp low=55 rootLow=43 order=0,1,2,1 rate=8 velocities=0.8,0.6,0.7,0.6
bass low=36 hits=0:1:0,2:1:7          ; beat : dur : interval, beats in quarters
drums steps=0.9,0,0.4,0 pitch=42      ; pitch only when stored
```

### Examples

```
"C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)"        a slurred phrase from mf
"C4+E4+G4/2;arp=up r/4 G3/4~"                a rolled chord, a rest, a tied G
"D5/16;acciaccatura C5/4 r/2."               a grace note before C5
"E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4"  a triplet; voice 2 under it
"A4/2;lyric[en]=Hal-;lyric[en]2=Glo- A4/2;lyric[en]=-le-;lyric[en]2=-ry"   two verses
"r/1;words={Allegro, ma non troppo}"         a tempo word on a whole rest
```

Tests (`packages/music-core/tests/file-text.test.ts`): `the compact format writes the
spec's example and reads it back`, `every event field round-trips through an event
string`, `bar strings round-trip every bar mark and braced chord symbols`, `pattern
strings round-trip every role and silent`, `text with spaces, braces and backslashes is
braced and escaped`, `a grammar error names the bar string and the token`, `pitches are
spelled in the bar's key and any spelling reads`, `a JSON score of the old layout is
refused`, `the spec's envelope example is exactly what the writer writes`, `numbers are
JSON numbers and other number text is refused`, `a lyric of verse 1 is lyric[en]=, and
lyric[en]1= and lyric= are refused`, `a tie on a rest is refused`;
(`packages/music-library/tests/compact-format.test.ts`): `every library piece and fixture
reads back deep-equal from its own text`.

## Op catalog

`applyMusicOps(doc, ops) → { doc, summary } | { failure }` in `packages/music-core/src/ops.ts`
is the only way to change a score. The editor's UI, the in-app agent and the phase 2 CLI
and MCP server all call it. The batch is atomic: the first rejected op returns
`{ index, op, error, reason, usage? }` and the input is untouched. The result is a new score
in which every bar the batch left as it was is the input's own bar object, so a score is never
written into once made: the undo steps of a long score share their bars (thirty steps of the
fourth movement of Beethoven's Ninth held 390 MB, now 3), and what the editor
worked out from a bar still holds (2027-01-01). Test (`packages/music-core/tests/ops.test.ts`):
`music ops keep the bars a batch leaves as they were, and never write into the score given`.
`musicOpCatalogBody()`
describes the ops for the agent's tool schema (`schemaOpsArray`) and the guide.
The canonical names are camelCase. The same apply input accepts the former snake_case
names through the shared op aliases. CLI and MCP answers report the canonical names in
`detail.aliased`.

A chord symbol typed in lower case is kept with its root and its slash bass in upper
case (`normalizeChordSymbol`: "am" → "Am", "bbm7/f" → "Bbm7/F"; owner decision #38,
2026-11-14), so the score never shows "am" beside "Am". Test
(`packages/music-core/tests/ops.test.ts`): `setChord writes the root and the bass in
upper case`. "N.C." (no chord; also typed "nc" or "n.c.") is a symbol too: the accompaniment rests
from there to the next chord, and the check passes it, as imported lead sheets hold it. Test
(same file): `N.C. is a chord symbol: setChord writes it, the check passes it, the accompaniment
rests`.

Addresses: `section` is a section id, `bar` and `note` are 1-based. `track` defaults to the
first notes track; `voice` (1 or 2) to 1, and `note` counts the events of that voice
(rests and grace notes count). A pitch is a MIDI number or a note name (`"F#5"`); a
duration is `{base, dots?}` or the short form `"4"`, `"8."`, `"16"`, `"32"`, `"4.."`.

| Group      | Ops                                                                                                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| notes      | `setBarNotes`, `setNote`, `insertNote`, `deleteNote`, `transpose`, `moveNotes`, `addNotesAt`, `reshapeNotes`, `respellNotes`, `addTuplet`, `removeTuplet`, `insertGrace`, `deleteVoice` |
| expression | `setExpression` (dynamic, hairpin, pedal, articulations of an event)                                                                                                                    |
| lyrics     | `setLyric`, `setLyrics`, `addLyricVersion`, `renameLyricVersion`, `deleteLyricVersion`, `selectLyricVersion`                                                                            |
| clipboard  | `paste`, `deleteNotes`, `clearBars`                                                                                                                                                     |
| harmony    | `setChord` (validated with tonal, root and slash bass written in upper case: "am" is stored as "Am"; `null` removes), `harmonize`                                                       |
| structure  | `setBar` (key, time, tempo, ramp, repeats, ending), `addBar`, `deleteBar`, `duplicateBar`, `addSection`, `renameSection`, `deleteSection`, `duplicateSection`, `setForm`                |
| tracks     | `addTrack`, `deleteTrack`, `duplicateTrack`, `moveTrack`, `setTrackName`, `setTrackTab`, `freezeTrack`                                                                                  |
| sound      | `setTrackInstrument`, `setTrackMix`, `setSectionMix`, `setTrackPattern`, `setAccompanimentStyle`, `setMaster`                                                                           |
| song       | `setGlobal` (bpm, key, time signature, drum fills), `setMeta`, `transposePiece`, `stretchRhythm`                                                                                        |

- Lyric versions (owner decision, 2026-12-03; File format › Lyric versions):
  `addLyricVersion {lang, name?, id?, copyFrom?}` adds a version (its id `id`, else its
  language in lower case, `de`, then `de-2` … when taken), copying every syllable of
  `copyFrom` when given; the song's first version becomes its default. `renameLyricVersion
{version, name?, lang?}` changes a version's label (`name: null` removes it) or language.
  `deleteLyricVersion {version}` removes a version and all its syllables; when it was the
  default, the first one left becomes the default, and the song without versions has no
  `lyrics`. `selectLyricVersion {version}` makes a version the default: the one the score
  shows and exports write. Each is checked as the reader checks `lyrics`; the id never
  changes.
- `setMeta {title, description, keywords, authors, license, licenseText, source, language}`
  (owner decision, 2026-12-03): sets the song's metadata with the common field names and the
  checks of every format's `setDocumentInfo` (`readMetadata`; docs/spec/document-info.md, CLI
  and MCP): a field given replaces its value, `""` or `[]` removes it, the others stay.
  `title` is checked as the reader checks it (at most 200 characters, none that XML 1.0
  cannot hold). `transcription` is not an op field: only an import writes it. Tests
  (`packages/music-core/tests/file-meta.test.ts`): `setMeta sets and removes the common
metadata`, `setMeta refuses a malformed field as setDocumentInfo does` (a title with a
  control character too).
- `setMaster {keepSounds}` (owner decision, 2026-11-30; music.md, Instrument sounds as
  data): `true` gives every track whose preset this version has, and that keeps no voice
  yet, its preset's resolved voice and `engine`; `false` removes every track's kept voice.
  When the song kept its sounds before a batch (a track kept a voice) and the batch does not
  turn it off, the batch ends by giving the same to every track that keeps none (a new
  track, a track with a new preset, the only track's new preset included), so the song keeps
  all its sounds or none. `setTrackInstrument` with a `preset` replaces the instrument and so
  its kept voice, and takes that preset's parameters; with `params` alone it takes those of
  the track's playable kept voice, else of its preset (`instrumentSpecs`, which the panel's
  sliders show too).
- `setBarNotes {section, bar, track?, voice?, notes}` writes whole bars from the text
  `music_read` prints for a track's bar (owner, 2026-11-18; audit M1): `notes` is the
  text after `t1: ` on a bar's line, and `|` starts the next bar (a `|` inside braced
  text `{…}` is not a bar line), so `"G4/4 B4/4 D5/4 B4/4 | C5/2 r/4 G4/4"` writes bars
  `bar` and `bar + 1`. One notation (owner, 2026-11-25): the op's text and `music_read`'s
  are the file's event grammar (`docs/format/gladmusic.md`, Event strings; above), read
  with `readEvents` and printed with `writeEvents`, so velocities (`@0.8`), partial ties
  (`~E4`), `chordVel`, `pedalAt` and `arp` go through as well, and read → text →
  `setBarNotes` → read gives the same text and the same events. For example
  `"C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)"`, `"D5/16;acciaccatura C5/4 r/2."`,
  `"E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4"`. Pitches are note names only (any
  spelling reads); a lyric's hyphens are written as the file writes them (`lyric[en]=Twin-`,
  `lyric[en]=-kle`), and its version must be one of the song's. Spaces between events may be repeated.
  Without `voice`, a bar's text replaces every voice of the track in that bar (events
  after `v2:`… go to their voice, as read prints them); with `voice`, only that voice is
  replaced and the text has no `v2:` segment (one is refused). Each voice must fit its
  bar (the bar's own length: time signature or pickup): a shorter voice is filled with
  rests to the bar line, a longer one is refused with how many beats were free (`bar 2:
G4/2 needs 2 beats, 1 beat is free`). A text running past the section's last bar, an
  empty bar between `|`, a grammar error (an unknown pitch, duration or mark) and an
  unclosed tuplet are refused; every refusal names the field (`notes`) and the bar,
  counted from the op's `bar`, with the grammar's message (what was given and what was
  expected). The summary counts the bars and events written.
  Tests (`packages/music-core/tests/bar-notes.test.ts`): `music_read prints each bar's
events as the file writes them`, `setBarNotes reads the file grammar's examples,
velocities and partial ties`, `setBarNotes refuses a voice segment with the voice
option`, `music score text round-trips through setBarNotes over library pieces`.
- `duplicateBar {section, bar, toBar?}` copies the bar (or the run of bars up to
  `toBar`, as one block) right after itself (after `toBar`). A copy keeps its bar's time
  signature and key: a copy that would otherwise follow a change of either inside the
  block gets its own `timeSig` or `key` (coordinator, 2026-12-04, from Codex review r6:
  bars 1 and 2 of a 4/4 bar with a tempo on beat 4 followed by a 2/4 bar, duplicated,
  read the copy of bar 1 in 2/4 and wrote a score that no longer opened). Tests
  (`packages/music-core/tests/ops.test.ts`): `duplicateBar copies a run of bars as one block`;
  (`packages/music-core/tests/bar-length-tempo.test.ts`): `music ops duplicating bars keeps
their time signature and key, so the copy opens`.
- `transpose {section, bar?, note?, toBar?, toNote?, steps? | semitones?}` moves a range:
  `steps` moves diatonically in the key (the letter moves, the key signature's accidental
  applies, a chromatic note keeps its offset from the key), `semitones` chromatically.
- `setGlobal` with a new time signature re-fills every bar it governs (bars after a
  `timeSig` change in their section keep theirs): events past the new bar length are
  cut, a shorter bar is padded with rests, drum steps are cut or padded. A new key does
  not move notes; `transpose` does (in each bar's own key).
- `setBar {section, bar, key?, timeSig?, partial?, tempo?, ramp?, repeatStart?,
repeatEnd?, ending?, segno?, jump?, fine?, toCoda?, coda?, tempoAt?}`: `null` (or `false`)
  removes a field. A `ramp` prints its own "rit." (slower) or "accel." (faster) with a
  dashed line over its bars, so no `setExpression` words are needed for it; its op
  description and `guide music` say so (2026-12-11 trial: an agent added the words too). A change of a bar's length re-fills the bars it now governs, as
  `setGlobal` does. A length change (time signature, here or in `setGlobal`, or `partial`)
  that would leave a mid-bar tempo (`tempoAt`) at or past a bar's new end is refused
  (coordinator, 2026-12-04; until then it wrote a score that no longer opened): "A bar 2:
  the tempo change on beat 4 would lie past the bar's new length of 2 beats; move or
  remove it first" (positions in beats of the bar's time signature, never ticks). Moving
  the mark would change where the music speeds up or slows down. `setBar {tempoAt}` itself
  is refused when its positions do not increase or one lies at or past the bar's end
  ("A bar 2: a tempo change on beat 11 lies past the bar's end (4 beats)"; Claude review
  r5), and when it holds more than the file's 64; an empty list removes the mid-bar
  tempos, as `null` does (the file keeps no empty list; Codex review r6). A `ramp` with
  `at` (score-model.md, Played tempo and loudness) is refused when `at` lies at or past the
  bar's end ("A bar 2: a ramp on beat 5 lies past the bar's end (4 beats)"), and a length
  change that would leave it there is refused as for `tempoAt`.
  Every op ends with a score that opens (coordinator, 2026-12-04, from Codex review r6):
  after each op of a batch every bar is checked as the reader checks it (`barMisfit`: its
  mid-bar tempos increase, lie inside the bar and are at most 64; its chords lie inside its
  beats), whichever op touched it, and an op that leaves one wrong is refused, naming the
  bar ("A bar 1: the chord on beat 5 lies past the bar's 4 beats"). The check walks the
  bars once, as the re-fill does, so it costs no read of the file. At its end the batch reads
  back the bars it changed, as the file's reader does (`changedBarsOpen`; the other bars go
  without their notes, so a small edit of a long score stays quick). When that read fails,
  the batch runs once more with a read after each op, and the op that broke a bar is refused
  under its own index and name: "the result would not open as a score (…); nothing was
  changed". So `setExpression` refuses a two-note tremolo with no note after it, unless a
  later op of the batch writes that note. An op that takes the second note of a two-note
  tremolo away (a deletion, a rest) leaves the first as a plain note of its length, the
  least loss, as the MusicXML import does, and its summary line says so
  (`loosePairs`). `partial` is at least a 64th (3 ticks), the shortest rest a bar can
  hold. Tests (`packages/music-core/tests/limits.test.ts`): each op of the catalog `takes no
value at or past a limit that the file does not`, `a pickup bar shorter than a 64th is
refused`, `a two-note tremolo with no second note is refused, by its own index`, `a
two-note tremolo whose second note goes is a plain note, and is said`, `a chord given
another pitch keeps the velocity and tie of each pitch it keeps`. `setNote` with
  `pitch: null` makes a rest as `deleteNote` does: what only a note carries (tremolo, ornament,
  arpeggio, lyric, velocity) goes with the pitch
  (`packages/music-core/tests/tremolo-pair-ops.test.ts`: `music ops setNote with a null pitch
takes off all that only a note carries`). The command line reads
  every file it writes back first (`serializeReadable`: `music apply`, `music create`,
  `music conform`, `convert` to .gladmusic, a MIDI import included) and refuses, writing
  nothing, a score that would not open again. The editor's Save does the same, and so does
  its background recovery copy (once per state: a score already read back is not read
  again, so a Save after a recovery copy costs no second read); a refused recovery copy
  leaves the last one in place (the shell keeps the previous copy when a capture fails).
  A recovery copy of 100 KB or more is read back in the import Worker (2027-01-01), as reading
  the fourth movement of Beethoven's Ninth (1.5 MB) back held the page 0.2 to 0.4 s. It is still
  written on the page (about 0.1 s there): sending the score to a Worker takes as long. A shorter
  score, a hidden page, which may be gone the next moment, and a page whose Worker fails read it
  back themselves (`apps/music/tests/import-export.test.ts`: `the recovery copy of a long score is
read back in the Worker, a short one on the page`).
  A refused Save says "The score was not saved: it would not open again. Undo the last
  change, then save again." (`scoreNotSaved`). Tests
  (`packages/music-core/tests/bar-length-tempo.test.ts`): `music ops a bar length change
refuses a mid-bar tempo past the bar's new end`, `music ops setBar refuses mid-bar tempos
out of order or past the bar's end`, `music ops setBar takes an empty tempoAt as no mid-bar
tempo and refuses more than the file's 64`, `music ops refuse any op that leaves a bar the
file cannot hold, naming the bar`, `serializeReadable refuses a score that would not
open`; (`apps/music/tests/ui2.test.ts`): `music editor refuses to save a score that would
not open`; (`packages/cli/tests/music.test.ts`): `music apply refuses a bar change that would
leave an unreadable score (the read-back stays a safety net)`. The read-back before a write
  is a safety net the ops' own checks keep unused; it is tested through `serializeReadable`
  and the editor's Save.
- `addTuplet {section, bar, note, n?, m?}` turns an event of length D into a group of n
  events of `D / m` (the first keeps the pitch, the others are rests); `n` defaults to 3,
  `m` to the largest power of two below `n` (3 for a duplet). `D / m` must be a plain duration. The event
  may not be a grace note or in a group already. `removeTuplet` turns the group that
  holds `note` back into plain events of the group's length (the first keeps its pitch).
- Inside a tuplet group, `setNote`'s and `insertNote`'s durations are written values
  and keep the group full (Bar integrity).
- `insertGrace {section, bar, note, pitch, dur?, kind?}` puts a grace note (default an
  eighth acciaccatura) before `note`; `deleteNote` on a grace note removes it.
- `deleteVoice {section, bar, track?, voice?}` removes a voice (default 2) of the bar.
- `setNote`'s `chord` sets the other pitches of a chord (`null` or `[]` removes);
  `transpose` moves them with the note.
- `deleteNote`'s `pitch` removes only that pitch of a chord (owner, 2026-10-25): the
  event keeps its other pitches, with their tie list and chord velocities (the lowest
  one left becomes `pitch` when `pitch` itself goes); a single pitch left becomes a rest
  as without `pitch`. A pitch the event does not have is refused. The pure
  `chordNote(event, pitch)` is the event with that pitch only (its tie and velocity
  kept), which the editor copies as a one-note clip.
- `setExpression {section, bar, note, dyn?, hairpin?, pedal?, art?, slur?, hairpinText?,
trem?, orn?, tech?, ottava?, words?, rehearsal?, soundLevel?}`: `null` removes a mark; `art` and
  `words` replace the list (`[]` clears it). An `orn` without `upper`/`lower` takes the
  neighbouring notes of the bar's key (the letter above or below, with the key
  signature's accidental, or the written `accUpper`/`accLower`).
- `transpose` moves an ornament's auxiliaries with its note.
- `setTrackInstrument` with a new preset starts from that preset's defaults; `params`
  must name the preset's parameters, within their ranges; on a track whose preset this
  version does not know, `params` without a `preset` is refused (File format, Renamed and
  removed instruments).
- `setTrackPattern {track, pattern, section?, bar?}`: without `section` it sets the
  track's default; with it an override; `pattern: null` silences, `"inherit"` removes the
  override.
- `setAccompanimentStyle {style, section?}` (2026-12-06, CLI parity M1): the Tracks tab's Accompaniment
  style (editor.md, Accompaniment styles) as one op: `pop`, `ballad`, `rock`, `disco`,
  `bossa` or `waltz` sets every auto track's default pattern by `accompanimentStyleOps`. A
  style that does not fit the song's meter, or a song without auto tracks, is refused,
  naming the styles that fit. The editor's select runs this op. `none` (owner, 2026-12-07)
  deletes every auto track, keeping the notes tracks and the chords; it fits every meter
  and is refused for a score without auto tracks or with nothing else. With `section`
  (owner, 2026-12-07) the style is written as that section's pattern overrides, and
  `none` silences every auto track there (`null` overrides) instead of deleting it; a
  style for the section lifts those silences (editor.md, Accompaniment styles › One
  section).
- `setTrackCurve {track, param, section, bar, toBar?, points: [{bar?, at?, value}]}` (2026-12-30)
  sets the points of a track's `volume` or `pan` curve (Score model, Curves) in bars `bar` to
  `toBar`: all their points are replaced, `[]` removes them. A point's `bar` is the op's by
  default, `at` its tick in the bar (0). Refused, with nothing changed: a value outside −60 to 12
  dB or −1 to 1, a tick past the bar's end, two points at one tick, a bar outside the span, more
  than 256 points in a bar.
- `setSectionMix {section, track?, gainDb?, mute?, cutTails?}` sets a track's level and mute in one
  section (Score model, Section mix): `gainDb` −24 to +12 dB, added to the track's level,
  `0` removes it; `mute: false` removes the mute; at least one of the three is given.
  `cutTails: true` (2026-11-21, sound tools; stage 2 run 07 found that rests and `mute`
  leave the release and the reverb ringing into a gap, −1.4 dB) stops, at the section's
  start, the sound still ringing from before: with `track`, that track's notes from
  earlier bars fade out over the 5 ms before the section's start (`CUT_FADE_SECONDS`) and
  are silent from it; without `track` (stored as the section's own `cutTails`), every
  track's, tracks added later included, and the master reverb's tail too: the reverb's
  output fades out over the same 5 ms, the network starts again at rest at the section's
  start, and so it takes only the section's own sound (a rest section is digital
  silence). The fade ends at the start so nothing from before reaches the new state. The reverb is also cut
  where every track has its own `cutTails` there. `cutTails: false` removes it (without
  `track`: the section's and every track's). `gainDb` and `mute` need a `track`. Audio
  renders (`renderScore`), the CLI and the editor's playback (`MusicRenderer`, both its
  full and its progressive render) share the cut points (`tailCuts`,
  `packages/music-core/src/synth/cuts.ts`), so they agree. The file stores
  `sections[].cutTails: true` and `sections[].mix.<track>.cutTails: true`, like the
  section mix. Tests (`packages/music-core/tests/cut-tails.test.ts`): `setSectionMix
cutTails sets and clears the cut for one track or the whole section`, `a gap section with
cutTails after a ringing pad renders at digital silence after the fade`, `without cutTails
the pad's release and the reverb tail ring into the gap`, `cutTails on one track cuts only
that track's notes`, `the reverb takes the section's own sound after a cut`, `the editor's
renderer and its progressive render match renderScore with cut tails`, `a file with
cutTails round-trips and a file without it reads unchanged`. Deleting
  a track removes its section mix, duplicating copies it, freezing keeps it; duplicating a
  section copies its mix. Tests (`packages/music-core/tests/ops.test.ts`): `setSectionMix
sets and clears a track's level and mute in one section`, `a section mix follows its track
when it is deleted, duplicated or frozen`; (`packages/music-core/tests/synth.test.ts`):
  `a section mix mutes or lowers a track in that section only`;
  (`packages/music-core/tests/file.test.ts`): `a section mix names known tracks`.
- `setNote`'s `blend` (`true` or `false`) makes a chord sound as one voice (Lyrics and
  blended chords); a note without a chord cannot blend.
- `addNotesAt {section, track?, voice?, notes: [{bar, at, pitch, ticks, vel?}]}`
  writes sounding notes from tick `at` in a bar (48 per quarter). `reshapeNotes
{section, track?, notes: [{bar, note, voice?, pitch?}], moveTicks?, semitones?,
lengthen?, vel?, remove?}` edits each selected chain once, all pitches when
  unspecified. Give at least one change, with `remove` alone. Both take 1–2000
  entries. `playedNotes` follows ties per pitch and voice within a section, skipping
  grace notes. Overlapping pitches share a stem and tie independently across cuts
  and bars. A new attack of the same pitch replaces the overlap and the old tail.
  Moves carry the note's marks and preceding graces, leaving shared marks on a
  surviving chord. Use at least 3 ticks and the 64th grid or existing event
  boundaries. Tuplet events cannot be split. Tests in `played-notes.test.ts`
  include `a tied chain across bar lines is one played note`, `addNotesAt fills rests and adds to a sounding chord with ties for that pitch only`,
  `moving a note in time carries its lyric, slur and articulation` and
  `seeded time edits agree with a list of sounding notes`.
- `moveNotes {section, notes: [{bar, note, voice?}], track?, steps? | semitones?,
ticks?}` is the drag of selected notes: `steps` moves each note diatonically in its
  bar's key and `semitones` chromatically (with its chord, tie list and ornament
  auxiliaries, as `transpose` does); rests are left alone. Pitches are stored as MIDI
  numbers and spelled from the bar's key wherever they are shown, so a moved note is
  spelled as the key spells it (E up a semitone in C major is F, F up one is F♯, B♭
  major spells it G♭ instead), but for a step, which keeps the name of the letter it lands on (Event strings). `ticks` moves the onset of one note (plain, outside a
  tuplet, not a grace note) inside its bar by that many ticks (192 a whole): its old
  place becomes rests and it is written over the new place as `paste` overwrites (what
  it covers goes, a note it cuts into keeps the part before it); the note must stay in
  the bar and on the 64th grid. The pure `nudgePitch(pitch, {steps | semitones}, key)`
  is what the editor previews while dragging. A ref's `pitch` moves only that pitch of
  the chord (owner, 2026-10-25): its tie entry and velocity go with it, the other
  pitches stay, and a move onto another pitch of the same chord is refused.
- `setLyric {section, bar, note, track?, voice?, version?, lang?, verse?, text, syllabic?,
extend?}` sets one note's syllable of a verse (default 1) of a lyric version (default the
  song's default version; `text: null` removes it; `syllabic` `single` is stored as no
  `syllabic`). `lang` (a short BCP-47 tag; owner decision, 2026-12-03) lets one call write
  words in a language: without `version` it takes the song's first version in that
  language, else adds one (named after the language, as `addLyricVersion` does); with a
  `version` the song does not have, it adds that version in `lang`; a `version` the song has
  must be of that language. A version added so becomes the default when it is the song's
  first. A song without versions refuses the op without `lang` ("the song has no lyric
  versions: give lang, or add one with addLyricVersion"). `setLyrics {section, bar, note?,
track?, voice?, version?, lang?, verse?, text}` (`version` and `lang` as for `setLyric`) writes a phrase from text over successive notes of the voice from
  `note` (default 1), across bars: spaces end words, hyphens split syllables
  (`Twin-kle`), and each `_` (alone or ending a syllable, `star__`) holds the syllable
  before it over one more note, setting its `extend`. Rests, grace notes and notes that
  continue a tie get no syllable; the syllables of the verse already on the written
  notes are replaced, others are kept. More syllables than notes left in the section is
  rejected. `splitLyrics(text, notes)` is the pure split. A run of more than 40 characters
  without a space or hyphen (a line of Chinese, Japanese or Thai) is longer than a syllable
  may be: it is spread over the notes left, one character each with its punctuation, or in
  even parts when there are fewer notes than characters. Tests (`limits.test.ts`): `a line
of lyrics without spaces is spread over the notes: one character each, or even parts when
there are fewer notes`. Pasting notes keeps the syllables of
  the versions the song has; a syllable of another version (copied from another song or
  application), or of none (a `paste` clip's lyric may leave out `version`), goes to the song's default version when the note has none of that verse
  there, and is dropped otherwise or in a song without versions. Tests
  (`packages/music-core/tests/lyric-versions.test.ts`): `setLyric and setLyrics write into
the default version or the one named`, `pasted syllables of another song's version or of
none go to the default version`, `a song without versions refuses setLyrics`,
  `setLyrics with lang finds or adds the version of that language`,
  `addLyricVersion names the version after its language and copies another`, `deleting the
default version moves the default and the last one removes lyrics`, `renameLyricVersion and
selectLyricVersion are checked as the file is`.
- `harmonize {section, bar?, toBar?, track?, voice?}` replaces the chord symbols of the
  bars (default the whole section) with the harmonizer's suggestions (Harmonizer).
- `transposePiece {semitones}` (−24 to 24) transposes the whole piece chromatically: every
  note of every notes track (chord notes, tie pitches and ornament auxiliaries with it),
  except tracks whose preset is a drum voice (their notes are kit places); every chord
  symbol (its root and slash bass spelled in the bar's new key); the global key and every
  bar's key change. A new key takes the tonic with the fewest accidentals: C, D♭, D, E♭,
  E, F, F♯, G, A♭, A, B♭, B in major and C, C♯, D, E♭, E, F, F♯, G, G♯, A, B♭, B in minor.
  Auto tracks follow the chords. A note moved outside MIDI 0–127 rejects the batch. A title
  that names the old key ("Minuet in G minor", "Sonata in E♭ major", "in Bb") names the
  new one ("in A minor"); a title without it stays as it is. Section names follow the same
  rule (trial, 2026-12-11: the printed section label of a library piece repeats its title;
  `music ops transposePiece renames the key in a section name that states it`).
- `setGlobal {bpm}` scales the written tempos (owner decision, 2026-12-03; until then it
  set the song's tempo only): every bar `tempo`, ramp target (`ramp.bpm`) and mid-bar
  tempo (`tempoAt`) in every section becomes tempo × new ÷ old, rounded to the nearest
  whole BPM (75 at 100 → 114 is 85.5, so 86) and clamped to 20–300, so a ritardando or a
  faster section keeps its proportion to the song's tempo. `keepTempos: true` sets the
  song's tempo alone, and so does an old tempo outside 20–300 (an imported 0 gives no
  ratio). The summary counts the tempos it changed. Tests
  (`packages/music-core/tests/scale-tempo.test.ts`): `music ops setGlobal bpm scales
every written tempo by the same ratio`, `music ops setGlobal bpm rounds scaled tempos and
clamps them to 20-300`, `music ops setGlobal with keepTempos leaves the written tempos`,
  `music ops setGlobal bpm leaves the written tempos when the old tempo is not valid`.
- `stretchRhythm {factor, section?, bar?, toBar?}` (owner decision, 2026-12-03) doubles
  (`factor: 2`) or halves (`0.5`) every note value of every notes track (all voices,
  rests, chords, grace notes and tuplet groups: a triplet of eighths becomes a triplet
  of quarters) in the whole song, or with `section` in bars `bar` (default 1) to
  `toBar` (default `bar`, or the section's last bar without `bar`). The time signature
  and the tempo stay; the music is re-barred under Bar integrity:
  - **Doubling** turns each bar into two bars of its length (a pickup of p ticks into
    one bar of 2p, or a pickup and a full bar when 2p is longer than a bar). A note
    that now crosses a bar line is split into tied notes (the first keeps its lyric,
    dynamics and other marks, the last its own tie), and a value longer than a whole
    note is written as tied notes.
  - **Halving** merges bars in pairs. A pair never spans a change that only a bar's
    start can hold (key, time signature, pickup, ramp, start of a repeat, segno, coda,
    another ending or another accompaniment pattern) nor a bar that ends a repeat, jumps
    or ends a ramp at its bar line: the bar before a later bar tempo or ramp that cuts it,
    and the ramp's written last bar too (playback spreads a ramp over all its written
    bars, cut or not, so its rate before the cut stays only when that bar halves alone); a
    mid-bar tempo that cuts it moves with the music; a bar
    left without a partner becomes a bar of the same length whose second half is rests,
    except a bar that playback spreads a ramp over, cut or not, which becomes a bar of half
    its length (no rests, which would lengthen the ramp: `music ops stretchRhythm halves
every bar a cut ramp is spread over`), and a pickup becomes a pickup of half its length. A tempo change at
    the start of a pair's second bar becomes a mid-bar tempo (`tempoAt`). Tied notes
    stay tied notes (a note that doubling split across a bar line comes back as tied
    halves, never merged).
  - Each old bar's voice is first filled with rests to its length (an underfull bar
    keeps its notes' onsets); grace notes after a bar's last note are never cut and stay
    where they were written, after that music's last note (halving puts them before the
    note that follows in the merged bar); written rests stay written, in every voice (a
    track or voice with no events in a bar stays without them, voice 1 too: a track that
    writes only voices 2 to 8 gets no padding voice 1).
  - Bar marks travel with the music: changes at a bar's start go to the new bar where
    that bar now starts, the end of a repeat, a jump, Fine and To Coda to the new bar
    where it ends, an ending (volta) and accompaniment pattern overrides to every new bar
    it covers; mid-bar tempos move to their new place (halving one onto half a tick
    moves it to the tick before, as the file keeps whole ticks, but never onto the start
    of a bar with a ramp, where it would no longer cut the ramp short: there it goes to
    tick 1); a chord symbol that
    lands between beats moves to the next beat, past a bar's last beat to the next
    bar's first (past the range's last bar, the section's bar after the range; past the
    section's last beat it is refused, never moved back, except a chord on its old bar's
    last beat, which takes the new bar's last beat: a turnaround chord at the end of a
    song halves); a ramp that covers any part of the range, from inside or before
    it, lasts as many bars as the music it covered (at least one); and the bars after
    the range move along.
  - Nothing is silently lost, and the result always opens as a file: the op reads its
    own result with the file gate and is refused, with nothing changed, when it would
    not open ("the result would not open as a score (…)", such as a merged bar over the
    file's 1,024 events or 64 mid-bar tempos). It is refused as well when halving a value
    shorter than the shortest written one (a 64th, a dotted 32nd or a double-dotted
    16th: "… cannot be halved: the shortest value is a 64th"), when doubling a whole
    note inside a tuplet or a grace note, when a tuplet group or either note of a
    two-note tremolo would cross a new bar line, when a bar is fuller than its time
    signature, when a note tied over the bar line would be followed by rests (the
    padding of an underfull bar, or of a bar without a partner), when two chord symbols
    would land on one beat, when a ramp would pass 512 bars, when a ramp that starts
    inside a bar (`ramp.at`) starts in the range, when a new bar line would
    fall off the 64th grid (an odd pickup), or when a section would pass its bar limit;
    no failure of the re-barring leaves the op as an error. The bars it changed are read
    back at the end of the batch, like every op's (Every op ends with a score that opens). Mid-bar tempos and chords are checked after every op, the stretch included
    (setBar, Every op ends with a score that opens): a stretch that would merge more
    than 64 mid-bar tempos into a bar, or a batch whose other ops left a bar wrong, is
    refused at that op, naming the bar. The command line writes
    no file that does not open again, whatever ops made it (`music apply`, a best-effort
    retry included): "the result would not open as a score (…); nothing was written".
    Tests
    (`packages/music-core/tests/stretch-rhythm-file.test.ts`): `music ops stretchRhythm
results always open as a .gladmusic file` (the library's Ravel Pavane bar 7 halved,
    Grieg Morning Mood bar 86 doubled), `music ops stretchRhythm refuses to split a
two-note tremolo across a bar line`, `music ops stretchRhythm never drops grace notes and
refuses an overfull bar`, `music ops stretchRhythm keeps onsets when halving an
underfull bar`, `music ops stretchRhythm refuses to pad a bar inside a tied note`, `music
ops stretchRhythm keeps written rests`, `music ops stretchRhythm refuses chords that
round onto one beat across a bar line`, `music ops stretchRhythm scales a ramp that
overlaps the range`, `music ops stretchRhythm keeps voltas and pattern overrides on every
new bar`, `music ops stretchRhythm keeps both notes of a two-note tremolo in one bar`,
    `music ops stretchRhythm keeps the written rests of every voice`, `music ops
stretchRhythm refuses an underfull bar whose last note is tied`, `music ops stretchRhythm
refuses, never throws, a bar it cannot split on the grid`, `music ops stretchRhythm keeps
a mid-bar tempo that ended a ramp mid-bar`, `music ops stretchRhythm refuses a ramp that
would pass 512 bars`, `music ops stretchRhythm refuses a ramp that starts mid-bar in the
range`, `music ops stretchRhythm reads the whole score once at the end of its
batch`, `music ops stretchRhythm keeps a tremolo after a tuplet that ends on the bar line`,
    `music ops stretchRhythm never pairs the bar a ramp ends in`, `music ops stretchRhythm
refuses a chord pushed onto the next bar of the range`, `music ops stretchRhythm adds no
first voice a track does not write`, `music ops stretchRhythm halves the bar a ramp ends in
to its music alone`, `music ops stretchRhythm puts a turnaround chord at the end of a
halved song on the last beat`, `music ops stretchRhythm keeps a cut ramp's rate before the
cut`.
    Tests (`packages/music-core/tests/stretch-rhythm.test.ts`): `music ops stretchRhythm
doubles every note value and re-bars the song`, `music ops stretchRhythm halves note
values, merging bars in pairs`, `music ops stretchRhythm keeps ties, lyrics, chords and
tuplets consistent`, `music ops stretchRhythm on a bar range moves the bars after it`,
    `music ops stretchRhythm refuses to halve values shorter than a 64th`, `music ops
stretchRhythm refuses a tuplet that would cross a bar line`, `music ops stretchRhythm
halving after doubling gives the song back`.
- The track ops are in Tracks; `paste`, `deleteNotes` and `clearBars` in Clipboard.

## Tracks

| Op                  | Fields                                                      | What                                                                                                              |
| ------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `addTrack`          | `kind?`, `role?`, `drum?`, `preset?`, `name?`, `id?`, `at?` | add a notes track (default) or an auto track                                                                      |
| `deleteTrack`       | `track`                                                     | remove it with its notes and pattern overrides                                                                    |
| `duplicateTrack`    | `track`, `name?`                                            | copy it right after itself: notes, overrides, instrument, mix and extensions                                      |
| `moveTrack`         | `track`, `to`                                               | move it to 1-based place `to` in the track list                                                                   |
| `setTrackName`      | `track`, `name`                                             | rename it; its id, notes and sound stay                                                                           |
| `setTrackClef`      | `track`, `clef` (`null`: chosen again), `section?`, `bar?`  | the clef its staff shows: treble, bass, alto or tenor; with `section`, from that bar on (`null`: no change there) |
| `setTrackTranspose` | `track`, `semitones` (`null` or 0: as it sounds)            | the key its player reads: the staff and MusicXML move, no pitch does                                              |
| `setTrackTab`       | `track`, `strings` (`null`: none), `capo?`                  | tablature under its staff: a tuning's name or the open strings' pitches                                           |
| `freezeTrack`       | `track`                                                     | turn an auto track into a notes track that sounds the same                                                        |

- **Defaults.** `role` is `melody` (notes tracks only, the default), `pad`, `arp`, `bass`
  or `drums`; `drum` picks a kit part, `kick` (default), `snare` or `hat`. A new track
  takes the instrument, mix and (auto) pattern of the new score's track of that role
  (Melody, Pad, Arpeggio, Bass, Kick, Snare, Hat in `defaultTracks()`), and its name
  unless `name` is given; a drum row is fitted to the global time signature. `preset`
  replaces the role's instrument (with its default parameters). A notes track with a
  bowed-string preset (violin, fiddle, string section, viola, cello, double bass) takes
  its stage seat from the default import mix instead: pan −0.5, +0.55, −0.2 or +0.2,
  0 dB, reverb send 0.3. Ids are made from the name, unique (`id` must be free). An auto
  track needs a role other than `melody`. A score keeps at most 64 tracks and at least
  one; `addTrack` and `duplicateTrack` past 64 and `deleteTrack` of the last track
  are rejected. `duplicateTrack`'s copy keeps the name unless `name` is given; it
  takes a copy of the track's `extensions`, as `duplicateSection`'s copy takes the section's.
- **Names** (`setTrackName`, owner, 2026-11-02). `name` is trimmed and then 1 to 80
  characters; a blank name is rejected. The track keeps its id, so ops that address it
  and pattern overrides are unaffected. The name is stored exactly as given: exports
  (MusicXML `part-name`, the MIDI track name, ABC `V:` names) use it, and the editor shows
  it as typed. Only the names new scores and the library give their tracks are shown
  translated (Tracks in the panel, Track names).
- **Written key** (2026-12-30). A notes track may say how far it sounds from where it is
  written: `transpose`, in semitones, as MusicXML counts it (a B♭ clarinet -2, a horn in F
  -7, a guitar -12; -36 to 36, never 0, absent = written as it sounds). The notes, the
  chord symbols and the song's key stay stored as they sound, so playback, the piano
  roll, MIDI and every other op are unchanged. Only the staff changes: its key signature
  is the song's key moved by `-transpose` (`transposeKey`, the fewest accidentals; a move
  by whole octaves keeps the key), and each note moves by as many fifths as the key, from
  the name it has in the song's key, so a part agrees with the other staves about what is
  a sharp and what is a flat. The clef is chosen from the written notes. What names a note
  beside the staff (the status line, the dragged note's label, the letters A to G) uses
  the written name; the piano roll shows and takes notes as they sound. Chord symbols
  belong to the whole song, so the editor shows them as they sound; a printed score (PDF,
  PNG, SVG) whose every staff has one written key writes them in it.
  `setTrackTranspose {track, semitones}` sets it (`null` or 0: as it sounds); an auto track
  or a drum voice's track is rejected. MusicXML writes `<transpose>` with the written key,
  notes and chord symbols, and reads them back; an import keeps a part's own `transpose`.
  The file is a 2.2 file. Size budget: 250 lines without tests.
- **Clef** (owner decision #5, M-N2, 2026-11-14). A notes track's staff shows the
  treble, bass, alto or tenor clef its `clef` names. Without one the clef is chosen
  (`trackClef` in `packages/music-core/src/tracks.ts`): the bass clef when most of its
  notes lie below middle C, else the treble clef, and for a track with no note yet the
  clef its instrument's range sits in (a range centred below middle C takes the bass
  clef), so a new cello, double bass, bassoon, tuba or bass guitar track starts in the
  bass clef. A track whose preset is a drum voice always has the percussion staff, and
  `setTrackClef` on it, or on an auto track, is rejected. A clef moves no note: it
  changes where notes are drawn, where a click writes and where a first typed letter
  lands. Interchange:
  - **MusicXML** writes every part's (or staff's) clef, set or chosen, in its first
    measure (`<clef>` G 2, F 4, C 3, C 4) and reads the first clef of each part and staff
    back: a bass, alto or tenor clef is stored, a treble clef only where the automatic
    choice would differ (2026-12-11 trial: a piano's left hand set to the bass clef came
    back without it, so its clef followed the notes again). MusicXML cannot tell a chosen
    clef from a set one, so a chosen bass clef comes back set. Other clefs
    (G 1, F 3, C 1, C 2, C 5, octave clefs) and TAB stay unread, as before: the track's clef
    is then chosen.
  - **ABC** reads `clef=` (and the bare words `treble`, `bass`, `alto`, `tenor`) on a
    `V:` field, or on `K:` for a tune of one voice, and writes `clef=bass`, `clef=alto` or
    `clef=tenor` on a voice's `V:` line (treble is ABC's default and is not written).
  - **MIDI** has no clef: an import leaves every clef to be chosen, an export writes none.
  - The score PDF and images draw the same clefs as the editor.

  Tests (`packages/music-core/tests/tracks.test.ts`): `setTrackClef sets, clears and
rejects a clef`, `a track without a clef takes it from its notes or its instrument's
range`; (`packages/music-core/tests/musicxml.test.ts`) `MusicXML writes and reads each
track's clef`; (`packages/music-core/tests/abc.test.ts`) `ABC writes and reads a
voice's clef`; (`apps/music/tests/layout.test.ts`) `alto and tenor staves draw notes
and take clicks on their own lines`; (`apps/music/tests/ui2.test.ts`) `the track's
Clef choice sets and clears its clef`.

- **Tablature** (decision 2026-12-31). A notes track may show tablature under its staff: `tab`,
  `{strings, capo?}`. `strings` are the open strings' MIDI pitches, string 1 (the top line, the
  thinnest) first, 3 to 10 of them; `capo` is the fret it is on (1 to 12). It is a second view of
  the same notes (`packages/music-core/src/tab.ts`), never a second set: no op writes frets, and
  playback, the piano roll and every pitch stay as they are.
  - **The rule** (`tabNotes`). The notes struck together take different strings, the higher note
    the higher string, so that the frets add up to the least; a hand that must stretch past four
    frets costs more, taking the string of a note that still sounds costs more again, and a note
    left out most. Frets go to 24 and count from the capo. A held (tied) note keeps its string and
    has no number of its own. Two voices share the six strings, and one string when they strike
    the same pitch. More notes than strings: the lowest and the highest ones are kept. A note no
    free string reaches has no number and is a `tab-unplayable` warning of the check.
  - **Chosen strings.** `setNote {…, strings}` chooses a string per pitch, the note's own first,
    then its chord upwards; 0 leaves one to the rule, `null` all. A string that cannot play its
    pitch, one string for two notes of the chord, and a string for a held note (it keeps the first
    note's) are rejected there. The choice is the note's (`strings` in the file): it moves with it,
    and is passed over while the note's pitch, or a new tuning, cannot use it. A note moved in time
    on the piano roll is chosen for anew.
  - `setTrackTab {track, strings, capo?}` takes a tuning's name (`guitar`, `guitarDropD`,
    `guitarDadgad`, `bass`, `bass5`, `ukulele`, `mandolin`: `TAB_TUNINGS`) or the pitches; the
    file keeps the pitches only. An auto track or a drum voice's is rejected; a
    track that gets a drum voice later keeps its tablature unshown (`tabOf`). `strings: null` takes
    the chosen strings of the notes away too.
  - The file is a 2.2 file; a 2.1 reader opens it read-only and draws the staff alone. MusicXML
    keeps it both ways (interchange.md, Tablature); MIDI and ABC leave it out and say so.
  - Size budget: 900 lines without tests: 330 in music-core, 250 for MusicXML, 320 in the editor.
  - Tests: `packages/music-core/tests/tab.test.ts` (`music tablature`): `an open chord, a scale and
a chord at the nut take the frets a player expects`, `a held note keeps its string and its
number is not repeated`, `setNote chooses a string, and the rule goes round it`, `the capo and
the tuning move the frets, not the pitches`, `tablature makes a 2.2 file and goes through text
and clipboard`.
- **Clef changes** (decision 2026-12-31). `setTrackClef {track, clef, section, bar?}` changes the
  clef from the start of a bar (default 1) to the track's next change, on through the following
  sections in the order they are written: the staff is one line of music, unlike the key, which
  each section starts anew. `clef: null` there takes that change away, so the clef from before
  holds. No note moves: only the place on the staff, where a click writes, and where a first
  typed letter lands follow the clef of the bar (`packages/music-core/src/clefs.ts`).
  - A track whose clef is chosen has it chosen from the notes before its first change only.
  - The form does not matter: a bar has one clef in every pass of a repeat, D.C. or the form.
  - Bars that an op adds, copies or deletes leave the others as they were read (`keepClefs`): the
    bar that brought a clef may go, the next one then has the change. A duplicated bar or section
    is read as its source; an added bar in the clef before it. Pasted bars bring a changed clef
    along, bars in their track's own clef take the one that holds where they land. Halving does
    not join two bars when the second changes a clef. A duplicated track has its changes, a
    deleted one takes them away.
  - The score draws a small clef before the bar line, also at a line's end when the next line
    starts in another clef; each line starts with the full clef that holds. PDF, SVG, PNG and the
    score video draw the same.
  - The file has the bar mark `clef[TRACK]=bass` and is then a 2.2 file; without a change it is
    written as before. A 2.1 reader opens it read-only and draws the track's own clef throughout.
  - **MusicXML** writes the clef of a bar where it changes and reads a later `<clef>`. One at a
    bar's end, where other programs write it, is the next bar's. One inside a bar is read from the
    next bar, reported, and also kept as written for an export. A clef no track can have stays a
    kept element, and the next clef after it is written even when it changes nothing here.
  - **ABC** writes `[K:clef=bass]` at the bar and reads a later `clef=` of `K:` or `V:` as a
    change; inside a bar, from the next one, reported. **MIDI** has no clef: the export's report
    says that the changes are left out.

  Tests: `packages/music-core/tests/clef-changes.test.ts`, `apps/music/tests/clef-changes.test.ts`,
  `e2e/web/music-clef.spec.ts`.

- **Freeze** (`freezeTrack`). The track becomes a notes track with the same id, name,
  instrument and mix, written from `arrange()`'s events for it: each event takes the
  lowest voice (1 to 8) that is free at its start, is cut at bar lines into notes tied
  across them, and gaps are rests; a pad's chord is one blended note (`blend`), every
  other event a single note; a velocity other than 1 is the note's `vel`. The track's
  pattern and its section and bar overrides are removed. The arranger then gives the
  frozen track exactly the events it gave the auto track, so a render is bit-identical
  (Acceptance). Rejected, with nothing changed: an event off the 64th grid (a bass hit
  at a beat such as 0.3), an event past the score's end, more than eight events
  sounding at once, and a written bar that plays differently in two passes (a chord
  continued from different sections, a different pattern per pass), since a notes bar
  plays the same in every pass. Bars the form never plays stay rests.

## Clipboard

Copying is pure (`copySelection(doc, selection) → MusicClip` in
`packages/music-core/src/clipboard.ts`); pasting and deleting are ops, so a paste is one
undo step and a cut is the copy plus the delete op in one batch (`deleteSelectionOp`).

A selection is a range of one voice, `{kind: 'notes', section, bar, note?, toBar?,
toNote?, track?, voice?}` (whole tuplet groups, with the grace notes before the first
note), or whole bars of chosen notes tracks, `{kind: 'bars', section, bar, toBar?,
tracks?, chords?}` (every notes track by default, chord symbols unless `chords: false`).

The payload is JSON (`application/vnd.gladoffice.music-clip+json` on the system
clipboard), checked by `clipSchema` on paste:

```ts
type MusicClip =
  | { format: 'gladmusic-clip'; version: 1; kind: 'notes'; events: NoteEvent[] }
  | {
      format: 'gladmusic-clip'
      version: 1
      kind: 'bars'
      tracks: { name: string; preset: InstrumentPreset }[]
      bars: {
        ticks: number // the bar's length where it was copied
        timeSig: [number, number]
        key: string
        chords?: ChordSlot[] // present when chords were copied ([] clears on paste)
        notes: NoteEvent[][] // per clip track, every voice (with `voice` fields)
      }[]
    }
```

A notes clip's events run across bar lines in written order without `voice` fields; its
last event is never tied. A version other than 1 is not a clip (`parseClip` returns
nothing), so a later app can change the payload without misreading.

- A clip in a `paste` op may write pitches as note names (`"F#5"`, chords `["E4","G4"]`)
  and durations as the short form (`"4"`, `"8."`), as `setNote` takes them (audit U9);
  they are stored as MIDI numbers and `{base, dots?}`. A wrong one is refused as
  `clip.events.0.pitch: expected a MIDI number 0-127 or a note name such as "F#5", got
"H4"`. The clipboard file format itself is unchanged.
- `paste {section, bar, note?, track?, voice?, tracks?, mode?, clip}`, `mode`
  `overwrite` (default) or `insert`:
  - a **notes clip** goes into one voice of one track at `note` (default 1). Overwrite
    writes it from that note's onset over what is there, across bar lines to the end
    of the section: a note that crosses a bar line is split into notes tied across it,
    a note the paste cuts into keeps the part before the paste, what is left of an
    event after it becomes rests, a tuplet group that would cross a bar line becomes
    rests, and what runs past the section's last bar is cut (the summary says so).
    Insert puts it before `note` in that bar: later events move right and what passes
    the bar line is cut (Bar integrity). The target note may not be inside a tuplet
    group (its first note is allowed).
  - a **bars clip** goes into whole bars from `bar`: its tracks map in order to
    `tracks` (default: the notes tracks from `track` on, in track order); clip tracks
    with no destination are left out (the summary says so). Overwrite replaces those
    tracks' bars, insert first adds as many empty bars before `bar` (the 4096-bar limit
    applies). Each voice is cut or padded to the destination bar's length as a time
    signature change does, and the clip's chords replace the bars' chords (those past
    the bar's beats are dropped). Bar changes (key, time, tempo, repeats) are not
    pasted. Overwrite stops at the section's end.
- `deleteNotes {section, bar, note?, toBar?, toNote?, track?, voice?}` turns the notes
  of a range of one voice (as `transpose` addresses it) into rests and removes its grace
  notes; `clearBars {section, bar, toBar?, tracks?, chords?}` empties whole bars of the
  notes tracks (default every one) and, with `chords: true`, their chord symbols.
- **Other applications.** `clipToMusicXml(clip, {key?, timeSig?, bpm?})` writes the clip
  as a MusicXML 4.0 document (a notes clip flows over bars of `timeSig` from the bar's
  start), which the editor puts on the system clipboard as
  `application/vnd.recordare.musicxml+xml` beside the JSON; `clipFromMusicXml(text)`
  reads MusicXML text another application put there into a bars clip (every part and
  staff a track, every measure a bar, harmony as chords). This uses the full MusicXML
  converter, so what it keeps and drops is as Interchange › MusicXML says. Whether an
  application offers or accepts MusicXML on its clipboard is up to it: MuseScore 4
  copies only its own format and pastes MusicXML only through import, so with it the
  route is a file; applications that put MusicXML on the clipboard paste here.

## Harmonizer

`suggestChords(doc, {section, bar?, toBar?, track?, voice?}) → SuggestedChord[]` in
`packages/music-core/src/harmonize.ts` proposes chords for a melody: rule-based and
deterministic, no AI, no randomness. `harmonize` applies its first choices as one op.

- **Melody.** The notes of one voice of a notes track (default the first notes track,
  voice 1), chord pitches included, per bar. Each note weighs its sounding length in
  beats times its place: 1.5 at the bar's start, 1.2 at its middle, 1 on another beat,
  0.6 between beats (the beat is the dotted quarter in 6/8, 9/8 and 12/8); the part of a
  note carried over into the second half weighs 1.
- **Candidates**, from each bar's own key: in major I, IV, V, vi, ii, iii, V7 and the
  secondary dominants V/V, V/vi and V/ii (II, III and VI major); in minor i, iv, V (major),
  VI, III, VII, V7 and V/iv (I7). A chord's fit in a slot is the share of the slot's
  weight on its tones, a seventh counting half (a melody note on it is a dissonance the
  chord tolerates, not one it explains).
- **Slots.** One chord per bar, or one per half bar when the bar's beats split in two
  (2/4, 4/4, 6/8, 12/8, not a pickup), both halves hold melody and the best chords of
  the halves cover the bar's weight more than 0.3 better than the best single chord.
  Two equal chords in a bar are one.
- **Choice.** The highest total over the range (Viterbi): per slot 2 × fit + 0.1 × the
  root's share of the melody + a prior (I, IV, V, i, iv: 0.1; vi, ii, VI, III: 0.05;
  secondary dominants −0.1 to −0.15), plus progression preferences between neighbours
  (V→I +0.3, V7→I +0.35, ii→V +0.25, IV→V +0.2, I→IV +0.15, vi→ii and vi→IV +0.15, a
  secondary dominant to its target +0.3, V→IV −0.15, the same chord again −0.05, and
  their minor counterparts), the tonic on the first slot +0.4, a cadence at the end (the
  tonic on the last slot +0.6, or V there +0.2 for a half cadence when the melody ends
  off the tonic; a dominant on the slot before +0.4, IV there +0.1) and, in ranges of 8
  bars or more, phrase ends: a dominant at the
  end of every 4th bar +0.2 and the tonic at the end of every 8th +0.3. Ties go to the
  earlier candidate in the list above.
- **Examples** (the tests): Twinkle, Twinkle in C gets C | F C | F C | G C; the Ode to
  Joy theme C | G7 | C | C G | C | G7 | C | G C; a tune in A minor Am | Dm | E | Am.
- **Result.** Per slot `{bar, beat, symbol, degree, score, alternatives}`: `score` is the
  chosen chord's fit (0 to 1), `alternatives` the next three by fit, so the editor can
  preview, swap and accept. Bars without melody get the progression's choice.

## Check

`checkScore(doc) → Issue[]` (`{ severity, code, message, section?, bar?, track?, voice?,
note?, beat?, value?, min?, max?, preset?, scope?, parameter? }`; `value`/`max` of a bar
length are in sixteenths), for the UI and phase 2's `music_check`: bars under- or over-full, per voice, in the bar's own
time signature (`bar-underfull`, `bar-overfull`), notes outside the instrument's range
(`out-of-range`: outside the preset's range, or, where the real instrument's standard range
reaches further, outside that, so a note it flags is usually a wrong clef or octave; since
2026-12-11, as the classical imports needed, the choir to E2, the harp C♭1–G♯7, the double
bass and string section to C1, the trombone B♭1–F5 and the clarinet to C♯3, in `check.ts`
alone: the presets' own ranges and sounds stay as released; since 2027-01-01 a part whose name,
part numbers aside, is an instrument without a preset (piccolo, oboe, English horn, bass clarinet,
bassoon, contrabassoon, tenor tuba) is judged by that instrument's range, not by that of the sound
it borrows, and a piano's hand given to the choir by the piano's; such an issue has no `preset`
and names the part: `music check judges a part that borrows a sound by the range of its own
instrument`), unknown chord symbols (`unknown-chord`), unknown keys, also of a bar's
key change (`unknown-key`), parameters out of range, also a bar's tempo or ramp
(`param-range`: a warning, the value plays clamped; an error only for a value that is not a finite number), an instrument preset this version does not know (`unknown-preset`,
warning) and a parameter its preset no longer has (`unused-param`, warning; File format,
Renamed and removed instruments), a kept instrument sound this version cannot play
(`voice-unplayable`, warning; File format, Kept instrument sounds), a note no free string of its
track's tablature reaches (`tab-unplayable`, warning), a form that is empty, a grace note with no note after it
(`grace-dangling`, warning), a hairpin with no end (`hairpin-open`, warning) and a
slur with no end (`slur-open`, warning).
`checkScore(doc, kept)` keeps what each bar says by itself in `kept`, for the next check of a score
that shares the bar: for the editor, which never writes into a score (Op catalog). Without it, every
bar is read.

## Arranger

`arrange(doc)` expands the form, then each section's repeats and voltas, into a flat
timeline (beats are quarter notes; each timeline bar carries its own length, time
signature and key) and an event list per track: `{ start, dur, pitches, vel, bar }`
(`bar` is the bar's index in the expanded timeline). Notes tracks follow their bars per
voice, joining tied notes of the same pitch only when the previous note ends exactly at
the next onset (an underfull gap drops the pending tie), with tuplets, grace notes, articulations,
dynamics and the pedal applied as in Schema 2, and the marks of Schema 3: tremolos and
ornaments become their realised notes, accents set `vel` to their peak and
`recover`, pizzicato notes carry `pizz: true`, and a note slurred into the next one
gives that one `from` (the previous pitch). Times stay in beats; the arrangement's
`tempo` map (`{beat, seconds, spb}` segments from the tempo changes, ramps in 16th steps
and fermatas) turns them into seconds: `secondsAt(arrangement, beat)` and
`beatAt(arrangement, seconds)`. The renderer places every segment and note through it.
Auto tracks follow the chord timeline and their effective pattern in each bar:

- `pad {low}`: one event per chord span, every chord tone at its lowest MIDI pitch at or
  above `low` (the sample: A3 = 57); a span is cut where the pad is silenced.
- `arp {low, rootLow, order, rate, velocities}`: the tones are the root at or above
  `rootLow` and the chord tones at or above `low`. A root that lands on a chord tone's
  pitch moves an octave down, or an octave up when down leaves the track instrument's
  range, or is left out when both do; so the pool never holds the same pitch twice and
  every other index keeps its tone (default track, C – G – Am – F: C4 C5 E5 G5, G4 B4
  D5 G5, A3 A4 C5 E5, F4 A4 C5 F5; before, C and Am started on the same pitch twice).
  An `order` index past the pool wraps round it. One step per `rate` note value, the
  order restarting at each chord.
- `bass {low, hits: [{beat, dur, interval}]}`: per chord span the root at or above `low`
  plus `interval` semitones, at `beat` within each bar-long stretch of the span, for hits
  that fall inside the span; each bar skips repetitions whose hits cannot reach it,
  so a long sustained chord does not cause quadratic pattern traversal.
- `drums {steps, pitch?}`: one 16th-note step per entry (a velocity, 0 is off), relative
  to the bar, ended by a fill where the song has them (editor.md, Accompaniment styles › Drum
  fills); `steps` has one entry per 16th of the global time signature; steps past a
  shorter bar are not played.

The arranger runs in near-linear time in the number of notes: the per-note lookups
(dynamic level, accent, pizzicato, pedal, slurs, paired-tremolo partners) are binary
searches over sorted marks, not scans of the whole track, so a long orchestral piece
(Ode to Joy, about 48,000 events) arranges in a fraction of a second. Its output is
unchanged by this: `music arrange output of library pieces is unchanged` pins it.
