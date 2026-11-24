<!-- SPDX-License-Identifier: Apache-2.0 -->

# Presentations: GladOffice Presentation and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). Slidev and reveal.js are developer tools (slides written as
Markdown or HTML), not visual editors; Presenton is an AI deck generator.

| | GladOffice Presentation | PowerPoint | Google Slides | Keynote | Canva | WPS Presentation | Slidev | Presenton | reveal.js |
|---|---|---|---|---|---|---|---|---|---|
| Open source / licence | Yes: Apache-2.0 | No: proprietary | No: proprietary | No: proprietary | No: proprietary | No: proprietary | Yes: MIT | Yes: Apache-2.0 | Yes: MIT |
| Price | Free | Microsoft 365 plan; free on the web | Free; Workspace plans | Free on Apple devices; AI in Apple Creator Studio $12.99/mo | Free; Pro $144/yr | Free with ads; Pro paid | Free | Free (self-host, desktop); Presenton Cloud: ? | Free (slides.com is a paid hosted editor) |
| Web version | Yes, no sign-in | Yes, account | Yes, account | iCloud web, Apple account | Yes, account | Yes, account | Runs as a local dev server | Docker self-host or Presenton Cloud | Runs in any browser (HTML) |
| PWA | Yes, offline after install | Installable; no offline editing | Docs Offline | n/a | ? | ? | n/a | n/a | n/a |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS | None | macOS | Windows, macOS | Windows, macOS, Linux | Node CLI on any OS | Windows, macOS, Linux (Electron) | Any OS (Node to build) |
| Mobile app | No (phone layout on the web) | iOS, Android | iOS, Android | iOS, iPadOS | iOS, Android | iOS, Android | No | No | No (decks play on mobile browsers) |
| Account required | No | Yes except perpetual desktop | Yes | Apple account for iCloud | Yes | For cloud features | No | No for desktop; yes for self-hosted server and cloud | No |
| Works offline | Yes after install | Desktop | Limited | Yes | Partly | Desktop | Yes | Yes with a local model (Ollama, LM Studio) | Yes |
| Where files live | On the device | OneDrive or local | Google Drive | Local or iCloud | Canva cloud | Local or WPS Cloud | Local files (Markdown) | Local or own server | Local files (HTML) |
| Privacy: no tracking | No telemetry, analytics or ads | Required diagnostic data | Usage data; not used for ads | Apple says Creator Studio AI content is never used to train models | AI training setting; default disputed | Ads in free tier; ? | No telemetry known | Anonymous telemetry unless `DISABLE_ANONYMOUS_TRACKING` is set | No telemetry known |
| Security: scripts and macros | pptm macros kept, never run; embeds load only after Preview, in sandboxed frames; web presentation runs in an opaque-origin sandbox | VBA runs when enabled; internet files blocked by default | Apps Script asks first | No macros | n/a | ? | Decks are code (Vue components) and run as code | Templates are HTML/Tailwind | Decks are HTML/JS and run as such |
| Main formats | Opens pptx, pptm, ppsx, potx, ppt, odp, Keynote, .glad; saves pptx, pptm, ppsx, ppt, odp, .glad; exports PDF, HTML, MP4, WebM, GIF, APNG, WebP, PNG, JPG, SVG, DOCX handouts, HyperFrames zip | pptx and variants, ppt, odp, PDF, MP4 | Google Slides; pptx, odp, PDF, images | key; exports pptx, PDF, movie, images | Canva; exports pptx, PDF, MP4 | pptx, ppt, dps, PDF | Markdown; exports PDF, PNG, PPTX (slides as pictures), SPA | Exports pptx (editable) and PDF | HTML; PDF through print |
| Animations | Entrance, emphasis, exit, motion paths, by-paragraph builds, Morph, auto-animate, count-up, slide sounds | Full, Morph | Basic transitions and animations | Magic Move, rich builds | Page and element animations | Most PowerPoint effects | Click steps, transitions (code) | ? | Fragments, auto-animate, transitions |
| Presenter view | Yes (plays animations and sounds) | Yes | Yes | Yes | Yes | Yes | Yes | ? | Yes (speaker view) |
| PPTX fidelity | Own engine; 137 of 139 PowerPoint parity rows built (2 dropped) | Reference | Partial | Partial import/export | Import and export, partial | Good | Pictures only | Generated decks only; no import of existing decks for editing | n/a |
| AI generation | Assistant builds and edits decks with undoable edits (BYOK); outside agents use the MCP deck tools; no built-in image generation | Copilot (no BYOK) | Gemini (no BYOK) | Deck from notes in Creator Studio | Magic Design, Canva AI | WPS AI | None built in | Core feature: outline to deck; many LLM and image providers, BYOK and local models | None |
| Templates / assets | About 12,100 templates across kinds, 1,100 styles, pictures, SVG assets, music | Large | Gallery | Apple themes; premium in Creator Studio | Very large | Large | Themes (npm) | Built-in templates; custom HTML templates | Themes |
| Languages | 21 | 90+ | Many | Many | 100+ (?) | ? | English UI | ? | n/a |
| Collaboration | None | Real-time co-authoring | Real-time | iCloud collaboration | Real-time | Cloud co-editing | Through git | Multi-user workspaces (self-hosted) | Through git |
| Notable limits | Alpha; no collaboration | Subscription | Fidelity, account | Apple devices | Cloud only, account | Ads | Needs Node and code | Beta; telemetry on unless disabled | Code only |

## Sources

- Keynote and Apple Creator Studio: <https://apple.com/newsroom/2026/01/introducing-apple-creator-studio-an-inspiring-collection-of-creative-apps>,
  <https://support.apple.com/127888>, <https://www.macworld.com/article/3047630/11-apple-creator-studio-facts-you-need-to-know-before-subscribing.html>
- Slidev export: <https://sli.dev/guide/exporting>
- reveal.js 6: <https://revealjs.com/upgrading/>
- Presenton: <https://github.com/presenton/presenton> (README, read 2026-11-24)
- Canva and Microsoft prices: [creative-suite.md](creative-suite.md), [office-suite.md](office-suite.md)
- GladOffice: `docs/spec/editors/presentation.md`, `docs/spec/editors/design-animation.md`,
  `docs/spec/editors/design-slide-tools.md`, `docs/HANDOVER.md` (parity count),
  `docs/spec/video.md` (HyperFrames), `docs/spec/architecture.md` (Outside content).
