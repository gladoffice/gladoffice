<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice: Free online & offline office suite + AI

**One free office to rule them all. No account, no tracking**

Open-source office suite in the browser and on the desktop, purely static & local.
Optional AI with your own API key, or Claude / Codex / other AI subscription through MCP.

GladOffice opens, edits and saves Word, Excel, PowerPoint and PDF files, and makes designs,
websites, videos, music, pictures and vector drawings, all in one place. Your files
are processed on your own device. The site is static files: there is no GladOffice server
that sees your documents, no account and no analytics.

- Use it: **<https://gladoffice.com>** (also installable as an app, below)
- Desktop app for Linux, Windows and macOS (test builds):
  [Releases](https://github.com/gladoffice/gladoffice/releases)
- Command line and MCP server: `npx gladoffice`
  ([npm](https://www.npmjs.com/package/gladoffice))
- Source: <https://github.com/gladoffice/gladoffice>
- Style library: <https://gladoffice.com/styles> · Guides to the apps and formats:
  <https://gladoffice.com/help> · For developers and AI agents: <https://gladoffice.com/docs>
- Status: **Alpha** (`1.0.0-alpha.1`). Expect rough edges; keep copies of important files.
  See [Release status](#release-status).

GladOffice is based on GenOffice by Mainfunc, Inc. (Apache-2.0); see
[Licence and credits](#licence-and-credits).

## What's inside

### Editors

| Editor         | What it does                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Document       | Word-compatible documents (.docx, .docm, .dotx) with tracked changes, equations and mail merge; .doc, .odt and .rtf through the converter; opens Apple Pages |
| Spreadsheet    | Excel-compatible workbooks with formulas, charts and PivotTables (.xlsx, .xlsm, .xls, .ods, .csv, .tsv); opens .xlsb, Numbers                                |
| Presentation   | PowerPoint-compatible decks with animations, presenter view and talks recorded as video (.pptx, .ppsx, .ppt, .odp); opens Keynote                            |
| PDF            | Read, edit, annotate, fill forms, sign, check accessibility, recognise scanned text; convert to .docx, .pptx, .xlsx                                          |
| Design         | Social posts, flyers, folded leaflets, posters, resumes, invitations, business cards (.glad; PNG, JPG, PDF, SVG); opens Visio and Publisher files            |
| Website & App  | Responsive websites, landing pages and app screens, exported as HTML, Astro or Hugo; websites publish to your own GitHub repository or Cloudflare account    |
| Video          | Animated and motion-graphics videos with a timeline, music, sound effects and voice (MP4, WebM, GIF)                                                         |
| Image          | Photo editing with layers, masks, brushes, retouching, text and animation (PNG, JPEG, WebP, AVIF, GIF, PSD, TIFF; opens HEIC, JPEG XL and camera RAW)        |
| SVG Vector     | Vector drawings, icons and animations with bones (SVG; PNG, PDF, Lottie, MP4, GIF); opens Illustrator .ai files                                              |
| Code & Text    | Plain text, Markdown, HTML, data files and source code                                                                                                       |
| Music & Scores | Compose, arrange and auto-accompany scores; guitar and bass tablature; MusicXML, MIDI, ABC; opens MuseScore files; export audio or PDF                       |
| Audio          | Record, cut, clean up and mix sound (MP3, WAV, M4A, FLAC, Ogg, Opus)                                                                                         |
| Subtitles      | Edit, time, check and convert subtitles beside their video (.srt, .vtt, .ass, .ssa, .sbv, .ttml, .lrc)                                                       |

In Presentation, Design, Website & App and Video, **Living Photo** makes a still photo move in a
seamless loop: water waves, clouds drift, and the subject stays still.

### Viewers

E-books (EPUB, MOBI, AZW3, FB2, CBZ), archives (ZIP, 7z, tar, gz), fonts, email (.eml,
.msg), calendars and contacts (.ics, .vcf), Jupyter notebooks, videos, 3D models (glTF,
OBJ, STL), DjVu and XPS documents, CAD drawings (DXF), and a hex view for any other file.
Each viewer's Save As converts the file where it can (for example an e-book to PDF or
DOCX).

### In every app

- **Batch convert** converts many files at once, to one format for all or a format per
  type, and can run a saved recipe of steps on each.
- **Tools**: calculator, QR codes (make and read), time zones, timer and stopwatch, a calendar with
  public holidays and date sums, units, and text tools.
- **Version history**: every save keeps a local copy (the last 20 of each document); File ›
  Version history… previews or restores one, and in Document, PDF and Code & Text compares it with
  the current file.
- **Accessibility check** in Document, Spreadsheet, Presentation and PDF, with fixes; Document,
  Presentation and Design write tagged PDF.
- **Commands** (Ctrl+K, ⌘K on a Mac) reaches new documents, open, save, tabs, theme and
  language from the keyboard, and the interface works without a mouse (a skip link, F6
  between the top bar and the editor, Tab order, Escape).
- The interface is in **21 languages** and switches without a reload; light and dark
  themes follow your system until you choose one.

### On-device AI (no account, no key)

These run on your device. Their models and data come from our own site the first time you
use them; what they process stays on your device.

- **Remove background**, Select subject and Blur Background in pictures (U²-Net)
- **Smart fill**: remove objects and blemishes in the image editor (MI-GAN)
- **Smart Upscale & Enhance** (Real-ESRGAN) and, in the image editor, **Smart Denoise**
  (NAFNet)
- **Text recognition (OCR)** for scanned PDFs and pictures (Tesseract data for 21 languages)
- **Speech to text**: transcribe a video or a recording, or dictate in Document (Whisper)
- **Offline text to speech** in Chinese and English, for the Video editor's voice lane and
  the Audio editor (Kokoro)

### AI assistant (optional)

Every AI control stays hidden until you choose a provider in AI settings. AI edits are
ordinary edits that Undo takes back. The assistant works in every editor; with your own key you
can also translate a whole document with its layout kept, and with some providers generate
pictures. Four ways to connect:

- **Your own API key**: Anthropic, OpenAI, Google Gemini, DeepSeek, OpenRouter or any
  OpenAI-compatible endpoint. Requests go straight from your browser to that provider,
  only after you press a button that says so, such as Test connection, Send, Translate or Generate.
- **A coding agent on your computer (ACP)**: the AI panel runs on an agent you installed
  and logged in to, so its own subscription pays: Codex (through `codex-acp`), GitHub
  Copilot CLI, Cursor CLI, OpenCode, Kimi Code, or any other agent that speaks ACP. Local
  agents are off until you turn them on, in the browser extension's settings or in the
  desktop app; use only agents whose terms allow a third-party app (Claude subscriptions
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

- about **13,000 templates**: presentations, websites, mobile apps, videos, posters,
  resumes, social posts and more, most with their text in English, French, Spanish,
  Chinese, Japanese and Korean; the ones for a coming holiday move up as it nears
- more than **1,100 visual styles**, each with its own page on the
  [style site](https://gladoffice.com/styles)
- about **44,900 images** in the image library: pictures, textures, decorations, graphics,
  logos and patterns
- about **12,000 SVG assets**: symbols, objects, people, animals, nature, buildings and
  vehicles, some rigged to walk or run on their own skeleton
- **over 1,000 sound effects** and about **3,760 music pieces**: about 1,390 originals, 200 scores
  for videos and 2,170 public-domain classics

## Privacy

GladOffice is a static site on Cloudflare with no server code of its own. The documents
you open, create and edit stay on your device; recent files, settings and recovery copies
are kept in your browser's storage (IndexedDB) and are never synced. There are no
accounts, tracking cookies, analytics or ads. Fonts, templates, pictures, music and the
document converter come only from our own domain (gladoffice.com and its own
subdomains), never from third parties. The only requests to anyone else are the ones you
start: AI goes to the provider you configured, and only when you press the button that uses
it, such as Use these settings, Test connection, Send, Translate or Generate (a local agent or
your own AI tool talks to its own provider, as it always does); embedded content you add
yourself (a video or a map) loads in the editor only after you press Preview, while a site you
export loads its embeds as usual; publishing a website, and editing its articles afterwards, talks
to GitHub or Cloudflare with your own account; and signing a PDF with a timestamp sends a fingerprint of
the signature to the timestamp server you name. API keys stay in memory unless you choose to remember them on this device.
The desktop app checks for and downloads new versions from the project's GitHub releases as
your update setting allows, and its first run asks for that setting before any check. The
command line and MCP server download a picture from an http(s) address only when you (or your
agent) wrote that address in a spec or op; what a command needs and the package does not hold,
such as templates or text recognition data, comes from our own sites. The full text is at
<https://gladoffice.com/privacy>.

## Install

### Web app (PWA)

Open <https://gladoffice.com>. Nothing to install: each editor downloads the first time
you open it. To use it offline and in its own window, choose **Download & storage** in
the top bar, or your browser's Install button. The light install downloads each part the
first time you use it and keeps it for offline use; the full install downloads everything
at once, including the converter for older formats, OCR and background removal.

### Desktop app (Linux, Windows and macOS, test builds)

Download it from the [Releases page](https://github.com/gladoffice/gladoffice/releases/latest):

- **Linux (x64)**: `GladOffice-linux-amd64.deb` for Ubuntu 22.04, Debian 12 and newer (it can
  add our apt repository, so the system keeps the app current), or
  `GladOffice-linux-x86_64.AppImage` for other systems.
- **Windows 10 and 11 (x64)**: `GladOffice-windows-x64-setup.exe`. The installer is **not
  signed yet**, so Windows SmartScreen warns about it: choose **More info**, then **Run
  anyway**. Download it only from the Releases page.
- **macOS 13 and newer (Apple silicon)**: `GladOffice-macos-arm64.dmg`. It is **not signed
  yet** either: open it once, close the warning, then choose System Settings › Privacy &
  Security › **Open Anyway**. It tells you about a new version but does not install it itself.

The desktop app adds:

- files that open and save in place, straight from the file manager, and updates when you
  allow them
- a **quick bar** on a global shortcut, and a **Convert with GladOffice** entry in the menus of
  the file managers that take one (not GNOME Files)
- a **phone remote** for slide shows: a phone on the same network shows the notes and turns
  the slides
- **larger AI models** to download for some of the on-device tools
- **publishing a website** to your Cloudflare account, and signing in to GitHub or Cloudflare
  instead of pasting a token
- **git folders**: Version history can keep every save of a document as a commit in a folder
  of yours
- offline use: opening, editing, converting older formats, text recognition and Remove
  background work without a network. Templates, the image library, GladOffice fonts, spelling
  dictionaries, the Smart Denoise model and the speech to text models load from our sites when first used, or all at
  once with Settings › **Download for offline use**

How to check a download: [docs/spec/desktop.md](docs/spec/desktop.md#verifying-a-download).
How the app is built: [docs/spec/desktop-electron.md](docs/spec/desktop-electron.md).

### Command line and MCP (connect Claude, Codex and other agents)

The `gladoffice` npm package (Node 22.12 or newer) reads, creates, edits, checks and
converts documents from the command line, and serves the same commands as an MCP server. On
Linux (glibc), Windows and macOS it also installs native code for AVIF, MP3 and Trace image.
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
- **The document you have open**: use the desktop app, or install the GladOffice browser
  extension; the agent then calls `live_status` and `live_connect`, and the page
  asks you once to allow it. The extension is not in the browser stores yet: build it
  (`bun run --filter @gladoffice/extension build`), load `apps/extension/dist/dev-chrome/`
  unpacked in Chrome (Developer mode › Load unpacked) or `dist/dev-firefox/` as a temporary
  add-on in Firefox, and run `npx -y gladoffice setup` once.

Commands, tools and options: [packages/cli/README.md](packages/cli/README.md). The setup
page for people who are not developers: <https://gladoffice.com/connector>.

## Developing

Requirements: Node 22.15+ (24 recommended), Bun 1.4+, and for the spreadsheet engine Rust
stable with the `wasm32-unknown-unknown` target and `wasm-bindgen-cli` 0.2.114.

    git clone --filter=blob:none https://github.com/gladoffice/gladoffice
    cd gladoffice
    bun install
    bun run assets:fetch     # template pictures, hosted fonts and model files (not in git)
    bun run dev              # Vite dev server

Run `bun install` and `bun run assets:fetch` again after each pull. `packs.json` pins the
pictures, fonts and model files to packs on the `assets-*` releases of
[gladoffice/assets](https://github.com/gladoffice/assets), which also holds the sources of the
templates and the music library; the first fetch downloads about 8.6 GB, and other clones on the same machine reuse it.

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
- [docs/FORKING.md](docs/FORKING.md): take GladOffice, or only one of its editors, and make it
  your own product
- [docs/HANDOVER.md](docs/HANDOVER.md): the state of the project and why it is built
  this way
- [docs/spec/README.md](docs/spec/README.md): the specifications, and
  [docs/spec/map.md](docs/spec/map.md) for where common changes go
- [TODO.md](TODO.md): open work for Alpha, Beta and Stable
- [docs/format/README.md](docs/format/README.md): the `.glad` and `.gladmusic` file formats
  (preview), for programs and agents that read or write them

## Licence and credits

- **GladOffice's code is Apache-2.0** ([LICENSE](LICENSE)), including the files that come
  from GenOffice; those we changed say `Modified by GladOffice.` after their SPDX line.
  [NOTICE.md](NOTICE.md) explains what is under which licence and carries GladOffice's and
  GenOffice's attribution (Copyright 2026 Mainfunc, Inc.); [UPSTREAM.md](UPSTREAM.md) names
  the upstream baseline.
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
- **Your works are yours.** [NOTICE.md](NOTICE.md) adds a permission: documents, slides,
  sites, videos and music you make with GladOffice's templates, pictures, icons, music and
  sounds may be used for any purpose, commercial included, without attribution or licence
  notices.

GladOffice is an independent project, not affiliated with Microsoft, Adobe or any other
company. Product names are used only to describe file format compatibility.

## Release status

GladOffice is in **Alpha**: the web app with its PWA install, the command line and MCP
server, and test builds of the desktop app for Linux, Windows and macOS are public. The
Windows and macOS builds are not signed yet, and the browser extension is not in the browser
stores yet.

GladOffice has not been used by many people yet, and compatibility with Office files has
gaps. Keep backups of documents that matter. Known limits include: Save As into another
format drops the undo history; the Document app paginates some documents differently from
Word. Each version's changes and limits are on the
[Releases page](https://github.com/gladoffice/gladoffice/releases).

**Beta** (`1.0.0-beta`) is planned to bring:

- an Android app
- the 3D editor (its viewer for glTF, OBJ and STL is already in Alpha)
- more templates, styles and library assets, and fixes from Alpha reports

The full list is in [TODO.md](TODO.md).

**Reporting problems.** Open an issue at
<https://github.com/gladoffice/gladoffice/issues> with the GladOffice version (About),
your browser or operating system, the steps, and if possible a small file that shows the
problem (remove anything private first). Questions and suggestions are welcome in issues
too, or by email to contact@gladoffice.com. Please report security problems privately as
described in [SECURITY.md](SECURITY.md), not in a public issue.
