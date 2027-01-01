<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice specification

GladOffice is a free office suite that runs entirely in the browser, with no account and no
tracking. It is open-source and local, and AI is optional with the user's own key. It is
hosted as static files on Cloudflare at https://gladoffice.com and is also packaged
as a desktop app (Electron; [desktop-electron.md](desktop-electron.md)).

This directory is the source of truth for behaviour. Change a spec before changing the
behaviour it describes, and phrase acceptance criteria as test names.

The table lists the specs to start from. A detail of one editor or engine has a file of its own,
named after it (`docs-*`, `pdf-*`, `pptx-*`, `sheets-*`, `music-*`, `desktop-*`); not every one is
linked from another spec, so look for the name in this folder. For people who take GladOffice or a part of it and change it: [FORKING.md](../FORKING.md).

| Spec                                           | Covers                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)             | Repository layout, editor contract, build, hosting, packaging                                                     |
| [map.md](map.md)                               | Where to change X: common changes and the files each one touches                                                  |
| [shell.md](shell.md)                           | Home, tabs, files, theme, language, command palette, agent dock                                                   |
| [command-search.md](command-search.md)         | Command search in an editor: what it lists, how it shows a command's place, the assistant's use of it             |
| [desktop.md](desktop.md)                       | The desktop app: packages, signing, updates, file types, what it carries                                          |
| [desktop-electron.md](desktop-electron.md)     | How the desktop app is built: main process, security model, native addon, screen sharing                          |
| [desktop-ci.md](desktop-ci.md)                 | The desktop checks in CI                                                                                          |
| [phone-remote.md](phone-remote.md)             | A phone as the remote of a slide show (desktop app)                                                               |
| [publish-site.md](publish-site.md)             | A website published to the user's own Cloudflare account (desktop app, CLI) or GitHub repository                  |
| [publish-sign-in.md](publish-sign-in.md)       | Signing in with GitHub and Cloudflare in place of an access token, in the desktop app and the CLI                 |
| [tools.md](tools.md)                           | The Tools page: Batch convert, shortcuts into the editors, and the seven everyday tools                           |
| [site-content.md](site-content.md)             | The articles of a published website, edited in the user's repository: `.pages.yml`, entries, drafts, conflicts    |
| [native-compute.md](native-compute.md)         | What the desktop app runs natively instead of in WebAssembly                                                      |
| [generated-pictures.md](generated-pictures.md) | Generate a picture and Generative fill by the user's own AI provider: endpoints, CORS, what is stored             |
| [version-history.md](version-history.md)       | Local version history: a version per save, retention, the dialog, Preview, Restore, Compare                       |
| [git-folder.md](git-folder.md)                 | Git folders (desktop): a folder's history in git, package folders, generated messages, notes, AI commits          |
| [editors.md](editors.md)                       | Each editor category: scope, sources, acceptance (index; parts in `editors/`)                                     |
| [gladdoc.md](gladdoc.md)                       | `.gladdoc`: the git-friendly Docs format, its codec package, Docs Save As, folder form, CLI and MCP               |
| [gladimage.md](gladimage.md)                   | `.gladimage`: the image editor's git-friendly layered format (PNG per layer + JSON), its codec, CLI and MCP       |
| [gladsheet.md](gladsheet.md)                   | `.gladsheet`: the git-friendly Sheets format, its codec, the merge check, Save As, CLI and MCP                    |
| [music.md](music.md)                           | The music editor: score model, `.gladmusic`, ops, synthesizer, editor (index; parts in `music/`)                  |
| [image-editor.md](image-editor.md)             | The image editor: layers, tools, patch, Edit image, the Image kind                                                |
| [viewers.md](viewers.md)                       | Viewers (e-book, archive, font, email, calendar, notebook, video, 3D), the Other viewers page, more formats       |
| [conversions.md](conversions.md)               | Conversion gaps: text encodings, unknown files and hex, data and subtitle formats, picture, Sheets, Slides, PDF   |
| [help-site.md](help-site.md)                   | Help site (`/help`): pages for every app, format and common conversion, inside the styles site's Astro project    |
| [docs-site.md](docs-site.md)                   | Developer docs (`/docs`): file formats, versions, samples, changelog, CLI, MCP, AI operations, generated          |
| [audio.md](audio.md)                           | The audio editor: waveform edits, effects, tracks, recording, formats                                             |
| [smartart.md](smartart.md)                     | SmartArt: Word's and PowerPoint's diagrams read, edited as an outline and saved                                   |
| [diagrams.md](diagrams.md)                     | Mind maps and flowcharts: the outline and its text, the layouts, editing, files                                   |
| [pptx-mapping.md](pptx-mapping.md)             | PowerPoint files in Slides: what is read, edited, kept and written                                                |
| [docs-pdf-export.md](docs-pdf-export.md)       | PDF and page images from Docs in the browser                                                                      |
| [design-docx-export.md](design-docx-export.md) | A Word file from Design and Slides                                                                                |
| [video.md](video.md)                           | The Video kind: scenes, element times, audio tracks, timeline, sound, HyperFrames                                 |
| [data-film.md](data-film.md)                   | Data to video: a sheet range as an animated chart film (Sheets, CLI, MCP, assistant)                              |
| [photo-film.md](photo-film.md)                 | Photos to photo-first pages, photos and music to a video cut on the beat (Uploads, CLI, MCP, assistant)           |
| [subtitles.md](subtitles.md)                   | Subtitle files and their editor: seven formats kept as they are, conversion, losses, encodings, timing            |
| [cloud-storage.md](cloud-storage.md)           | Google Drive (not switched on): sign-in, open, save back, conflicts; absent without a client id                   |
| [open-api.md](open-api.md)                     | Open in GladOffice from other sites: `/open`, the messages, consent, saving back, threats                         |
| [fly-through.md](fly-through.md)               | Shared scenes and camera stops for decks, videos and websites, six kinds, editing and exports                     |
| [tts.md](tts.md)                               | Offline text to speech: Kokoro v1.1-zh, Chinese and English G2P, Voice lane narration, Insert speech, `tts` op    |
| [translate-offline.md](translate-offline.md)   | Translation on the device: Bergamot with Mozilla's models in Translate document and `gladoffice translate`        |
| [stt.md](stt.md)                               | Speech to text on the device: Whisper with Silero VAD, Transcribe speech to captions, `transcribe` CLI and MCP    |
| [living-photo.md](living-photo.md)             | Living Photo (`FEATURE_LIVING`): a photo that loops (water, clouds, glow), masks, export                          |
| [svg-editor.md](svg-editor.md)                 | The SVG Vector editor: shell, file format, animation, exports, look                                               |
| [svg-bones.md](svg-bones.md)                   | SVG editor: 2D bone animation: bones, binding, IK, exports                                                        |
| [svg-record.md](svg-record.md)                 | SVG editor: a drawing's own script recorded as an animation                                                       |
| [svg-effects.md](svg-effects.md)               | SVG editor: blur and drop shadow, clipping, blend modes, path operations, markers                                 |
| [svg-asset-library.md](svg-asset-library.md)   | SVG asset library: rigged, recolourable assets, standard rigs, swatches, styles, checker                          |
| [gallery-frame.md](gallery-frame.md)           | The gallery frame shared by the template gallery, the image library browser and the SVG assets picker             |
| [scene3d.md](scene3d.md)                       | The 3D editor (Beta, not switched on): scene document, operations, recipes, model library, rendering              |
| [pptx-3d.md](pptx-3d.md)                       | PowerPoint 365 3D models: am3d:model3d, the GLB part, open and save, camera mapping                               |
| [scene3d-embed.md](scene3d-embed.md)           | 3D models in Slides and Design: the model3d element, poster, orbit, PowerPoint, AI ops                            |
| [code-layer.md](code-layer.md)                 | The code layer: a code element's script drawing in a sandboxed frame, seek contract, trust, poster, ops           |
| [map-element.md](map-element.md)               | Maps in Design, Slides, Website & App and Video: the geo pack, projections, lookup, ops                           |
| [leaflets.md](leaflets.md)                     | Folded leaflets: a page's fold, panels and names, guides, print PDF with bleed and marks, the op                  |
| [docs-model3d.md](docs-model3d.md)             | 3D models in Docs: a picture with its model beside it, Word's am3d, Turn, ops                                     |
| [libraries.md](libraries.md)                   | Libraries everywhere: addresses, entry points, the choose rule, insert mode, sound library                        |
| [music-library.md](music-library.md)           | The music library: import, served files, facets, search, preview, view                                            |
| [author-names.md](author-names.md)             | Claude model names as authors (family, version, effort), the `check:author-names` guard                           |
| [assets-sources.md](assets-sources.md)         | Approved content sources for music, sounds and pictures, their conditions, the `check:asset-sources` guard        |
| [motion.md](motion.md)                         | Motion language: effects, style signatures, choreographies, auto-animate (index; parts in `motion/`)              |
| [motion/checker.md](motion/checker.md)         | The motion-quality checker for videos: fails, warnings, thresholds, the template gate                             |
| [sound-effects.md](sound-effects.md)           | Synthesized sounds on slide transitions and effects; PPTX, HTML, AI                                               |
| [template-semantics.md](template-semantics.md) | Template roles, keeping content on a new template, translations                                                   |
| [auto-layout.md](auto-layout.md)               | Auto layout, sizing, constraints and breakpoints for websites                                                     |
| [responsive-web.md](responsive-web.md)         | Responsive website export: sections to flow, nav, motion (prototype)                                              |
| [stylepick.md](stylepick.md)                   | Visual styles: catalogue, picker, restyling documents and templates                                               |
| [i18n.md](i18n.md)                             | Languages, live switching, glossary, translation process                                                          |
| [holidays.md](holidays.md)                     | Public holidays of every country or region: the data of the Dates tool, where it is from, the yearly renewal      |
| [equations.md](equations.md)                   | Equations: the LaTeX subset, LaTeX ↔ OMML ↔ MathML, Word’s look, errors, typing $…$ in Docs                       |
| [fonts.md](fonts.md)                           | Device and GladOffice fonts, one catalogue and picker, embedding                                                  |
| [font-embedding.md](font-embedding.md)         | Fonts embedded on save: docx, pptx, .gladdoc, .glad, SVG list                                                     |
| [ai.md](ai.md)                                 | In-app BYOK agent, operation catalogs, CLI/MCP, authoring prompts                                                 |
| [browser-bridge.md](browser-bridge.md)         | Outside AI harnesses driving the live app: protocol, CLI, extension                                               |
| [ai-acp.md](ai-acp.md)                         | Local agent (ACP): the AI panel on the user's own logged-in coding agent, agent hosts, client, settings           |
| [ai-copy-prompt.md](ai-copy-prompt.md)         | Copy prompt: the AI panel copies a prompt for the user's own MCP-connected AI tool                                |
| [translate-document.md](translate-document.md) | Translate document: a whole document, deck or design with the user's provider; the texts for outside agents       |
| [agent-connector.md](agent-connector.md)       | The local connector: packagings, `gladoffice setup`, install, open files                                          |
| [office-hidden-data.md](office-hidden-data.md) | Inspect document: hidden data and personal information in docx, xlsx and pptx, removal, CLI `inspect` and `clean` |
| [document-info.md](document-info.md)           | Document properties › Info: title, author, subject, keywords, company, category, comments; read, edited, saved    |
| [cli-merge.md](cli-merge.md)                   | `merge`: placeholders, records and repeating table rows (mail merge)                                              |
| [mobile.md](mobile.md)                         | The Android (and later iOS) app: what differs, keys, building                                                     |
| [quality.md](quality.md)                       | Tests, CI, budgets, licensing, release checks                                                                     |
| [accessibility.md](accessibility.md)           | The interface's own accessibility: keyboard, focus, names and roles, the axe scan, screen-reader checks           |
| [doc accessibility](document-accessibility.md) | The accessibility checkers of Docs, Slides, Sheets and PDF, the PDF repairs, and the tags of our PDFs             |
| [site-pages.md](site-pages.md)                 | The static About, Privacy and Licences pages                                                                      |
| [styles-site.md](styles-site.md)               | gladoffice.com/styles: a page per visual style, templates, live previews                                          |

## Strategy: new shell, same engines

GenOffice's format engines (DOCX, PPTX, XLSX and PDF-to-DOCX) are kept. They are large,
well tested and free of React and Electron. The shell and every editor UI are rewritten
in Svelte 5, one editor at a time. React remains only in the Sheets controller and grid.

## Decisions

### Decided by the user (2026-10-08)

1. Prune this repository in place and keep its history and the `upstream` remote.
   Engine packages stay as close to GenOffice as possible, so its updates merge
   (`UPSTREAM.md`).
2. The owner's PDF editor and design editor are imported with their history. GladOffice
   becomes their only source. The owner's vector editor is not merged in the Alpha release. No code is taken from bento.
3. **PDF** is the owner's PDF editor. GenOffice PDF strengths (for example the browser PDF-to-DOCX
   converter) are added to it.
4. **Slides** is a new Svelte editor built on the design editor's canvas, with rich text,
   PPTX import and export through `pptx-engine`, and the design editor's presentation
   templates. It replaced the GenOffice Slides editor, which stayed as a _compatibility
   mode_ for complex PPTX files until the new editor reached parity and was deleted on
   2026-10-11.
5. **Design** (Canva-like) and **Website & App design** are the owner's design editor. Website & App design
   exports pixel-accurate HTML, and with a configured AI key it can also produce
   semantic, responsive code. The GenOffice HTML editor is dropped.
6. **Code & Text** is CodeMirror 6, with a split preview (which can be turned off) for
   Markdown, HTML and SVG. It is also the fallback editor for any text file. The
   GenOffice Markdown editor is dropped.
7. Genspark's AI features and cloud services are removed. The agent core stays. Each
   editor gets an in-app agent panel that uses the user's own key. Outside agents use a
   Node CLI and MCP server (`npx gladoffice`) that read and write files.
8. Templates have AI hooks: generation in the app with the user's key, plus prompts and
   skills so Claude Code or Codex can author templates during development.
9. Theme: two states. The first visit follows the system.
10. Language: the UI is in all 21 languages, including the imported PDF and design
    editors' UI. Template text stays in English, French and Chinese. The language menu opens on
    hover or tap. Switching is live, without a reload.
11. Fonts and OCR data are self-hosted. There are no third-party requests.
12. Packaging: web and PWA first; the first Alpha release is the web app only. The Electron
    desktop comes as Alpha updates, Linux first (`deb` and AppImage), then Windows NSIS (and
    MSIX for the Store) and the macOS `dmg`, unsigned at first (decision 2026-12-27). The `rpm`
    and a Flatpak come in Beta.
13. Spec-driven and test-driven work. KISS. Reuse code and delete what is not needed.
14. Testing ran on one Linux machine until the first push; the GitHub CI jobs, macOS and
    Windows included, start running with it.
15. Commit freely but never push: the owner pushes. The repository `gladoffice/gladoffice` has
    been public since its first push (2026-12-19).

### Decided by the user (2026-10-12 to 2026-10-25)

One line each; the details are in the spec named, and the open questions are in
`TODO.md` → Owner.

- 2026-10-12: every template is remade; the catalogue grows to about 7,750 (later
  10,000–11,000) templates.
- 2026-10-13: templates are served from their own site, `tmpl0.gladoffice.com`
  ([architecture.md](architecture.md) → Templates); catalogue budgets count Brotli
  bytes ([quality.md](quality.md)); 250 of the 3,369 old templates are kept.
- 2026-10-13: templates carry `styles` and fuller tags; a style is a hard search term
  ([template-semantics.md](template-semantics.md)).
- 2026-10-14: Traditional Chinese is generated from Simplified Chinese with OpenCC
  ([i18n.md](i18n.md)); template text is translated into en, fr and zh, then es, ja
  and ko (2026-10-15).
- 2026-10-14: the converter package ships as a public GitHub Release asset.
- 2026-10-15: the name is GladOffice (`gladoffice.com`); one extension, `.glad`, for
  Design, Slides and Website & App; numbered subdomains (`tmpl0`, `font0`, later `img0`,
  `img1`); fonts are served from the fonts site ([architecture.md](architecture.md)).
- 2026-10-15: a privacy page, no cookie banner, contact address
  `contact@gladoffice.com` ([site-pages.md](site-pages.md)).
- 2026-10-15: `gladoffice.com/new/<type>` opens a new document; aliases added
  2026-10-25 ([architecture.md](architecture.md) → New-document links).
- 2026-10-15: keyboard key names follow Microsoft Office in each language.
- 2026-10-16: one control interface serves the in-app AI and outside AI tools (browser
  extension, CLI, MCP); the extension matches only `https://gladoffice.com/*`; a
  connection needs the user's approval on the page ([browser-bridge.md](browser-bridge.md)).
- 2026-10-18: the repository is public; only `main` is pushed; template pictures and
  fonts leave git for release packs.
- 2026-10-20: template pictures move to their own site, `img0` ([architecture.md](architecture.md)
  → Pictures site); one colour per document kind ([shell.md](shell.md)); the editor's
  Design panel changes one design item at a time, no whole-style restyle.
- 2026-10-21: catalogue and search budgets are per category; palettes have no colour
  limit; the gallery's style filter lists every style.
- 2026-10-21: all motion effects, used in templates with per-category shares
  ([motion.md](motion.md)); no Remotion, GSAP or ffmpeg.wasm; video export uses
  WebCodecs with Mediabunny; the SVG editor waits for the Beta release.
- 2026-10-22: shaders use WebGL, not WebGPU; 3D is faked with cards, no GLB.
- 2026-10-22: during feature work, code, unit tests and typecheck only; one build and
  the all-browser E2E run at the end of a block.
- 2026-10-23: an outside AI the user allowed reconnects after a reload in the same tab
  session ([browser-bridge.md](browser-bridge.md)).
- By 2026-10-24: the Alpha release is the web app and PWA only, no desktop or mobile app; the
  launch does not wait for Dot; responsive v2 ships before launch; the LibreOffice
  converter ships, loaded on demand; the PDF editor is rewritten in Svelte before
  launch; tooltips stay native `title`; UI translations get no
  native-speaker review.
- 2026-10-24: no CC-BY assets anywhere (samples, sounds, pictures): CC0, public domain
  or no-restriction only.
- 2026-10-24: classical pieces only from CC0 or public-domain scores, never arranged or
  written by AI; an OMR misreading may be corrected to the same print after two
  independent readings ([music/interchange.md](music/interchange.md) → Classical and public-domain imports).
- 2026-10-24: MP3 export uses rusty_mp3; the music master gets gentle compression by
  default, and imports get a default ensemble mix ([music.md](music.md)).
- 2026-10-24: the template catalogue's per-category cap is 500 KB, not split; a second
  pictures site, `img1`.
- 2026-11-19: a third pictures site, `img2`, takes every new picture and thumbnail (`img0`
  is closed at 98 %); the next font family goes to a second fonts site, `font1`
  ([architecture.md](architecture.md), Pictures site, Fonts site).
- 2027-01-01: a fourth pictures site, `img3`, holds only the thumbnails of the desktop app's
  offline mode ([desktop.md](desktop.md), Offline mode).
- 2026-10-24: about 500 classical pieces before launch (batch 2 paused 2026-10-25).
- 2026-10-25: music editing, the music CLI and MCP, and ABC notation are launch
  requirements; one always-editable score; tempo shown in the transport.
- 2026-10-24: a classical piece must be first published in 1930 or earlier, by a
  composer dead at least 70 years; 2026-10-25: hard orchestral pieces may use a
  public-domain piano version ([music.md](music.md)).
- 2026-10-25: Beta release: a singing voice (no CC-BY-SA dictionaries), `.gladsound`
  documents ([sound-effects.md](sound-effects.md)), MuseScore `.mscz`, clean-room
  ([music/cli-and-acceptance.md](music/cli-and-acceptance.md) → Beta release).
- 2026-10-25: owner decisions on the open questions: auto-animate never touches manual
  transitions; chart reveal delay keeps counting from the last category (as PowerPoint);
  g1238 is fixed locally; the 10 flagship websites stay; the 973-template motion re-flow
  stays; `deco: divider` stays; the Gregorian year in es/fr stays; the 4 romanised
  Japanese templates get Japanese text; a "whole file stays original" translation record
  is allowed; gallery cards keep English names; the near-ground cut-out runs on a sample
  first; music keeps `#C2185B`; gig-poster is remapped to another print style; Sheets
  keeps Export CSV only; the deploy has a `404.html`; the AI may set font width and
  variable axes; `apply_template` re-applied the template style when keeping content (since 2026-12-11 it
  refuses a document with content);
  the 1,100 library pieces are re-balanced for the compressed master; classical pieces
  are reviewed on one listening page per batch. All 49 parity `drop?` rows are dropped
  ([parity/README.md](parity/README.md)).
- 2026-10-25: release names: the first public launch (web app and PWA) is the Alpha
  release, `1.0.0-alpha.N`; the next one is the Beta release, `1.0.0-beta.N`; `1.0.0` is
  the first stable version. Never "v1", "version 1" or "version 2" for releases; stores
  that need numbers use `0.1.x`, `0.9.x` and `1.0.0` ([architecture.md](architecture.md)
  → Releases and version numbers).
- 2026-10-25: the template panel's "apply to every page, keeping content" re-applies the
  template's style the same way as AI `apply_template` (one shared code path).
- 2026-10-25: classical pieces for the Alpha release come only from ready machine-readable
  encodings under CC0, a Public Domain dedication, MIT or BSD; pieces that would need OMR move
  to the Beta release. The 35 batch 1 pieces already converted from OMR stay, subject to the
  owner's listening review.
  Owner's picks for OMR before the Alpha release: Vivaldi's Spring (RV 269/I) and the
  Toreador Song; Offenbach's Can-can uses the CC0 encoding of the anonymous 1862 piano version
  (an anonymous 1862 print is public domain without the arranger's death date); Verdi's Brindisi
  uses Mutopia's Public Domain encoding of N. Toledo's 1857–1869 piano transcription (the
  transcriber's death date is unverified; protection would need him alive after 1955).
- 2026-10-25: the MPL-2.0 MTX decoder's source offer is the NOTICE.md pointer to its path in the
  public repository.
- 2026-10-25: no cut-outs from complex grounds; free-standing pictures are generated on a
  transparent or plain ground; the near-ground bulk run is cancelled (only g20995, g3032 and
  g5131 take its cut-outs) ([IMAGES.md](../../packages/templates/IMAGES.md) → Cut-outs).
- 2026-10-25: an OMR'd classical piece is checked bar by bar against an independent typeset
  encoding, which may be CC BY or CC BY-SA because it is only a local reference: it is never
  shipped or copied, and every correction is read from the public-domain print.
- 2026-10-25: a translation of an auto-layout website or app may be taller than the original
  text; it fits when the export at 1280, 768 and 390 px shows no overflow or clipping.
- 2026-10-25: licences for users: templates are MIT and the code Apache-2.0 (owner decision,
  2026-11-28), plus an additional permission that works made with GladOffice's templates, pictures, icons, music and sounds may be used
  for any purpose, including commercial use, without attribution or licence notices; pictures CC0; icons MIT (Phosphor);
  fonts OFL or Apache; music pieces (original and classical) CC0. A Licences & credits page
  (`/licenses`) states this and names GenOffice (by Genspark) as attribution. The former
  brand and the internal project names never appear in public
  notices or UI: their unreleased code is GladOffice code (Apache-2.0).
- 2026-10-26: Jev (TypeSafe's decision model) is removed completely, from the app, the
  desktop app, the CLI and MCP and the development tools; decisions are answered by the
  user's own chat model only ([ai.md](ai.md), In-app agent, Decisions).
- 2026-10-28: the user's own AI harness reaches GladOffice two ways, the browser path
  (extension) and the desktop path; what users must be able to install is the local
  agent connector (MCP server and `bridge-host`), packaged in the desktop app, as a
  standalone installer without Node, and as the npm package for developers, with one
  `gladoffice setup`. The `gladoffice` command line as a product is optional. Ready in
  the Alpha release; the desktop app's connector part is prepared too
  ([agent-connector.md](agent-connector.md)).

- 2026-10-28: exported websites and mobile apps have a light and a dark colour scheme; the
  page follows the visitor's system and has a small toggle that remembers the choice.
  Only colours switch, pictures never. Other kinds export one scheme; in the editor any
  document can preview the other scheme and be turned dark or light in one step
  ([editors/design-styles.md](editors/design-styles.md), Light and dark colours; [stylepick.md](stylepick.md) 5.10).

- 2026-10-28: every style of the picker has a two-to-three-sentence description (what it
  looks like, where it comes from, what it suits) in English, French, Simplified Chinese,
  German, Spanish, Japanese, Korean, Portuguese and Italian, zh-TW generated; the template
  gallery's style window shows it for the style under the pointer or focus and in the
  lightbox; other languages show none ([stylepick.md](stylepick.md) 7.2, [editors/design-styles.md](editors/design-styles.md),
  Style picker).

- 2026-10-31: a template committed with English `EN: ` placeholders in its French and
  Chinese catalogue metadata is listed in `packages/templates/translations/pending-meta.json`
  until translated; the template validator rejects an unlisted placeholder and a listed
  template with none left ([template-semantics.md](template-semantics.md), Translations).

- 2026-10-31: a template translation records a short hash of the source of every item it
  covers, so fixing a template's own text marks exactly those items stale in every
  language; the validator warns with the counts, and stale items go to translators as
  jobs of their own ([template-semantics.md](template-semantics.md), Translations, Source
  hashes and stale translations). The same holds for the name, description and tags in a
  template's own `i18n`, in every language it holds (`i18n.<lang>.source`, left out of
  the files the builds serve).

- 2026-11-12: js-binary-schema-parser (MIT, through gifuct-js) is accepted, and so is
  Mediabunny (MPL-2.0) for the Video viewer and any other use of the same unmodified copy
  Slides ships: MPL-2.0 asks only that changes to its own files be published, and we make
  none (NOTICE.md; `tools/check-licenses.mjs`).

- 2026-11-17: the 124 classical scores from PDMX stay in the music library: each is
  individually marked CC0 (16 carry the Public Domain Mark 1.0) by its MuseScore uploader, and
  the CC BY 4.0 of the PDMX compilation does not reach an individual CC0 work. The rights
  review is in `ASSET-MODIFICATIONS.md` (PDMX rights review); PDMX stays credited. The sources
  the owner has approved are listed in [assets-sources.md](assets-sources.md), and
  `bun run check:asset-sources` fails for a music, sound or picture record that names another.

- 2026-12-02: codecs. The browser's and the system's own encoders come first. GladOffice
  bundles one encoder of its own, AAC-LC from fdk-aac-free 2.0.3 (Fedora's tree with
  HE-AAC removed, unmodified; encoder only, LC only), built to WebAssembly by
  `tools/aac-wasm/`. It loads only where the browser cannot encode AAC, for MP4 sound and
  M4A ([video.md](video.md), 4 › MP4 sound is AAC). FFmpeg's AAC encoder was rejected
  (LGPL, larger). The Fraunhofer licence travels with the binary and the source is offered
  (NOTICE.md).

- 2026-12-02 (the coordinator, after the `.gladaudio` format review): the version is read
  first and a newer minor's unknown entries, extensions, source shapes and values are
  tolerated, the project read-only with no edit possible; one limits table for the reader and
  the writer, 2 GiB an entry, a 24-hour timeline, the decoded size at the project's rate and
  channels; `extensions` on sources and labels; a sound kept only when it reads back the same,
  a video never; reader warnings shown on open; folder saves keep files they did not write;
  existing git folders get new `.gitattributes` lines (docs/format/gladaudio.md).

- 2026-12-03 (the coordinator, after the `.gladaudio` Codex review): in a 1.0 folder a file
  outside `media/` the reader does not know (a note) is left alone with an `unknown_entry`
  warning; the ZIP form stays strict (docs/format/gladaudio.md, The package). The length of
  a mix is no format limit: the operations that mix the whole timeline refuse one past 4 GiB
  ("This project is too long to mix in memory"), and the project still opens and edits.
  Codex round 2: in a project folder GladOffice owns only `mimetype`, `project.json` and
  `media/<hash>.<ext>`, and never reads, writes, removes or commits any other file (this
  replaces the note warning); one check before every write refuses a newer project and one
  whose version cannot be read, and passes only a target that is not there; one limits table
  and one ZIP reader for every reader, which counts only the sounds `project.json` names.

- 2026-12-06/07: one AI at a time: this app's AI, an outside AI over the live connection, or
  none; outside clients' approvals last the page load only (replacing 2026-10-23), and the
  MCP server never connects again by itself ([ai.md](ai.md), One AI at a time;
  [browser-bridge.md](browser-bridge.md), Approval).

### Decided by the agent (change if you disagree)

- **Package manager.** Bun workspaces (`bun.lock`; user decision, 2026-10-11; npm before
  that). Vite, Vitest and Playwright still run on Node. The imported pnpm projects are
  converted; `workspace:*` becomes `*`.
- **Toolchain.** Stay on Vite 7 with `@sveltejs/vite-plugin-svelte` 6. The imported design
  editor used Vite 8; it is moved down. A Vite 8 upgrade is a separate later step.
- **TypeScript.** `typescript` is 6.0.x (`~6.0.3` in every `package.json`; typescript-eslint,
  knip and svelte-check do not accept 7 yet, so they keep using it). The plain `tsc --noEmit`
  checks run on TypeScript 7 (the native compiler, `@typescript/native`, started with
  `tools/tsgo.mjs`); the two `.mjs` tool checks (`tsconfig.tools.json` at the root and in
  `packages/templates`) stay on TypeScript 6. Details and the lint set-up:
  [quality.md](quality.md) (Type checking and lint).
- **Editor isolation.**
  - Docs, Sheets, PDF, Design and Slides run in same-origin editor frames. This keeps their global CSS and `window.*` bridges
    contained.
  - The other editors and the viewers mount directly in the shell page. Docs keeps its frame
    because embedded fonts, metrics, note formatting and document CSS have frame-scoped state.
    Its Svelte controller receives an injected host; moving that editor into the shell requires
    scoping those remaining shared states.
- **Directory names.** `apps/web` is the shell. `apps/docs`, `apps/sheets`, `apps/pdf`,
  `apps/code`, `apps/music`, `apps/audio`, `apps/svg`, `apps/subtitles` and `apps/scene3d` are
  editors. Design, Website & App, Video and Slides are `packages/artboard` with its templates in
  `packages/templates`; Image is `packages/image-editor`. The viewers are `packages/viewer-*`.
- **Home categories, in order:** Document, Spreadsheet, Presentation, Design, Website & App,
  Video, PDF, Image, SVG Vector, Code & Text, Music & Scores, Audio, 3D, then Other
  viewers/editors (with the Subtitle editor) and Tools (with Batch convert; [tools.md](tools.md)).
- **Storage model.** Every editor works on files.
  - Design, Website & App and Slides documents are saved as `.glad` (an artboard JSON
    project) or exported.
  - Recent files and recovery copies live in IndexedDB, through `@gladoffice/platform`.

## Phases

The phase ledger with status and next command is in [`/TODO.md`](../../TODO.md).

| Phase | Deliverable                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------- |
| 0     | Specs, `AGENTS.md`, removal of the Electron, Genspark cloud and dead code; build and E2E still green            |
| 1     | Svelte 5 shell; Docs, Sheets, Slides and the old PDF mounted unchanged; existing E2E ported and green           |
| 2     | Code & Text (CodeMirror 6) replaces the Markdown and HTML editors                                               |
| 3     | The owner's PDF editor replaces GenOffice's; it gains GenOffice's browser conversions; 21 languages             |
| 4     | Design (the owner's design editor) in the shell; template gallery on Home; self-hosted fonts; AI template hooks |
| 5     | Website & App design category with HTML export                                                                  |
| 6     | Docs UI rewritten in Svelte (Tiptap and docx-engine unchanged)                                                  |
| 7     | Sheets chrome in Svelte around Univer                                                                           |
| 8     | New Slides on the artboard canvas with rich text and PPTX import and export                                     |
| 9     | In-app agent panels; CLI and MCP without cloud or Electron                                                      |
| 10    | Electron desktop packaging (NSIS, `dmg`, `deb`, AppImage); CI on Linux, macOS and Windows                       |

## PDF agent

- [PDF agent](pdf-agent.md) defines the catalog, input checks, protected sources and tail-only run undo.
- [Manual redaction scope](pdf-redaction-text-scope.md) defines exact Unicode terms and bounded annotation cleanup.
- [PDF digital signatures](pdf-digital-signatures.md) defines when a signature is valid, revocation evidence, signing and the private key's lifetime.

## Current integration and acceptance references

- [Current handover and local acceptance commands](../HANDOVER.md)
- [Agent surface and RPC](agent-rpc.md)
- [Shared AI session and streaming contract](ai-session-runtime.md)
- [Local attachment reader contract](ai-local-attachments.md)
- [Reusable Docs writer controller](docs-writer-controller.md)
- [Docs line boxes and layout-time fields](docs-layout-fields.md)
- [Docs: showing Word files faithfully](docs-word-fidelity.md)
- [Docs pagination: a page made of pieces](docs-page-pieces.md)
- [Docs: vertical text](docs-vertical-text.md)
- [Docs: reference-manager citations](docs-citation-fields.md)
- [Phone dialogs](narrow-editor-dialogs.md)
- [Sheets agent](sheets-agent.md)
- [Sheets action parity and one-step undo](sheets-priority-parity.md), with the
  [parity test coverage map](sheets-parity-test-inventory.md) and
  [chart Quick Layout parity](sheets-chart-parity.md)
- [Code & Text, Design and Slides agent surfaces](agent-editors.md)
- [Native atomic-save contract](desktop-atomic-save.md)
- [Linux native notice inventory](desktop-native-notices.md)
- [Desktop verification gates](desktop-verification.md)
- [Desktop file access and launch files](desktop-file-access.md)
- [Desktop network access](desktop-network.md)
- [Phone remote for a slide show](phone-remote.md) (desktop app)
- [Publish a website](publish-site.md) to Cloudflare or a GitHub repository
- [Sign in to publish](publish-sign-in.md): GitHub and Cloudflare in the browser, in place of a token
- [Website content](site-content.md): a published website's articles, edited in its repository
- [Native compute](native-compute.md)

## Provider retirement

[Retired hosted-provider source cleanup](ai-provider-retirement.md) specifies direct-provider defaults, fail-closed selection and compatibility boundaries.
