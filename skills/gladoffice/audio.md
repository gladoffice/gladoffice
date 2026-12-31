<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Sound files and speech (`audio`, `tts`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `audio` (.wav, .flac, .mp3, .m4a, .ogg, and .gladaudio, the Audio editor's project, a file or a folder: `audio apply voice.wav --ops ops.json --out session.gladaudio [--folder]`; `audio unpack` and `audio pack` turn one form into the other; and .gladsound, one sound effect kept as synthesizer layers: `audio apply new.gladsound` starts with `insertSound`, `replaceSound` with a `document` changes it, `audio render` makes a sound file of it).

## Commands

- `gladoffice audio read <file.wav|flac>` / `gladoffice audio apply <file> --ops <file> [--dry-run] [--quiet] [--out <path>] [--bits 16|24]` / `gladoffice audio check <file> [--target lufs]` / `gladoffice audio render <file> --out <sound.wav|sound.flac|sound.mp3|sound.m4a> [--format f] [--bits 16|24] [--bitrate kbps] [--labels]`: Sound files (WAV and FLAC; MP3, M4A, Ogg and Opus are decoded in a local Chrome, Chromium or Edge): `read` lists tracks with their clips, loudness (LUFS), peak, quiet stretches and sections (consecutive parts of similar level, clicks marked), never the samples; `apply` runs the Audio editor's ops (`guide audio <group>`: edit, level, repair, time, space, channels, labels, tracks; times in seconds; `tts` speaks text into the sound, `setTrackCurve` changes a track's volume or pan over time) as one batch (strict by default; `--mode best-effort`) and writes the mix (a WAV keeps its labels); `check` lists clipping, loudness against the target (default -16 LUFS), silence at the ends and DC offset; `render` writes the mix as WAV, FLAC, MP3 or M4A, or with `--labels` one file per range label; every verb takes a `.gladaudio` project (file or folder), `apply --out x.gladaudio [--folder]` makes one, `audio unpack`/`audio pack` switch its form; `apply` on a .wav/.flac/.mp3 that does not exist yet with `setLength` first makes a blank sound
- `gladoffice tts --text <text> --out <speech.wav> [--voice id] [--speed 0.5-2] [--lang zh|en] [--captions <file.srt|vtt|ass>]`: Speech from text, offline (Chinese and English): a 24 kHz mono WAV, captions with word timing on request; `detail.words` gives each word's `t0`, `t1` in seconds
- `gladoffice transcribe <media> [--out <file.srt|vtt|ass|txt|json>] [--format f] [--lang auto|en|zh|…] [--model base|small] [--traditional]`: the speech of a sound or video file as subtitles with word timing, text or JSON, on this device (Whisper). `tts` and `transcribe` need their model files: without them they answer `unsupported`, and `suggestion` says how to give them; `tts` with voice `robot`, a machine's voice, needs none
