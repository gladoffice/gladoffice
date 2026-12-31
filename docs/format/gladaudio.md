<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladaudio` format (schema 1)

A `.gladaudio` file is a multitrack sound project made in the GladOffice Audio editor: its
tracks, the clips on them, the labels on its timeline, and every sound the clips play, kept
once each as the file it came from. Clips are slices of those sounds (a source, a start in
it, a length and a place on the timeline), so an edit never re-encodes anything: cutting,
moving, trimming and fading change numbers in one JSON file, and the sounds stay the bytes
the user imported. The same entries are either a ZIP file or an unpacked folder, the form to
keep in git.

Owner decisions, 2026-12-02 (every recommendation of the format review, option A): ships in
Alpha; a ZIP and a folder of the same entries; imported sounds kept as their bytes and
deduplicated by hash; an effect's samples as 24-bit FLAC, or float WAV beyond ±1; clip gain,
fades with curves, track pan and track colour in 1.0; effects as settings reserved for a
later minor; no linked media; counter ids; the `.glad` limits; every sound stored; the
Balance pan law; `meta` written into the tags of a rendered file; `project.json`.

Format decisions of the review, 2026-12-02 (the coordinator's, after the Opus review): the
version is read before anything else, and a newer minor's unknown entries, media extensions,
source shapes, `bits` values and fields are tolerated, the project read-only with no edit
possible and its unplayable sources silent; one limits table for the reader and the writer,
which refuses before it writes; 2 GiB an entry; a 24-hour timeline; the decoded-size limit
counted at the project's rate and channels; `extensions` on sources and labels; silent clips
keep their ids; a WAV or FLAC kept only when audio-core reads it back the same, a video never;
the reader's warnings shown on open; a folder save keeps the files it did not write; system
files of a folder ignored; text lengths in code points; existing git folders get the new
`.gitattributes` lines.

The second review, 2026-12-03 (after the Codex review). The coordinator's decision: in a 1.0
folder a file outside `media/` the reader does not know (a note of the user's) is left alone
with an `unknown_entry` warning, while the ZIP form stays strict; and the length of the mix is
no format limit (the format must not bake in a memory limit of today's mixer, which a later
version could loosen only by making older readers refuse valid files): the operations that
mix the whole timeline refuse a mix past 4 GiB of samples, and the project still opens and
edits. The fixes: the writer holds to the decoded-size limit of the sounds too; a folder
save writes the sounds before `project.json` and removes old sounds last; no Save writes over
a project of a newer version, a file or a folder.

The third review, 2026-12-03 (Codex round 2); the coordinator's decisions, which replace the
note warning above: in the folder form GladOffice owns only `mimetype`, `project.json` and
`media/<hash>.<ext>`; every other file is never read into the package, written, removed or
committed by GladOffice. One check (`assertWritableTarget`, `@gladoffice/platform/write-guard`)
runs before every write, by any path and in any format: a newer project there is refused, one
whose version cannot be read is refused, and only a target that is not there passes. A reader
counts only the sounds `project.json` names against the 2 GiB, and the writer counts the same
entries, `mimetype` included. One limits table for every reader (`AUDIO_PACKAGE_LIMITS`,
`@gladoffice/platform/audio-package`), sizes checked from the listing before a file is read.

**Status: compatible from its first release on.** Changes are additive and compatible; a file
of a newer minor version opens read-only ([README.md](README.md), Status).

|                 |                                          |
| --------------- | ---------------------------------------- |
| Extension       | `.gladaudio` (a ZIP file, or a folder conventionally named `<name>.gladaudio`) |
| Media type      | `application/vnd.gladoffice.audio+zip` (the `mimetype` entry) |
| Container       | ZIP, or a folder with the same entries |
| Version field   | `"schema": 1` and an optional `"minor"` in `project.json` (this version: schema 1, minor 4; minor 1 added `tags`, minor 2 a track's `curves`, minor 3 a score among the sounds, minor 4 a `.gladsound` among them) |
| JSON Schema     | gladoffice.com/schema/gladaudio.json (pinned: gladaudio-1.4.json), generated from the reader's tables (`packages/audio-core/src/project-schema.ts`) |
| Reader, writer  | `readProject`, `decodeProject`, `writeProject`, `packProject` (`@gladoffice/audio-core/project`, DOM-free, loaded on use) |
| The two forms   | `packPackage`, `unpackPackage`, `readPackageFolder`, `writePackageFolder` (`@gladoffice/platform/package-folder`, shared with `.glad`, `.gladdoc` and `.gladsheet`) |
| Checker         | `checkProject` (`@gladoffice/audio-core/project-check`); `gladoffice audio check` |

The behaviour behind each field is specified in [docs/spec/audio.md](../spec/audio.md)
(Document, Project file). This page is for someone who writes a reader or a writer.

## The package

| Entry                   | What it holds |
| ----------------------- | ------------- |
| `mimetype`              | the ASCII text `application/vnd.gladoffice.audio+zip` |
| `project.json`          | the project (below): every track, clip, label and source, in one JSON file |
| `media/<16 hex>.<ext>`  | one sound file, named by the first 16 hex digits of the SHA-256 of its bytes, stored once however many clips play it |

Nothing else is an entry. There is no `kind` entry (a `.gladaudio` has one kind, and
`mimetype` names it), no waveform cache, no undo history and no view state (zoom, scroll,
selection, the playhead): they are made again when the file opens, and keeping them would
change bytes on every save.

**The ZIP form.** `mimetype` is the first entry, stored (not compressed), with no extra field
and its sizes in its local header, as in EPUB, OpenDocument, `.glad` and `.gladdoc`; a program
tells a `.gladaudio` from any other ZIP by the text at offset 30. The other entries follow
sorted by name. Every entry has its sizes in its local header (no data descriptors) and is
dated 1980-01-01, so an unchanged project saves to the same bytes. `project.json` is
deflated; every `media/` entry is **stored**, WAV included (Media, below).

**The folder form.** The folder holds exactly the entries of the ZIP, `mimetype` included, as
files with the same bytes:

```text
interview.gladaudio/
  mimetype          application/vnd.gladoffice.audio+zip
  project.json
  media/
    2886e94c0bf10508.mp3
    9c1d0e7a44b2f310.wav
    e41f00b7c2d95a6e.flac
```

A folder is a `.gladaudio` folder when it has a `mimetype` file whose text is
`application/vnd.gladoffice.audio+zip` (a final LF or CR LF allowed). The name
`<name>.gladaudio` is a convention: nothing in the folder depends on it. Dot-files and
dot-folders (`.git`, `.gitattributes`, `.DS_Store`) and the files a system leaves
(`Thumbs.db`, `desktop.ini`) are never read or touched. GladOffice owns only `mimetype`,
`project.json` and `media/<16 hex>.<ext>` (`AUDIO_MEDIA_PATH`, any extension of letters and
digits); every other file in the folder (a note of the user's, a file named `1`, a newer
version's entry) is never read into the package, written, removed or committed to a git
folder's history (desktop.md, which stages only the owned paths of an audio folder), and a
file named `media` where the sounds' folder goes refuses the save rather than being removed.
The reader reads `mimetype`, `project.json` and only the sounds `project.json` names; a sound
under `media/` it does not name (one a save cut short left behind) is neither read nor counted,
and the next save removes it. A save writes the new sounds first (one already there under its
hash name at the size it should have is the same sound and is not written again; one of
another size, a failed write's empty file, or one whose size is not known, is written again),
checks that every sound it wrote is there whole, writes `project.json` only then, and removes
the owned sounds the project no longer names last, so a save cut short (a full drive, an
unplugged disk) leaves the previous save whole and its retry completes it. One writer at a
time: two programs saving into the same folder at once (two `audio unpack` runs) can interleave
and leave a project naming a sound the other removed; this is a known limit, not checked. A
folder's own
`mimetype` says its kind: a package of another kind is never written into an audio folder, nor
an audio project into another package's folder ("X holds another kind of GladOffice document;
choose another name.", `other-kind`), and a `mimetype` larger than 4 KiB is refused from the
listing, unread. A folder is read and written only
through its own folders: the CLI checks for a link right before each write, removal and folder
it makes, and reads each file (its `mimetype` probe and the reader alike) through one handle
opened without waiting and without following a link, judged by that handle: a file swapped for
a FIFO after it was looked at is refused, not waited on, and one grown past its cap is refused
(`readRegularFile`). `audio pack` zips the owned entries only. Zipping a folder GladOffice wrote, entries in the order above (`packPackage`, which
stores every `media/` entry of a package whose `mimetype` is this one), gives the very bytes
of the `.gladaudio` file GladOffice writes; unzipping that file gives the folder. The folder
code is the shared one (gladdoc.md spec, Package folders); it loads only when a folder is
picked, opened or saved.

**Limits.** GladOffice reads at most 20 000 entries, 2 GiB an entry and 2 GiB in all
(`mimetype`, `project.json` and the sounds `project.json` names; the writer counts the same).
The ZIP form is read from its central directory before anything inflates: a directory counting more than 20 000 entries or longer than 20 000 × 512 bytes is refused before a name is read, and one that does not end where its end record starts, or whose records do not fill exactly the length it records, as many as it counts, is refused; then a name twice (two `project.json`), `project.json` declaring more than 64 MiB and
`mimetype` more than 4 KiB are refused; then `project.json` alone is inflated. A ZIP of this version is strict: every name is checked against what a project owns before anything is left out (`mimetype`, `project.json` and sounds of the extensions audio-core reads: wav, flac, mp3, m4a, aac, ogg, opus, weba, gladmusic, one list kept equal by a test), and any other entry (a `notes.txt`, a `media/<hash>.cue`) refuses the open; a newer minor's other entries are left unread, and so is a source of an extension no reader reads (its clips are silent): it is never inflated. Then the 2 GiB in all is checked from the declared sizes (`mimetype`,
`project.json` and the sounds it names), and only those sounds are inflated; a sound it does not
name is neither inflated nor counted. A deflated entry is inflated by slices of 1 KiB, never more than its compressed size, and refused the moment its output passes the size it declares, when its stream ends short of that size or never reaches its final block, or when a single byte is left after the final block (in the last slice or past it): pushing stops at the final block, so an entry that understates its size, or hides a tail after its stream, cannot hold the editor. The stream's end is fflate's own (the final block read, no block open; its `ondata` flag only repeats the caller's), and a slice that gives no output (a stored block held until it is whole, as zlib's level 0 writes) is never taken for one past the end; an entry with no stream at all is refused (an empty one is `03 00`). Memory while an entry inflates is a constant factor of its declared size, not of the compressed one: the output buffer, fflate's working buffer (up to twice the output) and the slice it hands over, about 4× the declared size at most (a known limit; the declared sizes are capped above). The reader and the write guard share this inflate and the central directory's count, length and end checks (`centralDirectoryOf`, `centralRecords`). A folder, unlike the ZIP, ignores files it does
not own. One table
and one ZIP reader hold for every reader, audio-core's, the platform's, the CLI's and the
desktop app's (`AUDIO_PACKAGE_LIMITS`, `unzipAudioPackage`, `@gladoffice/platform/audio-package`).
A folder's files are held to the same limits by the size their listing gives (the desktop
app's `list_dir` gives each file's size) before each is read. An entry may be as large as the whole package
(a 2 GiB 16-bit WAV, which decodes to the 4 GiB decoded-size limit): a ZIP is one buffer for
fflate and the browser, so the package's 2 GiB, not ZIP32's 4 GiB − 1, is the bound. Every
clip and label ends within 24 hours of the timeline at the project's rate. The editor, its
agent, the CLI and MCP refuse an edit past the limits of names, texts, tracks, clips, labels,
sources or the timeline when it is made, not at the save (`AudioDoc.commit`); a sound with more
channels than a source may have is imported mixed down and written as a render source. A sound file
opened past a limit (a WAV with more than 10 000 markers, nine channels) keeps everything and
saves as a sound file; only a project refuses it. The numbers stay as they are: a version already
released refuses a project past them as invalid, so none can be raised compatibly. A file's long name and a WAV's long
label are cut to them when the sound opens (`an op past a limit is refused, so what the ops accept
can be saved`, `an edit past 10,000 clips, labels or 1,000 separate sounds is
refused before it is made`, `a sound of nine channels imports into a project that saves; opened, a
project refuses it in words`, `a sound opened past 24 hours still takes the edits that do not lengthen it`, `a
file's long name and a WAV's long label are cut to the limits`). Sound limits are
under [Security](#security). How long a mix GladOffice holds in memory is not a limit of the
format: a project with one clip near hour 24 is valid, opens and edits, and what mixes the
whole timeline at once (Play, Save As a sound file, `audio render`, `audio check`, Import
audio of a project as its mix, a track rendered whole) refuses a mix past 4 GiB of samples
before allocating it ("This project is too long to mix in memory", `MixTooLongError`; the
CLI's `resource_limit`); `audio apply` still edits it and skips its mix checks. The reader and the writer
hold to the same tables (`AUDIO_PACKAGE_LIMITS`; `LIMITS`, `project-fields.ts`, for the fields): the writer reads the `project.json` it is
about to write with the reader, checks the sizes and the decoded size first, and refuses
("Cannot save as .gladaudio: …") rather than write a project the reader would refuse.

## project.json

Pretty JSON, UTF-8, LF line ends, a final newline (Layout, below). A minimal project, one
imported MP3 on one track:

```json
{
  "format": "gladaudio",
  "schema": 1,
  "sampleRate": 48000,
  "channels": 2,
  "sources": [
    {"file": "media/2886e94c0bf10508.mp3", "rate": 48000, "channels": 2, "frames": 1440000, "name": "take 2.mp3"}
  ],
  "tracks": [
    {
      "id": "t1",
      "name": "Voice",
      "clips": [
        {"id": "c1", "at": 0, "length": 1440000, "src": "media/2886e94c0bf10508.mp3", "in": 0}
      ]
    }
  ]
}
```

A worked example, two tracks, a label and the project's tags:

```json
{
  "format": "gladaudio",
  "schema": 1,
  "sampleRate": 48000,
  "channels": 2,
  "bits": 24,
  "meta": {"title": "Interview", "authors": [{"name": "Ana", "role": "artist"}], "date": "2026-12-02"},
  "sources": [
    {"file": "media/8fd2d22126a2a835.wav", "rate": 44100, "channels": 1, "frames": 88200, "name": "music.wav"},
    {"file": "media/bfb1a5f08f15fa00.flac", "rate": 48000, "channels": 2, "frames": 48000, "origin": "render"}
  ],
  "tracks": [
    {
      "id": "t1",
      "name": "Voice",
      "ducking": {"amount": 9, "attack": 0.05, "release": 0.3},
      "clips": [
        {"id": "c1", "at": 0, "length": 24000, "src": "media/bfb1a5f08f15fa00.flac", "in": 0},
        {"id": "c2", "at": 48000, "length": 24000, "src": "media/bfb1a5f08f15fa00.flac", "in": 24000, "volume": 0.5}
      ]
    },
    {
      "id": "t2",
      "name": "Music",
      "volume": 0.4,
      "pan": -0.5,
      "colour": "violet",
      "clips": [
        {"id": "c3", "at": 0, "length": 96000, "src": "media/8fd2d22126a2a835.wav", "in": 0, "fadeIn": {"length": 4800}}
      ]
    }
  ],
  "labels": [
    {"id": "l1", "at": 0, "end": 48000, "text": "Intro"},
    {"id": "l2", "at": 72000, "text": "Breath"}
  ]
}
```

### The project

| Field        | Required | Meaning |
| ------------ | -------- | ------- |
| `format`     | yes | `"gladaudio"` |
| `schema`     | yes | `1`: the major version |
| `minor`      | no  | the additions within `schema` the file uses (0 when absent; GladOffice leaves it out at 0) |
| `sampleRate` | yes | the project's rate in Hz, a whole number from 3 000 to 768 000 (what Web Audio plays). Every time in the file is a whole number of **frames** at this rate |
| `channels`   | yes | the project's channel count, 1 to 8; the mix has this many |
| `bits`       | no  | `16` (default) or `24`: the depth the mix is written at when the project is rendered to WAV or FLAC with no depth asked (the depth of the file the project was made from) |
| `name`       | no  | a label for people, never taken from the file or folder name (renaming changes no byte); kept and written back |
| `meta`       | no  | the common metadata ([README.md](README.md), Common metadata: `title`, `description`, `keywords`, `authors`, `license`, `licenseText`, `source`, `language`) and two fields of a sound's own, `album` and `date` (the recording's date, content and not a save time), strings of at most 1 000 UTF-16 units, as the common metadata counts; in that order (The project's tags, below). Written into the tags of a rendered file where its format has tags. This version keeps and writes it; no dialog edits it yet |
| `tags`       | no  | minor 1: the text tags of the sound file the project was made from that `meta` has no field for, each a name and its text (The project's other tags) |
| `sources`    | yes | every sound a clip plays, once each, sorted by `file` (Sources) |
| `tracks`     | yes | the tracks in their order on screen, top first (Tracks); may be empty |
| `labels`     | no  | the timeline's labels, in time order (Labels) |
| `extensions` | no  | data of other programs, kept verbatim and never interpreted (reverse domain keys) |

### The project's tags

`meta` is the common metadata block of [README.md](README.md) (Common metadata), read by the
shared reader with its rules (lengths, lists, `authors` and their roles, `license` as an SPDX
expression, `language` as a list of BCP 47 tags), and two fields of a sound's own:

| Field   | Meaning |
| ------- | ------- |
| `album` | the album or collection the sound belongs to |
| `date`  | the recording's date, as the user writes it (`"2026-12-02"`, `"1999"`); content, not a save time |

No other key is a field of `meta` (owner decision, 2026-12-03: nothing was released, so the
format keeps no older fields; the draft's `artist` and `comment` are refused as unknown).

A rendered file gets the tags of its own format, by the README's mapping (In other formats):

| Format | Tags |
| ------ | ---- |
| MP3 (ID3v2.4, UTF-8 frames) | `TIT2` title; `TPE1` the `artist` names, else every author's; `TCOM` the `composer` names; `TEXT` the `lyricist` names; `COMM` description; `TCOP` license, else licenseText; `TALB` album; `TDRC` date |
| FLAC, Ogg Opus (Vorbis comments) | `TITLE`; `ARTIST` (as `TPE1`); `COMPOSER`; `LYRICIST`; `DESCRIPTION`; `LICENSE` (as `TCOP`); `LANGUAGE`, one a tag; `ALBUM`; `DATE` |
| WAV (`LIST INFO`) | `INAM` title; `IART` (as `TPE1`); `ICMT` description; `IKEY` the keywords; `ICOP` (as `TCOP`); `IPRD` album; `ICRD` date |
| M4A | none in this version |

A list in one tag is joined with `"; "`. A field the format has no tag for (`source`, and
`keywords` outside WAV) is not written.

An Ogg's comment packet may span pages; the writer puts it on as many pages as it needs and
numbers the pages after it on. A FLAC comment block past 16 MiB (its 24-bit length) is
refused, never written with a wrong length.

Opening a sound file reads these tags back into the document's `meta` by the same mapping
(an ID3v2.3 tag too, its `TYER`, `TDAT` and `TIME` as one `date` such as
`"1999-12-24T18:30"`; the comments of an Ogg Opus or Vorbis, the packet assembled across its
pages), so a later save keeps them. A name list is split at `;`; each name takes its tag's
role (`artist`, `composer`, `lyricist`; a name two tags give takes the first of composer,
lyricist, artist) and the authors keep the order of their tags; a rights tag that is an SPDX
expression is `license`, any other `licenseText`; a value a field cannot hold is left out.
Importing or joining a sound into a project takes its samples only.

The reader is strict. The tags are **unreadable** rather than empty when they cannot be read
with certainty. A WAV is read only in one layout: `RIFF` (an RF64 or BW64 never), its RIFF
size exactly the file's, exactly one `data` chunk, every `LIST` at least 4 bytes long, every
chunk and `LIST INFO` item whole, one `LIST INFO` at most, and no other layout of its sound
(`LIST wavl`, `slnt`, `plst`). Its other chunks (`smpl` loops, `bext`, `acid`, `iXML`, `id3 `)
are carried (One save rule, below); any but `smpl`, `inst`, `acid` and `strc` may
hold a name (`bext`, `iXML`, `_PMX`, `id3 `) and keeps the Info shown and locked, since an edit
would leave the old one in it. A FLAC is read only when its
metadata is consistent (STREAMINFO first and once, no block past the file or of type 127, one
`VORBIS_COMMENT` at most, every comment, ours or another program's, with `=` and UTF-8, the
vendor string UTF-8, no bytes after the last comment) and an audio frame follows it (unless
STREAMINFO counts no samples). The other readers check: an Ogg page cut off or with a wrong checksum, a comment packet broken across pages
or past 16 MiB, more than one logical stream (chained or multiplexed: a second page that
begins a stream or another serial number anywhere in the file), a Vorbis comment header
without its framing bit, a comment not UTF-8, another codec; an ID3 tag that is not v2.3 or
v2.4, uses unsynchronisation, an extended header or an unknown flag, has a size that is not
synchsafe, a frame past the tag, bytes after the frames that are not zeros, a footer its
header names but the file lacks, anything but MPEG audio after it (a FLAC behind an ID3 tag),
or one of our frames compressed, encrypted or otherwise encoded; an MP3 with only an ID3v1 or
APE tag; an M4A whose tags are outside `moov/udta`; any other kind of file. An M4A's `ilst` title,
artist, composer, comment, copyright, album and date are read. An ID3 comment's
description is decoded before it is judged empty (a UTF-16 one is its byte order mark alone).
Only a WAV's and a FLAC's tags are read **with certainty**: the Ogg, ID3 and M4A readers do
not check the whole file (an audio page after the comments, a truncated end), so what they
read is shown as read and never taken as certain (below).

**Which files take Info.** A document opened from a sound file edits its Info only when the
file is a WAV or a FLAC whose tags read with certainty (one shared reader, `soundInfo`, in the
editor, the CLI and MCP). Info reaches a sound file only when the whole file is written: an
encode, a save, Save As or an export; tags are never rewritten in an existing file (owner
decision, 2026-12-07). An Info edit of a WAV or a FLAC is saved by encoding its sound again
with its own encoding's writer (lossless), so the edit is refused at once when that encoding
has no writer here (an 8-bit WAV, a 32-bit FLAC) or a field does not fit (`infoFault`). A
FLAC's APPLICATION, CUESHEET and PICTURE blocks (cover art) are carried, byte for byte, in
their order and after the new VORBIS_COMMENT, into every FLAC its document is saved as: an
Info edit or a sound edit saved into it, the editor's Save As and exports, `audio apply` with
or without `--out`, and `audio render` (CLI and MCP `audio_render`), so such a FLAC keeps its
Info editable. A cue sheet is left out, and named, once a sound edit moved the audio
under it (Carried places). An APPLICATION block that describes the old audio (another program's
markers or analysis) goes stale the same way, but nothing says that it holds places, so it is kept. Tags
read but not editable stay the document's `meta`: they are carried into every save and export
(never replaced by none) and only locked for editing; the `meta` is empty only when the tags are
unreadable (an Ogg's, MP3's or M4A's are "shown as read, not checked"), `infoLocked` says why, and
`setDocumentInfo` is refused with it everywhere (the editor's agent, a live tab, the CLI and
MCP), whatever the save's format; every other edit works. To give such a sound Info, export
it as WAV or FLAC, or save it as a `.gladaudio` project, and edit the Info there.

**One save rule** (audio-core's `sound-write`). **One encoding table**, `ENCODINGS`, closed:
each encoding a file's bytes are (`soundEncoding` sniffs them; the name never decides) with the
exact extensions a file of it takes and its writer, a writer only where it writes that
encoding exactly: `wav-pcm8`, `wav-pcm16`, `wav-pcm24`, `wav-pcm32`, `wav-float32`,
`wav-float64`, `wav-other` (any other coding), `flac16`, `flac24`, `flac-other` (any other
depth), `mp3` (MPEG layer bits 01 only), `mp2` (layers I and II), `aac` (ADTS: layer bits
00), `m4a` (an MP4 whose `mp4a` entry's `esds` objectTypeIndication is 0x40, AAC),
`mp4-other` (ALAC, MP3 in MP4 at 0x69 or 0x6B, and any other codec), `opus` (`.opus`, `.ogg`), `opus-multi` (Opus of more than two channels, which our stereo writer would mix down) and `vorbis`. Only 16 and 24-bit PCM and 32-bit float
WAV, 16 and 24-bit FLAC, MP3, AAC in M4A and Opus have a writer (the mix is 32-bit float, so
no 64-bit float writer); a file of any other encoding is never encoded again (the editor's
Save becomes Save As after a sound edit; the CLI refuses with the encoding's name). **No MP4
is encoded in place** (`inPlaceWriterOf`): its bytes cannot establish the codec for certain
(an inactive descriptor in a `free` box, an AudioSpecificConfig of Layer III or ALS under
0x40), so an M4A after a sound edit is Save As in the editor and refused by the CLI, whatever
its codec; the sniffed codec only names it in messages. The M4A writer writes only copies. The rule
is one function, `planSave`, for the editor and the CLI. A save keeps the opened file's own
bytes only when **no sound-changing op ran** and **the Info did not change** since the file was
opened or last written, **no encoding option** was given and the destination's encoding is
exactly the file's. **An Info-only change of a WAV or a FLAC encodes** it again with its own
encoding's writer, refused when there is none; any other file's Info change is refused, never
encoded (a lossy file would lose quality). A sound edit is decided by **op kind** from one closed table,
`NON_SOUND_OPS` (`setDocumentInfo`, `select`, `copy`): any other op that runs, even one that
changes nothing (`setTrack` with `pan: 0`), sets the document's `soundEdited`, as does a new
track list or labels; an undo or redo sets it unless it comes back to the saved tracks and
labels. What a sound file does not hold is no sound edit (area review, 2026-12-17): a track's
name or colour (`setTrack` with only those), and, in a document whose file holds no labels
(`AudioDoc.labelsHeld` false: any file but a WAV or a FLAC), the label ops and a change of the labels.
Adding a label to an MP3 and saving keeps the file's bytes and says `labelsNotKept`. An encoding option is the CLI's `--bits`, a bitrate chosen in Save As or an export, and
in the editor any chosen format (Save As, an export: that format's own encoding; a 24-bit WAV
is a 24-bit WAV). The destination of a **plain Save** (the editor) or an apply without `--out`
(the CLI) is always the source's sniffed encoding, whatever its name says (a float WAV named
`.flac` stays a float WAV); an `--out` whose extension the source's encoding takes exactly is
the source's encoding too, any other the extension's own. Everything not kept encodes, and the
**encode is exact**: with the writer of the destination's encoding, a float WAV as 32-bit
float with its `fact` chunk (every sample as it is, past ±1 too), a FLAC at its depth.
**One CLI destination** (`resolveSoundOutput`, for apply, render, each label part and music
render): the output made canonical once (a symlinked folder or file is followed, so a
symlink's target is written and the link stays; a link to nothing is refused), the
allowed-roots check and the source check run on that path, and the write goes to exactly that
path. The allowed-roots check runs first on the path as given, its folder made real and its
last name not followed (a link outside the roots into them is outside), so an output outside
the roots is refused the same whether anything is there or not; it runs again on the
canonical path. **An existing GladOffice project is replaced only by a project**: a
destination that is a project (its folder, or a ZIP whose stored `mimetype` is ours) refuses
any other write, `--force` or not; any other existing file is replaced with `--force` as
usual. A folder where a file is written, or a file where a project folder is (`--folder`),
is refused, and so is a project folder over a non-empty folder that is no project, `--force`
or not; nothing is written inside a project's folder but by its own writer (any path under a
folder with our `mimetype`). Every caller runs these checks before anything is written
(apply, render, music render; `render --labels` runs every check of every part, the open-tab
and newer-version checks too, before the first part). An encode in place needs the file's tags
read: tags this version cannot read (an ID3 tag with an extended header, one past its limit)
refuse it, never dropped silently (the editor's Save becomes Save As). **Tags outside the
mapped fields are never dropped silently either** (area review, 2026-12-17): cover art, track
and disc numbers, genre, ReplayGain, MusicBrainz ids and every other item the reader does not
map are carried byte for byte into a file written with the same kind of tags: unknown ID3
frames into the new ID3v2.4 tag (an ID3v2.3 frame with its size made synchsafe), unknown
Vorbis comments into the new comment list (FLAC and Ogg Opus; a FLAC's picture, cue sheet and
application blocks as before), unknown `LIST INFO` items into the new `LIST INFO`, and a WAV's
other chunks into a WAV (but see Carried places);
only filler, and the peaks and checksum of the old sound (`PEAK`, `levl`, `MD5 `), are left
out without a word. The reader
names what it read but cannot carry: an ID3 frame with flags set, an ID3v2.3-only frame, a
damaged chapter, a second table of chapters, a second value of a
mapped field, the note of a WAV's cue point that has a label too. Such tags refuse an encode in place, as unreadable ones do (Save
becomes Save As; an Info edit is refused). A file with another kind of tags (a FLAC from an MP3)
gets the text tags that a file made from a project gets, such as the track number and the genre, by
the same names (The project's other tags). Every tag not carried is named in `infoDropped` (an M4A's cover too, also in an M4A
written from it, a FLAC's `PICTURE`, `CUESHEET` and `APPLICATION` blocks in any other file, and the labels in any M4A), and tags that could not be read are named as such. **The channel layout is
kept**: a WAV of more than two channels written from a file that names their speakers (a
`WAVE_FORMAT_EXTENSIBLE` mask, a FLAC's channel count or its
`WAVEFORMATEXTENSIBLE_CHANNEL_MASK`) is `WAVE_FORMAT_EXTENSIBLE` with that mask, a FLAC gets the
comment; a file that names none gets none made up. **What a lossy format's mix loses** is named
there too: more than two channels, a rate above 48 kHz; not when the lossy file is saved into
itself. **Carried places**: labels, a WAV's cue points and the chapters of the other formats, are written where
the edit moved them (audio.md, Labels). Where an edit moved any of the sound (a cut, Reverse, another speed) or changed its
length, also where a later edit made it as long as before, a place it cannot follow is left out
and named: a WAV's loops (`smpl`) and a FLAC's cue sheet. `bext` and `acid` hold more than a place (the origin, the
tempo): they are carried and named (`new places for its acid chunks`). None of this refuses a save. A label range's file follows the same rule as a render. The editor's Save says which tags make it a
Save As (`infoNotWritten`) before the picker opens, and nothing for a coding not written here. Acceptance
(`packages/audio-core/tests/sound-loss.test.ts`): `its loops, broadcast data and other chunks go
into a WAV encoded from it, byte for byte`, `an edit that moves the sound and leaves it as long
leaves out its loops too, until it is undone or saved`, `a WAV with a channel mask keeps it in a WAV and in
a FLAC, and a FLAC gives it back`, `channels mixed down and a rate cut by a lossy format are
named`, `its title, artist and album are read, and what another format cannot take is named`.
An encoder's name (`TSSE`, `ENCODER`,
`ISFT`, `©too`) and the ID3 length (`TLEN`), which an edit makes wrong, are left out without a word.
**Authors nobody edited are written as their tags had them**: the Info gives each name one role
(Lennon, composer and artist, is a composer), so while the authors are still the source's, the
artist, composer and lyricist tags take the names each held, not the Info's.
Acceptance (`packages/audio-core/tests/tags-file.test.ts`): `an encode carries the tags the
reader does not map byte for byte: cover art, TRCK, GENRE and REPLAYGAIN`, `tags that cannot be
carried refuse an encode in place and are named in another file`, `an encode whose authors
nobody edited writes the artist, composer and lyricist tags as read`.
The kind written is the output's name as
given (`--out`, `--folder`, `--format`); the document's kind is its input's, sniffed. **Into the source
only its own kind** (the source by file identity, or any path inside a folder project): a
project saved as a project at its own depth (no `--bits`), or the sound file's own bytes or
its sound in its own encoding; any other write into it is refused, never encoded:
`--bits`, another format (a hard link's other name), a project's mix over the project or one
of its members, any render or label part, and a sound file's other format family (Opus and
Vorbis are one Ogg family). In the editor an explicit Save As to a file the user picks (the
picker itself asks to replace it) is the user's choice, as in every app, and is written. The source is the same file by
its real path (the editor: a plain Save of an opened sound file; a new tab, a recovery copy or
a file renamed to WAV has no source to protect). A write into the source takes every field
asked, **checked before anything is written**, whatever the options: a field its format cannot
hold exactly refuses the write and the file stays as it was.
**One writer** (`writeSoundInfo`) puts the Info into every sound file encoded: save,
Save As, every export, each part of Export label ranges and `audio render --labels`, the CLI's
apply and render, and the music editor's and `music render`'s audio. **Which fields each
format holds** is one table, `SOUND_INFO_FIELDS`: a WAV holds title, authors, description,
keywords, license or licenseText, album and date; a FLAC and an Ogg the same without keywords
and with language; an MP3 the same without keywords or language; an M4A and an AAC nothing; no
sound file holds `source`. Every format has one rights tag (a licence beside a licence text
keeps the licence). **Which authors** a format holds is one mapping, `heldAuthors`, in the
order given (a file's own order when read from one); each role's names compare in order, the
ordering the tags keep. A WAV has one name tag: the
artists (an author without a role is one), else every author, all read back as artists; the
others, or the roles lost, are named. An MP3, a FLAC and an Ogg have an artist, a composer and
a lyricist tag; any other role (an arranger) is named. A credit the tags cannot hold exactly
(a second entry of a name, a name with the list separator `;` or spaces around it) is named
too. **Fields are filtered once, before writing** (`fitFields`): per target format, the
fields it cannot hold and any the tag reader would read back otherwise (`readBackOf`: a
keyword with a separator, spaces around a value, a title past what a tag takes) are left out;
the writers only ever get the fields that fit, so a field never makes them refuse. Into
another file (Save As, an export, another `--out`, a render, a new tab's Save) what is left
out is **named**, and the file is written with the rest; what it holds is the Info a document
records as saved (`held`), so a field left out is named again by the next save or export. The names are **returned to every caller**:
in the editor's save notices (the shell shows them; Batch Convert lists them), the Music
editor's status line (only once the file is written, never after a cancelled save), an
`info_dropped` warning of the CLI and MCP, and `infoDropped` in a live save's, Save As's or
export's result from an Audio or Music tab. Into the source file itself every field must fit
(the editor refuses an Info edit the opened file cannot take at once; the CLI refuses the
write).

Neither the reader nor a writer ever writes into the bytes it is given (a Node `Buffer`
included, whose `slice` shares memory): each works on its own copy.

### The project's other tags

`tags` (minor 1) keeps what a sound file's tags say in words and `meta` has no field for, such as
`{ "TRACKNUMBER": "3/12", "GENRE": "Podcast" }`: at most 500 names of 1 to 100 characters, as a Vorbis
comment allows them (printable ASCII without `=` and `~`), each with a text of at most 65 536 UTF-16
units. A file that has them is minor 1, 2 with a curve (Curves) or 3 with a score (Media); any other project stays minor 0, which every reader edits.

A name is the Vorbis comment's; an ID3v2.4 frame and a `LIST INFO` item that say the same have that
name too: `TRACKNUMBER` (`TRCK`, `ITRK`), `DISCNUMBER` (`TPOS`), `GENRE` (`TCON`, `IGNR`),
`ALBUMARTIST` (`TPE2`), `CONDUCTOR` (`TPE3`), `REMIXER` (`TPE4`), `GROUPING` (`TIT1`), `SUBTITLE`
(`TIT3`), `BPM` (`TBPM`), `INITIALKEY` (`TKEY`), `ISRC` (`TSRC`), `PUBLISHER` (`TPUB`). A `TXXX` frame has
its description as its name; any other text frame or item keeps its own id. A tag given twice keeps
both texts, with `"; "` between. No tag has the name of what `meta`, the labels or the sound itself say, in any
kind of file and in either case: `TITLE`, `ARTIST`, `COMPOSER`, `LYRICIST`, `DESCRIPTION`, `LICENSE`, `ALBUM`, `DATE`,
`LANGUAGE`, `CHAPTER001` and its like; `TIT2`, `TPE1`, `TCOM`, `TEXT`, `COMM`, `TCOP`, `TALB`, `TDRC`, `TYER`, `TDAT`,
`TIME`; `INAM`, `IART`, `ICMT`, `IKEY`, `ICOP`, `IPRD`, `ICRD`; `METADATA_BLOCK_PICTURE`, `COVERART`,
`WAVEFORMATEXTENSIBLE_CHANNEL_MASK`. A project with one is refused.

They are filled when a project is made from an opened sound file (Save As, `audio apply --out
x.gladaudio`), and that save names what is no text and so not in the project (a cover, private data,
a WAV's own chunks, an M4A's tags, which are read by name only). **A file made from the project has only
those that say what the piece is**: `ALBUMARTIST`, `TRACKNUMBER`, `TRACKTOTAL`, `DISCNUMBER`, `DISCTOTAL`,
`GENRE`, `YEAR` and `COPYRIGHT`, and in an MP3 `TLAN`, its language (title, authors, album, date, licence and
language are `meta`'s). Any other tag (a comment, a place, a program, a private field) may tell of a person, and
the app does not show it, so it stays in the project. A FLAC and an Ogg have them by these names, an MP3 as `TXXX`
where ID3 has no frame, a WAV those that `LIST INFO` has an item for, an M4A none. The save names every tag the file does
not have, as it names a field that a format cannot hold. A sound file saved again, or as another of the same
kind, keeps its own tags (One save rule).
The chapters are the project's labels. Nothing edits the tags yet; `audio read` lists them.

### Sources

A source is one sound file under `media/`, as it was imported, recorded or rendered.

| Field      | Required | Meaning |
| ---------- | -------- | ------- |
| `file`     | yes | `media/<16 hex>.<ext>`, an entry of the package; unique in `sources` |
| `rate`     | yes | the sample rate its decoder gives, in Hz |
| `channels` | yes | its channel count, 1 to 8 |
| `frames`   | yes | its length in frames at `rate`, once decoded (after the MP3 gapless trim, audio.md › Formats), at most 2³¹ − 1. A reader fits the decoded sound to it (Decoding, below) |
| `name`     | no  | the name of the file it came from, for people (nothing depends on it) |
| `origin`   | no  | `import` (default), `recording` or `render`: where it came from. A name from a growing list (README, Names from a growing list): an unknown one counts as `import` and is kept |
| `extensions` | no | data of other programs, kept verbatim and never interpreted |

**Frames at the project's rate.** A clip measures its source in frames at the project's rate.
A source whose `rate` is not `sampleRate` is converted to it on reading with audio-core's
windowed-sinc `resampleTo`, to `round(frames × sampleRate / rate)` frames; that is the
source's **length in the project**, and a clip's `in + length` may not pass it. A source with
another channel count than the project is made the project's with audio-core's `remap`: a
mono source plays on every channel, 3 to 8 channels mix down to stereo by ITU-R BS.775, any
count mixes down to mono, and otherwise the first channels are taken (the last repeated when
the source has fewer), as the editor's Import does.

### Tracks

| Field        | Required | Meaning |
| ------------ | -------- | ------- |
| `id`         | yes | unique among the tracks; GladOffice makes `t1`, `t2`… (the first free number), the ids `audio_read` and the ops use |
| `name`       | yes | the track's name, at most 200 characters |
| `volume`     | no  | linear gain, 0 to 4 (default 1; the editor's slider goes to 2) |
| `pan`        | no  | −1 (left) to 1 (right), default 0: the far side goes down linearly, the near side stays (the Balance effect's law, audio.md › Channels, so 0 is the mix of a sound file exactly); applies to the first two channels; ignored in a mono project |
| `mute`       | no  | `true`: left out of the mix (default `false`) |
| `solo`       | no  | `true`: while any track is soloed, only soloed tracks are in the mix |
| `ducking`    | no  | `{amount, attack, release}`: this track lowers the others while it sounds, `amount` in dB (0 to 60), `attack` and `release` in seconds (0 to 10); as audio-core's `mix` computes it |
| `curves`     | no  | minor 2: its volume and pan over time (Curves) |
| `colour`     | no  | a colour name from a growing list (`teal`, `blue`, `violet`, `pink`, `red`, `orange`, `yellow`, `green`, `grey`); an unknown one draws as the default and is kept. A name, never a hex value, so an editor maps it to a pair of colours that read in both themes. This version keeps and writes it (`setTrack`'s `colour`); its editor does not draw it yet |
| `clips`      | yes | the track's clips, sorted by `at`, then by `id`; may be empty |
| `extensions` | no  | as on the project |

### Curves

Minor 2. A track's `curves` holds `volume`, `pan` or both, each a list of points
`[at, value]`: `{"volume": [[0, -60], [48000, 0]]}`. `at` is a frame of the timeline, rising from
point to point; at least one point and at most 10,000. Between two points the value moves in a
straight line; before the first and after the last it holds theirs.

- `volume`: dB added to the track's `volume`, −60 to 12. −60 is silence (gain 0), every other
  value the gain 10^(dB / 20).
- `pan`: the pan itself, −1 to 1, in place of the track's `pan`, by the same law.

A track that ducks others is heard before its curves, as before its `volume`. A project without
curves stays at the lower minor.

### Clips

| Field        | Required | Meaning |
| ------------ | -------- | ------- |
| `id`         | yes | unique among all clips of the project; GladOffice makes `c1`, `c2`… |
| `at`         | yes | where the clip starts on the timeline, frames |
| `length`     | yes | how long it plays, frames, at least 1 |
| `src`        | no  | the source it plays, a `file` of `sources`. **No `src`**: a silent clip (silence that counts toward the track's length, audio.md › A silent end still counts) |
| `in`         | with `src` | where the slice starts in the source, frames at the project's rate; `in + length` at most the source's length in the project. A silent clip has none |
| `volume`     | no  | linear gain on this clip, 0 to 16 (default 1) |
| `fadeIn`     | no  | `{length, curve}`: the clip rises from silence over its first `length` frames |
| `fadeOut`    | no  | `{length, curve}`: the clip falls to silence over its last `length` frames; `fadeIn.length + fadeOut.length` at most the clip's `length` |
| `extensions` | no  | as on the project |

A fade's `curve` is a name from a growing list. The gain at frame `i` of a fade of `n` frames
is, for a fade in:

- `linear` (the default, today's Fade in): `i / (n − 1)` (0 for a fade of one frame);
- `equalPower` (today's Crossfade): `sin(π/2 · (i + ½) / n)`;
- `s` (smooth at both ends): `½ − ½ cos(π · i / (n − 1))`.

A fade out's gain at frame `i` is the fade in's at `n − 1 − i`. An unknown curve plays as
`linear` and is kept. A silent clip keeps every field it was read with (its id, `volume`,
fades and `extensions`) and comes back as one clip, even with another clip starting inside it.

**Overlap.** Clips on one track may overlap: they sum, as `overlay` does today. A crossfade
between two clips is the first's `fadeOut` and the second's `fadeIn` over the overlap, both
`equalPower`.

**Ids on save.** A clip keeps the id it was read with. A clip that has none (one the editor
made: an import, a recording, an effect's result, the second half of a split) or whose id an
earlier clip already took (a paste of a copied clip; tracks in order, clips by `at`) takes the
first free `c<n>`. Cutting a clip in two keeps the id, the gain, the fade in and the
`extensions` on the head; the tail takes the gain, the fade out and a copy of the
`extensions`; a fade the cut crosses is shortened to the part it keeps.

A silent clip keeps its id and `extensions` like any other. A reader holds a silent clip of
any length as one clip with no samples, never as blocks of zeros: its zeros are made only
where something asks for them (a mix adds nothing for it, a waveform shows it as zero), so a
day of silence on every track costs no memory. A writer writes silence an edit split into
several pieces as one clip only when the pieces after the first have neither an id nor
`extensions`, and joins pieces only within the same clip, never by where another clip's piece
ends, so overlapping silent clips keep their own lengths and fades.

**Characters.** A length "at most N characters" counts Unicode code points, as JSON Schema's
`maxLength` does (an emoji of a surrogate pair is one).

**The track's end** is the end of its last clip, silent clips included; the project's length
is the longest track's. A valid project of 24 hours at 768 kHz opens: readers and writers
compute lengths with loops, never by passing every clip as arguments to one call.

### Labels

| Field  | Required | Meaning |
| ------ | -------- | ------- |
| `id`   | yes | unique among the labels; GladOffice makes `l1`, `l2`… |
| `at`   | yes | frames |
| `end`  | no  | frames, at least `at`; absent (or equal to `at`) for a point |
| `text` | yes | at most 1 000 characters; shown as text, never as markup |
| `extensions` | no | data of other programs, kept verbatim and never interpreted |

Labels belong to the timeline, not to a track (audio.md › Labels); there is no separate list
of regions or markers: a **range label is a region and a point label is a marker**, as WAV
cue points keep them. Sorted by `at`, then `end`.

### What a project sounds like

Every reader renders the same mix, so the definition is exact:

1. A clip's samples are its source decoded (Decoding), fitted to `frames`, converted to the
   project's rate and channels (Sources), frames `in` to `in + length`; a silent clip is
   zeros.
2. Each sample is multiplied by the clip's `volume` and its fade gains.
3. A track is the sum of its clips at their `at`; each channel times the track's `volume`,
   its volume curve's gain at that frame, and the gain of its `pan`, or of its pan curve there.
4. The mix is the sum of the tracks that sound (not muted; beside a soloed track only the
   soloed ones), with ducking as `@gladoffice/audio-core` `mix` computes it (a ducking track
   lowers the tracks without ducking while its level passes −40 dBFS).
5. The mix is floating point. Writing it to a fixed-point format clamps it to ±1; there is no
   master limiter.

The editor, the CLI and MCP all render with that one function (`mix`, audio-core).

### Reserved: effects on clips and tracks

Schema 1.0 stores effects **applied**: the editor's Effects write new samples (as today), and
those samples are a source of `origin: "render"` (Media). A later minor adds effects kept as
settings, which play live and never re-encode; their shape is fixed now so that it needs no
other change:

```json
{
  "effects": [
    {"id": "eq", "params": {"lowShelfDb": 3}},
    {"id": "compressor", "v": 2, "params": {"thresholdDb": -18, "ratio": 4}},
    {"id": "com.example.vinyl", "params": {"crackle": 0.3}, "bypass": true}
  ]
}
```

- `effects` is a list on a clip (before its `volume` and fades) or a track (before its
  `volume` and `pan`), run in order.
- `id` is the op of the operation catalogue (`packages/audio-core/src/ops.ts`), so the file,
  the editor, the agent and the CLI share one vocabulary, and `params` its fields without the
  range ones (`track`, `from`, `to`). `v` is the effect's version (1 when absent): it rises when
  the same settings would sound different, so an old project keeps sounding as it did.
- An `id` the reader does not know, or a `v` higher than it knows, is **kept, not refused**,
  written back as it was, and bypassed (the README's growing-list rule); the editor names it in
  the clip's tooltip and the CLI's `check` warns `unknown_effect`. A known effect's `params` are
  strict.

The minor that adds `effects` is a newer one to a reader of 1.4: it opens such a file read-only, as
every newer minor.

## Media

A string that is exactly `media/<16 hex>.<ext>` in `sources[].file` or a clip's `src` names an
entry of the package. The name is the first 16 hex digits of the SHA-256 of the bytes, so a
sound imported twice, or into two branches, is one file; the reader checks every source's
name against its bytes and refuses a file whose media do not match ("media/… does not match
its contents").

**Original bytes, never re-encoded.** An imported file is kept exactly as the user gave it: an
MP3 stays that MP3, a 24-bit WAV that WAV with its chunks. Nothing is decoded and encoded again
on save, so a project costs what its sounds cost and loses nothing. The editor holds each
source's bytes beside its decoded samples while the project is open: a view into the file it
opened (a stored entry is not copied), the imported file or the render. A save never makes them
views into the file it wrote: a sound that only the undo history still has is in no later save,
so it would hold that whole file, one more after every edit and recovery copy.

**Kept only when it reads back the same.** A file is kept as it is only when this reader
reads it back to the same sound: a format of the table below, not a video, and a WAV or FLAC
that audio-core's own reader decodes to the frames the editor's decoder gave (a WAV judged by
its header; a FLAC decoded once more, and only with a total length in its header). Any other
file (a µ-law, A-law or ADPCM WAV the browser decodes, a FLAC whose header gives no length,
an MP4, WebM or Matroska file with a video track, a WebM or Matroska file whose Tracks do not
prove it audio-only) is written as a render source of the sound
the editor decoded. The writer makes this check on every save (`keepableSource`); the editor
also makes it when a file is imported, joined, recorded or added by the in-app agent from an
attachment, so one that fails is not held at all (the file a tab opened is held by the tab
anyway). A source an opened project brought is kept without decoding it again, unless it may
hold pictures (an MP4 with a video track under an `.m4a` name, a `.weba` whose Tracks do not
prove it audio-only): that one is written as a render
source that keeps the original's `name` and `extensions`. Whether a source is kept or rendered
is decided once per source, however many clips play it, and by its bytes, never its file name
(an audio-only WebM named `take.webm` is kept, imported or added by the agent). An MP4's video
track is looked for in its `moov` box, found by the top-level boxes' sizes wherever it sits. A
WebM's or Matroska file's video track (TrackType 1, or a `V_` codec) is looked for in its
Tracks element, found by walking the element tree, each element skipped by its declared size
however much padding (Void, Cues…) precedes Tracks, within the file. A WebM or Matroska file
is kept only when this walk reaches its Tracks, finds no video track, and goes on to the end of
the file without meeting a second Segment or a second Tracks (`keepsNoPictures`; RFC 9559 lets
one file hold several Segments, whose tracks may be a video's); a Cluster of unknown size (a
recording's) ends where the next element of four id bytes starts. When the tree does not lead
to Tracks (damaged, cut short, or a Cluster first) or holds a second Segment, it is written as
a render source of its sound, never kept. A known limit: a valid file whose Tracks come after
its first Cluster, found by its SeekHead, is rendered rather than kept (the render is
lossless, only larger). Only to tell a video
apart (`isVideoBytes`) do the codec names of the first MiB decide then. Only the fewer channels are resampled: a file with more
channels than the project is mixed down to the project's channels before it is resampled,
one with fewer is resampled before it is spread to them, when a project is read and when a
file is imported, joined or added (the editor, the agent and the CLI alike). FLAC sources are read
with byte positions that do not wrap at 2^28 bytes (256 MiB), so a frame anywhere in a 2 GiB
entry reads and is checked like the first.

**Sound GladOffice made.** A recording keeps the bytes the browser recorded (WebM with Opus,
or MP4 with AAC in Safari: `origin: "recording"`). Samples an effect wrote (`origin:
"render"`) are a 24-bit FLAC at the project's rate (the samples to 24 bits, as Save As FLAC
24-bit writes them), or a 32-bit float WAV when a sample lies beyond ±1 (an effect without a
limit can make one), so nothing is clipped. A render source holds only the range the effect
wrote, never the whole track. Built-in sound effects and speech (`insertSound`, `tts`) and
the sound of a video (MP4, MOV, WebM, Matroska, imported as the audio the editor decoded
from it, never the video) are render sources too. A render source is encoded at its first save and kept for the
next ones.

**Stored, not deflated.** Every `media/` entry is stored: the compressed formats gain nothing,
PCM gains little for its cost on long files, and a stored entry is read in place from the ZIP
without inflating it.

| Extension | Media type    | Formats |
| --------- | ------------- | ------- |
| `wav`     | `audio/wav`   | RIFF, RF64 and BW64 WAV, as audio-core reads them |
| `flac`    | `audio/flac`  | FLAC |
| `mp3`     | `audio/mpeg`  | MPEG-1/2 Layer III |
| `m4a`     | `audio/mp4`   | AAC (or ALAC) in MP4 |
| `aac`     | `audio/aac`   | ADTS AAC |
| `ogg`     | `audio/ogg`   | Ogg Vorbis, Ogg Opus, Ogg FLAC |
| `opus`    | `audio/opus`  | Ogg Opus |
| `weba`    | `audio/webm`  | WebM audio (a browser recording) |
| `gladmusic` | `application/vnd.gladoffice.music+json` | minor 3: a score, in either form of [gladmusic.md](gladmusic.md) (below) |
| `gladsound` | `application/vnd.gladoffice.sound+json` | minor 4: a sound effect as layers, [gladsound.md](gladsound.md) (below) |

The extension must agree with the bytes (audio-core's `mediaExtOf`: `RIFF`/`RF64`/`BW64` …
`WAVE`, `fLaC`, an MPEG audio frame, `ftyp` at offset 4, an ADTS header, `OggS` (for
`ogg` and `opus` alike), the EBML header; an ID3v2 tag before the audio is skipped, so a FLAC
or ADTS file with one is FLAC or AAC, and a tag before anything else is MP3); a file that does
not is refused. GladOffice names an
Ogg Opus source `opus` and any other Ogg `ogg`.

**A score** (minor 3). A clip may play a song: its source is the `.gladmusic` itself, told by its
`"format": "gladmusic"` or its package's `mimetype`, and its sound is what the synthesizer makes
of it from the first bar to the end of the last ring. `rate`, `channels` and `frames` are those
of that rendering; a later synthesizer that gives another length is cut or padded to `frames` like
any decoder (Decoding), so the clips stay in time. A reader without a synthesizer may play such a
clip as silence, but keeps the file. A project without a score stays at the lower minor.

**A sound document** (minor 4). A clip may play a `.gladsound` in the same way, told by its
`"format": "gladsound"`: its sound is what the synthesizer renders at 48 kHz, one channel. A
project without one stays at the lower minor.

**Not linked.** A source is always inside the package. Schema 1 has no link to a file
elsewhere: a web page cannot open a path, a path names the user's folders when the file is
shared, and a project that loses its sounds when it is moved is the commonest failure of
project files in other editors. A later minor could add linked sources (`href` beside
`file`) for the desktop app if long recordings need it.

### Decoding

WAV and FLAC are decoded by audio-core's own readers, in the browser and in Node; a damaged or
cut file fails at once ("past the end of the file"), never reads past its end. A source with
more channels than the project is mixed down to the project's channels before it is
resampled, so no buffer passes the decoded size the reader counted. Every other
source is decoded by the browser's decoder (`decodeAudioData` through `@gladoffice/audio/decode`,
with the MP3 gapless trim), in the app and, for the CLI, in the local Chrome, Chromium or Edge
it already uses for MP3 (audio.md › CLI and MCP); without one, reading such a project fails as
`unavailable` and names the sources that need a browser (`SourceUnavailableError`).

Decoders differ slightly between browsers (a lossy decoder's last bits; how much of an MP3's
padding is trimmed). The project names each source's `frames`: a decoded source of another
length is cut or padded with silence to `frames`, with a warning (`source_length`, naming the
file and both lengths), so clips stay where they were on every system. Samples of lossy
sources may differ in their last bits between browsers; WAV, FLAC and every render source are
the same everywhere.

## Layout

GladOffice writes `project.json` so that an edit is a change of a few lines and two people's
changes to different tracks merge with plain `git merge`:

- LF line ends, two spaces of indent, no trailing whitespace, a final newline, UTF-8 without a
  byte order mark (a reader accepts one, and CR LF).
- Keys in the order of the tables above at every level (`meta` in the order of its field list:
  the common fields, then `album` and `date`); the contents of `extensions` keep their own
  order.
- `sources`, `tracks`, `clips` and `labels` are always one item per line; the project and each
  track one field per line; any other object (a source, a clip, a label, a fade, `ducking`,
  `meta`, `extensions`) on one line when that line, indent included, is at most 160
  characters, else one field per line.
- Numbers are JSON's shortest text that reads back as the same number; every time and length
  is a whole number of frames.
- Fields equal to their default are left out (`volume: 1`, `pan: 0`, `mute: false`, `solo:
  false`, `bits: 16`, `minor: 0`, `origin: "import"`, a fade's `curve: "linear"`, a point
  label's `end`), and so is an empty `labels`.
- Nothing of the save is stored: no time, no counter, no editor version.

The same project always saves to the same bytes. What a change touches:

- Moving, trimming, fading or changing the gain of a clip changes that clip's line.
- Cutting a range splits a clip into two lines and moves the later clips' lines (their `at`).
- Adding a track adds its lines; moving a track moves them.
- Importing or recording adds a `media/` file, a `sources` line and clip lines.
- An applied effect adds a `media/` FLAC for the range it changed and replaces that range's
  clip lines; the old source's file goes at the next save when no clip plays it any more.

### Keeping a project in git

The desktop app keeps a folder's history in git by itself ([git-folder.md](../spec/git-folder.md)):
a `.gladaudio` in its folder form is kept as its files, so a version shows the lines of
`project.json` that changed and the sounds added or removed; in its ZIP form it is one file.
Turning history on writes these lines into `.gitattributes`, with those of the other formats:

```gitattributes
**/*.gladaudio/media/** binary
**/*.gladaudio/project.json text eol=lf
**/*.gladaudio/mimetype -text
```

`binary` keeps every sound as it is (it is named by its hash) and out of line diffs; `eol=lf`
keeps `project.json` as GladOffice writes it on every system. A history folder made before
these lines existed gets the ones it lacks at its next save, committed alone ("Update file
settings") before the save's commit; only a `.gitattributes` GladOffice wrote is changed, its
other lines kept. Sounds are large and git keeps
every version of every sound: an applied effect adds a FLAC of its range to the history each
time, while moves, cuts, fades and gains add only lines. Git LFS is not used in this version.

Two branches merge without conflict when they change different tracks, different clips of a
track that are not on neighbouring lines, or labels and clips. They conflict when both change
one clip or add clips at the same place of one track, or both add a track at the end (resolve
as in any JSON file, then `gladoffice audio check`). Sounds never conflict: keep every file
either side added. Two branches that both make `c12` give a file with two `c12` ids, which the
reader refuses naming both places (`clips c12: the id is used twice (tracks[0].clips[3] and
tracks[1].clips[0])`); give one a free number.

## Versions and extensions

The rule of [README.md](README.md) (Versions and extensions), with `project.json` as the place
of the version:

- **A higher major** (`"schema": 2`): refused with `newer_format` (`NewerFormatError`; "This
  audio project was made with a newer GladOffice (file schema 2; this version reads 1).
  Update GladOffice to open it."), the app's newer-file panel and the CLI's `newer_format`
  code.
- **The same major and a higher minor**: opens. `project.json`'s version is read before
  anything else, so what a later minor may add is judged by it: entries this version does not
  know are left alone (`unknown_entry`), and fields it does not define, a `bits` other than
  16 or 24, a source without a `file` of this version's shape (a link, say) and a media
  extension it does not know are ignored; a clip of a source it cannot play (`unplayable_source`,
  also a sound its decoders or its header readers refuse) is a silent placeholder of the same
  place and length. The
  project is **read-only until Save As**: no edit is possible, by hand or by the agent (its ops
  are refused with "read-only: the project was made by a newer GladOffice…"), the editor
  reports it through `onSaveAsFirst` and the shell's newer-minor strip, a recovery copy is
  the file itself, and a plain Save asks where (Save As). A Save As in any format the tab then
  edits (the project, a WAV) makes the tab editable. Nothing is written over a file or a
  folder holding a project of a newer version, in any format (a project, a WAV, a FLAC): one
  check, `assertWritableTarget`, runs before every write (the app's Save and Save As, a
  folder's plain Save into the folder it opened, which another program may have changed
  since, an export, and in the CLI `writeChecked` and a package folder's write: `apply`,
  `render`, `pack`, `unpack` and a live tab's save, `--force` or not). It reads only the
  target's `project.json` (in a ZIP by its central directory, by ranges; the desktop app's
  `file_size` and `read_file_range`), refuses a newer one ("X was made by a newer GladOffice;
  save it in another folder.", `newer-package`; for a file "…; save it under another name.",
  `newer-file`), and refuses one whose version it cannot read (an unreadable `project.json`, a
  damaged central directory: "X could not be read to check that it is not a newer GladOffice
  project; save it under another name.", `unchecked-target`). Only a target that is not there
  passes unread. A target that cannot be read back is refused, whatever is written, except on
  a platform that never reads documents back (Android's saved documents, which the platform
  marks `writeOnly`): there the document the tab opened or last saved (a plain Save; its
  version was checked when it was read or written) and a document its picker made in this save
  (`created`: Android's picker makes a new one for every save) are written, and any other is
  refused. A known Android limit: Save As over an existing document, its replacement confirmed
  in the system picker, is not version-checked (the platform cannot read it back). An audio
  folder whose `project.json` is missing or unreadable (a sync cut short) is refused and its
  sounds kept; a target ZIP naming `project.json` twice, declaring it past 64 MiB compressed or
  not, or whose central directory counts more than 20 000 entries, is longer than 20 000 × 512
  bytes, or whose records do not fill exactly the length and count it records, is refused
  unread (the reader's own checks, one function). Export of the mix works. A writer of this version always writes `file`.
- **The same or a lower minor**: a field the format does not define is an error naming its
  path (`tracks[1].clips[4].gain: unknown field`).
- **A lower major**: refused (there is none: schema 1 is the first).

Strict levels: the project, a source, a track, a clip, a fade, `ducking`, a label, `meta` and
an author of `meta` (a malformed value of a common field, such as a `license` that is not an
SPDX expression, is refused too, naming its path: `meta.authors[0].name: not valid`).
The one place for data of your own is `extensions` on the project, a source, a track, a clip
or a label, kept verbatim, written back and never interpreted; a split clip gives both halves a copy, a pasted
clip keeps its own.

Growing lists (an unknown value is kept and degrades only how it shows or sounds): a source's
`origin`, a track's `colour`, a fade's `curve`, and, once added, an effect's `id`. A value
there that is not a name (README, Names from a growing list) is dropped as malformed. Every
other word is closed.

A writer writes the lowest minor the file uses. A `.gladaudio` inside another file (a future
`.glad` clip that keeps its project) is opaque bytes there and keeps its own version
(README, Files inside files).

## Validation

The strict reader, `readProject` (then `decodeProject` for the sounds), refuses with
`ProjectError` (`code: 'invalid_project'`) naming the place ("Not a valid .gladaudio project:
tracks[0].clips[2].in: past the end of its source (1440000 frames)"); the app shows "X is
empty or damaged." with that detail. It refuses:

- a ZIP whose first entry is not the stored `mimetype` with this text, a missing
  `project.json`, an entry that is not `mimetype`, `project.json` or `media/<16 hex>.<ext>` with
  an extension of the table (at this minor; a newer one's are left alone; a folder's reader
  hands over only what GladOffice owns), an entry named twice, or anything over the limits
  (Security);
- JSON that does not parse, nests deeper than 32, or has a duplicate key; unknown fields (as
  above); wrong types; a `format` other than `gladaudio`; a `schema` other than 1;
- values out of range (rates, channels, gains, pans, fades longer than their clip, ducking),
  a negative or fractional time, a clip of length 0, a label whose `end` is before its `at`,
  a clip or label that ends past 24 hours;
- duplicate ids (tracks, clips and labels each among themselves), a duplicate `file` in
  `sources`, a clip `src` that is not in `sources`, a source whose entry is missing, a media
  file whose bytes do not match its name or whose bytes are not its extension's format;
- a clip whose `in + length` passes its source's length in the project; a project of more than
  64 tracks, 10 000 clips, 10 000 labels or 1 000 sources;
- a source its decoder refuses ("media/… is empty or damaged").

It opens, with a warning from `checkProject`: a source no clip plays (`unused_source`, dropped
at the next save), a `media/` entry of the ZIP no source lists (`unknown_entry`, not counted
against the limits, dropped at the next save; a folder's is not read), a decoded length
other than `frames` (`source_length`, padded with silence or cut), a
newer minor's source this version cannot play (`unplayable_source`), an unknown effect
(`unknown_effect`, once effects exist), a mix that clips (`clipping`). The editor shows the
reader's warnings in its status line when the project opens, one sentence a kind with its
count.

The examples on this page are read by the real reader in
`packages/audio-core/tests/format-doc.test.ts`, so they cannot drift from the code.

## Security

A project is untrusted input like any file a user opens ([quality.md](../spec/quality.md),
Malformed files).

- **ZIP.** The one reader with the limits above (`unzipAudioPackage`): a part that inflates
  past its declared size is refused at one byte past it; stored entries (every sound) are checked by
  length and never inflated. No entry name is a path the reader builds a file from: the reader
  refuses every name but the fixed shapes above, so `..`, absolute paths and drive letters
  cannot occur, and a folder's symbolic links are not followed.
- **JSON.** At most 64 MiB, nesting 32, strings at the lengths above; parsed before any media
  is decoded, so a bad project costs no decoding.
- **Sizes before decoding.** A source's decoded size is known before it is decoded:
  `frames × channels × 4` bytes from `project.json`, or more when the WAV or FLAC header
  promises more; each at most 4 GiB as decoded and 2³¹ − 1 frames, and the sources the clips
  play together at most 4 GiB of samples as the document keeps them, at the project's rate and
  channels (`round(frames × sampleRate / rate) × channels × 4`; about 3 h 6 min of stereo at
  48 kHz) (`max_decoded`). A clip's place and length are checked against the 24-hour timeline
  when `project.json` is read, before anything is allocated. A decoder's
  result longer than `frames` is cut at once (a lying `frames` buys no memory past the
  header's). The editor decodes the sources a clip plays, one at a time, in the order of the
  timeline.
- **Decoders.** Lossy sources go to the browser's decoders, which run in the browser's own
  media process; WAV and FLAC to audio-core's readers, which are memory-safe JavaScript and
  check every size they read against the bytes there are. Nothing of the file is ever run or
  shown as markup.
- **No requests.** Schema 1 has no link, so opening a project never fetches anything
  (AGENTS.md, No third-party requests).
- **Hash names.** The reader checks every source's hash, so a file cannot claim to be a sound
  another project shares. It hashes with Web Crypto where there is one (off the page's
  thread), one sound at a time, reporting its progress; a project larger than 32 MiB shows its
  opening step with Cancel while it does, and Cancel stops it between sounds.

## Interop

- **A sound file stays a sound file.** Opening a WAV and saving writes the WAV, as today.
  **Save As** lists "GladOffice Audio Project (.gladaudio)" and, where the browser or the
  desktop app writes folders, "GladOffice Audio Project Folder (.gladaudio)" beside the sound
  formats; a project save keeps every track and label, so it carries neither the muted-tracks notice
  nor the labels notice, but it names the tags of an opened sound file that are no text (The project's
  other tags). From an opened sound file too, the project becomes the tab's
  document (owner decision, 2026-12-02). **Save As** WAV, FLAC, MP3, M4A or Ogg
  from a project writes the mix, a copy (the tab stays the project), with the project's
  `meta` as its tags. **Export label ranges** works on a project as on a sound.
- **Import audio and Join** take a `.gladaudio` as its mix (one source of `origin: "render"`).
- **Home and the shell.** The Audio card opens and saves `.gladaudio` (`shell-registry.ts`:
  the audio kind's extensions and media types), the PWA file handlers name it, and a dropped or
  opened `*.gladaudio` folder with this `mimetype` opens as a package folder.
- **Desktop.** `bundle.fileAssociations`: `.gladaudio`, `rank: "Owner"`, the MIME type above;
  macOS gets two exported types like the other packages (`com.gladoffice.gladaudio`, a
  package, and `com.gladoffice.gladaudio.zip`, conforming to `public.zip-archive`); Linux's
  `com.gladoffice.GladOffice.xml` matches the ZIP form by the `mimetype` text at offset 30 and the glob;
  Windows declares the extension. The launch path accepts a `*.gladaudio` folder holding a
  `mimetype` file, as for `.glad`, `.gladdoc` and `.gladsheet`.
- **Command line and MCP.** `gladoffice audio read`, `apply`, `check` and `render` (and MCP
  `audio_read`, `audio_apply`, `audio_check`, `audio_render`) take a `.gladaudio` file or
  folder. `read` lists the tracks with their clips and gives `meta` as `detail.meta`;
  the editor's op `setDocumentInfo` (docs/spec/audio.md, AI; the in-app AI's and a live
  tab's too) sets `meta` with the fields and checks of the other domains' `setDocumentInfo`
  (the common metadata, `""` or `[]` removes one) and `album` and `date` instead of Office's
  three (on a sound file it tags the file `apply` writes); `apply` writes a project back in its own
  form (file or folder) and makes one from a sound file with `--out x.gladaudio` (`--folder`
  for the folder form); `render` writes the mix (or `--labels`, one file per range label) with
  the project's `meta` as tags; `check` runs the strict reader and the warnings above.
  `gladoffice audio unpack x.gladaudio x-src.gladaudio` and `pack` turn one form into the
  other, as `design unpack` and `pack` do. A file of a newer minor is read-only for the CLI
  (README); `unpack` and `pack` refuse one, since entries this version does not know would
  not be carried over.
- **Other programs.** A `.gladaudio` is a ZIP of ordinary sound files and one JSON file: any
  program can list the sounds, play them, and rebuild the arrangement from the clip table (four
  numbers a clip) without GladOffice. A program that writes one needs no encoder: it puts the
  user's own files under `media/` with their hashes.

## Acceptance

`packages/audio-core/tests/project.test.ts`:

- `a project keeps tracks, clips, sources, gains, pans, fades, ducking and labels through a save and an open`
- `saving the same project twice gives the same bytes, and the ZIP and the folder the same entries`
- `an imported MP3 is kept byte for byte and stored once however many clips play it`
- `an edit changes only the lines of the clips it touched and writes no media`
- `an applied effect adds a FLAC of its range only, and a float WAV when a sample passes 1`
- `a source no clip plays is left out at the next save`
- `a source at another rate plays at the project rate with the length round(frames × rate ratio)`
- `the mix of a project is the same in the editor, the CLI and the render`
- `a track pan lowers the far side linearly and leaves the near side, 0 the mix as before`
- `unknown fields are refused with their path at the same minor`
- `a newer minor opens read-only and ignores what it does not know; a newer major is refused as newer_format`
- `extensions on the project, a track and a clip are kept verbatim, and a split clip copies them`
- `an unknown colour, curve or origin is kept and written back`
- `a damaged or foreign project is refused saying what is wrong`
- `a media file whose bytes do not match its name, or its extension, is refused`
- `a clip past the end of its source, duplicate ids and a src not in sources are refused`
- `a decoded source of another length is fitted to frames with a source_length warning`

`packages/audio-core/tests/project-meta.test.ts`:

- `meta keeps the common metadata, album and date through a save and an open`
- `a malformed common field or an unknown key of meta or of an author is refused with its path`

`packages/audio-core/tests/project-limits.test.ts`:

- `a ZIP whose entry inflates past its declared size is refused at one byte past it`
- `a project over the entry, size, track, clip, label or source limits is refused before decoding`
- `a source whose frames would pass the decoded-size limit is refused before it is decoded`
- `an entry name outside the fixed shapes is refused`

`packages/audio-core/tests/project-review.test.ts` (the review decisions, 2026-12-02):

- `a newer minor is read version first: unknown entries, extensions, source shapes and bits are tolerated, and its unplayable sources are silent with a warning`
- `at this minor an unknown entry, a source without a file and bits outside 16 and 24 are still refused`
- `a clip or label past 24 hours at the project rate is refused before anything is decoded`
- `the decoded-size limit counts every source at the project rate and channels`
- `the writer refuses what the reader would refuse, before it writes anything`
- `a text is counted in code points, as the JSON Schema counts it`
- `labels and sources keep their extensions, and silent clips their ids and extensions`
- `a WAV or FLAC is kept only when audio-core reads it to the same length, and a video never`
- `an ID3 tag before FLAC or AAC does not make the file an MP3`
- `a project's sounds are views into its file, and no sound holds a saved copy`
- `the platform owns the sounds the reader takes, of any version, and writes this version`
- `a read-only document (a newer minor) refuses every edit, a batch of ops included`
- `hashing the sounds reports its progress and stops at a cancel`

`packages/audio-core/tests/project-safety.test.ts` (the second review, 2026-12-03):

- `the writer refuses a project whose sounds would decode past 4 GiB, as its reader would`
- `a timeline too long to mix in memory opens, edits and saves; its mix, render and check are refused before allocating`
- `a FLAC cut short fails at once instead of reading past its end`
- `a project.json that declares more than 64 MiB is refused before it is inflated`
- `a file the project does not own is refused; a sound project.json does not name is warned about, never counted`
- `an MP4 with a video track is a video wherever its movie box sits`
- `a project's incoming MP4 with a video track is saved as a render source, never as the video`
- `a source with more channels than the project is mixed down before it is resampled`
- `in a newer minor a FLAC whose header this version refuses is silent and the rest opens`
- `a silent clip keeps its volume and fades, and one under another clip comes back as one clip`

`packages/audio-core/tests/project-r2.test.ts` (the third review): `two overlapping silent clips
from frame 0 come back with their own lengths and fades`, `silent clips the editor makes stay
apart when they overlap`, `a 24-hour silent clip at 192 kHz opens with its length and track
end`, `a video source rendered to FLAC keeps its name and extensions, decided once for its
clips`, `an audio-only WebM shared by 10,000 clips is checked once`;
`packages/audio-core/tests/flac-large.test.ts`: `a FLAC whose frames start past byte 2^28
decodes to the same samples`, `a FLAC cut past byte 2^28 fails at its end`;
`apps/audio/tests/agent-import.test.ts`: `an audio-only Opus attachment named .webm keeps its
own bytes in the project`, `Import audio of an eight-channel take.webm keeps its bytes, mixed
down before it is resampled`, `an eight-channel attachment is mixed down to the mono project
before it is resampled`.

The fourth review: `packages/audio-core/tests/r3-silence.test.ts`: `a 24 h silent clip at 768
kHz is one clip`, `each silence has a source of its own`, `a project of 64 tracks of a 24 h
silence at 768 kHz opens with 64 clips and round-trips`, `a silence cut and moved stays silent,
also past where a shared buffer would end`, `peaks read a silence as zero beside a sound`;
`packages/audio-core/tests/r3-webm.test.ts`: `a WebM with a video track after 2 MiB of Void
padding is a video`, `an audio-only WebM with the same padding is not a video`, `a WebM whose
clusters come before its Tracks falls back to the bounded codec scan`, `a Matroska file is a
video by its Tracks, never by its DocType`;
`apps/audio/tests/r3-channels.test.ts`: `a mono file into an eight-channel project is resampled
before it is spread`, `an eight-channel file into a mono project is mixed down before it is
resampled`; `packages/cli/tests/r3-channels.test.ts`: `an eight-channel file into a mono
document is mixed down before it is resampled`, `a mono file into an eight-channel document is
resampled before it is spread`.

`packages/platform/tests/package-folder-audio.test.ts` (the third review): `a folder save
writes the new sounds first, project.json last, and removes old sounds only then`, `files
GladOffice does not own are never read, written or removed, even when edited between open and
save`, `a file named media is refused, never removed to make the folder`, `a sound no
project.json names (a save cut short) is neither read nor counted; the next save removes it`,
`sizes are checked from the listing before a file is read`, `a stored sound unpacks as a
view; two project.json and one past 64 MiB are refused before inflating`, `a file of a newer
project is never written over, in any format; a missing or other file is`, `a project whose
version cannot be read, or a file that cannot be read back, is refused, not passed`, `a plain
Save into an open folder that became a newer project is refused, nothing written`, `Save As a
WAV over a file holding a newer project is refused by the platform`, `a target that cannot be
read back is written only where the platform never reads documents back: the tab's own
document, or one its picker made in this save`, `a retried save rewrites a sound a failed
write left short, and writes project.json only once every sound is verified`, `a package of
another kind is never written into an audio folder, nor an audio project into another
package`, `a mimetype larger than a reader reads is refused from the listing, never read`, `the
ZIP counts only the sounds project.json names, and reads nothing else`, `a target ZIP naming
project.json twice, or one too large to read for its version, is refused`, `an audio folder
without a readable project.json is refused and its sounds are kept`, `an entry that inflates past
its declared size is refused the moment it passes it, never inflated whole`, `a central
directory whose record count and length disagree is refused by the reader and the guard`, `a
1.0 ZIP holding a file that is not an entry of a project is refused; a newer minor's is left
unread`, `the 2 GiB in all counts mimetype and project.json too, before anything inflates`, `a
first entry claiming a mimetype larger than 4 KiB is not read as one`;
`packages/platform/tests/desktop-ai.test.ts`: `Android saves an audio project and a WAV the
first time: the picker made the document in this save`;
`packages/audio-core/tests/project-r3-zip.test.ts`: `counts only the sounds project.json names:
a large leftover take does not refuse it`, `refuses a project.json past 64 MiB from the central
directory, before inflating it`; `packages/cli/tests/audio-project.test.ts`: `audio unpack and
pack refuse a project of a newer minor: what this version does not know would be lost`, `a
package of another kind is never written into an audio project folder`, `a folder whose
mimetype file is large is not taken for a package, nor read whole`;
`apps/desktop/native/core/src/git_gix_tests.rs`: `an_audio_folder_capture_never_reads_or_stores_the_users_untracked_files`,
`restoring_an_audio_version_takes_only_the_files_gladoffice_owns`,
`an_audio_version_restores_and_compares_past_a_large_folder_of_the_users`,
`a_single_file_version_compares_and_restores_without_loading_its_blob`;
`packages/audio-core/tests/r3-webm.test.ts` (the fifth review): `a Cluster before Tracks with a
video codec past the first MiB is not kept`, `a damaged or cut-short tree is not kept`, `a proven
audio-only WebM or Matroska file is kept`; `packages/platform/tests/package-folder-audio.test.ts`:
`a DEFLATE stream that ends before its compressed data does is refused at once, its tail never
copied`, `a central directory that does not end where its end record starts is refused by the
reader and the guard`, `a 1.0 ZIP holding a media file of an extension no reader reads is
refused`, `a newer minor's source of an extension no reader reads is never inflated`, `a central
directory counting more entries than the limit is refused before a name is read`;
`packages/cli/tests/audio-project.test.ts`: `a folder whose mimetype is a FIFO is not taken for a
package, and nothing waits on it`;
`apps/web/tests/workspace-git-folder.test.ts`: `a restored audio project version packs only the
files the folder reader reads, never the user's tracked notes or an unnamed sound`;
`packages/cli/tests/live.test.ts`: `live save never writes over a file holding an audio project
of a newer version`.

The sixth review: `packages/platform/tests/package-folder-audio.test.ts`: `valid DEFLATE streams
of every kind of block open and pass the guard: stored, fixed, dynamic, many blocks`, `a stream
that inflates past its declared size, or has any byte after its final block, is refused fast`,
`the guard counts the entries as the reader does, before reading a name`;
`packages/audio-core/tests/r3-webm.test.ts`: `a second Segment, after a whole one or inside one
of unknown size, proves nothing: not kept`, `a recording of unknown sizes, its clusters ended by
the next, is kept`; `packages/cli/tests/node-directory.test.ts`: `a mimetype swapped for a FIFO
after it was looked at is refused, and nothing waits on it`, `a mimetype grown past the cap
after it was looked at is refused, never read whole`;
`apps/desktop/native/core/src/git_gix_tests.rs`:
`a_file_where_a_folder_of_the_path_was_is_never_loaded_to_resolve_the_path`.

`packages/platform/tests/package-folder.test.ts`: `a system file in a folder (Thumbs.db,
desktop.ini) is not an entry, and a save never removes it`, `an audio project folder save
removes the owned sounds it no longer names and keeps every other file`, `a Save As never writes over an
audio project folder of a newer version`;
`apps/desktop/native/core/src/git_gix_tests.rs`:
`a_history_folder_made_before_a_format_gets_its_gitattributes_lines_at_the_next_save`,
`a_gitattributes_that_links_to_a_file_outside_is_never_updated`,
`turning_on_never_writes_through_a_dangling_gitattributes_link`,
`an_audio_folder_commit_stages_only_the_files_gladoffice_owns`;
`apps/desktop/native/core/src/package_folders.rs`:
`a_listing_gives_each_entrys_size_in_bytes_and_zero_for_a_folder`,
`a_file_is_measured_and_read_in_ranges_clamped_to_its_end`.

`packages/audio-core/tests/tags.test.ts`: `tags are written into WAV, FLAC, Ogg Opus and MP3,
and the sound still reads`, `no meta writes the file as it was`, `each format gets the common
metadata in its own tags, names by role and lists joined with "; "`, `the artist tag falls back
to every author`.

`packages/cli/tests/audio-meta.test.ts`: `audio read gives the project's meta`,
`setDocumentInfo sets a project's meta and keeps the fields it does not name`,
`setDocumentInfo refuses a malformed field and Office's fields in audio`, `setDocumentInfo on
a sound file tags the file apply writes`.

`packages/audio-core/tests/text-tags.test.ts`: `a project keeps every text tag of the sound it is made
from, and what is no text is named`, `a FLAC, an MP3 and a WAV made from the project have only
those that say what the piece is, and name the others`, `a file with another kind of tags gets the tags that say
what the piece is by name; a cover it does not take is named`, `the tags of a FLAC and a WAV read by the same names; a chapter is a label and no
tag`, `a malformed tag is refused with its name, and left out of a newer minor`;
`apps/audio/tests/project.test.ts`: `Save As .gladaudio keeps the track number and genre, a sound file
made from it has them, and the save names a cover`; `packages/cli/tests/audio-project.test.ts`: `a
project made from a sound file keeps its text tags, and a render has them again`.

`packages/audio-core/tests/ops-meta.test.ts`: `setDocumentInfo sets the tags as one undo step
the editor undoes and redoes`, `setDocumentInfo refuses what every domain's setDocumentInfo
refuses`, `the agent's view of the document gives the tags`, `a read-only project refuses
setDocumentInfo`.

`packages/audio-core/tests/format-doc.test.ts`: `every example on the gladaudio page reads with
the real reader`, `the JSON Schema accepts what the reader reads and names every field of the
tables`, `the JSON Schema refuses a playing clip without in and a silent clip with one, as the
reader does`.

`apps/audio/tests/project.test.ts`: `a .gladaudio opens with its tracks and labels and saves
them back`, `Save As a sound file from a project writes the mix and the tab stays the project`,
`a newer-minor project is read-only until Save As: no edit, by hand or by the agent`, `a project's
reader warnings show when it opens`, `Import audio takes a project as its mix`, `a newer-minor
project's plain Save asks where, and Save As a sound file unlocks the tab`, `a project saves as
a project whatever its name: a .wav name, a folder without extension`, `opens and edits; Play and Save as a sound file
say it is too long to mix`; `apps/audio/tests/agent.test.ts`: `a sound the
agent adds from an attachment keeps its own bytes in the project, as Import audio's does`;
`apps/web/tests/workspace-save-as.test.ts`: `a linked Audio tab’s Save As in its project drops
the link: its next Save writes the project, not the host’s clip`.

`packages/cli/tests/audio-project.test.ts`: `audio apply keeps a .gladaudio a project, file or
folder, and renders its mix`, `audio check names a refused project's fault`, `a project with an
MP3 source and no browser is unavailable and names the source`, `a project of a newer minor
is never written over, even with --force`, `audio unpack and pack give the same bytes back`, `a
project folder never writes through a link to a folder outside it`, `a project folder never
reads, writes or removes a file it does not own; pack leaves it out`, `audio render never writes over a
project of a newer minor, whatever its format`, `a project too long to mix in memory is still
edited, and render and check say so`.

`apps/web/tests/file-kind.test.ts`: `the Audio card opens and saves .gladaudio files and
folders`; `apps/desktop/scripts/file-associations.test.mjs`: `GladOffice owns .gladaudio, both
forms`. E2E (`e2e/web/audio-project.spec.ts`, Chromium): `a two-track project with a label saves
as .gladaudio and opens again the same`.

## How other editors keep projects (ideas only)

From their public descriptions; nothing here is copied.

| Editor | How it keeps a project | What we took, or not |
| ------ | ---------------------- | -------------------- |
| Audacity (`.aup3`) | one SQLite database of sample blocks and waveform summaries; effects written into the samples | not a database: it does not diff and cannot be read without SQLite; no waveform cache. Its lesson: one file the user can move is what people want |
| Reaper (`.rpp`) | a plain-text project; items are source, offset, length and position, with fade shapes; media linked by path | the clip as four numbers; fades with a curve; text for diffs. Not the links: a moved project loses its sounds |
| Ardour | an XML session in a folder, sounds copied into the session's folder, regions over sources | sources kept once, regions over them; the folder as the form for version control |
| DAWproject (Bitwig, PreSonus) | a ZIP of `project.xml`, `metadata.xml` and embedded or referenced audio | the ZIP with the sounds inside and metadata beside the arrangement |
| OpenTimelineIO | JSON interchange with external media references and rational times | a JSON a script can read; but whole frames, not rationals, since one project has one rate |
| GarageBand, Logic | a macOS package folder | the package that is one file to the user and a folder to tools |

## Before 1.0

The branch `beta/audio-project` (2026-11-19, never merged) kept one JSON text,
`application/vnd.gladoffice.audio+json`, each clip's samples a 24-bit FLAC in base64, a
`version` field and a lenient reader. 1.0 replaces the container by the package and folder of
the other formats, keeps sounds as their bytes instead of re-encoding every clip on every
save, versions with `schema` and `minor` (README, 2026-11-25 and 2026-11-27), is strict with
`extensions` as the place for other data, gives clips ids and an `in`, and is Apache-2.0
throughout. Nothing was released in that form, and no reader converts it.
