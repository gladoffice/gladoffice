<!-- SPDX-License-Identifier: Apache-2.0 -->

# Audio editor

Owner decisions, 2026-11-11 (Alpha). A waveform editor for sound files, with its own Home
card **Audio** after Image. JavaScript only; small encoders loaded on use. The rules for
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
`#18191D` (`--kind-audio*`; shell.md, Kind colours, with the measured ratios). A pressed
button (Stop recording) and a dialog's Apply are the accent with the on-accent text; on
hover they take the accent hover colour, never the plain buttons' hover grey. Tile glyph: lucide
`audio-lines`.

## Formats

- **Opens** mp3, wav, m4a, aac, flac, ogg and opus, and the sound of an mp4 or webm
  chosen through the editor's Import (those extensions route to the Video viewer), as far
  as the browser decodes them; a file it cannot decode says so: "This browser cannot
  decode X." for a whole file in a codec the browser lacks (a WAV in ADPCM or µ-law, the
  codec an Ogg or MP4 names), else "X is empty or damaged.". An MP3 opens at its real
  length in every browser: WebKit's decoder keeps the encoder's delay and padding that
  Chromium's and Firefox's trim, so when the decoded sound is exactly as long as all the
  frames, the editor cuts it to what the Xing/Info and LAME tags name (`mp3Gapless` and
  `mp3Trim` in audio-core's sniffer; the samples FFmpeg keeps). Any other length means the
  decoder trimmed it, fully or in part (an MP3 stream-copied out of an MP4, whose Lavf tag
  Firefox trims only by the decoder's 529 samples), and it is never cut again.
  The decoder is asked for the rate the file's header names (`sniffRate`), else 48 kHz. An
  `.aac` (ADTS) or `.mp3` names it in its first frame that another follows at its length, as a
  recorded stream starts inside a frame, whose bytes can read as a header by chance. An AAC's
  24 kHz and less, there and in an M4A's sample entry, may be the core of an
  HE-AAC that plays at twice the rate, so it opens at 48 kHz, which loses nothing; `info` gives
  both rates (`core_sample_rate`). An M4A above
  65,535 Hz has 0 in its sample entry and gives its track's timescale. Acceptance
  (`packages/audio-core/tests/misc.test.ts`): `an AAC file (ADTS) gives its own rate, never a
chance match further in`, `an M4A above 65,535 Hz gives the rate its track counts time in`.
- A WAV is read by audio-core's own reader in every browser and in the CLI: PCM (8 to 32
  bits), float and WAVE_FORMAT_EXTENSIBLE, in a RIFF, RF64 or BW64 file (the over-4-GB
  form recorders write; its 0xFFFFFFFF data size reads as the bytes there are). A recorder
  that never closed its file left the sizes of an empty one: the bytes there are are read
  too. Acceptance (`packages/audio-core/tests/wav.test.ts`): `a WAV whose recorder never
closed it opens with the sound that is there`.
- **Save** writes the opened file's own format when the editor encodes it, else the
  document becomes a WAV of the same name, unsaved, as the image editor does with
  formats it only opens; a note in the toolbar's line says so when it opens ("This
  browser cannot save M4A files; the sound will be saved as speech.wav."), cleared by the
  next command. It keeps the file's bit depth: 16 or 24 bits (more than 16
  saves as 24), read from the file's own header (FLAC STREAMINFO, the WAV `fmt `
  chunk), since the browser's decoder gives floats whatever the depth; WAV and FLAC are
  written at that depth. A `.opus` file saves back in place as `.opus` (Ogg Opus, its
  name kept), so only AAC is open-only in `apps/web/src/shell-registry.ts` and the Audio card's
  Saves list `.opus`.
- A codec the editor cannot write inside a container it does write (Ogg Vorbis, FLAC
  or Speex in Ogg; ALAC, FLAC or Opus in M4A; told from the Ogg identification header or
  the MP4 sample entry) is never rewritten in place silently: **Save** on such a file is
  Save As, the type list preselected on that container's format (Ogg Opus, M4A), and the
  written file comes with a notice (`EditorCapture.notices`), for example "Ogg Vorbis
  cannot be written; the file is saved as Ogg Opus". No browser encodes Vorbis and we
  add no library for it.
- **Save As**: WAV (16-bit or 24-bit PCM, own writer; ids `wav`
  and `wav24`), FLAC (16-bit or 24-bit, ids `flac` and `flac24`: the music editor's own encoder,
  `@gladoffice/music-core/flac`, fixed and LPC predictors and Rice coding, verified by
  decoding in the browser; each pair lists the opened file's depth first, so Save As
  preselects it; the chooser names both depths, "FLAC Audio, 16-bit (.flac)" and "FLAC
  Audio, 24-bit (.flac)", as it does for WAV: owner decision #39, 2026-11-14; test
  `Audio's 24-bit FLAC has its own label beside the 24-bit WAV`,
  `apps/web/tests/components/save-format-labels.test.ts`), MP3 (`mp3`: the rusty_mp3 WASM, Apache-2.0, loaded on Save
  As MP3; never an LGPL one; in the desktop app the same encoder natively, native-compute.md,
  MP3 encoding), M4A/AAC (`m4a`: the browser's WebCodecs `AudioEncoder`, else
  the bundled AAC-LC encoder, video.md 4 › The bundled AAC encoder, so it is listed wherever
  WebAssembly runs; our own small MP4 writer either way, its edit list hiding the encoder's
  priming) and OGG/Opus (`ogg`) where the browser encodes it (WebCodecs with the Ogg
  muxer; a format that cannot be encoded is not listed; the Opus encoder takes the
  `ogg` bitstream format where the browser has it and the plain `opus` one otherwise, as
  Chromium does; Save As offers OGG only when that same check of the encoder's own settings,
  `@gladoffice/audio-core/encoders/opus-config`, passes).
- **Bitrate** (owner decision #34, A-N6, 2026-11-14): Save As MP3 or Ogg Opus asks the
  bitrate in a small dialog over the editor, after the shell's type chooser ("Save as
  MP3", Bitrate, Save, Cancel), as the image editor asks its quality: the shell's chooser
  is shared by every editor and holds no per-type settings, so the editor asks its own
  (image-editor.md, Quality). MP3: 96, 128, 160, 192, 256 or 320 kbit/s; Ogg Opus: 64, 96,
  128, 160, 192 or 256 kbit/s. The first preselected is today's fixed rate, 192 for MP3
  and 160 for Opus; then the one chosen last in that format in the tab. Cancel writes
  nothing (an `AbortError`, as a cancelled save). A sound edit saved into the opened MP3
  itself, and `audio apply` into its MP3 source, take that file's own bitrate (`mp3Kbps`:
  the average from a Xing tag, without the tag's own frame, else its first frame's), snapped to the nearest
  rate of the file's own MPEG version (MPEG-1: 32 to 320 kbit/s; MPEG-2 and 2.5: 8 to 160),
  and keep its channels and sample rate (owner decision, 2026-12-18): a mono MP3 stays mono
  and a 22.05 kHz one stays at 22.05 kHz, at any of the nine MPEG-1, 2 and 2.5 rates (8,
  11.025, 12, 16, 22.05, 24, 32, 44.1 and 48 kHz). The encode takes the document's channel
  count and rate (`encodeAudio`'s `inPlace`), which are the file's (Document) unless an
  edit changed the channels; more than two are mixed down to stereo. Every other MP3 (Save
  As, a copy, an export, `audio render`, `convert`, Music's export) stays stereo at 32, 44.1
  or 48 kHz, other rates resampled to 48 kHz, so the bitrate Save As offers is always one
  the file's version has. Acceptance (`packages/audio-core/tests/misc.test.ts`): `an MP3's
bitrate is its first frame's, or its Xing average`; `packages/audio-core/tests/encode.test.ts`:
  `an MP3 written in place keeps a mono sound mono and any MPEG rate`;
  `apps/audio/tests/save-safety.test.ts`: `a sound edit saved into an MP3 keeps its bitrate`,
  `a sound edit saved into a mono 22.05 kHz MP3 stays mono at 22.05 kHz`;
  `packages/cli/tests/audio.test.ts`: `audio apply into a mono 22.05 kHz MP3 keeps it mono at
22.05 kHz`; Rust (tools/mp3-wasm): `keeps_mono_and_every_mpeg_rate`,
  `snaps_the_bitrate_to_the_versions_table`. Save in the tab's own MP3 or Opus format otherwise,
  a recovery copy, an AI's save or Save As (`EditorSaveOptions.agent`, agent-rpc.md › No
  editor dialog on an AI save) and the agent's export ask nothing and take that rate; a
  save given `settings.bitrate` (Batch convert, conversions.md 10.3) takes that rate when
  the format offers it, else that rate. Acceptance: `Save As MP3 takes the given bitrate`. The MP3 WASM takes
  the rate in `open_mp3` (0 is 192: tools/mp3-wasm/README.md) and the channel count with
  each piece of the sound (`push_mp3`; 1 is mono); the
  dialog is a lazy chunk. Acceptance: `Save As MP3 and Opus asks the bitrate, 192 and 160
kbit/s at first`; `packages/audio-core/tests/opus-config.test.ts`: `the Opus bitrate is
160 kbit/s unless Save As chose another`; Rust: `writes_the_asked_constant_bitrate`. MP3, M4A and OGG are `lossy`:
  the chooser says some sound quality is lost (shell.md, Save as type). The MP3, Opus and
  Ogg code is shared with the music editor in `@gladoffice/audio-core/encoders/*`. WAV, FLAC and MP3
  encode in a Worker. M4A and Ogg Opus mix down and resample (Opus always to 48 kHz, AAC
  from a rate other than 44.1 or 48 kHz) in the same encode Worker, the mix's channel
  buffers moved there and back in a transfer list, never copied; the browser's WebCodecs
  encoder then runs on the page. Where the browser has no AAC encoder, M4A is one job in
  the encode Worker: mix, resample, the bundled encoder (with progress; Cancel terminates
  the Worker) and the MP4 writer. Without a Worker (tests) all of it runs on the page.
  Where the browser's encoder takes the settings and then fails (Windows' fails its flush
  on the one frame of silence an empty document gives it), the bundled encoder writes the
  file on the page instead; a cancelled save is not retried. Acceptance
  (`apps/audio/tests/m4a-empty.test.ts`): `the bundled encoder writes the M4A when the
browser's encoder fails`, `a stopped save is not retried with the bundled encoder`.
  Acceptance (`apps/audio/tests/m4a-fallback.test.ts`): `Save As offers M4A with the bundled
AAC encoder where the browser has none`, `Save As M4A without the browser AAC encoder
encodes in the encode Worker with the bundled one`, `Save As M4A uses the browser AAC
encoder first`. Acceptance
  (`apps/audio/tests/encode-resample.test.ts`): `Save As Ogg Opus resamples in the encode
Worker and moves the channel buffers there`, `Save As M4A at a rate AAC does not take
resamples in the encode Worker`, `Cancel during the resample terminates the encode Worker`.
  MP3, M4A and Opus are stereo (an MP3 written back into itself keeps a mono sound mono:
  Bitrate): a surround sound (3 to 8 channels) is
  mixed down (audio-core `remap`): front left and right as they are, the centre and the
  surrounds at -3 dB, the LFE left out (ITU-R BS.775). Which channel is which speaker is what a
  WAV's channel mask or a FLAC's `WAVEFORMATEXTENSIBLE_CHANNEL_MASK` says (`speakers.ts`: 3.1 has
  as many channels as four corners); a file that says nothing, or names speakers above the
  listener, has the usual layout of its count. Playback, Import audio and Join use the same
  mix-down; WAV and FLAC keep every channel. Acceptance (`packages/audio-core/tests/sound-loss.test.ts`):
  `surround is mixed down by the speakers its file names, joined, played and saved`. A project's
  own sounds keep them, and so does what is rendered from it; tracks whose sounds name different
  speakers count as naming none: `a project keeps the speakers of its sounds, and tracks that
disagree have none`.
- **Save As in another format writes a copy** (owner decision, 2026-11-13; shell.md,
  Save as type): the tab keeps its sound, its undo history, its file, name and format, so
  an MP3 handed out never replaces the lossless master; the next Save writes the tab's own
  format. Acceptance: `Save As in another format leaves the editor's name and format for
the next Save`.
- **Several tracks save as a project** (2026-12-24): while more than one track holds sound,
  Save offers the project first and a sound file is written as a copy that leaves the tab
  unsaved (shell.md, Save as type). A sound file with one track saves in place as before; an
  empty track beside it loses nothing. Acceptance (`apps/audio/tests/project.test.ts`):
  `sound files are copies while more than one track holds sound`.
- **Muted tracks are left out of a sound file, and a save says so** (owner decision #26,
  A-N10, 2026-11-14; since 2026-12-02 only for the sound formats: a `.gladaudio` keeps every
  track): a saved WAV, FLAC, MP3, M4A or Ogg is the mix, so a muted track, and beside a
  soloed track every track not soloed, is not in it. Save and Save As in those formats then
  carry a notice
  (`EditorCapture.notices`, `mutedLeftOut`): "1 muted track was left out of the saved
  file." (an ICU plural). Empty tracks are not counted; a recovery copy says nothing.
  Acceptance: `a save says how many muted tracks were left out of the file`.
- A new document is empty stereo at 48 kHz, named "Untitled audio" (`untitled_audio`),
  and saves as WAV. An empty document saves in every format: Ogg Opus writes a valid
  file of zero length (its headers, one packet, the last granule at the pre-skip).

## Project file (`.gladaudio`, owner decisions 2026-12-02)

The editor's own file, [docs/format/gladaudio.md](../format/gladaudio.md): every track, clip,
label and sound of the document, the sounds kept as the bytes they were imported as. Alpha.

- **Open.** A `.gladaudio` (a file, or a folder with its `mimetype`, which the platform packs)
  opens with its tracks, clips, labels and project fields. Its reader
  (`@gladoffice/audio-core/project`) loads only when the opened bytes are a project (the
  stored `mimetype` at offset 30), never in the first open of a sound file. The sounds the
  clips play decode one at a time with the step "Decoding…" and Cancel, as a sound file
  does: WAV and FLAC with audio-core's readers, the rest with the browser's decoder. A
  refused project shows "X is empty or damaged." (the reader's detail in the error's
  `cause`); a newer major the
  shell's newer-file panel; a newer minor opens and is read-only until Save As: no edit is
  possible, from the toolbar, the keyboard or the agent (`AudioDoc.readOnly`; its ops are
  refused), a recovery copy is the file itself (`EditorContext.onSaveAsFirst`, and the
  shell's newer-minor strip through `onImportReport({ newer })`). What the reader found (a
  sound no clip plays, a file that is not part of the project, a sound of another length, a
  newer minor's sound this version cannot play) shows in the status line once the project is
  open, one sentence a kind with its count. A project larger than 32 MiB shows "Decoding…"
  and Cancel while its sounds are checked against their names.
- **Save and Save As.** Save on a project writes the project (`.gladaudio`, in its own form,
  file or folder). Save As lists "GladOffice Audio Project (.gladaudio)" and, where folders
  are written, "GladOffice Audio Project Folder (.gladaudio)" (`gladaudio`,
  `gladaudio_folder`, marked `SaveFormat.project`) after the sound formats, for a sound file
  too. **Save As a project switches the tab to it** (owner decision, 2026-12-02): from an
  opened sound file too, the written project becomes the tab's document (its name, its
  format; the next Save writes the project), without reopening. This is the one exception to
  "Media keep their document" (shell.md, Save as type), which still holds for the flat and
  lossy formats: Save As WAV, FLAC, MP3, M4A or Ogg writes a copy. A project save keeps every
  track and label, so it carries no muted-tracks or labels notice. It keeps the text tags of an opened
  sound file too (track number, genre…), and names those that are no text, such as a cover
  (gladaudio.md, The project's other tags). An MP3's genre given by its ID3 number, `(17)` or
  `17`, is kept by its name, Rock; a number without a name is named as left out. Save As a
  sound format from a project writes the mix, a copy: the tab stays the project, as Save As in
  another format always does (Formats). The sounds the clips play are written as they came:
  an imported file's own bytes (`keepSourceMedia`, noted where Import, Join, a recording or
  the opening decodes a file), and an effect's result as a 24-bit FLAC (a float WAV past ±1),
  encoded at its first save and kept.
- **Tags.** The project's `meta` (the common metadata of docs/format/README.md, plus album and
  date; docs/format/gladaudio.md, The project's tags) is written into a rendered WAV
  (`LIST INFO`), FLAC (Vorbis comment), Ogg Opus (`OpusTags`) and MP3 (ID3v2.4) by
  `@gladoffice/audio-core/tags`; M4A gets none. This version keeps `meta` and has no dialog
  for it; the in-app AI, a live tab, the CLI and MCP set it with the catalogue's
  `setDocumentInfo` (AI, below). A sound file saved or rendered from a document with tags
  carries them too, and a sound file opens with its own tags as `meta`
  (`@gladoffice/audio-core/tags-file`, loaded when a sound file opens: one shared reader,
  `soundInfo`, for the editor, the CLI and MCP). The reader is strict (gladaudio.md, The
  project's tags): tags it cannot read with certainty (damaged, ambiguous, a WAV outside the
  allowed layout, or a kind this version does not read) are never shown as none. **One rule
  for Info in a sound file**, in the editor, its agent, a live tab, the CLI and MCP: Info is
  edited only in a WAV or a FLAC whose tags read with certainty. For any other file
  `audio_read` and `audio read` give `infoLocked` with the reason (an Ogg's, MP3's or M4A's
  tags "shown as read, not checked") and `setDocumentInfo` is refused with it (every other
  edit works; the Audio editor has no Info dialog of its own). The save rule (gladaudio.md,
  One save rule) goes by **op kind**: a plain Save (no format chosen; an AI's save and a
  recovery copy too) with no sound-changing op since the file was opened or saved
  (`doc.soundEdited`; only `setDocumentInfo`, `select` and `copy` leave it, and a change the
  file does not hold: a track's name or colour, and labels in any file but a WAV or a FLAC; Acceptance
  `packages/audio-core/tests/labels.test.ts`: `a label or a track name alone is no sound
edit for a file that holds no labels`; `apps/audio/tests/save-safety.test.ts`: `a label or a
track name alone keeps an MP3 as it is`), no Info change
  and the file's actual encoding (sniffed from its bytes) writes the file's own bytes. **Info
  is written only with the whole file** (owner decision, 2026-12-07): tags are never
  rewritten in an existing file; an Info change of a WAV or a FLAC encodes it again with its
  own encoding's writer (lossless), and any other file's Info change is refused, never
  encoded (`planSave`; the editor says `infoNotWritten`). Any sound op, a no-op too, encodes, and only with the **exact writer** of
  the file's encoding, sniffed from its bytes whatever its name says (`ENCODINGS`: 16 and
  24-bit PCM and 32-bit float WAV, 16 and 24-bit FLAC, MP3 by its layer bits, AAC in M4A by
  its `esds` objectTypeIndication 0x40, Ogg Opus); an encoding with no writer (an 8-bit, 32-bit
  integer or 64-bit float WAV, a FLAC of another depth, ALAC, MP2, Ogg Vorbis) makes Save a
  Save As in the editor and is refused by the CLI, never narrowed under its name. Save As and
  an export write the chosen format's own encoding: a copy of the file's bytes when that is
  the file's encoding, no bitrate was chosen and nothing changed, else an encode (a 24-bit WAV
  of a float WAV is 24-bit PCM). Every writer (save, Save As, exports, each part of
  Export label ranges, whose refusal the toolbar shows) goes through `writeSoundInfo`, whose
  fields are **filtered once before writing** (`fitFields`): into another file the fields
  its format cannot hold exactly (`SOUND_INFO_FIELDS`, gladaudio.md; the authors by
  `heldAuthors`; a value the tag reader would read back otherwise, such as a keyword with the
  list separator) are left out and named in the toolbar (`infoDropped`) and returned to a
  live save or export as `infoDropped`, never refusing it; the writers only get what fits.
  After a save the document's saved Info is what the file holds, so a field it left out is
  named again by the next save or export, field by field and author by author, each held
  credit answering one asked (`unheld`: a licence the file holds is not named for its
  licence text; a credit asked twice and held once is named). Tags read but not editable stay
  the Info, carried into every save and export, locked for editing only. An Info edit in the
  editor is also refused at once when a save into the opened file could not take all of it
  (`infoFault`: its encoding has no writer here, or a field does not fit).
  Acceptance: `packages/audio-core/tests/tags-file.test.ts`: `readSoundTags reads back what
each format was tagged with, roles from the tags`, `readSoundTags reads ID3v2.3 UTF-16
frames, its date and time frames as one date, and leaves out what a field cannot hold`,
  `readSoundTags reads the year of an ID3v2.4 tag stored as TYER, and TDRC before it`,
  `readSoundTags reports tags it cannot read with certainty as unreadable, never as none`,
  `readSoundTags assembles an Ogg's comment packet across pages, and a cut one is unreadable`,
  `infoFault refuses an Info edit a save into the file cannot take: a field the format has no
tag for, or an encoding without a writer`, `readSoundTags reports more
ambiguous tags as unreadable (review r6)`, `readSoundTags reads an ID3v2.3 comment whose
empty description is UTF-16 with a BOM`, `neither reading nor tagging changes a Node Buffer
the caller holds`, `a WAV is read only in a layout this version knows; an id3 or bext chunk
locks its Info`, `a FLAC is read only when every comment is UTF-8`, `a FLAC with a cue sheet,
application or picture block keeps its Info editable: every encode carries them`, `an Info
edit of a FLAC with cover art keeps its picture blocks byte for byte`, `a sound edit saved into
a FLAC keeps its cue sheet and application blocks byte for byte, in order`, `writeSoundInfo leaves out and
names what the format cannot hold, and writes the whole Info it holds`, `a tagged FLAC export is
copied once: encodeAudio writes the bare stream, writeSoundInfo the comments and PADDING`, `only a WAV's and a FLAC's tags are read with certainty: any other file's are shown
as read and locked`; `packages/audio-core/tests/encode.test.ts`: `encodeAudio writes the
same WAV, FLAC and MP3 bytes as before`;
  `packages/audio-core/tests/ops-meta.test.ts`: `a sound whose Info is locked refuses
setDocumentInfo and says why, and takes every other edit`, `setDocumentInfo is refused whole
when the sound file cannot take all of it`, `a sound's own fields are limited in UTF-16
units, as the reader cuts them`; `apps/audio/tests/labels.test.ts`: `a sound file opens with
its own tags, and each exported label range carries them`; `packages/audio-core/tests/labels.test.ts`:
  `a sound edit is decided by op kind: only the Info, select and copy leave the sound as
opened`; `packages/audio-core/tests/tags-file.test.ts`: `review r9: tags read stay the
Info, carried into a file written from it`, `review r9: one author mapping, ordered
and structured, for the writer and the reader`, `review r9: a faithful encode and one save
route, by the sniffed encoding and op kind`, `review r10: fields never throw into another file; a
FLAC keeps its own author order`, `review r10: one closed encoding table, sniffed from the bytes,
with exact extensions`, `review r11: an Info-only save encodes a WAV or FLAC again with its
own writer; any other file refuses, never encodes`, `review r11: a sound-edit save only with
the exact writer of the codec: no ALAC as AAC, no 64-bit float, no MP2 as MP3`, `review r11:
fields are filtered once before writing`, `review r12: an MP4 is AAC only by its esds
object type: MP3 in MP4 has no writer`, `review r13: a write into the source keeps its
encoding: no MP4 encoded in place, no --bits into it`, `review r13: what a file does not hold
is named field by field and author by author`, `review r14: a credit asked twice is held once,
so the second is named again`, `review r16: a sound edit is
encoded in place only when the file's tags were read: unreadable ones are never dropped`;
  `packages/cli/tests/open-files.test.ts`: `review r16: render --labels checks every part, an open
one too, before writing the first`;
  `apps/audio/tests/editor.test.ts`: `review r13: an M4A after a sound edit is Save As in any
browser, never encoded in place`;
  `apps/audio/tests/agent.test.ts`: `review r17: an MP3 whose tags cannot be read is Save As
after a gain edit, the file left as it was`;
  `apps/audio/tests/project.test.ts`: `Export label ranges reads every part back and names the
Info a WAV cannot hold`, `a project with a source saves as a WAV without it, and the save names
it`;
  `apps/audio/tests/agent.test.ts`: `a sound file whose tags cannot be read opens with them
marked unreadable, and the agent cannot edit its Info`, `saving a sound file whose only
change is its Info encodes it again, every float sample kept`, `Save As and an export encode
and name what the format cannot hold`, `a sound op encodes, faithfully: Save after a neutral track edit keeps
every float sample`, `a save writes the encoding its format names, sniffed from the bytes,
never a WAV in a .flac`, `review r10: a plain Save writes the encoding the bytes are, whatever
the name says, float unclipped`, `review r11: a 64-bit float WAV after a neutral edit is Save
As, never narrowed under its name`, `review r11: an Info edit of an 8-bit WAV is refused at
once: no writer here saves it`, `review r11: after a save the Info saved is what the file
holds, so the next export and Save name the dropped field again`, `review r10: a new tab has no source
to protect: Save and the recovery copy name what a WAV cannot hold`, `a save writes the
whole Info of the document, not only what changed since the open`, `a FLAC with cover art
keeps its picture blocks through a sound edit, Save and Save As FLAC`;
  `packages/cli/tests/audio-meta.test.ts`: `a sound file opens with its own tags, so a second
Info edit keeps the first`, `an Info-only apply encodes a float WAV again in float, every
sample kept`, `an Info-only apply encodes a FLAC again, every sample as it was`, `a sound
file whose tags cannot be read refuses an Info edit and stays as it was`, `a sound edit saved
into a FLAC keeps its picture blocks, and its Info stays editable`, `a sound edit saved into a
FLAC keeps its cue sheet and application blocks`, `audio render from a FLAC
carries its picture blocks into a FLAC`,
  `an apply into the source writes all the Info or nothing; another file leaves out what its
format cannot hold and names it`, `an Info-only apply to a same-format --out encodes the copy
and leaves the source as it was`, `an Info edit into a µ-law WAV is refused as unsupported
before its sound is decoded`, `review r9: a write into the source takes every
field asked, checked before writing, whatever the options and however the path is spelt`,
  `review r10: every audio write goes through one destination: a render over its source, a file
symlink, a 64-bit float WAV refused`, `review r11: an Info-only write of an 8-bit WAV is
refused, never another encoding; one canonical destination for every render`, `review r12: the
source is known by file identity: a hard link, a folder project inside, a project through its
symlink`, `review r13: a write into the source is of its own kind only: a project save or the
sound in its own encoding`, `review r13: an output outside the allowed roots is refused before
anything there is looked at`, `review r14: an existing destination must be of the kind
written: never a sound over a project, through any name or link`, `review r15: a folder where a
file is written, or a file where a folder is, is refused before anything is written`, `review r16:
a project folder is written only over a project or an empty folder, and nothing inside a project
folder is written`;
  `packages/cli/tests/music.test.ts`: `review r11: music render never writes over its own score,
however the path is spelt`. **One CLI destination** (`resolveSoundOutput`): every audio and
  music write (apply, render, each `render --labels` part, music render) checks the allowed
  roots on the path as given first (its folder made real, its last name not followed), makes
  it canonical once (a link to nothing is refused), runs the allowed-roots check again and the
  source check on that path, replaces an existing GladOffice project only with a project,
  refuses a folder where a file is written (or a file where a project folder is), a project
  folder over a non-empty folder of other files, and any path inside a project's folder, runs
  every check of every `--labels` part before the first is written, and writes exactly there.
  An in-place encode of a file whose tags could not be read is refused (`planSave`). Into the source (or inside a folder project) only its own kind is written: a project
  saved as a project (without `--bits`), a sound file's own bytes or its sound in its own encoding; `--bits`,
  another format, a mix over a project or its members, and every render or label part are
  refused (gladaudio.md, One save rule).
- **Import audio and Join** take a `.gladaudio` as its mix (one render source): the mix of
  its tracks at the document's rate and channels.
- **Recovery** copies of a project tab are projects. A sound file's tab of one plain track writes
  its recovery copies as WAV, whatever format the tab saves as (owner decision, 2026-12-17): the file's own
  depth (16-bit, 24-bit, or 32-bit float for a float WAV), named `<name>.wav`, with its labels
  as cue points. A WAV is quick and lossless: an MP3, FLAC or Opus encode of a long sound
  outlasted the shell's capture timeout, and a restore would lose a generation. A restored
  tab's Save writes its own file's format (shell.md, Restore). A recovery copy's encode is
  cancelled when the next capture starts or a save stops it (`stopRecoveryCopy`), so encodes
  never pile up. Acceptance (`apps/audio/tests/save-safety.test.ts`): `a recovery copy of an
MP3 tab is a WAV of the sound, named .wav`, `a new recovery capture cancels the encode of the
last one`.
  **More than one plain track** (decision 2026-12-24): a WAV holds only the mix, so a sound file's tab that is
  more than one plain track (a second track; a mute, solo, volume, pan, ducking or colour; a
  gap before or between its clips, or a clip faded or with its own volume; clips that adjoin, as a cut leaves them, are plain) writes its copy as a project,
  `<name>.gladaudio`, marked `asNew` (shell.md, Restore): a restored WAV had one track, and was silent when
  the only track with sound was muted. Its sounds are the files a save writes, FLACs where a sound
  has none yet: they and the ZIP are made in the encode Worker, as for every save of a project (ten
  minutes of stereo held the page for seconds), and a sound's file is kept for the next copy. One plain track stays a WAV, without the track's name.
  A Save or a newer copy stops the Worker. Where a project cannot be
  made (over the 2 GiB or eight channels a reader takes, a failing Worker) or storage has no
  room for it (`EditorSaveOptions.small`), the copy is the WAV of the mix, marked `saveAsFirst`.
  Acceptance (`apps/audio/tests/save-safety.test.ts`): `a recovery copy of a sound tab with
tracks or a mixer setting is a project`, `a project that cannot be made leaves the mix as the
recovery copy`; (`recovery-tags.test.ts`): `keeps the tags and the cover through one cut, whose
two clips adjoin`; (`encode-resample.test.ts`): `a project's sounds and ZIP are made in the encode Worker, a sound once, and the document keeps its samples`, `a stopped
recovery copy of a project terminates the encode Worker`.
  **A restored tab never writes less over the file than it had.** A WAV cannot hold an ID3
  frame, a Vorbis comment or a FLAC's cover, so the copy of an MP3, FLAC or Opus also keeps the
  start of that file, up to its sound, the document's Info, and whether an edit moved the sound in
  time, so that a FLAC's cue sheet is left out as before the crash, in one private chunk (`gSrc`,
  `@gladoffice/audio-core/recovery-source`), and is marked `keepsTags`. The restored editor
  takes the chunk out, shows that Info, and every encode carries those tags as an encode of the
  file itself does (One save rule), whatever has happened to the file on disk since. Its
  Save is a plain one, though the shell names the format (`ownFormat`; shell.md, Restore): it asks
  no bitrate, and an MP3 keeps its own bitrate, channels and sample rate (Bitrate); Save As
  preselects that bitrate. In a tab that was not restored, a Save after a recovery copy was
  taken is the same as before it, a Save As for a coding with no writer here included. Where a Save of the file itself would be a Save As (a coding
  with no writer here, tags that do not read, a name of another format), the copy is marked
  `saveAsFirst`. A WAV copy of another format's file with no `keepsTags`, as earlier versions
  wrote them, makes the restored tab's first Save a Save As too (shell.md, Restore).
  Acceptance (`packages/audio-core/tests/recovery-source.test.ts`): `keeps every tag of an %s,
and is still a WAV of the sound`; (`apps/audio/tests/recovery-tags.test.ts`): `saves an MP3
with the tags, the cover and the track number it had`, `saves a mono 22.05 kHz MP3 as one, at its
own bitrate, and asks nothing`, `a plain Save after a recovery copy was taken is the same as
before it`, `saves a FLAC with its picture and
comments, also from the copy of a copy`, `leaves out and names the cue sheet of a FLAC whose
sound was moved before the crash, at the same length`, `asks where first when a Save of the file itself
would: tags or a coding not written here`.
- **CLI and MCP**: `audio read`, `apply`, `check`, `render`, `pack` and `unpack` (CLI and
  MCP, below; gladaudio.md, Interop). Acceptance: `packages/cli/tests/audio.test.ts`:
  `audio_unpack and audio_pack give the same project bytes back`.

Acceptance: `apps/audio/tests/project.test.ts`: `a .gladaudio opens with its tracks and
labels and saves them back`, `Save As a sound file from a project writes the mix and the tab
stays the project`, `a newer-minor project is read-only until Save As`, `Save As .gladaudio
from an opened sound file makes the project the document`, `Import audio takes a project as
its mix`; `apps/web/tests/workspace-save-as.test.ts`: `an Audio Save As in its own project
format takes the written project as the tab’s own without reopening`; E2E
(`e2e/web/audio-project.spec.ts`): `a two-track project with a label saves as .gladaudio and
opens again the same` (the tab is then the project, and Save writes it).

## Document

Tracks, each a list of clips (a slice of decoded samples at a position, with an optional
gain and fades in and out, each with a curve; the editor's own Gain and Fade effects write
new samples). One track for an opened sound file. The mix is the sum of
the tracks with each track's volume, pan (the Balance law), mute and solo. Edits are undoable operations that keep sample buffers by
reference (an undo step stores ranges, never copies of a whole long file where a slice
suffices). Sample rate and channel count are the first file's; other files are resampled
on import (Import, Join, a recording) in the encode Worker, as Save's mix-down and
resample, so a long file's sinc filter never holds the page and Cancel stays clickable
(`apps/audio/tests/r3-channels.test.ts`: `an imported file is fitted to the project in the
encode Worker`).

## Editor

- The File row (File menu: Open, Save, Save As; Quick access: Save, Undo, Redo; Save is
  enabled while the tab says it has unsaved changes, so from the first edit until a save,
  also after undoing back to the saved sound), and in the same row right after Quick
  access (with its divider) the toolbar (owner, 2026-11-17): one row, the SVG family's
  menus and 28 px icon toolbar buttons (shell.md, Editor families). In order:
  1. **Sound effects**, the shared library button (Sound effects, below).
  2. The menus **Edit** (Cut, Copy, Paste, Delete with their shortcuts; then Trim, Split,
     Join, Silence; then **Insert speech…**, offline text to speech, [tts.md](tts.md), 8, and **Transcribe speech…**, the words as labels, [stt.md](stt.md), 10) and
     **Effects** (the effects, each opening its dialog). Trim, Join and Silence have no
     obvious icon, so they live only in Edit; Effects is a list.
  3. Icon buttons for the clipboard and the cut: Cut, Copy, Paste, Delete, Split
     (scissors, copy, clipboard, bin, split square).
  4. **Record** (a circle; pressed while recording, its name then "Stop recording"), with
     the microphone meter beside it while it records.
  5. **Add track** (a list with a plus) and **Import audio** (import).
  6. **Zoom out**, **Zoom in**, **Zoom to fit** (magnifiers, expand).

  Each icon button has its name as its accessible name and tooltip, with its shortcut
  where it has one ("Cut (Ctrl+X)"); groups are parted by the shared divider. Every
  command keeps its enabled state: the range commands need a selection, Paste a
  clipboard, Split a point inside a clip, and nothing but Add track, Record and the
  zooms runs while a command works (the Effects rows are disabled then). After the
  toolbar, the status ("Working…", "Applying Gain…" with its Cancel) and a command's
  message, cut short with an ellipsis when the row is full. On a narrow window the
  trailing groups fold into the **More** (…) menu at the toolbar's end
  (`ToolbarOverflow`), which lists their commands as rows, in order and parted by
  dividers (the menus group, last to fold, lists Edit's and Effects' rows); the row
  never wraps. Under it the **transport** is a row of its own, full width, directly above
  the tracks (owner decision, 2026-12-03); it never folds into More. From the left: Play
  (Pause while playing), Stop and Loop the selection, in the shared toolbar look of
  Music's transport (`gladoffice-tool-button`: no border at rest, `--hover` on hover, the
  kind colour on its 14 % fill when pressed); then the time as "position / length",
  "0:01.250 / 0:08.600"; at the row's end, only while there is a selection, the selection
  (Where am I). The row stays one line at every width: the selection is cut short with an
  ellipsis; below 400 px of row " / length" gives way (a container query) and the position
  stays; the buttons (44 px on touch) never hide. The time reads left to right in every
  language (`dir="ltr"`, as Music's clock), and so do the ruler and the scroll bar under the
  tracks (`the audio tracks scroll through their time in the Arabic interface`,
  `e2e/web/rtl-time.spec.ts`). Then the tracks with their waveforms
  (peaks drawn on a canvas, zoom and scroll, a time ruler). A file opens with the whole
  sound fitting the width; an empty document shows ten seconds; Zoom out stops there. Times read "1:05.250", and "1:00:00.000" from an
  hour on; the ruler writes "0:00.5", "0:02", "1:00:00".

- **Where am I** (owner decision #16, A-N1, A-N3, A-N8, 2026-11-14). An empty track
  shows one line in its waveform area: "Open a sound file, import one into a track, or
  record." (`emptyTrack`; it takes no clicks, the track still selects), centred, with no
  zero line through it: a track without clips draws no waveform, while a track with clips
  keeps its zero line, also over its silent stretches (owner, 2026-11-17). The transport
  shows the position and the sound's length as "0:01.250 / 0:08.600"; the position's
  tooltip and accessible name are "Position" (`time`), the length's "Length 0:08.600"
  (`totalLength`). With a selection the row's end shows its start, end and length,
  "Selection 0:02.000 – 0:04.000 (2.000 s)" (`selectionRange`), which is also what a
  screen reader reads, with "Selection start 0:02.000, end 0:04.000, length 2.000 s"
  (`selectionTip`) as its tooltip; without a selection nothing shows there (owner
  decision, 2026-12-03). The length is the end less the start as they show, both rounded
  to the millisecond, in the UI language's number format ("2,000 s" in German; `seconds`).
  Acceptance also: `the selection length takes the UI language number format`. With a selection and Loop off, Play plays
  the selection and stops at its end (from the playhead when it is inside the selection,
  else from its start); with Loop on it goes round it as before; with only the cursor it
  plays to the end. Acceptance: `an empty track says how sound comes in`, `an empty track
draws no zero line under its hint`, `the transport row sits above the tracks with
position / length and the selection's range`, `the transport row stays one line: the
selection cuts short, the buttons and time never`, `with a selection Play stops at its end`.
  When no sound output opens within 5 s (music/editor.md, Transport), Play pauses where it
  began and the toolbar's line says to connect speakers or headphones, until the next Play; the
  Sound effects menu's previews say it too, and never stop the document. Only the newest sound
  asked for says it. Acceptance (`apps/audio/tests/sound-output.test.ts`): `Play without a sound
output stops after 5 s and says so, until the next Play`, `a preview's missing output leaves a Play
that came after it alone, and says nothing`, `a Play asks the sound output to open once, in the
press when it mixes first`.
- **Selection**: drag on a track to select a time range; click to place the cursor (while
  playing, playing goes on from there); Shift extends; Ctrl/⌘A selects all. Loop turned
  on or off while playing is heard at once.
- **Edit**: Cut, Copy, Paste, Delete, Trim (keep only the selection), Split at the
  cursor, Join (import a file after the end), Silence (replace the selection). Paste is
  enabled as soon as something is cut or copied; Split only with the cursor inside the
  sound. A thin line in the waveform marks where clips meet (after Split, Cut or Paste).
  Paste goes to the cursor, also past the end of the track's sound or on an empty track, with
  silence before it (`packages/audio-core/tests/ops-each.test.ts`: `paste at a cursor past the
end of the track keeps the cursor, with silence before it`).
  The pasted range includes any gap at its end, even on an empty track
  (`packages/audio-core/tests/edit.test.ts`: `paste keeps trailing silence at the track end`).
- **Effects** on the selection or everything, each one undo step, each with a preview:
  Gain, Normalize, Fade in, Fade out, Crossfade (at the cursor, below), Loudness match (to a target in LUFS, ITU-R BS.1770
  gating), Noise reduction (spectral subtraction from a noise profile taken from a
  selection), Remove silence (threshold and minimum length), Tempo without pitch (WSOLA),
  Pitch (tempo change then resampling), EQ (low shelf, three peaks, high shelf:
  biquads), Reverse. Tempo's search compares every channel with itself, so channels that
  cancel each other in a sum keep their level (`packages/audio-core/tests/effects.test.ts`: `tempo keeps the level
of channels that cancel each other`).
  The Effects menu takes the keyboard when it opens (the first effect focused, Up and Down
  go round, Home and End, Escape closes it and gives the focus back to Effects). Focus
  moving to another control outside closes it; focus moving to nothing or to the editor around
  the menu does not, since Safari focuses no button on a press but the nearest ancestor that
  takes the focus, and the press on an item would close the menu before its click lands
  (shell.md, Language menu); a press outside closes it. Acceptance:
  `an item pressed with the focus moving to nothing or to the editor around it still runs`
  (editor.test.ts) and, on macOS WebKit, `the Limiter from the Effects menu applies and
undoes` and `Audio: an effect dialog takes the dialog frame`. An
  effect's dialog says "Applies to the selection, or to the whole track when nothing is
  selected", takes the focus (its first field, else Apply), keeps Tab inside, applies on
  Enter in a field and cancels on Escape, giving the focus back to Effects; the editor's
  keys do not act behind it, and a message in the toolbar goes when it opens. A value
  outside its field's range is brought to the nearest end, an empty field takes its
  default; an effect that still fails keeps the dialog open with its settings and says
  why there. A dialog closed while its Preview is still being made plays nothing (`Cancel
before a Preview is ready leaves it silent`).
- **Noise reduction in two steps** (owner decision #25, A-N5, 2026-11-14). Its dialog is
  modeless: it floats at the top right of the tracks with no backdrop, so the selection
  can be changed on the waveform, and the editor's keys work, while it is open. It reads
  "1. Select a stretch of noise alone, then take its profile." with **Take the noise
  profile from the selection** (enabled with a selection) and "Noise profile taken." once
  taken, then "2. Select the part to clean, or nothing for the whole track, then apply."
  with Reduction, Preview and Apply (enabled once there is a profile). This replaces the
  nine actions of the modal dialog (profile, Cancel, select, open again, Apply). Tab is
  not kept inside a modeless dialog; Escape in it cancels as before. Acceptance: `noise
reduction is two numbered steps in a dialog that leaves the waveform free`.
- **Crossfade** (owner decision #28, proposal 5, 2026-11-14): Effects › Crossfade, a
  modeless dialog like noise reduction's: "Place the cursor where two parts meet: the sound
  before it fades into the sound after it, and the track gets shorter by the length.",
  Length (s) (0.01 to 10, default 0.5), Preview (the crossfade with two seconds on each
  side) and Apply, enabled while the cursor alone is inside the sound. Apply runs the
  catalogue's `crossfade` op at the cursor: the `length` before the cursor fades out while
  the `length` after it fades in on top of it (equal power: cosine and sine over a quarter
  turn), the result takes both their places, and the overlap is selected; one undo step.
  The agent and the CLI have the same op. Acceptance: `Crossfade blends the parts at the
cursor in one undo step`; `packages/audio-core/tests/ops.test.ts`: `crossfade overlaps
the sound on both sides of the point and shortens the track`.
- **Record** from the microphone into a new track at the cursor (asks the browser for
  the microphone only on Record; a level meter while recording, and the time shows how
  long it has recorded). The track is "Recording n", the first free number; in a
  document of one empty track (a new one) the recording takes that track's place, in the
  same undo step. The browser's voice processing is off (echo cancellation, noise
  suppression, automatic gain), as the take may be an instrument: it takes a held note for
  noise and turns it down by about 19 dB within 4 seconds, for good. The transport is
  stopped while recording, so there is no echo to cancel; noise and level are the effects'
  to change afterwards. The take has the channels the device gives. (The other microphones
  differ by purpose: a video's voice-over keeps the processing, video.md, 3. Audio rows;
  Record melody only the echo cancellation, music/hum.md; Screen Recording opens no
  microphone.) Stop recording, or the transport's Stop, ends it. A microphone the
  browser blocked (`NotAllowedError`) says so and where to allow it; any other failure
  says the microphone is not available. A message in the toolbar is about the last
  command: the next click on a button clears it. A microphone the browser grants after the
  editor closed is released at once and never records (`a microphone granted after the tab
closed is released at once and never records`). A second Record while the browser still
  asks does nothing: one request, one recorder (`a second Record while the microphone is
asked for asks nothing more, and the close stops the one recorder`). From Record until the
  take is a track the tab is busy (`EditorContext.onBusy`, "Recording…"), so closing the tab
  asks first (shell.md, Long actions). A microphone that disappears (a headset disconnects)
  ends the recording at once, as Stop does, with the take in the document (`a microphone that
disappears ends the recording and keeps the take`). A recorder that cannot start after the
  microphone was given releases it (`a recording that cannot start releases the microphone`). A take that does not decode is offered as
  a download of its own bytes (`EditorContext.exportFile`, "Recording 1.webm", the extension by the
  recorder's type), with
  the decoder's message: a take is never lost to its decoding (area review, 2026-12-17). So is
  a take the document cannot take, as a read-only project of a newer minor or one too long for
  memory, with its message, and Record works again
  (`a take recorded in a read-only project is offered as a file`, project.test.ts; `a take that
cannot be added is offered as a download, and Record works again`). When the download is
  dismissed, by the user or by another save prompt that takes its place, or cannot be written,
  the editor says that the recording was not kept, and why (`says that a take is not kept when
its download is dismissed`, `… fails`). Until it
  is a track, saved or said to be lost the tab stays busy and Record waits.
  Acceptance (`apps/audio/tests/save-safety.test.ts`): `the tab is busy while recording`, `a
take that does not decode is offered as a download`.
- **Tracks**: Add track, Import audio into a track, remove, volume, mute, solo, and
  **Ducking** (a track lowers the others while it sounds: amount, attack and release).
- **Sound effects** (owner decisions, 2026-11-17): the **Sound effects** library button
  right after Quick access (shell.md, Editor families › Library button: a speaker icon, the
  label hidden at 760 px and narrower, the tooltip and name "Sound effects") opens a small popover (titled Sound effects, below the
  button; Escape or a click outside closes it, the focus back on the button) with the common
  built-in sounds and **Sound library…** (sound-effects.md, Menus). Import audio stays as it was: one
  click opens the file chooser. Each sound is a row: a play
  button ("Play Applause") that previews it once through its own player (the transport
  and the playhead stay where they are), then the sound's name and its length ("0.6s",
  the UI language's unit format). The names are the sounds' own (`soundLabelsIn`,
  sound-effects.md, Names), never copied into the Audio dictionaries, sorted in the UI language. Choosing a sound
  runs the `insertSound` op (AI, below): the sound is rendered at the document's sample
  rate and goes in as an ordinary clip at the playhead (the cursor when stopped) on the
  selected track, what follows moving later, as Paste does; with no track, a new track
  named after the sound. One undo step; the inserted clip is selected and from then on is
  sound like any other (cut, gain, fades…). The popover's code and the sound names load
  when it first opens; the synthesizer (`@gladoffice/music-core/sfx`) when a sound is
  first previewed or inserted. **From Home** (owner, 2026-11-17): Home's Audio card counts
  the built-in sounds (over 1,000: the number of ids) and links to
  (since 2026-11-18: the sound library at `#/sound-lib`, libraries.md 4; the popover
  links to it) `#/new/audio?sounds`, a new Audio tab whose Sound effects popover is already open (the
  shell's tab template `sounds`; shell.md, Library count buttons and New links); a sound
  chosen there goes into that new tab's first track as above, Escape closes the popover and
  leaves the empty tab. Acceptance (`apps/audio/tests/editor.test.ts`): `a new Audio tab
with the sound effects template opens with the Sound effects list`; `Sound
effects lists the built-in sounds with their lengths; Import audio still opens the file
chooser`, `a sound
effect goes in at the cursor as one undo step and is selected`, `the sound names come
from the artboard dictionary in the UI language`, `a preview plays the sound without
moving the playhead`; E2E (`e2e/web/audio.spec.ts`): `a built-in sound effect goes in
as a clip and undo takes it out`.
- **View** (owner decision #25, A-N7, A-N9 part, 2026-11-14): a document of one track
  gives it the free height of the editor, its waveform drawn at that height (several
  tracks keep 96 px each and scroll); a click on the time ruler places the cursor there
  (playing goes on from it), the ruler's cursor a pointer; **Zoom to fit** beside Zoom in
  shows the whole sound in the width from its start. Acceptance: `a single track fills the
height; a click on the ruler seeks; Zoom to fit shows it all`.
- Keys: Space plays and pauses (on a focused button Space presses that button; Play and
  Pause are one button that keeps the focus); Left and Right move the cursor by ten
  pixels of the view, Home and End to the track's start and end; with Shift each of them
  extends the selection from its moving end; Escape leaves only the cursor, at the
  selection's start; the usual cut, copy, paste, undo and redo. The view follows the
  cursor, and after an undo the selection is kept within the track's sound. A command that disables or removes the button it ran from (Cut with the
  selection gone, Remove track, an effect's Apply) puts the focus back on the editor, so
  its keys keep working.
- Names: the editor is named after its file, the transport is a toolbar "Playback", the
  ruler and the waveforms are images with their names ("Time ruler", "Waveform of …");
  the horizontal scrollbar is not a tab stop (the keys scroll the view).
- Sizes: buttons and track icons at least 28 px (the volume slider gives way, not the
  icons), number fields 24 px high in the track headers; the effect and bitrate dialogs
  take the shared form controls (28 px; shell.md, UI consistency); on touch (`pointer: coarse`) every button, icon, menu
  entry and number field 44 px. Under 600 px wide a track's header sits above its
  waveform, which takes the whole width.
- Playing reports `EditorContext.onPlaying` so the tab shows its speaker.
- Long work (an effect's preview, the mix before Play, an agent's batch) shows
  "Working…" in the toolbar and waits for that frame to paint before it starts (shell.md,
  Long actions). The mix is made in slices (quality.md, Long tasks
  yield; `a long mix is made in steps, its ducking going on over them sample for sample`), so
  half an hour of cut sound leaves the page free; so is the player's copy of a sound over about
  100 s (`a long sound is copied to the player in steps`); and an edit made meanwhile is heard: it is
  mixed again (`an edit in the middle of the mix is heard`). It is made again only after an edit; a single track at volume 1 with
  one clip from the start plays its own samples, with no mix. A Stop while the mix is made
  wins (`a Stop in the middle of the mix wins: nothing plays`), and so does Play pressed again
  (`Play again before the sound starts takes the Play back`). A change while playing goes on from
  the same place (`two changes while playing go on from where the sound was, not from its start`,
  `a seek in the middle of a new mix plays that mix from there`), and a sound the player already
  holds starts at once (`a long sound already in the player starts again at once`).
- **Long actions with Cancel** (shell.md, Long actions; round 2, 2026-11-13). Applying an
  effect, Import audio, Join, Save and Save As, and opening a file the browser decodes each
  show their step in the toolbar's status at once and let it paint before the work; the
  status is a live region (`role="status"`) that is there before its first message, and a
  **Cancel** button (`cancel`) sits beside it while the action runs. A cancelled action
  leaves the sound, the selection's track and the undo history as they were and writes
  nothing. A save marks clean the state it mixed, not the state when the shell adopts the
  file: an edit made while the encoder ran stays unsaved, and the next Save writes it
  (`an edit made while a save encodes stays unsaved after the shell adopts that save`). This
  holds for an edit in the middle of the save's own mix, which is made in slices too (`a save
has the sound as it was when its mix began; an edit made meanwhile stays unsaved`, `Cancel in
the middle of the mix stops the save`), for an unchanged file handed back as it is (`an edit made while an unchanged file is
saved stays unsaved`) and for a file the shell adopts as a copy of its bytes, matched by
  content (`a save the shell adopts as a copy of its bytes (an outside agent) still marks
only what it mixed`); a file no recent save handed out marks nothing clean, and unless it
  is the file already held the tab stays unsaved and Save writes the sound again rather than
  handing that file back (`a save the shell adopts after its snapshot was dropped never comes
back as the unchanged file`). The
  mix adds each track's clips straight into the output; only a ducking track is rendered
  whole (its level drives the others), so a long mix holds no buffer per track.
  - **Effects** (`applyingEffect`, "Applying {effect}…"): Apply runs the effect's op on a
    copy of the selected part (or the whole track) in a Worker, as Preview runs it on the
    page; its result replaces the range as one undo step and becomes the selection. Noise
    reduction, Tempo and Pitch count their frames and add the share done ("Applying Noise
    reduction… 40%", the UI language's number format); the quick effects show the step
    alone. An edit of the track meanwhile (Undo, Delete, Cut, Paste) stands: the result is
    dropped and a message says so (`effectOutdated`; `an edit made while an effect runs
stands and the effect says it was not applied`). The dialog stays in front with Apply showing the same text, and its Cancel (or
    Escape) stops the effect: the Worker is terminated and the dialog closes, as Cancel
    always does. Without Workers (tests) the effect runs on the page.
  - **Import audio and Join** (`decoding`, "Decoding…"): the browser's decoder cannot be
    stopped and does not count its work, so the step is named alone; Cancel drops the
    decoded sound when it arrives (`untilAborted`): no track is added and nothing is
    joined. A recording that stopped decodes with the same step and no Cancel (cancelling
    would lose it).
  - **Save and Save As** (`saving`): "Saving…" at once, before the mix is encoded. Where
    the encoder counts its work (FLAC in the Worker, M4A and Ogg Opus in chunks on the
    page) it adds the share encoded ("Saving… 40%"); WAV is quick and the MP3 encoder is
    one call, so they show the step alone. Cancel terminates the encoder Worker (the
    page's encoders stop at their next chunk) and the editor's `save()` rejects with an
    `AbortError`, so the shell shows no error and writes nothing; the tab stays unsaved
    and its name and save format stay as they were. Every share encoded, and a beat every
    20 s while an encoder that counts nothing runs (MP3, a project's sounds), is reported to
    the shell (`EditorSaveOptions.onProgress`), so a long save never hits the shell's
    capture timeout (area review, 2026-12-17). Acceptance
    (`apps/audio/tests/save-safety.test.ts`): `a long save reports progress to the shell,
and a beat every 20 seconds`. The samples go into the MP3 encoder in pieces of 2^18 per
    channel, so its WebAssembly memory holds the MP3 and never the whole sound: one block there is
    at most 2 GiB, 93 minutes of 48 kHz stereo, and two-hour recordings are common. The file is
    byte for byte that of one piece. An MP3 that still does not fit says `mp3TooLong` ("This
    sound is too long to save as MP3. Save it as FLAC or WAV."), never the WebAssembly's
    "unreachable". Acceptance
    (`packages/audio-core/tests/mp3-native.test.ts`): `the WebAssembly encoder takes a long
sound in pieces, and a sound past its memory says so`; Rust: `pieces_encode_as_one_push`.
  - **Opening** (`decoding`): a WAV our own reader takes opens at once, read in slices
    (quality.md, Long tasks yield; `a long WAV is read a step at a time`, `a long WAV opens a
step at a time: other tasks run meanwhile`, `a cancelled WAV stops, and is not given to the
browser's decoder`), and so is the summary its waveform is first drawn from. A file the browser
    decodes (MP3, FLAC, M4A, Ogg, a WAV in another encoding) shows "Decoding…" with Cancel
    in the tab while it decodes, in front of the shell's loading screen
    (`EditorContext.onOpeningProgress`). Cancel drops the decoded sound when it arrives and
    the editor does not mount: the open rejects with an `AbortError` whose message is
    `openCancelled` ("Opening {name} was cancelled."), so the tab shows its failure panel
    with that sentence and Try again, which decodes the file again, as a cancelled Docs
    conversion does (docs-format-entry.md). Nothing is saved or recovered for that tab.
    A file too long to decode in memory (an allocation fails) says `tooLongToOpen` ("{name}
    is too long to open in memory."), never that it is damaged (`a file too long to decode in
memory says so, never that it is damaged`).

## More effects

Alpha (owner decision, 2026-11-19: finished Beta-gap features ship in Alpha; plan 2026-11-18, audit row A2). No feature switch: the entry point is
the Effects menu, where each effect is one more row after Reverse, in the order below, and
its dialog is the same modal effect dialog as Gain's (Preview, Cancel, Apply; on the
selection or the whole track; one undo step; values clamped to their ranges). Each effect is
an op of the catalogue (AI, below) in `packages/audio-core/src/ops-effects.ts`, whose code
loads with the first batch that uses it (`load()`), so the editor's first open carries only
the op's schema and note, never the effect. The agent, the CLI and MCP get the same ops and
their guide entries; the MCP `audio_apply` tool lists them by name only.

### Compressor and limiter (`beta/audio-dynamics`)

`packages/audio-core/src/dynamics.ts`. Both link the channels: the loudest channel at each
frame drives one gain for all of them, so the stereo image holds and a silent channel stays
silent.

- **Compressor** (op `compressor`, group `level`): feed-forward, a peak detector and a hard
  knee. Above `thresholdDb` (dBFS, -60 to 0, default -18) the level rises only 1/`ratio` as
  fast (1 to 20, default 4): a peak `over` dB above the threshold is turned down by
  `over × (1 − 1/ratio)`. The gain reduction (in dB) moves toward that target with a
  one-pole time constant of `attackMs` while it grows (0.1 to 200 ms, default 10) and of
  `releaseMs` while it shrinks (10 to 2000 ms, default 150); `makeupDb` (0 to 24 dB,
  default 0) raises the whole range after. The dialog's fields: Threshold (dB), Ratio,
  Attack and Release (ms, shown in the field: shell.md, Units inside number fields), Makeup
  gain (dB).
- **Limiter** (op `limiter`, group `level`): brick-wall with a 5 ms lookahead. `gainDb`
  (0 to 24 dB, default 0) raises the range first, then no sample of the result goes above
  `ceilingDb` (-24 to 0 dBFS, default -1). The gain each frame needs is the least over the
  next 5 ms, averaged over 5 ms, so it glides down before a peak and never after it; it
  comes back with a one-pole `releaseMs` (1 to 1000 ms, default 50). The sound more than
  5 ms before the first peak over the ceiling is untouched. Fields: Input gain (dB),
  Ceiling (dBFS), Release (ms, in the field).

Acceptance: `packages/audio-core/tests/dynamics.test.ts`: `the compressor turns a loud part
down by the ratio above the threshold and leaves a quiet part`, `the compressor's attack
and release follow their times and the channels share one gain`, `the limiter keeps every
sample under the ceiling and leaves quiet sound alone`, `compressor and limiter ops run on
the range as one undo step`; `packages/audio-core/tests/ops.test.ts`: `every op validates
its input and names the fault`; `apps/audio/tests/effects-more.test.ts`: `Compressor and
Limiter apply from the Effects menu as one undo step`; `packages/cli/tests/audio.test.ts`:
`audio_apply compresses and limits a WAV`; E2E (`e2e/web/audio-effects-more.spec.ts`,
Chromium): `the Limiter from the Effects menu applies and undoes`.

### Reverb and echo (`beta/audio-space`)

`packages/audio-core/src/space.ts`, group `space`. Both keep the range's length: the tail
or the repeats end with the range, so a reverb or echo that should ring out takes some
silence after the sound into the selection (the dialogs say so: "The effect ends with the
selection: select some silence after the sound to hear its tail.").

- **Reverb** (op `reverb`): an algorithmic room in the Freeverb design (Jezar's public-domain
  network, written here from its description; no impulse responses, no third-party code):
  eight feedback comb filters with damping in parallel, then four allpasses in series, the
  delays scaled from 44.1 kHz to the document's rate. Every channel hears the mix of all
  channels; the second channel's delays are 23 frames longer, so the tail is wide.
  `roomSize` (0 to 100 %, default 50) sets the combs' feedback (0.7 to 0.98), `damping`
  (0 to 100 %, default 50) how fast the highs die away in the tail, `mix` (0 to 100 %,
  default 30) the reverb's share: the dry sound at 1 − mix, the reverb at mix (0 leaves the
  sound as it was, 100 is the reverb alone). Fields: Room size (%), Damping (%), Mix (%).
- **Echo** (op `echo`): each sample comes back after `delay` (0.01 to 5 s, default 0.5),
  each repeat `decay` (0 to 95 %, default 50) as loud as the one before (feedback).
  Fields: Delay (s), Decay (%).

Acceptance: `packages/audio-core/tests/space.test.ts`: `reverb leaves a tail after a click
that a bigger room makes longer, and 0 % mix leaves the sound`, `echo repeats the sound
after the delay, each repeat quieter by the decay`, `reverb and echo ops run on the range as
one undo step`; `apps/audio/tests/effects-more.test.ts`: `Reverb rings into the selected
silence after a sound and Echo repeats it`; E2E (`e2e/web/audio-effects-more.spec.ts`):
`Reverb and Echo from the Effects menu apply and undo`.

### Filters and de-click (`beta/audio-filters`)

`packages/audio-core/src/filters.ts`, group `repair`.

- **High-pass filter** and **Low-pass filter** (ops `highPass` and `lowPass`): Butterworth
  filters, a cascade of biquads (the EQ's `biquad`) with the Butterworth Qs of their order,
  3 dB down at `frequency` (10 to 20,000 Hz, at most just under half the rate; defaults 80
  for the high-pass, against rumble and hum, and 8000 for the low-pass, against hiss),
  falling `slope` dB per octave beyond it: 12, 24, 36 or 48 (default 24; another whole
  number from 12 to 48 rounds to the nearest). Fields: Cutoff (Hz), Slope (dB/octave), the
  slope's field stepping by 12.
- **De-click** (op `declick`): repairs short clicks and pops by interpolation. Each frame's
  jump is the error of predicting it from the two before (`x[n] − 2x[n−1] + x[n−2]`, the
  largest over the channels); a frame whose jump is more than `threshold` times (3 to 50,
  default 10) the mean jump over the 10 ms around it is part of a click, and frames of a
  click less than three frames apart join. A click no longer than `maxLength` (0.1 to 20 ms,
  default 2) is replaced on every channel, from a frame before it to a frame after it, by a
  cubic Hermite curve that meets the sound on both sides with its level and slope; a longer
  burst is sound and stays (the agent's guide says to cut it with `delete`). A clean tone
  keeps every sample. Fields: Sensitivity (times the level around), Longest click (ms).

Acceptance: `packages/audio-core/tests/filters.test.ts`: `the high-pass cuts the lows and
keeps the highs, the steeper slope cutting more`, `the low-pass cuts the highs and keeps the
lows`, `de-click repairs short clicks and leaves the tone and longer bursts`, `high-pass,
low-pass and de-click ops run on the range as one undo step`;
`apps/audio/tests/effects-more.test.ts`: `High-pass, Low-pass and De-click apply from the
Effects menu`; E2E (`e2e/web/audio-effects-more.spec.ts`): `De-click and the filters from the
Effects menu apply and undo`.

### Channels, speed and envelope (`beta/audio-channels-speed`)

`packages/audio-core/src/channels.ts`.

- **Stereo to mono**, **Swap left and right** and **Balance** (one op, `channels`, group
  `channels`, with `mode` `mono`, `swap` or `balance`; three rows of the Effects menu):
  `mono` makes every channel the mean of all on the range (the document keeps its channel
  count, so a stereo file stays a stereo file whose two channels are the same: the
  document's channel count is the opened file's, Document above); `swap` trades the first
  two channels (a third and later stay); `balance` (`balance`, -100 left only to 100 right
  only, default 0) lowers the side away from it linearly (at 40 the left is at 0.6) and
  leaves the other. `swap` and `balance` on a one-channel sound are refused ("needs two
  channels"). Dialogs: none for the first two (the shared note only), Balance (-100 left,
  100 right).
- **Change speed** (op `speed`, group `time`): the range plays at `speed` (50 to 200 %)
  like a tape: resampled, so its length is divided by speed/100 and its pitch goes with it;
  Tempo keeps the pitch. Field: Speed (%) (default 110).
- **Volume envelope** (op `envelope`, group `level`): the gain moves in a straight line in
  dB through points; before the first point it holds the first's gain, after the last the
  last's. The op takes `startDb` and `endDb` (-60 to 24 dB, default 0 each) for a line from
  the range's start to its end, or `points`, a list of `{at, db}` (seconds from the
  range's start, dB from -60 to 24) in time order, which wins when given; a point out of
  range or out of order is refused with its index ("points: 1.at: the points must be in
  time order"). The dialog takes the two-point form: Start gain (dB) (default 0), End gain
  (dB) (default -12); several shapes are several selections.

Acceptance: `packages/audio-core/tests/channels.test.ts`: `mono makes every channel the
mean, swap trades left and right, balance lowers the far side`, `speed changes the length
and the pitch together`, `the envelope moves the gain in a straight line in dB through its
points`, `channels, speed and envelope ops run on the range as one undo step and name a bad
point`; `apps/audio/tests/effects-more.test.ts`: `the channel effects, Change speed and
Volume envelope apply from the Effects menu`; E2E (`e2e/web/audio-effects-more.spec.ts`):
`Swap, Balance, Change speed and Volume envelope from the Effects menu apply and undo`.

### Labels (`beta/audio-labels`)

Audit row A4. The document has **labels** besides its tracks: each a point (`end` equal to
`at`) or a range on the timeline, in frames, with a text and an id unique in the document
(`l1`, `l2`…), kept in time order (`AudioDoc.labels`). They belong to the timeline, not to a
track. **In a document of one track they move with the sound** (`src/label-moves.ts`), as they mark
places in it: a cut moves what follows it, cuts a range to what is left, and takes the labels
whose sound it takes; sound put in moves what follows, and makes a range around it longer; a change of speed
or tempo moves the labels inside it by its share; Reverse mirrors the labels inside it with their sound, a range
with its ends changed over and a point at the frame it marks, so a second Reverse brings each back (a range that
reaches over the edge of the part reversed stays, as its sound is in two places). Inside a stretch that came back shorter in a way nothing
tells (Remove silence) no place is known, so its labels go too. The notice line, or the op's record for an
agent, names the labels that went (`labelsGone`); undo brings them back. Beside another track they stay where they are, as
that track's sound does. Labels are part of the undo history: an undo step holds the
track list and the labels, both shared by reference, and the document is dirty when either
changed since the save.

A point exactly at the end of the sound marks no frame and stays there
(`packages/audio-core/tests/labels.test.ts`: `Reverse keeps a point at the end of the sound`).

- **Label strip**: a row under the time ruler, shown once the document has a label (its code
  loads then: `LabelStrip.svelte`), with "Labels" in the header column (none on a phone, as
  for the ruler). A range is a band with its text, a point a flag with its text, both in the
  accent colour. A click on a label selects its place on the selected track (a point places
  the cursor); a drag moves it (a range keeps its length; within the sound), one undo step
  on release; a double click, Enter or F2 opens its text in a field (Enter keeps it, Escape
  or an empty text leaves it as it was, leaving the field keeps it). Without typing,
  the original text keeps even line breaks the field cannot show. Retyping the displayed
  text removes those breaks. Delete or Backspace on a
  focused label removes it. On touch the strip and its labels are 44 px high.
- **Edit › Add label** (⌘B / Ctrl+B): a label at the selection, a range when it is one, else
  a point at the cursor (at the end of the sound when the cursor stands past it), named
  "Label n" (n: the number of labels after it), whose text field opens at once. One undo step for the label, one for its name.
- **Edit › Export label ranges** (enabled once a range label exists): one WAV per range
  label, the mix of that range at the document's bit depth with the project's tags (Tags),
  named "01 Intro.wav" (the
  place, two digits or more, then the text without the characters file systems refuse), in a
  ZIP named "<name> labels.zip" written through the shell's export (`EditorContext.exportFile`;
  fflate, loaded on use, stores the WAVs uncompressed); then "2 label ranges exported." in
  the toolbar's line. Point labels make no file.
- **Files**: a WAV keeps the labels as RIFF cue points (`packages/audio-core/src/wav-labels.ts`):
  the `cue ` chunk holds each label's frame, a `LIST` chunk of type `adtl` its text (`labl`)
  and a range's length (`ltxt`, purpose `rgn `), the way sound editors that keep markers in
  a WAV write them; opening a WAV with cue points shows them as labels (a cue point without
  a text is "Marker n"; a text that is not UTF-8 is read as Windows-1252, as older sound
  editors wrote it; the reader loads only when the file has a `cue ` chunk). An MP3, a FLAC and an Ogg keep them as
  **chapters** (`src/chapters.ts`), read back as labels: ID3v2.4 `CHAP` frames under one `CTOC` (a point lasts up
  to the next label, as a chapter needs an end; a chapter's picture and link stay with the label of the same
  text), Vorbis comments `CHAPTER001` and `CHAPTER001NAME` (and our `CHAPTER001END` for a range). So the places in the file are
  always those of the sound in it: a cut needs no rule of its own for each format. Only the labels are written as
  chapters: every chapter comment of the opened file is taken out, a number given twice is two labels, and a
  comment that does not read (a time in another form, a name without a time, a `CHAPTER001URL`) is named as a tag
  that cannot be written again. An M4A does not
  hold them, and the save names them. A label alone changes no byte of an MP3 or an Ogg, whose sound would lose
  quality: that save says that the labels as they are now are not in the file (`labelsNotKept`).
  The multitrack project file (`.gladaudio`, Project file) keeps them too.
- **Agent, CLI and MCP** (group `labels`): `addLabel` (`text`; `at`, `to` in seconds, default
  the selection), `setLabel` (`label`; `text`, `at`, `to`: a moved range keeps its length
  unless `to` is given) and `removeLabel` (`label`); a time past the sound, `to` before `at`
  or an unknown id is refused naming the field. `audio_read` lists them (`labels`: `id`,
  `from`, `to`, `text`). `audio apply` writes a WAV, FLAC or MP3 with its labels; `audio render --labels`
  (MCP `labels: true`) writes one file per range label in the format asked, named after
  `--out` with the label ("song.flac" → "song 01 Intro.flac" beside it). The in-app agent and
  a live bridge run Export label ranges as `document_export` with format `labels` (the
  editor's `exportFormats` lists it, as `zip`, once a range label exists): the same ZIP as
  the menu item, delivered like any export.

Acceptance: `packages/audio-core/tests/labels.test.ts`: `label ops add, move, rename and remove
labels as one undo step each batch`, `labels round-trip through a WAV as cue points with texts
and range lengths`, `a label an older sound editor wrote in Windows-1252 reads as it was typed`,
`each range label becomes a part of the mix named by its place and text`, `a cut moves what follows it, cuts a range
to what is left, and takes a label whose sound it takes`, `a change of speed moves the labels inside it by its share`, `Reverse takes the labels in it to
where their sound is now, in time order`, `a trim and a delete keep the silence at the end of what is left, and the labels in it`, `silence
removed from its middle takes the labels in it, whose place nothing says`, `beside another track they stay: its sound does`;
`packages/audio-core/tests/sound-loss.test.ts`: `an MP3 and a FLAC keep the labels as chapters, a point up to the next
one in an MP3`, `a chapter's picture stays with the label of its text, and is named where none took it`, `only the labels are written as
a FLAC's chapters: a comment that does not read is named, one number given twice is two chapters`; `apps/audio/tests/save-safety.test.ts`: `an MP3's
chapters are its labels, and a sound edit saves them where they are now`; `packages/cli/tests/audio.test.ts`: `a cut in a FLAC with chapters moves them, and names the one that went with its sound`;
`apps/audio/tests/labels.test.ts`: `Add label names the selection and Enter keeps the text
typed; a click selects its range`, `a WAV opens with its labels and saves them back, a FLAC keeps
them as chapters`, `a cut moves the labels, and one that goes with its sound is named until Undo brings it back`, `Export label ranges writes a ZIP of one WAV per range
label`, `the agent's export offers labels once a range label exists and writes the same ZIP`; `packages/cli/tests/audio.test.ts`: `audio_apply adds labels a WAV keeps, and
audio_render writes a file per label range`; E2E (`e2e/web/audio-effects-more.spec.ts`): `a
label added at the selection is renamed, saved in the WAV and exported as a range`.

### Curves (2026-12-30)

A track's volume and pan can move over time without changing its samples (Envelope writes new
samples of a range): `Track.curves`, points in frames of the timeline, the same `CurvePoint` as
Music's (`@gladoffice/gladformat/curve`; docs/format/gladaudio.md, Curves). `mix` applies them
to a track rendered on its own, so a project without curves takes the path it took before, to the
bit. An edit that cuts, inserts or stretches the track's time moves its points with the sound, the
curve keeping its value on both sides of a cut (`movedCurves`); Reverse, and effects that keep the
length, leave them. Where the end of the track goes, the curve's end goes with it, so a track with no
sound left has no curve. `setTrackCurve {track?, param, points: [{at, value}], from?, to?}`, times in
seconds, replaces the whole curve or the points of a part; `[]` removes them. `audio_read` lists
the points of each track. In the editor a button on the track (on at first where the track has
curves) shows a lane under the waveform, on the same time, with a select for volume or pan: the
lane of Music's piano roll (music/editor.md, Curves). Enter adds a point at the cursor. Tests:
`packages/audio-core/tests/track-curves.test.ts`, `the curve button shows the lane` in
`apps/audio/tests/editor-commands.test.ts` and `e2e/web/track-curves.spec.ts`.

### Synthesized sounds (2026-12-31)

A `.gladsound` is a clip's source in the same way as a score (next section), with a panel for its
layers and a Save of its own: sound-effects.md, `.gladsound` documents.

### Score tracks (2026-12-30)

A song among the recorded tracks (decision 2026-12-08): a clip whose source is a `.gladmusic`.
There is no new kind of track. The score is one more file a clip's sound comes from, and the
synthesizer is its decoder, so moving, cutting, fading, curves, effects, the mix, play and
export need nothing of their own. The project keeps the score itself (docs/format/gladaudio.md,
Media), renders it when it opens, and again when the score changes. An effect on a part writes
that part as sound, as for any clip; the rest still plays the score.

- **In**: Import audio and Join take a `.gladmusic`; so do `addTrack` and `join` in the CLI,
  MCP and the assistant (an attachment).
- **Edit**: a double-click on the clip, or Edit in the Music editor in the Edit menu with the
  cursor on it, opens the score in a linked Music tab (shell.md, Linked tabs). Its Save renders
  the score and puts it in the place of the old one in every clip that plays it, one undo step
  (`AudioDoc.replaceSource`): each clip keeps its place, cut, gain and fades; one that ran to the
  end of the old sound runs to the end of the new one, so it may reach into the next clip, and a
  clip past the new end goes. After the last such clip is deleted, Save says the sound is gone.
  A project plays one version of a song: a clip pasted from a copy made before a Save (or an
  Undo) is another song from then on, with a tab of its own (`pastedSource`).
- **Op** `replaceSound {track?, at?, file}` does the same for any sound file. `audio_read` names
  the score a clip plays (`clips[].score`).
- The song's length is its render's: its bars and the ring of the last notes. The Music editor
  itself never records tracks.

The rendering is the host's (`packages/audio-core/src/score-source.ts` reads and shapes): the
library player's Worker in the app (`apps/audio/src/score.ts`), Node in the CLI
(`renderScoreSound`). Tests: `packages/audio-core/tests/score-track.test.ts`,
`packages/cli/tests/audio-project.test.ts`: `a score goes in as a track, is kept as itself and
is replaced by its next version`, `e2e/web/audio-score-track.spec.ts`.

## AI (owner-delegated decision, 2026-11-12)

The Audio editor integrates with AI like the Music editor ([ai.md](ai.md)): hidden until
a provider is configured; the agent's edits are the same undoable operations as the
user's.

- **Operation catalogue** (`packages/audio-core/src/ops.ts`, one source of truth for the
  editor, the in-app agent and the CLI; ai.md, Operation catalogs): `cut`, `copy`,
  `paste`, `delete`, `trim`, `split`, `crossfade` (at a point; Editor › Crossfade), `join` (a file
  after the end), `silence`, `gain`,
  `normalize`, `fadeIn`, `fadeOut`, `loudnessMatch`, `noiseReduction`, `removeSilence`,
  `tempo`, `pitch`, `eq`, `reverse`, `addTrack`, `removeTrack`, `setTrack` (volume, pan,
  mute, solo, ducking, colour: the project file's track fields), `setTrackCurve` (Curves), `select`, `insertSound` (a built-in sound effect by its id from
  sound-effects.md, Sounds, at `at` seconds, by default the cursor, on the track, by
  default the selected one; what follows moves later; in a document without tracks a new
  track named `name`, by default the sound's English name; owner decision, 2026-11-17),
  `insertSynth` (a sound made from a recipe: tone, noise, pluck, bell, impact, tick; both
  sound ops place by `at`, `align`, `gainDb`, `pan`, `vary`, `seed`, `reverbSend` and
  `mode`, insertSound inserting and insertSynth overlaying by default:
  sound-effects.md, Placed and synthesized sounds),
  `tts` (text spoken offline and inserted as `insertSound` inserts a sound, made before the
  batch by the host's `speak`; [tts.md](tts.md), 9), `setDocumentInfo` (group `info`, the
  project's tags: the fields and checks of every domain's setDocumentInfo, the common metadata
  with `album` and `date` in place of Office's three; `""` or `[]` removes one; Tags, above).
  The tags are part of the document (`AudioDoc.meta`, one undo step with the rest of the
  batch, a change marks the document unsaved), and the agent's view of the document
  (`describeAudio`, `audio_read`) gives them as `meta`.
  `insertSound` loads the synthesizer with the batch that needs it and renders the sound at
  the document's rate, a mono clip heard on every channel. The op module imports no list of
  sounds, so the Audio editor's first open carries none (the ids chunk is shared with the
  artboard; check-web-build's first-open time budget): the schema asks only for a string, and the
  id is checked once the synthesizer has loaded, an unknown one refused with a did-you-mean
  and the list of ids. The agent surface and the CLI, which load later, pass the ids to
  `audioOpCatalogBody(sfxIds)`, so their guide and MCP schema list them as an enum. Ranges are in seconds; each op validates its input against
  its JSON schema and the document and names what was wrong (the field, the track's end).
  An op without `track`, `from` and `to` acts on the selection, else on the whole selected
  track. The selection a batch's ops default to is the one it starts with (the editor's;
  none in the CLI) and changes only with `select`: an op with its own `from` and `to` (a
  `fadeOut` on 7–8 s) never becomes the range of the ops after it, though the editor shows
  the last op's result selected after the batch. `addTrack` makes the new track the selected
  one with no range; removing the selected track selects the first. A record whose range was
  implied ends "(the selection)" or "(the whole track)". `loudnessMatch` with no `track`,
  `from` and `to` and no range selected acts on the mix, what is saved: one gain on every
  track's clips so the mix reaches the target (audit U1, U2, 2026-11-18). `noiseReduction`'s
  `profileFrom` and `profileTo` are required in the catalogue (the guide, the agent's and
  the MCP schema): only the editor's own Noise reduction dialog leaves them out, with the
  profile the user took (audit U5, 2026-11-18). A batch runs on a copy of the track list and commits as one undo step; noise
  reduction, tempo and pitch load with the batch that needs them. The editor's own edit
  commands and effects run the same ops (the effect preview runs one on a copy of the
  part, on the whole copy). Track ids are unique within a document (`t1`, `t2`…), so a file reads the same
  each time. `join` and `addTrack` take a sound file in `file`: a file the user attached
  to the message (`attachment:<index>`, 0-based) in the app, a WAV or FLAC path in the
  CLI.
- **Agent surface** (`apps/audio/src/agent`, domain `audio`, loaded with the first agent
  call): `audio_read` (tracks, clips with their positions and gains, the selection,
  duration, sample rate, channels, loudness in LUFS and peak per track, the quiet
  stretches `removeSilence` would find, and the track's `sections`; never the samples), `audio_apply` (a batch of
  ops, one undo step per batch, rejected whole with the failing op's index), `audio_check`
  (clipping, DC offset, leading or trailing silence, loudness against a target),
  `exportAs` (the Save As formats). Deleting more than half of a track asks first
  (`delete-content`, unit `seconds`, "Delete or cut seconds of sound: {count}"): the
  batch is tried on a copy with effects that keep the length, and the sound a track
  loses (cut, delete, trim, silence, removed silence, the track removed) is counted;
  tempo and pitch are not deletions. The surface is a lazy chunk
  (`apps/audio/src/agent/lazy.ts`): the editor's first open carries only its loader.
  The dock offers no OCR in Audio, and Auto does not think there (ai.md, Thinking).
- **Before and after a run** (ai.md, Hear an AI edit before it is kept): the dock's Before and
  After undo and redo the run. A playing sound stops, and the other side plays on from the same
  frame, in the loop or selection there is, once its mix is made (`switchSide`). Past the end of the other side, playback ends.
- **Sections** (`sections` per track in `audio_read`, `packages/audio-core/src/inspect.ts`):
  a coarse picture of the sound over time, so the model can find "the second tone" or "the
  clicks in the middle" without the samples. The track is measured in windows of 0.1 s
  (longer files: the track's length / 1200, so at most 1200 windows); each window has its
  energy and peak over all channels, and is _clicky_ when its samples are spiky: kurtosis
  (mean of x⁴ over the square of the mean of x²) at least 10 and a peak above -40 dBFS
  (a sine is 1.5, a tone with tremolo about 2.5, noise 3, sparse clicks 30 or more). The
  level that decides where a stretch ends is smoothed over five windows (0.5 s), so a
  tremolo or a syllable rhythm does not split a part: a window starts a new stretch when its
  smoothed level is more than 6 dB from the running stretch's, or it is clicky and the
  stretch is not (or the other way round). A level boundary then snaps, within 0.4 s, to
  the window where the level 0.4 s before and 0.4 s after differ most. Last, the closest
  neighbours (level difference in dB, plus 20 when only one is clicky, times the shorter
  one's length) merge while a stretch is shorter than 0.5 s (never a clicky stretch into a
  plain one by this rule) or there are more than 16. Each section is `{ from, to, rmsDb,
peakDb }` in seconds and dBFS (`rmsDb` null when digital silence), with `clicks: true`
  when most of it is clicky. The sections cover the track from 0 to its end with no gaps. The op guide's
  `gain`, `silence`, `delete`, `loudnessMatch` and `noiseReduction` notes and the read's
  tool description point at them.
  After normalization, the apply result reports the requested and measured peak of
  the affected range in dBFS immediately after each normalization, with its zero-based op index when several normalizations run. The default mix loudness check is a separate −16 LUFS
  target. Acceptance (`packages/cli/tests/audio.test.ts`):
  `audio_apply reports the measured normalization peak separately from mix loudness`.

- **CLI and MCP**: `audio_read`, `audio_apply`, `audio_check` and `audio_render` (WAV,
  FLAC, MP3), `audio_pack` and `audio_unpack` (a `.gladaudio` folder into a file and back), and `guide("audio", <group>)`. WAV and FLAC open in Node. Every other sound
  file (MP3, M4A/AAC, Ogg Vorbis, Opus, the sound of an MP4 or WebM) is decoded by the
  editor's own `decodeAudio` (`@gladoffice/audio/decode`: the browser's `decodeAudioData`
  at the rate the header names, the MP3 gapless trim) on the CLI's design page in the local
  Chrome, Chromium or Edge (the `render` path, `formats/audio-decode.ts`): the file goes in
  and the samples come back (float32 per channel, the sample rate) in base64 chunks of
  4 MB, under the DevTools message limit, with the headless export's chunk reader. The
  same holds for `join` and `addTrack` files, and for `convert` and `export`, which offer an
  MP4's or WebM's sound as WAV, FLAC, MP3 and M4A (CLI parity A2, 2026-12-06). Without a browser the command fails with
  `unavailable` (`detail.needs: "browser"`, exit 4), names the formats that open without one (WAV, FLAC) and the next step
  (install Chrome or Chromium or set CHROME_PATH, or convert the file to WAV or FLAC); a
  file the browser cannot decode fails with `conversion_failed` and the codec the
  container names. `audio apply` on such a file writes MP3 back in place for an MP3
  (at its own bitrate, channels and sample rate: Bitrate) and needs `--out` (`.wav`, `.flac`, `.mp3`) for the others. `info` describes
  `.wav`, `.flac`, `.mp3`, `.m4a`, `.aac`, `.ogg` and `.opus` from their headers (format,
  codec, sample rate, bits; seconds for WAV and FLAC) without decoding, and points at
  `audio read`. `audio render` takes `--bitrate` for
  MP3 (an MPEG-1 rate from 32 to 320 kbit/s, default 192; MCP `bitrate`), the encoder the
  editor's Save As uses. `audio apply` writes the mix back in
  the source's format and sample format (a float WAV as float), or as the `--out` extension
  says (`.wav`, `.flac`); a run with no sound-changing op (only `setDocumentInfo`, `select`
  and `copy`: `NON_SOUND_OPS`) and no Info change, written in the source's actual encoding
  without `--bits`, writes the source's own bytes. An Info change of a WAV or a FLAC encodes
  it again with its own encoding's writer (tags are never rewritten in place, owner decision
  2026-12-07), refused with `unsupported` when that encoding has no writer (an 8-bit or µ-law
  WAV; into the source itself, `--out` naming it included, this is checked before the sound is
  decoded, so a WAV our reader does not know never needs a local Chrome only to be refused) or,
  into the source itself (no `--out`, or the same file by its device and inode, a symlink or
  another spelling included, and any path inside a folder-form project), when a field its
  tags cannot hold is asked: checked before anything is written, with a sound edit too;
  `--bits`, another format or a project's mix into it is refused (review r13), never partly
  written. Any other file (MP3, Ogg,
  M4A…) is `infoLocked` (Tags, above): its `setDocumentInfo` is refused whatever `--out`
  says ("Info can't be written into this file type without encoding its sound again: export
  it as WAV or FLAC, or save it as a .gladaudio project, and edit the Info there"). An apply
  that encodes (with an edit of the sound, or into another format) and `audio render` (each
  `--labels` part too) write through `writeSoundInfo`: the fields the format cannot hold are
  left out and named in an `info_dropped` warning (a `.gladsound` or a score has its Info,
  a score's title and authors too, which goes in, and no tags beside it: nothing is named); a `.gladaudio` keeps
  every field; a FLAC written from a FLAC, by `audio apply` or `audio render`, carries the
  source's application, cue sheet and picture blocks (docs/format/gladaudio.md, Which files
  take Info);
  `audio check` takes a loudness `--target` (default -16 LUFS). FLAC is read with
  audio-core's own decoder (`src/flac-decode.ts`).
- **One encode path** (parity audit D4-D6, 2026-11-18): the editor's Save As (`encodePcm`,
  in its Worker or inline), `audio render`, `audio apply` and `convert` write WAV, FLAC and
  MP3 through one function, audio-core's `encodeAudio(channels, rate, format, { bits, kbps,
inPlace, wasm, progress })` (`@gladoffice/audio-core/encoders/encode`, loaded on use; the FLAC and
  MP3 encoders inside it load on use too). MP3 and Opus take audio-core's `stereo()` (the
  mix-down and, for MP3, the MPEG-1 rates 32, 44.1 and 48 kHz, others resampled to 48 kHz;
  with `inPlace`, an MP3 written back into itself, the sound's own one or two channels and
  any MPEG-1, 2 or 2.5 rate: Bitrate);
  the CLI hands the MP3 WASM's bytes in as `wasm` (`encodeSound`, `formats/audio.ts`, for
  `audio render` and `music render` alike), and an MP3 encoder failure there is
  `conversion_failed` (exit 3; `packages/cli/tests/audio.test.ts`: `an MP3 encoder failure
exits with the conversion code`). M4A there is the bundled AAC encoder's (video.md, 4 › The
  bundled AAC encoder; AI parity, 2026-12-03): `encodeAudio(…, 'm4a', { wasm })` mixes down
  to at most two channels, resamples a rate other than 44.1 or 48 kHz to 48 kHz and writes
  AAC-LC at 192 kbit/s with our own MP4 writer (`encoders/m4a.ts` with `mp4-mux.ts`, which
  the editor's M4A uses too), no browser needed; the CLI hands in `fdk_aac.wasm` (`audio
render` and `music render` write `.m4a`, also through `convert`; `--bitrate` stays MP3's).
  The editor's own Save As M4A asks the browser's AAC encoder first. Ogg Opus stays in the
  browser (WebCodecs). The WAV, FLAC and MP3 bytes are those of the earlier separate paths.
  Acceptance: `packages/audio-core/tests/encode.test.ts`: `encodeAudio writes the same WAV,
FLAC and MP3 bytes as before`, `stereo keeps an MPEG-1 rate and resamples others to 48 kHz`,
  `encodeAudio writes M4A with the bundled AAC encoder, no browser needed`;
  `packages/cli/tests/audio.test.ts`: `audio_render writes M4A (AAC-LC) with the bundled
encoder, without a browser` (its `sampleRate` is the file's: an 8 kHz source is written at
  48 kHz); `apps/audio/tests/muxers.test.ts`: `the M4A writer takes an hour of packets` (no
  argument list per packet). An M4A carries no project meta as tags (only WAV, FLAC, MP3 and
  Ogg do). The live tab's `document_export` lists the Audio and Music
  editors' own formats, so it offers M4A wherever the app writes it.

Acceptance: `packages/audio-core/tests/ops.test.ts`: `every op validates its input and
names the fault`, `a batch applies as one undo step or not at all`;
`packages/audio-core/tests/implicit-target.test.ts`: `only select sets the range later ops
without from and to act on`, `normalize after a ranged fade in brings the whole track to the
peak, not only the fade` (the test-depth corpus case, 2026-11-19), `records say when the
selection or the whole track applies`,
`loudnessMatch without track or range brings the mix to the target, after addTrack too`;
`packages/audio-core/tests/ops-each.test.ts`: `the guide marks the noise sample required;
the editor's own profile still stands in for it`;
`packages/audio-core/tests/inspect.test.ts`: `sections split a take into silence, quiet
tone, clicks, loud tone and silence`, `a tone with tremolo stays one section and clicks
between tones are flagged`, `a long file keeps at most 16 sections`;
`apps/audio/tests/agent.test.ts`: `audio_read describes tracks, selection and loudness
without samples`, `audio_apply cuts and fades through the editor's undo`, `deleting most
of a track asks first`, `the agent loads on the first call`;
`packages/cli/tests/audio.test.ts`: `audio_read describes a WAV`, `audio_apply trims and
normalizes a WAV`, `audio_render writes FLAC and MP3`, `audio_render writes MP3 at the
bitrate asked, 192 kbit/s by default`, `the audio guide lists every op`,
`audio_apply inserts a built-in sound effect`, `audio read decodes the MP3 audio render
writes, with the WAV's length and loudness` (skipped without a local browser), `an MP3
without a browser is refused as unavailable, naming WAV and FLAC and the next step`,
`info describes sound files from their headers`;
`packages/audio-core/tests/ops.test.ts`: `insertSound puts a built-in sound in at the
cursor as one undo step, or on a new track`; `apps/audio/tests/agent.test.ts`:
`audio_apply inserts a built-in sound by id through the editor's undo`.

### Length, gaps and the loudness ceiling (sound tools, 2026-11-21)

Film sound made by an agent (anchors, a gap before a lock-up, a mix at a loudness target)
needs a length that stays put, a real silence and one loudness op that also keeps the
peaks down (the audio POC of 2026-11-20 and its stage 2).

- **A silent end still counts.** A track's end is the end of its last clip, and silence at
  the end is a clip too: `silence` and `gate` up to a track's end, and `setLength` past
  it, leave silent clips there, so silencing up to the end keeps the track's length (a
  16.0 s file silenced from 15.9 s stays 16.0 s). A silence of any length is one clip that
  holds no samples; its zeros are made only where something mixes or copies it, so silence
  costs no memory per second.
  A silent clip holds no sound: the agent's `delete-content` question counts what `silence`
  and `gate` take, at the end too.
- **The end, shown rounded.** Times are shown to 1 ms. A `from`, `to` or `at` at most 1 ms
  past a track's end is that end (`delete {to: 13.547}` on a track of 13.5467 s deletes up
  to its end); further past is refused as before.
- **`setLength {seconds}`** (group `edit`): the document becomes exactly that long. Every
  track's sound past it is cut; a track that ends sooner (and has clips; with none, the
  first track) gets silence up to it. Without tracks it is refused (`addTrack first`).
- **Blank sounds.** `audio apply` (and `audio_apply`) on a `.wav`, `.flac` or `.mp3` that
  does not exist yet, with `setLength` as the batch's first op, starts from the app's New
  audio (48 kHz stereo, one empty track named Track 1) and writes the file; `insertSound`,
  `insertSynth` and `tts` in the same batch place sounds on it, and `--out x.gladaudio`
  makes a project of it (agent-editors.md, New files).
- **A batch that lengthens the document says so.** When a batch without `setLength` leaves
  the document longer than it began (a sound placed near the end runs past it), the result
  carries `lengthened: {from, to, note}` (seconds; the note names `setLength` and `trim`);
  `audio apply` and `audio_apply` show it as the warning `lengthened`. A document that began
  empty gives no note.
- **`gate {track?, from, to, fadeMs?, riseMs?}`** (group `level`): from `from` to `to` the
  sound is digital silence (every sample 0), on that track or, without `track`, on every
  track (a gap in the mix before a lock-up). The level falls over `fadeMs` (default 30,
  0 to 1000) ending at `from`, and comes back over `riseMs` (default 0, 0 to 1000) starting
  at `to`, so a hit at `to` plays at full level from its first sample. The fall is a cosine
  (smooth at both ends). The length stays. A `to` past a track's end gates up to its end;
  a track that ends before `from` is left alone. It replaces the four-point `envelope`
  the stage-2 film needed.
- **`loudnessMatch {…, truePeakCeilingDb}`** (-9 to 0 dBTP): one gain to `lufs`, then a
  limiter (the `limiter`'s, release 50 ms) keeps the true peak at or under the ceiling, then
  the loudness is measured again and the gain corrected for what the limiter took, until it
  is within 0.1 LU (at most six rounds, each gain step divided by how much loudness the last step bought; a last plain gain keeps the ceiling if the limiter
  alone did not). True peak is measured as ITU-R BS.1770-4 asks: 4× oversampled with its
  48-tap interpolation filter (`packages/audio-core/src/true-peak.ts`). The result is
  within 0.3 LU of the target with the true peak at or under the ceiling, on the mix (no
  track or range: the limiter's gain moves every track's clips together, so the mix is
  limited, not each track) and on a range alike. The record gives the gain, the loudness
  and the true peak reached. The limiter and the meter load with the batch that needs them.
- **`quiet: true`** (`audio apply --quiet`, MCP `audio_apply` `quiet`): the result gives
  the op counts by name (`detail.counts`), the batch counts, the warnings, the length and
  the check, but no `records`. Without it the result is as before.
- **No cascade of errors.** A batch is atomic and the CLI lists every rejected op; an op
  that fails only because an earlier rejected op did not run (a track the failed op would
  have made: `track: no track "t3"` after a rejected `addTrack`) is not listed on its own:
  `detail.dependent` counts them under the first rejection (`{count, indexes, note}`).

Acceptance: `packages/audio-core/tests/length.test.ts`: `silence up to the end keeps the
length`, `a silence is one clip that holds no samples`, `a time within 1 ms past the end is the
end`, `setLength cuts every track and pads a shorter document with silence`, `a batch that
lengthens the document says so, and setLength keeps it quiet`;
`packages/audio-core/tests/gate.test.ts`: `gate silences every track between from and to
with a fall before and full level at to`, `gate on one track leaves the others and keeps
the length`, `gate riseMs brings the level back gradually`;
`packages/audio-core/tests/true-peak.test.ts`: `true peak finds the peak between samples`,
`loudnessMatch with a true-peak ceiling lands within 0.3 LU and under the ceiling on a peaky
mix`, `loudnessMatch with a ceiling on a range limits only the range`;
`packages/audio-core/tests/implicit-target.test.ts`: `loudnessMatch on the mix changes
overlapping clips once` (with and without the ceiling: clips that overlap are one stretch);
`packages/cli/tests/audio.test.ts`: `audio apply --quiet gives counts and no records`,
`audio apply warns when the batch lengthens the sound`, `a failed addTrack reports its
dependent ops once`; `apps/audio/tests/agent.test.ts`: `silence at the end keeps the
length in the editor`, `deleting most of a track asks first` (silence and gate count).

## Linked tabs

**Edit in the Audio editor** (Design, Website & App, Slides) is in the right-click menu of
every audio clip on a page: the page's background music (editors/design-objects.md, Background music),
a library piece or an upload, and any other sound such as a voice clip. It opens the
clip's own bytes, as the file they are (an MP3, a WAV…), in an Audio tab linked to that
element (shell.md, Linked tabs; image-editor.md, Linked tab), named after the element
(a background music's `music.name`). The entry shows only where the host has linked tabs;
its code loads on the first click, so nothing of it is in the design editor's first open.

- **Save** in the linked tab writes the sound back into the clip as one undoable change
  there: the clip's bytes and type become the saved file's (Save writes the file's own
  format, Formats above), and everything else stays: its name, place, volume, Loop, its
  Play effect and its `music` record. While more than one track holds sound the clip gets
  their mix and the tab stays unsaved, so closing it asks and Save As writes the project
  (2026-12-25; `apps/web/tests/linked-tabs.test.ts`: `a linked Audio tab with more than one track
writes its mix into the host and stays unsaved`). The host's notice says "Audio updated from its
  editing tab", with Undo.
- **The clip is gone** (deleted, or its page): Save says "The audio is no longer in
  <document>" and offers Save As; undoing the deletion makes Save work again (the link
  is to the element's id).
- **The host is closed**, **Save As**, the chip and the title are the shell's (shell.md,
  Linked tabs), as for a picture.

Acceptance: `packages/artboard/src/media/linkedAudio.test.ts`: `Edit in the Audio editor
opens the clip's own bytes named after it`, `Save in the linked Audio tab replaces the
clip in one undo step and keeps its music record`, `Save after the clip is deleted is
gone`, `the menu offers Edit in the Audio editor on audio clips only with linked tabs`;
`apps/web/tests/linked-tabs.test.ts`: `a linked Audio tab's notices name the sound`; E2E
(`e2e/web/linked-tabs.spec.ts`): `a voice clip edited in a linked Audio tab plays the
shorter sound on the page`.

## Budgets

viewers.md, Budgets: the editor's first open at most 150 KiB Brotli; the MP3 encoder,
the FLAC encoder, the muxers, noise reduction and the tempo and pitch code each load on
first use and stay out of the first open; so do the effect Worker (`effect.worker.ts`), with
the first Preview or Apply of an effect, and an effect's dialog with the effect runner (one
chunk, `effect-run`: `EffectDialog.svelte`, `effect-run.ts`, `DuckingFields.svelte`), with
the first effect opened:
the Effects rows are disabled and the toolbar says "Working…" while it loads, even when a
Play that mixed meanwhile is done first (`Play's mix while the dialog loads leaves Working…
and Effects disabled until it is there`, `apps/audio/tests/effect-dialog-play.test.ts`), a failed load
says why there and the next try loads it again. The editor fetches that chunk while idle
after its opening (kindBuild `likelyAfterOpen`), so it is usually there by the first click
and in the installed app's offline copy (`Audio's first open holds no effect Worker`,
tools/check-web-build; `apps/audio/tests/effect-dialog-load.test.ts`). The same chunk holds a
track's ducking settings, which draw the unit field as the dialog does: they load with the first
track that ducks, a project that has one waits for them before the editor shows, and when they
cannot load the track still ducks, the toolbar says why and the next press of Ducking tries
again (`apps/audio/tests/ducking-load.test.ts`).
A sound file's tag reader, the one Info writer, the save encoder and a save's choice of bytes
by the One save rule, with the header sniffers (one chunk, `sound-tags`: `tags-file.ts`,
`sound-write.ts`, `sniff.ts`, the editor's `sound-info.ts` with `soundBytes`, and
`encode/save.ts`) stay
out of the first open too, and so does `setDocumentInfo` with the common metadata's reader
(`ops-meta.ts`, in the same chunk: no command of the editor gives that op, and a batch that has
it loads its code before the check, `the Info op and the common metadata it reads are in no
static import of Audio's op engine`): an opened sound file loads
them beside its decoding, a save or export of a sound before it writes, and the editor
fetches them while idle after its opening (`likelyAfterOpen`;
`apps/web/tests/shared-helpers.test.ts`: `the Audio editor loads it with an opened sound
file, out of its first open, preloaded after it`, `the tag reader, the one Info writer and
the save encoder are one chunk, and nothing else joins it`).
The Save As bitrate dialog with its asking (`ask-bitrate.ts`, one chunk with
`BitrateDialog.svelte`) and Export label ranges' writer (`label-export.ts`, one chunk with
`@gladoffice/audio-core/label-parts`) load on use too: a failed load says why, as the
effects do, and the next try loads again (`apps/audio/tests/on-use-load.test.ts`: `the
bitrate dialog and the label export are no static import of the editor`, `a failed load of
the label export says why and the next try exports`).
An opened file's decoding (`decode.ts` with the WAV reader, one chunk of its own that
imports `sound-tags` for the header sniffers) stays out of the first open as well: an empty
document never needs it, an opened file loads it beside the tag reader, and Import, Join and a recording before they
decode; the editor fetches it while idle after its opening (`likelyAfterOpen`), with what
those first uses also load (the recorder, an import's kept source; a WAV's cue-point reader
is in `sound-tags`), so the installed app's offline copy holds them. So does the
`.gladaudio` project reader and writer (`project.ts` with its ZIP reader) with the FLAC
encoder a save of an edited clip's source needs, fetched the same way, so a project never
opened online opens and saves offline (`apps/web/tests/shared-helpers.test.ts`:
`the Audio editor preloads the project reader after its opening, so a project opens
offline`), and the installed app's idle prefetch holds Audio among the editors it copies for
offline use, so a fresh install opens a sound file offline (shell.md, Installed app). More
parts load on first use and are kept in Audio's offline copy and its on-use parts, never
its opening: Save to a picked file's write guard (the platform's `write-guard`) and the label
strip (`LabelStrip.svelte`) of a project or a WAV with labels, the bitrate dialog of Save
As MP3 or Ogg Opus (`ask-bitrate`), Save As Ogg Opus's check, mix-down and encoder
(`encoders/opus-config`; `encoders/encode`, `encoders/opus` and `resample-stereo` as one
chunk, `ogg-opus`, apart from the MP3 encoder's chunk and the video export it shares:
`apps/web/tests/shared-helpers.test.ts`, `Save As Ogg Opus's mix-down and encoder are one
chunk, apart from the MP3 encoder and the video export`), Export label ranges
(`label-export`), the command search (`command-search`) and the sound effects picker
(`SoundPicker.svelte` with `@gladoffice/music-core/sfx`) (`onUseAfterOpen`), and the
encode Worker's own lazy parts (`workerPartsOnUse`; shell.md, Idle preload of the main
editors): the tag writer (`tags`) of every FLAC it encodes, the MP3 encoder with its
WebAssembly, and the float WAV writer (`project-media`) of a float WAV's faithful save. So an
Audio opened once online shows a WAV's labels and saves an edited FLAC, MP3 or float WAV, or
as Ogg Opus, offline (`apps/web/tests/editor-preload.test.ts`: `an Audio opened once online
keeps Save's write guard, the label strip and the encode Worker's own parts offline`; E2E
`e2e/web/offline.spec.ts`: `Audio opened once online shows a WAV's labels and saves it as FLAC,
MP3 and Ogg offline`). The bundled AAC encoder, which only a browser without its own needs, stays
in the installed app's full offline copy (video.md, 4 › The bundled AAC encoder); without it a
first save as M4A needs a connection, and is refused with the document kept
(`apps/web/src/save-code.ts`). To make room in every editor's first open, the preload list records its sizes
in KiB (architecture.md, Build and hosting). A failed load fails the opening with
the shell's Try again, or says why in the toolbar for an Import. Record
loads the decoder before it asks for the microphone, so a take is never lost to a decoder
that cannot load, and a Cancel while the decoder loads reads and decodes nothing
(`apps/audio/tests/on-use-load.test.ts`: `the decoder is no static import of the editor`,
`Record with a decoder that cannot load says why and asks for no microphone`, `a Cancel
while the decoder loads reads no file`).

## Acceptance

`packages/audio-core/tests/`:

- `wav.test.ts`: `a 16-bit and a 24-bit WAV read back sample for sample`, `a float and
an extensible WAV open`, `an RF64 WAV opens, its sizes taken from the bytes there are`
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
- `misc.test.ts`: `the sniffer reads the bit depth of FLAC and WAV and the codec of Ogg
and MP4`, `the sniffer reads an MP3's encoder delay and padding from its LAME
tag`, `an MP3 is trimmed only when the decoder kept every frame`, `surround mixes down
to stereo with the centre and surrounds at -3 dB and no LFE`
- `opus-empty.test.ts`: `an empty recording saves as a valid Ogg Opus of zero length`

`apps/audio/tests/`: `an MP3 the decoder gives with its encoder delay and padding is
trimmed to its length`, `the File row has File and Quick access`, `the File row holds the
whole toolbar: Sound effects, Edit and Effects, then the icon groups`, `Save As lists only the
formats this browser encodes`, `a selection plays as a loop`, `record adds a track`,
`a 24-bit FLAC saves back at 24 bits`, `Save on an Ogg Vorbis file is Save As to Ogg
Opus with a notice`, `an .opus file saves back as .opus`, `Save As offers Ogg Opus only
when the Opus encoder takes its settings`, `an empty recording saves as a valid Ogg Opus
of zero length`.

Usability (review of 2026-11-13), `apps/audio/tests/editor.test.ts`:

- `Paste is enabled after Cut and after Copy`
- `Preview runs the effect on the selected part, wherever it starts`
- `focus returns to the editor when a command disables the focused button`
- `Space presses a focused button and Play/Pause keeps the focus`
- `an effect shows its step before its work starts`
- `Play mixes several tracks after showing Working…, one plain track at once`
- `a save shows Saving… with the share encoded before the file is written`
- `Cancel during an audio save rejects as a cancellation and leaves the sound unsaved`
- `an effect shows Applying with the share done and its result is one undo step`
- `Cancel during an effect terminates its Worker and leaves the sound and the history unchanged`
- `Import shows Decoding… with Cancel, and Cancel adds no track`
- `Join cancelled while decoding joins nothing and leaves the history unchanged`
- `opening a file the browser decodes shows Decoding… with Cancel in front of the loading screen`
- `Cancel while opening rejects as a cancellation that says the opening was cancelled`
- `a surround file plays mixed down to stereo`
- `the effect dialog takes the keyboard: focus, Tab, Enter and Escape`
- `the Effects menu takes the keyboard: arrows, Home, End and Escape`
- `effect values out of range are clamped and an empty one takes its default`
- `pressed and primary buttons keep their accent on hover`
- `a click on the waveform while playing plays from there`
- `Loop turned on or off while playing takes effect at once`
- `Split is enabled only inside the sound and marks where the clips meet`
- `time and ruler labels pad the seconds and count hours`
- `zooming out stops where the whole sound fits`
- `arrows move the cursor and Shift with arrows, Home and End extends the selection`
- `after undo the cursor stays within the sound`
- `controls are at least 28 px, 44 px on touch, and a phone gives the waveform the width`
- `the first recording takes the empty track as Recording 1; Stop ends it; the time runs`
- `Save stays enabled after undoing every edit until the file is saved, as the tab says`
- `the editor, the transport and the canvases have roles and names; the scrollbar is no tab stop`
- `a blocked microphone says how to allow it, and the message goes with the next command`
- `a file this browser cannot save opens with a note that it saves as WAV`
- `an empty or damaged file says so, a codec the browser lacks says the browser cannot decode it`

E2E (`e2e/web/audio.spec.ts`): `Home's Audio card opens an empty editor`, `a WAV opens,
cuts a part, undoes and saves as FLAC`. E2E (`e2e/web/audio-long-actions.spec.ts`, Chromium
with the CPU slowed): `an audio effect shows its share done and Cancel leaves the sound and
undo unchanged`, `Import shows Decoding… and Cancel adds no track`, `opening a FLAC shows
Decoding… and Cancel leaves the panel with Try again`.

`packages/audio-core/tests/effects.test.ts`: `noise reduction, tempo and pitch report their
share done up to 1`.
