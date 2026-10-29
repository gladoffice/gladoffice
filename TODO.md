<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

Updated 2026-10-28. Status: the Alpha release is the web app (with the PWA), the browser extension and the agent connector; the music editor is being finished; push and deploy wait for the owner to create the GitHub repository and the Cloudflare projects.

Three releases, each a `##` section: Alpha (`1.0.0-alpha.N`, the first public launch), Beta (`1.0.0-beta.N`) and Stable (`1.0.0`); see `docs/spec/architecture.md` → Releases and version numbers. Under each, the `###` groups are always, in this order: Not started, In progress, Waiting on the owner, Waiting on Codex quota, Waiting on Claude quota, Done. One line per item: `- [ ] text (date)`, optionally followed on the same line by `— spec: …`, `report: …`, `branch: …`, `commit: …`; details go into specs, reports and commits, not here. Owner decisions to take start with "Decide:". This file is the source of `.status/status.js` (`tools/todo-status.mjs`, run by the git hooks). Rules: [`AGENTS.md`](AGENTS.md); background: [`docs/HANDOVER.md`](docs/HANDOVER.md); owner decisions: [`docs/spec/README.md`](docs/spec/README.md). The detailed ledger before 2026-10-25: `git show archive/ledger-20261025:TODO.md` (older: `archive/ledger-20261011`).

**No push, no deploy.**

## Alpha release

### Not started
- [x] Search lexicon: add the ~341 tag concepts the catalogue gained since the C imports (`lexicon-concepts.mjs` finds them; `lexicon/concepts.json` was left unchanged by the C and D imports) with names in the 24 lexicon languages, after this round of templates (owner, 2026-10-29); done 2026-10-29: 341 new concepts in `concepts.json` (304 needed terms, 37 already had them), names and search terms in 25 languages, coverage 100 % per language incl. zh-TW; the translator was a Claude Sonnet subagent because the Codex quota was used up (AGENTS.md, owner decision 2026-10-29) — spec: docs/spec/template-semantics.md — commit: c0192961d6
- [ ] Texture-aware contrast in the designed scheme: with textures counted (`tileColour`), 7 website and app templates fall just below AA in their own scheme, mostly nav or step labels on a textured band (4.1–4.3 : 1): mobile-app-lane-keeper-g31540, website-chamak-circle-g31406, website-dvor-pogody-g31351, website-muma-denghui-g31712, website-ngao-rim-na-g31619, website-sen-no-yorimichi-g31667, website-casa-em-barro-g31378 (dark only); fix their inks or texture opacity (Codex Sol xhigh) (2026-10-29) — spec: docs/spec/stylepick.md#510-light-and-dark-schemes-owner-decision-2026-10-28 — report: packages/templates/reports/color-scheme-check.json
- [ ] A template for every day of the year (366 with 29 February): per day the most international, most popular holiday or observance (UN international days, world days, major religious and cultural holidays; movable ones such as Easter, Lunar New Year, Eid, Diwali and Thanksgiving by their rule, listed apart); an occasion vocabulary (id, fixed date `MM-DD` or the rule, names in the lexicon languages) so search finds templates by occasion name and by date ("12-25", "Dec 25", "12月25日"); map existing templates to occasions first (an alias/occasion entry instead of a new template where one fits), then make the missing ones in the Codex pool: one website template per day for now; no strongly political days (national/independence days, war and political memorials); every movable holiday of the list gets its own website template too; the UN days stay (Human Rights Day, Anti-Corruption Day, UN Day); on days without a strong international observance pick the one best known internationally (US-only small days are fine when they are the best known); verify every date before making; draft list of the 366 days and the movable holidays in `../plans/366-days-draft.md` (owner, 2026-10-28; Alpha) Made like the other pool rows: the same design prompt (RULES, TASTE.md, same-style reference screenshots), 1-3 `styles`, looks, tags, the occasion (or sport) id with its aliases, and Sol translations. — spec: docs/spec/template-semantics.md — in progress 2026-10-28: final list `plans/366-days.md` (366 fixed days + 34 movable, verified by Sol; draft kept), occasion vocabulary, `occasions` field and search by name and date on next (names and search terms in 24 languages by Sol, dates per language from the locale data); 8 existing websites tagged; 392 occasion website rows queued first in the codex-d pool (110 reused held style rows, 282 new; style pairs rated by Sol, fit >= 4 only: `plans/366-pairs.md`); 2026-10-29 (owner): one primary website per occasion in a mainstream style that fits its theme; 15 meme, crude or parody styles carry `novelty: true` in the stylepick data and are the primary only on the 7 occasions marked `humorous: true` (April Fools' Day, Festivus…); the coordinator's review (`plans/occasion-primary-review.md`) kept 306 primaries, restyled 24 unstarted rows and added 70 primary rows (g33784-g33855, minus g33839 and g33850) at the front of the pool; the old rows stay as secondaries; New Year's Day has no gaudy-livestream template: the made g33501 is reworked in place into a Chinese New Year livestream site (CNY's secondary; rework row g33501r first in the queue; Dot's translations of g33501 are not applied)
- [ ] Style site: an occasions section once the every-day websites exist: a page per occasion (`/days/<MM-DD>` and the movable ones by id, per language like the style pages) with name, date, description, aliases and its templates (each opening the app with `/new?template=<id>&lang=<lang>`), a 366-day calendar page, and "today's occasion" on the site's home page; same Astro app and search as the style pages (owner, 2026-10-28) — spec: docs/spec/styles-site.md
- [ ] Look `hand-drawn` search terms: once feat/codex-d (commit 50b533ae0d) is on next, add `packages/templates/looks/pending/hand-drawn.json` (zh and 23 more languages, Codex Sol xhigh) to `looks/i18n/<lang>.json` and to the lists of `stylepick/data/look-labels.json`, rebuild the lexicon, delete the file (2026-10-28) — spec: docs/spec/template-semantics.md#styles-and-looks
- [x] Idle prefetch costs mobile users data: on Home with no clicks the shell downloads ~21 MB in 90 s (all editors, wasm, 525 requests, measured on a local preview without wasm compression). Prefetch only on unmetered connections (Save-Data off, `navigator.connection` not cellular/metered), on metered/Save-Data connections prefetch only the editor this browser used last or most (local history only, never sent anywhere) and nothing on a first visit, plus the existing hover/touch prefetch; unmetered connections keep prefetching all editors; keep offline use working once an editor was opened; measure before/after (owner, 2026-10-28) — spec: docs/spec/shell.md — report: research-20261028/ranuts-document.md — done 2026-10-28: metered = Save-Data, cellular, 2G/3G, or a coarse pointer without a connection type (owner); Home over 90 s, Chromium, uncompressed local build: unmetered 431 requests / 39.7 MB (unchanged; before, a cellular connection without Save-Data did the same), metered first visit 127 / 7.2 MB (no editor code: Home, template shelf, fonts, shell precache), metered returning with Docs used 233 / 13.5 MB

- [ ] Agent connector: `gladoffice setup` and `setup --remove` (native host, MCP entries, skill, command shim; precedence desktop > standalone > npm; JSON report) (2026-10-28) — spec: docs/spec/agent-connector.md#setup
- [ ] Agent connector, Alpha install by command: `install.sh` (curl | bash) and `install.ps1` as GitHub Releases assets, checking Node ≥ 22.12 then running `npx -y gladoffice@<version> setup`; no standalone build, installers or signing in Alpha (owner, 2026-10-28) — spec: docs/spec/agent-connector.md#alpha-scope
- [ ] Agent connector: download page `gladoffice.com/connector` in every page language (translations: Sol) (2026-10-28) — spec: docs/spec/site-pages.md#connector-page
- [ ] Agent connector: extension popup detects a missing, refusing or outdated connector and offers the download and `npx gladoffice setup`; update `apps/extension/STORE.md` (still says `npx gladoffice mcp install`); new popup strings to Sol (2026-10-28) — spec: docs/spec/agent-connector.md#browser-path-install-flow
- [ ] Agent connector: open-file rule: `open_check`/`open_status` in the protocol, page bridge answer, extension fan-out, relay and desktop endpoint, `path` on `file_open`/`document_mark_saved`, refusal `file_open_in_app` in the CLI writer, `open_in_app_unsaved` on reads (2026-10-28) — spec: docs/spec/agent-connector.md#open-files
- [ ] Agent connector: skill update (setup, open files) and the test that every command, op, MCP tool and error code SKILL.md names exists (2026-10-28) — spec: docs/spec/agent-connector.md#the-skill
- [ ] Agent connector, desktop preparation: `gladoffice-connector` sidecar, `--connector`/`--mcp` forwarding, Connect AI agents in the AI settings dialog (strings to Sol); released with the desktop app (2026-10-28) — spec: docs/spec/agent-connector.md#desktop-app
- [ ] QA: a small Alpha trial with a few real users for one or two weeks after the deploy (2026-10-25)
- [ ] First push, after this round of templates and Dot's package D are merged and the owner has created the empty repo (owner decisions, 2026-10-29): keep the history — run git filter-repo on a fresh mirror (never the working repo) to drop `packages/templates/assets/img/`, `packages/templates/assets/src/` and `packages/fonts/hosted/` from every commit and replace the internal names (GladOffice, GladOffice PDF, Artboard, SVG Editor) in file contents and commit messages; measured 2026-10-29: main's history without those paths is about 1.0 GB (template JSON 0.48 GB, other template data 0.24 GB, code and docs 0.21 GB), largest file 33 MB; template WebP pictures (4.3 GB) and hosted fonts (0.37 GB) go to release packs pinned by `packs.json` (rebase and repack `feat/assets-packs`); editor-bundled fonts and OCR data (~60 MB) stay in git; PNG originals and source zips (~18 GB) are not published — a private Cloudflare R2 bucket plus an external drive, together with a full-history git bundle; add a check that rejects pictures and font files in new commits; templates stay in this repo (split only if the history nears 3–4 GB) — branch: feat/assets-packs
- [ ] First GitHub CI run, including macOS and Windows (2026-10-18)
- [ ] Final `build:web`, `check-web-build` and all-browser E2E, once at the end (2026-10-25)
- [ ] `SECURITY.md` names `contact@gladoffice.com` once Email Routing works (2026-10-25)
- [ ] After the deploy: check the style thumbnails on the real template site; `curl -I` the converter chunks and open a .doc online (2026-10-23) — spec: docs/spec/architecture.md#build-and-hosting

### In progress

### Waiting on the owner

- [ ] Publish the `gladoffice` npm package under the `alpha` dist-tag, needed for `npx gladoffice setup` (2026-10-28) — spec: docs/spec/architecture.md#releases-and-version-numbers
- [ ] Listen to classical batch 2 (87 ready encodings now imported; owner verdicts can follow, the 26 with note differences first) and export the verdicts: `../music-library/classical/top500/listen/index.html` (2026-10-25)
- [ ] Listen to classical batch 1 (144 ready encodings now imported; owner verdicts can follow; 3 cross-checked OMR pieces still excluded pending listening) and export the verdicts: `../music-library/classical/top200/listen/index.html` (2026-10-25)
- [ ] Try the music editor's touch note dragging and long press on a real phone (2026-10-25)
- [ ] Create the empty public repository `gladoffice/gladoffice`, check `gh auth status`, then ask for the push (2026-10-18)
- [ ] Cloudflare Pages for the style site: `styles` (`dist-styles/`) and `thumb0` (`dist-styles-thumb/`), built with `GLADOFFICE_STYLES_THUMBS_URL=https://thumb0.gladoffice.com/`, after the picture and font sites (2026-10-28) — spec: docs/spec/styles-site.md#build-and-hosting
- [ ] Cloudflare Pages: `font0`, `img0`, `img1`, `tmpl0`, the main site; deploy in this order (2026-10-24) — spec: docs/spec/architecture.md#build-and-hosting
- [ ] Cloudflare: Email Routing for `contact@gladoffice.com`; turn off all optional analytics (2026-10-15)
- [ ] The production server adds a `Cross-Origin-Resource-Policy` header to `/web-present*` (2026-10-24)
- [ ] Upload the converter package `convert/` to a GitHub Release; review the LibreOffice wording on the About page (2026-10-23)
- [ ] Provide a key for one AI provider and test the in-app AI end to end (DeepSeek or OpenRouter) (2026-10-24)
- [ ] Try the Claude Code connection: MCP file mode and live mode (2026-10-24)
- [ ] Manual checks: native saving in Chrome/Edge, Safari (macOS, iOS) (2026-10-15)
- [ ] Check the top-bar language menus' open/close motion by hand in real Safari; headless WebKit skips `topbar-motion.spec.ts` (2026-10-27)
- [ ] Check in PowerPoint: hand-drawn lines, SVG fills, empty picture frames, new transitions and animations (2026-10-22)
- [ ] When there is time, listen to the comparison page of all synthesized sounds and mark each OK or redo (2026-10-24)

### Waiting on Codex quota

### Waiting on Claude quota

### Done
- [x] Page textures in the other scheme: a page's or shape's procedural texture follows the colour under it (base by role, marks keep their place between the base and black or white, tile retinted by its PNG palette; designed tile untouched), picture fills count as pictures, the web export writes both tiles behind `data-gc-set`, the contrast check counts a texture as its tile's mean colour; 2684 templates, texture-aware check: 2402 pass both before (90 fail light, 201 dark), 2671 after (11 light, 6 dark) (2026-10-29) — spec: docs/spec/editors.md#light-and-dark-colours-design-and-slides-exported-websites-and-apps — report: packages/templates/reports/color-scheme-check.json — commit: 4c4123636e
- [x] Style descriptions: 2-3 sentences for each of the 1,106 picker styles (what it looks like, origin, what it suits), written and fact-checked by Codex Sol xhigh (32 corrected, none left in doubt; `data/descriptions/check-report.json`), translated by Codex Sol into fr, zh, de, es, ja, ko, pt, it (zh-TW generated); static buckets per language; the gallery's style window shows the description of the hovered or focused style and in the lightbox; other languages show none (2026-10-28) — spec: docs/spec/stylepick.md, docs/spec/editors.md — branch: feat/style-descriptions
- [x] Template colours readable in both schemes: Codex Sol xhigh fixed 897 website and app templates (inks moved onto role colours, on-accent labels onto ground or surface, small role adjustments); `scheme-check.ts <id…>` checks single templates; 2684 templates: 2677 pass both (was 1784), 6 fail as light, 4 in dark (7 left: 3 gold CTAs where no role reads in both sets, outlined or 7 % decorative numerals, chart wedges whose backdrop the check misreads) (2026-10-28) — spec: docs/spec/template-semantics.md#light-and-dark-owner-decision-2026-10-28 — report: packages/templates/reports/color-scheme-check.json — commit: af84bf44c3
- [x] App deep links: `?lang=<code>` switches and saves the interface language, `/new?template=<id>` makes a document from the template; both leave the address; redirects and the service worker keep the query (owner, 2026-10-28) — spec: docs/spec/shell.md#deep-links-owner-decisions-2026-10-28 — branch: feat/styles-site
- [x] Style site `styles.gladoffice.com` (`apps/styles-site`, Astro): a page per style in 10 languages wearing the style's own colours and fonts in one of ten compositions, a live exported website at the top, all its templates linking into the app; search island; renders cached in `apps/styles-site/.cache` (owner, 2026-10-28) — spec: docs/spec/styles-site.md — branch: feat/styles-site
- [x] Style vocabulary from the owner's reference sheet of web-design styles: Chinese search terms (便当盒布局, 拟物主义, 复古互联网, 千禧未来主义, 拼贴风, 像素游戏风, 手绘插画风, 网页粗野主义, 杂志编辑风, 黑色科技…), English search terms beyond the names (`i18n/en.json` of styles and looks, an `en` lexicon shard loaded by Latin queries), their equivalents in 23 languages (Codex Sol xhigh); three new styles `immersive-3d` (3D immersive), `editorial` (Editorial design), `dark-tech` (Dark tech minimal) with definitions in 6 languages, names in 25, keywords in 20, reviewed defaults and still/scene pictures by Codex Sol image_gen; the old look spelling `editorial` now names the style (2026-10-28); the dark-tech scene picture redrawn by Codex Sol image_gen as a planet rim with orbit lines over night ridges (owner, 2026-10-28) — spec: docs/spec/template-semantics.md#styles-and-looks — branch: feat/style-terms, fix/dark-tech-scene
- [x] Light and dark for exported websites and apps: `doc.colorScheme` (8 roles × light/dark, from the colour option or worked out from the document's own colours), web export writes role colours as CSS variables with `prefers-color-scheme`, `data-theme` and a small remembered toggle; Design panel › Light and dark (preview, role swatches per set, Use these colors, undoable); batch check `bun tools/engine/scheme-check.ts` → `packages/templates/reports/color-scheme-check.json`: 2684 templates, 1784 pass both, 594 fail as light, 659 fail in dark (306 only in dark; 5528 texts), template fixes not done (owner, 2026-10-28) — spec: docs/spec/editors.md#light-and-dark-colours-design-and-slides-exported-websites-and-apps — branch: feat/export-color-scheme
- [x] Dead code and KISS: `bun run check:dead-code` (knip, `knip.ts`) passes and runs in CI; about 1,000 unused exports and types de-exported in app, package and test code, about 60 declarations only they kept alive deleted, unused files and dependencies removed (engine packages analysed, never reported); one base64 helper `@gladoffice/platform/base64` replaces about 20 copies, one CLI `escapeHtml` replaces three (2026-10-28) — spec: docs/spec/quality.md#code — branch: chore/dead-code
- [x] Agent connector startup: the CLI build is split into ES module chunks so `--version`, bridge-host and the MCP server's `tools/list` load no engine (MCP op schemas computed at build time, `dist/mcp-schemas.json`); `--version` 1.07 s / 209 MB → 0.10 s / 58 MB, MCP initialize + tools/list 2.2 s / 527 MB → 0.26 s / 85 MB, `info` on a docx 1.45 s → 0.27 s; `node dist/gladoffice.mjs` runs directly (the old `.cjs` crashed on `--version`); `tests/startup.test.ts` (2026-10-28) — spec: docs/spec/agent-connector.md#startup — branch: perf/cli-split

- [x] MCP test pass, Docs and conversions: tracked deleteBlocks is a real deletion saved in Word form, find and replace across formatting runs, misspelt op fields rejected with a did-you-mean, readable `docs read` (tables, equations, list levels), docx → md/html keeps nesting, footnotes and math, PDF watermark no longer swallows text, two-page headers; Docs MCP workflow test (2026-10-28) — spec: docs/spec/docs-shared-agent.md — branch: fix/mcp-docs
- [x] MCP test pass fixes, Sheets, Slides and Design: design_check measures text in a turned group against its card (no false contrast errors on library templates), edit_chart takes the sheet_read chart id, sort_range moves row-total formulas, unknown sheet op fields refused with did-you-mean, addPicture over MCP, write_content fills a template page's collection, plus the low items (case-sensitive design findReplace, design_check page filter, deck_page findings first, slides read transitions/hidden/comments, audit suggestions avoid overlaps, style_prompt closest ids); MCP office workflow tests; xlsx→csv stays displayed text by spec (2026-10-28) — spec: docs/spec/ai.md, docs/spec/agent-editors.md — commit: 64bca5928a
- [x] MCP test pass, Music, guides and render: the CLI score measures Bravura glyphs (key signature after the clef, dots, stems and flags), lyrics on the score, printed systems fill the page and one- or two-staff PDFs print larger, section names clear the chord symbols; library BPM is the main tempo and length runs through the tempo map, 66 classical keys corrected (Moonlight in C♯ minor) with the record listing each, no notes changed (original pieces keep their model author by spec); guides and hints per surface (`guide --surface mcp`, MCP results name tools, no in-app tools, `setTextStyle` → `setFont`), `guide --index` for every domain; `render` draws .pptx and .glad with the editor's renderer in a local Chrome (Word and Excel answer unsupported); ABC drums read back as drums, MIDI reports dropped lyrics, empty library searches list the vocabulary, `info` opens .glad and .gladmusic; MCP music workflow test (2026-10-28) — spec: docs/spec/music.md, docs/spec/music-library.md, docs/spec/agent-editors.md — branch: fix/mcp-music
- [x] MCP coverage: every registered MCP tool (live_* included, mirrored ones against the fake app) is called through the server by a test, with a guard listing tool → test; every op batch (and create_pptx ops) refuses an unknown op and a misspelt field with index, reason and hint and writes nothing; render and music_render outputs checked by header, count, size and length; the wording scan reads every description, schema, resource, guide, error and source hint (fixed: read_revisions/read_notes/measure_text in guides, `gladoffice slides render` hint, usage lines, sheet unknown-op did_you_mean) (2026-10-28) — spec: docs/spec/agent-editors.md — branch: test/mcp-coverage
- [x] Responsive web export: pictures cut to a shape (`mask`) keep their shape and border at every width, as a stretched CSS mask per breakpoint with a non-scaling border (2026-10-28) — spec: docs/spec/auto-layout.md — commit: 3f807d15f5
- [x] Near-ground cut-outs, bulk run: the owner reviewed all 898 pages and accepted 433; 439 placements in 394 templates show 424 new full-size cut-outs on picture site 1, rejected pages unchanged (owner, 2026-10-27) — spec: packages/templates/IMAGES.md#13-cut-outs — commit: 2e0623078a
- [x] Translate the six Home format-bubble action keys (formatsOpenLabel, formatsCreateLabel, formatsOpenClickHint, formatsOpenTapHint, formatsCreateClickHint, formatsCreateTapHint) in all 19 translated UI languages (114 strings), with zh-TW generated (owner, 2026-10-27) — spec: docs/spec/shell.md
- [x] Template cards on Home and in the Template library keep previews clear, with two tight lines for the name and category/page/author details, host facet choices, native titles, whole-line ellipsis and RTL alignment; keyboard activation opens only the preview and keeps its shortcuts usable (owner, 2026-10-27) — spec: docs/spec/shell.md
- [x] One shared File menu in all eight editors, using Docs as the reference: original plain text button, font stack, natural rows, native focus and immediate open/close; only normal/hover button backgrounds vary; top-layer placement and keyboard routing preserved; 17 Chromium cases compare every editor with Docs across desktop/tablet/phone, light/dark and LTR/RTL (owner follow-up, 2026-10-27) — spec: docs/spec/shell.md
- [x] Home format bubbles open a filtered file picker or create the card's new document; short taps act, touch/pen long presses explain without acting, with action hints and accessible labels translated in all 19 UI languages and zh-TW generated (owner, 2026-10-27) — spec: docs/spec/shell.md
- [x] Sheets saves opened CSV/TSV back in their own format, warns only for lost workbook features, offers XLSX Save As and remembers keeping text; five dialog keys translated into all 19 translated UI languages, with zh-TW generated (owner, 2026-10-27) — spec: docs/spec/editors.md

- [x] Picture subjects for all 19,256 manifest pictures: 4,295 labelled by Codex Astra (2026-10-25) and 1,371 newer ones by Codex Sol; stylepick `picker-subjects` passes; library rebuilt (2026-10-26)
- [x] Picture subjects for the 1,521 pictures of Dot's package C deltas C01-C10 and today's cut-outs: 1,082 labelled by Codex Sol 6.1 xhigh, 439 cut-outs take their source's subject (label-shards.ts now skips them); library rebuilt. Music-library zh/ja strings follow the CJK typography check, and the zh-TW check no longer lists the removed `presentationTemplates` key (2026-10-28)
- [x] Translate the seven music-library sort labels into the 19 translated UI languages and regenerate zh-TW (2026-10-26) — spec: docs/spec/music-library.md
- [x] Translate the new UI key `playingAudio` ("Playing audio", the tab's speaker) in all 19 translated languages, then regenerate zh-TW (Codex Sol, 2026-10-26) — spec: docs/spec/shell.md
- [x] No trace of the old name: GladOffice no longer opens the pre-GladOffice design format (file kinds, PWA and desktop associations, shared-MIME glob, artboard rename, thumbnails, platform MIME, specs and tests removed); encrypted Docs fixtures regenerated with the password `GladOffice pässwörd 1`; 7 SVG pictures and the picture manifest's prompts say GladOffice (owner, 2026-10-26) — spec: docs/spec/editors.md
- [x] Home's start bubbles: Docs `.docx .docm .dotx .dotm .doc .odt .rtf`, Sheets `.xlsx .xlsm .csv .tsv .xls .ods`, Slides `.pptx .glad .pptm .ppsx .ppt .odp`, Music `.musicxml .gladmusic .mid .mxl .abc`; `.midi` is an alias of `.mid` (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] `.tsv` and `.midi` save back to themselves: Sheets File › Export TSV and workspace export `tsv` (active sheet, tab-separated, as Export CSV); Music writes MIDI as `.midi` for a score opened from `.midi` (owner, 2026-10-26) — spec: docs/spec/editors.md, docs/spec/music.md
- [x] Translate 47 new UI keys in all 19 translated languages, including picture-download errors, bug reports, file limits and Code & Text search; update Music & Scores names and regenerate zh-TW (2026-10-25)
- [x] Jev (TypeSafe's decision model) removed completely: `packages/ai-web/src/jev.ts`, the settings dialog's Decisions section with its keys (14 UI keys in every language), the desktop's TypeSafe choice, the CLI and MCP opt-in (`packages/cli/src/decide.ts`), `packages/templates/tools/decide-roles.mjs`, the privacy-page sentences and their tests; decisions use the user's own chat model only, the CLI the rules; the phone AI-settings E2E (`narrow-shell-dialogs.spec.ts`) is updated and runs with the final E2E (owner, 2026-10-26) — spec: docs/spec/ai.md
- [x] Home format bubbles: the dots follow the last visible extension at the normal 5 px gap again (the CSS-only clip from the release-performance pass left the unwrapped width as empty space); one shared ResizeObserver reads each first line after layout and sizes the clipped line, no forced layout at mount; queued E2E: `format bubbles stay centred on card borders in one line at <width> px`, `format bubble dots follow the last visible extension after resizing and in right-to-left` (owner report, 2026-10-26) — spec: docs/spec/shell.md
- [x] A tab whose document makes sound shows a speaker after its title: Music playback, Slides/Design clips (editing and Present) and effect sounds report through `EditorContext.onPlaying` (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] The Music toolbar library icon lives beside its only user in apps/music; the shared UI export, web dependency and Home-icon equality rule are removed (owner, 2026-10-27) — spec: docs/spec/music.md
- [x] Session recovery: early Home hash navigation stays selected while tabs restore; 485 web unit tests, 1 Chromium recovery E2E and web typecheck pass (2026-10-26) — spec: docs/spec/shell.md
- [x] Home's Design card loses its size menu: DesignSizes, its size presets and custom-size dialog, CSS, 14 UI keys in every language and its tests are removed; the card still opens 1080 × 1080 (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Home's hidden-items dropdown opens and closes with the language menu's pop motion through one shared `menu-pop` rule in topbar.css; reduced motion is immediate (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Hiding a Home card, section or the install hint shrinks it into the Hidden pill while the rest slides to close the gap; restoring grows it back out (350 ms View Transition, immediate without support or with reduced motion); queued E2E: `the Design card opens a 1080 × 1080 design at once`, `Shell phone new designs and save formats remain usable`, `Home hover menus stay beside their buttons during diagonal pointer travel`, `Home descriptions use the full card content width below the title row`, `Home count buttons open their libraries and return with Back`, `e2e/web/topbar-motion.spec.ts` (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Repair 28 template export layouts: 1,108 translation findings cleared; all 199 source/shipped variants fit at 1280/768/390 (1,812 page/viewport checks), including the three ar/he direction cases; copy and base type sizes unchanged (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-5.md
- [x] Music library: six sort options with Popularity on first open; 232 individually scored classical pieces, AI originals at zero, CLI/MCP sorting (2026-10-26) — spec: docs/spec/music-library.md — report: packages/music-library/reports/popularity.md
- [x] Idle-machine Lighthouse release measurement: three runs per page/preset with converter; desktop performance 95–100, mobile 70–94, accessibility/best practices/SEO at least 96; removed format-bubble layout reads and closed-palette DOM; remaining mobile startup work listed separately (2026-10-26) — spec: docs/spec/quality.md
- [x] Music idle-machine synth speed re-run: 82 speed checks pass unchanged limits, 71.18 s full render median 592 ms, one-bar edit median 37 ms, Canon Play median 33 ms; no regression (2026-10-26) — spec: docs/spec/music.md
- [x] Package C from the end: 310 templates (rows 1117–1426 of remaining.json) made by local Codex: 58 + 250 by Sol 6.1 xhigh (9 resumed after a 429 burst at 50 workers, 2 after missing cut-outs) and 2 by Terra 6.1 xhigh as a trial (about 5 min each, tokens like Sol); batch-checked (validate, audit and responsive clean; batch looks and shared-skeleton rules short); Dot does rows 1–1116 only (2026-10-26); 2 more (rows 1115–1116, taken from Dot's range) made by Opus 5.5 medium with Codex Sol high pictures, translated by Codex Sol xhigh: `presentation-every-tile-turns-g32226`, `website-candelaria-quiet-dogs-g32227`; Dot told to skip g32226 and g32227 (2026-10-28)
- [x] Translate the 310 package-C templates into fr, zh, es, ja, ko (Codex Sol; 124 CJK date/venue items redone after the script check), zh-TW generated; every language fits (2026-10-27)
- [x] Dot package C, deltas C01–C05: 434 templates (209 presentations, 225 websites; 432 rows of remaining.json 1–1116), 1,032 pictures on picture site img1 (9 local BiRefNet cut-outs), 2,330 translations (item checks clean, zh-TW generated); C02's reference-only snapshots replace C01's copies; responsive clean for all 225 websites; template tests pass (2026-10-28) — report: packages/templates/reports/dot-c-import.md
- [x] Dot package C, deltas C06–C10: 24 templates (11 presentations, 13 websites), 65 pictures on img1 (6 local BiRefNet cut-outs for g32112 and g31923), 129 translations (item checks clean); motion, audit and responsive clean; template tests pass. Rows 1–1116 of remaining.json: 458 done, 200 in the Codex pool queue, 458 left (2026-10-28) — report: packages/templates/reports/dot-c-import.md
- [x] Dot package D, deltas D01–D02: 24 templates (10 presentations, 14 websites; all 24 rows of package D; D02 re-delivers g31896 with paragraph-level rtl and its ja title fix, 25 files for 24 rows), 85 pictures on img1, 131 translations (195 items rewritten by Codex Sol 6.1 xhigh: names left in their source script, Han in Korean); Chromium recheck: critique 0 errors, measure no overlaps (3 absolute boxes given their Chromium height); motion, audit, responsive and sizes clean; importer reads Dot's not-fully-restylable lists again (21 templates partly restylable), move-to-site renames library exclusions and subjects too; template tests pass (2026-10-29) — report: packages/templates/reports/dot-d-import.md
- [x] Package C from the end, second run: all 200 rows done, 200 more templates made by local Codex Sol 6.1 xhigh (512 package-C templates so far); batch-checked (validate and audit clean, critique without errors, batch looks and shared-skeleton rules short as before), 90 unused pictures dropped (2026-10-28); the last 3 (`presentation-crooked-harvest-g32731`, `website-moru-morning-club-g32627`, `website-two-colour-club-g32595`) in a small batch: all batch checks pass, 3 unused pictures dropped, 16 pictures labelled by Codex Sol and moved to `img1`, translated by Codex Sol xhigh (2026-10-28)
- [x] Translate the 197 more package-C templates into fr, zh, es, ja, ko (Codex Sol; 43 CJK date/venue/route items redone after the script check), zh-TW generated; every language fits; `website-small-detours-palermo-g32775` also takes the `watercolor` style it is drawn in (2026-10-28)
- [x] Firefox and WebKit E2E queue on the current main: 23 load flakes; fixed 10 browser cases (native music clipboard, text measurement, catalogue totals/scrolling, SVG clicks, reload setup and release URLs); 88 three-browser regression passes, 2 existing Chromium-only export skips, no new skips (2026-10-26)
- [x] Resolve the existing template run-policy failure in four texts of `website-glyphaus-tg18` and `website-tuesday-night-works-g31282` (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-2.md
- [x] Owner reviewed and approved the English and Chinese Privacy and Licences & credits pages (2026-10-26)
- [x] French hour markers in `website-la-ligne-lente-quebec-g31170` use 15 U+00A0 no-break spaces; all three pages fit at 1280/768/390 px without font-size changes (2026-10-26)
- [x] Privacy page in the other 18 languages: About, Privacy, Licences and 404 completed for fr, de, es, ja and ko; English and Simplified Chinese source approved by the owner; the other 13 languages deferred to Beta (2026-10-26) — spec: docs/spec/site-pages.md
- [x] Review the English and Chinese Licences & credits and Privacy pages: approved by the owner (2026-10-26) — spec: docs/spec/site-pages.md
- [x] codex-308 translations: restored all 53 files rejected across 12 shards, translated English leftovers and missing text, localized dates and concert titles, regenerated zh-TW and rebuilt catalogue names (2026-10-26) — report: packages/templates/reports/translation-fit.md
- [x] Rerun translation fit across all 9,132 templates and 56,065 available language variants, including all 246 hand-pass templates and translated g32/g33 IDs: 1,738 findings reduced to 1,108 layout findings; every absolute-layout variant passes; 201 templates without translations listed separately (2026-10-26) — report: packages/templates/reports/translation-fit.md
- [x] Flow exports remove reduced-motion pin spacers and sticking, keep Korean words together with an overlong-word fallback, and keep Snowshoe Runners' footer links on one desktop row across all four pages; unit and Chromium export regressions (2026-10-26) — spec: docs/spec/auto-layout.md — report: packages/templates/reports/auto-layout-dot-b.md
- [x] Auto-layout overflow batch 1: 36 template exports fit in the source and every shipped translation at 1280/768/390; copy and type sizes unchanged (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-1.md

- [x] Website export overflow batch 2: repaired 36 layouts; all source exports and 222 shipped translation variants fit at 1280/768/390 without copy or type-size changes; one unrelated baseline run-policy failure recorded (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-2.md — branch: fix/autolayout-overflow-2
- [x] Responsive export overflow batch 4: 35 website layouts repaired without changing copy or base type sizes; all 251 source/translation variants fit at 1280/768/390 (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-4.md
- [x] Auto-layout overflow batch 3: 35 website templates fit at 1280/768/390 in the source and all 217 shipped translations, with copy and base font sizes preserved (2026-10-26) — report: packages/templates/reports/translation-fit-overflow-3.md
- [x] Music library: imported 231 ready-encoded classical pieces (top200 144, top500 87), kept the Canon (232 total), five exclusive period subcategories and all UI languages; existing conversion issues remain recorded for owner listening (2026-10-26); the 231 additions have established titles and descriptions in zh/fr/es/ja/ko, with zh-TW generated (2026-10-27); all 232 names reviewed, 162 put the familiar title first or tidy movement punctuation, with the five translations refreshed and zh-TW generated (owner, 2026-10-27) — spec: docs/spec/music-library.md
- [x] Music library: two new Genres styles, Rock and indie pop (`rock-indie`) and Children's (`kids`), each with an original piece by Claude Opus 5.5 xhigh ("Sunburst Sprint", 2:13; "Jellybean Jamboree", 1:39), added with `import.ts --add` (the library as it stands, no re-import); style labels translated in all 19 languages, piece names and descriptions in fr/zh/es/ja/ko, zh-TW generated (2026-10-26) — spec: docs/spec/music-library.md
- [x] Music library: classical rows show the composer once and keep the public-domain source summary in the name tooltip (2026-10-26) — spec: docs/spec/music-library.md
- [x] Music library: the Author facet discovers model names, groups human composers under Not AI, and combines counted selections with search and other filters; labels in all 21 languages (2026-10-26) — spec: docs/spec/music-library.md
- [x] Music library: Classical masterpieces is an exclusive top-level category with separate period style ids, unchanged original style names and parent paths wherever names could be confused (2026-10-26) — spec: docs/spec/music-library.md
- [x] Music library: header and rows share desktop column widths, numeric cells align with tabular numerals, RTL mirrors the columns and the phone layout stays (2026-10-26) — spec: docs/spec/music-library.md
- [x] All music follows the category display order: Classical masterpieces first, then Background, Genres, Games and World, with style and name order within each category; agent searches without a query share the catalogue order (2026-10-26) — spec: docs/spec/music-library.md
- [x] External links everywhere open in a new tab with `target="_blank" rel="noopener noreferrer"`; About, Privacy, Licences and 404 add theme-aware external-link icons and localized accessible new-tab hints, with app-source and built-page guards (2026-10-26) — spec: docs/spec/site-pages.md, docs/spec/shell.md
- [x] Home and static About, Privacy, Licences and 404 pages use one Svelte top bar, server-rendered at build time; static pages omit AI, place current-page site navigation before language with a compact phone menu, and share Home's 520 ms circular theme reveal and reduced-motion fallback; local-file and RTL navigation work without a client framework (2026-10-26) — spec: docs/spec/site-pages.md, docs/spec/shell.md
- [x] External links everywhere open in a new tab with `target="_blank" rel="noopener noreferrer"`; About, Privacy and Licences body text links add theme-aware external-link icons; all static external links, including 404, get localized accessible new-tab hints, with app-source and built-page guards (2026-10-26) — spec: docs/spec/site-pages.md, docs/spec/shell.md
- [x] All eight Home create cards reorder with localized Move left / Move right icon buttons beside Hide, on hover/focus and always on phones; browser storage keeps card order and hidden positions, Restore returns each card to its saved place, and RTL mirrors the arrows (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Home See all uses a decorative inline SVG arrow mirrored in RTL; Home/shell navigation has no text arrows; create-card descriptions span the full content width below the title row (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] App and static-site language dropdowns share FontPixel's 200 ms scale-and-opacity opening and closing transition, including native disclosure without JavaScript; reduced motion opens and closes immediately (2026-10-26) — spec: docs/spec/shell.md
- [x] Home layout: hideable cards and sections, one persistent labelled hidden-items pill with a localized count, sections reordered only by Move up / Move down, install-hint dismissal, whole-page file drops and localized "Open or drop a file"; Open folds its folder fully shut in 120 ms then opens over 520 ms with ease-out, once on hover/focus, and transitions colour over 180 ms, with colour only under reduced motion (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Home searches share a faint bottom border and inset magnifier at the inline end: template search keeps its keyboard-reachable submit button; recent search filters while typing and uses a plain icon; theme tokens only (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Home cards' stationary hover wrappers include the format bubbles' full overhang: their bottom edges keep the lift without flicker for 2 s; bubbles share their card's hover border colour and lift; reduced motion keeps shadow only (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] TheGallery Benthica fidelity: editable depth HUD, anchored moving depth tape and sonar captions, restored header metadata, tablet ocean layers, 1280/768/390 comparisons and translation fit (2026-10-26) — spec: docs/spec/template-semantics.md
- [x] TheGallery Benthica: four responsive descent chapters, all seventeen editable logs, source-rendered ocean and creature layers, engine motion with working flow-export HUD counts, fr/zh/es/ja/ko text (zh-TW generated), desktop and phone comparisons, 1280/768/390 export and translation fit checks (2026-10-26) — spec: docs/spec/template-semantics.md

- [x] Bulk create aligns to the page toolbar's inline end in Website & App, Design and Slides; desktop and phone LTR/RTL geometry and dialog checks (2026-10-26) — spec: docs/spec/editors.md
- [x] Static About, Privacy, Licences and 404 pages share Home's top bar styles, logo and icons, with a persistent theme toggle, GitHub link, local-file navigation and phone/RTL layouts (2026-10-26) — spec: docs/spec/site-pages.md
- [x] Home library count buttons replace the four corner icons; native titles, keyboard/pointer navigation, original category filters and loading/failure labels; Template library replaces All templates; shell `openTemplateLibrary`, `openMusicLibrary`, `templateGallery` and artboard `Template library` translated into all 19 translated UI languages with paired library names; zh-TW generated (owner, 2026-10-27) — spec: docs/spec/shell.md, docs/spec/music-library.md
- [x] Home Design sizes and hidden-items menus open 4 px below their buttons and survive diagonal pointer travel with a cancelled-on-entry 250 ms close delay; sizes also have an invisible gap bridge; keyboard, touch, outside press and Escape remain supported (owner, 2026-10-26) — spec: docs/spec/shell.md
- [x] Dev server ignores large template libraries and generated data while templates still load; site pages read current strings and renderer after source edits and config restarts (2026-10-26) — spec: docs/spec/architecture.md, docs/spec/site-pages.md
- [x] Home's seven app descriptions follow the new English intent in all 19 translated languages (133 strings), with the owner's exact Simplified Chinese wording, slide-deck terms distinct from card titles and zh-TW generated (owner, 2026-10-27) — spec: docs/spec/i18n.md
- [x] Home format bubbles use compact single lines with trailing dots and immediate localized tooltips for hover, keyboard and touch, kept inside the viewport and centred on card borders; Design and Website & App descriptions follow the English source in all 21 languages; card text uses manual hyphenation without browser-inserted hyphens (2026-10-26) — spec: docs/spec/shell.md
- [x] Music transport: Play/Pause toggle (Space too; paused cursor stays and can be dragged, Play resumes there); Stop returns to the start or loop start and the cursor stays visible there, draggable; while dragging the cursor, show the bar and beat it will land on (keep the grab handle size) (2026-10-26) — spec: docs/spec/music.md — commit: 735300bbb8
- [x] Template category lists follow catalogue counts, largest first with stable ties, in the gallery, Home chips and editor panels; Home recommendation cards keep their specified order (2026-10-26) — spec: docs/spec/shell.md
- [x] Music: seeking and Stop cancel every queued source and pending render handover; repeated seeks keep one playback, with loop, metronome and count-in preserved (2026-10-26) — spec: docs/spec/music.md — commit: bc9186917b
- [x] Auto layout hand pass for 198 unconverted + 46 converted-with-overflow Dot websites: all 244 converted and pass the done-check at 1280/768/390 (2026-10-26) — report: packages/templates/reports/auto-layout-dot-b.md — branch: feat/autolayout-dot-b
- [x] Home's Music & Scores card shows the music catalogue's piece count, loaded lazily with localized labels and numbers in all 21 interface languages (2026-10-26) — spec: docs/spec/music-library.md — commit: 289bfaa8ef
- [x] Static site pages use Home's language icon and dropdown, with native links, keyboard navigation, local files, phone themes and RTL (2026-10-26) — spec: docs/spec/site-pages.md — commit: 9d15dee57b
- [x] Home's template strip waits for its artboard language pack before showing labels, keeping an empty placeholder without delaying Home or the shell (2026-10-25) — spec: docs/spec/shell.md — commit: 6189edb6e4
- [x] Translation fit of websites and apps: auto-layout exports checked at 1280/768/390 px with height growth; 315 copy fields revised and 207 size overrides fitted; all absolute-layout translations pass, with 142 export-layout cases tracked for repair above (2026-10-26) — spec: docs/spec/template-semantics.md — report: packages/templates/reports/translation-fit.md — commit: fe085bfc2c, 2e231086fc
- [x] Language matrix follow-ups: 47 new UI keys translated in all 19 languages, 16 long labels shortened; Sheets tab labels and new-file sheet names, template category counts and French cursor text localized; existing preview/status/shortcut keys verified. Five-language desktop rerun: 110 screens, no layout findings (2026-10-25)
- [x] Bug-report strings translated in all 19 languages (zh-TW generated): shell `copyErrorDetails`, `errorReportWhere`, `githubIssues`, `errorDetailsCopied`, `errorDetailsCopyFailed`, `openIssues`, `crashTitle`, `crashBody`; PDF `dialogs.error.copyDetails`, `copied`, `copyFailed`, `reportWhere`, `githubIssues` (2026-10-25) — spec: docs/spec/quality.md
- [x] Status bars under the header ground: 296 phone templates fixed by sibling reorder; skipped for later: none (no affected ids in `auto-layout-dot-b.md` or `g32*`/`g33*`) (2026-10-25) — report: packages/templates/reports/critique-library.md — commit: 1e25cf1bfb
- [x] Re-translated the five reworded UI keys (protect tip, chart tip, column chart, new-document notice, pivot overlap) in 19 dictionaries (2026-10-25) — commit: ef0d37b821
- [x] Translations that overflowed at 70 % (Dot B's 17, Dot 012–019's 68 and older ones): sizes re-fitted (386), 135 texts shortened, 10 keep the original; nothing overflows (2026-10-25) — commit: 5119611e9b
- [x] Dot B07–B10 held translation files: French no-break spaces into three templates; the 24 own-language metadata files and the zh compatibility files stay held (templates are not translated into their own language) (2026-10-25) — commit: 5991e9c125
- [x] The 4 romanised Japanese templates (g10199, g10585, g10587, g10581) have had Japanese text since 2026-10-22 (2026-10-25) — commit: 2def07d437
- [x] TheGallery: the ten websites in fr, zh, es, ja, ko (zh-TW generated), with es/ja/ko descriptions and tags; all fit (2026-10-25) — commit: bbf8f90e2d
- [x] Template translation leftovers: es/ja/ko descriptions and tags for 8,403 templates (no metadata names the template's own language); zh-TW of the 126 Simplified Chinese conversions fits; g3245 is 元宵花灯庭院 (2026-10-25) — commit: 5fb8221c6c
- [x] Dot 012–019 term list: the lexicon covers every concept since the package B follow-ups (2026-10-25) — commit: b3f01f1ebf
- [x] Design critic: the ten noisiest templates hand-fixed to no errors or warnings; whole library: 2,511 errors, 16,607 warnings, 8,745 infos (2026-10-25) — report: packages/templates/reports/critique-library.md
- [x] Notices: PDFium 2.15.1 includes AGG 2.3, fast_float and Abseil; their exact licence texts are reviewed supplements and in the regenerated notices; dragonbox is unused and bigint is excluded with XFA disabled (2026-10-25) — report: tools/web-notices/README.md — commit: 728152ada9

- [x] Bad networks, stalls: template-site JSON stops after 30 s without bytes, aborts and cancels its reader; Try again opens it once the connection recovers (2026-10-25) — spec: docs/spec/quality.md#bad-networks — commit: cce9ccb0c4

- [x] Bad networks, fonts: PDF/PNG/JPEG export retries failed used faces and asks before exporting with fallback fonts; English warning key listed in the commit (2026-10-25) — spec: docs/spec/quality.md#bad-networks — commit: cce9ccb0c4

- [x] Near-ground cut-outs: apply only the three the owner accepted (g20995, g3032, g5131), cut again at full size with the near-ground method; the bulk run is cancelled (owner, 2026-10-25; later reviewed and applied in part, 2026-10-27) — spec: packages/templates/IMAGES.md#13-cut-outs — commit: 8c873537f4

- [x] Classical OMR cross-check against independent typeset references: of 37 pieces only Mo Li Hua, Sakura and Furusato pass (corrected from the PD prints); 34 go to Beta, removed from the listening page (2026-10-25) — report: music-library/classical/top200/sources/crosscheck-summary-1.md (-2, -3)
- [x] 21-language layout matrix (`tools/i18n-matrix.mjs`, 924 screens): layout fixes in Music, the side rail, the phone top bar, the File menu in RTL, Code & Text search panels translated; follow-ups for Codex (2026-10-25) — spec: docs/spec/quality.md
- [x] Classical: Offenbach's Can-can (anonymous 1862 piano version, Noctave CC0) and Verdi's Brindisi (Mutopia 1215, Toledo's piano transcription) imported with previews; the owner listened and approved both (2026-10-25)
- [x] The owner reviewed the 446 model cut-outs in their pages and kept all of them (2026-10-25)
- [x] MPL-2.0 MTX decoder (`packages/pptx-engine/src/vendor/mtx`): the NOTICE pointer to its path in the public repository is its source offer (owner, 2026-10-25)
- [x] Notices: the PDFium wasm (`@embedpdf/pdfium` 2.15.1) links FreeType 2.14.1 (FTL, with its credit line), libpng 1.6.43, zlib 1.3.1, OpenJPEG 2.5.4, libjpeg-turbo 3.1.0 and Little CMS 2.15 (Emscripten 3.1.70 runtime); the exact texts are reviewed supplements in `tools/web-notices/` and in `THIRD-PARTY-NOTICES.txt` (2026-10-25) — commit: 49ab8c3d98
- [x] Notices: `SPDX-License-Identifier: Apache-2.0` first line added to 259 `apps/pdf` and `packages/stylepick` TypeScript sources and 3 `apps/pdf` stylesheets (generated stylepick snapshots and the LibreOffice HTML fixture left alone) (2026-10-25) — commit: ec1a61d2f0
- [x] QA: network cut mid-download (editor chunks, fonts, templates, pictures, converter): nothing partial is cached, the user is told, Try again recovers; fixed: a lost connection was taken for a new release (page reload, tab gone), raw browser error text, false "Offline caching is unavailable" on a cut, no notice for missing template pictures. `bad-networks` E2E, 6 cut tests pass on Chromium (2026-10-25) — spec: docs/spec/quality.md#bad-networks — commit: f4f3312c10
- [x] QA: very slow and flapping networks: at 20 KB/s the editor's files no longer trip the 15 s limit while they wait behind Home's (any finished page download restarts it); a flapping connection ends in the editor or Try again. 2 CDP tests pass on Chromium (2026-10-25) — spec: docs/spec/quality.md#bad-networks — commit: f4f3312c10
- [x] Music selection: a chord's notehead selects that note alone (Delete, arrows, drag, copy act on it; the stem selects the chord; Alt+Shift+↑/↓ walks the chord), Esc / an empty click / a second click on a selected bar clear the selection, the loop range is its own state with its own band, a new Marks icon; `delete_note {pitch}` and `move_notes` pitch refs in music-core (2026-10-25) — spec: docs/spec/music.md — branch: feat/music-select — commit: 35adcaebfa
- [x] Data safety: Slides defers its recovery copy only during a pointer gesture, as Design never waits; a slide text box being typed in is copied as typed and stays open (unit + Chromium crash E2E) (2026-10-25) — spec: docs/spec/quality.md — commit: 69bbe295ba
- [x] Data safety: the 15 s capture skips tabs with no edit since their last copy; Docs reports each settings change; a hidden page still captures every unsaved tab (2026-10-25) — spec: docs/spec/quality.md — commit: afb99951a3
- [x] Data safety: in Safari outside the installed app, the restore notices and Home's install hint say unsaved copies last 7 days (`safariKeepsCopies` translated in all 19 UI languages, zh-TW generated) (2026-10-25) — spec: docs/spec/quality.md — commit: 64f4b484c9
- [x] Bug reports, second pass: one shared Copy error details (`copyEditorError`) in Docs and Sheets error toasts, Slides/Design failure toasts and Export failure line, Music and Code & Text status lines; shell page and editor frames keep the last uncaught error for the next report (keys translated in all 19 UI languages, zh-TW generated) (2026-10-25) — spec: docs/spec/quality.md — commit: 79eb2fde96
- [x] QA: Markdown and HTML no longer freeze the window: every page-side Markdown parse (Docs import of .md and of the Markdown an .html becomes, Code & Text preview, diagram scan and Print, Docs Markdown paste) runs in a Web Worker with a 16 MiB size cap, a 15 s time limit (paste 5 s) and a list-nesting check; HTML import refuses pages nested over 4,096 tags or with over 50,000 elements; same output for normal files; fuzz smoke md/html cases end without hangs or blow-ups (2026-10-25) — spec: docs/spec/quality.md#malformed-files — commit: f917057e6f
- [x] QA: XML part limit: a zip whose XML part declares more than 64 MiB is refused before the engines (Docs mount, Slides import, MusicXML .mxl), media parts keep zip-gate's limits (2026-10-25) — spec: docs/spec/quality.md#malformed-files — commit: f917057e6f
- [x] Motion regression on Chromium: `motion-b1b` counted 11–13 layouts for 6, one per text entrance start since entrances wait hidden (opacity 0 → 1 lays the element out again in Chromium); the hidden class uses visibility; the 60 fps comparison takes medians of three rounds; all `motion*` specs pass on Chromium (WebKit stays in the Firefox/WebKit queue) (2026-10-25) — spec: docs/spec/motion.md — commit: e033a907e4
- [x] Release checks: Lighthouse on Home and the eight editors' first opens, mobile and desktop: accessibility, best practices and SEO 100 everywhere (contrast on Home and Music, Home strip layout shift, zod's CSP probe, Music tab list and headings); `tools/lighthouse-pages.mjs`; performance left as its own item (2026-10-25) — spec: docs/spec/quality.md — commit: e6dde08c06
- [x] QA: post-deploy smoke script `tools/smoke-deploy.mjs` (headers incl. CORP on `/web-present*`, font/template/picture sites, converter, files of each kind, a `.doc`, a template, stale-chunk reload); 15 of 15 pass on the local multi-server build (2026-10-25) — spec: docs/spec/quality.md — commit: fbfc5f6fa6
- [x] E2E for hover-lift, pane splitters and motion policy: `hover-lift`, `pane-splitters`, `motion-policy` specs, 18 pass on Chromium (2026-10-25) — spec: docs/spec/motion.md — commit: 3844c318a8
- [x] QA: data safety audit: every editor shares the shell's recovery copies (1.2 s after an edit, every 15 s, at once when hidden); crash E2E for Sheets, Slides, Design, PDF, Code and Music, offline first open for Design and Music; three gaps listed above (2026-10-25) — spec: docs/spec/quality.md — commit: 1ba3f83f13
- [x] QA: a user-driven bug report path (no telemetry): Copy error details in the failure panel, error notices, a crash panel around Home and the PDF error dialog, naming GitHub Issues and `contact@gladoffice.com` (2026-10-25) — spec: docs/spec/quality.md — commit: 514f8c07ad
- [x] QA: malformed-file inventory and fuzz smoke run (`tools/fuzz-smoke.mjs`, 324 cases); fixed: docx tables nested 20,000 deep took 8 min (fast-xml-parser `jPath: false`), .glad groups 100,000 deep overflowed the stack (64-level cap, grouping too), MIDI with 2,000,000 notes took 2 GB (200,000-note cap); two findings left as Alpha items (2026-10-25) — spec: docs/spec/quality.md#malformed-files — commit: 7cd6ef0f97, fbc403b28b, b1dc2098b0, 61760de0e0
- [x] Load flakes fixed at their causes: sheets 100k-edit budget and artboard drawn budget measure CPU time; Insert Icons waited on Vite transforming the 4 MB Fluent icon ESM barrel (tests alias its CommonJS build); formula descriptions one test per language; the artboard `EnvironmentTeardownError` was mount.test's chart starting the chart renderer load without awaiting it (2026-10-25) — commit: be46504917, feb2a0b3c4
- [x] Classical batch 2 without OMR: 87 pieces with previews, 175 to Beta (needs OMR), 7 without a usable source, 1 import blocked (Ravel, Jeux d'eau) (2026-10-25) — report: music-library/classical/top500/report.md
- [x] Classical batch 1 without OMR: 11 more pieces (177 with previews), 35 to Beta (needs OMR), 21 without a usable source (2026-10-25) — report: music-library/classical/top200/report.md
- [x] Re-balance the 1,100 library pieces for the compressed master: one common track gain each to −16.5 dBFS RMS with the compressor; outside the gate 54 → 0, RMS 5–95 % spread 3.1 → 0.8 dB (`packages/music-library/REBALANCE.md`) (2026-10-25) — spec: docs/spec/music-library.md — commit: f2b1253dda, 3c0f0e9aef
- [x] Dot B07–B10: the 49 placements Dot could not cut out show their cut-outs (41 new pictures, BiRefNet; only `src` changes) (2026-10-25) — commit: 9e5f26bc64
- [x] Picture subjects for 4,295 manifest pictures (Codex Astra), library rebuilt; stylepick `picker-subjects` passes (2026-10-25)
- [x] Template panel "apply to every page, keeping content" re-applies the template style through the same code path as AI `apply_template` (owner decision) (2026-10-25) — spec: docs/spec/ai.md — commit: e001d6eba5
- [x] Tests on main: stylepick `DATA_HASH` regenerated after the screen-print remap (web `stylepick-brief`/`stylepick-picker` 404s); pdf `mount` resets the error dialog a broken-file test left open; pdf, sheets and artboard icon tests get suite-load timeouts (2026-10-25) — commit: c9861e9b93
- [x] PDF comment margins: anchor rectangles worked out once per annotation change and rescaled for zoom, no longer loading every commented page on each zoom, language or selection change (2026-10-25) — commit: c9861e9b93
- [x] Music: M4A export (AAC-LC through WebCodecs, MP4 by Mediabunny), shown only where the browser encodes AAC; no CLI M4A (2026-10-25) — spec: docs/spec/music.md — commit: d4fb9296f8
- [x] pptx-artboard `motion.test` depth parallax: the test now expects written depths to move (spec 7.14; the code was right) (2026-10-25) — spec: docs/spec/motion.md — commit: da720f4925
- [x] `bun audit` 21 → 2: dompurify 3.4.17, undici 7.30.1, fast-uri 3.1.9, MCP SDK 1.32.2 (hono, body-parser, ip-address follow), zod 4.6.7, vitest 4.1.12; left: `node-forge` 1.4.0 (no fix released; strict RSA verification covers it), `zod` 3.25.76 (dev-only, inside eslint-plugin-react-hooks and lighthouse's chromium-bidi; no 3.x fix) (2026-10-25) — commit: 72c88b2cd2
- [x] Auto layout, scripted part: 251 of 449 Dot websites converted (205 pass at 1280/768/390); export caps fixed-width grid boxes (2026-10-25) — report: packages/templates/reports/auto-layout-dot-b.md
- [x] Music: a click on a drum track's staff writes the preset's General MIDI key (2026-10-25) — spec: docs/spec/music.md — commit: 1f8e71f30d
- [x] Auto-animate reads through auto layout's wrapper groups; the four storyboard tests pass, snapshots follow Dot's relaid deck (2026-10-25) — spec: docs/spec/motion.md — commit: a3bca491a7
- [x] "满版" finds full-bleed templates (already true; regression test added) (2026-10-25) — commit: 538b48f8c2
- [x] Unit tests keep their time limits under load (web, artboard, stylepick seeds, CLI session cap) (2026-10-25) — commit: af61f9690c
- [x] PPTX save: a hidden footer, date or slide number stays hidden (`showMasterSp="0"`); new slides on a layout with no original slide left keep master graphics with the master (2026-10-25) — spec: docs/spec/pptx-mapping.md — commit: 709d462aeb
- [x] Code & Text preview: an escaped `@import` shows the external-content notice (2026-10-25) — spec: docs/spec/editors.md — commit: db93bbad30
- [x] pptx-engine reads single-quoted attributes; Save As treats a NUL anywhere as binary (2026-10-25) — spec: docs/spec/pptx-mapping.md — commit: 2c74986cf3
- [x] `bun audit`: `braces` no longer flagged; `node-forge` 1.4.0 is the latest (no fix), its advisory is already covered by strict RSA verification (`rsa-strict-verify.test.ts`) (2026-10-25)
- [x] `check-web-build` counts a single-site build's pictures per picture site, as the deploy splits them (2026-10-25) — spec: docs/spec/architecture.md — commit: 285bb32da6
- [x] CLI guard test: g2006's route map is the library picture again, not an inlined copy (2026-10-25) — commit: 3fcb32751f
- [x] `e2e/web/music.spec.ts` typechecks (2026-10-25) — commit: 4e4a0041f1
- [x] English source wording: protect tip, new-document notice, column chart, pivot overlap (2026-10-25) — commit: 0b87c24c6a
- [x] Old branches deleted (kept as `archive/branch/*` tags); `feat/responsive-qa` dropped: auto layout has its own checks (2026-10-25)
- [x] Music editor UI part 2: tracks, chord suggestions, metronome with count-in, on-screen piano, transpose, key/time/tempo/pickup, tempo in the transport, Canon as the example (2026-10-25) — spec: docs/spec/music.md
- [x] g1238: the studio photo no longer covers the kicker and heading (2026-10-25) — commit: ca67526e72
- [x] gig-poster only on posters; `screen-print` maps to `risograph` (131 templates) (2026-10-25) — commit: e9c250c19d
- [x] Deploy `404.html` per page language (2026-10-25) — spec: docs/spec/site-pages.md — commit: 642f8b4040
- [x] The in-app AI sets font width and variable axes (2026-10-25) — spec: docs/spec/editors.md — commit: 4a3b9484fa
- [x] `apply_template` keeping content re-applies the template's style (also CLI) (2026-10-25) — spec: docs/spec/ai.md — commit: 3be836ddbe
- [x] "Whole file stays original" translation record confirmed (already in place since 2026-10-20) (2026-10-25) — spec: docs/spec/template-semantics.md
- [x] ABC notation in CLI `convert` and `music create --abc` / `create_music` (2026-10-25) — spec: docs/spec/music.md#command-line-and-mcp-phase-2 — commit: 9dfcbe7302
- [x] Release names Alpha, Beta, Stable and SemVer prerelease versions; TODO.md in English by release (2026-10-25) — spec: docs/spec/architecture.md#releases-and-version-numbers
- [x] Music exports: FLAC, PDF score (Canon 6 pages), SVG/PNG, CLI `music render`; Classical masterpieces collection (2026-10-25)
- [x] Dot B07–B10: 120 templates, 298 pictures on `img1` (2026-10-25) — report: packages/templates/reports/dot-b07-b10-import.md
- [x] Music note entry as in Flat, one always-editable score, clipboard, phone bottom sheet (2026-10-25) — spec: docs/spec/music.md#note-entry-and-editing
- [x] `/new/<type>` links with aliases, PWA shortcuts, `_redirects` (2026-10-25) — spec: docs/spec/shell.md
- [x] ABC notation import and export (2026-10-25) — commit: 3baceab26b
- [x] Music in the CLI and MCP (2026-10-25) — commit: 7fa5da558f
- [x] Music progressive playback, seeking, "Preparing sound…" (2026-10-25) — commit: 729bc798b3
- [x] Music core editing ops: tracks, freeze, clipboard, lyrics, harmonizer, metronome (2026-10-25) — commit: 86365ba5e9
- [x] Music schema 4: import fidelity, LilyPond for Mutopia, harmless-deviation rule (2026-10-25) — commit: 4b35ec867c
- [x] Dot B follow-ups (2026-10-25) — commit: b3f01f1ebf
- [x] Gentle master compression and default import mix (2026-10-24) — commit: f996ba49e4
- [x] Pachelbel's Canon restored, the first classical piece (2026-10-24) — commit: 18d05c61c7
- [x] Music mark tools in the editor (2026-10-24) — commit: ef75912a24
- [x] Dot package B: 729 templates, 1,819 pictures, `img1` (2026-10-24) — commit: b3cc081ea4
- [x] MP3 with rusty_mp3 1.0.5 (2026-10-24) — commit: cc2a883fcb
- [x] Full three-browser E2E triage and fixes (2026-10-24) — commit: 0e5cc13c4f
- [x] Library re-orchestration of 1,085 pieces, with follow-ups (2026-10-24) — commit: 3bf60d3b90
- [x] Schema 3 performance marks (2026-10-24) — commit: 4a70049fa2
- [x] Eleven world instruments; erhu redone (2026-10-24) — commit: 979d4f9104
- [x] Music editor, library, slide sounds and formats integrated (2026-10-24) — commit: 3ade2c58dc
- [x] Responsive hand pass: 331 templates (2026-10-24) — commit: 5df2f10216
- [x] Responsive v2: auto layout for websites and apps (2026-10-23) — commit: 6705ce8893
- [x] PDF editor rewritten in Svelte (2026-10-23) — commit: 6b08d37607
- [x] Converter deployable and offline (2026-10-23) — commit: 172022bcf1
- [x] Site metadata: `llms.txt`, `agents.md`, `.glad` schema, sitemap (2026-10-23) — commit: e287bb6769
- [x] Annotate for AI (2026-10-23) — commit: 7644393b08
- [x] Design critic and render rulers (2026-10-23) — commit: 1215b2e757
- [x] Shades and procedural textures (2026-10-23) — commit: 7147cb71d3
- [x] Live MCP fixes; outside AI reconnects after a reload (2026-10-23) — commit: f46d48e938
- [x] Install guide (PWA) (2026-10-23) — commit: 0b58a4f25d
- [x] TheGallery: ten websites (2026-10-23) — commit: 8422317707
- [x] Eight held templates back in the catalogue (2026-10-23) — commit: c33fa02ded
- [x] Dot package A: 913 relaid templates (2026-10-22) — commit: 555c56eb0e
- [x] Video and animated GIF export (2026-10-22) — commit: 58e77e03a5
- [x] Motion batches 2–4, gallery effects, signatures, showcase, viewer policy (2026-10-22) — commit: 16824a4b4f
- [x] Flagship templates with hand-made motion (2026-10-22) — commit: 543b9a0a02
- [x] Mobile app size and Android saving (2026-10-22) — commit: 9c9e36a6b7
- [x] Font width and variable axes (2026-10-22) — commit: 5312888aa9
- [x] Stale lazy chunks reload after a release (2026-10-22) — commit: d0fc81714b
- [x] Website nav link states (2026-10-22) — commit: c57e2783d9
- [x] Motion engine, auto-animate, website Present (2026-10-21) — commit: a5e9e835ec
- [x] Cut-out pilot and bulk run: 844 pages (2026-10-21) — commit: 8a81e33dc1
- [x] Dot deliveries 012–019: 1,460 templates (2026-10-21) — commit: ee85661231
- [x] Search budgets per category; palettes complete (2026-10-21) — commit: 367b51a628
- [x] Style engine and picker; design panel one item at a time (2026-10-20) — commit: 6c370ce893
- [x] Every template classified by style; styles and looks split (2026-10-20) — commit: 7ce687c2d9
- [x] Pictures site `img0`; picture library (2026-10-20) — commit: ef5cadf122
- [x] One colour per document kind (2026-10-20) — commit: c5dda737f7
- [x] Realistic line kinds (2026-10-20) — commit: bb9c9ecc1a
- [x] First template search in about 2 s in every browser (2026-10-20) — commit: 293f7d12e4
- [x] Shaped pictures; fuller tags; styles for all templates (2026-10-19) — commit: 6fe9ec2425
- [x] AI control: workspace tools, screenshots, editor ops, bridge, extension, CLI live mode (2026-10-17) — commit: 979afb5b40
- [x] Desktop and Android AI (2026-10-17) — commit: ae23b28c10
- [x] Dot deliveries 006–011 (2026-10-17) — commit: 6930e2e2fa
- [x] Review findings R1–R7 and follow-ups fixed (2026-10-17) — commit: 94c04a4659
- [x] Renamed to GladOffice; `.glad`; fonts site `font0` (2026-10-15) — commit: 3d1dc067e3
- [x] About and Privacy pages (2026-10-15) — commit: c565a7075b
- [x] Template text in es, ja and ko (2026-10-15) — commit: 040536eefa

## Beta release

### Not started

- [ ] Templates for every sport: at least 1 presentation and 1 website per sport. First a sport vocabulary (Olympic summer and winter sports plus the big non-Olympic ones: cricket, rugby, American football, esports, chess, yoga, surfing, climbing, …) with names in the lexicon languages, then a coverage count against the catalogue (2026-10-28 keyword count: ~911 sports templates; none for rugby, American football, golf, ultimate, bowling, billiards; 1 for volleyball, ice hockey, figure skating, equestrian, gymnastics), then rows for the gaps in the Codex pool; 2026-10-28 keyword count over 61 sports: 71 templates missing (owner, 2026-10-28; Beta) Made like the other pool rows: the same design prompt (RULES, TASTE.md, same-style reference screenshots), 1-3 `styles`, looks, tags, the occasion (or sport) id with its aliases, and Sol translations. — spec: docs/spec/template-semantics.md
- [ ] Lighthouse mobile performance ≥ 95: split shared UI and editor startup; current three-run medians Home 93, Docs 81, Sheets 70, Slides 92, PDF 94, Design 94, Website 90, Code 92, Music 92; desktop meets 95 (moved to Beta by the owner, 2026-10-26) — spec: docs/spec/quality.md
- [ ] Site pages (About, Privacy, Licences, 404) in the other 13 languages: pt, it, ru, ar, hi, id, vi, th, nl, pl, cs, ms, he (owner, 2026-10-26) — spec: docs/spec/site-pages.md
- [ ] TheGallery: make the imported motion easy to edit, then import the other 39 sites (owner, 2026-10-26) — spec: docs/spec/template-semantics.md
- [ ] QA: the Slides .pptx import still runs on the page thread (only the XML part limit guards it); move `importPptx` into a worker (2026-10-25) — spec: docs/spec/quality.md#malformed-files
- [ ] QA: AI while offline or the provider unreachable: a clear "no network" message, never a hang (2026-10-25) — spec: docs/spec/ai.md
- [ ] QA: accessibility beyond Lighthouse: axe-core scans of every editor, a keyboard-only pass of the main flows, VoiceOver/NVDA spot checks (2026-10-25) — spec: docs/spec/quality.md
- [ ] QA: a full fuzzing campaign for the file parsers (structure-aware docx/xlsx/pptx/pdf mutations) in CI (2026-10-25) — spec: docs/spec/quality.md
- [ ] Page-thread openers into workers with time limits (pptx import, PDFium, .glad, music, CSV decoding), hard size caps for text, PDF, .glad and music files, and a shell watchdog for a mount that never finishes; run the fuzz cases in real browsers too (deep HTML only hangs in jsdom) (2026-10-25) — spec: docs/spec/quality.md#malformed-files
- [ ] QA: performance with large files and long sessions: 300-page document, 100k-row workbook, an hour of editing; memory must not keep growing (2026-10-25) — spec: docs/spec/quality.md
- [ ] QA: screenshot baselines of the key editor screens (check what exists first) (2026-10-25) — spec: docs/spec/quality.md
- [ ] Classical pieces that need OMR (rows marked `deferred to Beta (needs OMR)` or `deferred to Beta (cross-check failed)`; 34 OMR pieces failed the 2026-10-25 cross-check); the Toreador Song's and Vivaldi Spring's OMR attempts (2026-10-25) were not faithful and are kept in their sources folders for this (2026-10-25)
- [ ] MuseScore `.mscz` import and export, clean-room (2026-10-25) — spec: docs/spec/music.md#beta-release
- [ ] SVG editor (2026-10-21) — branch: feat/svg
- [ ] Music: zoom, slow practice playback, a lyrics entry UI (`set_lyric` already works for the AI and MCP) (owner, 2026-10-25) — spec: docs/research/music-editor-gaps.md
- [ ] Music importer keeps lyrics from MusicXML/MXL (verses, syllables, hyphens, melismas) (2026-10-26)
- [ ] Music library: after lyrics import (MusicXML/MXL lyrics kept by the importer) and the lyrics UI land, import OpenScore Lieder (about 1,300 CC0 art songs) — curated by recognisability, not wholesale (owner, 2026-10-26)
- [ ] Music editor: Web MIDI input, real-time recording, piano roll, drum grid, manual clefs (2026-10-25) — spec: docs/research/music-editor-gaps.md
- [ ] Singing voice: a licence-clean robot singer first (2026-10-25) — spec: docs/spec/music.md#beta-release — branch: feat/music-voice
- [ ] `.gladsound` declarative sound documents (2026-10-24) — spec: docs/spec/sound-effects.md#later-gladsound-documents
- [ ] Music: co-editing, guitar tab, more accompaniment styles, AI melody (2026-10-25)
- [ ] Game-music instruments: chiptune set first, then woodwinds, whistle, lute, ambience (2026-10-25)
- [ ] Music: accompaniment section overrides in the UI; voices 2–4 click editing (2026-10-24)
- [ ] Ogg Opus in the CLI once Node has an Opus encoder (2026-10-25)
- [ ] `node dist/gladoffice.cjs` run directly also runs `zh-tw.mjs` `main()` (2026-10-25)
- [ ] Video export with an audio track and sound effects (2026-10-23) — spec: docs/spec/editors.md
- [ ] Presenter view plays animations and sounds (2026-10-23)
- [ ] Group applause sounds a little unlike the real thing (owner accepted) (2026-10-24)
- [ ] Responsive v2: height Fill on a column's main axis; "Off" at a breakpoint (2026-10-24) — spec: docs/spec/auto-layout.md
- [ ] Design critic: pictures with transparency count as opaque (2026-10-24)
- [ ] huashu-design ideas: appearance ledger, template-tic warnings, directions first, brand kit (2026-10-23)
- [ ] Motion leftovers: `descend`, `axis-wave`, the material effects not yet made, each batch's "kept" items (2026-10-22) — spec: docs/spec/motion.md
- [ ] Run `auto-animate --v2 --all` again once Dot's relaid templates and the later template work are merged (2026-10-22)
- [ ] Interface motion guidelines, break-ui stress tests, a checklist of phone details (2026-10-20)
- [ ] Slides by an outside AI: `addBlock`, a local ops file, several layout sets, an AI editing mask (2026-10-23)
- [ ] AI: a sandboxed script tool, an intent step, generated pictures, real provider limits (2026-10-17) — spec: docs/spec/ai.md
- [ ] `window.gladoffice` page API, after a security review (2026-10-23) — spec: docs/spec/architecture.md#build-and-hosting
- [ ] Annotate for AI: the PDF editor (2026-10-23)
- [ ] Render rulers: in-app `render` for PDF, Docs, Sheets and Code (2026-10-23)
- [ ] Fonts: `RareHan.ttf.gz` and `NotoSans-Regular.ttf` cannot be deleted yet (2026-10-14) — spec: docs/spec/fonts.md
- [ ] Right-to-left PDF: PDF.js spaces, the base direction of mixed lines (2026-10-15)
- [ ] Font width: kept content is estimated at normal width, PowerPoint drops axes, `fontVariation` has no UI (2026-10-22) — spec: docs/spec/editors.md
- [ ] WebKit: user-uploaded `<pattern>` SVGs look blurry (2026-10-20)
- [ ] Sheets: whole-sheet structural rewrites under the 64 MiB limit; saving comments and slicers (2026-10-17)
- [ ] Slides: groups still rewritten as a whole, SmartArt (2026-10-14) — spec: docs/spec/pptx-mapping.md
- [ ] Docs: Word opening re-encrypted files; altChunk loses colours (2026-10-14)
- [ ] Templates: a shared search vocabulary, matching by section, responsive HTML (2026-10-17)
- [ ] Mobile app: signing, licence notices, backup rules; wording that never mentions browser/CORS; slow writes of large files (2026-10-22) — spec: docs/spec/mobile.md
- [ ] Mobile app: iOS (needs a Mac); method 2 over the local network (2026-10-17)
- [ ] Desktop app comeback: rebuild the deb, test file associations and saving in place (2026-10-17)
- [ ] Verify the Firefox extension in the browser (2026-10-17)
- [ ] Rewrite `docs/HANDOVER.md`: music, motion, template site, bridge (2026-10-25)

### In progress

### Waiting on the owner

- [ ] Fill in `CHROME_STORE_EXTENSION_IDS` once the extension is in the Chrome/Edge stores (2026-10-17)
- [ ] Decide: publish the npm package `gladoffice`; with or without the template library (2026-10-14)
- [ ] Decide: when the desktop app comes back (2026-10-17)

### Waiting on Codex quota

### Waiting on Claude quota

### Done

- [x] codex-308 templates translated into zh, fr, es, ja, ko by Codex Sol (21 shards; zh-TW generated); 12 files held for fixes (2026-10-26)
- [x] Split growing search lexicons into numbered hash buckets below the unchanged 128 KiB Brotli ceiling; browser and CLI load only the query's buckets (2026-10-26) — spec: docs/spec/quality.md — commit: ea0d910f18
- [x] The remaining 308 package-B templates (Codex burst): 308 made by Codex Sol xhigh workers on feat/codex-308, pictures generated with Codex image_gen, floating objects generated on plain grounds and cut out (BiRefNet lite); every batch validate, critique 0 errors, dot_variety, dot_motion and (apps) dot_responsive clean (2026-10-26) — commit: 80d523fe7c
- [x] Music: a click on a drum track's staff writes the preset's General MIDI key (2026-10-25) — spec: docs/spec/music.md — commit: 1f8e71f30d
- [x] Auto-animate reads through auto layout's wrapper groups; the four storyboard tests pass, snapshots follow Dot's relaid deck (2026-10-25) — spec: docs/spec/motion.md — commit: a3bca491a7
- [x] "满版" finds full-bleed templates (already true; regression test added) (2026-10-25) — commit: 538b48f8c2
- [x] Unit tests keep their time limits under load (web, artboard, stylepick seeds, CLI session cap) (2026-10-25) — commit: af61f9690c
- [x] PPTX save: a hidden footer, date or slide number stays hidden (`showMasterSp="0"`); new slides on a layout with no original slide left keep master graphics with the master (2026-10-25) — spec: docs/spec/pptx-mapping.md — commit: 709d462aeb
- [x] Code & Text preview: an escaped `@import` shows the external-content notice (2026-10-25) — spec: docs/spec/editors.md — commit: db93bbad30
- [x] pptx-engine reads single-quoted attributes; Save As treats a NUL anywhere as binary (2026-10-25) — spec: docs/spec/pptx-mapping.md — commit: 2c74986cf3
- [x] `bun audit`: `braces` no longer flagged; `node-forge` 1.4.0 is the latest (no fix), its advisory is already covered by strict RSA verification (`rsa-strict-verify.test.ts`) (2026-10-25)
- [x] `check-web-build` counts a single-site build's pictures per picture site, as the deploy splits them (2026-10-25) — spec: docs/spec/architecture.md — commit: 285bb32da6
- [x] CLI guard test: g2006's route map is the library picture again, not an inlined copy (2026-10-25) — commit: 3fcb32751f
- [x] `e2e/web/music.spec.ts` typechecks (2026-10-25) — commit: 4e4a0041f1
- [x] English source wording: protect tip, new-document notice, column chart, pivot overlap (2026-10-25) — commit: 0b87c24c6a

## Stable

### Not started

### In progress

### Waiting on the owner

### Waiting on Codex quota

### Waiting on Claude quota

### Done
