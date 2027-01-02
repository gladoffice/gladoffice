// SPDX-License-Identifier: Apache-2.0

/**
 * Small shared modules that the shell and every first open load, kept in the `svelte` chunk
 * instead of a tiny chunk of their own (docs/spec/quality.md, Budgets): the gentle scroll,
 * the yield to the main thread, the Trusted Types policy (`svelte-html`), the worker task
 * runner the Audio, Music and Image editors open with (about 1 KB) and the menu placement
 * every right-click menu uses (about 3 KB, the shell's tab menu included), and the stored
 * preferences' reads and writes that blocked storage cannot break (`local-pref`, the shell's
 * Home choices and Settings, Docs, the author name, the middle-click rule), and the byte
 * compare (`same-bytes`, about 0.3 KB) of the shell's storage and Audio's saves: left in the
 * platform's entry chunk, it brought that 9 KB chunk into Audio's first open, the only one
 * that does not load it otherwise (854 ms of 810, build 24), and which window holds the
 * desktop app's IPC (`desktop-window`, about 0.2 KB), which the platform, the connect policy
 * and the content frame read: a chunk of its own put the desktop build's initial
 * JavaScript over its 150 KB (153,619 B, 2026-12-11), and the input method check of the
 * shell's and every editor's key handlers (`composing`, one line) and the letter
 * a shortcut means (`letter-key`, about 0.3 KB). Each imports
 * nothing (`letter-key` only `composing`), so it takes nothing else into that chunk. A file's SHA-256
 * (`@gladoffice/platform/content-digest` with its job, about 0.4 KB) is not one of them: in
 * this chunk it put the image editor's first open over its budget (861 ms of 860). The
 * shell loads it on use, and it is a small chunk of its own that Docs' and Sheets' first
 * opens load: an exception to "a new lazy module joins an existing chunk" (AGENTS.md,
 * pitfall 9), as no existing chunk is shared by Docs and Sheets at first open without also
 * being in the image editor's (coordinator, 2026-11-30). No editor code, and nothing the shell
 * does not need at once: that chunk is in the shell's initial JavaScript.
 */
export const sharedHelpers =
  /\/packages\/(?:ui\/src\/(?:scroll-into-view|menu-position|composing|letter-key)|platform\/src\/(?:yield-to-main|trusted-types|worker-task|local-pref|same-bytes|desktop-window))\.ts$/

/**
 * The formats' version rule (`@gladoffice/gladformat/version`) with the newer-file error every
 * reader throws (`@gladoffice/platform/newer-format`, about 0.4 KB; docs/spec/shell.md, A file
 * of a newer version) as one chunk, `format-version`: the SVG, Music, Docs and Sheets openings
 * load the rule already, and the shell loads the error only when an open fails. Left to
 * Rollup, the error joined a 48 KB shell chunk that the SVG editor's first open then loaded
 * (1,351 ms of 1,270), and in the `svelte` chunk it put the image editor's first open over
 * its budget (862 ms of 860). Neither module imports more than the other. The tabs' front
 * signal (`@gladoffice/platform/front`, about 0.3 KB; shell.md, Background tabs rest) joins
 * them: SVG's playback opens with it, and Image's first open reads the signal without it; left
 * to Rollup it brought the 70 KB shell chunk into SVG's first open (1,383 ms of 1,270), in the
 * `svelte` chunk it put Image's and Code's over their budgets.
 */
export const formatVersion =
  /\/packages\/(?:gladformat\/src\/version|platform\/src\/(?:newer-format|front))\.ts$/

/**
 * The reuse helpers that the editors' openings share, each well under 1 KB: markup escaping
 * and base64 (`@gladoffice/platform/escape`, `/base64`), the cut of a long text (`/cut-text`),
 * the contrast of two colours (`/contrast`), the lazy agent surface, the "does
 * the user type here" check (`@gladoffice/ui/editable-target`), the viewers' lazy
 * dictionaries (`@gladoffice/i18n/lazy-strings`), and the loader of parts used on first
 * use (`@gladoffice/ui/svelte/lazy-part`, Docs and the artboard editor) with the toast bus
 * it reports to (`@gladoffice/ui/toast-bus`, which every editor opens with). Each was a tiny chunk of its own (one
 * request more in many first opens); in the `svelte` chunk they cost the shell's first load
 * 0.7 KB Brotli it does not use. They join the `FileMenu` chunk, which every first open but
 * Design's and Slides' loads anyway and the shell does not (config/shared-library-chunk.ts).
 * Design and Slides load the chunk too since the loader of first-use parts joined. None
 * imports anything but Svelte, `@gladoffice/i18n` and the toast bus. The one-time stylesheet
 * helper (`@gladoffice/ui` styles-once, about 0.2 KB) that the SVG family's menu bar and the
 * speech dialog's frame share joined them too, so it is no request of its own. The one author
 * name is not one of them (`dialogShared`, below). The lazy dictionary whose labels follow
 * their language (`@gladoffice/ui/svelte/reactive-strings`, about 0.2 KB), which the shell's
 * Settings and the editors' late strings and shortcut lists share, joins them. The long press
 * that opens a button's menu (`@gladoffice/ui/press-menu`) is not one of them: only the image
 * editor's rail and the view tools use it, so the other editors' first opens do not carry it.
 * The AI mark's loader and the decorative-part loader under it (`@gladoffice/ui/ai-mark-load`,
 * `@gladoffice/ui/optional-load`, about 0.2 KB; ai.md, The AI mark) join it too: they must stay
 * out of the mark's own chunk, whose failed load they survive. The playback report is not one
 * of them (`playback`, below).
 */
export const editorHelpers =
  /\/(?:packages\/(?:ui\/src\/(?:editable-target|toast-bus|styles-once|ai-mark-load|optional-load|svelte\/(?:lazy-part|reactive-strings)\.svelte)|platform\/src\/(?:escape|cut-text|base64|contrast|lazy-agent-surface)|i18n\/src\/lazy-strings|ooxml-repair\/src\/main-part))\.ts$/

/**
 * The playback report the tab's control reads (`@gladoffice/platform/playback`, about 0.4 KB
 * Brotli; shell.md, Playback control on the tab), which Music, Audio, the video viewer and the
 * artboard open with: a small chunk of its own, `playback`. In the `FileMenu` chunk every
 * other first open carried it too (build 25: the e-mail viewer 652 ms of 650, the calendar
 * 682 of 680, the hex viewer 651 of 650); no existing chunk is shared by those four openings
 * alone (op-catalog would bring 2.6 KB into the video viewer's), so it is an exception to "a
 * new lazy module joins an existing chunk" (AGENTS.md, pitfall 9). The four load it with
 * their opening at the same level: a request more, no round trip more. The Subtitle editor opens
 * with it too, and the keep-alive of a long save (`with-beat`, about 0.1 KB), which Audio opens
 * with and the Subtitle editor's question before a save shares, joins it: on its own it was a
 * request more in Audio's first open. The opening of the sound output with the loader of its
 * failure's words (`sound-output` of the platform and of `@gladoffice/ui`, about 0.3 KB), which
 * Music and Audio open with and the music library's preview loads, joins it too.
 */
export const playbackReport =
  /\/packages\/(?:platform\/src\/(?:playback|with-beat|sound-output)|ui\/src\/sound-output)\.ts$/

/**
 * The `render` tool's catalog entry (`@gladoffice/platform/agent-render-tool`, under 0.5 KB)
 * joins the export settings (`/export-settings`) as one chunk, `export-settings`: Docs, PDF
 * and Code load both at their first open (Slides and Design load the settings already). On
 * its own it was one file more in Code's first open (1,651 ms of 1,650, 2026-12-06).
 */
export const renderToolEntry =
  /\/packages\/platform\/src\/(?:agent-render-tool|export-settings)\.ts$/

/**
 * The platform's errors and text decoding (`@gladoffice/platform/errors`, `/browser-limit`,
 * `/text`, about 1.4 KB Brotli together), out of the platform's entry chunk:
 * `platform-text`. The openings that need only them of the entry no longer load its 9 KB
 * chunk: the viewers and the image editor (the errors an opening throws, `browser-limit`;
 * build 25: the image editor 885 ms of 860) and the SVG editor (its decode and its pick's
 * cancel; 1,282 ms of 1,270). The entry chunk imports this one, so the shell and the openings
 * that load the entry load it at the same level. In the `svelte` chunk it would weigh on
 * Audio's first open, which loads neither; no other chunk is shared by those openings and
 * the entry alone, so it is an exception to "a new lazy module joins an existing chunk"
 * (AGENTS.md, pitfall 9). None imports anything but the others. The viewer's Motion setting
 * (`@gladoffice/platform/motion-level`, about 0.4 KB Brotli; motion.md, 1.5) joins them: the
 * shell marks the page with it at start and the artboard's player reads it, and every opening
 * but Audio's loads this chunk. In `local-pref`, in the `svelte` chunk, it put Audio's first
 * open over its budget (build 28: 811 ms of 810). It imports only `local-pref`. The failed
 * part check (`@gladoffice/platform/stale-chunk`, about 0.2 KB) that the shell shares with the
 * runner of the worker jobs (`off-thread`) joins them: left to Rollup it stayed in a shell
 * chunk, two files and 7 KB more in Code's first open (1,636 ms, 1,600 before; 2026-12-24).
 */
export const platformBasics =
  /\/packages\/platform\/src\/(?:errors|browser-limit|text|motion-level|stale-chunk)\.ts$/

/** Controls opened on demand share their existing editor chunks (ai.md, The AI mark). */
export function editorControlChunk(path: string): string | undefined {
  if (/\/packages\/ui\/src\/(?:ai-mark(?:-locales\/en)?\.ts|svelte\/AiMark\.svelte)$/.test(path))
    return 'AiMark'
  // The right-click menu opens formatting dialogs against the captured selection. A run
  // picture's resize handles and move join it: out of Docs' first open (build b40: 971,094 B
  // of 947 KiB), fetched with the menu while idle (kind-build-rules.ts, docsLikely). The
  // desktop app's spelling joins it too: the menu imports it, and the web never needs it. So
  // does the menu's model, which imports the spelling: in the chunk it shared with the dialogs
  // that chunk and this one imported each other (architecture.md, Chunk grouping rules 9).
  if (
    /\/(?:apps\/docs\/src\/(?:web-svelte\/ContextMenu(?:Panel)?\.svelte(?:\?|$)|renderer\/(?:format-dialog-session\.svelte|desktop-spelling|context-menu-model)\.ts$)|packages\/docs-core\/src\/editor\/extensions\/run-picture-(?:handles|move)\.ts$)/.test(
      path,
    )
  )
    return 'format-dialog-session.svelte'
  // The style cards' right-click menu with the style form it shares with its dialog joins Paste
  // Options: Docs loads both just after its first paint (docs-dialogs.ts).
  if (
    /\/apps\/docs\/src\/(?:web-svelte\/(?:PasteOptions|StyleMenu)\.svelte(?:\?|$)|renderer\/style-form\.ts$)/.test(
      path,
    )
  )
    return 'PasteOptions'
  if (
    /\/packages\/artboard\/src\/(?:components\/toolbar\/SlideReview|annotate\/AnnotateBar)\.svelte(?:\?|$)/.test(
      path,
    )
  )
    return 'AnnotateBar'
  // Annotate for AI (@gladoffice/annotate; ai.md, One Annotate), which the artboard and the PDF
  // editor share: the state, the layer and the payload the artboard opens with as one chunk of
  // about 3 KB, and the bar with the drawing of the pictures as another, on use. Exceptions to
  // joining an existing chunk (AGENTS.md, pitfall 9): the artboard's own chunk of its bar (above)
  // would bring the artboard's store into the PDF editor.
  if (/\/packages\/annotate\/src\/(?:AnnotateBar\.svelte(?:\?|$)|draw\.ts$)/.test(path))
    return 'annotate-bar'
  if (/\/packages\/annotate\/src\//.test(path)) return 'annotate'
  // The Present button's menu (ShowMenu.svelte) and a selected chart's or diagram's controls
  // (ChartControls, SmartArtControls) are lazy parts with chunks of their own, an exception to joining
  // an existing chunk: both import lazy-parts.ts, and a named chunk that does makes Rollup
  // treat it as an entry and merge the artboard's lazy parts into one chunk (build 25 trial:
  // 880 KB loaded by the first dialog). The offline copy holds them (kind-build-rules.ts,
  // artboardOnUse).
  if (
    /\/(?:apps\/pdf\/src\/app\/components\/ai\/PdfAgent(?:Actions|Controls)\.svelte(?:\?|$)|packages\/ai-web\/src\/agent-panel-pdf-preset(?:s|-strings)\.ts$)/.test(
      path,
    )
  )
    return 'agent-panel-pdf-presets'
  // The assistant guide (a constant, under 1 KB) loads with every API session, as the writer
  // host does: one chunk, not a request of its own (architecture.md, chunk rule 4).
  if (/\/apps\/web\/src\/(?:assistant-guide|agent-writer-host)\.ts$/.test(path))
    return 'agent-writer-host'
  // The SVG editor's motion library (svg-asset-library.md, 10) joins the Bones panel's chunk:
  // the panel's Motion menu, the frame sequence export and the agent's animation checks load
  // it on use, never the editor's first open. A selected bone's Properties section joins it
  // too (build 26: out of the SVG first open, 1,294 ms of 1,270).
  if (
    /\/apps\/svg\/src\/(?:components\/(?:BonesPanel\/(?:BonesPanel|MotionMenu)|PropertiesPanel\/BoneSection)\.svelte(?:\?|$)|library\/(?:motion|motion-blend|clips)\.ts$)/.test(
      path,
    )
  )
    return 'BonesPanel'
  // Two of its parts that wait for the shape gallery anyway (svg-editor.md, Basic shapes; build
  // 26: the first open 1,294 ms of 1,270) join the gallery's chunk: the Basic shapes flyout's
  // thumbnails and a gallery shape's yellow handles.
  if (
    /\/apps\/svg\/src\/(?:shapes\/shape-path\.ts$|components\/(?:Toolbar\/ShapesGallery|CanvasStage\/ShapeAdjustHandles)\.svelte(?:\?|$))/.test(
      path,
    )
  )
    return 'shape-path'
  // The Design editor's strings for another editor (svg-editor.md, Basic shapes) stay in the
  // chunk of their first user, Audio's sound names, as one chunk before they were shared.
  if (
    /\/packages\/(?:artboard\/src\/i18n\/strings-in|music-library\/src\/sound\/label-names)\.ts$/.test(
      path,
    )
  )
    return 'label-names'
  // The passphrase dialog of a sealed AI key (ai.md, Encrypt the API key with a passphrase,
  // about 2.4 KB) joins the settings chunk that loads it on use, not a chunk of its own.
  if (
    /\/packages\/ai-web\/src\/(?:(?:settings|key-unlock)\.ts$|KeyUnlockDialog\.svelte(?:\?|$))/.test(
      path,
    )
  )
    return 'settings'
  // The SVG timeline's curve editor joins the easing editor's chunk (svg-editor.md, Curve editor).
  if (
    /\/apps\/svg\/src\/components\/(?:EasingEditor\/EasingEditor|CurveEditor\/CurveEditor)\.svelte(?:\?|$)/.test(
      path,
    )
  )
    return 'EasingEditor'
  // SVG Vector's Offset path joins the shape combining (svg-effects.md, Path operations).
  if (/\/apps\/svg\/src\/agent\/(?:boolean|path-ops|path-offset)\.ts(?:\?|$)/.test(path))
    return 'boolean'
  // The SVG editor's timeline is one chunk with its number field, which the onion skin's settings
  // use too: they show in the timeline's own settings row, so the timeline is there before them.
  if (/\/apps\/svg\/src\/components\/Timeline\/[\w-]+\.(?:svelte|ts)(?:\?|$)/.test(path))
    return 'svg-timeline'
  // The canvas's right-click layer menu joins the Layers panel's chunk, which shows it too.
  if (
    /\/apps\/svg\/src\/components\/LayersPanel\/(?:LayersPanel|LayerContextMenu)\.svelte(?:\?|$)/.test(
      path,
    )
  )
    return 'LayersPanel'
}

/**
 * What the shell alone loads right after its first paint (main.ts), as ONE chunk: the command
 * palette, the shell's questions, and the table of the package folders' codecs, whose lists of
 * files to preload are 1.2 KB Brotli.
 */
export const commandPalette =
  /\/apps\/web\/src\/(?:package-formats\.ts|components\/(?:CommandPalette|Dialogs)\.svelte)$/
/**
 * The app's rule for middle, Ctrl and ⌘ clicks (docs/spec/shell.md, Links to routes):
 * `@gladoffice/ui/in-app-clicks` and the web app's `middle-click.ts` (with the platform it
 * asks whether it runs in the desktop app), about 0.6 KB Brotli. One lazy chunk,
 * `middle-click`, which the shell and every editor frame load after their first paint, so it is
 * in no first open. An exception to "a new lazy module joins an existing chunk" (AGENTS.md, pitfall 9):
 * middle-click/in-app-clicks: one lazy chunk loaded after first paint by the shell and
 * the editors (coordinator, owner-delegated, 2026-11-20). The libraries' search lexicon hook
 * (`@gladoffice/platform/search-lexicon`, about 0.3 KB) and the shell's call that provides
 * it (`library-search.ts`) ride along: the shell provides the lexicon after its first paint,
 * so nothing of it is in a first open, and the library views that ask for it load later
 * (docs/spec/libraries.md, 9). The icons' hover motion (`bar-extras.ts`, its stylesheet
 * about 1.2 KB Brotli; shell.md, Icon hover motion) rides along too: in the shell's first CSS
 * it put Docs' first open over its budget (968,830 B of 946 KiB), and nothing moves before a
 * hover. So does the shell's service worker code (`service-worker.ts`, about 1 KB): it
 * registers after `load` anyway, and in the shell's entry it put the initial JavaScript at
 * 153,576 B of 153,600 (2026-12-16). So do a bug report's text (`report-page.ts`,
 * `report-text.ts` and the format list it reads, about 3.5 KB) and the theme toggle's circle
 * (`theme-reveal.ts`, 0.8 KB): only a click needs them, and it must not wait for a request.
 */
export const middleClick =
  /\/(?:packages\/(?:ui\/src\/in-app-clicks|platform\/src\/(?:search-lexicon|report-page|report-text|format-categories))|apps\/web\/src\/(?:middle-click|library-search|bar-extras|service-worker|lib\/theme-reveal))\.ts$/

/**
 * The design editor's capability registry (about 1 KB, docs/spec/architecture.md, Artboard
 * capabilities), kept in the `export-fonts` chunk, which Design's and Slides' openings load
 * anyway, instead of a tiny chunk of their own: the island's entry, the template shelf, file
 * thumbnails and the editor's own chunks share it. It imports nothing (types only), so it
 * takes nothing else into that chunk; never the `svelte` chunk, which would put editor code
 * in the shell's initial JavaScript. The loader of a .pptx's pictures joins it: the opening's
 * PowerPoint code and the exporter share it, and it needs base64 alone. Its id helper stays out: the editor's core chunk,
 * which `export-fonts` imports, imports it (architecture.md, Chunk grouping rules 9).
 */
export const artboardShared =
  /\/packages\/(?:artboard\/src\/host\/capabilities|pptx-artboard\/src\/load-data-url)\.ts$/

/**
 * `@gladoffice/ui`'s shape gallery and shape clip paths as one chunk: Sheets (Insert > Shapes)
 * and Docs (its Insert tab) load both on use, so one request instead of two
 * (docs/spec/quality.md, Budgets). Only these two modules: what they import stays where it is.
 */
export const uiShapes = /\/packages\/ui\/src\/shape-(?:clip|library)\.ts$/

/**
 * The preset geometry with the shape path builders (`@gladoffice/ui/shape-paths`): Docs draws
 * a document's shapes with both at its first open, so one request, and the shapes chunk
 * stays on use (docs/spec/quality.md, Budgets).
 */
export const shapeGeometry =
  /\/packages\/(?:pptx-render\/src\/preset-geometry|ui\/src\/shape-paths)\.ts$/

/**
 * The renamed-kinds table (`apps/web/src/renamed-kinds.ts`): the shell, Docs, PDF, Slides,
 * Design, Code, Music and Sheets all load it at first open.
 */
export const shellEditorShared = /\/apps\/web\/src\/renamed-kinds\.ts$/

/**
 * The shared MenuSelect (`@gladoffice/ui/svelte/MenuSelect.svelte`), the base of every Select
 * since every select became our own (docs/spec/shell.md, Selects are our own): a chunk of its
 * own, so an opening that draws no list at first (Code, Audio) does not load it with the
 * renamed-kinds table.
 */
export const menuSelect = /\/packages\/ui\/src\/svelte\/MenuSelect\.svelte$/

/**
 * The key and option helpers of every menu and list (`svelte/menu.ts`, which imports nothing),
 * apart from MenuSelect, which imports them: with it, Code's and Audio's first opens loaded its
 * 2.6 KB for a menu's arrow keys. Left to Rollup they joined Sheets' ribbon parts.
 */
export const menuHelpers = /\/packages\/ui\/src\/svelte\/menu\.ts$/

/**
 * The unit inside number fields (docs/spec/shell.md, Units inside number fields): the box with
 * its stylesheet as text, the number field with a unit and the unit parser, as ONE chunk.
 * Sheets, PDF, Slides and Design open with all three, which Rollup cut into three chunks, each
 * a request and a name in editor-preload.json, which every first open reads (quality.md,
 * Budgets); Docs loads it just after its first paint.
 */
export const unitFields =
  /\/packages\/ui\/src\/(?:units\.ts|unit-box\.css\?inline|svelte\/(?:UnitBox|UnitField)\.svelte)$/

/**
 * What running an op needs (`op-check.ts`) and the op-alias normalizer (`op-alias.ts`, both
 * imported as `@gladoffice/platform/op-catalog`; docs/spec/agent-editors.md, Op aliases) as one
 * chunk: an editor that imports only `normalizeOps` made Rollup cut the normalizer (about
 * 0.6 KB Brotli) into a chunk of its own, one request more in Code's, Music's and Audio's
 * first opens. Every opening that loads one loads the other. Neither imports anything.
 */
export const opCheck = /\/packages\/platform\/src\/op-(?:check|alias)\.ts$/

/**
 * What every editor's agent surface is built on, the gate of its runs and the tool schemas
 * and guides (`op-catalog.ts`), as one chunk, loaded with the first agent call: only Code and
 * PDF open with their surface. In the chunk of the op checks the schemas and guides, about
 * 1.3 KB, put Audio's first open over its budget (812 ms of 810, 2026-12-24).
 */
export const agentSurface = /\/packages\/platform\/src\/(?:agent-surface|op-catalog)\.ts$/

/**
 * Command search (docs/spec/command-search.md), loaded on its first use as ONE chunk for every
 * editor (owner, 2026-11-20): the popover, the matcher, the index, the generic adapter, Run
 * and its English strings. Only the button and its key (`command-search/button.ts`, in the
 * `FileMenu` chunk) are in a first open; the other languages' strings and the aliases stay
 * chunks of their own, fetched for the one language and editor that need them. The assistant's
 * entry (`assistant`: find_control and show_control) is in it too.
 */
export const commandSearch =
  /\/packages\/ui\/src\/command-search\/(?:open|build|match|dom|reveal|file-menu|recent|aliases|strings|index|types|assistant|locales\/en|CommandSearch\.svelte|command-search\.css)(?:\.ts)?(?:\?|$)/

/**
 * The synthesizer's seeded random numbers (`@gladoffice/music-core/synth/prng`, about 0.5 KB)
 * kept with its reverb (`synth/reverb.ts`) in one chunk, as Rollup grouped them before the
 * sound tools: the placed and synthesized sounds (`sound-place`, `sfx-synth`, loaded on use)
 * import the PRNG too, which otherwise cut it into a chunk of its own, one request more in
 * Music's first open (docs/spec/sound-effects.md, Loading and performance). Neither imports
 * anything at run time.
 */
export const synthPrng = /\/packages\/music-core\/src\/synth\/(?:prng|reverb)\.ts$/

/**
 * The editors' modal contract (`@gladoffice/ui/modal`), the Tab wrap it uses (`dialog-tab`)
 * and the in-view attachments (`in-view`), each well under 1 KB Brotli, as one chunk: PDF,
 * Slides and Design open with all three (the PDF dialogs take the shared modal since
 * 2026-11-20; quality.md, Web platform), which were three requests in PDF's first open and two
 * in Slides' and Design's (docs/spec/quality.md, Budgets). The others load the modal on use.
 * The one author name (`@gladoffice/ui/user-name`, about 0.2 KB; shell.md, Settings ›
 * Comments) joins them: the PDF editor and the artboard's Comments read it, the same three
 * openings, and in the `FileMenu` chunk every other first open carried it too (build 25).
 * The canvas editors' clipboard target (`@gladoffice/ui/clipboard-target`, about 0.6 KB;
 * editors/design-editing.md, Canvas clipboard keys in Safari) joins them: Slides and Design
 * open with it, and the image editor fetches it right after its first open, where it put that
 * first open over its cap (100.0 KiB of 99.5, 2026-12-21).
 * What keeps the focus of a control that its own press removes (`@gladoffice/ui/keep-focus`,
 * about 0.5 KB) joins them, as the Tab wrap reads its Tab stops: the viewers open with it, and
 * the image editor's layers column fetches it as it does the clipboard target (101.9 KiB of
 * 100, 2026-12-25).
 */
export const dialogShared =
  /\/packages\/ui\/src\/(?:modal|dialog-tab|keep-focus|in-view|user-name|clipboard-target)\.ts$/

/**
 * Version history (docs/spec/version-history.md): the store, its actions and the dialog as ONE
 * lazy chunk, `version-history`, loaded by the session's first save (to keep a version) or the
 * first File › Version history…; in no first open and not in the shell's initial JavaScript
 * (`versionHistoryErrors` in tools/check-web-build). Without this the store, which both load,
 * would be cut into a chunk of its own beside the dialog's: two requests instead of one. Only
 * modules nothing else imports: the digest helper they share with the shell stays in the shell.
 */
export const versionHistory =
  /\/apps\/web\/src\/(?:versions\/(?:store|actions)\.ts|components\/VersionHistoryDialog\.svelte)(?:\?|$)/

/**
 * Git folders (docs/spec/git-folder.md), the desktop app only: ONE lazy chunk, `git-folder`,
 * loaded only where `platform.gitFolder` exists (a save, a mount, an AI session, Version
 * history). Apart from `version-history`, so a browser's first save never loads it or the
 * package-folder code it uses. The platform's native calls (`desktop-git.ts`, imported lazily
 * by `desktop.ts`) stay a chunk of their own: in this one, the shared `index` chunk that
 * imports them would list all of this chunk's dependencies, 179 B Brotli in every first open.
 * The window's unsaved-changes question (`close-window`, desktop-electron.md, Unsaved changes
 * on close), the desktop's alone too and loaded with it on a close, joins it, so no first
 * open carries it.
 */
export const gitFolder =
  /\/apps\/web\/src\/(?:git-folder\/(?:shell|commit|messages|ai-commits|to-folder)|lib\/workspace\/close-window)\.ts(?:\?|$)/

/**
 * What an opened file's bytes decide, as ONE lazy chunk, `unknown-file`: where a file its name
 * does not place opens (docs/spec/conversions.md, Unknown files) and whether an `.html` or
 * `.zip` holds a HyperFrames composition (video.md, 5, Import). In no first open and not in
 * the shell's initial JavaScript (`unknownFileErrors` in tools/check-web-build), but in the
 * offline copy (config/static-output.ts).
 */
export const unknownFile = /\/apps\/web\/src\/(?:unknown-file|hyperframes)\.ts$/

/**
 * Same file in several windows (docs/spec/shell.md): the lock code and its read-only strip as
 * ONE lazy chunk, `file-lock`, loaded with the session's first file once the tab has opened;
 * in no first open and not in the shell's initial JavaScript (`fileLockErrors` in
 * tools/check-web-build). Without this the strip, which imports the lock code, and the lock
 * code would be two chunks. The strip that says what opening a .pptx found (`ImportStrip`,
 * about 1.2 KB with its words) joins it: only an opened file has one. So does the limit on the
 * kept copies, which asks the locks what is open.
 */
export const fileLock =
  /\/apps\/web\/src\/(?:lib\/workspace\/(?:file-lock|copy-limit)\.ts|import-report\.ts|components\/(?:OpenElsewhereStrip|ImportStrip|EditorChoiceStrip|TabMenu|TabPlayback)\.svelte)(?:\?|$)/

/**
 * The light field's editing parts (docs/spec/editors/design-objects.md, Light fields): the
 * toolbar's popover, its presets and the page-sized field the Elements panel inserts, as ONE
 * lazy chunk, `lightfield-edit`, loaded when a light field is selected or inserted; in no
 * first open. Without this the presets, which both the popover and the insert load, would be
 * a chunk of their own beside each of them: three requests instead of one. Only these three
 * modules: what they import (the toolbar's slider and popover, the field's numbers) stays
 * where it is.
 */
export const lightfieldEdit =
  /\/packages\/artboard\/src\/lightfield\/(?:LightFieldControls\.svelte|presets\.ts|insert\.ts)(?:\?|$)/

/**
 * Photos to pages (docs/spec/photo-film.md): what the Uploads panel and the assistant read of
 * photos and music, with the panel's action, as ONE lazy chunk, `photo-film`, on first use; in
 * no first open. The rest of `photos/` stays out: the assistant's ops hold it.
 */
export const photoFilm =
  /\/packages\/artboard\/src\/(?:agent\/photo-host|components\/photos-to-pages|video\/heard-beat)\.ts$/

/**
 * The code layer's leaf modules (docs/spec/code-layer.md, 9): the runner, the protocol, the
 * trust record, the script helpers and the canvas's code clock, as ONE lazy chunk,
 * `code-layer`, beside the components that load it on use (`CodeLive.svelte` when a code
 * element is drawn where it may run, `CodeControls.svelte` and `insert.ts` when one is
 * selected or inserted); in no first open. Only these leaves: with the components in the
 * named chunk too, what they import (the editor's store, toolbar parts, the light field's
 * live state) changed Rollup's chunk graph so far that the editor's lazy panels shared a
 * chunk with the home page's entry and the Elements panel no longer loaded in the editor
 * frame. `CodeBody.svelte`, `context.ts` and the reader's `glad.ts` stay with the editor:
 * they are what a page with a code element draws and opens with.
 */
export const codeLayer =
  /\/packages\/artboard\/src\/code\/(?:runner\.ts|protocol\.ts|trust\.svelte\.ts|model\.ts|ui\.svelte\.ts)(?:\?|$)/

/**
 * Music's Transpose dialog with the late ops (docs/spec/music/editor.md, Late ops) as ONE lazy
 * chunk, `music-note-values`, on first use; in no first open (Music's is at its budget).
 * Without this the ops, which music-core loads on use and the AI panel loads too, would be a
 * chunk of their own beside the dialog's. The reference recording's strip
 * and its playback, storage and export (docs/spec/music/reference.md) and the piano roll
 * and MIDI keyboard (docs/spec/music/editor.md) join it on use; so do Export › Stems's dialog
 * and ZIP (docs/spec/music/interchange.md, Stems), too small for a request of their own.
 */
export const musicNoteValues =
  /\/(?:apps\/music\/src\/(?:(?:Transpose|StemsDialog)\.svelte|stems\.ts|MidiInput\.svelte|midi-in\.ts|roll\/(?:PianoRoll\.svelte|CurveRow\.svelte|roll\.ts)|reference\/(?:ReferenceStrip\.svelte|recording\.ts))|packages\/music-core\/src\/(?:stem-files|record-take|played-notes|ops\/(?:late|stretch|apply-played|apply-curve|apply-respell))\.ts)(?:\?|$)/

/**
 * Music's Marks and Master tabs and its problems list as ONE lazy chunk, `music-late`, fetched
 * right after the first open (`late-parts.svelte.ts`), so they are no request each.
 */
export const musicLate =
  /\/apps\/music\/src\/(?:DrumGrid|MarksPanel|MasterPanel|LyricVersions|IssueList)\.svelte(?:\?|$)/

/**
 * Inspect document (docs/spec/office-hidden-data.md, Editors): the shell's dialog and the
 * hidden-data core as ONE lazy chunk, `hidden-data`, loaded by the first File › Inspect
 * document…; in no first open and not in the shell's initial JavaScript. Without this the core
 * and the dialog are two requests on use. What the core shares with every Office save (the
 * package and XML helpers of `@gladoffice/ooxml-repair`) stays where Rollup puts it.
 */
export const hiddenData =
  /\/(?:apps\/web\/src\/components\/HiddenDataDialog\.svelte|packages\/ooxml-repair\/src\/hidden-data\/[^/?]+\.ts)(?:\?|$)/

/**
 * The desktop app's update dialogs as ONE lazy chunk, `app-updates`: Updates & storage
 * (docs/spec/desktop.md) and the first-run and Ask me questions (desktop-electron.md, Updates),
 * all loaded on use and only in the desktop app, so the questions take no request of their own.
 * Only the three components: what Updates & storage shares with the Install dialog stays where
 * Rollup puts it.
 */
export const appUpdates =
  /\/apps\/web\/src\/components\/(?:AppUpdatesDialog|UpdateSettingPrompt|UpdateReadyPrompt)\.svelte(?:\?|$)/

/**
 * PDF's idle part (docs/spec/editors/pdf.md, PDFium off the page thread): the page-side clients
 * of the PDFium worker (`worker-client.ts`) and of the one that finishes saves
 * (`finish-off-page.ts`), one chunk fetched when the open page is idle instead of two tiny ones
 * (AGENTS.md pitfall 9). They stay out of every first open: their `new Worker(new URL(...))`
 * would put the worker scripts there. The font subsetter is a chunk of its own: other editors
 * and the shell load it, and would load PDF's parts with it.
 */
export const pdfIdle =
  /\/apps\/pdf\/src\/engine\/(?:pdfium\/worker-client|pdfdoc\/finish-off-page)\.ts$/

/**
 * `@gladoffice/pdf-text` without the subsetter and the shaper: ONE chunk,
 * `pdf-text`, which every PDF export loads (Docs' `docs-print`, Sheets' print pages, the
 * artboard's, the e-book's and the email viewer's). Rollup leaves it unnamed; it is named here
 * so the page pictures (`page-svg.ts`), which only Docs' export and Sheets' print pages use,
 * and the notice of the texts search does not find join it instead of being a request of their own, and never `docs-print`, which would have
 * Sheets fetch Docs' export. Not `pdf-idle` either: PDF's idle fetch would then wait for this
 * chunk and pdf-lib through `page-svg.ts`'s import of the words.
 */
export const pdfText =
  /\/packages\/pdf-text\/src\/(?:index|faces|pdf|picture|shaped-font|tags|words|page-svg|picture-notice|picture-sample)\.ts$/

/**
 * tesseract.js's page side with `regenerator-runtime`: ONE chunk, `tesseract`, though
 * `loadFontkit` loads the runtime too (fontkit's Indic shapers need its global;
 * docs/spec/fonts.md, Script fallback). The runtime stays here instead of a 7 KB chunk of its
 * own (AGENTS.md pitfall 9): fontkit's loads fetch tesseract's few KiB of page code with it,
 * where joining fontkit's or pdf-text's chunk would have every OCR fetch 700 KB of fontkit or
 * the PDF export's parts.
 */
export const ocrRuntime =
  /\/node_modules\/(?:regenerator-runtime\/|tesseract\.js\/(?:src\/|package\.json))/

/**
 * Docs' PDF export (`apps/docs/src/web/pdf-export/`), which imports pdf-lib and its fonts
 * statically: ONE chunk, `docs-print`, that the opened editor fetches while idle
 * (shell-registry.ts, `likelyAfterOpen`) for Print and Export as PDF. Nothing else joins it:
 * any part of this chunk waits for pdf-lib (about 185 KiB Brotli through its static imports;
 * docs/spec/architecture.md, Chunk grouping rules).
 */
export const docsPrintParts = /\/apps\/docs\/src\/web\/pdf-export\/[^/]+\.ts$/

/**
 * Docs' text parts, which import no pdf-lib: the chart preview's SVG drawing
 * (`@gladoffice/docs-core` protected-render `chart-svg` and every `chart-*` part it imports), which a
 * chart block loads when it first draws; the plain-text session of Markdown, text and HTML
 * files (`web/markdown-session.ts`, `web/text-format-adapter.ts`), which only such a file's
 * opening loads; the Markdown reader and writer and the HTML import
 * (`renderer/markdown-files.ts`, `renderer/html-import.ts`), which Save As Markdown, an HTML
 * `w:altChunk` part and the AI's create_document load on use; the HTML export writer
 * (`renderer/html-export.ts`) with the image, EPUB and HTML export actions
 * (`renderer/file-export-more.ts`, out of Docs' first open, 2026-12-11); the inline save's chart patcher and its data-binding pass, which
 * the inline parse also loads for a file with bound controls (`docx-data-binding.ts`); and the code of the AI's field, list,
 * tab-stop, row-height, cover-page, alt-text, arrange, bookmark-delete and find-replace ops and the accessibility checker with the list marker overlay they share with the list dialogs
 * (`ai/more-ops.ts` and what it imports, `editor/numbering-overlay.ts`, the number styles
 * `editor/list-formats.ts` the define dialogs share, Word's multilevel list library
 * `renderer/multilevel-library.ts` of the Multilevel List gallery, the list dialogs' numbering
 * actions `renderer/numbering-dialog-actions.ts`; docs/spec/
 * docs-shared-agent.md, List numbering); what records typing in the cells of a nested table
 * (`editor/nested-changes.ts`, for the first click into one); and the save's serialization (`renderer/doc-bytes.ts`,
 * which the first save or recovery copy loads); and the page's own Word parser with the preview of
 * changed styles (`renderer/engine-on-use.ts`); Replace All outside the body
 * (`renderer/replace-elsewhere.ts`); and the reading of a paste
 * (`renderer/paste-html.ts`), which a paste before it is in waits for; and Update Field on the
 * numbers of captions (`editor/caption-numbers.ts`), a new bookmark (`editor/new-bookmark.ts`),
 * what Dictate does (`dictation-run.ts`) and Accept and Reject of tracked changes
 * (`editor/settle-revisions.ts`, for the Review tab and the AI's ops); and the checks and changes
 * of the AI's own text and table ops (`ai/ops/{runners,validate}.ts`, `ai/table-ops.ts`,
 * `ai/table-cells.ts`, `ai/inherit-formatting.ts`, `ai/more-op-catalog.ts`), which the ops here
 * import: the ribbon's ops and table commands open with `ai/ops/{shape,paragraph-runners}.ts`
 * and `editor/table-grid.ts` alone; and the keys of a Markdown, text or HTML file
 * (`renderer/markdown-keymap.ts`), which come with its session, what a save patches in the file's
 * own paragraphs (`editor/convert/save-patches.ts`), and Accept All and Reject All of the changes
 * the editor does not list (`settle-elsewhere.ts` of the renderer and of `editor/`). ONE chunk, `docs-text`,
 * fetched while idle (shell-registry.ts, `likelyAfterOpen`), so they stay out of Docs' first open without
 * waiting for pdf-lib (owner, 2026-11-28; docs/spec/docs-word-fidelity.md, Budgets). They were
 * in `docs-print` from 2026-11-25, where a chart or an .md file cost about 208 KiB cold.
 */
export const docsTextParts =
  /\/(?:apps\/docs\/src\/web\/(?:markdown-session|text-format-adapter)|apps\/docs\/src\/renderer\/(?:dictation-run|doc-bytes|engine-on-use|file-export-more|html-export|markdown-files|html-import|paste-html|paste-html-cleanup|multilevel-library|numbering-dialog-actions|replace-elsewhere|settle-elsewhere|markdown-keymap)|packages\/docs-core\/src\/(?:accessibility(?:\/fake-heading)?|chart-part-patches|docx-data-binding(?:-write)?|i18n\/(?:strings-paste|paste\/zh(?:-TW)?)|editor\/protected-render\/chart-(?:svg|axes|plots|depth|lines|scale)|editor\/(?:convert\/(?:save-plan|save-patches|cell-writer)|unsettled-changes|settle-(?:current|revisions|elsewhere)|numbering-overlay|list-formats|own-copy|caption-numbers|field-runs|char-line|new-bookmark|nested-changes|paste-(?:picture|text|web-html|word)|markdown-paste)|ai\/(?:ops\/(?:runners|validate)|table-ops|table-cells|inherit-formatting|more-op-catalog|more-ops|field-ops|list-ops|tab-ops|table-row-ops|cover-op|arrange-op|bookmark-delete-op|find-replace-op|alt-text-op|accessibility-tool)))\.ts$/

/**
 * The LaTeX parser of equations and the OMML → LaTeX reader (`@gladoffice/math-latex/parse`,
 * docs/spec/equations.md):
 * about 9 KB Brotli that Docs loads right after opening and the equation dialogs on use.
 * One chunk of its own, never merged into the OMML readers every Docs first open loads
 * (coordinator, owner-delegated, 2026-11-26: lazy-load first).
 */
export const latexParser =
  /\/packages\/math-latex\/src\/(?:parse|latex-parser|ast|errors|omml-to-latex)\.ts$/

/**
 * The search lexicon's query expander (`@gladoffice/artboard/search/expand`, with the shard
 * hashing it imports, as before) and the one expander over the template files' shards
 * (`@gladoffice/templates/lexicon`, about 0.3 KB): one chunk, `expand`, which the template
 * search, the style picker and the image library load anyway. The lexicon module on its own
 * was a chunk more in the image library's import list (72 bytes in the image editor's first
 * open) and a request more on a library's first search (docs/spec/libraries.md, 9).
 */
export const lexiconExpand =
  /\/packages\/(?:artboard\/src\/search\/(?:expand\.ts|lexicon-shards\.mjs)|templates\/src\/lexicon\.ts)$/

/**
 * The image editor's Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale & Enhance):
 * the dialog with its page-side client and tile maths and the job on another editor's picture, as
 * ONE chunk, `upscale`, loaded when the Image menu's or the Crop
 * flyout's row is chosen or the AI's `upscale` op runs; in no first open. Left to Rollup they
 * were six chunks of 0.3 to 3 KB, each a request on first use (AGENTS.md pitfall 9). Colorize's
 * client and merge (docs/spec/image-editor.md, Colorize) join it: a few KB, the same dialog and
 * model worker.
 */
export const upscaleParts =
  /\/packages\/(?:image-editor\/src\/size\/upscale-picture\.ts|cutout\/src\/(?:upscale-(?:dialog|client|tiles)\.ts|colorize(?:-client)?\.ts|UpscaleDialog\.svelte))(?:\?|$)/

/**
 * The menu commands of both, beside `upscale` and not in it: they import the editor's
 * own code, and Design and Slides load `upscale` without the editor. In one chunk with it they
 * made Rollup cut the image editor's first open in two (3 KB Brotli).
 */
export const upscaleCommands =
  /\/packages\/image-editor\/src\/size\/(?:upscale|colorize)-command\.ts$/

/**
 * The image editor's long actions with the small parts several on-use parts share and its
 * first open never runs (docs/spec/image-editor.md, Budgets): `editor/long-actions.ts` (the work the
 * document queue runs: Patch, fills, paste and drop, turns), the Ellipse and Feather masks (`selection-shapes.ts`: the
 * Ellipse tool, the Feather row, the AI's ops), a frame handle's reach (`frame-reach.ts`: the
 * Move frame's handles, the Crop tool) and the shortcuts list's sections and shown keys
 * (`key-sections.ts`: the list, the command search), and the parts the Move tool's Align, the
 * shape tools' Rasterize and Smart Upscale share with the AI's layer tools (`align-offset.ts`,
 * `shape/drop-source.ts`), and the busy editor's inert walk (`editor/inert-except.ts`; out of
 * the first open), what draws a very large picture and lets its idle layers rest (`editor/large-view.ts`, `editor/rest-layers.ts`) and the standalone modal's turn (`editor/modal-answer.ts`, which only on-use
 * parts call), and what only the long actions import, on use: the paste (`paste.ts`), Remove
 * Background's merge (`cutout.ts`) and the PDF page picker (`formats/PdfPage.svelte`), and the
 * Brush settings panel with its dial and previews (`brush/BrushSettings.svelte`,
 * `brush/AngleDial.svelte`, `brush/preview.ts`; opened by the options bar's button or F5), the
 * Preset button, the preset picker and its choosing (`brush/PresetButton.svelte`,
 * `brush/PresetPicker.svelte`, `brush/choice.ts`, `brush/presets.ts`), the brush media's loader
 * (`brush/media.ts`: its 16 WebP tips and papers are the chunk's assets, so they join the
 * editor's offline list), and the stroke engine with its field table, bitmap tips, grain, ink,
 * jitter and wet media (`stroke.ts`, `brush/{begin,fields,bristles,grain,ink,random,wet}.ts`;
 * a press before they arrive waits for them, docs/spec/image-editor.md, Brush engine ›
 * Loading), and the loaders of Smart Upscale, Colorize, the shortcuts list and the command
 * search (`editor/on-use.ts`: their lists of files, 0.2 KB Brotli, left the first open on
 * 2026-12-16) and of the packs' tools, options and commands (`packs/on-use.ts`, about 0.9 KB): ONE
 * chunk, `long-actions`, with `image-paint` (below) beside it, the Layers column, its
 * editable names and its rows' choosing (`layer-rows.ts`), which the
 * opened editor fetches while idle (shell-registry.ts, `likelyAfterOpen`). Left to Rollup the
 * small modules would be chunks of their own, each a request on first use, and the last three
 * joined a 287 KB Brotli chunk with three.js and Audio's encoders (2026-12-12).
 */
export const imageOnUse =
  /\/packages\/image-editor\/src\/(?:(?:editor\/(?:long-actions|large-view|rest-layers|inert-except|modal-answer|on-use)|packs\/on-use|frame-reach|key-sections|layer-rows|paste|cutout|brush\/(?:preview|choice|begin))\.ts$|(?:editor\/LayersColumn|LayerName|formats\/PdfPage|brush\/(?:BrushSettings|AngleDial|PresetPicker|PresetButton))\.svelte(?:\?|$))/

/**
 * The stroke engine, its dabs, Patch and the small mask and shape helpers that the image ops of a batch recipe and
 * of the agent take without the editor: a chunk beside `long-actions`, which imports it. In
 * `long-actions` they made that chunk, and the editor's own code behind it, theirs, so Rollup cut
 * the editor's first open in two (3 KB Brotli). For the same reason `size/upscale.ts` is in
 * `image-size` and not with its menu command in `upscale`.
 */
export const imagePaint =
  /\/packages\/image-editor\/src\/(?:selection-shapes|align-offset|shape\/drop-source|stroke|clone|patch|pixel\/stroke|tools\/(?:retouch\/(?:clone-paint|dabs)|paint\/filters)|brush\/(?:ids|curve|media|presets|fields|bristles|grain|ink|random|wet))\.ts$/

/**
 * A layer's pixels outside the canvas, a layer at rest (`rest.ts`), and the document's steps that later parts take
 * (`doc-steps.ts`): a chunk of their own beside `long-actions`, which imports it:
 * the codec, the sizes and the texts import it too, and Batch convert, PDF and XPS reach those
 * without the editor. In `long-actions` it made that chunk theirs, so Rollup cut the editor's
 * first open in two (2 KB Brotli). What composites the layers (their model, styles and blend
 * modes, the adjustments' maths and registry), which every picture with layers loads beside it,
 * joins it: 19.5 KB instead of 21.7 KB in 8 chunks. So do the small helpers without an import of
 * their own that its users share (a path's outline, a warp's triangles, a mask's size, the grown
 * selection, a PSD's effects): a chunk each, they compressed worst of all.
 */
export const imageOutside =
  /\/packages\/image-editor\/src\/(?:outside|doc-steps|rest|whole|mask-scale|formats\/psd-effects|tools\/(?:pen\/path|select2\/grow)|warp\/raster|layers\/(?:composite|mask-value|model|native-blend|psd|several|style)|adjust\/(?:auto|maps|maths|registry|[\w-]+\.adjustment)|filters\/blur)\.ts$/

/**
 * The picture document as the editor's first open and a batch recipe on the Convert page both
 * take it: its layers, history, selection and the paint options, code only, as ONE chunk,
 * `image-document`. Left to Rollup, the recipe reached these inside the editor's own code, so
 * its first open was cut in seven (3 KB Brotli) and a recipe loaded the editor's screen.
 */
export const imageDocument =
  /\/packages\/image-editor\/src\/(?:doc|history|save-formats|pixels|transform|selection|fill-mode|paint|brush\/start)\.ts$/

/** The image editor's text layers, drawn and edited again: ONE chunk (8 KB instead of 9 KB in 6). */
export const imageText =
  /\/packages\/image-editor\/src\/text\/(?:commit|draw|extra|layout|on-path|psd-only|runs|warp)\.ts$/

/** What changes a picture's size, frame or angle: ONE chunk (5 KB instead of 7 KB in 7). */
export const imageSize =
  /\/packages\/image-editor\/src\/(?:fit-into|size\/(?:canvas|fit|fit-editor|map-texts|reframe|resize|scale-sources|turn|upscale)|rotate\/angle|text\/affine|tools\/select\/crop-frame)\.ts$/

/**
 * The image editor's pixel filters (`src/filters/<name>.ts`, 0.3 to 1.4 KB Brotli each) as ONE
 * chunk, `image-filters`, loaded with the first filter chosen: 4.4 KB instead of 7.9 KB in 14
 * chunks, as they compress together. Not `look.ts`, which imports the looks and through them
 * these filters, nor `blur-background.ts`, which has a chunk with its command's parts, nor
 * `blur.ts` and `def.ts`, which layer styles and the filter dialog import without a filter.
 */
export const imageFilters =
  /\/packages\/image-editor\/src\/filters\/(?:add-noise|auto-enhance|comic|emboss|film-grain|find-edges|flare|gaussian-blur|glitch|halation|halftone|high-pass|light|light-leak|median|motion-blur|pencil-sketch|pixelate|rainbow|reduce-noise|remove-scratches|replace-sky|smooth-skin|unsharp-mask|vignette)\.ts$/

/**
 * The dialogs of the image editor's adjustments as ONE chunk, `image-adjust`, loaded with the first
 * one opened: 7.2 KB Brotli instead of 10.9 KB in 10 chunks, as they compress together. Not
 * `Buttons.svelte`, which the filter and look dialogs import too.
 */
export const imageAdjust =
  /\/packages\/image-editor\/src\/adjust\/(?:AutoEnhance|AutoRow|BlackWhite|ColorBalance|Curves|GradientMap|Histogram|Levels|Markers|Sliders|Threshold)\.svelte(?:\?|$)/

/**
 * The image editor's dialogs that only the opened editor loads, for the same reason ONE chunk,
 * `image-dialogs` (4.6 KB instead of 6.4 KB in 5). Apart from `image-adjust`, which the
 * adjustments' registry can load without the editor: together they made the editor's own code
 * theirs, so Rollup cut its first open in two (4 KB Brotli). Not the look dialog, which imports
 * `looks/open.ts`, which loads it. The Text tool's box, options and warp preview join them
 * (11.6 KB instead of 13.5 KB in 6): the same fields, over the same text layers.
 */
export const imageDialogs =
  /\/packages\/image-editor\/src\/(?:size\/(?:CanvasSize|ImageSize)|rotate\/RotateAngle|text\/(?:FontButton|TextBox|TextOptions|TextToolOptions|WarpText)|layers\/LayerStyle)\.svelte(?:\?|$)|\/packages\/image-editor\/src\/(?:editor\/text-box|text\/(?:editing|warp-preview)\.svelte)\.ts$/

/**
 * The image editor's small tools, panels and dialogs that only the opened editor loads, in FOUR
 * chunks by what is used together: the bars, menu rows and handles the editor fetches right after
 * its first open (`image-bars`), and on first use the tools with their options (`image-tools`), the
 * Layers and History panels (`image-panels`), the filter and look dialogs (`image-looks`). About
 * 44 KB Brotli instead of 61 KB in 46 chunks, and later tools open at once. A module a batch recipe or the
 * agent takes without the editor (`select2/grow.ts`, `retouch/dabs.ts`, `looks/looks.ts`…) joins
 * none of them, for the reason `imagePaint` gives.
 *
 * After them the parts of 0.2 to 0.8 KB that load without the editor too, by what loads them, as
 * the whole editor's budget counts each chunk's worse compression: what applies a look
 * (`image-look-run`), the small picture files (`picture-files`), what a file holds that a save
 * loses (`picture-losses`), the frame of a dialog (`image-dialog-parts`) and the reader of text in
 * a picture (`image-ocr`). Each imports only what every one of its parts' users has loaded, so a
 * part that needs more (`layers/psd.ts`, `size/fit-editor.ts`) is with what it imports instead.
 */
export const imageUseChunks: [name: string, modules: RegExp][] = [
  [
    'image-bars',
    /\/packages\/image-editor\/src\/(?:(?:editor\/(?:FeatherRow|ToolOptions|ZoomBar)|pixel\/GridButton)\.svelte(?:\?|$)|(?:editor\/(?:align|brush-cursor|menu-rows|move-handles|move-live|several)|rotate\/(?:angle-icon|row))\.ts$)/,
  ],
  [
    'image-tools',
    /\/packages\/image-editor\/src\/(?:tools\/(?:(?:bucket|focus|gradient|shapes|tone)\.svelte|heal|pen|spot-heal|stamp|paint\/dab|pen\/state\.svelte|retouch\/clone-brush\.svelte)\.ts$|tools\/(?:paint\/(?:Bucket|Dab|Gradient|Shape)Options|pen\/PenOptions|retouch\/RetouchOptions|ai-fill\/AiFillOption)\.svelte(?:\?|$)|tools\/select\/outline\.ts$|pixel\/(?:mode|options|pencil\.svelte)\.ts$|pixel\/(?:PencilOptions|PixelOption)\.svelte(?:\?|$))/,
  ],
  [
    'image-tools',
    /\/packages\/image-editor\/src\/(?:tools\/(?:crop\.svelte|ellipse|magnetic|polygon-lasso|quick-select|select\/magnetic-options\.svelte|select2\/(?:options\.svelte|subject))\.ts$|tools\/(?:select\/(?:CropOptions|Hint|MagneticOptions)|select2\/QuickSelectOptions)\.svelte(?:\?|$)|warp\/(?:liquify\.svelte|mesh)\.ts$|warp\/(?:FingerOption|LiquifyOptions|MeshOptions)\.svelte(?:\?|$))/,
  ],
  [
    'image-panels',
    /\/packages\/image-editor\/src\/(?:(?:HistoryPanel|editor\/PopupMenus|layers\/LayersPanel)\.svelte(?:\?|$)|history-jump\.ts$|layers\/(?:adjustment|style-dialog)\.svelte\.ts$)/,
  ],
  [
    'image-looks',
    /\/packages\/image-editor\/src\/(?:(?:filters\/(?:FilterDialog|PlaceHandles)|looks\/LooksDialog|photo\/ReplaceSky)\.svelte(?:\?|$)|(?:filters\/(?:filter|run)|looks\/open|photo\/(?:blur-background|replace-sky)-command)\.ts$)/,
  ],
  [
    'image-look-run',
    /\/packages\/image-editor\/src\/(?:looks\/(?:layers|render)|filters\/look)\.ts$/,
  ],
  [
    'picture-files',
    /\/packages\/image-editor\/src\/(?:layer-keys|formats\/(?:avif-native|bmp|graphic|ico|orient))\.ts$/,
  ],
  [
    'picture-losses',
    /\/packages\/image-editor\/src\/formats\/(?:heif-boxes|ifd|losses|sniff)\.ts$/,
  ],
  [
    'image-dialog-parts',
    /\/packages\/image-editor\/src\/(?:DialogHeader|Question|adjust\/Buttons)\.svelte(?:\?|$)/,
  ],
  ['image-ocr', /\/packages\/image-editor\/src\/ocr\/(?:engine|read)\.ts$/],
]

/** The image editor's readers and writers of animated files, ONE chunk (2.6 KB instead of 3.5 KB in 5). */
export const imageAnimation =
  /\/packages\/image-editor\/src\/animation\/(?:apng|decode|encode|stills|webp-anim)\.ts$/

/**
 * Docs' ribbon, editor and table words in one language, always loaded together
 * (docs-core's `loadDocsStrings`): one chunk per language, so a language other than English
 * opens Docs with no request more than before (docs/spec/editors/document.md, First open).
 */
export const docsRibbonLocale =
  /\/packages\/docs-core\/src\/i18n\/(?:editor|ribbon|table)\/(?!en\.ts$)([\w-]+)\.ts$/

/**
 * The image editor's late strings in one language (`late/locales/<lang>.ts`, loaded when a
 * late part first shows a word): a chunk per language, English left with its importer. Left to
 * Rollup, the other 20 joined the 287 KB Brotli chunk above (2026-12-12), so the first late
 * word in any language but English loaded three.js too.
 */
export const imageLateLocale =
  /\/packages\/image-editor\/src\/late\/locales\/(?!en\.ts$)([\w-]+)\.ts$/

/**
 * The models worker's page side that Remove Background and Smart Upscale & Enhance share
 * (`@gladoffice/cutout`: the one-click cut-out's client and the channel to the worker, under
 * 1 KB together): one chunk, `cutout-client`, instead of the channel being a chunk of its own.
 */
export const cutoutClient = /\/packages\/cutout\/src\/(?:client|channel)\.ts$/

/**
 * Audio's effect parts (docs/spec/audio.md, Budgets): an effect's dialog (`EffectDialog.svelte`,
 * about 2 KB Brotli), the runner of its Preview and Apply (`effect-run.ts`) and the settings of
 * a track that ducks (`DuckingFields.svelte`) as ONE chunk, `effect-run`, loaded when the first
 * effect is opened or the first track ducks (and fetched while idle after the opening, kindBuild
 * `likelyAfterOpen`); in no first open. The dialog and the settings draw the unit field, which
 * nothing in Audio's opening does.
 */
export const audioEffectParts =
  /\/apps\/audio\/src\/(?:(?:EffectDialog|DuckingFields|TrackCurve)\.svelte|effect-run\.ts)(?:\?|$)/

/**
 * Code & Text's and Audio's Keyboard shortcuts lists (editors.md, Keyboard shortcuts button):
 * each list with its key table, which the editor's command search reads too, and the shared
 * table helper (`@gladoffice/ui/shortcut-table`), ONE chunk, `shortcut-table`, on first use
 * (kindBuild `onUseAfterOpen`, `shortcutListOnUse`), in no first open. Both editors' lists are
 * about 1 KB Brotli together: one request instead of a list and a shared table chunk each.
 */
export const shortcutTables =
  /\/(?:apps\/(?:code|audio)\/src\/(?:ShortcutsList\.svelte|shortcut-rows\.ts)|packages\/ui\/src\/shortcut-table\.ts)(?:\?|$)/

/**
 * Code & Text's diff view (docs/spec/editors/code-text.md, Compare): its pane and CodeMirror's
 * merge view (`@codemirror/merge`), ONE chunk, `code-diff`, on first use (kindBuild
 * `onUseAfterOpen`), in no first open. No existing chunk fits: `shortcut-table` is Audio's too,
 * which would then carry the merge view. The line diff (`agent/text-diff.ts`, about 1 KB) is not
 * in it: the code field imports it at once, so here it brought the merge view into Code's first
 * open (1,670 ms of 1,650, 2026-12-17); Rollup keeps it in the field's chunk.
 */
export const codeDiff = /\/(?:apps\/code\/src\/DiffView\.svelte|node_modules\/@codemirror\/merge\/)/

/**
 * Audio's sound model with what it opens with (docs/spec/audio.md, Budgets): the document
 * model (`audio-core/src/model.ts`, with `label-moves.ts`), its peaks, its resampler and the
 * range effects, ONE chunk, `peaks`, in Audio's first open. The effects and the resampler are
 * also imported by the parts loaded on use (the effect runner, speech's loudness), which
 * otherwise cut each into a chunk of its own, one request more each in the opening. So do the
 * speakers' order, the curves, a kept source and the project's fields, which the model reads:
 * 0.6 KB less in one chunk than in five. Not the project's tags (`project-meta.ts`, in
 * `soundTags`), which would bring the common metadata's reader into the opening.
 */
export const audioModelParts =
  /\/packages\/audio-core\/src\/(?:model|label-moves|peaks|resample|effects|speakers|track-curves|source-media|project-fields|mix|recorded|score-bytes)\.ts$/

/**
 * A sound file's tag reader and the one writer of Info into sound files (docs/format/
 * gladaudio.md, One save rule: `tags-file.ts`, `sound-write.ts`), with the Audio editor's
 * small use of them (`apps/audio/src/sound-info.ts`) and its save encoder (`encode/save.ts`;
 * build 27 had Audio's first open at 812 ms of 810 with it), as ONE chunk, `sound-tags`: the Audio
 * editor loads it beside an opened sound file's decoding and before any save or export of a
 * sound, out of its first open and preloaded while idle after it (likelyAfterOpen in
 * src/shell-registry.ts; the static import of review r11 put Audio's first open at 873 ms of
 * its 810 ms budget); the Music editor's audio export loads the writer with its reader on
 * use, one request instead of two. A WAV's cue-point reader and writer (`wav-labels.ts`, about
 * 1 KB, used only beside them) and the chapters' and a project's tags (`chapters.ts`,
 * `text-tags.ts`) join it: left to Rollup the first sat in the 500 KB MP3 encoder's chunk, which
 * a WAV with cue points then loaded and the offline copy lacked. Music's compressed audio
 * encoder (`apps/music/src/audio-encode.ts`, about 1 KB, out of Music's first open) joins it
 * too: every compressed export loads both, so one request instead of a chunk of its own.
 * So do the header sniffers (`sniff.ts`, about 2 KB): the writer and the decoder read them, and
 * Audio's opening held them for an MP3 save's bitrate alone. So do the project's tags with the
 * op that sets them (`project-meta.ts`, `ops-meta.ts`), which no command of the editor runs, and
 * a recovery copy's source (`recovery-source.ts`), which reads those tags and which this chunk
 * imports: in a chunk of its own the two would import each other.
 */
export const soundTags =
  /\/(?:packages\/audio-core\/src\/(?:tags-file|project-meta|ops-meta|recovery-source|sound-write|channel-mask|wav-labels|sniff|chapters|text-tags)|apps\/audio\/src\/(?:sound-info|encode\/save)|apps\/music\/src\/audio-encode)\.ts$/

/**
 * The MP4 and M4A writers' small helpers: the AAC encoder choice and the export-time cleaner
 * every MP4 writer runs (`mp4-times.ts`, about 0.5 KB, which Rollup left in a chunk of its
 * own); one request on export, never in a first open.
 */
export const mp4Helpers = /\/packages\/audio-core\/src\/encoders\/(?:aac-choice|mp4-times)\.ts$/

/**
 * Save As Ogg Opus's mix-down and encoder (`encoders/encode.ts`, `opus.ts`, `resample-stereo.ts`;
 * docs/spec/audio.md, Budgets) as ONE chunk, `ogg-opus`, on use. Left to Rollup they sat in the
 * 555 KB MP3 encoder's chunk, whose other modules import three.js, the artboard's mount and the
 * image editor: one Save As Ogg loaded about 2.7 MB, and Audio's offline copy with them.
 */
export const oggOpus = /\/packages\/audio-core\/src\/encoders\/(?:encode|opus|resample-stereo)\.ts$/

/**
 * The FLAC file writer Audio preloads after its opening (`audio-core/src/flac.ts`, kindBuild
 * `likelyAfterOpen`) with the encoder it wraps (`music-core/src/flac.ts`), as a chunk of their
 * own, `flac`: with `encode.ts` in `ogg-opus`, Rollup moved them into the MP3 encoder's chunk,
 * and Audio's idle preload then fetched that chunk's video export imports (140 files, not 26).
 */
export const audioFlac = /\/packages\/(?:audio|music)-core\/src\/flac\.ts$/
