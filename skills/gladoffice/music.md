<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# GladOffice music (`music`, .gladmusic)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `music` (.gladmusic).

## Commands

- `gladoffice music create --out <file.gladmusic> [--title t] [--key k] [--bpm n] [--meter n/d] [--chords "C G | Am F"] [--style pop|ballad|ambient|piano] [--abc <file.abc>]` / `gladoffice music read <file> [--section id] [--timeline]` / `gladoffice music apply <file> --ops <file> [--dry-run] [--quiet] [--out <path>]` / `gladoffice music check <file>` / `gladoffice music conform [file] --anchors <file> [--pulse s] [--apply]`: GladOffice music: a new song from the starter (chords with pad, arpeggio, bass and drums, an empty melody track; without `--chords` the starter's progression in `--key`); `read` gives the score as text (sections, bars 1-based, each bar's chords and notes as the `.gladmusic` file writes them: `C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)`, an event `pitch/duration[~][@velocity]` then `;`-marks, `v2:` before voice 2); the `setBarNotes` op writes bars back in that same notation (`"G4/4 B4/4 D5/2 | C5/1"`, `|` between bars), the quick way to write a melody; `apply` runs every op of the music editor (`guide music <group>`: notes, expression, lyrics, clipboard, harmony, structure, tracks, sound, song) as one batch (strict by default; `--mode best-effort`), `setAccompanimentStyle` restyling a song's band (pop, ballad, rock, disco, bossa, waltz); `check` lists bars not full, notes out of range, unknown chords; `read --timeline` gives each played bar's start second, meter and tempo; `apply --quiet` counts ops by name; `conform` plans bars so a film's anchors (hits, accents, stops, in seconds) land on downbeats, written only with `--apply`
- `gladoffice music render <file> --out <song.wav|song.mp3|song.flac|score.pdf|score.svg|score.png> [--format f] [--bits 16|24] [--start s] [--end s] [--tail] [--stems [--include-muted]] [--no-accompaniment] [--allow-missing-fonts] [--reference take.wav] [--mix score|both|reference]` / `gladoffice music harmonize <file> --section id [--bar n] [--to-bar n] [--track id] [--voice n]`: Audio with the editor's synthesizer (`detail.peakDb`, `detail.silent`; `--tail` keeps the release and reverb after the score's end; Ogg is not available in the CLI; `--stems` writes every track as its own file beside `--out`, `song 01 Piano.wav`, … (`detail.files`), of one length and without the master compressor and limiter, muted tracks only with `--include-muted`; `--reference` mixes in the song's reference recording, WAV or FLAC, at its offset and volume, and `--mix reference` writes it alone aligned to bar 1), or the score as PDF, SVG or PNG (PNG needs a local Chrome, Chromium or Edge; a PDF refuses lyrics no font draws, `unsupported`, unless `--allow-missing-fonts`); chord suggestions from the melody with alternatives, nothing written (apply with the `harmonize` or `setChord` ops)
- `gladoffice music search [words] [--style l] [--mood l] [--use l] [--tag l] [--instrument l] [--place l] [--tempo l] [--length l] [--loop] [--sort default|popularity|name|author|length|tempo] [--limit n] [--lang x]` / `gladoffice music open <piece-id> --out <file.gladmusic>`: The music library (about 1,100 instrumental pieces, where the music library is installed): search by words and comma-separated filters, then copy a piece into a file. `convert` turns `.gladmusic` into `--to musicxml|mid|midi|abc` and MusicXML/MIDI/ABC into `--to gladmusic`; `music create --abc` makes a song from ABC notation

## Which command

| Task                                                        | Command path                                                                                                                                                                                                                                  | Not for                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| A song, a jingle or background music (.gladmusic, WAV, MP3) | `music search <words> --mood … --use …` → `music open <id>` for ready-made music, or `music create --key --meter --chords --style` → `music read` → `guide music notes` → `music apply --ops` → `music check` → `music render --out song.mp3` | sheet music: `music render --out score.pdf` (or .svg, .png) |

## Before you say "done"

Three lines per artifact, every time:

| Artifact | 1. Check                                                                                | 2. Re-read                                                              | 3. Report                        |
| -------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------- |
| Music    | `music check song.gladmusic --json` → no errors; `music render` → `detail.silent` false | `music read song.gladmusic`: the melody and chords where you meant them | The `.gladmusic` and audio paths |
