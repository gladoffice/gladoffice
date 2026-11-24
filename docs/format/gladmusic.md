<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladmusic` format (schema 1, preview)

A `.gladmusic` file is a song or score made in the GladOffice Music & Scores app. It is
UTF-8 JSON: a small envelope for the structure (meta, global settings, play order,
tracks, master, sections) in which the notes, chord symbols, bar marks and accompaniment
patterns are compact text, **one string per bar**. Any JSON tool opens it, and a change
to one bar is a one-line diff.

**Status: preview.** The format may change before GladOffice 1.0, and no backward
compatibility is promised until then ([README.md](README.md)).

|               |                                          |
| ------------- | ---------------------------------------- |
| Extension     | `.gladmusic`                             |
| Media type    | `application/vnd.gladoffice.music+json`  |
| Encoding      | UTF-8 JSON (a leading byte order mark is ignored) |
| Version field | `"schema": 1`                            |
| Reader        | `parseMusicFile` (`packages/music-core/src/file.ts`) |
| Writer        | `serializeText` / `writeMusicText` (`packages/music-core/src/file-text.ts`) |

The specification the code follows is
[docs/spec/music/format-ops.md](../spec/music/format-ops.md) (File format); the meaning of
each field of the score is in [docs/spec/music/score-model.md](../spec/music/score-model.md).
This page describes the file for someone who writes a reader or a writer.

## A minimal file

```json
{
  "format": "gladmusic",
  "schema": 1,
  "meta": {"title": "Hello"},
  "global": {"bpm": 100, "key": "C major", "timeSig": [4, 4]},
  "seed": 1,
  "form": ["a"],
  "tracks": [
    {"id": "melody", "name": "Piano", "kind": "notes", "instrument": {"preset": "piano", "params": {}}, "mix": {"gainDb": 0, "pan": 0, "reverbSend": 0.2, "mute": false, "solo": false}}
  ],
  "master": {
    "reverb": {"decay": 1.8, "preDelayMs": 20, "damping": 0.5, "wet": 0.18},
    "driveDb": 0,
    "gainDb": 0,
    "limiter": true
  },
  "sections": [
    {
      "id": "a",
      "name": "A",
      "bars": [
        "C"
      ],
      "notes": {
        "melody": [
          "C4/4 E4/4 G4/4 C5/4"
        ]
      }
    }
  ]
}
```

One section of one bar in 4/4 with a C chord symbol, and a piano playing C, E, G and C
as quarter notes.

## The envelope

Every key below is required unless it says "optional". A key the format does not define is
refused anywhere, except inside an `extensions` object (Versions and extensions, below).

| Key        | Value |
| ---------- | ----- |
| `format`   | always `"gladmusic"` |
| `schema`   | always `1` |
| `meta`     | `title` (string), optional `composer`, optional `source` (where a library piece was transcribed from: `url`, `edition?`, `license` `"CC0"` or `"public-domain"`, `deviations` (a list), `others?`, `record?`) |
| `global`   | `bpm` (number), `key` (`"D major"`, `"B minor"`), `timeSig` (`[upper, lower]`, upper 1 to 16, lower 2, 4 or 8) |
| `seed`     | an integer 0 to 4294967295; every random value of a render derives from it, so a file sounds the same everywhere |
| `form`     | section ids in play order (1 to 256 entries); a section may repeat |
| `tracks`   | 1 to 64 tracks (below) |
| `master`   | `reverb` (`decay` seconds, `preDelayMs`, `damping` 0 to 1, `wet`), `driveDb`, `gainDb`, `limiter` (boolean), optional `compression` (0 off to 2; 1 when absent) |
| `sections` | 1 to 64 sections (below), in the order the score shows them |
| `extensions` | optional; data of other programs, kept verbatim and never interpreted |

### Tracks

| Key          | Value |
| ------------ | ----- |
| `id`         | 1 to 40 letters, digits, `-` or `_`; unique |
| `name`       | up to 80 characters |
| `kind`       | `"notes"` (written notes) or `"auto"` (plays a pattern from the chord symbols) |
| `role`       | auto tracks only, required there: `pad`, `arp`, `bass` or `drums` |
| `pattern`    | auto tracks only, required there: a pattern string of the track's role (below) |
| `instrument` | `preset` (an instrument name such as `piano`, `violin`, `flute`, `fingerBass`, `kick`; the list is `PRESET_NAMES` in `packages/music-core/src/model.ts`) and `params` (an object of that preset's parameter names to numbers; `{}` keeps the preset's defaults) |
| `mix`        | `gainDb`, `pan`, `reverbSend` (numbers), `mute`, `solo` (booleans); all five are written |
| `clef`       | notes tracks only, optional: `treble`, `bass`, `alto` or `tenor`; absent, the app chooses |
| `extensions` | optional; data of other programs, kept verbatim and never interpreted |

### Sections

| Key           | Value |
| ------------- | ----- |
| `id`, `name`  | as a track's |
| `bars`        | one bar string per bar (below); their number is the section's bar count |
| `notes`       | per notes track id, one event string per bar, or `null` where the bar does not hold the track (a full-bar rest); `""` is a bar that holds the track with no events. A track no bar of the section holds is left out |
| `barPatterns` | optional; per auto track id, one pattern string per bar, or `null` where the bar does not override the track's pattern |
| `patterns`    | optional; per auto track id, the section's own pattern string (`"silent"` silences the track in the section) |
| `mix`         | optional; per track id, `gainDb` (−24 to +12, added to the track's level), `mute: true`, `cutTails: true` |
| `cutTails`    | optional `true`: sound still ringing from earlier bars stops at the section's start |
| `extensions`  | optional; data of other programs, kept verbatim and never interpreted |

Each list in `notes` and `barPatterns` has exactly as many entries as `bars`. A pattern
override of a bar wins over the section's, which wins over the track's.

## Bar strings

Tokens separated by one space. An empty string is a bar with none. The writer puts them
in this order: the changes at the bar's start, the chord symbols, the marks at its end.

| Token                        | Meaning |
| ---------------------------- | ------- |
| `key=TEXT`                   | a new key from this bar (`key={B minor}`) |
| `timeSig=3/4`                | a new time signature from this bar |
| `partial=96`                 | this bar lasts 96 ticks instead (a pickup); 192 ticks are a whole note |
| `tempo=96`                   | a new tempo in BPM |
| `ramp=80:4`                  | reach 80 BPM over 4 bars (ritardando or accelerando) |
| `tempoAt=96:100,144:90`      | tempo changes inside the bar: tick : BPM, … |
| `segno`, `coda`, `repeatStart` | flags |
| `ending=1,2`                 | a volta: the passes that play this bar |
| `SYMBOL` or `SYMBOL@BEAT`    | a chord symbol at beat 1, or at whole beat `BEAT` (1-based) |
| `repeatEnd=2`                | the passage plays this many times |
| `fine`, `toCoda`             | flags |
| `jump=dc`, `jump=ds`         | D.C. or D.S. at the bar's end |

A token that is none of the marks is a chord symbol. A chord lasts until the next one,
across bar lines. A symbol that reads as a flag, or holds a character that bare text
cannot hold, is braced: `{coda}`, `{N.C. 2}@3`.

## Event strings

The events of one notes track in one bar, separated by one space: voice 1's events
first, then each further voice's after a `v2:` … `v8:` token, each voice in time order.
Grace notes stand where they are played. Every voice that appears should fill the bar
exactly (the time signature's length, or `partial`): a bar that does not still opens, and
the score check reports it (Validation).

### Grammar

The grammar below is in EBNF (`[ ]` optional, `{ }` zero or more, `|` or, `"…"` literal).

```ebnf
events      = voice-run { " " "v" voice-no ":" " " voice-run } ;
voice-run   = event { " " event } ;
voice-no    = "2" | "3" | "4" | "5" | "6" | "7" | "8" ;

event       = pitches "/" duration [ tie ] [ "@" number ] { ";" mark } ;
pitches     = "r" | pitch { "+" pitch } ;      (* r is a rest; the first pitch, then the chord's others *)
pitch       = letter [ accidental ] octave ;   (* C4 = MIDI 60, B#3 = 60, C-1 = 0; 0 to 127 *)
letter      = "A" | "B" | "C" | "D" | "E" | "F" | "G" ;
accidental  = "##" | "#" | "bb" | "b" ;
octave      = [ "-" ] digit { digit } ;
duration    = base [ "." [ "." ] ] ;
base        = "1" | "2" | "4" | "8" | "16" | "32" | "64" ;
tie         = "~" [ pitch { "+" pitch } ] ;    (* "~" ties every pitch; "~E4+G4" only those *)
number      = [ "-" ] whole-digits [ "." digit { digit } ] [ ( "e" | "E" ) [ "+" | "-" ] digit { digit } ] ;
                                               (* JSON's number syntax; a velocity is 0 to 1, absent: 1 *)

mark        = tuplet | slur | articulation | dynamic | grace | technique
            | "blend" | "dashes" | name-mark ;
tuplet      = positive ":" positive "/" base ;  (* n : m / unit, on the group's first event *)
slur        = "(" positive | positive ")" ;     (* (1 starts slur 1, 1) ends it *)
articulation = "staccato" | "accent" | "tenuto" | "fermata" | "staccatissimo" | "marcato" ;
dynamic     = "pppp" | "ppp" | "pp" | "p" | "mp" | "mf" | "f" | "ff" | "fff" | "ffff"
            | "sf" | "sfz" | "sffz" | "fz" | "rf" | "rfz" | "fp" | "sfp" | "sfpp" | "fzp" ;
grace       = "acciaccatura" | "appoggiatura" ;
technique   = "pizz" | "arco" ;
name-mark   = "hairpin=" ( "cresc" | "dim" | "end" )
            | "pedal=" pedal
            | "hairpinText=" text               (* "dashes" may follow it *)
            | "trem=" ( "1" | "2" | "3" | "4" ) [ ",pair" ] [ ",unmeasured" ]
            | "orn=" ornament { "," ornament-field }
            | "ottava=" ( "8va" | "8vb" | "15ma" | "15mb" | "end" )
            | "words=" text
            | "rehearsal=" text
            | "arp=" ( "up" | "down" )
            | "chordVel=" number { "," number }
            | "pedalAt=" number ":" pedal { "," number ":" pedal }
            | "lyric" [ verse ] "=" syllable ;  (* verse 1 is "lyric=" only *)
verse       = "2" | "3" | "4" | "5" | "6" | "7" | "8" ;
pedal       = "down" | "up" | "change" ;
ornament    = "trill" | "turn" | "delayedTurn" | "invertedTurn" | "delayedInvertedTurn"
            | "mordent" | "invertedMordent" ;
ornament-field = "upper=" pitch | "lower=" pitch
            | "accUpper=" integer | "accLower=" integer | "line" ;
syllable    = [ "-" ] text [ "-" ] [ "_" ] ;
integer     = [ "-" ] whole-digits ;
positive    = nonzero { digit } ;
whole-digits = "0" | nonzero { digit } ;      (* no leading zero *)
nonzero     = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" ;

text        = bare | braced ;
bare        = ? one or more characters, none of them white space or { } \ ; , = @ ? ;
braced      = "{" { ? any character but } and \ ? | "\" ? any character ? } "}" ;
```

Separators are exactly one space and one `;`, outside braced text. Empty text is
written `{}`. Numbers follow JSON's syntax only: `0x10`, `.5`, `+1`, `01` and `Infinity`
are grammar errors, and a whole number (a duration, a tuplet, a slur, a verse, a beat, a
tremolo, an ending) has no fraction, exponent or leading zero.

### Marks

| Mark | Meaning |
| ---- | ------- |
| `3:2/8` | starts a tuplet group: 3 notes in the time of 2 eighths |
| `acciaccatura`, `appoggiatura` | a grace note (takes no bar time; not a rest, not tied, starts no tuplet) |
| `staccato` `accent` `tenuto` `fermata` `staccatissimo` `marcato` | articulations, one mark each, in order |
| `pppp` … `ffff`, `sf` `sfz` `sffz` `fz` `rf` `rfz` `fp` `sfp` `sfpp` `fzp` | a dynamic |
| `hairpin=cresc`, `hairpin=dim`, `hairpin=end` | starts or ends a hairpin at this event |
| `hairpinText=TEXT`, then `dashes` | the hairpin written as words ("cresc."), with dashes; needs `hairpin=cresc` or `dim` on the same event |
| `pedal=down`, `up`, `change` | the sustain pedal at the event's start |
| `pedalAt=48:up,96:down` | pedal changes inside the event, in ticks from its start, increasing |
| `(1` … `1)` | slur 1 starts at this event, ends at that one; slur numbers 1 to 16; ends are written before starts |
| `trem=3`, `trem=1,pair`, `trem=2,unmeasured` | tremolo strokes; `pair` alternates with the voice's next note |
| `orn=trill,upper=E5,line` | an ornament with its auxiliary pitches (below) |
| `pizz`, `arco` | string technique |
| `ottava=8va` (`8vb`, `15ma`, `15mb`, `end`) | an octave line starts (or ends) |
| `words=TEXT` | a tempo or expression word over the event; one mark per entry, in order |
| `rehearsal=TEXT` | a rehearsal mark |
| `arp=up`, `arp=down` | a rolled chord |
| `chordVel=0.5,0.62` | one velocity per chord pitch after the first |
| `lyric=Twin-`, `lyric2=-kle_` | a lyric syllable of verse 1, 2 … 8, one per verse, verses increasing |
| `blend` | a chord that takes time, without `chordVel`, plays as one sound |

Ornament auxiliaries: a `trill` has `upper` and no `lower`; a `mordent` has `lower` and no
`upper`; an `invertedMordent` has `upper` and no `lower`; the four turns have both. Only a
trill has `line`. `accUpper` and `accLower` (−2 to 2, 0 a natural) are the accidentals
written above or below the sign.

Verse 1 is written `lyric=` and nothing else; `lyric1=` is not a mark. A lyric syllable is `begin` with a trailing `-` (`Twin-`), `middle` with both (`-kle-`),
`end` with a leading `-` (`-kle`) and a whole word with none (`star`); a final `_` holds
the syllable over the following notes (`star_`). A syllable that starts with `-` or ends
with `-` or `_` is braced.

Pitches are written as the bar's key spells them (F# in D major, Gb in Db major); any
spelling of a pitch reads. Numbers are written as JSON writes them, rounded to six
decimals.

### Event examples

| Event string | Meaning |
| ------------ | ------- |
| `C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)` | a slurred phrase from mf |
| `C4+E4+G4/2;arp=up r/4 G3/4~` | a rolled chord, a rest, a G tied into the next bar |
| `D5/16;acciaccatura C5/4 r/2.` | a grace note before C5 |
| `E5/8;3:2/8 D5/8 C5/8 B4/4 r/4 v2: G4/2. r/4` | a triplet, with voice 2 under it |
| `A4/2;lyric=Hal-;lyric2=Glo- A4/2;lyric=-le-;lyric2=-ry` | two verses of lyrics |
| `r/1;words={Allegro, ma non troppo}` | a tempo word on a whole rest |
| `C4/4@0.6 C4/4@0.8 C4/2;fermata` | velocities, then a held note |

## Pattern strings

An auto track's pattern (the track's `pattern`, a section's `patterns`, a bar's
`barPatterns`) is its role, then its fields as `name=value` separated by one space.
`silent` silences the track there. Pitches are MIDI numbers (0 to 127); lists are
comma-separated. Every field of the role is required except `pitch`; another field is
refused.

| Role    | Fields |
| ------- | ------ |
| `pad`   | `low` (the lowest pitch of the held chord) |
| `arp`   | `low`, `rootLow`, `order` (chord-tone indexes 0 to 15), `rate` (4, 8 or 16 notes a whole), `velocities` |
| `bass`  | `low`, `hits` (`beat:dur:interval`, beats in quarters from 0, `interval` in semitones from the root, −24 to 24; may be empty: `hits=`) |
| `drums` | `steps` (one velocity per sixteenth, 1 to 128), optional `pitch` |

```text
silent
pad low=48
arp low=55 rootLow=43 order=0,1,2,1 rate=8 velocities=0.8,0.6,0.7,0.6
bass low=36 hits=0:1:0,2:1:7
drums steps=0.9,0,0.4,0 pitch=42
```

A pattern must fit its track's role.

## A worked example

```json
{
  "format": "gladmusic",
  "schema": 1,
  "meta": {"title": "Harbour Song", "composer": "A. Writer"},
  "global": {"bpm": 96, "key": "G major", "timeSig": [4, 4]},
  "seed": 42,
  "form": ["verse", "chorus", "verse", "chorus"],
  "tracks": [
    {"id": "voice", "name": "Flute", "kind": "notes", "instrument": {"preset": "flute", "params": {}}, "mix": {"gainDb": 0, "pan": 0, "reverbSend": 0.25, "mute": false, "solo": false}, "clef": "treble"},
    {"id": "pad", "name": "Strings", "kind": "auto", "role": "pad", "pattern": "pad low=48", "instrument": {"preset": "stringPad", "params": {}}, "mix": {"gainDb": -8, "pan": 0, "reverbSend": 0.3, "mute": false, "solo": false}},
    {"id": "bass", "name": "Bass", "kind": "auto", "role": "bass", "pattern": "bass low=36 hits=0:1:0,2:1:7", "instrument": {"preset": "fingerBass", "params": {}}, "mix": {"gainDb": -4, "pan": 0, "reverbSend": 0, "mute": false, "solo": false}},
    {"id": "kick", "name": "Kick", "kind": "auto", "role": "drums", "pattern": "drums steps=0.9,0,0,0,0,0,0,0,0.8,0,0,0,0,0,0,0", "instrument": {"preset": "kick", "params": {}}, "mix": {"gainDb": -3, "pan": 0, "reverbSend": 0, "mute": false, "solo": false}}
  ],
  "master": {
    "reverb": {"decay": 1.8, "preDelayMs": 20, "damping": 0.5, "wet": 0.18},
    "driveDb": 1.6,
    "gainDb": 0,
    "limiter": true
  },
  "sections": [
    {
      "id": "verse",
      "name": "Verse",
      "bars": [
        "G",
        "C D@3",
        "Em",
        "D repeatEnd=2"
      ],
      "notes": {
        "voice": [
          "D4/4;mp;(1;lyric=Down B4/4;lyric=by A4/4;lyric=the G4/4;1);lyric=sea",
          "E4/8;3:2/8 G4/8 A4/8 B4/4 A4/2",
          "G4/2.;hairpin=cresc r/4",
          "A4/1;fermata;hairpin=end v2: D4/2 F#4/2"
        ]
      },
      "barPatterns": {
        "kick": [
          "silent",
          null,
          null,
          null
        ]
      },
      "mix": {"pad": {"gainDb": -6}}
    },
    {
      "id": "chorus",
      "name": "Chorus",
      "bars": [
        "C",
        "G/B",
        "Am7",
        "D7 fine"
      ],
      "notes": {
        "voice": [
          "E5/4;accent;f D5/8 C5/8 B4/4 C5/4",
          "D5/2~ D5/8 B4/8 G4/4",
          "C5/4.@0.8 B4/8 A4/4 G4/4",
          "F#4/2;staccato r/2"
        ]
      }
    }
  ],
  "extensions": {"com.example.rehearsal": {"lastPractised": "2026-11-20"}}
}
```

- Four tracks: a flute that plays written notes, and three auto tracks (a string pad, a
  bass line and a kick drum) that play from the chord symbols in `bars`.
- `form` plays the verse, the chorus, the verse and the chorus again.
- The verse's first bar sets mp, starts slur 1 and carries one lyric syllable a note; bar 2
  starts with a triplet of eighths; bar 3 starts a crescendo; bar 4 ends it on a held A
  with a fermata, voice 2 below it, and `repeatEnd=2` plays the verse twice.
- The kick is silent in the verse's first bar (`barPatterns`), and the pad is 6 dB
  quieter in the verse (`mix`).
- In the chorus, `D5/2~` ties into the next D5, `@0.8` plays a note at 80 % velocity,
  and `G/B` is a slash chord.
- `extensions` carries another program's data (here a practice log's date): GladOffice
  keeps it and writes it back unchanged.

## Layout

A writer may lay the JSON out as it likes; GladOffice writes one fixed layout, so that a
file saved twice is the same bytes and a change to one bar is a one-line diff:

- keys in the order of the tables above;
- an object or array that fits in 96 characters on one line;
- every element of an array of objects on its own line, and every bar string on its own
  line;
- two-space indentation and a final newline;
- empty containers that mean the same as none (a bar's empty chord list, an empty
  `patterns` or section `mix`, an empty slur) left out;
- an `extensions` object as the last key of its envelope, track or section, laid out like
  the rest but with its numbers exactly as JSON writes them (not rounded); an empty `{}`
  is kept.

Reading a file that GladOffice wrote and writing it again gives the same bytes.

## Versions and extensions

There is one version, `"schema": 1`. A reader refuses a file whose `schema` is anything
else ("unsupported schema version … (this app reads 1)"), so a newer file is never opened
and saved back with what this version does not know dropped. A new field always comes with
a new `schema`; it never goes into `extensions`.

A key the format does not define is refused, and the error names its path
(`sections[1].extra: unknown field`). The one
exception is an `extensions` object on the envelope, a track or a section: GladOffice
keeps its contents verbatim, writes them back when it saves and never interprets them.
It must be a JSON object ("extensions must be a JSON object"). No operation, render,
check or export reads it; a duplicated track or section takes a copy of it, and MusicXML,
MIDI, ABC and the clipboard do not carry it. Name the keys inside it so they will not
clash with another program's (the worked example uses `"com.example.rehearsal"`).

## Validation

The strict gate, `parseMusicFile(bytes | text)`, refuses with `MusicFileError` naming the
place of the error in the score model (`sections[0].bars[3].notes.melody[2].dur`), or, for
a grammar error, the bar's string in the file (`sections[0].notes.melody[3]`) and the
token. It refuses:

- text that does not follow the grammar, unknown keys outside `extensions`, wrong types, an unknown `format`,
  a `schema` other than 1;
- duplicate track or section ids, `form` naming an unknown section, track ids in `notes`
  that are not notes tracks, ids in `barPatterns`, `patterns` that are not auto tracks,
  and ids in a section's `mix` that are not tracks;
- a pattern that does not fit its track's role, a notes track with a `role` or `pattern`,
  an auto track without them or with a `clef`, and a parameter name the preset does not
  have;
- a duration outside the allowed set (one dot on whole to 32nd, two dots on whole to
  16th), a tuplet group that does not close or nests, a grace note that is a rest, tied or
  starts a tuplet, a tie on a rest, an ornament without the auxiliary its type needs, `hairpinText`
  without a starting hairpin, a tremolo on a rest or a grace note, a two-note tremolo with
  no following note in its voice, a tie naming a pitch the event does not have, a chord on
  a rest, a `chordVel` whose length differs from the chord's, `pedalAt` positions that do
  not increase, `tempoAt` positions that do not increase or lie past the bar's end, a lyric on a rest or two lyrics of
  one verse on a note, a `blend` that is not a chord taking time without `chordVel`, and a
  chord symbol past the bar's beats;
- more than 64 sections, 4096 bars a section, 256 `form` entries, 64 tracks or 256 events
  a track in one bar, and values outside the ranges in `packages/music-core/src/file.ts`.

Values that are well-formed but questionable open: a bar that is not full, a note out of
an instrument's range, an unknown chord symbol, a parameter out of range. The score check
(`checkScore`, `packages/music-core/src/check.ts`) reports them.

From the command line, `gladoffice music check song.gladmusic --json` runs both
([packages/cli/README.md](../../packages/cli/README.md)). The examples on this page are
read by the real reader in `packages/music-core/tests/format-doc.test.ts`, so they cannot
drift from the code.

There is no JSON Schema for `.gladmusic`: the structure is in the bar, event and pattern
strings, which a JSON Schema could only check as strings. The grammar above and the gate
are the definition.
