<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladmusic` format (schema 2)

A `.gladmusic` file is a song or score made in the GladOffice Music & Scores app. It is
UTF-8 JSON: a small envelope for the structure (meta, global settings, play order,
tracks, master, sections) in which the notes, chord symbols, bar marks and accompaniment
patterns are compact text. A section is a list of **bars**, and a bar is an object that
holds one string per track playing in it and its own bar string. Any JSON tool opens it,
a change to one track in one bar is a one-line diff, and two people who add a bar and a
track on two git branches get a file that merges and opens.

**Status: compatible from Alpha on.** From Alpha on, changes are additive and compatible;
a file of a newer minor version opens read-only ([README.md](README.md), Status).

|               |                                          |
| ------------- | ---------------------------------------- |
| Extension     | `.gladmusic`                             |
| Media type    | `application/vnd.gladoffice.music+json`  |
| Encoding      | UTF-8 JSON (a leading byte order mark is ignored) |
| Version field | `"schema": 2` and, for a file that uses what a minor version added, `"minor": 1` or `2` (this version is 2.2; Versions and extensions) |
| JSON Schema   | [gladoffice.com/schema/gladmusic.json](https://gladoffice.com/schema/gladmusic.json) (pinned: [gladmusic-2.2.json](https://gladoffice.com/schema/gladmusic-2.2.json)) |
| Reader        | `readMusicFile` / `parseMusicFile` (`packages/music-core/src/file.ts`) |
| Writer        | `serializeText` / `writeMusicText` (`packages/music-core/src/file-text.ts`) |

The specification the code follows is
[docs/spec/music/format-ops.md](../spec/music/format-ops.md) (File format); the meaning of
each field of the score is in [docs/spec/music/score-model.md](../spec/music/score-model.md).
This page describes the file for someone who writes a reader or a writer.

The strings in it (event strings, bar strings, pattern strings, below) are also the
notation GladOffice's AI tools read and write: `gladoffice music read` and MCP
`music_read` print them, and the `setBarNotes` operation takes them. One notation
everywhere.

## A minimal file

```json
{
  "format": "gladmusic",
  "schema": 2,
  "synth": 1,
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
        {
          "melody": "C4/4 E4/4 G4/4 C5/4",
          "bar": "C"
        }
      ]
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
| `schema`   | the major version, `2` |
| `minor`    | optional; the minor version, a whole number (absent: 0); GladOffice writes `2` when a bar has a curve of a track's volume or pan or a clef change (Bar strings), a track has a `transpose` or `tab`, a note has `strings` or the song has `fills`, else `1` when a track keeps its sound (`instrument.voice`) or the song has `lyrics` or a `reference`, and none otherwise |
| `synth`    | the synth version the file was made for, a whole number 1 or more; GladOffice writes `1` (absent: 1). A later GladOffice whose instruments sound different raises it and keeps a file of an older `synth` sounding as it did, or says that it plays it differently; a file of a higher `synth` than the reader has plays with the reader's own synth, which may sound different, and is written back with its number |
| `meta`     | `title` (a string of at most 200 characters; the file's own, never taken from the file name), then, all optional, the common metadata (`description`, `keywords`, `authors`, `license`, `licenseText`, `source`, `language`) and `transcription` (The song's metadata, below) |
| `global`   | `bpm` (number), `key` (`"D major"`, `"B minor"`), `timeSig` (`[upper, lower]`, upper 1 to 16, lower 2, 4 or 8), and optionally `"fills": true` (2.2): the auto kick, snare and hi-hat end each section but the song's last with a fill |
| `lyrics`   | optional (2.1): the song's lyric versions and the default one (Lyric versions, below); required when an event has a lyric |
| `seed`     | an integer 0 to 4294967295; every random value of a render derives from it, so a file sounds the same everywhere |
| `form`     | section ids in play order (1 to 256 entries); a section may repeat |
| `tracks`   | 1 to 64 tracks (below) |
| `master`   | `reverb` (`decay` seconds, `preDelayMs`, `damping` 0 to 1, `wet`), `driveDb`, `gainDb`, `limiter` (boolean), optional `compression` (0 off to 2; 1 when absent) |
| `reference` | optional (2.1): the song's reference recording, described but never held: `name` (1 to 255 characters), `hash` (SHA-256 of its bytes, 64 lowercase hex digits), `size` (bytes), `offsetMs` (where bar 1 starts in it, −3600000 to 3600000), `volume` (0 to 2), `muted` (boolean); all six are written. The bytes stay on the device that added them ([reference.md](../spec/music/reference.md)) |
| `sections` | 1 to 64 sections (below), in the order the score shows them |
| `extensions` | optional; data of other programs, kept verbatim and never interpreted |

### The song's metadata

`meta` holds the common metadata of every GladOffice format ([README.md](README.md), Common
metadata) and one field of music's own, `transcription`. `title`
is required, a string of at most 200 characters; every other field is optional. The roles a song's `authors` usually
take are `composer`, `lyricist` and `arranger`. GladOffice writes the fields in this order:
`title`, `description`, `keywords`, `authors`, `license`, `licenseText`, `source`,
`language`, `transcription`, laid out as the rest of the envelope (Layout, below): `meta` is
one line when it fits, and otherwise a field a line, each laid out the same way.

`transcription` is the record of a piece transcribed from a public-domain or CC0 score (the
library's classical pieces): `edition` (optional, the edition transcribed), `deviations` (a
list of what the transcription had to drop, approximate, repair or correct: `kind` one of
`dropped`, `approximated`, `kept`, `repaired`, `differs`, `corrected`, optional `part` and `measure`,
`what`, optional `explained`), `others` (optional, up to 16 other sources of a piece restored
from several: `url`, optional `edition`, `license` `"CC0"` or `"public-domain"`) and `record`
(optional, the URL of the repair record). The piece's own source is `source` (its URL), and
its licence `license` `"CC0-1.0"`, or `licenseText` `"Public domain"`.

### Tracks

| Key          | Value |
| ------------ | ----- |
| `id`         | 1 to 40 letters, digits, `-` or `_`; unique; never `bar` (a bar object's key for its bar string) |
| `name`       | up to 80 characters |
| `kind`       | `"notes"` (written notes) or `"auto"` (plays a pattern from the chord symbols) |
| `role`       | auto tracks only, required there: `pad`, `arp`, `bass` or `drums` |
| `pattern`    | auto tracks only, required there: a pattern string of the track's role (below) |
| `instrument` | `preset` (an instrument name such as `piano`, `violin`, `flute`, `fingerBass`, `kick`; the list is `PRESET_NAMES` in `packages/music-core/src/model.ts`; a renamed preset opens under its new name; a name this version does not know is kept with its `params` and plays as a fallback: the nearest preset for a removed one, else its role's preset for an auto track, else the piano: README, Names from a growing list) and `params` (an object of that preset's parameter names to numbers; `{}` keeps the preset's defaults; a name the preset no longer has is kept but does not play); optional, both or neither (2.1): `engine` (the voice engine version, a whole number 1 to 1000; GladOffice writes `1`) and `voice` (the track's sound itself, below: Kept instrument sounds) |
| `mix`        | `gainDb`, `pan`, `reverbSend` (numbers), `mute`, `solo` (booleans); all five are written |
| `clef`       | notes tracks only, optional: `treble`, `bass`, `alto` or `tenor`; absent, the app chooses |
| `transpose`  | 2.2, notes tracks only, optional: how many semitones the part sounds from where its player reads it (a B♭ clarinet `-2`), a whole number from -36 to 36, not 0. The file's notes, chords and key stay the sounding ones; only the drawn staff moves |
| `tab`        | 2.2, notes tracks only, optional: the tablature under its staff. `strings`: the open strings' MIDI pitches, string 1 (the top line, the thinnest) first, 3 to 10 whole numbers (a guitar `[64, 59, 55, 50, 45, 40]`); `capo`, optional: the fret it is on, 1 to 12. Frets are not stored: GladOffice chooses them, and a note's `strings` mark chooses its strings |
| `part`       | optional (2.1): 1 to 64 characters naming the part the track is a staff of; neighbouring tracks with the same `part` are one instrument's grand staff (a MusicXML import writes the part's id on each staff of a part of several staves; a MusicXML export writes each track as a part of its own and leaves `part` out) |
| `extensions` | optional; data of other programs, kept verbatim and never interpreted |

### Sections

| Key           | Value |
| ------------- | ----- |
| `id`, `name`  | as a track's |
| `patterns`    | optional; per auto track id, the section's own pattern string (`"silent"` silences the track in the section) |
| `mix`         | optional; per track id, `gainDb` (−24 to +12, added to the track's level), `mute: true`, `cutTails: true` |
| `cutTails`    | optional `true`: sound still ringing from earlier bars stops at the section's start |
| `bars`        | 1 to 4096 bar objects (below), one per bar, in order |
| `extensions`  | optional; data of other programs, kept verbatim and never interpreted |

### Bars

A bar object's keys are track ids and `bar`:

| Key            | Value |
| -------------- | ----- |
| a notes track's id | the track's event string for the bar (below); `""` is a bar that holds the track with no events. A track the bar does not hold is left out: a full-bar rest |
| an auto track's id | a pattern string (below) that replaces the track's pattern in this bar only; left out, the section's pattern plays, or else the track's |
| `bar`          | the bar string (below): key, tempo and meter changes, chord symbols, repeats and jumps; `""` when the bar has none. GladOffice always writes it; a reader takes an absent `bar` as `""` |

Any other key is refused (`sections[0].bars[2].flute: "flute" is not a track`). A bar
override wins over the section's pattern, which wins over the track's.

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
| `volume[TRACK]=0:-60,96:0`   | 2.2: a curve of track `TRACK`'s volume: tick : dB, …; the dB are added to the track's level, −60 (silence) to 12 |
| `pan[TRACK]=0:-1,144:1`      | 2.2: a curve of its pan: tick : pan, …; −1 (left) to 1 (right), in place of the track's `pan` |
| `clef[TRACK]=bass`           | 2.2: notes track `TRACK`'s staff changes to this clef (`treble`, `bass`, `alto` or `tenor`) from this bar to its next change, on through the sections in the order of `sections`; it moves no note |
| `segno`, `coda`, `repeatStart` | flags |
| `ending=1,2`                 | a volta: the passes that play this bar |
| `SYMBOL` or `SYMBOL@BEAT`    | a chord symbol at beat 1, or at whole beat `BEAT` (1-based) |
| `repeatEnd=2`                | the passage plays this many times |
| `fine`, `toCoda`             | flags |
| `jump=dc`, `jump=ds`         | D.C. or D.S. at the bar's end |
| `xml[TRACK]@TICK=TEXT`       | a MusicXML element the score keeps but does not model (2.1: Kept MusicXML elements, below), for notes track `TRACK` at `TICK` ticks from the bar's start; one token per element, last, in order |

A token that is none of the marks is a chord symbol. A chord lasts until the next one,
across bar lines. A symbol that reads as a flag, or holds a character that bare text
cannot hold (such as `=`), is braced: `{coda}`, `{N.C. 2}@3`. An unbraced `name=value`
token whose name is not a mark above is refused (a newer minor version's mark: Versions
and extensions).

**Curves** (2.2). The points of a track's curve lie in the bars they sound in: ticks from the
bar's start, rising, each before the bar's end, at most 256 in a bar for a track and a curve.
As the song plays, a repeat's points again each time, they make one curve: the value moves
in a straight line over time from point to point, across bars and sections, and holds before
the first point and after the last. Any track may have them, an accompaniment track too, and
a held note follows them while it sounds.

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
tuplet      = positive ":" positive "/" base ;  (* n : m / unit, on the group's first event;
                                                  2 <= n <= 64, 1 <= m <= 64, n <> m *)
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
            | "strings=" integer { "," integer }
            | "pedalAt=" number ":" pedal { "," number ":" pedal }
            | "lyric[" version-id "]" [ verse ] "=" syllable   (* verse 1 has no number *)
            | "xml" [ "[" pitch "]" ] "=" text ;  (* a kept MusicXML element; [pitch]: a chord's other pitch *)
verse       = "2" | "3" | "4" | "5" | "6" | "7" | "8" ;
version-id  = ? 1 to 24 letters, digits and hyphens, starting with a letter or digit ? ;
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
| `strings=2`, `strings=5,4,0` | the tablature string (2.2) chosen for each pitch, the first one's, then its chord's; 1 is the top line, 0: not chosen. A string that cannot play its pitch is passed over |
| `lyric[en]=Twin-`, `lyric[en]2=-kle_` | a lyric syllable of lyric version `en`, verse 1, 2 … 8; one per version and verse, versions in the order of `lyrics.versions`, verses increasing |
| `blend` | a chord that takes time, without `chordVel`, plays as one sound |
| `xml={<technical><up-bow/></technical>}`, `xml[E4]={…}` | a MusicXML element of the note the score keeps but does not model (2.1: Kept MusicXML elements, below); `[E4]` puts it on that pitch of the chord; last, in order |

Ornament auxiliaries: a `trill` has `upper` and no `lower`; a `mordent` has `lower` and no
`upper`; an `invertedMordent` has `upper` and no `lower`; the four turns have both. Only a
trill has `line`. `accUpper` and `accLower` (−2 to 2, 0 a natural) are the accidentals
written above or below the sign.

A lyric names its version in brackets: `lyric[en]=` is verse 1 of version `en` and nothing
else spells it (`lyric[en]1=` is not a mark, and a lyric without a version, `lyric=`, is
not one either); the version must be one of `lyrics.versions`. A lyric syllable is `begin` with a trailing `-` (`Twin-`), `middle` with both (`-kle-`),
`end` with a leading `-` (`-kle`) and a whole word with none (`star`); a final `_` holds
the syllable over the following notes (`star_`). A syllable that starts with `-` or ends
with `-` or `_` is braced.

Pitches are written as the bar's key spells them (F# in D major, Gb in Db major), and a note
that was written another way keeps its spelling (F# in Bb major); any spelling of a pitch
reads and sounds the same. Numbers are written as JSON writes them, rounded to six decimals.

### Event examples

| Event string | Meaning |
| ------------ | ------- |
| `C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)` | a slurred phrase from mf |
| `C4+E4+G4/2;arp=up r/4 G3/4~` | a rolled chord, a rest, a G tied into the next bar |
| `D5/16;acciaccatura C5/4 r/2.` | a grace note before C5 |
| `E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4` | a triplet, with voice 2 under it |
| `A4/2;lyric[en]=Hal-;lyric[en]2=Glo- A4/2;lyric[en]=-le-;lyric[en]2=-ry` | two verses of lyric version `en` |
| `G4/4;lyric[en]=Hap-;lyric[de]=Zum` | the same note in two lyric versions |
| `r/1;words={Allegro, ma non troppo}` | a tempo word on a whole rest |
| `C4/4@0.6 C4/4@0.8 C4/2;fermata` | velocities, then a held note |

### Kept MusicXML elements

Version 2.1: a score imported from MusicXML keeps, as written,
each MusicXML element GladOffice does not model (a bowing, a fingering, a bracket, figured
bass, a later clef, a bar style …), so an export to MusicXML gives it back. GladOffice does
not show, play or edit them; [score-model.md](../spec/music/score-model.md) (Kept MusicXML
elements) has their rules. An event's `xml=` marks and a bar string's `xml[TRACK]@TICK=`
tokens hold one element each as text (braced unless bare text can hold it): at most 4,000 characters, at most 16 per
event and 256 per bar; `TRACK` is a track id of the score, `TICK` a whole number. A program
that does not use them writes them back unchanged and never displays them as markup.

A fingered note is `C4/4;xml=<technical><fingering>1</fingering></technical>`; a final
barline in track `piano` is the bar token
`xml[piano]@192={<barline location="right"><bar-style>light-heavy</bar-style></barline>}`.

## Pattern strings

An auto track's pattern (the track's `pattern`, a section's `patterns`, a bar's override
under the track's id) is its role, then its fields as `name=value` separated by one space.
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

## Lyric versions

A song's words come in **versions** (version 2.1): the same
song sung in several languages, or two sets of words in one language. Each version has its
own verses 1 to 8, and every lyric mark names its version (`lyric[de]=Zum`). `lyrics` lists
the versions and says which one is the default:

```jsonc
"lyrics": {
  "default": "en",
  "versions": {
    "en": {"lang": "en"},
    "de": {"lang": "de"},
    "zh-hant": {"lang": "zh-Hant"},
    "en-2": {"lang": "en", "name": "Party words"}
  }
}
```

- `versions` holds 1 to 32 versions, in the order the editor lists them. A version's id is
  1 to 24 letters, digits and hyphens, starting with a letter or a digit; ids are short and
  stable (GladOffice names a new one after its language: `de`, then `de-2`). `lang` is a
  short BCP-47 tag: a language of two or three letters, then an optional four-letter script
  and an optional region (`zh`, `en`, `pt-BR`, `zh-Hant`; `und` when the language is not
  known, as for words imported from ABC or MIDI). `name` is optional, 1 to 64 characters, a
  label for a version that its language alone does not tell apart. Several versions may
  share a language.
- `default` names one of `versions`: the version the score shows, and the one exports
  write (MusicXML, PDF, images, ABC; MIDI carries no words). Saving in the editor makes the version shown
  the default.
- A version may have no syllables yet (just made). A lyric mark that names a version not in
  `versions`, and a lyric mark in a file without `lyrics`, are errors.
- A file with `lyrics` says `"minor": 1` or more; a song without words has no `lyrics`.

## Kept instrument sounds

A track's sound is normally its preset, as the GladOffice that plays the file makes it:
a later version that improves a preset changes how the file sounds. A file can instead
**keep its sounds** (version 2.1; docs/spec/music.md, Instrument sounds as data): the
track's `instrument` then also holds `engine` and `voice`, the full description of the
sound in data, and every GladOffice that has that engine plays it the same.

```jsonc
{
  "preset": "pluck",
  "params": {"release": 0.4},
  "engine": 1,
  "voice": {
    "params": {
      "harmonics": {"default": 8, "min": 1, "max": 32, "step": 1},
      "baseDecay": {"default": 3, "min": 0, "max": 40, "step": 0.1},
      "decaySlope": {"default": 2.5, "min": 0, "max": 20, "step": 0.1},
      "release": {"default": 0.25, "min": 0.01, "max": 5, "step": 0.01, "unit": "s"}
    },
    "pitches": "each",
    "seconds": {"hold": 1, "plus": {"param": "release"}},
    "nodes": [
      {"id": "tone", "type": "partials", "count": {"param": "harmonics"}, "slope": {"param": "decaySlope"}},
      {"id": "out", "type": "envelope", "in": "tone", "attack": 0.002, "release": {"param": "release"}, "decay": {"param": "baseDecay"}}
    ]
  }
}
```

A voice is an object of:

| Key       | Value |
| --------- | ----- |
| `params`  | 0 to 64 parameters: a name (a letter, then up to 39 letters, digits or `_`) → `default`, `min`, `max` (numbers, min ≤ default ≤ max, at most 10⁶ in size), optional `step` (above 0) and `unit` (`s`, `Hz`, `cents` or `""`). The track's `params` give the values; a value is clamped to its range, a missing one is the default |
| `pitches` | how a chord plays: `each` (every pitch through the graph, summed), `chord` (all pitches through one graph run) or `once` (a drum: one run, at the first pitch); a graph with a `model:` node has none (the model decides) |
| `seconds` | how long one note sounds, from the time it is held: `hold` (a factor, 0 to 4) × the held time, plus `plus` (0 to 30 s), plus `ring` (0 to 60) / `per` (0.05 to 1000; at most 30 s); `ring` and `per` come together. A graph with a `model:` node has none |
| `nodes`   | 1 to 32 nodes, run in order; the last one is the sound, and every other one is read by a later node; at most 8 nodes' samples are needed at once |

A node is `id` (a lower-case letter, then up to 23 letters or digits; unique), `type`, `in`
for a processor (the id of an earlier node; a list of 2 to 16 for `mix`), and its fields.
A field is a number or `{"param": "name"}`, one of the voice's parameters, allowed only
when the parameter's whole range lies within the field's bounds. A field with a default
may be left out. A whole JSON voice is at most 64 KiB. The node types of engine 1:

| Type | Kind | Fields |
| ---- | ---- | ------ |
| `partials` | source | `count` (1 to 64 harmonics, rounded), `slope` (0 to 100: harmonic k fades as e^(−slope·k·t)), `rolloff` (0 to 8, default 1: harmonic k's level is k^−rolloff) |
| `table` | source | `count`, `rolloff` (as `partials`, without fading), `unison` (1 to 16 copies, rounded), `detune` (0 to 100 cents: the copies spread evenly over ±detune); each copy starts at a random phase |
| `saw` | source | `unison`, `detune` (as `table`): band-limited sawtooth copies, each at 1/unison, at random phases |
| `pulse` | source | `width` (0.01 to 0.99), `vibratoDepth` (0 to 1200 cents), `vibratoRate` (0 to 50 Hz): a band-limited pulse, 2 from low to high, without its mean |
| `sine` | source | `ratio` (0.125 to 32 times the pitch), `gain` (0 to 16, default 1), `fall` (0 to 1000, default 0: the gain fades as e^(−fall·t)); silent at or above half the sample rate |
| `sweep` | source | `freq`, `sweep` (0 to 20000 Hz), `sweepDecay` (0 to 1000): a sine at freq + sweep·e^(−sweepDecay·t), whatever the pitch |
| `partial` | source | `freq` (0 to 20000 Hz), `gain` (0 to 16), `decay` (0 to 1000): a sine at a fixed frequency fading as e^(−decay·t) |
| `noise` | source | `diff` (0, 1 or 2, a plain number: Gaussian noise differenced that often), `gain` (0 to 16, default 1) |
| `model:NAME` | source | none: GladOffice's built-in model `NAME` (one of the presets other than the eight above, such as `model:violin`) plays the note with all the voice's parameters; at most one in a voice |
| `envelope` | processor | `attack` (0 to 30 s, a linear rise), `hold` (0 to 4, default 1: × the held time), `release` (0 to 30 s, a linear fall after it), `decay` (0 to 1000, default 0: × e^(−decay·t)) |
| `decay` | processor | `rate` (0 to 1000), `gain` (0 to 16, default 1): × gain·e^(−rate·t) |
| `lowpass` | processor | `cutoff` (1 to 24000 Hz): a one-pole low-pass filter |
| `gain` | processor | `gain` (0 to 16) |
| `mix` | processor | none: the sum of its inputs, in order |
| `sampler` | source | reserved (Sampled instruments, below) |

The eight presets `pluck`, `pad`, `bass`, `squareLead`, `stringPad`, `kick`, `snare` and
`hat` are graphs of these nodes; every other preset is a `model:` node with its
parameters. An `engine` above the reader's, or a node type it does not know, keeps the
voice as written (and writes it back), and the track plays its preset instead, with a
notice; malformed voice data refuses the file (Validation).

### Sampled instruments

Reserved for a later version; GladOffice 2.1 cannot play them yet. A `sampler` node plays
recordings:

```jsonc
{"id": "out", "type": "sampler", "zones": [{"sample": "samples/c4.flac", "root": 60, "keys": [55, 66], "velocities": [0, 1], "loop": [44100, 88200]}]}
```

`zones` lists key ranges (MIDI, inclusive) and velocity ranges (0 to 1), each with the
sample file it plays, its root pitch and optional loop points (in samples). The samples
travel in a **package**: a ZIP file with the `.gladmusic` extension and the media type
`application/vnd.gladoffice.music+zip`, holding `score.gladmusic` (the score, a JSON file
as on this page) and a `samples/` folder. A reader tells it from a JSON file by its first
four bytes, the ZIP signature `PK` 03 04 (a JSON file starts with `{`, white space or a
byte order mark). GladOffice 2.1 opens a package's score read-only, plays a sampler track
as its preset and says "this file uses sampled instruments, which this version cannot play
yet"; saving a copy with Save As writes the score alone. GladOffice ships no recordings:
the samples in a file are the user's own, and their licence is the user's responsibility.

## A worked example

```json
{
  "format": "gladmusic",
  "schema": 2,
  "minor": 1,
  "synth": 1,
  "meta": {"title": "Harbour Song", "authors": [{"name": "A. Writer", "role": "composer"}]},
  "global": {"bpm": 96, "key": "G major", "timeSig": [4, 4]},
  "lyrics": {"default": "en", "versions": {"en": {"lang": "en"}}},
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
      "mix": {"pad": {"gainDb": -6}},
      "bars": [
        {
          "voice": "D4/4;mp;(1;lyric[en]=Down B4/4;lyric[en]=by A4/4;lyric[en]=the G4/4;1);lyric[en]=sea",
          "kick": "silent",
          "bar": "G"
        },
        {
          "voice": "E4/8;3:2/8 G4/8 A4/8 B4/4 A4/2",
          "bar": "C D@3"
        },
        {
          "voice": "G4/2.;hairpin=cresc r/4",
          "bar": "Em"
        },
        {
          "voice": "A4/1;fermata;hairpin=end v2: D4/2 F#4/2",
          "bar": "D repeatEnd=2"
        }
      ]
    },
    {
      "id": "chorus",
      "name": "Chorus",
      "bars": [
        {
          "voice": "E5/4;accent;f D5/8 C5/8 B4/4 C5/4",
          "bar": "C"
        },
        {
          "voice": "D5/2~ D5/8 B4/8 G4/4",
          "bar": "G/B"
        },
        {
          "voice": "C5/4.@0.8 B4/8 A4/4 G4/4",
          "bar": "Am7"
        },
        {
          "voice": "F#4/2;staccato r/2",
          "bar": "D7 fine"
        }
      ]
    }
  ],
  "extensions": {"com.example.rehearsal": {"lastPractised": "2026-11-20"}}
}
```

- Four tracks: a flute that plays written notes, and three auto tracks (a string pad, a
  bass line and a kick drum) that play from the chord symbols in `bars`.
- `form` plays the verse, the chorus, the verse and the chorus again.
- The song has one lyric version, English (`lyrics`), so the file is 2.1 (`"minor": 1`).
- The verse's first bar sets mp, starts slur 1 and carries one lyric syllable a note; bar 2
  starts with a triplet of eighths; bar 3 starts a crescendo; bar 4 ends it on a held A
  with a fermata, voice 2 below it, and `repeatEnd=2` plays the verse twice.
- The kick is silent in the verse's first bar (`"kick": "silent"` in that bar), and the
  pad is 6 dB quieter in the verse (`mix`).
- In the chorus, `D5/2~` ties into the next D5, `@0.8` plays a note at 80 % velocity,
  and `G/B` is a slash chord.
- `extensions` carries another program's data (here a practice log's date): GladOffice
  keeps it and writes it back unchanged.

## Layout

A writer may lay the JSON out as it likes; GladOffice writes one fixed layout, so that a
file saved twice is the same bytes, a change to one bar is a one-line diff, and git merges
changes to different bars and tracks:

- keys in the order of the tables above; in a bar object, the tracks in the order of
  `tracks`, then `bar`, always written;
- an object or array that fits in 96 characters on one line, except a bar object, which is
  always opened: one key per line, each string on its line however long;
- every element of an array of objects on its own line;
- two-space indentation and a final newline;
- empty containers that mean the same as none (a bar's empty chord list, an empty
  `patterns` or section `mix`, an empty slur) left out;
- an `extensions` object as the last key of its envelope, track or section, laid out like
  the rest but with its numbers exactly as JSON writes them (not rounded); an empty `{}`
  is kept.

Reading a file that GladOffice wrote and writing it again gives the same bytes. Because
`bar` closes every bar object, adding a track adds one line to each bar it plays in and
changes no line, and adding a bar adds lines between two bars (at a section's end it also
turns the last `}` into `},`): git merges a branch that added a bar with one that added a
track without a conflict, and the merged file opens (the new bar lacks the new track: a
full-bar rest there).

### Git

Keep the file's line ends as GladOffice writes them (LF) and let git diff it as text. A
`.gitattributes` line for a repository of scores:

```text
*.gladmusic text eol=lf diff
```

The title is in `meta.title`; nothing is taken from the file name, so renaming or moving a
file changes none of its bytes.

In the desktop app's git folders a `.gladmusic` stays a single file and each save is a
version ([docs/spec/git-folder.md](../spec/git-folder.md)).

## Versions and extensions

`schema` is the major version and the optional `minor` the minor one; this version is 2.2.
Version 2.2 added the curves of a track's volume and pan (the `volume[…]` and `pan[…]` bar
tokens: Bar strings), clef changes (the `clef[…]` bar tokens), a transposing part's `transpose` and a track's tablature (`tab`: Tracks; the notes' `strings`: Marks), and drum fills (`global.fills`); an older reader opens such a
song read-only, plays its steady levels and its drums without fills, and draws the part as it sounds, in its track's one clef and without tablature.
Version 2.1 added a track's kept sound (`instrument.engine` and `instrument.voice`: Kept
instrument sounds), lyric versions (`lyrics` and the `lyric[id]` marks: Lyric versions) and
the common metadata in `meta` with music's `transcription` (The song's metadata), the
reference recording's description (`reference`) and kept MusicXML elements (the `xml` marks
and bar tokens: Kept MusicXML elements); a 2.0
reader opens a file with kept sounds or lyrics read-only and plays the presets. Nothing was
released before 2.1, so 2.0 never had a lyric mark or metadata field of its own: words are
always in versions, and authors in `authors`. GladOffice writes the lowest version that holds
the song: `"minor": 2` when a bar has a curve or a clef change, a track a `transpose` or `tab`, a note `strings` or the song `fills`, `"minor": 1` when the song has `lyrics` or a `reference`, a track keeps its sound or a
note or bar keeps a MusicXML element, and no `minor`
(2.0) otherwise. Following the rule of [README.md](README.md) (Versions and extensions):

- A file of a **newer major** version (`"schema": 3`) is refused with the `newer_format`
  error of every format: "This song was made with a newer GladOffice (file schema 3; this
  version reads 2). Update GladOffice to open it." (the app shows its newer-file notice, the
  command line the `newer_format` code). An older schema gives "schema is not 2". A missing
  or non-integer schema gives "schema is not a number".
- A file of the same major and a **newer minor** version (`"schema": 2, "minor": 3`) opens:
  keys this version does not define and marks its grammar does not have (an unknown `;mark`
  or `;name=value` in an event string, an unknown `name=value` in a bar string, an unknown
  field of a pattern) are ignored. GladOffice says the file was made by a newer GladOffice
  and opens it **read-only until you save a copy with Save As**, so the original is never
  saved back without what this version did not understand. The command line reads, checks,
  renders and exports such a file, and refuses to write it back in place.
- At the same or an older minor version, a key or mark the format does not define is an
  error, as below.

A new field or mark of the format raises `minor` when an older reader may safely open the
file without it, and `schema` when it may not; it never goes into `extensions`. A writer
writes the lowest minor the file actually uses: a song that uses nothing a later minor added
has no `minor` (GladOffice 2.0 never writes one), so a later version's save of such a song
opens editable in an earlier one.

A score inside a `.glad` (a video's music, `media/<hash>.gladmusic`) is opaque bytes to the
design and kept verbatim; editing or rendering it again follows the score's own version, so
a score of a newer version is read-only there with the newer-file notice, and the `.glad`
does not change its own version for it ([README.md](README.md), Files inside files).

A key the format does not define is refused, and the error names its path
(`sections[1].extra: unknown field`). The one
exception is an `extensions` object on the envelope, a track or a section: GladOffice
keeps its contents verbatim, writes them back when it saves and never interprets them.
It must be a JSON object ("extensions must be a JSON object"). No operation, render,
check or export reads it; a duplicated track or section takes a copy of it, and MusicXML,
MIDI, ABC and the clipboard do not carry it. Name the keys inside it so they will not
clash with another program's (the worked example uses `"com.example.rehearsal"`).

Schema 1, the preview before 2.0, kept per-track lists parallel to the bars; GladOffice
does not read it. `bun tools/gladmusic-schema1.ts <file or folder>` in the GladOffice
repository converts a schema 1 file.

## Validation

The strict gate, `readMusicFile(bytes | text)` (or `parseMusicFile`, the score alone),
refuses with `MusicFileError` naming the place of the error in the score model
(`sections[0].bars[3].notes.melody[2].dur`), or, for a grammar error, the string in the
file (`sections[0].bars[3].melody`) and the token. It refuses:

- text that does not follow the grammar, unknown keys outside `extensions`, wrong types, an unknown `format`,
  a `schema` other than 2 (Versions and extensions);
- duplicate track or section ids, a track named `bar`, `form` naming an unknown section, a
  bar object key that is neither a track nor `bar`, ids in a section's `patterns` that are
  not auto tracks, and ids in a section's `mix` that are not tracks;
- a pattern that does not fit its track's role, a notes track with a `role` or `pattern`,
  and an auto track without them or with a `clef` (a parameter name a known preset does not
  have opens: it is kept, does not play, and the checker reports it);
- a duration outside the allowed set (one dot on whole to 32nd, two dots on whole to
  16th), a tuplet whose `n` is outside 2 to 64, whose `m` is outside 1 to 64 or equals `n`,
  a tuplet group that does not close or nests, a grace note that is a rest, tied or
  starts a tuplet, a tie on a rest, an ornament without the auxiliary its type needs, `hairpinText`
  without a starting hairpin, a tremolo on a rest or a grace note, a two-note tremolo with
  no following note in its voice, a tie naming a pitch the event does not have, a chord on
  a rest, a `chordVel` whose length differs from the chord's, `strings` whose length differs from the event's pitches, `pedalAt` positions that do
  not increase, `tempoAt` positions that do not increase or lie past the bar's end, a lyric on a rest, two lyrics of
  one version and verse on a note, a note's lyrics out of order, a `blend` that is not a chord taking time without `chordVel`, and a
  chord symbol past the bar's beats;
- more than 64 sections, 4096 bars a section, 256 `form` entries, 64 tracks or 1,024 events
  a track in one bar, and values outside the ranges in `packages/music-core/src/file.ts`;
- an `engine` without a `voice` or a `voice` without an `engine`, and voice data that
  breaks the rules of Kept instrument sounds: a key a node or the voice does not have, a
  number outside its field's bounds, a parameter whose range does not fit the field that
  uses it, an unknown parameter, an `in` that does not name an earlier node, a duplicate
  id, a node no later node reads (but the last), more than 8 nodes' samples needed at once
  (a node's samples are needed from it to its last reader), more than 32 nodes or 64
  parameters, more than 64 KiB of JSON (`tracks[0].instrument.voice.nodes[1].cutoff: 30000 is outside 1-24000`),
  and a kept voice in a file without `"minor": 1` or more;
- `lyrics` that break the rules of Lyric versions (`lyrics.default: "fr" is not one of the
  versions`, `lyrics.versions.de.lang: expected a short BCP-47 language tag`), `lyrics` in a
  file without `"minor": 1` or more, and a lyric mark whose version is not in `lyrics`
  (`sections[0].bars[0].voice: lyric version "fr" is not in lyrics`);
- a `meta` field that breaks the rules of the common metadata ([README.md](README.md),
  Common metadata: `meta.authors[0].name`, `meta.license`, `meta.language[1]`), and a
  `transcription` that breaks the rules above.

Values that are well-formed but questionable open: a bar that is not full, a note out of
an instrument's range, an unknown chord symbol, a parameter out of range. The score check
(`checkScore`, `packages/music-core/src/check.ts`) reports them.

From the command line, `gladoffice music check song.gladmusic --json` runs both
([packages/cli/README.md](../../packages/cli/README.md)). The examples on this page are
read by the real reader in `packages/music-core/tests/format-doc.test.ts`, so they cannot
drift from the code.

The [JSON Schema](https://gladoffice.com/schema/gladmusic.json) (2020-12) checks the
envelope: its keys, their types and ranges, and that every bar is an object of strings.
The strings inside are the grammar's, which the schema only checks as strings; the grammar
above and the gate are the definition.
