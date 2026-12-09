<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: reference audio

Part of [music.md](../music.md). Owner decision, 2026-12-08, for Alpha: a song has at most
**one reference recording**, to listen to while writing or aligning the score. It is not a
multitrack recorder and never time-stretched (Beta).

## The file keeps a description, never the sound

The audio bytes never go into `.gladmusic`. The envelope's optional `reference` (2.1,
[gladmusic.md](../../format/gladmusic.md#the-envelope)) describes it:

| Field      | Value                                                            |
| ---------- | ---------------------------------------------------------------- |
| `name`     | the file name it was added from, 1 to 255 characters             |
| `hash`     | SHA-256 of the file's bytes, 64 lowercase hex digits             |
| `size`     | the file's length in bytes                                       |
| `offsetMs` | where bar 1 starts in the recording, ms, −3,600,000 to 3,600,000 |
| `volume`   | its level in the mix, 0 to 2 (1 as recorded)                     |
| `muted`    | whether playback leaves it out                                   |

A song with a reference is written as 2.1. A file without one reads and writes as before; a
newer minor's unknown fields inside it are ignored like any other (Versions and extensions).

The bytes live in the browser's IndexedDB (database `gladoffice-music-reference`, store
`files`, keyed by the hash), so the song opens with its recording on the same device. Remove,
or Replace with another recording, deletes the bytes it no longer uses (owner decision,
2026-12-09): the editor keeps them in memory with its history, and Undo or Redo that brings the
recording back writes them again; closing the tab drops them with the history. They are
deleted only when no open song uses them: each open song holds its recording (a shared Web
Lock named for the hash, so other tabs and windows count; songs in the same page count too),
and the bytes go only when none holds it. A closed song saved with that recording then opens
with "Reference audio {name} is not on this device" and Choose file.

## Editor

- **File › Add reference audio…** (Replace reference audio… once there is one) picks any
  audio the browser decodes. The file's hash and size are taken, its bytes stored, and the
  `setReference` op writes the description (one undoable step).
- A thin **strip above the score** shows the waveform on the score's time line, with a line
  at each bar's start (the score shows the numbers). Dragging it sideways, or the arrow keys
  (50 ms, Shift 1 s), move the recording (sets `offsetMs`). Its controls: listen (Both, Score only, Reference only; not
  saved), mute, volume, **Bar 1 starts here** (during playback: the recording's current
  moment becomes bar 1 and the score goes to bar 1, the recording playing on), **Detect
  tempo** (hears the recording with the hum analysis, `hum.md` steps 1 to 4, and its tempo
  estimate, then `setGlobal` writes the tempo) and **Remove** (`clearReference`); Replace is
  the File menu's.
- Bytes missing on this device: the strip says "Reference audio {name} is not on this
  device" with **Choose file…**. A file with another hash is taken with a notice ("This is not
  the same file as before"); its hash and size are written.
- Playback mixes the recording at `volume` with the score, scheduled on the score's clock
  (seek, loop and handover follow it; a loop the recording does not cover from start to end
  plays without it). Mute or Score only silences it; Reference only silences the score. A
  song with a reference plays even when its score has no notes yet.
- The code (strip, decoding, storage, tempo) loads on first use, with a song that has a
  reference or the menu item (the Music kind's `onUseAfterOpen`). The first open holds only
  the menu item and the player's hook.

## Export

With a reference, File › Export offers **Audio: Score only** (the default, each time the song
opens), **Audio: Score + reference** and **Audio: Reference only**, for WAV, MP3, M4A, Ogg and
FLAC. The mix is the score plus the recording at `volume` (mute is a playback setting and does
not apply). Reference only is the recording **aligned**: from bar 1 (the head before
`offsetMs` trimmed, or silence before it when `offsetMs` is negative) and exactly as long as
the score's export (padded with silence or cut), at its own level. A mono recording plays in
both channels; one at another rate is resampled (linear). Score PDF, SVG, PNG, MusicXML,
MIDI and ABC never include it.

## Ops, command line and MCP

- `setReference` `{name?, hash?, size?, offsetMs?, volume?, muted?}`: the first one needs
  `name`, `hash` and `size`; afterwards each field it names changes. `clearReference` removes
  it. `music read` prints `Reference: …` (or `Reference: none`).
- `detectTempo` `{file?}`, sent alone: the recording's tempo written as `setGlobal` `bpm`
  (the first 3 minutes are heard). The command line and MCP need `file` (WAV or FLAC); the
  editor's AI uses the song's reference on this device.
- `music render --reference <file> [--mix score|both|reference]` (MCP `music_render`
  `reference`, `mix`): WAV or FLAC, read as `transcribeAudio` reads them; the default mix with a
  reference is `both`. The song's `offsetMs` and `volume` apply (0 and 1 without one); a file
  whose hash differs from the song's warns (`reference_mismatch`). `--start` and `--end` cut
  the recording at the same moments, before it is resampled: only the part the render keeps
  is resampled, so a short render of a long take holds no resampled copy of the whole take.

## Acceptance

- `reference round-trips through the file and keeps a song without one at 2.0`
- `reference fields a newer minor adds are ignored`
- `alignReference trims the head for a positive offset`
- `alignReference pads silence for a negative offset`
- `alignReference is exactly the length asked`
- `mixReference writes score, both and reference`
- `mixReference resamples and spreads a mono recording`
- `mixReference resamples only the part a short render uses`
- `setReference needs name, hash and size the first time`
- `clearReference removes it`
- `detectTempo hears a steady pulse`
- `reference store restores the bytes by hash`
- `Remove deletes the stored recording, Undo writes it back and closing drops it`
- `a recording another open song uses is not deleted`
- `reference strip offers Choose file when the bytes are missing`
- `reference strip reads the same file chosen again`
- `music render mixes a reference`
- `music render aligns reference only to the score length`
- `music detectTempo writes the tempo`
- E2E `reference audio: add a WAV, set the offset, export reference only at the score's length`
