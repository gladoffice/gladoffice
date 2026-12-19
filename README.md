<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice: Free online & offline office suite + AI

**One free office to rule them all. No account, no tracking**

Open-source office suite in the browser (desktop apps to follow), purely static & local.
Optional AI with your own API key, or Claude / Codex / other AI subscription through MCP.

GladOffice opens, edits and saves Word, Excel, PowerPoint and PDF files, and makes designs,
websites, videos, music, pictures and vector drawings, all in one browser tab. Your files
are processed on your own device. The site is static files: there is no GladOffice server
that sees your documents, no account and no analytics.

- Use it: **<https://gladoffice.com>** (also installable as an app, below)
- Source: <https://github.com/gladoffice/gladoffice> (public since 2026-12-19)
- Style library: <https://gladoffice.com/styles> · Guides to the apps and formats:
  <https://gladoffice.com/help> · For developers and AI agents: <https://gladoffice.com/docs>
- Status: **pre-alpha** (`1.0.0-alpha.0`; the Alpha will be `1.0.0-alpha.1`). Expect
  rough edges; keep copies of important files. See [Release status](#release-status).

GladOffice is based on GenOffice by Mainfunc, Inc. (Apache-2.0); see
[Licence and credits](#licence-and-credits).

## What's inside

### Editors

| Editor         | What it does                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document       | Word-compatible documents (.docx, .docm, .dotx); .doc, .odt and .rtf through the converter; opens Apple Pages                                         |
| Spreadsheet    | Excel-compatible workbooks with formulas and charts (.xlsx, .xlsm, .xls, .ods, .csv, .tsv); opens .xlsb, Numbers                                      |
| Presentation   | PowerPoint-compatible decks with animations (.pptx, .ppsx, .ppt, .odp); opens Keynote                                                                 |
| PDF            | Read, edit, annotate, fill forms, sign, recognise scanned text; convert to .docx, .pptx, .xlsx                                                        |
| Design         | Social posts, flyers, posters, resumes, invitations, business cards (.glad; PNG, JPG, PDF, SVG); opens Visio and Publisher files                      |
| Website & App  | Responsive websites, landing pages and app screens, exported as HTML                                                                                  |
| Video          | Animated and motion-graphics videos with a timeline, music, sound effects and voice (MP4, WebM, GIF)                                                  |
| Image          | Photo editing with layers, masks, brushes, retouching, text and animation (PNG, JPEG, WebP, AVIF, GIF, PSD, TIFF; opens HEIC, JPEG XL and camera RAW) |
| SVG Vector     | Vector drawings, icons and animations with bones (SVG; PNG, Lottie, MP4, GIF)                                                                         |
| Code & Text    | Plain text, Markdown, HTML, data files and source code                                                                                                |
| Music & Scores | Compose, arrange and auto-accompany scores; MusicXML, MIDI, ABC; export audio or PDF                                                                  |
| Audio          | Record, cut, clean up and mix sound (MP3, WAV, M4A, FLAC, Ogg, Opus)                                                                                  |

### Viewers

E-books (EPUB, MOBI, AZW3, FB2, CBZ), archives (ZIP, 7z, tar, gz), fonts, email (.eml,
.msg), calendars and contacts (.ics, .vcf), Jupyter notebooks, videos, 3D models (glTF,
OBJ, STL), DjVu and XPS documents, CAD drawings (DXF), and a hex view for any other file.
Each viewer's Save As converts the file where it can (for example an e-book to PDF or
DOCX).

### In every app

- **Batch convert** converts many files at once, to one format for all or a format per
  type.
- **Version history**: every save keeps a local copy (the last 20 of each document); File ›
  Version history… previews or restores one, and in Document and PDF compares it with the
  current file.
- **Commands** (Ctrl+K, ⌘K on a Mac) reaches new documents, open, save, tabs, theme and
  language from the keyboard, and the interface works without a mouse (a skip link, F6
  between the top bar and the editor, Tab order, Escape).
- The interface is in **21 languages** and switches without a reload; light and dark
  themes follow your system until you choose one.

### On-device AI (no account, no key)

These run on your device. Their models and data come from gladoffice.com the first time you
use them; what they process stays on your device.

- **Remove background**, Select subject and Blur Background in pictures (U²-Net)
- **Smart fill**: remove objects and blemishes in the image editor (MI-GAN)
- **Smart Upscale & Enhance** and **Smart Denoise** in the image editor (Real-ESRGAN,
  NAFNet)
- **Text recognition (OCR)** for scanned PDFs and pictures (Tesseract data for 21 languages)
- **Offline text to speech** in Chinese and English, for the Video editor's voice lane and
  the Audio editor (Kokoro)

### AI assistant (optional)

Every AI control stays hidden until you choose a provider in AI settings. AI edits are
ordinary edits that Undo takes back. Four ways:

- **Your own API key**: Anthropic, OpenAI, Google Gemini, DeepSeek, OpenRouter or any
  OpenAI-compatible endpoint. Requests go straight from your browser to that provider,
  only after you press Use these settings, Test connection or Send.
- **A coding agent on your computer (ACP)**: the AI panel runs on an agent you installed
  and logged in to, so its own subscription pays: Codex (through `codex-acp`), GitHub
  Copilot CLI, Cursor CLI, OpenCode, Kimi Code, or any other agent that speaks ACP. Local
  agents are off until you turn them on in the browser extension's settings (or, later, the
  desktop app); use only agents whose terms allow a third-party app (Claude subscriptions
  do not). The extension is not in the browser stores yet; see
  [Command line and MCP](#command-line-and-mcp-connect-claude-codex-and-other-agents).
- **Copy prompt**: for subscriptions that no other app may drive. Each AI action copies a
  short prompt instead of sending anything; paste it into your own AI tool, which edits the
  open document through the GladOffice MCP server.
- **Your AI tool through MCP**: Claude Code, Codex, Cursor, Gemini CLI and other MCP
  clients work on files on disk, or in the document you have open, through the GladOffice
  connector (see [Install](#install)).

### Libraries

All made for GladOffice or taken from CC0 and public-domain sources (see
[Licence and credits](#licence-and-credits)):

- about **12,300 templates**: presentations, websites, mobile apps, videos, posters,
  resumes, social posts and more, most with their text in English, French, Spanish,
  Chinese, Japanese and Korean; the ones for a coming holiday move up as it nears
- about **1,100 visual styles**, each with its own page on the style site
- about **44,900 images** in the image library: pictures, textures, decorations, graphics,
  logos and patterns
- about **10,900 SVG assets**: symbols, objects, people, animals, nature, buildings and
  vehicles, some rigged to walk or run on their own skeleton
- **101 sound effects** and about **3,400 music pieces** (about 1,290 originals and 2,100
  restored public-domain classics), plus about 200 scores for videos

## Privacy

GladOffice is a static site on Cloudflare with no server code of its own. The documents
you open, create and edit stay on your device; recent files, settings and recovery copies
are kept in your browser's storage (IndexedDB) and are never synced. There are no
accounts, tracking cookies, analytics or ads. Fonts, templates, pictures, music and the
document converter come only from our own domain (gladoffice.com and its own
subdomains), never from third parties. The only requests to anyone else are the ones you
start: the AI assistant goes to the provider you configured, and only after you press Use
these settings, Test connection or Send (a local agent or your own AI tool talks to its
own provider, as it always does); embedded content you add yourself (a video or a map)
loads in the editor only after you press Preview, while a site you export loads its embeds
as usual. API keys stay in memory unless you choose to remember them on this device.
The desktop app, once released, checks for and downloads new versions from the project's
GitHub releases as your update setting allows, and its first run asks for that setting
before any check. The command line and MCP server download a picture from an http(s)
address only when you (or your agent) wrote that address in a spec or op. The full text is
at <https://gladoffice.com/privacy>.

## Install

### Web app (PWA)

Open <https://gladoffice.com>. Nothing to install: each editor downloads the first time
you open it. To use it offline and in its own window, choose **Download & storage** in
the top bar, or your browser's Install button. The light install downloads each part the
first time you use it and keeps it for offline use; the full install downloads everything
at once, including the converter for older formats, OCR and background removal.

### Desktop app (coming)

The first Alpha release is the web app. The desktop app (Electron) follows as later Alpha
releases: Linux first (an AppImage and a `.deb`), then Windows and macOS once their code
signing is in place. Packages will be on the
[Releases page](https://github.com/gladoffice/gladoffice/releases). The desktop app works
offline, including the converter for older formats, text recognition and Remove
background; templates, the image library, GladOffice fonts, spelling dictionaries and the
Smart Denoise model load from our sites when first used. How it is built and packaged:
[docs/spec/desktop-electron.md](docs/spec/desktop-electron.md).

### Command line and MCP (connect Claude, Codex and other agents)

The `gladoffice` npm package (Node 22.12 or newer) reads, creates, edits, checks and
converts documents from the command line, and serves the same commands as an MCP server.
One command connects every coding agent and browser it finds on your computer:

    npx -y gladoffice setup            # undo with: npx -y gladoffice setup --remove

Or with the install script, which checks for Node and runs the same setup:

    # macOS, Linux
    curl -fsSL https://gladoffice.com/connector.sh | bash
    # Windows PowerShell
    irm https://gladoffice.com/connector.ps1 | iex

To add the MCP server to one agent by hand:

    claude mcp add --transport stdio gladoffice -- npx -y gladoffice mcp    # Claude Code
    npx -y gladoffice mcp install codex                                     # Codex
    npx -y gladoffice mcp install all     # also cursor, gemini, copilot, opencode, windsurf

Other MCP clients take `{ "command": "npx", "args": ["-y", "gladoffice", "mcp"] }`.

- **Files on disk**: the agent uses tools such as `docs_apply`, `sheet_apply`,
  `slides_apply`, `design_apply`, `pdf_apply`, `convert` and `render`.
- **The document you have open**: install the GladOffice browser extension (or, later,
  use the desktop app); the agent then calls `live_status` and `live_connect`, and the page
  asks you once to allow it. The extension is not in the browser stores yet: build it
  (`bun run --filter @gladoffice/extension build`), load `apps/extension/dist/dev-chrome/`
  unpacked in Chrome (Developer mode › Load unpacked) or `dist/dev-firefox/` as a temporary
  add-on in Firefox, and run `npx -y gladoffice setup` once.

Commands, tools and options: [packages/cli/README.md](packages/cli/README.md). The setup
page for people who are not developers: <https://gladoffice.com/connector>.

## Developing

Requirements: Node 22.12+ (24 recommended), Bun 1.4+, and for the spreadsheet engine Rust
stable with the `wasm32-unknown-unknown` target and `wasm-bindgen-cli` 0.2.114.

    git clone --filter=blob:none https://github.com/gladoffice/gladoffice
    cd gladoffice
    bun install
    bun run assets:fetch     # template pictures, hosted fonts and model files (not in git)
    bun run dev              # Vite dev server

Run `bun install` and `bun run assets:fetch` again after each pull. `packs.json` pins the
pictures, fonts and model files to packs on the `assets-*` releases of
[gladoffice/assets](https://github.com/gladoffice/assets); the
first fetch downloads about 8.5 GB, and other clones on the same machine reuse it.

    bun run build            # spreadsheet WASM, then the static site in dist/
    bun run build:web        # the static site only
    node tools/check-web-build.mjs
    bun run typecheck:all
    bun run test:affected    # the tests your change needs (-- --run runs them)
    bun run test:all

Bun is the package manager; Vite, Vitest and Playwright run on Node. Use
`bun run <script>`, never `bun test`. End-to-end tests and CI tiers are described in
[docs/testing/e2e.md](docs/testing/e2e.md) and [docs/testing/ci.md](docs/testing/ci.md).
Serve `dist/` over HTTP(S), not as files; headers and caching are in
[apps/web/STATIC-HOSTING.md](apps/web/STATIC-HOSTING.md). The desktop build is in
[docs/spec/desktop-electron.md](docs/spec/desktop-electron.md).

Before changing anything, read:

- [AGENTS.md](AGENTS.md): rules for every contributor, human or agent (spec and test
  first, licences, no third-party requests at runtime)
- [docs/HANDOVER.md](docs/HANDOVER.md): the state of the project and why it is built
  this way
- [docs/spec/README.md](docs/spec/README.md): the specifications, and
  [docs/spec/map.md](docs/spec/map.md) for where common changes go
- [TODO.md](TODO.md): open work for Alpha, Beta and Stable
- [docs/format/README.md](docs/format/README.md): the `.glad` and `.gladmusic` file formats
  (preview), for programs and agents that read or write them

## Licence and credits

- **GladOffice's code is Apache-2.0** ([LICENSE-APACHE](LICENSE-APACHE)), including the
  files that come from GenOffice; those we changed say `Modified by GladOffice.` after their
  SPDX line. [LICENSE](LICENSE) explains what is under which licence,
  [UPSTREAM.md](UPSTREAM.md) names the upstream baseline, and [NOTICE](NOTICE) carries
  GladOffice's and GenOffice's attribution (Copyright 2026 Mainfunc, Inc.).
- **Third-party code** keeps its own licences, listed in
  [THIRD-PARTY-NOTICES.txt](https://gladoffice.com/licenses/THIRD-PARTY-NOTICES.txt) (made
  by each build from what it ships) and on the Licences & credits page,
  <https://gladoffice.com/licenses>. The code is under permissive licences (MIT, BSD,
  Apache-2.0, ISC, zlib and similar), the weak copyleft MPL-2.0 (among others the
  LibreOffice converter, Mediabunny and resvg) and the FDK AAC licence (the AAC encoder);
  the desktop app's spelling dictionaries keep their own licences.
- **Content.** Templates are MIT ([packages/templates/LICENSE](packages/templates/LICENSE)).
  Pictures are CC0-1.0. Music library scores are CC0-1.0; the synthesizer, instrument
  parameters and sound-effect recipes are Apache-2.0 with the code. The text that appears
  only on our websites (style descriptions, Help articles) is CC BY-SA 4.0; prompts to
  copy are CC0-1.0. Outside material comes only from CC0,
  public-domain or no-restriction sources ([docs/spec/assets-sources.md](docs/spec/assets-sources.md));
  never CC-BY or CC-BY-SA. Fonts keep their own licences (mostly SIL OFL 1.1). Changes to
  copied assets are recorded in [ASSET-MODIFICATIONS.md](ASSET-MODIFICATIONS.md).
- **Your works are yours.** [LICENSE](LICENSE) adds a permission: documents, slides,
  sites, videos and music you make with GladOffice's templates, pictures, icons, music and
  sounds may be used for any purpose, commercial included, without attribution or licence
  notices.

GladOffice is an independent project, not affiliated with Microsoft, Adobe or any other
company. Product names are used only to describe file format compatibility.

## Release status

GladOffice is in **Alpha**. The first public release (`v1.0.0-alpha.1`, 2026-12-19) is the
web app with its PWA install, and the command line and MCP connector. Later Alpha releases
add the desktop app (Linux first, then Windows and macOS once signed); the browser
extension is not in the browser stores yet. It has not yet been
used by many people, and compatibility with Office files has gaps. Keep backups of
documents that matter. Known limits include: Save As into another format drops the undo
history; the Document app paginates some documents differently from Word; parts of the
Spreadsheet app's interface do not yet follow the dark theme.

**Beta** (`1.0.0-beta`) is planned to bring:

- an Android app
- the 3D editor (its viewer for glTF, OBJ and STL is already in Alpha)
- Living Photo (still photos that loop)
- more templates, styles and library assets, and fixes from Alpha reports

The full list is in [TODO.md](TODO.md).

**Reporting problems.** Open an issue at
<https://github.com/gladoffice/gladoffice/issues> with the GladOffice version (About),
your browser or operating system, the steps, and if possible a small file that shows the
problem (remove anything private first). Questions and suggestions are welcome in issues
too, or by email to contact@gladoffice.com. Please report security problems privately as
described in [SECURITY.md](SECURITY.md), not in a public issue.
