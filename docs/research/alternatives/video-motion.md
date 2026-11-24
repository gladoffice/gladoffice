<!-- SPDX-License-Identifier: Apache-2.0 -->

# Video and motion: GladOffice Video and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). GladOffice Video makes animated and motion-graphics videos
from scenes on a timeline; it is not a footage editor. Remotion and HyperFrames are
code-first frameworks; GladOffice exports a Remotion project and exports and imports
HyperFrames compositions.

| | GladOffice Video | After Effects | CapCut | Canva video | Remotion | HyperFrames (HeyGen) | FilmCraft (ArtCraft) |
|---|---|---|---|---|---|---|---|
| Open source / licence | Yes: MIT and Apache-2.0 | No: proprietary | No: proprietary | No: proprietary | Source available, not open source: free for individuals and companies of up to 3 people, Company Licence otherwise | Partly: framework and browser Studio Apache-2.0; desktop Studio app and Pro closed; GSAP (used by many compositions) under its own Standard licence | Yes: MIT OR Apache-2.0 |
| Price | Free | Single app about $23 to $35/mo (sources disagree); in Creative Cloud Pro $69.99/mo | Free tier; Pro about $19.99/mo (US) | In Canva Free/Pro | Free tier as above; Creators $25 per seat/mo; Automators $0.01 per render ($100/mo minimum) | Free (open-source part); Pro $25/mo with HeyGen models | Free |
| Web version | Yes, no sign-in | No | Yes, account | Yes, account | No (code; Studio runs locally) | Browser Studio runs locally | WebAssembly build (the apps page lists it desktop only) |
| PWA | Yes, offline after install | No | ? | ? | n/a | n/a | ? |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | Windows, macOS | Windows, macOS | Any OS with Node | Desktop Studio app (closed) | Windows, macOS, Linux, FreeBSD |
| Mobile app | No (phone layout on the web) | No | iOS, Android | iOS, Android | No | No | No |
| Account required | No | Yes | Yes for most features | Yes | No | No for the framework | No |
| Works offline | Yes after install | Yes (licence checks) | Partly | No | Yes | Yes (rendering is local) | Yes |
| Where files live | On the device (.glad) | Local | Local and CapCut cloud | Canva cloud | Local code | Local HTML files | Local |
| Privacy: no tracking | No telemetry, analytics or ads | Usage data; Adobe states no Firefly training on customer content | Terms reported to grant broad rights to uploaded content (contracting party in the US: TikTok USDS Joint Venture); verify the current terms | AI training setting; default disputed | ? | PostHog telemetry on by default (opt-out) | No telemetry stated; speech-to-text optional and off |
| Security: scripts | A video document holds no script; the HyperFrames export writes CSS keyframes and no script (except a 3D viewer for a moving 3D model); imports are parsed into our model | Expressions (JavaScript) run inside the app; scripts with user consent | n/a | n/a | Compositions are React code and run as code | Studio preview runs composition JavaScript same-origin (trusted-content mode, not an isolation boundary); opaque-sandbox mode exists but is off by default; network open by default | ? |
| Main formats | .glad; exports MP4 (AAC sound, Opus fallback), WebM, GIF, APNG, WebP, HTML, PNG/JPG/SVG/PDF frames; HyperFrames zip export and import; Remotion project export; captions SRT/VTT | .aep; renders through Media Encoder (H.264, ProRes…) | MP4, MOV; CapCut projects | MP4, GIF | React code; renders MP4, WebM, ProRes, GIF and more | HTML compositions; renders MP4, MOV, WebM (also GIF, PNG sequences) through headless Chrome and FFmpeg | MP4 (H.264/AAC), ProRes 422 HQ, MJPEG, MXF, PNG sequences, GIF, WAV; no AV1 |
| Timeline and keyframes | Scene timeline, element timing, Animate panel effects, auto-animate, motion paths, camera moves; no free keyframing of arbitrary properties | Full keyframes, graph editor | Multi-track timeline, keyframes | Simple timeline | Frame-based code (`interpolate`) | `data-start`/`data-duration` clips; GSAP, CSS, Anime.js, Lottie, Three.js | Multi-track, ripple/roll/slip/slide, Bezier keyframes, graphs |
| Footage editing | Video and audio clips trim, speed and fades on a scene; no multi-track cutting, chroma key or colour grading | Compositing, keying, tracking | Full cutting, effects, auto captions | Basic trims | By code | By code | 90+ effects, 30 transitions, colour grading, scopes |
| Sound | Background music library (about 1,500 pieces), 101 sound effects, offline text to speech (Chinese, English), audio tracks | Audio layers | Music and effects library, voices | Music library | Audio by code | `<audio>` clips | Audio tracks, WAV export |
| 3D and effects | 3D model clips, light fields, SVG artwork with bones | 3D layers, plug-ins | Effects, filters | Effects | Three.js through code | Three.js | Effects, blend modes |
| AI features and BYOK | Assistant builds and edits videos through undoable operations; motion checker; BYOK, ACP, Copy prompt, MCP; no video generation | Firefly features (credits) | Many AI tools (credits) | Canva AI | Built for agents to write compositions (no AI in the library itself) | Designed for agents writing HTML; about 170 lint rules; HeyGen models in Pro | Few AI features; MCP server drives every command |
| Templates / assets | Video templates in the shared library; pictures, SVG assets, music, sound effects | Templates marketplace (Adobe Stock) | Large template library | Large | Templates (code) | Example compositions | Bundled open assets |
| Languages | 21 | Many | Many | 100+ (?) | n/a | n/a | ? |
| Collaboration | None | Team projects | Cloud spaces | Real-time | Through git | Through git | None stated |
| Notable limits | Alpha; motion graphics, not a footage editor; media in a document stored inline (about 400 MB limit) | Cost; steep learning | Licence terms; account; cloud | Basic | Company licence for teams of 4+; code only | Telemetry and same-origin preview by default; GSAP licence | Alpha (its README: about 56 % ready for production work) |

## Sources

- After Effects price: <https://expertphotography.com/buy-adobe-after-effects>, <https://www.adobe.com/products/aftereffects/plans.html>
- CapCut prices and terms: <https://www.capcut.com/help/how-much-does-capcut-pro-cost>, <https://www.eesel.ai/en/blog/capcut-pricing>,
  <https://podcastle.ai/blog/capcut-terms-of-service>
- Remotion licence and prices: <https://www.remotion.dev/docs/license/pricing>, <https://github.com/remotion-dev/remotion/blob/main/LICENSE.md>
- HyperFrames: <https://github.com/heygen-com/hyperframes> (v0.9.88, 2026-11-23: licence, Studio
  modes, telemetry, rendering, lint rules), <https://developers.heygen.com/hyperframes-overview>
- FilmCraft: <https://github.com/storytold/filmcraft>, <https://getartcraft.com/apps>
- Canva: [design.md](design.md)
- GladOffice: `docs/spec/video.md` (sections 1, 5 HyperFrames, 10 Captions, 11 Clips, 12 3D, 13 Remotion, 14 Light fields),
  `docs/spec/motion.md`, `docs/spec/tts.md`, `README.md`.
