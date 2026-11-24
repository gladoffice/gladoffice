<!-- SPDX-License-Identifier: Apache-2.0 -->

# Audio: GladOffice Audio and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). ArtCraft lists SoundCraft (recording, editing, mixing) as
in development; it is not compared here.

| | GladOffice Audio | Audacity | Adobe Audition |
|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | Yes: GPL-3.0 | No: proprietary |
| Price | Free | Free | Single app about £21.98/mo in the UK (US price: ?); in Creative Cloud Pro $69.99/mo |
| Web version | Yes, no sign-in | No | No |
| PWA | Yes, offline after install | n/a | n/a |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS, Linux (4.0, 2026-09-03; 4.0.1 2026-09-30) | Windows, macOS |
| Mobile app | No (phone layout on the web) | No | No |
| Account required | No | No (optional audio.com account) | Yes |
| Works offline | Yes after install | Yes | Yes (licence checks) |
| Where files live | On the device | On the device; optional audio.com cloud | Local or Creative Cloud |
| Privacy: no tracking | No telemetry, analytics or ads | ? | Usage data |
| Security: scripts | Opened files are decoded as data | Nyquist and plug-ins run on user action | Plug-ins run on user action |
| Main formats | Opens MP3, WAV (incl. RF64/BW64), M4A, AAC, FLAC, Ogg, Opus, and the sound of MP4/WebM/MOV; saves MP3, WAV (16/24-bit), M4A, FLAC, Ogg Opus | .aup4 (4.0), .aup3; WAV, MP3, FLAC, Ogg and more (FFmpeg for others) | .sesx; all common formats |
| Editing and tracks | Cut, copy, paste, trim, split, join, silence, crossfade; tracks with volume, mute, solo; labels (kept as WAV cue points) | Multi-track, overlapping clips (4.0), workspaces | Multi-track, clip editing, mixing |
| Effects and repair | Noise reduction in two steps, compressor, limiter, reverb, echo, filters, de-click, speed, envelope, loudness match | Large set, VST3 and AU plug-ins, ASIO on Windows (4.0) | Spectral editing, dialogue repair, VST/AU |
| Recording | From the microphone into a new track | Yes, multi-channel | Yes, multi-track |
| Text to speech, sound library | Offline text to speech (Chinese, English, Kokoro); 101 sound effects | No (plug-ins) | No |
| AI features and BYOK | Assistant edits through undoable operations; MCP tools for outside agents; BYOK, ACP, Copy prompt | OpenVINO AI plug-ins (separate) | Enhance Speech and other AI tools (no BYOK) |
| Languages | 21 | Many | Many |
| Collaboration | None | None | None (Premiere Pro round trips) |
| Notable limits | Alpha; browser decoders decide what opens (M4A save not in every browser); no spectral editing; no plug-ins | Steeper interface | Cost; subscription |

## Sources

- Audacity 4: <https://www.audacityteam.org/audacity-4/>, <https://sonicstate.com/news/2026/09/03/audacity-4-brings-overlapping-clips-workspaces-new-ui/>,
  <https://phoronix.com/news/Audacity-4.0-Released>
- Audition UK price and comparison: <https://coolcuration.com/?p=16509>
- GladOffice: `docs/spec/audio.md` (Formats, Editor, More effects, Labels, AI), `docs/spec/tts.md`,
  `docs/spec/sound-effects.md`.
