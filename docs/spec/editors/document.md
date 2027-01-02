<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Document (Docs)

Part of [editors.md](../editors.md).

## Document (Docs, `.docx`)

- **Now:** native Svelte Docs around Tiptap and `docx-engine`, with a temporary
  provider-gated legacy React AI boundary until phase 9b.
- **Phase 6a (done):** the framework-free core (Tiptap schema and extensions, DOCX
  import/export glue, comments, revisions, header/footer text, fields, page setup,
  pagination, the AI op catalog and the docs string tables) lives in `packages/docs-core`.
  The React island, the Svelte UI and the CLI import it from there.
- **Phase 6b:**
  - The UI (ribbon, panels, dialogs and context menus) is rewritten in Svelte 5 and
    driven by one command registry.
  - The Tiptap editing core, the DOCX import/export and the fidelity tests stay.
  - Preserve the existing Docs features and pass the milestone regression checks on
    the Svelte UI. Dedicated tests for every feature are not required; deletion of
    unused React UI may follow as cleanup (owner decision, 2026-10-10).
  - The optional legacy AI panel and selection popover retain a separate temporary
    adapter until their phase 9b replacement. They are excluded from the native
    document controller and keep existing configured-provider behavior; this does
    not defer any ribbon, editing, panel or dialog migration outside that AI boundary.
- **First open** (owner decision, 2026-11-10: fewer requests and bytes per first open).
  The assistant's store access and its page setup, note and header tools load with the
  agent surface on first use or while idle with a provider configured. The writer supplies
  its own language directive. Find, section edits and undo use the shared document stores
  synchronously. Acceptance (docs-lazy-panels.test.ts): `Docs first open keeps assistant
tools out of the static imports`.
  Opening a document downloads the English dictionaries only. The
  dictionaries of any other UI language (three files, shared with the shell's agent dock:
  `ai/`, `app/`, and `ribbon/` with the small `editor/` and `table/`) load on demand: before the editor mounts, and before a language switch
  takes effect (whether the switch comes as the shell's event or through the editor
  handle), so no label shows a second language or stays English; a failed load (offline before they
  were cached) leaves the labels English. The font subsetter (`@gladoffice/pdf-text/subset`) and its
  WASM load on the first embedded face of a PDF export; they are among Docs' likely parts
  (shell.md, No editor before the first open), fetched while the opened editor is idle,
  and no opening waits for them. The SHA-256 code (`@noble/hashes`) that names a saved
  file's new pictures and gives its new drawings their ids loads with the first save that
  changes the file; it is also among Docs' likely parts. The Markdown parser (`marked`)
  loads with the first plain-text paste that looks like Markdown; it is among Docs' on-use
  parts. Every ribbon tab except Home loads on its first use
  (`Ribbon.svelte`, `ribbon-tabs.ts`): while it loads, the ribbon keeps its height and
  the tab strip keeps its keyboard access (arrow keys, Home, End, the density
  shortcuts). Those tabs are among Docs' on-use parts, which the idle preload fetches
  for an open Docs tab (shell.md, Idle preload of the main editors). The Review tab brings the
  code of Accept and Reject (`settle-command.ts`; the settling itself is in the `docs-text`
  chunk, a likely part, with what Accept All and Reject All settle outside the text), so their
  buttons are never there before it. In that chunk too: what a save patches in the file's own
  paragraphs, and the keys of a Markdown, text or HTML file, which load with its session before
  the editor mounts. Dialogs load the
  same way when they first open (`docs-dialogs.ts`): Print and print preview, the list,
  table, font, paragraph, style, picture, field, zoom, equation and word count
  dialogs, Paste Special, Preferences, AutoCorrect, Shortcuts and protection; the
  password prompt of an encrypted file loads with its decryption. While a dialog loads
  nothing shows; a failed load is reported. The ruler and the side
  panels load when first shown (`docs-panels.ts`); idle preload includes the ruler,
  Navigation, Comments, Styles and Compare. The Markdown tools load for a Markdown file.
  Find stays in the first open, as what is typed right after Ctrl+F would go into the
  document while it loads. The Paste Options button and the right-click menu of the Home tab's
  style cards load just after the first paint, in one chunk; a paste before it is in shows no
  button, and a right-click on a card the browser's own menu. The Ask AI popover loads the same way, and
  only once an AI provider is configured. Acceptance:
  `a ribbon tab other than Home loads on first use and renders as before`,
  `the ribbon keeps its height while a tab loads`,
  `a dialog loads when it first opens and shows the same content once loaded`,
  `no first-open module imports a dialog statically`,
  `a panel loads when it first opens and shows the same content once loaded`,
  `no first-open module imports a side panel statically`,
  `the Ask AI popover loads only once an AI provider is configured`,
  `Docs loads the dictionaries of the UI language on demand`,
  `Docs live language switch relabels the ribbon without an edit`,
  `Docs first open holds no other language's dictionaries`,
  `Docs first open excludes the font subsetter and its WASM`,
  `Docs first open excludes the SHA-256 code of a save`,
  `Accept and Reject come with the Review tab, out of Docs' first open`.
- **`.gladdoc`** (owner decision, 2026-11-24, Alpha): a git-friendly native format, a codec
  at the package boundary; Save as type, folder form, CLI and MCP ([gladdoc.md](../gladdoc.md)).
- **Acceptance:**
  - `docx opens, edits and saves; untouched parts stay byte-identical`
  - `a saved <file> passes the Office schema check`: the last step of every save is the
    Office compatibility repair (architecture.md, Office compatibility on save)
  - `docx corpus round-trips`
  - `Docs UI follows language and theme live`

### Docs UI (phase 6b)

- **Host and lifecycle.** The Svelte entry receives an injected host built from
  `EditorContext`. Core code never reads `window.desktop` or another global host.
  Clipboard, attachment and provider capabilities are explicit dependencies;
  independent editors cannot borrow each other's host. An unavailable capability
  keeps the existing local fallback or reports an unsupported operation.
  File lifecycle actions also receive their host explicitly. HTML export builds
  the same standalone document in both UIs and reports cancellation or failure
  without sending content to another editor's host. Its `<html lang>` is the language
  of the document's text, as for Design's HTML export (Design, HTML export language):
  detected from the text, else the interface language; a right-to-left language adds
  `dir="rtl"` while the document keeps its own layout direction (`dir="ltr"` on the
  content when the editor lays it out left to right). Acceptance: `Docs HTML export
declares the language of a Chinese, an Arabic and an English document`.
  Opening may temporarily change the editor while it hydrates. Those intermediate
  dirty reports do not reach the shell, even when the user opens preferences or
  shortcut help before parsing finishes. Once serialization is ready, the latest
  settled state is published; real edits made during a progressive open remain dirty.
  The shell owns file pickers, dirty state, recovery, tabs and saving to disk.
  `EditorHandle.save()` only serializes: untouched imports return their original
  bytes, edits use the existing save plan, and disposal releases editor listeners,
  timers and object URLs. `EditorHandle.saved(file)` adopts the name and identity
  returned by the shell after a successful save. Derived documents use
  `EditorContext.openNew(file)`; exports use `EditorContext.exportFile(file)` and
  treat `false` as cancellation. Exports do not enter recent files. The iframe
  follows the shell focus guard: focus is restored only while it already owns
  focus, during a user key or pointer gesture, or through `EditorHandle.focus()`.
  Markdown import uses `@gladoffice/markdown-docx` rather than the CLI's Node adapter.
- **Migrated UI contracts.** Navigation, search and Go To follow
  [docs-navigation-ui.md](../docs-navigation-ui.md); ruler and page setup follow
  [docs-page-setup-ui.md](../docs-page-setup-ui.md); comments, revisions and comparison
  follow [docs-review-ui.md](../docs-review-ui.md). Preferences and shortcuts follow
  [docs-preferences-ui.md](../docs-preferences-ui.md); protection and passwords follow
  [docs-protection-ui.md](../docs-protection-ui.md); password-encrypted files follow
  [docs-encrypted-files.md](../docs-encrypted-files.md) and embedded HTML (`w:altChunk`)
  [docs-alt-chunks.md](../docs-alt-chunks.md); font and paragraph dialogs follow
  [docs-format-dialogs-ui.md](../docs-format-dialogs-ui.md); table dialogs follow
  [docs-table-dialogs-ui.md](../docs-table-dialogs-ui.md); printing and pagination
  preview follow [docs-print-ui.md](../docs-print-ui.md); list dialogs follow
  [docs-list-dialogs-ui.md](../docs-list-dialogs-ui.md). Design and Layout follow
  [docs-design-layout-ui.md](../docs-design-layout-ui.md); References follows
  [docs-references-ui.md](../docs-references-ui.md); Insert follows
  [docs-insert-ui.md](../docs-insert-ui.md); picture tools and dialogs follow
  [docs-picture-tab-ui.md](../docs-picture-tab-ui.md) and
  [docs-picture-dialogs-ui.md](../docs-picture-dialogs-ui.md); field and prompt dialogs
  follow [docs-field-prompt-ui.md](../docs-field-prompt-ui.md); headers, footers and notes
  follow [docs-header-footer-ui.md](../docs-header-footer-ui.md). Home Font follows
  [docs-font-group-ui.md](../docs-font-group-ui.md); table tabs follow
  [docs-table-tabs-ui.md](../docs-table-tabs-ui.md). Home Paragraph, Shape Format,
  the context menu and image viewer follow
  [docs-paragraph-group-ui.md](../docs-paragraph-group-ui.md),
  [docs-shape-tab-ui.md](../docs-shape-tab-ui.md),
  [docs-context-menu-ui.md](../docs-context-menu-ui.md) and
  [docs-image-viewer-ui.md](../docs-image-viewer-ui.md). Responsive acceptance follows
  [docs-layout-ui.md](../docs-layout-ui.md); the retirement evidence map is
  [docs-svelte-acceptance.md](../docs-svelte-acceptance.md). Initial focus follows
  [docs-initial-focus.md](../docs-initial-focus.md), and Markdown conversion follows
  [docs-markdown-ui.md](../docs-markdown-ui.md). The complete ribbon follows
  [docs-ribbon-ui.md](../docs-ribbon-ui.md). These contracts and their tests
  remain acceptance gates for the final Svelte production entry.
  Temporary adapters publish shallow reactive props: assigning updated props must
  preserve opaque document and request identities, while changed values and newly
  supplied optional props remain reactive. Nested data is owned by the caller;
  the bridge does not wrap document objects in new deep proxies on every render.
- **Commands.** One typed registry describes command ids, translated labels,
  groups, shortcuts, enabled state and checked state. The ribbon, context menus,
  keyboard and shell command palette dispatch through it. Disabled commands cannot
  mutate a document, and a missing id is rejected rather than silently ignored.
  Commands preserve the selection when opening a control and participate in the
  existing document undo history.
  On a Mac ⌘← and ⌘→ stay in their line: at its end they no longer select a picture beyond it,
  which the next letter typed replaced (2026-12-22, every browser there; `mac-line-keys.test.ts`
  in docs-core, and on macOS WebKit `an opened document requests nothing from another origin
and keeps its linked pictures`).
  Browser launchers include Print, Export PDF, Export Pages as Images, Export HTML,
  Preferences and Keyboard Shortcuts.
  Their File menu entries use the same command definitions as keyboard dispatch in
  both the transitional React UI and Svelte. Print/export require a loaded document;
  preferences and shortcut help remain available without one. Zoom keys preserve
  the document's content, selection and undo history and clamp to 10–500 percent.
  Print and Shortcuts handle Mod+P and Mod+/. Mod+=, Mod+-, and Mod+0 zoom the
  document, and Mod+K opens Insert Link and calls `preventDefault()` so the shell
  palette remains closed. Hanging indent uses Mod+Alt+Shift+] to increase and
  Mod+Alt+Shift+[ to decrease. Mod+T and Mod+Shift+T remain browser tab commands.
  Home Editing is available on Mac as well as other platforms. Compare chooses its
  input with `platform.files.open` and keeps the current document tab active.
  There are no Zotero commands. Preview Export PDF
  opens Print, where the browser can save a PDF. File › Export PDF and Export Pages as
  Images write real, paginated PDF and PNG bytes from the preview's pages (mixed paper
  sizes kept, text real and selectable) and follow
  [docs-pdf-export.md](../docs-pdf-export.md).
- **Editing and layout.** Tiptap core owns the ProseMirror editor directly, with no
  React bindings. Reuse `docs-core` import/save, schema, comments, revisions, fields,
  tables, numbering, sections and pagination. Preserve page gaps, headers/footers,
  notes, floating objects, rulers, zoom and print preview. Document content and
  exports stay independent of the chrome theme.
  Imported lists display `arabicAbjad` and `arabicAlpha` in their respective Arabic
  letter orders for items 1–28 (`Arabic list markers follow abjad and alphabetical order for items 1 through 28`).
  Legacy `FORMDROPDOWN` fields display the zero-based `w:result` entry, falling back
  to `w:default` and then index 0 (`legacy dropdown displays its selected entry and default without changing source XML`).
  A framework-free pagination controller shares the current canvas measurement,
  slicing and decoration pipeline between both UIs. It measures only its own
  editor surface. Disposal removes listeners and cancels pending measurement,
  font reflow and diagnostic animation callbacks; a late font-ready promise cannot
  update a closed editor or restart its timers.
  A page-anchored top-and-bottom text box over the body is a column-wide float in its
  anchor paragraph, pushed down to the box's page Y by top padding (only a negative
  shift, a box hanging above its anchor line, uses a negative top margin): WebKit
  places a float's `shape-outside` without its top margin, so a margin push would let
  the body text run under the box in Safari. Acceptance: `a page-anchored
top-and-bottom card over the body keeps its page Y and the text flows around it`
  (E2E, every browser).
- **Ribbon.** Preserve Home, Insert, Draw, Design, Layout, References, Review and
  View, plus contextual table, picture, shape and header/footer tools. Use the
  shared File menu and existing translated labels. Controls operate on the active
  body, table cell, text box or header/footer editor as appropriate.
  At narrow widths, groups shrink in stages before compact controls and overflow
  menus, following the Sheets ribbon's fitting model. Editor chrome must fit both
  desktop and phone viewports in all 21 languages without clipping commands.
  Home's basic character formatting, alignment, direction, indentation and Editing
  controls share command definitions between the transitional ribbon and Svelte.
  Formatting preserves unrelated run attributes and participates in undo/redo;
  Clear All Formatting removes character marks without removing paragraph layout.
  The Svelte controls follow selection, read-only state and active sub-editor changes.
  Clicking a ribbon button from the shell returns focus synchronously during the
  pointer press, before the shell's focus guard releases that user gesture. This
  preserves the document selection for the command. Already-focused editors are
  not refocused, and text inputs retain their own focus and selection.
  Unsupported text-box paragraph operations remain disabled. Find, Replace, Select
  All, Styles Pane and formatting marks remain reachable with translated labels;
  view-only commands work in read-only documents, while editing commands do not.
  Font-size step buttons apply the first change immediately and coalesce rapid
  repeats into one trailing change. Deferred changes never steal focus or overwrite
  a new selection, explicit formatting choice, undo, active editor or read-only
  state. Disposing the control cancels its pending work. React and Svelte use the
  same framework-free step controller and existing language-specific size scales.
  Format Painter shares its pickup and application operations between both UIs.
  A range picks up its first text run; a caret uses the run at the caret. Partial
  paragraph selections copy character formatting, resolving inherited character
  and paragraph styles and document defaults. A whole paragraph, cross-paragraph
  selection or caret also carries paragraph formatting and block identity.
  Target bookmarks, comments, links and revision identity survive; raw source run
  XML does not travel with the brush. Empty East Asian theme-slot fallback fonts
  are not copied as explicit font choices. Each brush stroke has its own undo step.
  A click paints a word and its trailing spaces; a drag paints the selected range.
  Single-click arms one stroke; double-click keeps painting until Escape or another
  button press. Escape, disposal, editor destruction and read-only mode cancel
  pending mouse or keyboard strokes. Unrelated document edits, Undo and Redo
  invalidate pending gestures; an armed brush continues from the new selection.
  Copy/paste-formatting shortcuts share the same operations, ignore input fields,
  claimed keys and composition events, and keep the body-only restriction while
  a header/footer or text box is active. An armed brush handles Escape in the
  document before ProseMirror suppresses its native browser action; focused dialogs
  and input controls retain their own Escape behavior.
  The Home Clipboard group renders in Svelte: Paste and its three format choices,
  Paste Special, default-paste preferences, Cut, Copy and Format Painter. It keeps
  the existing ribbon group layout, clipboard pipeline and active-editor target.
  Copy remains available in a read-only document; Cut, Paste and Format Painter
  cannot edit it. The paste menu shares the ribbon's dismissal state. Its dialog
  closes when the editor changes or the group is disposed. Live language changes
  retain the current menu, dialog choice and focused control.
- **Drawing.** The Svelte Draw tab preserves Select, Pen, Highlighter, Eraser,
  the ten document-ink colors, separate pen/highlighter widths and Clear All.
  Switching tools retains each pen's settings; returning to another ribbon tab
  selects text editing. Tool settings relabel in place in all 21 languages.
  The Svelte ink layer uses the existing vector model, hit testing and DOCX save
  pipeline. Pointer coordinates are normalized by zoom and anchored to the nearest
  body paragraph. Completed strokes follow paragraph reflow and resize; imported
  raster ink remains visible and erasable. Highlighter opacity and document colors
  are independent of the chrome theme. Only the captured pointer can finish a
  gesture. Pointer cancellation, tool/zoom changes and disposal cancel unfinished
  drawing. Read-only or destroyed editors cannot add, erase or clear ink, including
  an event queued before the state changed. Saving and reopening preserves editable
  vector payloads and their raster fallback without changing document text.
- **Panels.** Preserve navigation (headings, pages and search), find/replace/go-to,
  styles, comments and revision review. Selection-only updates refresh the relevant
  controls without rebuilding document content or dropping panel drafts.
  The Svelte Styles group and pane share the existing style ordering, localized
  labels, previews and application operations. Recommended styles hide unused
  semi-hidden entries; All styles includes every usable paragraph and character
  style. Search matches the localized label, original name or style id. The gallery
  exposes every clipped card through its overflow grid and remeasures on resize.
  Applying a paragraph style preserves numbering and unrelated semantic data;
  applying a character style targets the active editor and remains undoable.
  The pane retains Modify, Update to Match Selection and New Style. New style ids
  avoid both loaded and pending definitions; duplicate names block submission.
  Modify writes only touched fields. New paragraph styles inherit heading level
  from their base, including pending definitions. Read-only state, a changed editor
  or disposal prevents stale menus and dialogs from applying edits. Switching
  languages preserves the search query, form draft, selection and focused control.
- **Dialogs and menus.** Preserve existing formatting, page setup, table, picture,
  list, field, equation, protection, preferences, statistics and print actions.
  Modal dialogs expose their title, keep Tab inside, close with Escape and restore
  focus. Formatting-dialog shortcuts take precedence over the editor's deletion
  key bindings; opening and cancelling a dialog leaves the document unchanged.
  Paste Special offers only the clipboard's available HTML, unformatted
  Unicode text and picture flavors, in that order, with the first selected.
  HTML also permits a text-only paste. Confirm and double-click anywhere on a
  format's visible row use the existing paste pipeline and undo history;
  Cancel, Escape and backdrop dismissal leave
  the document unchanged. Empty or denied clipboard reads show a focused paste
  field with the platform's keyboard shortcut. Pasting there supplies the actual
  clipboard formats without changing the document until confirmation. A keyboard
  paste takes precedence over an earlier pending clipboard read. Confirmation stays
  disabled until a format is available.
  Closing during a read ignores its late result. A read-only or destroyed editor
  cannot accept a paste. Live language changes retain the chosen flavor and focus.
  All clipboard entry points recheck editor liveness and editability after an
  asynchronous clipboard read or image decode. Ribbon Paste and Paste Special keep
  the original selection mapped through edits and Undo, never replacing newer text
  (`ribbon paste follows the original caret through undo`,
  `a picture paste keeps its place through file read and decode`,
  `a pending paste leaves text restored by undo intact`). Late completion leaves a read-only
  or destroyed editor unchanged. Starting an action in that state does not read
  the clipboard or begin decoding an image.
  UI-started paste events preserve their supplied clipboard data on every browser,
  including browsers that discard it in the native ClipboardEvent constructor.
  The post-paste options use the captured payload when changing format, preserve
  the original insertion point and undo, and never reread a changed clipboard.
  A format change is one undo step back to the original paste, even when chosen
  immediately; the next undo restores the document before that paste.
  The Svelte post-paste options follow scrolling and viewport changes, hide on
  unrelated document edits and reset when their editor changes. Read-only mode
  disables format changes. The remembered paste mode persists locally; Escape
  closes the menu before dismissing the chip and returning focus to the document.
  Live language changes preserve the selected mode and focused control. Disposal
  removes editor and window listeners.
  Right-click uses the document menu; Shift+right-click keeps the browser
  spelling menu. AI controls remain hidden without a configured provider; the shared
  agent panel is phase 9b.
- **AI (owner decision, 2026-11-30).** Neither Home nor View has an AI control: the AI
  panel opens from the shell's AI button (shell.md, Header), and its suggested-prompt chips
  carry AI Summarize, AI Polish and AI Format, with the prompts the Home buttons sent
  (`docs.summarize`, `docs.polish`, `docs.tidy`; the whole document; shell.md, Agent dock).
  The Home "AI Panel" group, View's AI Panel toggle and the selection-only Polish preset are
  gone. Contextual AI stays where it is: Ask AI on a selection, the right-click Synonyms and
  Translate, Review › Editor (F7), Translate, AI Resolve Comments and AI Revision Summary,
  each with the AI mark (ai.md, AI mark), which replaced the context menu's "Uses AI" badge.
  Acceptance (`apps/docs/tests/svelte-ribbon.test.ts`): `hides AI without a provider and
cancels stale actions after removal in every tab`; (`apps/docs/tests/context-menu.test.ts`)
  `marks AI-backed items (Synonyms/Translate) with the one AI mark`;
  (`apps/web/tests/components/agent-dock.test.ts`) `the docs dock chips are the
whole-document actions and send the prompts the ribbon sent`.
- **Status and preferences.** Keep page/word statistics, view and zoom controls,
  selection feedback and remembered preferences. Language and theme changes update
  the open editor without reload, selection loss or content changes. Reuse all 21
  `docs-core` dictionaries; new strings follow the delegated translation workflow.
  Relabel controls in place on language changes so the focused control stays mounted.
  The Svelte View tab and status bar retain print, web, outline and reading modes,
  page preview, ruler, gridlines, navigation, split panes and dark-page toggles.
  Reading mode hides the ribbon and Escape returns to editing. Split panes scroll
  independently. View-only changes do not dirty or rewrite document bytes.
  Zoom controls share the existing 10–500 percent limits and ten-point steps.
  The Zoom dialog preserves presets, a custom percent and width/text/page fit modes.
  Whole Page fits both dimensions and rounds down to a whole percent.
  Cancel does not apply a draft. Language changes keep that draft and input focus.
  Track Changes cannot be toggled while protected or forced by protection. Page and
  word counts keep their Go To and statistics launchers. The Word Count dialog
  retains all eight document statistics and follows live language changes without
  replacing its focused Close button. As in Word, Chinese and Japanese are counted by
  character, punctuation too, and Korean by its spaced words (`counts Korean by word, as
Word’s “Asian characters, Korean words” does`, `apps/docs/tests/word-count.test.ts`). New Tab is injected by the host; there is no
  Switch Tabs menu, since the suite tab strip lists the tabs.
- **Migration.** Work in independently checked commits, starting with host injection
  and extracting reusable logic from React components. Port the editing surface and
  ribbon before the remaining panels/dialogs. Retain existing behavior assertions
  when adapting UI tests to Svelte. Delete replaced React code and dependencies after
  parity passes; no React compatibility layer is part of the final Docs UI.
  The one-time audit in `parity/docs.md` is the feature checklist: every present row
  must retain its functionality. Dedicated tests for every row and deleting unused
  React source are not completion gates. Actual missing features remain in `TODO.md`;
  the historical Test=none inventory is optional test work. A proposed removal needs
  a reason in the audit row and the owner's decision.
  Individual dialogs may switch to Svelte before the editor root does. A temporary
  React mount adapter forwards props and disposal, while the Svelte component owns
  the dialog and its behavior. Delete that adapter when the Svelte root takes over.
- **Markdown.** Docs also opens and saves `.md` for WYSIWYG editing, as assigned in
  `parity/markdown-html.md`: block styles, inline marks and links, bullet/ordered/task
  lists, tables and dividers, slash commands, block grips, image insert/paste/drop,
  math editing and math clipboard. Preserve frontmatter and untouched Markdown bytes;
  edits preserve semantic structure, loose lists, images and formulas on round trip.
  Code & Text keeps source editing and preview; the shell offers the editor choice.
- **Linked pictures (2026-10-15).** Opening a document never makes Docs request anything
  from another origin, whatever headers the host serves. A picture the document only
  links to (a relationship with `TargetMode="External"`, through `r:link`, `r:embed` or
  `v:imagedata`) is not downloaded, as Word would on open: it shows as a grey frame with
  a picture sign (`LINKED_PICTURE_PLACEHOLDER` in `docx-engine`), a notice says "Linked
  pictures are not loaded. Saving keeps the links.", and saving keeps the link as it was
  (the paragraph's original XML); an HTML export shows the placeholder too. Finding
  (dev server, Chromium and Firefox): the engine handed the link's address to an `<img>`. Found to request nothing: an `INCLUDEPICTURE`
  field (its stored result shows), hyperlinks, and an SVG picture whose own references
  point elsewhere (drawn as an `<img>`). Acceptance: E2E `an opened document requests
nothing from another origin and keeps its linked pictures`
  (`e2e/web/remote-content-privacy.spec.ts`); unit (`docx-engine`) `a linked picture
parses as the placeholder, never its address`.
- **Acceptance:**
  - `Docs core uses injected hosts without a desktop global`
  - `Docs hosts remain isolated across editor instances`
  - `Docs command registry drives ribbon, context menu, shortcuts and palette`
  - `Docs disabled commands leave content and undo history unchanged`
  - `Docs command state reflects editor selection and editability`
  - `Docs command registry rejects unknown IDs and duplicate definitions`
  - `Docs shortcuts claim handled keys synchronously and respect input composition`
  - `Docs document shortcuts remain available outside the editing surface`
  - `Docs Svelte command bar shares editing and shortcut dispatch`
  - `Docs Svelte command bar releases shortcuts on disposal`
  - `Docs Svelte entry mounts and disposes Tiptap without React`
  - `Docs pagination measures the owning editor and preserves page slices after edits`
  - `Docs pagination disposes listeners, timers and late font callbacks`
  - `Docs Svelte pagination shares canvas layout and releases it on disposal`
  - `Docs canvas pagination follows page breaks, edits and undo`
  - `Docs HTML export uses the injected host and preserves document content`
  - `Docs HTML export reports cancellation and host failures`
  - `Docs HTML export handles thrown picker cancellation and IO failure`
  - `Docs commands used while opening do not dirty the document`
  - `Docs dirty reporting preserves edits made before the serializer is ready`
  - `Docs dialogs are native modal dialogs, close on cancel (Escape) and restore the opener`
  - `Docs phone formatting and preferences retain usable controls`
  - `Docs Paste Special accepts a keyboard paste when clipboard access is denied`
  - `Docs Paste Special accepts a keyboard paste when clipboard access is pending`
  - `Docs Paste Special offers available formats and selects the first`
  - `Docs Paste Special preserves formatting choices and undo`
  - `Docs Paste Special ignores clipboard completion after disposal`
  - `Docs Paste Special cancels read-only and destroyed editor pastes`
  - `Docs clipboard actions ignore late reads and image decoding after editing stops`
  - `Docs Paste Special inserts a picture and undoes`
  - `Docs paste options reapply the original clipboard and preserve undo`
  - `Docs paste options remember the default and dismiss with Escape`
  - `Docs Svelte paste options preserve captured content, defaults and undo`
  - `Docs Svelte paste options follow position, language and editor lifecycle`
  - `Docs Svelte Paste Special keeps its selection and focus across languages`
  - `Docs Format Painter preserves target identity and independent undo steps`
  - `Docs Format Painter resolves inherited character formatting without copying fallback fonts`
  - `Docs Format Painter cancels pending strokes after editing stops`
  - `Docs Format Painter paints a word and paragraph once and restores both with Undo`
  - `Docs Format Painter locks on double-click and keeps Undo steps separate`
  - `Docs Format Painter uses a keyboard selection and cancels an armed brush with Escape`
  - `Docs copy and paste formatting shortcuts work while another ribbon tab is open`
  - `Docs Svelte Clipboard preserves paste modes, defaults and Undo`
  - `Docs Svelte Clipboard routes commands to the active editor and respects read-only state`
  - `Docs Svelte Clipboard retains menu and dialog focus across all languages`
  - `Docs Svelte Styles applies paragraph and character styles with Undo`
  - `Docs Svelte Styles keeps every style reachable when the gallery shrinks`
  - `Docs Svelte Styles pane searches recommended and all styles`
  - `Docs Svelte Styles pane menu stays on screen, takes focus and gives it back on Escape`
  - `Docs Svelte Styles gallery right-click opens the Styles pane menu`
  - `Docs Svelte Styles gallery menu opens from the menu key and Shift+F10`
  - `Docs Svelte Styles pane menu opens from the menu key and Shift+F10`
  - `Docs Svelte Styles creates and modifies definitions without losing untouched fields`
  - `Docs Svelte Styles blocks stale edits and retains drafts across languages`
  - `Docs Styles searches all styles, applies to the selection, and saves character formatting`
  - `Docs Styles creates an inherited heading and preserves formatting when its name changes`
  - `Docs Svelte Draw retains independent pen settings and live language focus`
  - `Docs Svelte Draw exposes ten ink colors and clears only a writable nonempty document`
    (the swatches are named in words, not hex codes)
  - `Docs Svelte ink normalizes zoom and follows paragraph anchors`
  - `Docs Svelte ink erases vectors and imported images once per gesture`
  - `Docs Svelte ink cancels unfinished gestures and releases observers`
  - `Docs ink actions preserve read-only and destroyed documents`
  - `Docs Draw saves pen and highlighter strokes and restores editable ink`
  - `Docs Draw returns to text selection, erases and clears saved ink`
  - `Docs Svelte View preserves view, display and zoom commands across languages`
  - `Docs Svelte status bar preserves navigation, statistics and protected tracking`
  - `Docs Svelte Zoom preserves drafts, fit modes, limits and modal focus`
  - `Whole Page rounds down to fit and returns after reading mode`
  - `Docs Svelte Word Count retains every statistic and modal focus across languages`
  - `Docs View switches layouts and exits reading mode without changing the document`
  - `Docs View toggles ruler, gridlines, navigation and independent split scrolling`
  - `Docs View and status bar share zoom presets, custom percent and fit modes`
  - `Docs status bar opens statistics and Go To and records tracked edits`
  - `Docs Clipboard buttons and shortcuts copy and cut the selection with Undo`
  - `Docs review commands share the same undoable operations as their panels`
  - `Docs UI follows language and theme live`
  - `Docs Compare picks another file without opening a new tab`
  - `Docs Compare cancellation and picker failures preserve the document`
  - `Docs File commands and browser shortcuts reach print, export and preferences`
  - `Docs document command launchers share enabled state and dispatch`
  - `Docs Svelte File menu dispatches the shared document commands`
  - `Docs zoom and link shortcuts leave the browser and shell unchanged`
  - `Docs hanging indent uses browser-safe keys and remains undoable`
  - `Docs Home Editing is available on Mac`
  - `Docs Home character commands preserve selection, run attributes and undo`
  - `Docs Home clear formatting preserves paragraph layout and undoes exactly`
  - `Docs Home paragraph commands preserve direction, indentation and undo`
  - `Docs Home commands target the active sub-editor and fence read-only edits`
  - `Docs Home Editing and view commands share enabled state and dispatch`
  - `Docs Svelte Home follows selection, language and active editor changes`
  - `Docs Svelte Home keeps focused controls mounted during language changes`
  - `Docs font steps coalesce rapid changes and remain undoable`
  - `Docs font steps cancel stale selection, marks, document and target changes`
  - `Docs font steps respect read-only state and dispose pending work`
  - `Docs explicit font size survives a pending step and subsequent typing`
  - `Docs Svelte Home preserves selection on pointer actions and releases listeners`
  - `Docs ribbon re-entry preserves selection under the shell focus guard`
  - `Docs Home clears character formatting and restores it with Undo and Redo`
  - `Docs Home opens Styles, finds and replaces text, and selects the document`
  - `Docs Markdown opens, edits and saves with frontmatter, lists, tables, images and math`
  - `Docs Markdown keeps untouched bytes and supports slash commands and block grips`
  - Every existing Docs unit behavior and browser case: corpus round trips,
    untouched ZIP members, editing, recovery, File/context menus, phone width,
    offline opening and AI visibility.
