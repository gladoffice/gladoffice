<!-- SPDX-License-Identifier: Apache-2.0 -->

# Creative suite: GladOffice and the alternatives

As of 2026-11-24. GladOffice is described as it is on the `motion/batch37` branch (Alpha).
"?" means we could not confirm the fact. Method: [README.md](README.md). The single
editors are compared in their own files (design, image, SVG vector, video, audio, music,
website).

| | GladOffice (Alpha) | Adobe Creative Cloud | Affinity (by Canva) | Canva | ArtCraft (storytold) |
|---|---|---|---|---|---|
| Open source / licence | Yes: MIT (own code), Apache-2.0 (upstream files) | No: proprietary | No: proprietary, free of charge | No: proprietary, freemium | Yes: MIT OR Apache-2.0 (each app's repository); names and logos are trademarks |
| Price | Free | Creative Cloud Pro $69.99/mo (annual, billed monthly); single apps about $23 to $35/mo (sources disagree) | Free; AI tools need a Canva paid plan | Free; Pro $144/yr or $18/mo (US, 2026-10) ; Business $250/person/yr | Free apps; the ArtCraft AI studio uses cloud models (cost per provider: ?) |
| Web version | Yes, no sign-in | Web versions of Photoshop, Illustrator (beta), Express; Adobe account | No | Yes, Canva account | Most apps have a WebAssembly build (FilmCraft: desktop only per the apps page) |
| PWA (installable, offline) | Yes, installable, offline after "Download & storage" | No | n/a | ? | ? |
| Desktop app | Windows, Linux (macOS planned for Beta) | Windows, macOS | Windows, macOS | Windows, macOS (wrappers of the web app) | Windows, macOS, Linux (some also FreeBSD) |
| Mobile app | No native app; phone layout on the web | iOS, Android (several apps) | iPad (reported 2026-11-04) | iOS, Android | No |
| Account required | No | Yes | Yes (free Canva account) | Yes | ? (not stated for the Craft apps) |
| Works offline | Yes after install | Desktop apps, with periodic licence checks | Yes once activated | Partly ("offline" features added in 2026; scope: ?) | Yes for the editors; AI generation needs the network |
| Where files live | On the device | Local files or Creative Cloud storage | On the device | Canva's cloud | On the device |
| Privacy: no tracking | No telemetry, analytics or ads; only the user's own AI provider (after Send) and embeds (after Preview) | Usage data collected; Adobe states it does not train Firefly on customer content | Affinity says content in the app is not used to train AI features | Content-for-AI-training setting; default for Free/Pro disputed (Canva says off, reports say on) | ? |
| Security: scripts and macros | No document scripts run on the app's origin; SVG scripts kept but never run; Lottie expressions never evaluated; sandboxed frames without same-origin; separate content origin in progress | ? | ? | n/a (cloud documents) | ? |
| Main formats | .glad, PSD, SVG, Lottie, PNG/JPEG/WebP/AVIF/GIF, MP4/WebM, PDF, PPTX/DOCX, HTML, MusicXML/MIDI, MP3/WAV/FLAC | PSD, AI, INDD, PDF, SVG, video and audio formats | .af, PSD, AI/PDF, SVG, IDML (import) | Canva designs; exports PNG, JPG, PDF, SVG, MP4, GIF, PPTX | Per app: PSD/PSB, SVG/PDF/AI/EPS, MP4/ProRes, own formats |
| Apps in the suite | Design, Website & App, Video, Image, SVG Vector, Music, Audio (plus the office editors) | Photoshop, Illustrator, InDesign, Premiere Pro, After Effects, Audition, Express and more | One app: pixel, vector and layout studios | Design, Docs, Sheets, Video, Whiteboard, Websites | 17 listed: ArtCraft AI studio; PhotoCraft, PdfCraft, AniCraft, FigCraft early alpha; VectorCraft alpha; FilmCraft alpha; the rest (LightCraft, EffectCraft, DesignCraft, SoundCraft, WordCraft, DeckCraft, GridCraft…) in development |
| AI features | Optional assistant (BYOK) in every editor; on-device background removal, AI fill, OCR and text to speech; no built-in image or video generation | Firefly generative fill, image, video and audio generation (generative credits) | Generative Fill, Expand, Remove Background with Canva premium | Magic Studio and Canva AI (credits; AI Pass add-on) | AI studio with a 62-model cloud catalogue (image, video, music, 3D); the Craft apps have little or no generative AI yet; MCP servers in several apps |
| Bring your own key | Yes (see the office table) | No | No | No | ? |
| Templates / assets | About 12,100 templates, 1,100 styles, 33,700 CC0 pictures, 2,100 SVG assets, 101 sound effects, 1,500 music pieces; works made with them may be used for any purpose | Adobe Stock (paid), Express templates | Few | Very large template and stock library (part paid) | Bundled open assets per app |
| Languages | 21 | Many | ? | 100+ (?) | ? |
| Collaboration | None | Shared libraries, cloud documents, review | None | Real-time co-editing, comments | None stated |
| Notable limits | Alpha; no generative image/video models; no collaboration; video and audio in designs are stored inline (files over about 400 MB cannot be inserted) | Cost; subscription only; cloud account | Needs a Canva account; AI only with a paid Canva plan | Cloud only; account; limited pro-level control | Early: the project's own READMEs call the apps alpha or in development |

## Notes for GladOffice

- Leads on: free and open source with no account, local files, and one app that covers
  office documents and creative work with shared templates and assets.
- Lags on: generative AI (none built in), professional depth against Adobe and Affinity,
  collaboration against Canva. ArtCraft is the closest open-source peer: native Rust apps,
  some deeper than ours (PhotoCraft, FilmCraft), but no office editors and most apps not
  usable yet.

## Sources

- Adobe Creative Cloud Pro price: <https://helpx.adobe.com/creative-cloud/policy-pricing/plan-details-worldwide.html>,
  <https://www.adobe.com/offer-terms/cci-special-offer.html>; After Effects single app:
  <https://expertphotography.com/buy-adobe-after-effects>
- Affinity free, Canva account, AI behind Canva premium, iPad release: <https://canva.com/newsroom/news/all-new-affinity>,
  <https://www.techradar.com/pro/affinity-by-canva-2026-review>, <https://www.redsharknews.com/affinity-ipad-free-design-app>
- Canva prices and AI training setting: <https://piktochart.com/blog/canva-pricing-2026-costs-raised/>,
  <https://pricingsaas.com/companies/canva/diffs/2026D254>, <https://www.canva.com/en_in/trust/privacy/>,
  <https://redact.dev/blog/canva-ai-training-opt-out>
- ArtCraft: <https://github.com/storytold/artcraft>, <https://getartcraft.com/apps>,
  <https://github.com/storytold/photocraft>, <https://github.com/storytold/vectorcraft>,
  <https://github.com/storytold/filmcraft>, <https://github.com/storytold/pdfcraft> (all read 2026-11-24)
- GladOffice: `README.md`, `docs/spec/image-editor.md`, `docs/spec/svg-editor.md`,
  `docs/spec/video.md`, `docs/spec/architecture.md` (Outside content).
