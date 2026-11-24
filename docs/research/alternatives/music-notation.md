<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music (notation): GladOffice Music and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). An earlier feature-by-feature gap list against MuseScore,
Flat, Noteflight and others is in [../music-editor-gaps.md](../music-editor-gaps.md)
(2026-10-25; parts of it have since been built).

| | GladOffice Music | MuseScore Studio | Sibelius | Flat.io |
|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0; library scores CC0 | Yes: GPL-3.0 | No: proprietary | No: proprietary, freemium |
| Price | Free | Free (Muse Sounds free through MuseHub) | Sibelius First free; Artist $9.99/mo or $99/yr; Ultimate $19.99/mo or $199/yr | Free Basic (15 scores); Power paid (price not shown on the pricing page) |
| Web version | Yes, no sign-in | No (musescore.com is a sharing site) | No | Yes, account |
| PWA | Yes, offline after install | n/a | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS, Linux (4.7.7, 2026-11-12) | Windows, macOS | Windows, macOS (free desktop app) |
| Mobile app | No (phone listen layout on the web) | No editor (MuseScore app is a player) | iPad | iOS, Android |
| Account required | No | No (yes for musescore.com and MuseHub) | Yes (Avid account) | Yes |
| Works offline | Yes after install | Yes | Yes | Basic includes "offline composing" |
| Where files live | On the device (.gladmusic) | On the device; optional musescore.com | On the device; Avid cloud sharing | Flat's cloud |
| Privacy: no tracking | No telemetry, analytics or ads | ? | ? | ? |
| Security: scripts | Imported scores are parsed as data | Plug-ins (QML) run when the user starts them | Plug-ins (ManuScript) run on user action | n/a |
| Main formats | .gladmusic; opens MusicXML, MXL, MIDI, ABC; exports MusicXML, MIDI, ABC, MP3, WAV, Ogg, M4A, FLAC, PDF, SVG, PNG | .mscz; MusicXML, MIDI, PDF, audio, MP4 (4.7) | .sib; MusicXML, MIDI, PDF, audio | MusicXML and MIDI import (free) and export (Power); PDF and audio export (?) |
| Notation depth | Staff notation with chords, lyrics, classical marks, voices; note entry by click and keys; no tablature; no MuseScore import yet (planned for Beta) | Full engraving, tablature, parts | Professional engraving | Good, simpler |
| Playback | Own in-browser synthesizer with many instrument families, metronome and count-in; no SoundFont or sampled instruments | Muse Sounds (sampled) | Sampled sounds, NotePerformer support | Sampled playback (180+ instruments in Power) |
| Composing help | Accompaniment styles, chord suggestions (harmonizer), arranger, piano keyboard, transpose | Plug-ins | Ideas, arranging | MIDI transcription |
| Library | About 1,500 pieces: about 1,270 originals and 230 restored public-domain classics (CC0) | Community scores on musescore.com (paid tier) | No | Community scores |
| AI features and BYOK | Assistant edits the score through undoable operations, MCP tools for outside agents (create, harmonize, render); BYOK, ACP, Copy prompt | None built in | None built in (?) | PDF or photo to score (credits) |
| Languages | 21 | 50+ (?) | ? | ? |
| Collaboration | None | None in the app | Cloud sharing | Real-time co-editing |
| Notable limits | Alpha; synthesizer sound, not samples; choir sings vowels only; MIDI keyboard input not in the spec | Desktop only | Cost; account | Free tier limited to 15 scores; cloud |

## Sources

- MuseScore Studio 4.7: <https://musescore.org/en/4.7.7>, <https://musescore.org/en/4.7.4>
- Sibelius prices: <https://cn.avid.com/music-writing-software>, <https://www.avid.com/sibelius-ultimate>
- Flat.io plans: <https://flat.io/pricing> (read 2026-11-24)
- GladOffice: `docs/spec/music.md` and `docs/spec/music/` (editor, interchange, synthesizer,
  format-ops, cli-and-acceptance), `docs/spec/music-library.md`, `README.md` (Libraries).
