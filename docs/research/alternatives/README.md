<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice and its alternatives

Comparison tables of GladOffice's editors against the best-known alternatives, written on
2026-11-24 at the owner's request. One file per category; this page gives the overview and
the method.

## Overview

| Category         | GladOffice editor                                      | Compared with                                                                                                                                                                                    | GladOffice leads on                                                                                                                                                         | GladOffice lags on                                                                                                                   | Table                                  |
| ---------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| Office suite     | the whole app                                          | Microsoft 365, Google Workspace, LibreOffice, ONLYOFFICE, WPS Office, GenOffice, ibisOffice, Ely Office, Puter, Collabora Online, CryptPad                                                       | No account or tracking; local files; web, PWA and desktop from one code base; BYOK AI and MCP; libraries                                                                    | Collaboration; maturity; mobile and macOS apps; Office fidelity proven by few users                                                  | [office-suite.md](office-suite.md)     |
| Creative suite   | Design, Website & App, Video, Image, SVG, Music, Audio | Adobe Creative Cloud, Affinity, Canva, ArtCraft                                                                                                                                                  | Free, open, no account; office and creative work in one app; CC0 assets usable for any purpose                                                                              | Generative AI; professional depth; collaboration                                                                                     | [creative-suite.md](creative-suite.md) |
| Documents        | Document                                               | Word, Google Docs, LibreOffice Writer, WPS Writer, ibisOffice Document, ElyDoc, Puter Documents, Collabora Writer, CryptPad Document                                                             | Privacy; web without sign-in; local version history; BYOK AI                                                                                                                | Pagination fidelity; collaboration; mail merge in the UI                                                                             | [documents.md](documents.md)           |
| Spreadsheets     | Spreadsheet                                            | Excel, Google Sheets, LibreOffice Calc, WPS Spreadsheets, ibisOffice Spreadsheet, ElyTable, Puter Spreadsheet, Collabora Calc, CryptPad Sheet                                                    | Privacy; web without sign-in; BYOK AI                                                                                                                                       | Dark theme gaps; no macro runtime; collaboration                                                                                     | [spreadsheets.md](spreadsheets.md)     |
| Presentations    | Presentation                                           | PowerPoint, Google Slides, Keynote, Canva, WPS Presentation, Slidev, Presenton, reveal.js, Prezi, ibisOffice Presentation, ElyShow, Puter Presentation, Collabora Impress, CryptPad Presentation | Animations incl. Morph and auto-animate; Fly-through camera kinds (Platformer, 3D model, Depth road, 3D space, 2D canvas); video and HyperFrames export; templates; BYOK AI | Collaboration; no built-in picture generation; no nested topic tree (camera stops, jumps and auto-arrange are in progress for Alpha) | [presentations.md](presentations.md)   |
| Design           | Design                                                 | Canva, Figma, Adobe Express, Penpot                                                                                                                                                              | No account; local files; large free template and CC0 picture library                                                                                                        | Collaboration; brand kits; generative pictures                                                                                       | [design.md](design.md)                 |
| Website & App    | Website & App                                          | Webflow, Framer, Wix, Figma Sites                                                                                                                                                                | Free; static export the user owns; works offline                                                                                                                            | No hosting, CMS, domains, e-commerce or custom code                                                                                  | [website-app.md](website-app.md)       |
| Video & motion   | Video                                                  | After Effects, CapCut, Canva video, Remotion, HyperFrames, FilmCraft                                                                                                                             | Templates, music, TTS and 3D in one free editor; HyperFrames and Remotion export; no telemetry                                                                              | Footage editing (cutting, keying, grading); free keyframes                                                                           | [video-motion.md](video-motion.md)     |
| PDF              | PDF                                                    | Acrobat, Foxit, Smallpdf, Stirling-PDF, LibreOffice Draw, PdfCraft, ElyPDF, Puter PDF                                                                                                            | Local processing; OCR, redaction, signatures and Office conversion for free; sandboxed form scripts                                                                         | XFA forms; collaboration                                                                                                             | [pdf.md](pdf.md)                       |
| Image            | Image                                                  | Photoshop, Photopea, GIMP, PhotoCraft, Puter Photo Studio                                                                                                                                        | Layers, masks, adjustment layers and PSD round trip in a free web app without ads; on-device AI fill                                                                        | Depth against Photoshop; RAW only as preview; no CMYK; no generative fill from a prompt                                              | [image.md](image.md)                   |
| SVG vector       | SVG Vector                                             | Illustrator, Inkscape, Affinity, VectorCraft, Graphite, SVGator, SVG-Edit, LottieFiles                                                                                                           | Animation with bones and Lottie export; rigged asset library; safe SVG import                                                                                               | Print and prepress; depth of drawing tools                                                                                           | [svg-vector.md](svg-vector.md)         |
| Code & text      | Code & Text                                            | VS Code, Sublime Text, Notepad++                                                                                                                                                                 | Zero install, no telemetry; Markdown and CSV hand-off to Docs and Sheets                                                                                                    | Not an IDE: no language servers, debugger, terminal, git or extensions                                                               | [code-text.md](code-text.md)           |
| Music (notation) | Music                                                  | MuseScore Studio, Sibelius, Flat.io                                                                                                                                                              | Web without sign-in; accompaniment and harmonizer; CC0 library; AI and MCP                                                                                                  | Engraving depth; sampled sound; tablature; MuseScore import                                                                          | [music-notation.md](music-notation.md) |
| Audio            | Audio                                                  | Audacity, Adobe Audition                                                                                                                                                                         | Web without install; offline TTS; sound effects                                                                                                                             | Spectral editing; plug-ins                                                                                                           | [audio.md](audio.md)                   |

## Method

- **Rows.** Every table has the same rows, then a few rows for its category:
  open source / licence; price; web version; PWA; desktop app; mobile app; account
  required; works offline; where files live; privacy (telemetry, ads, AI training);
  security (do a stranger's file's scripts or macros run, and in what sandbox); main
  formats; the category rows; AI features and bring-your-own-key; templates and assets;
  languages; the "Changes and versions" group (next bullet); collaboration; notable limits.
- **Changes and versions.** A small sub-heading row of that name, in bold, sits just above
  Collaboration and groups the rows below it with the same names in every table:
  - **Review: tracked changes & comments (stored in the file).** Suggestions, tracked
    changes and comments kept inside the document, so they travel with the file. The row
    appears only where it applies (office suite, documents, spreadsheets, presentations,
    PDF). Comments that exist only in a vendor's cloud (Canva, Figma, Adobe Express) are
    cloud review and are described under Collaboration.
  - **Version history: restore earlier saves (in the app).** The app's or the cloud's own
    list of earlier versions of a file, which the user can open and restore. GladOffice
    keeps the last 20 saves of each file on the device (200 MiB for all files together), in
    every editor; preview and restore work everywhere, and compare with the current
    version only in Document and PDF (`docs/spec/version-history.md`).
  - **Version control: git-friendly diff & merge (file format).** Whether the product's
    own native format is text that git can diff and merge cleanly. It is about the file
    format, not about git features inside the app. "Yes" means plain text made for it;
    "Partly" means text that git can read but that rewrites itself on save or is not made
    for merging; "No" means a ZIP package, a binary file or a cloud-only document. The
    GladOffice cells of this row state the owner's format decisions of 2026-11-24, not all
    of them in the code yet: `.gladdoc` for Document (Alpha), the folder form of `.glad` for
    Design, Presentation, Website & App and Video, `.gladmusic` for Music, a git-friendly SVG
    save with an "Optimized SVG" export for SVG Vector (Alpha). `.gladsheet` for Spreadsheet
    is still a prototype and reads "planned (prototype)"; the Image layered folder is planned
    for Beta.
- **Fly-through** (added 2026-11-28). A group of rows in the Presentations table, and one row
  each in Website & App and Video, compares continuous-camera features: a camera that moves
  through one scene behind a whole deck, page or video (GladOffice's fly-through,
  [spec](../../spec/fly-through.md)). In these rows "No" means we found no such feature in the
  product's own help or documentation on the day of the check; add-ins, plug-ins and custom
  code are not counted. A GladOffice feature that is being built on its own branch (the Fixed
  camera kind, zoom reveal, camera stops, click-a-board jump, board shapes, shared background
  layers, auto-arrange, flights between any two slides, slide links to first, last, next,
  previous and N) is written "in progress (Alpha)" until its branch merges. The Design table has
  no such row because Design has no fly-through in Alpha.
- **Collaboration.** Only real-time co-editing, sharing and cloud review. Comments and
  tracked changes stored in the files are in the Review row, and "through git" is in the
  Version control row.
- **GladOffice column.** Always first, describing the Alpha as it is on the
  `motion/batch37` branch, from the specs (`docs/spec/`), `README.md`, the shell registry
  (`apps/web/src/shell-registry.ts`) and the generated conversion lists
  (`packages/platform/src/conversions.json`). Gaps are stated plainly: Alpha, no
  collaboration, no mobile app yet (an Android build is planned for Beta), desktop app for
  Windows and Linux only (macOS planned for Beta).
- **Other columns.** From web searches and vendor or project pages read on 2026-11-24.
  Each file lists its sources. Prices are US list prices unless noted and change often;
  where sources disagreed, the cell says so. Long-standing facts that were not re-checked
  that day (for example a licence that has not changed in years) are written without a
  source and may need a check before they are quoted outside.
- **Unknowns.** "?" means we could not confirm the fact; "(?)" after a value means the
  value is likely but not confirmed. Nothing in a "?" cell should be read as a no.
- **Facts and estimates** (added 2026-12-03). A cell states facts. Where a value is our own reasoning (for
  example the download size of a web port that does not exist), the cell or the note says
  'estimate' and gives its basis. 'Measured' means a byte count of a public file fetched on the
  date given; 'vendor' and 'claim' mean the project's own statement, not checked by us.
- **Templates / assets** (added 2026-12-03). Each table with a templates, assets or library row gives
  published COUNTS where a vendor states them, with the date and the source in the file's Sources.
  The row's name carries the date of the counts, 3 December 2026; "today" in a cell is that day.
  The form is "free: N (account and licence terms) · paid: M": free means usable without paying
  (the cell says if an account is needed); "?" means the vendor publishes no number or no free
  and paid split. A few counts are ours, made by counting listings or files on the date given, and
  say so. A free tier's terms are part of the cell: an account, an online-only editor, and whether
  its output is watermarked (for example Canva Free marks premium elements with a criss-cross
  watermark until they are bought; Adobe Express marks or blocks the export of premium content in a
  free design); where the pages we read do not mention watermarks, the cell does not say there is
  none. GladOffice's libraries are free, carry no watermarks, need no account and work offline;
  its templates are MIT, and its pictures, SVG assets and music are CC0 or public domain. Its counts
  are the owner's audit of 2026-12-03, taken after the import branches queued for the next build,
  and the table in [office-suite.md](office-suite.md) says which numbers are not on the branch yet.
  The big commercial suites (Canva, Adobe, Microsoft) hold far larger paid libraries; GladOffice's
  lead is among free, open-source and offline tools, and in CC0 licensing: its pictures, SVG assets
  and music may be used for any purpose without attribution. The free parts of Canva, Pixabay and
  Pexels (both owned by Canva) and Adobe Stock are not CC0: each has its own licence. Counts are not
  comparable one to one: a template can be a whole deck, a page or a size variant, and no vendor
  we read says how it counts.
- **Tone.** Facts only, no ranking. "Leads" and "lags" in the overview are relative to the
  alternatives in the same table, not absolute judgements.
- **Added 2026-12-03.** ibisOffice, Ely Office (both Rust apps on GPUI), Puter, Collabora Online and
  CryptPad in the office tables; ElyPDF and Puter PDF in PDF; Puter Photo Studio in Image; Graphite,
  SVGator, SVG-Edit and LottieFiles in SVG vector; Penpot in Design. ibisOffice, Ely Office and Puter
  were read from shallow clones (files only, nothing built or run); every project also through the
  GitHub API, its README and release notes, pricing and product pages, and the byte sizes of public
  static files, that day.
- **Scope.** GenOffice, the upstream GladOffice is based on, appears in the office-suite
  table as a compared product (owner decision, AGENTS.md). ArtCraft's apps are added where
  one exists for a category and has a usable release (PhotoCraft, VectorCraft, FilmCraft,
  PdfCraft); apps listed as "in development" are named in the notes only.
