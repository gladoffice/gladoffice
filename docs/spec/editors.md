<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors

Every editor implements the contract in [architecture.md](architecture.md). It shows the
shared File menu, follows the theme and language live, and hides AI controls until a
provider is configured.

The picture editor (the standalone Image kind and **Edit image** on any picture's
right-click menu in every editor) is specified in [image-editor.md](image-editor.md).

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
  Opening a document downloads the English dictionaries only. The `ai/`, `app/` and
  `ribbon/` dictionaries of any other UI language (three files, shared with the shell's
  agent dock) load on demand: before the editor mounts, and before a language switch
  takes effect (whether the switch comes as the shell's event or through the editor
  handle), so no label shows a second language or stays English; a failed load (offline before they
  were cached) leaves the labels English. The small editor and table dictionaries stay
  bundled in every language. The font subsetter (`@gladoffice/pdf-text/subset`) and its
  WASM load on the first embedded face of a PDF export; they are among Docs' likely parts
  (shell.md, No editor before the first open), fetched while the opened editor is idle,
  and no opening waits for them. Every ribbon tab except Home loads on its first use
  (`Ribbon.svelte`, `ribbon-tabs.ts`): while it loads, the ribbon keeps its height and
  the tab strip keeps its keyboard access (arrow keys, Home, End, the density
  shortcuts). Those tabs are among Docs' on-use parts, which the idle preload fetches
  for an open Docs tab (shell.md, Idle preload of the main editors). Dialogs load the
  same way when they first open (`docs-dialogs.ts`): Print and print preview, the list,
  table, font, paragraph, style, picture, field, zoom, equation and word count
  dialogs, Paste Special, Preferences, AutoCorrect, Shortcuts and protection; the
  password prompt of an encrypted file loads with its decryption. While a dialog loads
  nothing shows; a failed load is reported. The side panels load when they first open
  (`docs-panels.ts`): Navigation, Comments, Styles, Compare, and the Markdown tools of a
  Markdown file; Find stays in the first open. Acceptance:
  `a ribbon tab other than Home loads on first use and renders as before`,
  `the ribbon keeps its height while a tab loads`,
  `a dialog loads when it first opens and shows the same content once loaded`,
  `no first-open module imports a dialog statically`,
  `a panel loads when it first opens and shows the same content once loaded`,
  `no first-open module imports a side panel statically`,
  `Docs loads the dictionaries of the UI language on demand`,
  `Docs live language switch relabels the ribbon without an edit`,
  `Docs first open holds no other language's dictionaries`,
  `Docs first open excludes the font subsetter and its WASM`.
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
  [docs-navigation-ui.md](docs-navigation-ui.md); ruler and page setup follow
  [docs-page-setup-ui.md](docs-page-setup-ui.md); comments, revisions and comparison
  follow [docs-review-ui.md](docs-review-ui.md). Preferences and shortcuts follow
  [docs-preferences-ui.md](docs-preferences-ui.md); protection and passwords follow
  [docs-protection-ui.md](docs-protection-ui.md); password-encrypted files follow
  [docs-encrypted-files.md](docs-encrypted-files.md) and embedded HTML (`w:altChunk`)
  [docs-alt-chunks.md](docs-alt-chunks.md); font and paragraph dialogs follow
  [docs-format-dialogs-ui.md](docs-format-dialogs-ui.md); table dialogs follow
  [docs-table-dialogs-ui.md](docs-table-dialogs-ui.md); printing and pagination
  preview follow [docs-print-ui.md](docs-print-ui.md); list dialogs follow
  [docs-list-dialogs-ui.md](docs-list-dialogs-ui.md). Design and Layout follow
  [docs-design-layout-ui.md](docs-design-layout-ui.md); References follows
  [docs-references-ui.md](docs-references-ui.md); Insert follows
  [docs-insert-ui.md](docs-insert-ui.md); picture tools and dialogs follow
  [docs-picture-tab-ui.md](docs-picture-tab-ui.md) and
  [docs-picture-dialogs-ui.md](docs-picture-dialogs-ui.md); field and prompt dialogs
  follow [docs-field-prompt-ui.md](docs-field-prompt-ui.md); headers, footers and notes
  follow [docs-header-footer-ui.md](docs-header-footer-ui.md). Home Font follows
  [docs-font-group-ui.md](docs-font-group-ui.md); table tabs follow
  [docs-table-tabs-ui.md](docs-table-tabs-ui.md). Home Paragraph, Shape Format,
  the context menu and image viewer follow
  [docs-paragraph-group-ui.md](docs-paragraph-group-ui.md),
  [docs-shape-tab-ui.md](docs-shape-tab-ui.md),
  [docs-context-menu-ui.md](docs-context-menu-ui.md) and
  [docs-image-viewer-ui.md](docs-image-viewer-ui.md). Responsive acceptance follows
  [docs-layout-ui.md](docs-layout-ui.md); the retirement evidence map is
  [docs-svelte-acceptance.md](docs-svelte-acceptance.md). Initial focus follows
  [docs-initial-focus.md](docs-initial-focus.md), and Markdown conversion follows
  [docs-markdown-ui.md](docs-markdown-ui.md). The complete ribbon follows
  [docs-ribbon-ui.md](docs-ribbon-ui.md). These contracts and their tests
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
  [docs-pdf-export.md](docs-pdf-export.md).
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
  asynchronous clipboard read or image decode. Late completion leaves a read-only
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
  The Zoom dialog preserves presets, a custom percent and width/text/page fit modes;
  Cancel does not apply a draft. Language changes keep that draft and input focus.
  Track Changes cannot be toggled while protected or forced by protection. Page and
  word counts keep their Go To and statistics launchers. The Word Count dialog
  retains all eight document statistics and follows live language changes without
  replacing its focused Close button. New Tab is injected by the host; there is no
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

## Spreadsheet (Sheets, `.xlsx`)

- **Now:** GenOffice Sheets, a React island. Univer runs on the Rust XLSX engine,
  compiled to WebAssembly in a worker.
- **Engine (2026-10-12):** the Rust engine (`apps/sheets/native/xlsx-engine`) has one
  build, WebAssembly (`packages/xlsx-wasm`), used by the browser, the desktop webview
  and the CLI; the native sidecar is gone. A workbook is capped at 128 MiB compressed,
  256 MiB decoded in total. The 64 MiB limit guards materialized XML buffers;
  larger worksheet parts are read and patched through bounded streams.
  The decompression-bomb check (every part's real decoded length) runs once, when the
  workbook is opened; the save path's archive commands then read only the central
  directory and the parts they ask for, and the first part read brings along the small
  XML parts the planner reads next. The open session's copy of the bytes also feeds
  recalculation. IronCalc's importer panics on some non-Excel styles (a missing
  required section, a colour index outside its table) and on empty comment runs; the
  engine refuses those workbooks before importing them, so recalculation fails softly
  and the grid keeps the file's cached values. Any other IronCalc panic aborts the
  worker (WebAssembly cannot unwind): the client reports a fatal error, and the editor
  reopens the workbook and reapplies its edits. Acceptance (Rust):
  `styles_without_cell_styles_are_refused`,
  `colors_outside_the_importers_tables_are_refused`, `empty_comment_runs_are_refused`,
  `browser_rejects_underdeclared_decompression_and_empty_archives`; (unit,
  `apps/sheets/tests/archive-source.test.ts`) `the first part read brings the small
parts along`, `whole-part reads above the engine's allocation limit are refused`.
- **Excel dates:** Workbook `date1904` applies to date-producing functions and date
  components in live recalculation; negative durations and rounded zero display in
  1904 mode. `YEARFRAC` drops time components and basis 1 uses Excel's actual/actual
  denominator. The sidecar recalculation (IronCalc) stays 1900-based (TODO.md).
  Acceptance: `yearfrac_matches_excel_cached_whole_days`, `live date formulas use the
workbook epoch`, `YEARFRAC truncates times and uses actual/actual`, `1904 formula
durations display negatives and rounded zero`.
- **Excel cell display:** Auto rows grow for fonts and wrapping; fixed and spacer heights
  stay unchanged, and unwrapped fonts never shrink stored heights. Whole-cell baseline
  shifts, double and cell-wide accounting underlines render in the grid and print.
  Acceptance: `Excel fixture fonts grow auto rows while fixed and stored heights survive`,
  `excel_fixture_cell_font_effects_reach_the_wire`, `Excel whole-cell font effects reach the grid`,
  `whole-cell font effects print with shifted baselines and double accounting lines`,
  `accounting underlines draw across the cell with one or two strokes`.
- **Chinese numerals (2026-11-06, checked against Excel 2024's PDF of
  `fixtures/sheets/27`):** a number under a `General` format with `[DBNum1]` or
  `[DBNum2]` shows as Excel reads it out in Chinese: 12345 under
  `[DBNum2][$-804]General` reads in the financial numerals (U+58F9 U+4E07 U+8D30 ...),
  under `[DBNum1]` in the plain ones (units ten, hundred, thousand within each four
  digits, ten thousand and hundred million between them, one zero for a run of zeros, `-` and the
  decimal point kept, decimals digit by digit). `[$-404]`, `[$-C04]` and `[$-1404]` give
  the Traditional forms; a Japanese or Korean locale tag, `[DBNum3]`,
  digit placeholders (`0`, `#`) and dates keep Arabic digits. Display only: the
  formula bar, copies and the file keep the number. Acceptance (unit,
  `apps/sheets/tests/numfmt-dbnum.test.ts`):
  `[DBNum2] General reads a number out in financial numerals`,
  `[DBNum1] General reads a number out in ordinary numerals`,
  `zeros, decimals and signs read as Excel shows them`,
  `Traditional locales use Traditional numerals`,
  `formats without General or with a non-Chinese locale are left alone`.
- **Phase 7:**
  - Imported `aboveAverage` conditional formats compare numeric cells against the
    range mean, offset by `stdDev` population standard deviations when requested;
    `aboveAverage` chooses the direction and `equalAverage` includes equality.
    Acceptance: `imports_excel_above_average_attributes`,
    `highlights the same above-average and below-standard-deviation cells as Excel`.
  - The toolbar, menus, dialogs and status bar move to Svelte. Univer stays as the grid
    engine.
- **Formats and output (to do, Claude; parity with Excel, user decision 2026-10-10):**
  - Open and Save As `.xlsm` (the same OOXML package; `vbaProject.bin` is kept as it is,
    macros never run), `.xls`, `.ods`, `.csv` and `.tsv` (the active sheet; Save As
    asks before writing a format that keeps only values). xls and ods go through a
    format converter; what it cannot carry is listed, as with PowerPoint import.
    As built (2026-11-12): every workbook's Save as type lists its package format, then
    JSON, CSV and TSV (a text file's own format first), each with the lossy caution, then
    xls and ods where the converter writes them; Save as CSV/TSV/JSON asks first with the
    loss warning below. Acceptance (`apps/sheets/tests/web-bridge.test.ts`): `a workbook
saves as CSV and TSV through Save As, asking first what the format loses`.
    Save As CSV, TSV or JSON from a workbook in another format writes a copy, and the
    tab keeps its workbook, its sheets, name, format, unsaved state and undo history
    (owner decision, 2026-11-13; [shell.md](shell.md), Save as type › A workbook keeps
    its sheets); a later Save writes the workbook's own format again. Acceptance:
    `the text types are copies unless they are the workbook's own format`
    (`apps/sheets/tests/web-bridge.test.ts`), `a Save As CSV writes a copy and the tab
keeps both sheets and its xlsx` (`e2e/web/sheets-csv-save.spec.ts`).
  - Export CSV, TSV and PDF; Print with the Page Layout settings (print area, titles,
    scaling, headers and footers, gridlines, headings), built from the existing
    `print-html.ts` page.
  - Insert › Screenshot through the browser's screen capture.
  - First step (done): xlsm opens and saves as xlsm; xls, xlsb and ods open
    as new xlsx copies (the engine's calamine converter: values, formulas and date
    formats), so the first save asks where and the original stays as it is. `.csv`
    opens in Sheets, not Code & Text. (Where the
    office converter writes them, xls and ods now open as themselves; below.)
  - Acceptance: `xls opens as a converted workbook that saves as xlsx`,
    `ods opens as a converted workbook that saves as xlsx`, `csv and tsv open as
workbooks`, `xlsm opens and keeps its macros on save`.
  - **CSV and TSV Save** (owner decision, 2026-10-27). Opening either keeps its
    id, name and file handle. Save and Ctrl/Command+S write that format through the
    shell, in place wherever XLSX can save in place. Reuse Export CSV/TSV: active
    sheet display values, comma for CSV or tab for TSV, UTF-8 BOM, CRLF rows and the
    existing quoting rules. The full-load and text-size limits are those of Export.
    - A single sheet containing plain values saves without a warning. More than
      one sheet, formulas, cell/row/column styles or number formats, merges, notes,
      charts/pictures/shapes, conditional formatting, validation, tables, filters,
      pivots or sparklines trigger a small existing-style modal. Inspect the live
      model and current visuals; built-in default cell styles do not count.
    - The modal says that CSV/TSV keeps only the current sheet's values, formulas
      become results, and formatting and other sheets are lost. **Save as CSV/TSV**
      keeps the format; **Save as .xlsx** uses the shell's Save As picker and reopens
      the tab as that XLSX. Cancel, backdrop or Escape write nothing.
    - **Don't ask again** is stored as `1` at
      `localStorage['gladoffice-sheets-delimited-save-no-warning']` only when the
      user chooses to keep CSV/TSV. It skips this warning for both formats, retaining
      the text format. The live workbook keeps its features until closed; background
      recovery captures are XLSX so recovery does not discard those features.
    - The warning title, explanation, save choices and checkbox follow the UI
      language in all 21 languages, keeping the chosen CSV/TSV format name.
      Acceptance: `delimited-save labels follow every loaded language and keep the chosen format`.
    - Acceptance: `single-sheet plain values need no delimited warning`,
      `formulas, another sheet and styles need a delimited warning`,
      `non-value workbook features need a delimited warning`,
      `CSV and TSV saves keep their identity and use the text exporter`,
      `choosing xlsx captures a workbook and cancelling writes nothing`,
      `delimited recovery captures preserve workbook features as xlsx`,
      `an editor-selected format uses Save As and reopens the saved tab`,
      `CSV and TSV Save writes edited values without a warning`,
      `CSV Save warns, cancels and saves formula results`,
      `CSV Save can switch to xlsx and remember keeping CSV`.
  - Through the office converter (done, 2026-10-14; architecture.md, The converter):
    - **Open.** `.xls` and `.ods` convert to `.xlsx` through LibreOffice's Calc module,
      so styles, merged cells, column widths and the rest come along. The workbook stays
      the file it was opened from, as Docs keeps a `.doc` (docs-format-entry.md) and as
      Excel and Calc do: it keeps the file's id, name and handle, the tab is `x.xls`,
      Save writes `x.xls` back in place (the workbook's xlsx converted), and Save As
      preselects `.xls`. Keeping the format needs the converter to write it back here
      (asked while the editor mounts, at most 5 s); where it can only read it, the
      result is a new xlsx copy (`<stem>.xlsx`, a new id, the first save asks where).
      `@gladoffice/office-convert` loads with a dynamic import when such a file opens,
      never with Sheets itself. While it works, a status box over the editor names the
      phase (downloading the converter with its percentage, starting it, converting)
      and has Cancel; the editor tells the shell (`onOpeningProgress`) so its loading
      screen does not cover the box. Cancel fails the opening with "The workbook
      conversion was cancelled." in the interface language. Where the converter cannot
      run (not deployed, the page not cross-origin isolated) the file opens through the
      engine's calamine converter as before (values, formulas, date formats) as a new
      xlsx copy, without an error, and `.xls` and `.ods` are not offered for saving.
      `.xlsb` always goes through calamine into a new copy (LibreOffice has no xlsb
      filter here). `.numbers` opens only through the converter, always as a new xlsx
      copy ([viewers.md](viewers.md), More formats). A dock attachment converts the same
      way, without the status box.
    - **Save as type** ([shell.md](shell.md), Save as type): the workbook's own format
      (`.xlsx`, or `.xlsm` for a macro-enabled workbook) and, through the converter,
      Excel 97–2003 Workbook (`.xls`) and OpenDocument Spreadsheet (`.ods`) with the
      converter caution. The last two are listed only when the converter can write them
      here (asked once while the editor mounts, at most 5 s), so a build or page
      without it shows no chooser. Saving in one writes the xlsx as usual, then
      converts it; each converter step keeps the save alive (`onProgress`). A workbook
      saved as `.xls` or `.ods` keeps saving in that format, and so does the tab the
      shell reopens on the saved file, since that file opens as itself.
    - **Recovery.** Recovery copies hold what Save writes (the `.xls` or `.ods`,
      converted without the status box), as Docs' recovery copies of a `.doc` do: a
      recovery copy is a file of its own name and format and reopens through the
      converter like the file itself, with every edit the format holds.
    - Acceptance (`apps/sheets/tests/web-bridge.test.ts`): `xls opens through
the converter as itself with its progress`, `an xls the converter cannot write back
opens as a new xlsx copy`, `a cancelled conversion fails the opening in the interface
language`, `without the converter xls opens through calamine as a new copy`, `xlsb never
goes through the converter`, `Save as type lists xls and ods only when the converter
can write them`, `the first format is the workbook's own`, `saving as xls converts the
workbook and later saves keep xls`, `an opened ods saved as xlsx keeps saving xlsx`, `a
recovery capture of an xls is an xls that reopens as itself`; (E2E, with the
      converter, `e2e/web/sheets-converter.spec.ts`) `xls opens through the converter
with its styles`, `ods opens through the converter with its styles`, `Save As xls
writes an Excel 97 file that reopens`, `an xls edited and saved stays an xls and
reopens with the edit`, `an ods edited and saved stays an ods and reopens with the
edit`. The styled fixtures
      (`fixtures/generated/styled-workbook.{xls,ods}`: A1 "Bold" in bold, B1 "Fill"
      on a yellow fill) were made from `styled-workbook.fods` with LibreOffice 26.2
      (`soffice --headless --convert-to xls` and `--convert-to ods`).
  - Files the corpus sweep found (architecture.md, Corpus round trips), unit tests in
    `apps/sheets/tests/corpus-findings.test.ts`:
    - The text import writes text cells to a shared strings table, not as inline
      strings, so a CSV of a few hundred thousand rows (about 10 MB) stays under the
      engine's 64 MiB part limit. Acceptance: `a 9 MB CSV opens in Sheets`.
    - Large CSVs (2026-10-15). Converting a CSV into a one-sheet xlsx on the page made
      a worksheet part about four times the CSV, so from about 15 MB a CSV broke the
      64 MiB part limit (a 43 MB, 1,000,000-row CSV made 181 MB of sheet XML and took
      13 s to convert). The engine now builds a CSV's sheet itself (`openCsv`, Rust
      `csv_import.rs`): the page decodes the bytes as before (byte-order mark, UTF-16,
      UTF-8, then the legacy charsets Excel writes, scored on the first MiB and the
      winner decoding the whole file). When legacy charset scores tie, opening a CSV
      or TSV uses the current UI language, as Data › From Text/CSV does: `ja` prefers
      Shift_JIS, `zh` GBK (decoded with GB18030), `zh-TW` Big5, and `ko` EUC-KR.
      This preference never overrides a BOM, valid UTF-8, or a better scoring charset.
      The bridge hands the engine the decoded text as UTF-8 with the
      blank one-sheet package (`blankXlsxBuffer`). The engine resolves the delimiter by
      the same rules as the TypeScript import (a `sep=` line, the sniffer over the first
      20 lines, the single-column prose guard; a `.tsv` pins the tab), parses the text
      into the sheet's cell index (cells that look like plain numbers by
      `isNumericCell`'s rule are numbers, everything else text) and writes the
      workbook package that saving and recalculation use: the blank package with the
      sheet streamed into it, texts in the shared strings table. No worksheet XML is
      parsed, so the part limit does not apply to opening a CSV. A sheet holds
      1,048,576 rows and 16,384 columns, as in Excel: rows and columns past them are not
      opened, and the editor says so when it opens (Excel warns the same way). Memory
      is bounded by the text (at most 256 MiB as UTF-8) and the cells (at most
      10,000,000, about a hundred bytes each in the index; refused before any is read
      in). Measured in Node: the 45 MB, 1,000,000-row CSV opens in 3.5 s with 577 MiB of
      engine memory; the owner's 211 MB, 3.2-million-row city table opens its first
      1,048,576 rows in 5 s (900 MiB). In Chromium the 45 MB file shows its first cell
      6.1–8.2 s after it is chosen. CSV packages and streamed worksheet patches use
      DEFLATE level 1 to reduce edit/save/reopen latency; untouched ZIP members keep
      their original compressed bytes. A
      package whose sheet XML is larger than 64 MiB must also save cell edits and
      reopen. The save planner reads selected rows and worksheet metadata within the
      allocation limit; the archive writer copies untouched ranges in fixed buffers
      and streams the replacements into DEFLATE. Whole-part reads still refuse an
      allocation over 64 MiB, before allocating. The projection includes shared-formula
      rows so overwriting a master preserves its followers, and its combined metadata
      and rows must also fit within 64 MiB. The 128 MiB input, 256 MiB expanded
      archive, 10,000-entry, safe-name and actual-inflation checks remain in force;
      output sizes are checked before writing and inflated byte counts are metered
      while copying. Opening a large worksheet retains its bounded metadata and measured
      extent from the archive validation pass, reusing them for dimensions, sparklines
      and OLE objects instead of decompressing the same cell data for each reader.
      This temporary metadata is released when opening finishes. Cell and row
      attributes are decoded once, borrowing UTF-8 text until it enters the index.
      XML tag names are resolved once per event. Numeric and shared-string cell
      parsing reuses a scratch value buffer; metadata
      scans do not allocate row fragments when no rows were requested.
      The browser WASM build enables SIMD so the archive codec uses its vector paths.
      Acceptance (Rust):
      `browser_metadata_projection_preserves_the_used_extent`. Structural operations (row/column insertion, deletion and
      whole-sheet bulk fills) still require the full-part planner and retain its
      allocation limit; the existing AI size gate also remains.

      Measured with Node 24 on the shared Linux machine, using the same generated
      47,234,793-byte CSV with 1,048,576 rows and five columns. The worksheet XML is
      199,252,868 bytes (190 MiB); the edited package is 23,965,421 bytes. The test
      samples process RSS every 10 ms and records the WASM memory high-water mark.
      Fixture generation is excluded; reopening includes reading the first and last
      rows, which builds the worksheet index.

      | Engine    | CSV open | Edited save       | Reopen and read   | Peak WASM | Peak process RSS |
      | --------- | -------- | ----------------- | ----------------- | --------- | ---------------- |
      | Before    | 11.36 s  | Refused at 64 MiB | Refused at 64 MiB | 516 MiB   | 1,115 MiB        |
      | Streaming | 28.80 s  | 13.04 s           | 83.16 s           | 650 MiB   | 954 MiB          |

      These wall times were collected under varying shared load and are not a speed
      comparison: an earlier baseline open took 27.69 s at 1,074 MiB RSS. The new
      path completes the round trip while retaining allocation limits. Memory includes
      the cell index and compressed package; it is not just the streaming buffer.
      The regression can run against a preserved pre-change WASM build via
      `GLADOFFICE_TEST_XLSX_MODULE=file:///.../gladoffice_xlsx_wasm.js`.

      Chromium on the production preview at port 4221 opened the same CSV in 9.78 s
      and completed the UI edit, download, reopen and cell checks in 89.88 s. The
      performance test disables Playwright trace recording to avoid measuring its
      asset-capture and DOM-snapshot overhead. Traced runs took 30.61–39.90 s to open
      under shared load. Its 25 s opening and 90 s round-trip assertions
      remain in place. One unrelated Insert Icons unit test timed out under load
      and passed in isolation (flaky).

      Where the time goes (2026-11-10, Chromium CPU profile of the spec's steps on a
      production build, phase by phase, against the engine's own times in Node): the
      engine opens the CSV in 2.9 s, saves the edit in 4.6 s and reopens and reads in
      7.0 s (`a 40 MB CSV saves edits and reopens at Excel's row limit`); the grid
      adds about 1 s to each open (Univer's row layout over 1,048,576 rows). The rest
      was the Office compatibility repair on the page thread
      (architecture.md, Office compatibility on save): it parsed the 190 MiB worksheet
      to conclude it needed no fix, 10.2 s of the 19.9 s save window, plus collection
      pressure under load. It now sets plain rows aside (1.7 s, mostly unzipping; the
      saved package is unchanged), and the save window takes 7.1 s, 4.4 s of it the
      engine. Neither recalculation, the undo snapshot nor the recovery copy shows (the
      recovery copy's IndexedDB write is under 1 s). The page thread's busy time in the
      save window fell from 13.7 s to 2.7 s. Wall times on the shared machine (load
      average 9-39) are dominated by the load: in alternating runs of the spec the
      whole round trip took 29.5-68.5 s before the change (median 57 s, four runs) and
      36.7-88.0 s after it (median 39 s, five runs; the 88 s run missed the 25 s open
      budget at load 19-39, the open path being unchanged); the save step alone
      (edit to saved) took 17.2-26.7 s before and 7.9-19.5 s after. The 121 s miss was
      the repair's parse and its collection pressure under heavy load. The remaining
      time is the engine's (open, save, reopen in the worker). Guard (unit, `packages/ooxml-repair/tests/large-sheet.test.ts`):
      `rows of plain values never reach the XML parser`.

      Acceptance (Rust):
      `browser_streams_large_parts_but_refuses_large_allocations`,
      `browser_streaming_patches_preserve_untouched_bytes_and_reject_overruns`,
      `browser_streaming_rejects_large_tokens_and_expanded_outputs`,
      `browser_large_xml_allocation_guard_is_case_insensitive`;
      (unit) `a 40 MB CSV saves edits and reopens at Excel's row limit`;
      (E2E) `a 40 MB CSV edits saves and reopens within its time budget` (90 s for
      open, edit, save and reopen; the initial open retains its 25 s budget).
      Acceptance
      (Rust): `csv_rows_parse_like_the_text_import`,
      `the_delimiter_resolves_like_the_text_import`,
      `numeric_cells_follow_the_text_import_rule`,
      `a_csv_session_reads_like_its_own_package`,
      `rows_and_columns_past_excels_limits_are_cut_and_counted`,
      `csv_input_is_utf8_within_the_limits`; (unit) `a 40 MB CSV saves edits and reopens at Excel's row limit`
      and `a CSV the engine built saves an edit and reopens` (`corpus-findings.test.ts`), `csv and tsv open through the engine text import and
reopen from their text` (`web-bridge.test.ts`), `picks the charset from the first
MiB and decodes the whole file with it` (`csv-import.test.ts`); unit
      `web-bridge.test.ts` › `CSV opening uses the current UI language to break charset ties`,
      `CSV opening keeps Unicode and stronger charset matches across UI languages`;
      E2E `CSV charset ties follow the UI language when opening a file`
      (`sheets-formats.spec.ts`); (E2E,
      `sheets-large-csv.spec.ts`, untraced) `a 40 MB CSV edits saves and reopens within its time budget`
      (25 s open, 90 s round trip); (E2E, `sheets-formats.spec.ts`) `a CSV longer than a sheet opens its first 1,048,576 rows and says so`.

    - The converter opens a file with calamine's reader for the format its content
      shows (an OLE2 compound file is xls; a zip with `xl/workbook.bin` is xlsb, with
      `xl/workbook.xml` xlsx, with `content.xml` or an ODF spreadsheet `mimetype` ods),
      so a damaged file reports its own error, not "Cannot detect file format".
      Before an ods is read, whitespace-only text outside paragraphs in `content.xml`
      (indentation) is dropped: calamine 0.36.1, the newest release, fails on it
      between a row's cells and adds it to string cells. Acceptance:
      `an ods whose content.xml is indented opens in Sheets`; Rust (`convert.rs`):
      `indented_ods_reads_like_unindented_ods`,
      `an_ods_without_content_xml_names_the_missing_part`.
    - A chart sheet (`xl/chartsheets/`) opens as a tab showing its chart, marked
      `chartSheet` in the sheet metadata. It has no cells: the grid refuses to edit
      one ("This is a chart sheet — its cells cannot be edited."), the save plan refuses
      cell, format and structure edits addressed to one with the same reason, and
      every save keeps the chart sheet's parts byte for byte, like any other part the
      editor does not change. Print and Export PDF of a chart sheet give one page
      holding its chart, scaled to the printable area with its shape kept, in
      landscape unless the page setup says otherwise (as Excel prints it; checked
      against Excel 2024's PDF of `fixtures/sheets/21`, 2026-11-06). Acceptance: `an
xlsx with a chart sheet opens and keeps the chart sheet on save`, `a chart
sheet prints its chart on one page, scaled to the printable area`
      (`print-pages.test.ts`), `a chart sheet's cells cannot be edited`
      (`sheet-edit-guard.test.ts`); Rust:
      `chartsheet_keeps_its_tab_and_renders_its_chart`.
    - A chart's data table (`c:plotArea/c:dTable`) is drawn under the plot of a column
      chart, on a sheet or a chart sheet, as Excel draws it (2026-11-07, checked against
      Excel 2024's PDF of `fixtures/sheets/21`): a header row of the categories, which
      replace the category axis labels, then a row per series with its values in the
      series' number format, headed by the series name and, with `showKeys`, its legend
      key; stacked columns list the series in stack order, top series first. Lines
      between rows (`showHorzBorder`), between columns (`showVertBorder`) and round the
      table (`showOutline`) follow the file. Horizontal bar and line charts do not draw
      a data table yet. Acceptance: Rust `chart_data_table_flags_are_read`; Sheets
      `a column chart draws its data table under the plot`
      (`chart-data-table.test.ts`).
    - The browser bridge builds a workbook's metadata from the engine's open result and
      checks it against the strict schema, with a real engine in its test (the bridge
      test mocks the schema). Acceptance: `a workbook opened through the browser bridge
passes the strict metadata check`.
  - Second step (done): output in the browser. The web build and the desktop app run the
    same code; every file goes out through the shell's `exportFile`, so the desktop app
    shows its save dialog and a cancel writes nothing.
    - File › Export CSV writes the active sheet's displayed values as
      `<workbook stem>.csv` (UTF-8 with a byte-order mark, as before). It does not ask
      about formulas first: the menu item says CSV, and the status message names the
      exported sheet when the workbook has more than one.
    - File › Export TSV does the same with tabs between the fields, as
      `<workbook stem>.tsv`, so a `.tsv` saves back to its own format as a `.csv` does
      (owner decision, 2026-10-26). Fields with a tab, a line break or a quote are quoted
      as in CSV. The workspace control exports `tsv` beside `csv`. Acceptance (unit):
      `File › Export TSV writes the active sheet tab-separated as <stem>.tsv`
      (`csv-export.test.ts`), `the workspace control exports the active sheet as TSV`
      (`control-hooks.test.ts`).
    - Export CSV, Export TSV and Export HTML put "Exporting CSV…" ("TSV…", "HTML…") in
      the status bar at once and let it paint before the sheet is read, as Export PDF and
      Print do with "Rendering the PDF…" and "Preparing to print…" (shell.md, Long
      actions give immediate, visible progress); the outcome message replaces it, and an
      export with no active sheet clears it. Save As CSV, TSV or JSON does the same with
      "Saving as CSV…" (after the loss warning, so no dialog hides it) and clears it once
      the text is made; Save As xlsx already shows "Saving N edit(s)…" before it writes.
      Acceptance (unit, `apps/sheets/tests/export-busy-status.test.ts`):
      `File › Export CSV shows its status and paints it before the sheet is read`,
      `File › Export TSV shows its status and paints it before the sheet is read`,
      `File › Export HTML shows its status and paints it before the sheet is read`,
      `Save As CSV, TSV or JSON shows its status and paints it before the sheet is read`.
    - File › Print and Ctrl/⌘P lay the active sheet out with `print-html.ts` (print
      area, print titles, scaling and fit-to-page, headers and footers with their
      pictures, gridlines, headings, charts and pictures), then cut it into fixed
      paper-size pages (`src/web/print-pages.ts`): rows never split, the heading strip
      and title rows repeat on every page, each print area starts a new page (the same
      rule as the fit-to-page scale, `pageStarts` in `print-scale.ts`), and the header
      and footer are filled in per page, with the first-page and even-page variants and
      the page number and count. The pages print from a hidden, script-less iframe with
      `window.print()`, with `@page` set to the paper size and no browser margins. The
      browser does not report a cancelled print dialog, so the status says the job was
      sent.
    - File › Export PDF writes the same pages with real text (`packages/pdf-text`,
      shared with Docs; `pdf-lib`, loaded only when the user exports). Each page is a
      picture of everything but the text (`modern-screenshot`'s foreignObject SVG,
      drawn at twice the CSS pixel density into a JPEG in the app's own document by
      `pagePicture`, shared with Docs: fills, borders, gridlines, charts and pictures
      stay exact), with the text drawn
      over it as PDF text in the fonts the sheet uses: selectable, searchable and sharp
      at any zoom. Each face is embedded once, cut by HarfBuzz's hb-subset (a 0.6 MB
      wasm, loaded on export) to the characters the document draws; pdf-lib's own
      subsetting is not used, as it leaves some faces' glyphs empty. Each word
      sits where the browser laid it out (its width matched with the text's horizontal
      scale), clipped to its cell; text cut away by a clip or outside the page is not
      read as text. The fonts come from `sfntBytes` (GladOffice fonts, and granted
      device fonts whose license allows embedding; [fonts.md](fonts.md)); a family
      without bytes uses the metric-compatible Liberation or Carlito face and the status
      message names it, and characters a face lacks fall back to the next family, then
      to the GladOffice Noto Sans CJK families.
      Text no embedded face can draw, rotated or vertical text, and text in charts
      stays in the picture.
    - Print and Export PDF lay out at most 50,000 cells (`MAX_PRINT_CELLS` in
      `print-html.ts`, summed over the print areas, or the used range without one): the
      layout is one HTML string and the PDF export a picture per page, so the limit
      guards memory. A larger range prints nothing and the status names both numbers
      ("The print range has 51,000 cells; Print and Export PDF lay out at most 50,000. Set
      a smaller print area on the Page Layout tab."); nothing is cut silently. Acceptance
      (unit, `apps/sheets/tests/print-cells.test.ts`):
      `a print range over 50,000 cells is refused with its cell count`.
    - The print layout keeps Excel's cell geometry (checked against Excel 2024's PDFs of
      `fixtures/sheets/02` and `03`, 2026-11-03): every column is exactly its sheet
      width (the table is as wide as its columns, so long text never widens a column);
      columns that do not fit across the page go to further pages, down then over, as
      Excel prints by default (each page shows whole columns; a column wider than the
      page gets a page of its own, cut at the margin); a text cell that is not wrapped
      runs on into empty neighbours as on screen (left-aligned and general text to the
      right, right-aligned to the left, centred both ways; up to the first cell with
      content, and never past the print area), and is clipped only there; numbers stay
      in their cell. An indent is left padding, or right padding on a right-aligned cell
      (one step is `INDENT_STEP_PX`, as on screen). A rich-text cell prints its runs
      with their colour, weight, slant, size, family, underline, strike-through and
      superscript or subscript.
    - **Text running past the last column** (2026-11-12, checked against Excel 2024's
      PDF of `fixtures/sheets/02`): with no print area, the printed range does not stop
      at the last column with content. When a row's last text cell runs on to the right
      (the run-on rule above: not wrapped, not a number, not fill, justify or
      distributed, not rotated, in a row without merges; left-aligned, general or centred), the range's last
      column moves right until it covers that text: the text's right end is the cell's
      left edge plus the left padding (3pt), the indent and the text's width, or for
      centred text the cell's centre plus half the width; widths come from the grid's
      own measure (`FontCache`, each rich-text run in its own font). The added columns
      are ordinary print columns: they paginate down then over like the others, so the
      text is clipped at the page's last whole column and its tail prints at the same
      place on the page to the right (02's 20 pt row: `lazy dog` on Excel's second page
      across). Fit-to-width scales the extended range. The used range always starts at
      column A, so text running on to the left (right-aligned or centred) never extends
      it. A print area is printed as set: text is clipped at its edge. Excel 2024
      itself drops the tails of 02's Georgia and Note rows from its second page while
      printing the 20 pt row's; we print every tail.
      Acceptance (unit, `apps/sheets/tests/print-cells.test.ts`):
      `text running past the last column extends the printed columns to cover it`,
      `a print area is not extended for text running past it`;
      (`apps/sheets/tests/print-pages.test.ts`)
      `text running past the page prints its tail on the page to the right`;
      (E2E Chromium, `e2e/web/sheets-output.spec.ts`)
      `Export PDF prints fixture 02's overflowing text on a second page across`.
    - Horizontal `fill` repeats complete copies of the displayed text within the cell;
      horizontal `justify` wraps even without `wrapText` and justifies all but the last
      line. Empty list-validation cells permit neighbouring text to overflow, as Excel
      2024 shows in fixtures 03 and 16. Distributed alignment is the next item.
      Acceptance (unit, `apps/sheets/tests/print-cells.test.ts`):
      `fixture 03 fill repeats across the grid cell and follows column resizing`,
      `fixture 03 justify wraps and justifies the grid text without wrapText`,
      `fixture 03 fill and justify print as in Excel`,
      `fixture 16 A6 overflows across empty list-validation cells in the grid and print`.
    - **Distributed alignment** (owner decision, 2026-11-10, reversing 2026-11-04: Excel
      has it, so Sheets has it). Horizontal `distributed` (Excel's "Distributed
      (Indent)", `<alignment horizontal="distributed" indent="n" justifyLastLine="1"/>`)
      and vertical `distributed` (`vertical="distributed"`), as Excel 2024 draws them
      (fixture 03 B11 in Excel's PDF: `Aligned` at the left edge, `text` at the right):
      - The text wraps at the cell width even without `wrapText` (as with `justify`), at
        spaces and between CJK characters; manual line breaks are kept. Each line is cut
        into units: a CJK character (Han, kana, Hangul, full-width forms) is a unit of
        its own, any other run of characters up to a space is one word. Every line,
        the last one too, spreads its units over the inner width: the first unit at the
        left edge, the last at the right edge, equal gaps between them; a line of one unit
        is centred. The indent applies on both sides.
      - `justifyLastLine` (Excel's "Justify distributed", the Japanese Excel's "add space
        before and after") puts half a gap before the first unit and after the last one as
        well, so each unit sits centred in an equal share of the line. Excel offers it only
        at indent 0. No public Excel document describes it further; this follows the
        Japanese label and ECMA-376 §18.8.1 (it is "typical for East Asian alignments").
      - Vertical `distributed` wraps the same way and spreads the lines over the cell
        height: the first line at the top, the last at the bottom, equal gaps between;
        one line is centred. The horizontal alignment of each line is the cell's own.
      - The grid (`apps/sheets/src/renderer/distributed-align.ts`) draws these cells
        itself, in the cell's font and colour, with underline and strike-through; a
        rich-text cell is drawn in its first run's font. Rotated text keeps Univer's
        drawing (vertical `distributed` centred). The print table and PDF place the same
        lines and units (the layout is shared), so the PDF's text sits where the grid
        draws it. CSV export writes values only, so alignment does not reach it.
      - The file round-trips `horizontal="distributed"`, `vertical="distributed"`, the
        indent and `justifyLastLine` (read by the engine, `CellStyle::justify_last_line`,
        and written back by the gateway; a cell whose alignment is edited away from
        distributed keeps a carried `justifyLastLine` untouched as before). In Univer's
        style `ht` 6 is distributed, the GladOffice value `ht` 7 is distributed with
        `justifyLastLine`, and the GladOffice value `vt` 4 is vertical distributed.
      - Format Cells › Alignment offers Horizontal "Distributed (Indent)", Vertical
        "Distributed" and the "Justify distributed" check box, enabled only while
        Horizontal is "Distributed (Indent)" and the indent is 0, as in Excel. The ribbon
        gets no new button (Excel has none).
        Acceptance (unit, `apps/sheets/tests/distributed-align.test.ts`):
        `a Latin line puts its first word at the left edge and its last at the right`,
        `a single word is centred`,
        `CJK text spreads one character at a time`,
        `the indent narrows the line on both sides`,
        `justifyLastLine puts half a gap before the first unit and after the last`,
        `distributed text wraps at the cell width and every line is spread`,
        `vertical distributed puts the first line at the top and the last at the bottom`,
        `vertical distributed centres a single line`,
        `the grid draws a distributed cell unit by unit`;
        (`apps/sheets/tests/print-cells.test.ts`)
        `fixture 03 distributed prints its first word at the left edge and its last at the right`,
        `fixture 31 vertical distributed spreads its lines from the top to the bottom`;
        (`apps/sheets/tests/vertical-alignment-import.test.ts`)
        `keeps vertical distributed for the distributed drawing, which wraps`,
        `maps horizontal distributed and justifyLastLine`;
        (`apps/sheets/tests/edit-journal.test.ts`)
        `maps distributed alignment and justify distributed both ways`;
        (`apps/sheets/tests/format-cells.test.ts`)
        `Format Cells emits vertical distributed and justify distributed`;
        (`apps/sheets/tests/xlsx-alignment-carry.test.ts`)
        `distributed alignment round-trips with indent and justifyLastLine`;
        (Rust, `tests.rs`) `parses_distributed_alignment_with_justify_last_line`;
        (E2E Chromium, `e2e/web/sheets-distributed.spec.ts`)
        `the distributed fixture opens and Format Cells sets distributed alignment`.
    - Insert › Screenshot asks the browser for a screen, window or tab
      (`getDisplayMedia`), takes one frame and inserts it as a picture at the active
      cell, through the same path as Insert › Pictures. Closing the browser's picker
      does nothing.
  - Acceptance (E2E, `e2e/web/sheets-output.spec.ts`):
    `File › Export CSV saves the active sheet as <stem>.csv`,
    `Ctrl+P and File › Print print the sheet's pages, not the app`,
    `File › Export PDF saves one PDF page per print page` (and its text is real:
    pdf.js finds the first and last rows' text in the PDF); unit
    (`packages/pdf-text/tests`): `draws words as real, embedded text` (every drawn
    character has an outline in its embedded face),
    `reads only the words visible on the page and hides only those`,
    `draws the page picture in this document until two drawings match`.
    `Insert › Screenshot inserts the captured screen as a picture`,
    `Insert › Screenshot does nothing when the picker is closed`.
  - Acceptance (unit, `apps/sheets/tests/print-pages.test.ts`):
    `pageStarts breaks pages where countPages counts them`,
    `print pages repeat the title rows on every page`,
    `a merge across a page break keeps its cells on the next page`,
    `print pages fill in the page number and page count`,
    `first-page and even-page headers replace the default one`,
    `paper size follows the orientation`,
    `columns that do not fit across the page print on further pages, down then over`;
    `print-cells.test.ts` ›
    `the print table is exactly as wide as its columns`,
    `unwrapped text runs on into empty neighbours and stops at content`,
    `right-aligned and indented cells keep their alignment and padding`,
    `a rich-text cell prints its runs with colour and subscript`,
    `fixture 03's cells print in their columns` and
    `fixture 02's rich text prints its runs`
    (the cells of `fixtures/sheets/02` and `03` as the engine opens them);
    `global-shortcuts.test.ts` ›
    `Ctrl/⌘P prints the workbook`.
- **Formula storage forms (2026-11-03, checked in Excel 2024):** the formula bar, the
  engine and every other reader see a formula as Excel shows it, and the file stores it
  as Excel writes it. On open the engine turns `_xlfn.ANCHORARRAY(F2)` into `F2#`,
  `_xlfn.SINGLE(x)` into `@x` (`@(x)` when `x` is more than one reference or call), and
  drops the `_xlpm.` of `LET`/`LAMBDA` parameters, besides the `_xlfn.` / `_xlws.` markers
  it already drops (`strip_future_function_markers`,
  `apps/sheets/native/xlsx-engine/src/worksheet.rs`). On save the gateway restores the
  `_xlfn.` markers of edited cells, and the Office compatibility repair
  (architecture.md → Office compatibility on save) writes the spill reference, `@` and
  the parameters in file form. Acceptance (Rust, `tests.rs`):
  `spill and implicit intersection storage forms read as Excel shows them`,
  `let and lambda parameters read without _xlpm`; and the repair's tests.
- **Dynamic-array marking on save (2026-11-06):** Excel 365 spills a stored formula only
  when it is marked as a dynamic array (`t="array"` on the `<f>`, `cm="1"` on the cell).
  The gateway marks an edited formula that calls a spilling function (FILTER, SORT,
  UNIQUE, SEQUENCE…) and one whose own result is a spill reference: `F2#`, `Sheet1!F2#`,
  `F2#*2` (a spill reference outside every function call). A spill reference only read
  by a function, as in `ROWS(F2#)`, stays an ordinary formula. Acceptance
  (`packages/xlsx-gateway/tests/formula-shift.test.ts`):
  `a formula whose result is a spill reference is marked as a dynamic array`,
  `a spill reference inside a function call does not mark the formula`.
- **Formula results in the saved file (owner decision, 2026-11-13):** a reader without a
  formula engine (a file preview, a viewer, openpyxl or pandas reading values, some
  importers) shows only a formula cell's cached `<v>`, so a saved workbook carries the
  result of every formula cell the local engine can compute, with the formula kept.
  Until then only the recalculated cells on screen got one, and a formula typed in
  Sheets was saved without any.
  - **How:** the last step of an edited xlsx save, before the Office compatibility
    repair, opens the saved bytes in the worker's formula engine (IronCalc), evaluates
    every formula cell of every sheet, and writes each result that differs from the
    stored one through the gateway's cached-value patch (`SheetFormulaValues`):
    a number as `<v>`, text as `t="str"`, `TRUE`/`FALSE` as `t="b"` with 1/0, an error
    the engine typed as one as `t="e"`. Shared-formula followers (`<f t="shared"
    si="…"/>`) get their own results. Where (`apps/sheets/src/web/formula-cache.ts`,
    called from the bridge's `write` on the last phase of a save). The engine reports
    a boolean result as such (`boolean` on its recalc cells), so `TRUE` text and the
    logical value stay apart (Rust: `reports_boolean_results_apart_from_text`).
  - **Only what the save changed replaces a stored value.** When a stored value would
    be replaced, the engine also evaluates the bytes the save started from (the first phase's input, for a two-phase save); a
    formula that has a stored value, the same text there and the same engine result
    there keeps its stored value. So where the engine and Excel disagree on a formula
    the user did not touch (the corpus has a 3-D reference, `SUM(January:March!B8)`,
    that the engine gives as `#VALUE!`, and a `TEXTJOIN` that keeps an empty item), the
    file keeps Excel's value; a formula without a stored value always gets the engine's.
    A recovery capture skips the pass.
  - **Kept as stored** (the cell keeps the `<v>` it has, or none): array formulas,
    legacy (CSE) and dynamic (`<f t="array">`), with their spill cells, because the
    engine evaluates no arrays (IronCalc 0.7.1 refuses a legacy array formula when it
    imports a workbook, so the formula engine reads every array formula cell as its
    stored value: their dependents compute from Excel's array results); data-table
    formulas the same way; results the engine cannot give (`#NAME?` for a function it
    lacks, `#ERROR!` and `#N/IMPL!` for its own failures); formulas whose result is
    locale-bound (`NUMBERSTRING`, `DOLLAR`) or a Google Sheets placeholder
    (`__xludf.`); every formula of a 1904 workbook (the engine counts dates from 1900);
    and the whole workbook when the engine cannot import it, when the saved package
    is over 2 MB compressed, or when it has more than 50,000 formula cells (the engine
    indexes and imports such a workbook for many seconds, 26 s for the corpus's 2.7 MB
    workbook with 50,000 formulas, and its model takes gigabytes in the worker). The pass never
    fails a save: the file is complete without it.
  - **Excel still recalculates:** every edited save already sets
    `<calcPr fullCalcOnLoad="1">` and drops `xl/calcChain.xml` (with its content type
    and relationship); Excel rebuilds the chain and recalculates every formula on open,
    so a cached value the engine could not refresh is never what Excel shows. An
    unedited save keeps the original bytes.
  - Acceptance (unit, `apps/sheets/tests/formula-cache-save.test.ts`):
    `a saved workbook has a cached value for every formula cell`,
    `a formula typed in Sheets is saved with its result`,
    `results are typed: numbers, text, booleans and errors`,
    `shared formula followers get their own cached values`,
    `array formulas keep their stored values and their dependents still compute`,
    `results the engine cannot give keep the stored value`,
    `a formula the save did not change keeps its stored value where the engine disagrees`,
    `the saved workbook still asks Excel to recalculate and has no calcChain`,
    `a workbook the engine cannot evaluate saves unchanged by the pass`;
    (`apps/sheets/tests/bridge-engine.test.ts`) `a save through the bridge writes the
result of a typed formula; a recovery capture does not`;
    (the Office corpus, `apps/sheets/tests/office-fixtures.test.ts`) `computed formula
results match Excel's cached values` (except the three listed engine differences, and
none replaced in an unedited save), and the saved workbook with its results passes the
    schema check (`tools/ooxml-validate`).
- **Pasted HTML (2026-10-15):** a paste requests nothing from another origin, whatever
  headers the host serves. Univer reads clipboard HTML in an inert document, but its grid
  converter then puts the HTML's `<style>` into the live page to read the rules, and an
  `@import` there was fetched (Chromium, dev server). Before the converter runs
  (`_pasteExternal`, where keyboard, ribbon and Paste Special pastes end;
  `apps/sheets/src/renderer/paste-privacy.ts`), the HTML goes through
  `@gladoffice/ui/pasted-html`: style imports go and remote pictures become links as in Docs
  (docs-native-clipboard.md, Remote pictures). A text box's in-place editor takes the
  clipboard's plain text only; the browser's own paste there loaded every picture,
  poster and background in the HTML. Acceptance: E2E `pasting HTML into a sheet requests
nothing from another origin` (the grid, and a cell being edited), `pasting HTML into a
sheet's text box requests nothing from another origin`.
- **Pictures from other sites (2026-10-15):** a workbook never makes Sheets request
  anything from another origin, whatever headers the host serves. `IMAGE()` shows a
  picture from the file's own data (`data:`), a `blob:` URL or this site as before; for
  an address on another site (or one that does not parse) the cell shows a placeholder
  that says "Remote picture not loaded", and the formula stays as written, so Excel
  still loads the picture. Finding (dev server, Chromium and Firefox): Univer's
  `IMAGE()` loaded its URL with `new Image()` to measure it and then drew it, typed or
  in an opened workbook. The source is replaced before Univer reads it
  (`SetImageFormulaDataMutation`, `apps/sheets/src/renderer/remote-image.ts`).
  Drawing pictures whose `r:embed` relationship has `TargetMode="External"`, and
  pictures with only `r:link`, open at their anchors with the same placeholder.
  This includes pictures inside groups. The engine exposes them as images without
  package media; the renderer never reads or fetches their targets. An embedded
  copy takes precedence when a picture has both `r:embed` and `r:link`. Cropping
  and opacity of the original picture do not hide the placeholder. Saving after a
  cell edit keeps the original drawing XML and its relationships unchanged.
  Acceptance: Rust `external_embed_pictures_open_without_package_media`,
  `link_only_pictures_open_without_package_media`,
  `linked_pictures_with_embedded_copies_use_package_media`; unit
  `a linked workbook picture renders the remote placeholder without reading media`;
  E2E `linked workbook pictures show placeholders without requests and survive saving`
  (`e2e/web/remote-content-privacy.spec.ts`). Found
  to request nothing (the same test): hyperlinks (also on hover), a web query in
  `connections.xml` (even with `refreshOnLoad`), links to other workbooks, an external
  sheet background, a linked picture (`r:link`), an SVG picture whose own references
  point elsewhere (it is drawn as an `<img>`), and `WEBSERVICE()`. Acceptance: E2E
  `IMAGE() with a picture from another site requests nothing and keeps its formula`,
  `IMAGE() still shows a picture from the file or this site`, `an opened workbook
requests nothing from another origin` (`e2e/web/remote-content-privacy.spec.ts`);
  unit `remote-image.test.ts` › `a picture on another site is remote`, `data, blob and
same-origin pictures are not remote`, `the placeholder is a picture that carries the
note`, `only remote IMAGE() sources are replaced`.
- **Acceptance:**
  - `xlsx opens, edits and saves`
  - `formulas recalculate`
  - `Sheets chrome follows language and theme live`

### Sheets chrome (phase 7)

- **Scope.** The island stays an iframe and Univer stays the grid. Svelte 5 (runes) owns
  the editor frame: the header (shared `FileMenu.svelte`, quick-access Save, Undo and
  Redo), the ribbon tabs including the contextual Chart Design tab, every ribbon
  menu, the status bar with its statistics menu and zoom, the Go To button in the
  formula bar, and the dialogs the ribbon and the keyboard open.
- **Saving.** Every save goes through the shell (`EditorHandle.save`), which owns
  Save, Save As and the recovery copy, as in Docs: there is no AutoSave pill and no
  editor-side recovery timer. A capture applies the whole edit journal to the
  original archive in the worker and leaves the live workbook as it is; only the
  first phase of a two-phase save (structure, then held tables, PivotTables and
  names) opens its output as a worker session (the formula-result pass, Formula
  results in the saved file, opens short-lived sessions of its own and closes them). A
  user save shows "Saving N edit(s)…" until the bytes are ready and "Saved." once the shell reports the file written; a
  background capture shows nothing. Each finished step restarts the shell's capture
  timeout. Save is enabled while the tab has unsaved changes: a committed edit marks
  them (opening the cell editor does not), a clean save clears them. Acceptance:
  `the Sheets header has no AutoSave pill`,
  `a save opens no worker session unless it is the first phase of a split save`,
  `a save clears its "Saving N edit(s)" status once the bytes are ready`,
  `a background capture shows no status, even when it fails`,
  `each finished save step restarts the shell capture timeout`. The last step of every
  xlsx save is the Office compatibility repair (architecture.md, Office compatibility on
  save): `a saved workbook gets the Office compatibility repair as its last step`.
- **One command registry.** `apps/sheets/src/chrome/commands.ts` lists the tabs, groups,
  buttons and menu options as data. Every entry runs a command string; the ribbon,
  its menus and the keyboard shortcuts all go through the same dispatcher. Strings that
  open a dialog are handled by the chrome; every other string goes to the existing
  dispatcher (`ribbon-actions.ts`), which edits the workbook through Univer's facade
  and command API.
- **Bridge.** `mountEditor` mounts the Svelte frame first, so `#univer-container`
  exists before Univer starts. The React controller (`App.tsx`) then publishes a state
  snapshot to a `$state` store and renders only what stays React into slots of the
  frame.
- **Floating panels.** The chart Format pane and Select Data, Find and Replace, the
  slicer and timeline panels, and the Watch Window are Svelte too
  (`src/chrome/panels/`). They render after the frame's `<main>`, where the React
  panels were, with the same classes and positions. The controller publishes their
  data in the snapshot: the find service once a session first reveals the panel, the
  open chart panel with its chart resolved live (pending edits applied), the slicers,
  the timelines, and the watched cells (null while the Watch Window is closed). Every
  edit goes back through `ChromeActions`. The slicer and timeline field pickers are
  chrome dialogs (`pivot-field-picker`) opened by the controller; a pick that fails
  says why in the picker. Acceptance:
  - `Find and Replace steps through matches, lists them and replaces from the Replace tab`,
  - `Find and Replace registers its panel with Univer only while revealed`,
  - `the Watch Window lists watched cells and refreshes their values`,
  - `a slicer toggles members, selects all and is removed from its panel`,
  - `a timeline selects a month and Shift extends the range`,
  - `the field picker creates a slicer or a timeline and shows why a pick failed`,
  - `the chart Format pane edits the selected element and commits fields on blur`,
  - `Select Data reorders, adds and removes series and applies them as one edit`,
  - `the floating panels open over the grid and act on the workbook` (E2E).
- **Stays React, for now:** the selection Ask prompt (the AI assistant is the shell's
  agent dock), and the grid overlays (charts, pictures, cross-highlight, trace
  arrows, validation lists), with the controller (`App.tsx`) itself. Univer's own UI
  is React as well, so React stays in the Sheets bundle.
- **First open.** Opening a workbook downloads only what shows and edits cells: the
  Svelte frame, the React controller, Univer with the plugins that draw workbook content
  (conditional formatting, data validation, filters, tables, drawings, notes, sort, find),
  the xlsx engine with its WASM, and the English dictionaries. Everything else is reached
  through `import()` on first use:
  - the dictionaries of the UI language and any language switched to later, loaded before
    the frame mounts and before a switch takes effect, so no label shows a key or a
    second language;
  - every dialog body under `src/chrome/dialogs/` (Format Cells, PivotTable, Name Manager,
    Insert Function, Goal Seek, Symbol, Icons with its icon catalogue, Equation with its
    math converter, and the rest);
  - the floating panels: chart Format and Select Data, Find and Replace, slicers and
    timelines with their field pickers, and the Watch Window;
  - the EMF and WMF picture converter, when a workbook or page header holds such a
    picture;
  - the workbook visuals (`WorkbookVisuals.tsx`: charts, pictures, shapes, text boxes,
    sparklines and in-cell pictures, with their editors), when a workbook has any or one
    is added: a workbook without them never downloads that code. What the rest of
    the editor asks of them (the selection, a drag or chart edit in progress, the frames
    printing places) lives in `visual-state.ts`, which stays in the first open. Tests:
    `a workbook without visuals does not load the visuals code`, `a workbook with a
chart loads the visuals code and shows the chart`;
  - the CSV pipeline with its zip writer (a CSV or TSV file, a new workbook, Data ›
    From Text/CSV), save planning, PivotTable definitions, and printing and PDF export.

  A ribbon command or shortcut that opens a lazy dialog shows the dialog's dimmed
  backdrop at once, marked `aria-busy` with the progress cursor, until the card appears;
  Escape closes it while it loads. The shell prefetches the lazy chunks with the editor
  (`editor-preload.json`), so a prefetched Sheets still opens them offline. The build
  computes Univer's three CJK character classes (`cjk-regex`) once instead of shipping
  the Unicode tables they are derived from (`apps/web/config/cjk-regex.ts`). The size of
  the first open is a budget (`quality.md`, Budgets). Acceptance:
  `Sheets loads the dictionaries of the UI language on demand`,
  `a lazy Sheets dialog shows a busy backdrop until its card loads`,
  `precomputed CJK character classes match cjk-regex`,
  `Sheets first open stays within its Brotli budget`.

- **Strings.** The chrome reuses the Sheets dictionaries (`zh` defines the key set, 21
  languages). A string the dictionaries lack goes into `src/chrome/strings.ts` (English
  source) with one shard per language under `src/chrome/i18n/`. English is the only
  dictionary in the first-open bundle; the others load per language (First open).
- **Language and theme.** The chrome reads the language from its store; the island
  runtime's `gladoffice-lang-changed` event updates it in the same frame as the React
  dictionaries. Colours come from the tokens, so the theme switch needs no code.
  Background workbook initialization and selection updates must not take focus from
  shell controls or another tab. Explicitly returning to the grid still permits
  normal cell editing.
  AI controls keep the `ai-entry` and `gladoffice-ai` classes that hide them until a
  provider is configured.
- **Narrow windows.** Groups that do not fit fold from the right into a "group ▾"
  button that opens the whole group below it, as in Excel; the band never scrolls a
  command out of reach. The open group keeps 8px inside the window: it moves left
  as far as the window's left edge, and a group wider than the window wraps onto more
  rows. Before folding, large buttons drop their labels, except the AI buttons (AI
  assistant, AI Check, AI Analyze), which keep theirs until every other group is
  folded. Acceptance: `a folded group wider than the window clamps to the left edge
without an effect loop`, `keeps the AI button labels until every other group is
folded`. A new workbook (and a new deck) starts clean.
  On a phone a dialog card fits the window: below its 420px floor it takes the window's
  width less 8px each side, and a tab row that does not fit wraps (Format Cells: Number,
  Alignment, Font, Border, Fill, Protection) instead of pushing the buttons past the
  edge. Acceptance: the Sheets half of `shell notices never cover an editor dialog`
  (shell.md, Notices).
  A card taller than its window (a landscape phone, or a small phone with notices)
  is capped at the window's height less 8px top and bottom and scrolls inside, so its
  buttons stay reachable. The dropdowns and colour panels a dialog opens are fixed and
  anchored to their trigger, so the scrolling card never clips them. A dropdown list
  is never taller than the window, and when it fits on neither side of its trigger it
  keeps to the window's top edge. Acceptance:
  `a Sheets dialog taller than the window scrolls and keeps its dropdowns whole`.
- **Acceptance:**
  - `Sheets chrome follows language and theme live`
  - `Sheets background selection keeps the shell language menu open`
  - `Sheets cell focus stays inside the active editor window`
  - `a narrow window folds ribbon groups instead of scrolling them away`
  - `a new sheets document is not marked unsaved before any edit`
  - `the ribbon renders every tab from the command registry`
  - `every registry command is handled by the chrome or the dispatcher`
  - `Sheets dialogs: aria-modal, Escape closes, Tab stays inside`
  - Toggles and selections are not shown by colour alone: Bold, Italic, Underline,
    Strikethrough and Wrap Text are named and carry aria-pressed, Sheet Options checks
    are checkboxes, the current ribbon tab is `aria-current`, dialog tabs are a
    tablist, Name Manager rows are buttons, and the zoom slider is named with its
    value as a percentage. Numbers in the chrome and status messages follow the app
    language (`Intl`), and Goal Seek reads its decimal separator. Acceptance:
    `Bold, Italic, Underline and Strikethrough are named and expose their state`,
    `the zoom slider is named and reads its value as a percentage in the app language`,
    `Name Manager rows are selectable from the keyboard`,
    `Goal Seek reads a decimal comma in French`,
    `formats counts and percentages with the app language, not the browser locale`.
  - `ribbon header z-order lift` (a ribbon popover lifts the header; a dialog's does not)
  - `every chrome dictionary has every English key with the same placeholders`
  - The existing Sheets E2E: corpus round trips, cell edit keeps other ZIP members,
    context menu, phone width, File menu on Linux and macOS, AI visibility.

## Presentation (Slides)

- **New Slides (phase 8).** A Svelte editor on the `packages/artboard` canvas.
  - The design editor's presentation templates are its starting points. It has its own
    presenter view, transitions and speaker notes.
  - Text has per-run styling: bold, italic, colour, size and font for any span. This
    fills the design editor's missing rich text and changes the document schema (see
    [Rich text](#rich-text-phase-8a) under Design).
  - **PPTX import:** `pptx-engine` maps slides, shapes, text runs, images, tables (as
    groups) and backgrounds into the artboard model (`importPptx` in
    `packages/pptx-artboard`). Anything it cannot represent is listed in an import
    report. Opening a `.pptx` in Slides is step 5.
  - **PPTX export:** maps back through `pptx-engine` (`packages/pptx-artboard`, mapping
    in [pptx-mapping.md](pptx-mapping.md)); `.glad` stays the lossless format. A deck's
    Export dialog starts on PowerPoint. Export writes the slide size and order,
    backgrounds, text boxes with every run's style, pictures with crop, flips and
    rotation (webp re-encoded as PNG; SVG rasterised by the browser, with the SVG itself
    beside it as `asvg:svgBlip`), library shapes (presets, or custom geometry from the
    shape's path), lines with their arrowheads,
    groups (flattened into their children), links, entrance animations (typewriter
    becomes a wipe), transitions and speaker notes. Anything it cannot write is
    counted in a notice, never dropped silently.
- **Resize by kind** (owner decision, 2026-11-09). Design's Resize (the top bar button,
  File › Resize design, the canvas menu and the command palette) offers every size; in
  Slides it offers only slide sizes (16:9, 4:3 and a custom size); Website & App have no
  Resize at all, since the width preview shows other screens and a resize would only scale
  the page (`resize offers every size in a design, slide sizes in a deck and nothing on a
website or app`).
- **Slides layout (8b step 1).** A deck (a multi-page landscape design, `kind: 'deck'`)
  uses PowerPoint's arrangement inside the artboard editor:
  - a vertical slide rail on the left (numbered thumbnails; click, ↑/↓, drag to
    reorder, duplicate, delete, add a slide) instead of the bottom page strip;
  - the rail is resizable on its inner edge (see Resizable panes below; 120–480 px,
    default 196, "Resize slide thumbnails"), and the thumbnails scale to the width.
    Designs and websites keep their bottom page strip, and phones the strip, with no
    rail handle;
  - the status bar's "Page n / total" button hides and shows the rail as it does the
    strip; the rail keeps its own setting (`artboard:rail-collapsed`), open by default
    whatever the window's height, unlike the strip, which starts folded on a short
    window (owner report, 2026-11-09: it changed state but the rail stayed;
    `the status bar's page button hides and shows the slide rail`);
  - a speaker-notes pane under the canvas ("Click to add speaker notes"), resizable on its
    top edge (Resizable panes) and collapsible; notes are `Page.notes` (plain text) and
    travel in `.glad`;
  - the asset panels (templates, elements, text…) stay on the far left, closed when a
    deck opens;
  - Present shows the notes in a presenter view: current and next slide, notes, slide
    number and elapsed time, with the audience view in its own window. The audience
    window goes full screen with F pressed in that window (browsers allow full screen only
    from a gesture in the window itself), so both windows say so (owner request,
    2026-11-09):
    - the presenter view's top bar, after the time of day, has one quiet line in muted
      text, "Drag the audience window to the projector and press F there for full
      screen"; it is not a control and hides on a narrow window;
    - the audience window shows "Press F for full screen" small in its bottom corner for
      a few seconds when it opens and again for a few seconds whenever the pointer moves,
      then fades out (no fade when the reader asks for reduced motion); never while the
      window is full screen, never in print or exports (it is chrome, not slide content).
    - Acceptance: `the presenter view says how to put the audience window on the
projector`, `the audience window hints at F for full screen and then fades it`,
      `the hint comes back when the pointer moves`, `full screen shows no hint`; E2E
      (queued): `the audience window hint shows on open and hides after a few seconds`.
    - the presenter's current slide plays the show as the audience window does, step by
      step with it: the same page transition, automatic steps and click builds from the
      same key, click or Advance Slide › After, on the same timeline and `random` seed
      (each window runs the show's player on its own copy of the slide); going back shows
      the slide finished in both. Morph fades in both windows. Media play commands play
      in both, the presenter's copy without sound while the audience window is open. The
      motion level follows Motion (motion.md, 1.5 and 9.26), read when the show starts.
      The next-slide preview stays still: the slide finished, no transition, no builds,
      clips as posters (TODO.md, 2026-10-23);
    - the transition and effect sounds (sound-effects.md, Playing in Present) play once:
      in the audience window while it is open (its own `AudioContext`), else in the
      presenter view, never in both. The presenter view's toolbar has the show's Mute
      toggle; its choice lasts for the session, shared with Present.
    - Acceptance: `the presenter's slide plays each build with the audience window`,
      `a sound plays once whichever window is open`, `the next-slide preview stays still`
      (unit tests beside the show's code and E2E `e2e/web/presenter-view.spec.ts`).
- **Dragging pages to reorder** (owner, 2026-11-10). The page thumbnails of every artboard
  editor (Design and Website & App's bottom strip, Slides' rail, the Slide Sorter) move
  pages by dragging, as PowerPoint and Figma:
  - While dragging, an **insertion line** (2 px, the brand colour, `data-page-drop`)
    shows where the pages will land: between two thumbnails (in the middle of their gap),
    or before the first or after the last; across the rail in the vertical rail, and
    upright in the horizontal strip and in the sorter's grid. The slot is taken from the
    thumbnail nearest the pointer: its first half drops before it, its second half after
    it (a right-to-left strip runs right to left). No line shows, and a drop does
    nothing, where the drop would change nothing (the page onto its own place), nor in
    Slide Master view, nor for a drag that is not of pages (files from outside).
  - Dragging a chosen page (Shift- or Ctrl/⌘-click) moves **every chosen page**, keeping
    their order, together at the line; dragging a page that is not chosen moves only it
    and chooses it. The move is one undo step, and the moved pages stay chosen with the
    dragged page's slide on show. The Slide Sorter chooses pages with the same clicks.
  - Sections follow as for one slide: a section whose first slide leaves starts at its
    next slide that stays (`moving a section's first slide out keeps the section on its
other slides`).
  - Touch: the browser's own drag (a long press on the thumbnail) drives the same events;
    there is no separate touch code.
  - There is no keyboard reordering of slides (the rail's arrow keys change the slide).
  - Acceptance: `movedOrder moves one page to a slot`, `movedOrder gathers chosen pages,
contiguous or not, at the slot in their order`, `movedOrder moves to the start and to
the end`, `movedOrder is null for a drop that changes nothing`, `dropSlot takes the
nearest thumbnail's half`, `movePages is one undo step and keeps the moved pages
chosen` (unit); `dragging a slide shows the insertion line and moves it there`,
    `dragging a chosen slide moves every chosen slide and Undo restores the order`,
    `the page strip shows the insertion line between pages` (e2e/web/page-drag.spec.ts).
- **Resizable panes.** Every desktop artboard editor (Design, Website & App, Slides) has
  one splitter component (`packages/artboard/src/components/panels/Splitter.svelte`) on
  each resizable pane, so all of them look and work alike:
  - Panes: the side panel that shows the Templates, Design, Elements, Text, Uploads, Draw,
    Animate, Layers and Comments tabs (inner edge; 260–560 px, default 300, "Resize side
    panel"), the slide rail in Slides (inner edge; 120–480 px, default 196, "Resize slide
    thumbnails") and the speaker notes in Slides (top edge; 64–400 px, default 112,
    "Resize speaker notes"). In Slides the side panel and the rail each have their own
    handle. The bottom page strip of designs and websites has none: it is one row of
    fixed-size thumbnails, and it collapses instead.
  - Look: an 8 px band across the edge with the resize cursor and a small centred grip
    line, always faintly shown (`ink-300`); hover tints the band and the grip, keyboard
    focus fills it with the accent.
  - Keyboard and assistive technology: a focusable `role="separator"`
    (`aria-orientation` vertical for an edge between columns, horizontal for the notes)
    with `aria-valuenow`, `aria-valuemin` and `aria-valuemax`. ←/→ step a width by 16 px
    (towards the canvas widens it, also right to left), ↑/↓ step the notes' height by
    16 px (↑ grows), Home and End go to the bounds, a double-click returns to the
    default, and Escape cancels a drag.
  - Each size is kept per pane and per document kind in `localStorage`
    (`artboard:rail-width:<kind>`, `artboard:panel-width:<kind>`,
    `artboard:notes-height:<kind>`); a stored value is clamped, and storage that throws
    falls back to the default. A document that changes kind in place (a template of
    another kind) takes that kind's sizes (`a document that changes kind takes that
kind's size, and keeps the old kind's`, `panels/Splitter.test.ts`).
  - The canvas keeps at least 240 px beside the panes and 120 px above the notes: each
    pane shows its chosen size only as far as the window leaves room (the side panel
    before the rail), also when the window shrinks; `aria-valuemax` and End are that
    room, and a kept size larger than the room is shown smaller but not overwritten
    (`the side panel and the rail never take the canvas: each is bounded by the room
left`, `End stops at the room the window leaves, and the handle says so`).
  - The side panel's tile grids (templates, uploads, my templates, shapes, icons, design
    options) fill the width with as many columns as fit, so a wider panel shows more
    tiles per row.
  - The editor ships a prebuilt stylesheet (`packages/artboard/src/styles.css`); CI fails
    when it is out of date with the components (`bun run check:artboard-css`).
  - Acceptance: `the rail width is clamped and remembered per kind`, `the side panel
width and the notes height are clamped and remembered per kind`, `blocked storage falls
back to the default and never throws` (`panels/paneSize.test.ts`); `the rail handle
resizes with the arrow keys and a double-click resets it`, `the notes handle resizes by
drag, arrow keys, Home and End, and a double-click resets it`, `the side panel resizes on
its inner edge and keeps its width per kind` (`panels/deck.test.ts`); the same three
    in the browser, with `the side panel widens towards the canvas, to the left` in Arabic
    (`e2e/web/pane-splitters.spec.ts`).
- **Opening PowerPoint files (8b step 5).**
  - Home's "New Slides" opens Slides on a blank 16:9 deck (1920 × 1080). A new
    deck saves as `.glad`; Export writes PowerPoint. However it was started (Home,
    the command palette), it is named as the shell's tab is, "Untitled presentation" in
    the interface language, so its first save suggests `Untitled presentation.glad`.
    Taking a template whole names a document that still has its untitled name after the
    template, as it does a design. Acceptance: `a new deck saves as Untitled
presentation.glad` (`e2e/web/design.spec.ts`), `a new Slides tab starts a named
16:9 deck` (`apps/web/tests/workspace-tabs.test.ts`), `taking a template renames only
an untitled document` (`packages/artboard/src/utils/take-template.test.ts`).
  - A `.pptx` opens in a Slides tab, in the Slides editor. What the editor cannot edit
    yet (`compatReasons`, [pptx-mapping.md](pptx-mapping.md), Not yet editable: charts
    it cannot draw, SmartArt without a stored drawing, embedded objects, unknown
    objects, clips the browser cannot play, bevelled or vertical table cells) shows as
    its stored picture or a placeholder, and saving keeps it byte for byte while it is
    left alone. Layout and master placeholders are flattened on import.
  - The shell draws a strip above the editor when the import changed how something
    looks: "Imported from PowerPoint. Some things look a little different." with
    **Details** (the report grouped by kind, with slide numbers; what the editor cannot
    edit yet is under "Charts (now pictures) and unsupported objects") and a close
    button. A deck that imports as it is gets no strip. Details also name the fonts the
    deck uses that the app has no face for ("Fonts shown in a similar font":
    PowerPoint's missing-font notice); Office fonts with a metric-compatible face
    (Calibri, Cambria, Arial, Times New Roman, Courier New) draw in that face and are
    not listed. A file the office converter turned into a presentation from another
    product's format names that product instead: "Imported from Keynote." (a `.key` in
    Slides), "Imported from Visio." (a `.vsdx` or `.vsd`) and "Imported from Publisher."
    (a `.pub`), the last two above the new design in Design ([viewers.md](viewers.md),
    More formats), each followed by the same second sentence; the product name is not
    translated. The strip's accessible name names it too ("About this Visio file"; "About
    this PowerPoint file" otherwise). Above a design, Details give page numbers ("Pages 1
    and 3"), above a deck slide numbers whatever the source. A `.ppt` or `.odp` keeps the
    PowerPoint wording. Acceptance: `Office fonts
draw in metric-compatible faces; fonts the app lacks are named`
    (e2e/web/slides-import.spec.ts), `the strip names the product a converted file came
from` (`apps/web/tests/import-report.test.ts`), `a Keynote, Visio or Publisher import
reports the product it came from` (`packages/artboard/src/mount.test.ts`), `the region label
names the product a converted file came from`, `a design lists pages, a deck slides,
whatever the source` (`apps/web/tests/import-report.test.ts`), `a design converted from
Visio sends its import report to the shell`
    (`apps/web/tests/editor-runtime-import-report.test.ts`).
  - Opening a deck requests nothing from another origin (checked 2026-10-15 on the dev
    server, without the app's headers): linked pictures (`r:link`, or `r:embed` on an
    external relationship), linked video and audio, and an SVG picture whose own
    references point elsewhere load nothing. Acceptance: `an opened presentation
requests nothing from another origin` (`e2e/web/remote-content-privacy.spec.ts`).
  - **`.ppt` and `.odp`** open through the office converter's Impress module
    (`@gladoffice/office-convert`, [architecture.md](architecture.md), The converter),
    loaded only when such a file is opened, and stay themselves, as Docs keeps a `.doc`
    (docs-format-entry.md) and as PowerPoint and Impress do: the deck keeps the file's
    id, name and handle, the tab is `x.ppt`, Save writes `x.ppt` (the deck's `.pptx`
    converted back), and Save As preselects `.ppt`. Like every PowerPoint file Slides
    rebuilds, its first save asks where, suggesting the file's own name; later saves
    write there. Keeping the format needs the converter to write it back here (asked
    while the editor mounts, at most 5 s): where it can only read it, the converted
    `.pptx` opens as a new file (`<name>.pptx`, a new id), so its first save asks where
    and the original stays as it was. While it converts, the editor shows the phase
    (downloading the converter with its percentage, starting it, converting) with
    Cancel, and tells the shell (`onOpeningProgress`) so its loading screen does not
    cover them. Cancelling fails the opening with "The presentation conversion was
    cancelled."; without the converter (not deployed, or the page is not cross-origin
    isolated) the opening fails with "Opening .ppt and .odp files needs the office
    converter, which is not available here.", both in the interface language. `.key`
    opens the same way, always as a new `.pptx` ([viewers.md](viewers.md), More formats).
    Recovery copies hold what Save writes (the `.ppt` or `.odp`, converted without the
    progress box), as Docs' recovery copies of a `.doc` do: a recovery copy is a file of
    its own name and format and reopens through the converter like the file itself,
    with every edit the format holds. Acceptance: `a .ppt opens through the converter
and keeps its name, id and format`, `a .ppt the converter cannot write back opens as a
new .pptx`, `a recovery capture of a .ppt is a .ppt that reopens with the edit`, `a
cancelled conversion fails the opening`, `without the converter a .ppt says so in the
interface language` (`packages/artboard/src/mount.test.ts`), and (E2E, with the
    converter, `e2e/web/slides-convert.spec.ts`) `a .ppt opens in Slides through the
converter`, `a .ppt edited and saved stays a .ppt and reopens with the edit`.
  - **Save as type** (a deck opened from a PowerPoint file, [shell.md](shell.md), Save as
    type): the current PowerPoint package type (`.pptx`, `.pptm` or `.ppsx`), and,
    through the office converter, PowerPoint
    97–2003 Presentation (`.ppt`) and OpenDocument Presentation (`.odp`), with the
    converter caution. The last two are listed only when the converter can write them
    here (asked once while the editor mounts, at most 5 s); a deck saved as `.ppt` or
    `.odp` keeps saving in that format, and so does the tab the shell reopens on the
    saved file. The converter's download and conversion keep the save alive
    (`onProgress`); without the converter the save fails with the same message as
    opening. Save and Save As preserve the package type and extension of macro-enabled
    presentations and slide shows; selecting their native format never labels their
    unchanged package as `.pptx`. Acceptance: `a PowerPoint tab and Save As keep the
extension of its own file`, `a ppsx keeps its slideshow type when edited`,
    `Save as type offers .ppt and .odp only when the converter can
write them`, `saving as .ppt converts the deck and later saves keep .ppt`, `a .ppt
saved as .pptx keeps saving .pptx`, `a deck saved as .ppt reopens as a .ppt that keeps saving
.ppt` (`packages/artboard/src/mount.test.ts`).
  - **Saving.** A `.pptx` edited in Slides saves as `.pptx` **onto the original
    file** (pptx-mapping.md, Saving onto the original): untouched slides and elements
    keep their XML byte for byte, so masters, layouts, theme, charts, SmartArt, media and
    embedded objects survive; only what the user changed is rewritten. The first save
    asks where, suggesting the original name, so the original file is never overwritten
    unless the user picks it; later saves write there (user decision, 2026-10-09).
    Export still offers `.glad`, the lossless format.
    The last step of every PowerPoint save and export is the Office compatibility
    repair (architecture.md, Office compatibility on save); a conformant deck keeps its
    bytes.
  - Acceptance: `saving a pptx keeps untouched slides byte-identical`,
    `an unchanged deck saves every part unchanged`, `deleting and moving slides edits the
original deck`, `a changed element keeps its place in the stacking order`.
  - Page transitions are fade, push, zoom, wipe and split, PowerPoint's most used ones
    (split alone covered 304 of 776 slides in the local corpus); other kinds import as
    fade.
  - **One Slides editor** (user decision, 2026-10-10): it replaced GenOffice Slides,
    whose compatibility mode was deleted on 2026-10-11 with the owner's agreement once
    the corpus sweep sent no deck to it (the pptx engines stay). Every
    `parity/slides.md` row lands in this editor (`parity/slides-replacement.md`; parity
    with PowerPoint).
  - Protocol: editors send `{ type: 'import-report', compat, items }` once after
    mounting a `.pptx`.
- **Acceptance:**
  - `a template becomes a deck and exports a valid pptx`
  - `pptx corpus imports with a report and no crash`
  - `complex pptx lists what the editor cannot edit yet`
  - `placeholder-only deck opens in Slides`
  - `a pptx with features the editor cannot edit yet opens in Slides and lists them`
  - `a pptx edited in Slides saves as pptx after asking where`
  - `New Slides opens a blank deck in Slides`
  - `per-run text styles survive save and export`
  - `a deck shows a slide rail and speaker notes, and notes survive save`
  - `a deck exports as PowerPoint`
  - `export uses 6350 EMU per px`

## PDF (`.pdf`)

- **Source:** the owner's PDF editor (React island), with its Tauri and LibreOffice desktop paths
  removed.
- **It gains from GenOffice:**
  - Browser-only conversion to Word, PowerPoint and Excel through `pdf2docx`
    (`rebuild`, `rebuild-pptx`, `rebuild-xlsx`). This replaces its
    LibreOffice-only path.
  - One PDFium WASM file, shared with `pdf2docx`.
- **One document per editor.** The shell owns tabs, recent files and New, Open and Save.
  A PDF made from the open one (from images, from HTML) opens in a new tab through the
  shell's `openNew`; it never replaces the open document. Insert (the Add files dialog,
  below) adds other files' pages to the open document as one undoable edit, through the
  same pipeline as every other page operation, so a password-protected document keeps
  its password.
- **Conversion in the browser** runs in a worker. It cannot read system fonts, so the
  converter skips line fitting and assumes the common Windows/macOS families. Word
  and PowerPoint automatically recognize image-only pages on a temporary copy, using
  the existing same-origin OCR. Recovered text replaces that page's images and artwork;
  see [Scanned PDF to Office](pdf-office-ocr.md) for image fallback and language rules.
  Excel keeps its existing scan behavior.
- **OCR:** tesseract with English bundled. Other languages are fetched on demand from
  our origin (tessdata `fast`, the 21 UI languages).
- **Languages:** the UI is translated from 4 languages to 21. The last requested
  language wins: a slower locale load that a later switch superseded (including a
  switch back to the current language) is discarded.
  Error dialogs never show an engine's or browser's English message: a failure the
  editor did not word for the user (a `UserFacingError`) reads a translated generic
  sentence, and the raw error goes to the console. Dates and file sizes are formatted
  in the UI language, not the browser's.
- **Browser parity:** editing an existing text object keeps its embedded font whenever
  that font contains the replacement glyphs. Redaction removes the underlying content;
  saving and reopening must confirm the removal through text extraction. Form creation,
  filling, flattening, sandboxed scripts, password protection, digital and visual
  signatures, CJK font loading, page layout and the remaining imported browser flows
  are exercised through the shell's file lifecycle. Scripted forms run only after the
  user enables scripts. A failed CJK font fetch preserves the original text.
  Downloaded font programs are hash-validated and persist across editor disposal and
  page reload through injected durable storage. Storage refusal may fall back to a
  network load; corrupted cached programs are discarded before retrying.
  HTML-to-PDF conversion completes in Chromium, Firefox and WebKit. Sanitization and
  a content security policy prohibit input scripts and external requests; the trusted
  renderer can finish loading its temporary frames. A kept stylesheet escapes every
  `<` it reads back from CSSOM, so an escaped `</style>` cannot end its element. Temporary frames are removed on
  completion or failure.
  A link annotation opens in a new browser tab only for an `http`, `https` or `mailto`
  address; any other scheme in the file is ignored.
  The PDF chrome maps Tailwind's white to the theme surface, so text on red and green
  status colours (error and success toasts, the danger button) uses `--pdf-on-accent`
  to stay light in the dark theme.
  Search hits, the active hit outline, text and redaction selections, measurement
  guides, page shadows and the no-colour checker use semantic tokens from
  `packages/ui/src/tokens.css` in light, explicit dark and system dark themes.
  Status palette classes map to semantic status tokens. Document colours, annotation
  previews and text editing masks keep the document's own colours.
  Filled auto-size form fields keep a valid default font and their text appearance
  when flattened. Annotation rectangles use PDFium's native left/top/right/bottom
  memory order while the document model exposes named coordinates.
- **Acceptance:**
  - `pdf opens, annotates, edits text and saves`
  - `pdf edits existing text in place and saves`
  - `pdf converts to docx, pptx and xlsx in the browser`
  - `redaction removes content`
  - `pdf selection replaces a word without substituting its font`
  - `loads an embedded font missing OS/2 with its original glyph metrics`
  - `pdf highlights, comments, draws and places visual signatures`
  - `pdf forms fill, export and flatten without losing their values`
  - `flattened auto-size text fields keep their filled value after save and reopen`
  - `switching a filled field to auto-size keeps its flattened text`
  - `moving and resizing an image stamp keeps its upright appearance`
  - `pdf form scripts run only after explicit enablement`
  - `pdf password protection survives save and rejects a wrong password`
  - `pdf digital signatures survive save and validate against a trusted certificate`
  - `pdf page layout operations survive save and reopen`
  - `PDF Insert adds other files' pages to a password-protected document and keeps its password`
  - `pdf CJK edits load self-hosted fonts and reuse their cache`
  - `pdf failed CJK font download keeps the original text`
  - `PDF font storage reuses validated programs across editor instances`
  - `PDF font storage rejects corrupt bytes and tolerates storage failures`
  - `pdf opens, paints pages, navigates and zooms`
  - `pdf Bates numbering and comparison expose saved and original differences`
  - `pdf calibrated measurements save annotations and labels`
  - `pdf batch exports sequential Bates files and a report`
  - `pdf HTML conversion paginates without executing scripts or requesting external resources`
  - `PDF HTML conversion keeps a stylesheet that unescapes to a closing tag inside its style element`
  - `PDF links open only http, https and mailto addresses`
  - `PDF operation failures show a translated message, never the engine text`
  - `PDF open failures show a translated message, never the engine text`
  - `PDF trust store refusals are translated, never engine text`
  - `PDF trust store moves certificates from the earlier storage key once` (the list lives
    under `gladoffice-pdf-trusted-certificates-v1`; a list saved by an earlier build under the
    editor's former key is read when the new key is empty, saved under the new key and removed)
  - `PDF built-in stamp names follow a live language switch` (the names in the Stamp
    menu are translated; the stamp text on the page stays English, because it is drawn in
    a standard PDF font that has only Latin letters)
  - `PDF dates in properties and comments follow the UI language`
  - `PDF made from the open document opens in a new tab instead of replacing it`
  - `pdf images convert to a new file, export and print`
  - `pdf OCR adds a searchable text layer using self-hosted assets`
  - `pdf tabs preserve edits and ask before discarding them`
  - `pdf recent files reopen after reload without native file handles`
  - `pdf language switches live without losing an edit`
  - `PDF UI follows language and theme live`
  - `PDF error and success toasts and the danger button keep light text in both themes`
  - `PDF find highlights follow semantic colours, the current hit and page zoom`
  - `PDF text and redaction selections use semantic colours while markup keeps its colour`
  - `PDF no-colour checker follows the theme and choosing a colour updates the swatch`
  - `PDF chrome defines its semantic colours for light, dark and system themes`
  - `the last requested language wins when an earlier locale loads more slowly`
  - `switching back to the current language cancels a pending locale load`

### PDF ribbon and adding pages (owner decisions, 2026-11-02)

**Tabs**, in this order: Home, Pages, Convert, Edit, Review, Forms, Protect. There is no
New tab (File › New and Home's card make a new PDF). Pages was "Page Layout" (id
`pages`, `tab-pages`). Edit is always shown, like the others: choosing it starts editing
text and images (as Home › Edit does); choosing a tool
outside it (Hand, Select, Highlight…) ends editing as before. Tabs that do not fit the
strip go, from the end, into a "…" button at the strip's end whose menu lists them; the
current tab always stays in the strip (it takes the last visible place). The "…" button is
never cut off: where the current tab and "…" alone are wider than the strip (German at
320 px, after the Save, Undo and Redo group took its room), the current tab's label is cut
with an ellipsis and keeps its full name as its accessible name (E2E
`e2e/web/pdf-mobile.spec.ts`: `PDF phone tabs and command groups remain reachable before
and after resize`). The model is `fitTabs` (`apps/pdf/src/app/components/ribbon/ribbon-layout.ts`).

**Panel.** The command panel has one fixed height and never scrolls vertically. Every
large button is 64 px wide; its label wraps to at most two lines and is cut with an
ellipsis after that, and its tooltip and accessible name carry the full label. When the
groups do not fit the panel's width, groups collapse from the last one back: a collapsed
group is one 64 px button with the group's icon and name that opens its commands in a
menu panel (`collapseGroups` in the same module). Only when every group is collapsed and
they still do not fit does the panel scroll sideways.

**Home** holds the most common actions:

| Group       | Commands                                                                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse      | Hand, Select, Zoom (one menu: Zoom in, Zoom out, Fit width, Fit page, Actual size, then the zoom steps), Search (was "Find": the search bar) |
| Pages       | Insert (the Add files dialog), Rotate (menu), Delete                                                                                         |
| Create      | Combine files (the Add files dialog making a new PDF)                                                                                        |
| Export      | Compress, To Word                                                                                                                            |
| Edit        | Edit (opens the Edit tab and starts editing, exactly as choosing that tab does)                                                              |
| Markup      | Highlight, Comment (a comment pinned to the page; was "Note"), Pen (freehand drawing)                                                        |
| Fill & sign | Fill (the first form field when the PDF has fields, else a text box to type on the page), Sign (the quick signature)                         |

The groups come in this order (owner decision, 2026-11-02); there is no separate Search
group. Type Text is not on Home (it is on the Edit tab). Facing pages and night
display move to the status bar, next to zoom; the status bar also has previous page,
the page number field and next page.

**Pages** groups: Add & remove (Insert, Delete, Extract, Replace), Adjust (Rotate, Crop,
Split, Reverse), Layout (Page size, N-up, Split into grid), Decorate (Header & footer,
Bates numbering, Page numbers, Watermark, Background), Navigation (Bookmarks, Links,
Attachments), Optimize (Compress, Batch). **Convert** keeps only PDF to other formats
(Word, Excel, PowerPoint, Images, Text), OCR and Extract (images, text); making a PDF
from other files is the Add files dialog.

**Extract images** (Convert › Extract) opens a dialog like Extract text: the pages (All
(N), Current page, Selected when pages are selected, Range), then Skip tiny images (on
by default: images under 64 px on both sides, such as icons and decorations), Keep only
one of identical images (on by default: the same content, by hash, is saved once) and the
format (Keep original, the default: JPEGs as they are, other images as PNG; or Convert
all to PNG). The result is as before: one image is saved as itself, several as a ZIP.
The filtering is in the engine (`extractImages(doc, pages, onProgress, options)`).

**Select picks images too** (owner decision, 2026-11-02). With the Select tool and not
editing, a click on an image where there is no text chooses that image and outlines its
bounds (the engine's `imagePlacements`, topmost image first); it is never moved or
changed (that stays in Edit). Its context menu has Copy image (PNG on the clipboard) and
Save image as… (its own format); Ctrl/⌘+C copies it as PNG. A press on the menu belongs
to the menu, never to the page under it: an item over empty paper does not clear the choice
before it runs (the cause of a Save image as… that did nothing, 2026-11-02). Save image as…
goes through the shell's export, so a picker that needs a fresh click after a slow
extraction gets the shell's "file is ready" prompt; a save that fails for any reason other
than the user closing the picker shows an error toast, never nothing (Extract images too).
Escape, a click elsewhere or any edit of the document clears it. Select's tooltip says "Select text and pictures to
copy".

**Scanned PDFs.** When none of the first pages (up to five) has text and at least one
has a picture, a bar above the pages says the PDF looks scanned and offers Recognize
text (the OCR dialog). Its close button hides it for that document until it is opened
again.

**Add files dialog** (`apps/pdf/src/app/add-files/`): one dialog for every way pages
come in. It takes any number of files of these kinds, mixed: PDF; pictures (PNG, JPEG,
GIF, BMP, WebP); Word (`docx`, `docm`, `doc`, `odt`, `rtf`); Excel (`xlsx`, `xlsm`,
`xls`, `ods`, `csv`); PowerPoint (`pptx`, `pptm`, `ppsx`, `ppt`, `odp`); HTML (`html`,
`htm`); Markdown (`md`, `markdown`); and blank pages (a count and a size: the current
page's size when inserting, A4 or Letter). Other files are listed as skipped, by name.

- Each entry shows a thumbnail (a PDF's first page, the picture itself, or the kind's
  icon), its name, kind and page count (unknown for files that are converted first),
  and a page range for anything that can have several pages ("1-3, 5"; empty is every
  page; a range outside a known page count is an error on that row). Entries reorder by
  dragging or with Alt+↑/↓ on the focused row, and each has Remove.
- Options show only for kinds in the list: pictures choose the page size (fit the
  picture, A4 or Letter) and a margin (mm, on A4/Letter); HTML and Markdown choose the
  paper (A4 or Letter).
- Empty, it shows the supported kinds with their icons and a drop zone. Files dragged
  anywhere onto the dialog are added.
- **Create** mode (Home › Create › Combine files) builds a new PDF from the list and
  opens it in a new tab through the shell's `openNew`; it never replaces the open
  document. The open document is the list's first entry, which can be removed.
- **Insert** mode (Pages › Insert, Home › Pages › Insert) adds the pages to the open
  document as one undoable edit, at the start, the end, or before or after page N
  (after the current page by default).
- A "+" between page thumbnails opens Insert mode at that place; files dropped between
  thumbnails are inserted there at once with the default options. Files dropped on
  Home's PDF card open a new PDF tab made from them (`EditorContext.sources`).
- Conversion happens first, behind a busy bar with Cancel and "Converting name (2 of
  5)"; the document changes only once everything converted. A file that fails stops
  the whole action and says which file and why; nothing is added. PDFs use their pages;
  pictures go through `imagesToPdf`; HTML through the HTML converter; Markdown is made
  HTML (`marked`) and then converted the same way; Word, Excel and PowerPoint go to the
  shell's `EditorContext.convertToPdf`, which opens the file in its own editor, out of
  sight, in a frame inside the asking editor's frame, and returns that editor's PDF
  export (the same export as File › Export PDF). Each converter loads on first use, so
  the PDF editor's first download does not grow.
- The dialog's list model (`add-files/model.ts`) holds the entries, their order,
  ranges, blank pages, the options and the insert position, without the DOM.

**Shell drops.** The shell's full-window drop overlay lets a drag through to an
element marked `data-file-drop` (in the shell page or the active editor's frame) and
does not open those files; the island runtime does not forward a drop that such an
element took.

- **Acceptance:**
  - `PDF add-files model mixes kinds, skips unsupported files and keeps the order` (unit)
  - `PDF add-files model reorders, removes and validates page ranges` (unit)
  - `PDF add-files model adds blank pages with their size` (unit)
  - `PDF add-files model resolves insert positions` (unit)
  - `PDF add-files build keeps the list order, ranges and blank pages in a new PDF` (unit)
  - `PDF add-files build names the file that fails and sends Office files to the shell` (unit)
  - `PDF Add files dialog inserts blank pages and chosen file pages with undo` (unit)
  - `PDF ribbon layout keeps the current tab and moves the rest into the overflow menu` (unit)
  - `PDF ribbon layout collapses groups from the end until they fit` (unit)
  - `PDF ribbon tabs are Home, Pages, Convert, Edit, Review, Forms and Protect` (unit)
  - `PDF Home groups are Browse with Search, Pages, Create, Export, Edit, Markup and Fill & sign` (unit)
  - `PDF Pages tab groups add, adjust and lay out pages` (unit)
  - `PDF Convert tab keeps only PDF to other formats, OCR and Extract` (unit)
  - `PDF creates a two-page PDF from two pictures in a new tab` (E2E)
  - `PDF inserts a Word document's pages after page 1` (E2E)
  - `PDF ribbon has no vertical scrollbar at 1280, 1024 and 768 px` (E2E)
  - `PDF tabs that do not fit go into the overflow menu at 390 px` (E2E)
  - `PDF Edit tab is shown on open` (E2E)
  - `PDF Home Edit button opens the Edit tab and starts editing` (E2E)
  - `PDF extract images skips tiny images, keeps one of identical images and converts to PNG` (unit)
  - `PDF extract images reads only the chosen pages and objects` (unit)
  - `PDF image hit-test picks the topmost image under the point` (unit)
  - `PDF extracts images from the current page only` (E2E)
  - `PDF Select chooses an image and saves it with Save image as` (E2E)
  - `PDF Save image as saves a picture whose menu item lies over empty paper` (E2E)
  - `PDF action menu keeps its presses from the page under it` (unit)
  - `PDF Save image as shows an error toast when the save fails` (unit)
  - `PDF scanned document offers OCR in a bar that can be closed` (unit)
  - `PDF with text or without pictures shows no scanned bar` (unit)
  - `shell converts an Office file to PDF in a hidden editor` (apps/web unit)
  - `shell drop overlay lets a drop reach a file drop zone` (apps/web unit)

### PDF status bar zoom group (owner request, 2026-11-09)

The PDF status bar's zoom controls are the artboard editors' zoom group (Status bar zoom
group, below), from the same shared component (`@gladoffice/ui/svelte/ZoomGroup.svelte`).
After the facing-pages and night display buttons the bar reads **Zoom out**, **the zoom
slider**, **Zoom in**, **the zoom percentage**, **Fit width** and
**Fit width & height**; there is no Present button and no zoom drop-down any more (the
Home › Zoom menu keeps its steps).

- **Zoom out / Zoom in**, and the slider's arrow keys, step through the PDF zoom steps
  (`ZOOM_STEPS`, 25 % to 800 %), as before.
- **The slider** runs from the PDF minimum (10 %) at the left end to 100 % at the centre
  tick and on to the PDF maximum (800 %) at the right end; Home and End go to 10 % and
  800 %. Everything else (snap to 100 %, `role="slider"`, the editable percentage clamped to
  10–800 %; no separate Reset to 100 % button) is as in the artboard editors.
- **Fit width** and **Fit width & height** set the zoom mode `fit-width` and `fit-page`;
  the button of the mode in force shows pressed (`aria-pressed`) and stays pressed while
  the window resizes; any other zoom (a step, the slider, a typed percent, 100 %) makes the
  mode custom and releases both.
- Tooltips are the PDF editor's ScreenTips (`data-tip`), with the shortcut in
  `data-tip-kbd` for the fits. Below `sm` the slider is hidden, as in the
  artboard editors; below 420 px Fit width is hidden too, so the bar
  still fits a 320 px window with page navigation, facing pages and night display (their
  shortcuts keep working).
- **Shortcuts** are the artboard editors' (owner decision, 2026-11-09): Ctrl/⌘+0 fit width
  & height (it already was), Ctrl/⌘+Alt+0 fit width, Ctrl/⌘+Alt+1 100 %; the Alt ones match
  `e.code` (`Digit0`, `Digit1`). The PDF editor's former Ctrl/⌘+1 (actual size) is
  dropped, so 100 % has one shortcut in every editor and Ctrl/⌘+1 is left to the browser
  (its first tab), as in the artboard editors. Ctrl/⌘+0 with Alt no longer fits the page.
- **Facing pages** (owner decision, 2026-11-09) is disabled in a one-page PDF, its
  tooltip saying "Facing pages needs two pages or more".

- **Acceptance** (`apps/pdf/tests/app/pdf-status-zoom.test.ts`, unit):
  - `PDF status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height`
  - `PDF zoom slider runs from 10 % to 800 % with 100 % at the centre`
  - `PDF zoom out and zoom in step through the zoom steps`
  - `PDF zoom percentage is edited in place and clamped to 800 %`
  - `PDF fit buttons set the zoom mode and show pressed while it holds`
  - `PDF fit tooltips show their shortcuts`
  - `PDF facing pages is disabled for a one-page PDF with a tooltip`
  - (`apps/pdf/tests/app/pdf-keyboard-routing.test.ts`) `PDF Ctrl+0 fits width and height,
Ctrl+Alt+0 fits the width and Ctrl+Alt+1 zooms to 100 %, by key code`
  - E2E (`e2e/web/pdf-reading.spec.ts`, `pdf-open.spec.ts`, `pdf-mobile.spec.ts`) use the
    percentage instead of the old drop-down.

### Docs and Sheets status bar icons and zoom group (owner request, 2026-11-09)

- **View icons.** The view switchers left of the zoom group are drawn like the artboard
  editors' status bar icons, the same in both editors: lucide icons at 14 px (stroke 2) in
  28 × 28 px buttons with a rounded hover background, 2 px apart; the view in force shows
  pressed (the accent on its soft background). The bar is 32 px tall on a wide window.
  Docs: Print Layout (FileText), Web Layout (Globe), Outline (ListTree), Read Mode
  (BookOpen). Sheets: Normal (Grid3x3), Page Break Preview (PanelTopBottomDashed). What
  each does, its name, tooltip and pressed or checked state stay as they were.
- **Zoom group.** Both editors use the shared `@gladoffice/ui/svelte/ZoomGroup.svelte` (Status
  bar zoom group, below) in place of their −, range input, + and percentage button, with
  their own limits and steps: Docs 10–500 %, ten points per Zoom out / Zoom in; Sheets
  10–400 %, ten points per step. The slider puts 100 % at its centre tick; the percentage is
  edited in place (clamped); the Zoom dialog stays on the View tab (Sheets: the last
  choice of View › Zoom, "Custom…", after the presets; test `the View tab Zoom menu ends
with Custom… which opens the Zoom dialog`). Docs reads Zoom out,
  slider, Zoom in, percentage, **Fit width** (fit the page width, as View › Page Width) and
  **Fit width & height** (one whole page, as View › One Page). Sheets reads Zoom out, slider,
  Zoom in and the percentage only, with no fit buttons (owner decision): the fits are
  optional props of the component and a group without them shows none.
  Below 640 px the slider is hidden in both, as in the artboard and PDF editors, so Docs'
  phone row (views, Zoom out, Zoom in, percentage, both fits) fits a 320 px window.
- **Shortcuts.** Sheets: Ctrl/⌘+Alt+1 zooms to 100 % (by key code `Digit1`), not while
  editing a cell or typing in a field; Ctrl/⌘+0 stays Excel's Hide Columns. Docs keeps its
  shortcuts for now, as each of the shared ones is taken (reported to the owner,
  2026-11-09): Ctrl/⌘+0 is Zoom to 100 %, Ctrl/⌘+Alt+0 the Normal style and Ctrl/⌘+Alt+1
  Heading 1 (Word's), so Docs' fit tooltips show no shortcut.
- **Status bar checklist (Sheets).** The statistics checklist (Average, Count, Numerical
  Count, Min, Max, Sum) opens only from a right-click, the context-menu key or Shift+F10
  on the status bar itself (ours, or Univer's statistics strip right of the sheet tabs),
  never from a cell or anything else in the grid (Univer's grid area is a
  `section[data-range-selector]` too, so the footer is the one with no canvas). It closes
  on a press outside it (pointer, captured before the grid can cancel it), Escape or any
  other context menu; Escape gives focus back where it was. Its choices still set the
  aggregates shown and their stored setting.
- **Acceptance:**
  - (`apps/docs/tests/svelte-status-bar.test.ts`) `Docs status bar view icons are lucide icons in 28 px buttons with the pressed view`,
    `Docs status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height`,
    `Docs status bar zoom steps ten points and the percentage is edited in place within 10–500 %`,
    `Docs status bar fit buttons fit the page width and the whole page`
  - (`apps/sheets/tests/chrome-a11y.test.ts`) `Sheets status bar view icons are lucide icons in 28 px buttons with the checked view`,
    `Sheets status bar zoom group reads zoom out, slider, zoom in, percentage and no fits`,
    `the zoom slider is named and reads its value as a percentage in the app language`,
    `the status bar checklist opens only from the status bar and closes on an outside click`
  - (`apps/sheets/tests/global-shortcuts.test.ts`) `Ctrl+Alt+1 zooms to 100 %, matched by key code`
  - (`apps/sheets/tests/sheet-context-menu.test.ts`) `a cell right-click never opens the status bar checklist`

## Design (`.glad`)

- **Source:** the owner's design editor, as `packages/artboard`. Its home, gallery and
  document manager are folded into the GladOffice shell.
- **No name field** (owner decision, 2026-11-10). The top bar of Design, Website & App
  and Slides (`packages/artboard/src/components/toolbar/TopBar.svelte`) has no document
  name: the document's name is its tab's, renamed there (docs/spec/shell.md, Header ›
  Tabs › Names). The shell hands the name's stem to the editor (`EditorHandle.rename`),
  which sets the document's `name` without an undo step or an unsaved change; a website's
  exported `<title>` and the export file names keep using it. A separate site title is a
  later decision. Acceptance: `the artboard top bar has no name field`
  (`e2e/web/tab-names.spec.ts`), `rename names the document without an undo step`
  (`packages/artboard/src/mount.test.ts`).
- **Bulk create** (owner decision, 2026-11-09): offered in Design and Slides, never in
  Website & App. It is always in the File menu and the command palette; the page toolbar
  shows its button only while the page has `{{fields}}`, at the inline end (right in LTR,
  left in RTL), after any Make page responsive control; on phones the bar scrolls
  horizontally to reveal it (`the page toolbar shows Bulk create only on a design or deck
page with fields`). Acceptance (Chromium, `e2e/web/bulk-create-alignment.spec.ts`):
  `Design Bulk create is in the File menu and on the toolbar once the page has fields`,
  `Slides Bulk create is in the File menu and on the toolbar once the page has fields`,
  `Website has no Bulk create`.
- **Storage:** documents are files (`.glad`), with recovery like every other editor.
  The imported editor's own IndexedDB "My designs" store is removed.
  - A save marks the document saved when the shell confirms the write (`saved(file)`),
    and only if it did not change since it was captured (a `.pptx` is written in a
    worker); a cancelled or failed save leaves it unsaved. An edit made meanwhile stays
    unsaved and is reported to the shell again, so the tab stays unsaved. Edits stamp
    `updatedAt` (each its own stamp); display-only changes (a measured text height) do
    not, and are not edits. A recovery capture (`save({ background: true })`) never
    marks it saved. Saving does not stamp the document, so an unchanged document
    serializes to the same bytes. A PowerPoint tab's title keeps its own file's
    extension (`.pptx`, `.pptm`, `.ppsx`). Acceptance: `an edit made while a pptx save is
written stays unsaved and reaches the host`, `a background (recovery) capture leaves
the design unsaved`, `a save the host never confirms leaves the design unsaved`, `a
display-only change during a save does not keep the design unsaved`, `an unchanged
design serializes the same bytes every time`, `a PowerPoint tab and Save As keep the
extension of its own file`.
  - `.glad` is the one file format of every artboard document: a design, a deck, a
    website or an app. It is a JSON snapshot of the document model
    (`packages/artboard/src/export/gladoffice-file.ts`), media type
    `application/vnd.gladoffice+json`. The document's `kind` decides the editor it opens in:
    a deck opens in Slides, every other kind in Design (Website & App is Design on a website
    or app canvas).
  - The format began as the imported editor's `.oab`; it was renamed before any release, so
    `.oab` files are not read.
  - A file is untrusted: what reaches markup is checked when it is read. Rotation,
    opacity and stroke widths are finite numbers (a bad one takes its default), and a
    picture's `src` is the file's own data (`data:image/…`), a `blob:` URL, a same-origin
    path or empty, never another site (anything else becomes an empty frame); a source
    with a control character (a tab or newline the URL parser drops) is not a path. Font
    weights are integers from 1 to 1000 (else 400), font families plain names (letters,
    digits, spaces, dots and hyphens, else Inter), picture filters finite numbers (else
    neutral). Every colour (page and master backgrounds, text, run colour and highlight,
    fills, outlines and gradient stops, shadows, borders, table text) is a plain colour
    (hex, `rgb()`/`rgba()` or a name) or a gradient of them; a required one takes its
    default (white page, transparent fill, black text), an optional one goes, so a
    `url(…)` never reaches a style. What the canvas writes into a style attribute is a
    known word or a finite number: text and table alignment and text transform, font
    size, line height and letter spacing, shadow offsets and blur, picture corners and
    crop; Set as Default Shape and ruler guides likewise, or they go. The SVG export writes weights and filters as numbers and the HTML export's
    `tokens.css` leaves out a family that is not a plain name, whatever the document holds.
  - Acceptance:
    - `a .glad deck opens in Slides and every other kind in Design`
    - `a .glad file reopens in the editor its kind names`
    - `a crafted stroke width in a .glad file cannot inject markup into a connector`
    - `a picture loads only from the file itself or our origin, never from another site`
    - `a picture path with a tab or a newline cannot load from another site`
    - `a crafted font weight in a .glad file cannot inject markup into the SVG export`
    - `crafted picture filters in a .glad file cannot inject markup into the SVG export`
    - `a crafted font family in a .glad file is not a family`
    - `the SVG export writes font weights and picture filters as numbers`
    - `a hostile font family cannot break out of tokens.css`
    - `every colour from a .glad file is a plain colour: a url() never reaches a style`
    - `crafted text metrics, alignment and picture corners in a .glad file cannot break out of a style`
- **Exports:** PNG, JPG, SVG, PDF and HTML; a design also PowerPoint and Word, a deck
  PowerPoint and handouts (Word); PNG or JPG of all pages is one ZIP
  ([conversions.md](conversions.md), 7. Slides and Design). A JPG (and every other export without
  transparency: thumbnails, PDF page pictures) shows the page's own background; only
  what the page leaves see-through is flattened onto white. Acceptance: `a JPG export
shows the page's own background colour` (E2E, `e2e/web/design.spec.ts`). An export
  that fails keeps the Export dialog open and says so in it ("Export failed: …" with
  the reason) until the next try or another format is picked. Acceptance: `a failed
export shows its error in the dialog` (`panels.test.ts`).
- **Export shows its progress at once** (owner rule, 2026-11-12; shell.md, Long actions
  give immediate, visible progress). Export marks its button busy ("Exporting…",
  `aria-busy`) and waits for that frame to paint (`nextPaint`,
  `@gladoffice/platform/yield-to-main`) before any work (fonts, rasterizing, PDF, SVG, HTML,
  PowerPoint, Word). An export of several pages ("Exporting page n/total…") waits for a
  painted frame after each page's progress, so every step shows: in the dialog's PNG and JPG
  loop and in `exportPdf`, `exportDocx` and `exportHandouts` whenever they report progress.
  Copy this page as an image paints the busy Export button before the page is drawn, still
  inside the clipboard promise so Safari keeps the click's permission. Acceptance:
  `Export design paints Exporting… before the page is drawn`, `Export design paints each
page's progress before that page is drawn` (`panels.test.ts`), `each PDF page's progress
paints before the next page is drawn` (`pdf.test.ts`), `each handout slide's progress
paints before the next slide is drawn` (`handouts.test.ts`).
- **HTML export language.** Every page of the HTML export (deck, website, app screens and
  their overview, design pages) declares the language of the document's text, not the
  interface's: `<html lang>` is the language its text is written in, detected without a
  model (`documentLanguage` in `packages/templates/scripts/detect-lang.mjs`, the detection
  the template catalogue uses), else the interface language when the text is too short to
  tell; a detected language that the interface language narrows keeps the interface's
  region or script (Chinese text with the interface in Traditional Chinese is `zh-TW`).
  A right-to-left language (Arabic, Persian, Urdu, Hebrew …) adds `dir="rtl"`; the pages
  themselves stay laid out as on the canvas (`dir="ltr"` on each page, each paragraph's own
  direction). Designs carry no language field: one copied from a template would go stale
  as the text is rewritten, translated or replaced keeping content, so the text decides.
  Acceptance: `the HTML export declares the language of a Chinese, an Arabic and an
English design`, `the HTML export falls back to the interface language when the text
cannot tell` (`html.test.ts`), `a deck exported as HTML declares its text's language`
  (E2E, `e2e/web/html-media-export.spec.ts`).
- **HTML export formats** (owner, 2026-11-02). Every artboard kind (website, app,
  design and slides) exports either **Website folder (.zip)** or **Single HTML file**.
  The folder contains `index.html`, the other pages, shared `css/site.css`, per-page
  CSS, `js/site.js`, `tokens.css`, and the used `fonts/` and `assets/` files. Relative
  references work after extraction; fonts keep their licences. An SVG picture stays its
  data URL in its `<img>` (where it runs no script) and is never a file of the folder: as
  `assets/n.svg`, opened by its address, it would run its own script in the site's
  origin. The README.md writes the document's names and text with `<`, `>` and `&` as
  entities, so a code host that shows it as Markdown shows them as text. The single file
  carries all styles, scripts, fonts, pictures, clips and slide sounds inline, including
  large files. It reuses Present's inlining, while keeping live embeds as exports do.
  Multiple website, app or design pages become sections of one HTML document, with
  links to pages and elements rewritten to in-page links. Each section keeps its own
  layout, colours and motion; external links retain their existing behaviour. A combined
  app keeps viewport coverage when any screen reaches under the device's bars.
  The export dialog has a two-way choice directly under its HTML tile, remembered
  across openings and sessions. Until the user chooses, websites/apps default to the
  folder and designs/slides to the single file. No additional controls are introduced.
  Acceptance:
  - `HTML website folders carry shared CSS and JavaScript plus page styles and assets`
  - `single HTML exports inline fonts, pictures, large clips and slide sounds`
  - `single HTML exports join pages with in-page links and independent page runtimes`
  - `single HTML exports keep embeds live while Present keeps placeholders`
  - `each page in a single HTML export plays its own motion and follows in-page links`
  - `single HTML app links play their destination screen's arrival`
  - `the HTML format choice uses kind defaults and exports the remembered choice: site`
  - `the HTML format choice uses kind defaults and exports the remembered choice: app`
  - `the HTML format choice uses kind defaults and exports the remembered choice: design`
  - `the HTML format choice uses kind defaults and exports the remembered choice: deck`
    (`packages/artboard/src/export/html/formats.test.ts`,
    `packages/artboard/src/export/html/runtime.test.ts` and
    `packages/artboard/src/components/panels/panels.test.ts`).
- **Templates:** 11,688 templates in 31 categories (2026-11-12; the current count is
  `packages/templates/src/counts.json`), searchable from Home and inside the
  editor. Inside the editor, "Replace the whole design" never moves a document between
  editors: a deck stays a deck (Slides) and a design, website or app stays in Design.
  Acceptance: `replacing the whole design keeps a deck in Slides and a design out of
it`. A template applied to a document with content keeps the content when the
  template is of the document's kind: a presentation template on a deck, a design
  template on a design, a website template on a website, an app template on an app
  ([template-semantics.md](template-semantics.md), Keeping content). The choices that
  bring the template's own text in come with the template's Language list, as its
  preview has (template-semantics.md, The template's language). Its Templates panel
  then offers a "Preview: Template | My content" switch that draws those tiles with the
  current page's own content; tiles show the template as it is until the user switches
  (template-semantics.md, Preview).
  - The editor's Templates panel offers each editor its own kinds of template, in
    every language (no language filter or ranking):
    - Slides: presentations. A size filter shows only when they come in more than one
      size (today 1920 × 1080, 1600 × 900 and 1280 × 720).
    - Website & App: websites and mobile-app screens, switched by a two-way control that
      starts on the open document's kind. No size filter: each kind has one size.
    - Design: every other category except the video ones, with a category menu and a
      size menu (the open design's shape, all sizes, or one of the sizes ten or more
      templates share).
    - Video: only `video`, `mobile-video` and `social-story` (video.md, 1).
    - Category controls follow catalogue counts, largest first, with their previous
      order breaking ties (shell.md, Home, Category order). Website & App keeps the
      open document's kind selected regardless of its position in the control.
    - Acceptance: `each editor offers its own kinds of template`
      (`panelTemplates.test.ts`), `the Slides Templates panel has no category, language
or single-size filter` (`e2e/web/slides-layouts.spec.ts`).
  - Search works in every UI language whatever the UI language is set to: a query word
    maps to the English tags through a concept lexicon (`packages/templates/lexicon`).
    The lexicon covers every tag at least two templates share, so a template's subject
    (porcelain, salt marsh, a city, a festival) is found from any of the 21 UI
    languages, not only its category or style. Every style of the style vocabulary is a
    concept too, and so is every look (template-semantics.md, Styles and looks).
    `scripts/build-lexicon.mjs` fails when a language covers less than 95 % of the
    concepts, of the styles or of the looks. The lexicon comes one
    language at a time (`searchCatalog`): the UI language's, those of the query's writing
    systems, English's (style and look terms beyond their names, template-semantics.md) for
    a query with a Latin letter, and every Latin-script language once a Latin word matches
    nothing, so a word typed in another language than the UI's is still found. Acceptance: `loads
the shards of the query's writing system`, `a Latin word that matches nothing loads
the Latin-script shards` (`packages/artboard/src/gallery/catalogSearch.test.ts`).
  - A search reads the search data of the categories in its scope only, one file per
    category (`search/<category>.json`), and each file has its own budget (quality.md,
    Budgets: per category, no ceiling over all of them). A search in Template library
    reads every category's file, in parallel, and ranks them as one catalogue, so its
    results are those of one index over every template.
  - The catalogue derives search words from each template's pictures, by the kind the
    asset manifest records: "illustrated" only for illustrations, "photo" only for
    photographs, "with images" for any artwork, and "photo frames" for empty frames
    the user fills. A photograph never makes a template "illustrated".
  - A query matches every word it names, function words aside. When no template does,
    results missing any one word are shown: the results missing each word take turns,
    starting with those that keep a category the query names, so "flyer for a bakery"
    lists flyers and bakery templates alternately, a flyer first. A word naming a style
    that the searched templates have, in any language, is never the missing word: results
    in another style would look like matches, so the Chinese for "blue watercolor wedding invitation" (no watercolor
    wedding invitation exists) lists watercolor templates only. When nothing keeps the
    style words and all but one other word, the style words alone are searched. A style
    no searched template has, and a profession or literary style (`prof-*`, `lit-*`:
    "Weddings", "Cafe", "Bakery", "Haiku"), is no condition: its words stay subject words.
  - Acceptance: `a template's subject is found from every UI language`,
    `keeps the named category when no template matches every word`,
    `the results missing one word never miss a style word`,
    `keep the style and drop the category when nothing in it has the style`,
    `keep only the style words when nothing else matches with them`,
    `a profession style names a subject, never a condition`
    (`packages/artboard/src/search/templateSearch.test.ts`), `keep the style word`
    (`packages/templates/src/search.multilingual.test.ts`),
    `a photograph never makes a template illustrated` (`packages/templates/src/facets.test.ts`)
  - The search index is built in the browser when a search first needs it, in chunks
    that keep typing responsive (`lazyTemplateSearch`, `prepare`). Its radix tree
    compares a word's first character with each child of a node in turn, so a node with
    thousands of children makes indexing slow: the catalogue's CJK unigrams and bigrams
    once gave the root 5,051 children, and indexing all 5,754 templates took 15 s in
    JavaScriptCore (Bun; about 26 s to the first results in WebKit) and 4.5 s in V8
    (2026-10-20). These rules keep the first search fast, and every result the same as
    one full index would give:
    - The index stores each CJK character as four characters of a 32-character
      alphabet (U+0080–U+009F, which `tokenize` never leaves in a word): no node has
      more than 32 CJK children, and a CJK word's coded length is four times its
      length, so prefix weights stay those of the uncoded word.
    - A query without CJK is answered by an index without the CJK words, half of the
      catalogue's. They still count in its field lengths, so every other word scores as
      in the full index, and a word without CJK can match no coded CJK word, by prefix
      or with a typo. The first query with CJK adds the CJK words to that index, in
      slices too, never indexing the other words again; the index then answers every
      query.
    - The index is built the way MiniSearch builds it, into the same structure, at a
      fraction of the cost (`quickIndex`). MiniSearch adds each occurrence of a word on
      its own, a walk down the radix tree and three map updates, 3.2 million times for
      the catalogue, and counts each field's words in a set of its own. Instead each
      word looks up a plain list of its occurrences once per occurrence (a word met again
      in the same field adds to its last entry, which also counts the field's different
      words), the CJK characters are counted by their codes without making a string of
      each, and the words go into the tree once all documents are in, in the order they
      first occurred, which gives the tree the same shape. A word's per-field document
      map is built from its list when a search first looks it up, with its fields and
      documents in MiniSearch's order: a search reads a few words, never most of the 2.9
      million (word, field, document) entries. With the multilingual data loaded, CJK
      words (one or two characters) are only ever looked up whole, so they stay in a
      hash map keyed by their character codes beside the tree; a prefix lookup
      (`unknownWords`) finds the word and the bigrams it starts. Without that data a CJK
      word is a prefix whose matches score in the tree's order, so the words go into the
      tree. Indexing runs in slices of 12 ms, each in a new task (a message, not a timer,
      which browsers hold back 4 ms when nested).
    - Measured 2026-11-10 on the whole catalogue (11,688 templates; about 3.2 million
      index words, 1.35 million of them CJK) on an idle development machine (load
      average 1.0–1.4), against the code before both changes, every result list the
      same:
      - Chromium page, the data already fetched, all categories, time to the results:
        first Latin search ("resume", "invitación boda") 2.2 s → 0.75–0.79 s, first
        CJK search (Chinese "poster" and "wedding invitation", Japanese "poster") 3.3–3.4 s → 1.0–1.1 s, a CJK search after a
        Latin one 3.2–3.4 s → 0.28–0.30 s.
      - Node CPU time, a fresh process, all categories with their lexicon shards: first
        search for "resume" 2.63 s → 1.13 s, "invitación boda" 2.67 s → 1.15 s, Chinese "poster"
        4.14 s → 1.57 s, Chinese "wedding invitation" 4.14 s → 1.69 s, Japanese "poster" 4.16 s → 1.69 s (data parsing
        and module loading included).
      - Node CPU time of the index alone, best of six in one process: Latin 2.21 s →
        0.72 s, the CJK words added afterwards 3.51 s (a second full index) → 0.28 s.
        Under the E2E load of the same day (load average 50–60) the browser had taken 37 s
        for a first Chinese search and 5.8 s for a Latin one. Budget: a first search answers
        within about 1 s of CPU time on an idle machine in any script, and the first CJK
        search costs at most about 1.5 times the first Latin one.
    - Rejected (2026-11-10): an index built in advance and shipped with the search data
      (each category's words with their per-document counts) is 5,793 KiB Brotli over
      all categories against the 3,730 KiB of today's search files, Presentation's alone
      1,424 KiB, over its 1,024 KiB ceiling, and turning it into the index's maps still
      cost 2.3–2.7 s, the maps being most of the cost; indexing each template's words
      once instead of each occurrence leaves 2.9 of 3.3 million entries; a Web Worker
      would only move the same work, and building it before the search would fetch the
      search data on opening the gallery, which Template library forbids (quality.md).
    - The lexicon shards a search needs (UI language, query's writing systems) are
      fetched while the catalogue's search data loads and its index builds.
  - With these, the index for a query without CJK takes 1.3 s in Bun and the full one
    1.7 s. On the development machine (2026-10-20), the first results of a French
    reader's search for "Atlas" in Template library, typed once the gallery has drawn its
    cards, show after 1.9–2.0 s in WebKit, 2.1–2.5 s in Firefox and 1.4–1.5 s in
    Chromium (before: 29–32 s, 13–15 s and 4.4–4.8 s). Typed at once, while the gallery
    still draws its first cards, they take about 1.5–2 s longer in WebKit. A test run
    is too noisy for a time limit; the structural tests below stand in for one, and the
    E2E search (`e2e/web/template-translations.spec.ts`) keeps its time limits.
    Acceptance:
    `codes CJK words in 32 characters, one to one`, `answers every query like the full
index`, `indexes no CJK word for a query without CJK`, `a query with CJK after one
without adds only the CJK words`
    (`packages/artboard/src/search/templateSearch.test.ts`), `no node of the
catalogue's search index has more than 1,000 children`, `the index without CJK words
answers every other query like the full index`, `a first search in any script answers
like the full index` (prefixes and typos included)
    (`packages/templates/src/search.multilingual.test.ts`), `fetches the lexicon shards
while the index builds` (`packages/artboard/src/gallery/catalogSearch.test.ts`).
  - A finished index looks each query word up once (`memoizeTerms`) and remembers its
    documents and scores, the most recently used first, up to 200,000 documents over
    all its words (12 bytes each). Finding a word's typos walks the radix tree of every
    word in every language, and scoring a common word ("day", "de") reads thousands of
    documents; together they were nearly all of a search's time, and the same words come
    back: from each key typed, from the all-but-one-word retries, and from the lexicon's
    concepts (every language's name for an occasion stands for the same English words).
    The results are the same, in the same order. A word without CJK also looks for its
    typos among the words without CJK only: a coded CJK word shares no character with
    it, so it is at least the word's length away, more than a typo's edits. Over the
    test catalogue's 10,800 occasion-name searches (2026-11-01, a loaded machine) a
    search took 8.3 ms instead of 44 ms, with the same ranked list for every query.
    Acceptance: `looks a query word up once and answers the same`, `looks for typos
without walking the CJK words` (`packages/artboard/src/search/templateSearch.test.ts`).
- **Mounting** (`@gladoffice/artboard/mount`): `mountEditor(container, context)` takes the
  shared `EditorContext` plus `theme`, `request`, `templates` (the `templateLibrary` of
  `@gladoffice/templates`), and, when there is no `file`, either `template` (a template id)
  or `blank` (size, name, kind). One artboard editor is mounted at a time; mounting a
  second one disposes the first. Disposing closes its dialogs, views (sorter, outline,
  presenter view, the show) and modes (Find, pen, Format Painter, a shape to draw) and
  stops a screen recording under way, dropping what it recorded, so nothing carries over
  to the next document. Acceptance: `closing the editor leaves no view, mode or
recording behind for the next document`. Its CSS is scoped under `.gladoffice-artboard`.
- **Gallery** (`@gladoffice/artboard/gallery`): `TemplateStrip` and `TemplateGallery`
  take the template library and an `onOpen` callback; the shell decides how a template
  opens. `TemplateStrip` is one scrolling row of equal-height cards whose scroll arrows
  show only when there is more to see that way, also after its cards change.
  Acceptance: `the scroll arrows follow the cards, not only the row’s size`.
- **Fonts:** the picker lists device fonts and GladOffice fonts ([fonts.md](fonts.md)).
  Templates use only GladOffice fonts, self-hosted in `packages/fonts` (written by
  `packages/templates/tools/fonts/fetch.mjs`). Static CJK families ship one whole file per weight, limited to their
  most used regular and bold weight; other weights render with the nearest one. Emoji
  use the system font. HTML exports carry their font files; SVG exports embed them;
  both carry a granted device font whose license allows it, and the export notice
  names the fonts they cannot carry ([fonts.md](fonts.md), Exports).
- **AI (with a key):**
  - "Describe a design" creates a document that follows the template JSON schema, and
    it is validated before it opens.
  - "Restyle" and "Fill content" are agent operations on the open design.
- **Acceptance:**
  - `a template opens as a design and saves as .glad`
  - `a design exports as PNG and JPG at its size, and copies as an image` (E2E)
  - `sizes every PDF page to that page's own height, at 144 px to the inch`
  - `fonts load only from our origin`
  - `AI design generation produces a schema-valid document (mocked provider)`

### Rich text (phase 8a)

Text boxes carry per-run styling, so one word can be bold or another colour. It is the
text model of Design, Website & App and Slides (PPTX text runs map onto it).

- **Model** (`TextElement`, `.glad` schema 3):
  - The element keeps its base style (`fontFamily`, `fontSize`, `fontWeight`,
    `fontStretch`, `italic`, `underline`, `strike`, `color`, `letterSpacing`, `baseline`,
    `textTransform`) and its
    box-level properties (`align`, `lineHeight`, `listStyle`, `shadow`, `backgroundColor`,
    outline, `autoHeight`). Those stay where they are.
  - `paragraphs?: { runs: TextRun[] }[]` holds the styled text. A run is `{ text, ...overrides }`;
    an override is any of the base-style fields above and wins over the base for that
    run. One paragraph is one line of `text` (lists number paragraphs).
  - `text` stays: it is the plain text, always equal to the paragraphs' run texts joined
    with `\n`. Search, layer names, bulk fields, the template validator and the CLI read it.
  - **Canonical form** (written on every change and on save): adjacent runs with the same
    overrides merge, an override equal to the base is dropped, empty runs go (an empty
    paragraph keeps one empty run), and `paragraphs` is omitted when no run has an
    override. Plain text is therefore stored exactly as before.
- **Reading files:** runs arrived with schema 2; `.glad` files are schema 3 only
  (`serializeDoc` writes it, `parseGladOfficeFile` reads nothing else: Schema 3 below).
  Malformed run overrides are dropped. If the runs do not join to `text` (an outside tool
  rewrote `text`), the runs are discarded and `text` wins. Template runs set at most a
  font family, weight and width (a display face for the digits, a bolder word) and a
  contact link (`mailto:`/`tel:`, template-semantics.md, Contact details are links), and
  template paragraphs at most an alignment and a right-to-left direction (`rtl`, which also
  reaches PowerPoint exports); a translation replaces the whole text and drops its runs,
  except a link on words the translation carries unchanged;
  `docFromTemplate` makes a schema 3 document. The template validator accepts templates
  at schema 1 (plain) and 2 (with runs) and checks run fonts, colours, sizes and script
  coverage, and that the runs join to `text`.
- **Editing:**
  - Double-click edits in place, in a `contenteditable` box with one block per paragraph
    and one `span` per run. While editing, the DOM owns the text; every `input` is read
    back into runs by a small serializer (`<div>`/`<p>`/`<br>` end a paragraph, a run's
    style comes from its span) and stored without a new undo step.
  - The DOM is rewritten from the model only for a style command, never while an IME
    composition is open; the selection is restored by character offsets. Paste inserts
    plain text in the style at the caret.
  - With part of the text selected, the text toolbar (font, size, colour, bold, italic,
    underline, strikethrough, letter spacing, uppercase) and Ctrl/Cmd+B/I/U style only the selection,
    and the toolbar shows the selection's common style. Without a selection (or outside
    editing) they style the whole box and clear that property's run overrides.
    "Clear formatting" removes every run override.
  - Ctrl/⌘+K in the box opens the Link popover for the selected text, as the text's
    context menu shows.
  - Inside the box, Ctrl/⌘+Z, Ctrl/⌘+Y and Ctrl/⌘+Shift+Z (and the browser's own Edit ›
    Undo and Redo) step through the session in order: the typing since the last style
    command is one step, each style command another. The browser's text history is not
    used, as it knows only the typing. Each step restores the box's text, runs and selection.
  - An edit session, including its style commands, is one undo step once it ends.
- **Rendering and exports:** the canvas, thumbnails, PNG/JPG, PDF and HTML export use the
  one `PageRenderer`, which renders runs as spans with only their overrides. SVG export
  reads glyph positions from that renderer and writes one `tspan` per run segment with the
  run's attributes. Exports embed every face the runs use. Box effects (outline, highlight,
  shadow, lists, auto-height) apply to all runs; resizing and scaling a box scale run sizes
  too, and recolouring maps run colours.
- **Acceptance:**
  - `a text box without runs loads with the same text`
  - `per-run text styles survive save and export`
  - `runs normalise: equal neighbours merge, base-equal overrides drop, plain text has no paragraphs`
  - `runs that do not match the text are discarded`
  - `the editor DOM serializes to runs and back`
  - `styling a selection changes only its runs`
  - `uppercase on a selection changes only its runs`
  - `styling the whole box clears the property's run overrides`
  - `scaling a text box scales run font sizes`
  - `recolour maps run colours`
  - `svg export writes a tspan per run`
  - `html export renders run spans`
  - `fonts of every run are embedded`
  - `template runs set only fonts, weights and widths, paragraphs only alignment and direction`
  - `a text edit session with style commands is one undo step`
  - `undo inside a text box steps back through its typing and style commands in order`,
    `undo in a text box takes back typing and Ctrl+B in order` (`e2e/web/slides-text.spec.ts`)
  - `Ctrl+K in a text box opens the Link popover and Ctrl+P the Print dialog`
    (`e2e/web/slides-text.spec.ts`), `Ctrl+P opens the Print dialog from a text field too,
never the browser print`
  - `a link or highlight every run shares stays on the runs`

### Tables (Slides P1, schema 3)

A `table` element: a grid of cells with rich text, shared by Design, Website & App and the
Slides, and a real PowerPoint table on import and export.

- **Model** (`TableElement`): `columns` (widths, px) and `rows` (`{ height, cells }`),
  so the box is their sum. A cell has `text` and optional `paragraphs` (the rich-text
  model of text boxes: runs and paragraph properties), `fill`, `verticalAlign`,
  `colSpan`/`rowSpan` on the top-left cell of a merge and `merged: true` on the cells it
  covers, and `borders` per side (`{ color, width }`, width 0 for none). The table holds
  the base text style of its cells (the text-box style fields), `padding` (px) and a
  default `borderColor`/`borderWidth`.
- **Drawing:** each visible cell is a text box (`cellText`) inside its box: canvas,
  SVG, HTML, PNG and PDF exports draw tables through the same code as text.
- **Editing:**
  - Insert › Table adds a 3 × 3 table.
  - Click selects a cell; double-click, Enter or typing edits its text in place (the
    rich-text editor, so bold, italic and runs work); Tab and Shift+Tab move between
    cells.
  - The table toolbar: insert a row above or below, a column left or right; delete a
    row or column; merge cells (the selected cell with its right or lower neighbour) and
    split; cell fill; borders (all, none, colour, width); cell vertical alignment.
  - Resizing the table scales its columns and rows; dragging a column or row border
    resizes one.
  - Table style (gallery): No style, Light grid, Banded blue, Banded gray, Dark blue
    header, Orange header. A style sets the table border and a `look`
    (`{ style, header, banded }`): the header row's fill, white bold text, and band fills
    on alternate body rows, drawn under the cells' own fills. Switches: header row,
    banded rows, right to left (`rtl`: the first column is the rightmost). All borders and
    no borders stay in the toolbar.
  - Right-clicking a cell picks it and opens the same commands (rows, columns, merge,
    split, vertical alignment, clear cell fill) above the element menu.
- **PPTX:** a table imports as a table (no longer a group): column widths and row
  heights from the grid, cell text with runs, the resolved fills and borders (table
  style applied), merges and vertical alignment. Export writes a real table with "No
  Style, No Grid" and the cells' own fills and borders. A table style is saved as the cells'
  fills and text colours; right to left as `rtl="1"`, both ways. Cell bevels and
  vertical cell text are not editable yet (listed on import, kept on save).
- **Acceptance:** `a table draws its cells with their text, fills and borders`,
  `table rows and columns insert, delete, merge and split`, `editing a cell keeps its
runs`, `gladoffice keeps tables and drops malformed cells`, `pptx tables import and export as
tables`, `a table is inserted, edited, saved as pptx and reopened`, `table styles colour the header
and bands under the cells own fills`, `a styled right-to-left table saves its look as cell
fills`, `a cell set back to top vertical alignment loses its old one`, `a table inside a
group scales its columns and rows with its box`.

### Icons (stylepick step 2)

A library icon is a picture the editor draws (`ImageElement.generated`, `kind: 'icon'`):
the recipe stays editable and `src` is the SVG it renders to, so every renderer and
export treats it as a picture. Two libraries: Lucide (outlines) and Phosphor (six
weights, filled and duotone among them), for the stylepick icon item (stylepick.md §4.2,
§5.7).

- **Model** (`GeneratedIcon`): `name`, `markup` (the icon's inner SVG, the literal source
  of truth), `color`, `strokeWidth` (Lucide only), `library` (`lucide`, `phosphor`;
  absent = Lucide), `weight` (`thin`, `light`, `regular`, `bold`, `fill`, `duotone`;
  absent = regular), `accent` (the duotone layer's colour) and `viewBox` (absent =
  `0 0 24 24`; Phosphor's is `0 0 256 256`).
- **Paint follows the markup, not `library`.** Markup paints with `currentColor`. Lucide
  markup is strokes: the picture's root strokes them in `color` at `strokeWidth`, round
  caps and joins, no fill. Phosphor markup is filled paths wrapped in
  `<g fill="currentColor" stroke="none">`, so it carries its own paint; the duotone
  layer's elements (Phosphor's `opacity="0.2"` layer) carry `data-accent`. The picture
  writes `color` for `currentColor`, fills the `data-accent` elements with `accent`, or
  with `color` at opacity 0.2 when `accent` is absent, and uses `viewBox`. An icon whose
  markup could not be regenerated therefore still draws right.
- **Names** are the libraries' own file names in kebab case (`arrow-up-right`); the same
  words separated by spaces (`arrow up right`, what the inserter has always written) are
  the same name.
- **Geometry:** `iconMarkup(library, name, weight)` (`packages/artboard/src/icons/library.ts`)
  is the only way the editor gets an icon's geometry: `{ markup, viewBox }`, or null for
  an unknown icon. Lucide comes from `lucide` (its all-icons module, one lazy chunk);
  Phosphor from `@phosphor-icons/core` (MIT, pinned), one lazy chunk per weight. Neither
  is in the initial JavaScript.
- **Regenerating:** `regenerateIcons(doc, ids, load = iconMarkup)` returns a new document
  in which the icons with these ids (on pages, in groups, on masters and layouts) carry
  the markup and viewBox of their `library`, `name` and `weight`, and a fresh `src`; a
  Lucide icon with a `weight` takes its line weight from it (thin 1, light 1.5, regular
  2, bold 2.75 px; fill and duotone 2). The input is never changed; an icon the loader
  does not find keeps its markup. The editor runs it on stylepick's `reicon` list after
  `applyStyle`, in the same undo step.
- **Inserting** (Elements › Icons): under the search box, an icon set menu (Lucide,
  Phosphor) and, for Phosphor, a weight menu (Thin, Light, Regular, Bold, Filled,
  Duotone); only the chosen weight's chunk loads. Search and the featured icons work on
  the chosen set, drawn in the chosen weight; the choice stays while the editor is open.
  An inserted Phosphor icon carries `library`, `weight` and `viewBox`.
- **Toolbar** (a selected icon): its colour; Lucide: line weight; Phosphor: weight
  (regenerates the markup, one undo step) and, for duotone, the accent colour.
- **Recolouring** (document recolour, themes): `accent` follows as `color` does.
- **Files:** `.glad` keeps the fields. When a file is read, a `library` or `weight`
  outside its list, an `accent` that is not a plain colour and a `viewBox` that is not
  four numbers are dropped.
- **Exports:** the canvas, thumbnails, PNG, PDF, SVG and HTML draw `src`. PowerPoint
  gets the picture rasterised to PNG at 2× with the SVG itself as `asvg:svgBlip`
  (pptx-mapping.md, as every SVG picture), so a Phosphor icon and its duotone layer look
  as they do in the editor; import brings back a picture of the icon's SVG.
- **Acceptance:** `a phosphor icon draws filled in its colour with its viewBox`, `the
duotone layer takes the accent colour or the icon colour at 0.2`, `a lucide icon draws
as before`, `iconMarkup returns lucide and phosphor geometry for every weight`,
  `iconMarkup returns null for an unknown icon`, `icon names in words or kebab case are
the same icon`, `regenerateIcons rewrites the listed icons and leaves the input alone`,
  `regenerateIcons keeps an icon the loader does not find`, `a lucide icon takes its line
weight from its weight`, `gladoffice keeps icon fields and drops malformed ones`,
  `recolouring changes an icon's accent`, `the icon picker inserts a phosphor icon in
the chosen weight` (E2E), `a phosphor duotone icon exports to PowerPoint as a picture`
  (E2E).

### Charts (Slides P1, schema 3)

A `chart` element holds its data and options; it is drawn by the same chart layout as
the PowerPoint renderer, so a chart looks the same in the editor, in exports and after a
round trip through PowerPoint. Shared by Slides, Design and Website & App.

- **Model** (`ChartElement.chart`): `type` (column, bar, line, area, pie, doughnut,
  scatter, radar, combo: clustered columns and lines, each series on the primary or the
  secondary axis — a series' `plot` (column or line) and `secondary`, set in Edit Data;
  without them the last series is a line on the secondary axis), `grouping` for column
  and bar (clustered, stacked, percent), `threeD` for clustered columns and bars and for
  pies,
  `categories`, `series` (`{ name, values, color?, pointColors?, plot?, secondary? }`,
  `null` for a blank value; `.glad` keeps a combo series' `plot` and `secondary`), `title`, `legend` (none, bottom, top, right, left), `dataLabels`, `gridlines`,
  `axisTitles` (`{ category, value }`), `palette` (office, blue, warm, cool, mono) and the
  text `fontFamily` and `color`. Scatter series take the categories as x values.
- **Style fields** (stylepick step 2, set by the chart style item; stylepick.md §4.2):
  - `lineWidth`: px of the document, 0.5–24; the lines of line, scatter and radar series
    and a combo's lines. Absent: 3 px (1.5 pt), as before.
  - `marker`: `none`, `circle`, `square`, `diamond`; the points of line, scatter and
    radar series and of a combo's lines, the same shape for every series. Absent: circles,
    as before.
  - `barRadius`: 0–0.5, the corner radius as a fraction of a bar's thickness (a column's
    width, a bar's height); 0.5 rounds the ends fully. Columns, bars and a combo's
    columns; not 3-D.
  - `gridColor`: the major gridlines' colour, used only while `gridlines` is on. Absent:
    `#d9d9d9`.
  - `fontSize`: px of the document, 8–120: the chart's body text (axis labels, legend,
    data labels) at the chart's own size, before the canvas zoom; the title is drawn at
    1.2 times it. The chart's text never scales with its box. Absent: 20 px, PowerPoint's
    10 pt.
  - PowerPoint export: `lineWidth` → each such series' `c:spPr/a:ln@w` (px × 6350 EMU;
    absent: the editor's own 1.5 pt); `marker` → each such series' `c:marker` (`c:symbol`,
    and `c:size` 6 for a shape); `gridColor` → the major gridlines' `c:spPr/a:ln` solid
    fill; `fontSize` → the chart space's `c:txPr` default size (px × 50 hundredths of a
    point); `barRadius` is dropped. Import maps them back: the first such series' width
    (px = pt × 2; 3 px stays absent), its symbol (`none` when markers are off; other
    PowerPoint symbols are absent: circles), an explicit major gridline colour and the
    chart space's default text size.
  - `.glad` and the template validator keep them within their ranges and drop anything
    else.
  - Acceptance: `chart style fields draw line widths, markers, rounded bars, grid colour
and text size`, `chart style fields round-trip through PowerPoint`, `gladoffice keeps
chart style fields and drops malformed ones`, `the validator accepts chart style fields
within their ranges`.
- **Drawing:** `@gladoffice/pptx-artboard/chart` maps the data to the engine's `ChartModel`,
  lays it out with `pptx-render`'s `buildChartNode` and writes SVG. The artboard loads it
  on demand (the first chart on a page, or an export) and draws a placeholder until then.
  Every export (pictures, PDF, SVG, print) waits for it, so a chart never exports as its
  placeholder; a load that failed is tried again next time.
- **Editing:**
  - Insert › Chart picks a type and adds a chart with sample data.
  - The chart toolbar: Change chart type, Edit data, chart elements (title, axis titles,
    legend position, data labels, gridlines), colours (palette; a series' or a point's
    own colour in Edit data).
  - Chart styles: nine presets, previewed with the chart's own data; each sets the
    chart area's fill and text colour (`background`, `color`), gridlines, data labels and
    legend (`style` remembers which). PPTX: `c:spPr` and `c:txPr` of the chart space,
    both ways.
  - Edit data opens from the chart toolbar (a labelled button; icon only when the
    toolbar is narrow) or by double-clicking the chart, as in PowerPoint
    (`ui.chartData` names the chart whose dialog is open). Acceptance: `double-clicking
a chart opens Edit data` (`mount.test.ts`).
  - Edit data: a grid of categories by series; add and remove rows and columns, rename
    series and categories, type numbers (blank for none). Changes are one undo step.
    "Color single values" opens on when the chart has a point colour and then stays as
    the user sets it while the data is edited.
- **PPTX:** export writes a real chart part (`addChart`: data in the chart caches, so
  PowerPoint draws and restyles it; its Edit Data needs an embedded workbook, a later
  step). Import turns a chart into a chart element when the model covers it: one plot of
  a supported type, one value axis, single-level categories, no 3-D, no pie-of-pie, no
  chartex (funnel, sunburst, waterfall …). Anything else stays a picture and is
  listed as `chart` (not editable yet). An imported chart left unchanged is saved as it
  was, byte for byte; an edited one is rewritten from the model.
- **Acceptance:** `a chart element draws through the PowerPoint chart layout`, `a chart
renderer that failed to load is loaded again on the next use`,
  `chart data edits are one undo step`, `gladoffice keeps charts and drops malformed data`,
  `gladoffice keeps a combo chart's series layout`,
  `pptx charts import and export as charts`, `a chart is inserted, edited and saved as
pptx`, `"Color single values" stays on while the data is edited`, `a page exported before
its chart renderer loaded still has its chart`.

### Video and audio (Slides P1, schema 3)

A `media` element plays a video or an audio clip embedded in the document.

- **HTML export.** A clip is exported as the browser's own `<video>` or `<audio>` player
  with controls, its poster, loop and volume, and the clip and poster are files in the
  zip's `assets/`. In an exported deck a clip stops when its slide is left, and clicks
  and keys on a player work the player, not the slides. Acceptance: `a deck exported as
HTML plays its video and audio` (E2E, real WebM and WAV played from the unzipped files),
  `a video or audio clip is exported as a playable player, not a poster`, `moves embedded
clips and posters into files, each once`.
- **Print and still-image export:** PDF, PNG/JPEG and printed sheets show media posters
  (including the audio icon picture) without playback controls, even while the editor
  plays the clip. Acceptance: `media posters export and print without play buttons while the editor can play`.
- **Screen Recording** (Insert › Video and audio, where the browser can record the
  screen): the browser asks what to share (a screen, a window or a tab, with its sound);
  a bar shows the time and Stop recording. Stopping there, or with the browser's own Stop
  sharing, inserts the recording as a video (WebM; MP4 in Safari), saved into PowerPoint
  as that clip. A recorder that cannot start stops the shared screen. Acceptance:
  `records what is shared until it stops, as a webm file`, `a screen recording saves as
its webm clip and comes back`, `a recorder that cannot start stops the shared screen`.

- **Model** (`MediaElement`): `kind` (video, audio), `src` (the media bytes as a data or
  blob URL), `mimeType`, `poster` (a picture shown while it is not playing; audio shows a
  speaker icon when there is none), `loop`, `volume` (0 to 1). When it plays in a show
  is an animation: Play, Pause and Stop are effects of media elements in the Animate
  panel, with the page or on click (PowerPoint's media animations); the media toolbar's
  "Start automatically in a show" sets a Play with the page. It is on when any of the
  clip's effects is a Play with the page (not only the first), and turning it off
  removes those, keeping the clip's other effects.
- **Editing:** Insert › Video and Insert › Audio take a file (mp4, webm, mov; mp3, m4a,
  wav, ogg). The same files also go in from the Uploads panel (its file picker and drop
  zone take pictures, video and audio; a clip is listed with its poster or a film or note
  icon and a Video or Audio badge, and a click inserts it) and by dropping or pasting
  them on the canvas (a dropped clip is centred on the drop point), all through
  `mediaFromFile`, so the size and poster are the same as Insert's (owner request,
  2026-11-03). The canvas and the Uploads panel are file drop zones
  ([shell.md](shell.md), File drop zones): pictures and clips dropped there go into the
  design, and any other file dropped on the canvas goes on to the window, which opens it
  as a document as before. An `.svg` picture (kept as it is, animation and all) and a
  Lottie `.json` go in as [svg-editor.md](svg-editor.md), Artwork in Design and Video,
  says. Acceptance: `a webm and a wav dropped on the canvas become two media
elements` (E2E), `uploads list a clip with its badge and insert it as media` (E2E). The element shows its poster with a play button: clicking the button selects
  the clip and plays it in place with the browser's controls (it stops when another
  element is selected); clicking elsewhere selects it. Thumbnails (the rail, the sorter,
  galleries) only show the poster, never a second player. The media
  toolbar: play, loop, start automatically, volume, and set the poster from the current
  frame (video).
- **Show and present:** media plays in the show with the browser's controls and its Play,
  Pause and Stop animations; it stops when the slide changes.
- **PPTX:** export embeds the media and its poster (`addMedia`); import turns an embedded
  `a:videoFile`/`a:audioFile` picture into a media element (bytes from the package,
  poster from the picture); Play, Pause and Stop animations are PowerPoint's media
  commands (`playFrom(0.0)`, `togglePause`, `stop`) both ways. A linked (external) media
  file stays a picture and is listed as `media` (not editable yet).
- **Acceptance:** `media elements keep their bytes and options in gladoffice`,
  `pptx video and audio import and export as media`, `a video is inserted, played and
saved as pptx`, `the play button plays a clip that is not selected`, `a thumbnail never
plays the clip the canvas plays`, `Start automatically sees a Play with the page whatever
effect comes first`.

### Background music (Design, Website & App, Slides; owner decision, 2026-11-11)

**Add background music** (Elements › Video and audio, and Format Background in the
page settings) opens a dialog that gives the page a piece of music to play under it.

- **Dialog frame.** The title row and the actions (Cancel, Apply) stay in place and only
  the content between them scrolls (the artboard `Modal` with a `footer`, as the shell
  dialogs' `.shell-dialog-body`); the library list shrinks on short windows, so the
  whole dialog fits a 1366 × 650 window.
- **Source.** A piece from the music library (`packages/music-library`: search by name,
  style or mood, the library's own ▶ preview, its length and style), or an audio file
  the user uploads (the files Insert › Audio takes; it plays in the dialog with the
  browser's own player).
- **Options.** Start and end (seconds, trimming the piece; end after start), volume
  (0-100 %), fade in and fade out (0-10 s each, together at most the trimmed length) and
  Loop (on by default).
- **Apply** puts the music on the page as one undo step: an audio `media` element named
  after the piece, 64 px square in the page's top right corner, with the volume, Loop and
  a Play effect with the page (Start automatically). Trim and fades are written into the
  clip: a library piece is rendered by the preview's synthesizer (in its Worker) and
  stored as MP3; an upload keeps its own bytes when it is neither trimmed nor faded,
  else it is decoded, cut, faded and stored as MP3. The MP3 comes from the Music
  editor's own encoder (`encodeAudio(…, 'mp3')`, `@gladoffice/music/audio-encode`:
  rusty_mp3 in a short-lived Worker, 192 kbit/s stereo, [music.md](music.md) Audio),
  loaded only on Apply; a mono file is encoded on both sides. A 4-minute piece is
  about 6 MB (WAV would be about 42 MB). MP3 plays in every browser, in the exported
  site and in PowerPoint. Applying again on a page that has
  background music replaces that clip. The element keeps `music`
  (`{ piece?: string; name: string; score?: string; trim?: MusicTrim }`: the library
  piece's id, or the file's name, the edited score below, and for a library piece the
  trim and fades Apply baked in), which marks it as background music. `trim` is
  `{ start, end, fadeIn, fadeOut, length }` in seconds, `length` the whole piece's; volume
  and Loop need no copy there, since they are the element's own `volume` and `loop` and
  nothing re-renders them.
- **Progress** (UX review V-P3; shell.md, Long actions give immediate, visible progress).
  Rendering a library piece or a stored score takes up to half a minute for a long piece.
  While it runs, Apply reads "Rendering…" and is busy, and a status line in the dialog's
  actions row (`role="status"`, there before its first message) reads "Rendering…
  {percent}" with the synthesizer's progress (`PreviewPlayer.render`'s `onProgress`,
  fed by the Worker's `render-progress` replies, music-library.md, Preview), rising
  as the piece renders; an upload, which needs no synthesizer, shows no percentage.
  Acceptance (`components/dialogs/BackgroundMusicDialog.test.ts`): `rendering library
music shows its progress as a percentage`.
- **Reopening the dialog** on a page whose music is a library piece with a stored `trim`
  shows that music chosen, with its trim, fades, volume and Loop; Apply then renders its
  score (the stored one first, as below) with the options as they are now. The chosen
  name reads "{name} (edited)" while the music has a stored score; choosing another piece
  or a file shows that one's plain name. Without a stored `trim` (an upload, whose clip
  is already cut, or a clip made before 2026-11-12) the dialog opens with nothing chosen,
  as before. A video's Music lane opens it with nothing chosen too ([video.md](video.md),
  Audio rows).
- **Playing and export** are the existing audio rules (Video and audio above): it plays
  in Present and the show with the page and stops when the page changes, a website
  export has its `<audio>` player (looping, at its volume), PowerPoint export embeds the
  clip with its Play effect, loop and volume (`p:cMediaNode vol`, 100,000 = 100 %).
  Moving the icon off the page hides it in the show, as in PowerPoint.
- **Edit in the Music editor** (owner decision, 2026-11-12: the edited score is stored
  with the document). The page's music opens in a linked Music tab (image-editor.md,
  Linked tab) when it has a score: a stored one or a library piece. Its Save renders the
  score into the clip through Apply's own render (`renderMusicClip`,
  `media/backgroundMusic.ts`: synthesize, clamp the options to the score's length as for
  a short piece, cut, fade, encode) with the stored `trim`, so only the music changes;
  a clip without a stored `trim` (made before 2026-11-12) is saved back whole, as Apply
  of an untrimmed piece would be. Save writes the clamped `trim` back with the new
  `length`. It stores the score itself in `music.score`, a
  `data:application/vnd.gladoffice.music+json;base64,…` URL (the `.gladmusic` file's
  bytes), carried inside the element the way the clip's own bytes are; clip, score and
  `trim` change in one undo step, so Undo brings back all three together.
  - **Precedence.** One resolver, `backgroundMusicScore` (`media/backgroundMusic.ts`), gives
    the score: the stored one when there is one, else the library piece `music.piece`
    names, which then stays only as provenance. Nothing else reads a score: playing,
    Present, the show, the website, video and PowerPoint exports play the clip, which
    Save rendered from the stored score, and never call the synthesizer for the page.
  - **Replacement.** Apply in the dialog (another piece or an upload) makes a new
    element, so the stored score goes with the old clip; deleting the clip deletes it.
    Nothing else in the file points at it.
  - **Files.** `.glad` keeps `music.score` and `music.trim` (optional and additive like
    the other schema 3 fields, so the schema stays 3: older files open unchanged); a
    malformed score is dropped on reading and the music falls back to its library piece,
    a malformed `trim` (not five finite numbers, start before end, end within length,
    fades not negative) is dropped and Save renders whole. `gladoffice design read/apply`
    and `convert` load and save through the same reader and writer, so they keep both.
  - **Limit: PowerPoint keeps only the clip** (owner decision, 2026-11-12). A deck saved
    as `.pptx` keeps the clip, its loop and volume; the `music` record, and with it the
    score and `trim`, are not written to PowerPoint, so after reopening a `.pptx` the
    music is an ordinary audio clip. PPTX is an exchange format; `.glad` keeps the score.
  - **Acceptance:** `an edited background-music score is stored in the document and used
after reopening`, `saving back the score is one undoable change`, `choosing another
piece removes the stored score`, `a malformed stored score is dropped and the library
piece is used`, `export uses the stored score` (the clip Save rendered from it),
    `saving back from the Music tab keeps the clip's trim and fades`, `a clip without
stored settings is saved back whole`, `a score shorter than the stored trim is
clamped as a short piece is`, `the trim settings round-trip through .glad and a
malformed one is dropped`, `the dialog shows the suffixed name when a score is stored
and the plain name otherwise`, `applying the page's own music again renders its edited
score and keeps it`, and E2E `background music edited in a linked Music
tab plays the new piece on the page` (its trim kept) and `reopening the design keeps
the edited background-music score`.
- **Acceptance:** `trim and fades shape the samples`, `fades never overlap and trim stays
inside the piece`, `background music is a looping audio clip that starts with the page`,
  `applying background music again replaces the page's clip in one undo step`,
  `an untouched upload keeps its own bytes`, `a shaped clip goes to the encoder as stereo`,
  `a library piece renders whole for background music`, `a clip's volume exports as its media node's vol`, and E2E `a library piece is
trimmed and applied as background music, and undo removes it` and `a whole library piece
is stored as MP3 of a few megabytes`.

### Embeds (Design, Website & App, Slides; owner decision, 2026-11-03)

An `embed` element shows content from another site (a YouTube or Bilibili video, a Google
map, a Spotify player, a post, a Figma file, a CodePen, a GitHub Gist…) from the embed
code that site gives under Share › Embed. It works with any platform: GladOffice never
turns a page address into a player address.

- **Inserting.** Elements › Video and audio › **Embed** opens a dialog with a text box for
  the code, the hint "On the video, map or post page choose Share › Embed and paste the
  code here." and Insert. The code is checked (`parseEmbedCode`,
  `packages/artboard/src/embed/embed.ts`):
  - an `<iframe>`: only the first iframe is kept, rebuilt from its `src` (https only; a
    scheme-relative `//…` is https), `width` and `height` in pixels, `title`, `allow` and
    `allowfullscreen`; everything else in the code, scripts included, is dropped;
  - no iframe but a `<script>` (X/Twitter, Instagram, TikTok, CodePen, Gist…): a
    snippet, kept as pasted (at most 20,000 characters), every script `src` https;
  - anything else is refused with a message: a plain address ("use the platform's
    Share › Embed code"), an http address, a code with neither, an empty or too long one.
- **Size.** The element is inserted at the code's own aspect ratio (its `width` and
  `height`), at its own height when it gives only that (Spotify's `height="352"` with a
  width in percent), else 16:9 for an iframe and a tall box for a snippet.
- **Model** (`EmbedElement`, `.glad` schema 3, additive): `kind` (`iframe`, `snippet`),
  `code` (the code kept), `src` (iframe), `host` (the site, without `www.`), `title`,
  `aspect`. The file reader requires `kind` and a string `code` (the published JSON
  Schema says the same) and makes every other field again from the code, checked as the
  dialog checks it; a code it refuses becomes an empty placeholder (`code: ""`) that
  loads nothing.
- **Never loaded by default.** The editor, its thumbnails, the galleries, the template
  previews, Present's thumbnails and every picture export draw a placeholder box (a frame
  icon, the site, the title or address) and make no request to the embed's site. On the
  canvas the placeholder adds "Embedded content — press Preview to load" and a
  **Preview** button; the embed toolbar has Preview / Stop preview. Preview loads the
  content in place for this session only: selecting another element, leaving the page
  or reloading returns to the placeholder. The frame: an iframe embed in
  `sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"` (its own
  origin, never the editor's), a snippet in the site's `embed-frame.html` (the snippet in
  the address's fragment, which no server sees), sandboxed with only `allow-scripts` and
  `allow-popups` (an opaque origin: the snippet can never reach the editor's storage;
  the page's own policy in `_headers` lets it load its https scripts and drops the
  site's COEP, where a `srcdoc` frame would take the editor's policy and load nothing), `referrerpolicy="strict-origin-when-cross-origin"` (players
  check the embedding origin), `credentialless`. The editor's page is cross-origin
  isolated (COEP `require-corp`), where another site's frame loads only as a
  `credentialless` frame (Chromium); a browser without it shows "This browser cannot
  preview embedded content in the editor." and the address as a link that opens in a new
  tab. The site's CSP allows `frame-src https:` for this (`apps/web/public/_headers`; the
  desktop app's policy too); nothing loads there before Preview.
- **Present.** A deck's show draws the placeholder with its Preview button; clicking it
  loads the content on that slide (the click does not advance the show) until the slide
  changes. The presenter view's audience window shows the placeholder. Website & App
  Present's frame loads nothing: an embed is its placeholder as a link that opens the
  content's address in a new tab.
- **HTML export** (website, app, deck, design; the zip and the single page alike): an
  iframe embed is the iframe with `loading="lazy"`, its title, `allow`,
  `allowfullscreen` and `referrerpolicy="strict-origin-when-cross-origin"`, inside a
  wrapper (`.artboard-embed-frame`) that fills the element's width and keeps its aspect
  ratio (`aspect-ratio`); a snippet is an iframe whose `srcdoc` is the snippet (links
  open in a new tab) with `sandbox="allow-scripts allow-popups"`, sized to the box: an
  opaque origin, as in the editor's preview, because a `srcdoc` frame with
  `allow-same-origin` would run the snippet in the exported page's own origin, where it
  could reach the page and its site (security review 2026-11-13). Exports set no CSP. An exported page loads its embeds as any page
  does (AGENTS.md).
- **Other exports.** PNG, JPG, PDF, SVG and video draw the placeholder. PPTX writes it as
  a grey text box naming the site and the address, linked to the iframe's address (a
  snippet: its first https address).
- **Agents.** The design ops' `addEmbed` (`page`, `code`, optional `id`, `x`, `y`,
  `width`, `height`, `index`) checks the code as the dialog does and refuses the same
  codes with the reason.
- **Acceptance** (unit): `keeps only the iframe of an embed code`,
  `strips scripts from iframe code`, `keeps a script snippet whole`,
  `refuses http and plain addresses`, `the file reader rebuilds an embed from its code`,
  `exports an iframe embed lazily in a responsive wrapper`,
  `exports a snippet in a sandboxed srcdoc frame`,
  `draws the placeholder in svg and picture exports`,
  `web Present shows an embed as its placeholder linked to its address`,
  `loads nothing until Preview, then frames it sandboxed for this session`,
  `writes an embed to pptx as a linked box`, `addEmbed checks the code`,
  `the embed frame runs a previewed snippet with https scripts and no isolation`; `an embed loads nothing until Preview` (E2E,
  Chromium: no request to the embed's host until Preview, then the frame loads, and the
  exported HTML has a lazy iframe in a responsive wrapper).

### Editing additions (Slides P2, 2026-10-10)

- **Superscript and subscript:** a run's `baseline` (`super`, `sub`; schema 3), drawn at
  two thirds of the size, raised or lowered (`text/dom.ts`, `export/svg.ts`). The text
  toolbar toggles them; while typing, Ctrl/⌘+Shift+= and Ctrl/⌘+= (PowerPoint's keys).
  PPTX: `baseline` 30 % and −25 % both ways.
- **Slide number:** a text box with `field: 'slide-number'` shows the number of the page
  it is drawn on (canvas, thumbnails, show, presenter, every export). Text › Slide number
  adds one at the bottom right; it is styled, not typed into. PPTX: a run of
  `<a:fld type="slidenum">` with the number as its cached text; a box holding only that
  field imports as one.
- **Links on text:** a run's `href` (`page:<page id>` or a safe web address; schema 3).
  With text selected while editing, the Link popover links that text, in Office's blue
  and underlined; otherwise the whole element as before. Run links follow in the show
  and in HTML exports (`data-link-*` on the run's span). PPTX: `a:hlinkClick` on the run
  (a slide jump or an external address) both ways; a box linked as a whole keeps an
  element link.
- **Keyboard:** Enter or F2 edits a selected text box (or the picked table cell); typing
  with a text box selected replaces its text, as in PowerPoint. Tab and Shift+Tab step
  through the slide's elements in z-order while the canvas has the keyboard focus; past
  the last (or first) element, and anywhere else, they move the focus as usual, so the
  keyboard never gets stuck on the canvas. Keys pressed inside a modal dialog
  (`aria-modal`) never reach the editor's shortcuts, also for dialogs that keep their
  own open state (Edit data, Insert table). Acceptance (`shortcuts.test.ts`): `keys
pressed in a modal dialog leave the slide behind it alone`, `Tab on the page body moves
the focus, not the selection`, `Tab steps through the elements on the canvas and leaves
it past either end`.
- **Change Shape:** the shape toolbar's gallery swaps a shape's outline and keeps its
  box, fill, line and text; the new shape's yellow handles start from their defaults.
- **Shape gallery:** Insert › Shapes and Change Shape offer PowerPoint's gallery, in its
  groups and with its names (Rectangles, Basic Shapes, Block Arrows, Equation Shapes,
  Flowchart, Stars and Banners, Callouts, Action Buttons), then the library's own shapes.
  Each preset is `prst:<preset>` drawn from ECMA-376's presetShapeDefinitions at the
  element's size (`data/ooxml-geometry.ts`, generated `data/ooxml-shapes.ts`): outline-only
  paths are stroked apart from the fill, shaded paths draw the fill darker or lighter, and
  every adjustment's yellow handle works. Brackets, braces and arcs come with an outline
  and no fill. Acceptance: `has a library shape for every OOXML preset shape`, `every
library preset round-trips as itself, not as a freeform`, `the shape gallery offers
PowerPoint's groups and inserts a cube`.
- **Rounded corners stay circular** (owner decision, 2026-11-02): the library's rounded
  rectangle (`rounded-rect`) with no `adjust` draws circular corners whose radius is 12 % of
  the box's shorter side (`roundedRectRadius(width, height, el)` in `data/adjust.ts`, exported from the model, which
  also reads an `adjust` when there is one), so a 600×100 bar has 12 px corners, not
  72×12 px ellipses. It is PowerPoint's `roundRect` with `adj = 12000`
  (`ROUNDED_RECT_ADJ`): the yellow handle starts there, PowerPoint export writes that
  preset and adj, and import brings it back as the same corners. Resizing redraws the
  corners at the new size, so they stay circular; masks, thumbnails, layout frames'
  Corner radius, hover fills and the HTML export read the same radius. The speech
  bubble, ticket and bookmark keep their corners (and the ticket its notches) circular
  the same way, at their square-box share of the shorter side. Stored documents and
  templates are unchanged. Acceptance (`shapes.test.ts`, `adjust.test.ts`, `mask.test.ts`,
  `frame.test.ts`, pptx-artboard `export.test.ts`): `a plain rounded rectangle draws
circular corners at 12 % of the shorter side`, `rounded corners stay circular after a
resize`, `a plain rounded rectangle's handle starts at adj 12000`, `a picture cut to a
rounded rectangle has circular corners`, `a plain rounded rectangle saves as roundRect
with adj 12000 and comes back the same`, `bubble, ticket and bookmark corners stay
circular`.
- **Transitions:** Apply to all pages copies the page's transition to every page.
- **Charts:** Switch Row/Column swaps categories and series.
- **Acceptance:** `superscript and subscript`, `slide number field`, `a text box takes
Enter to edit, and superscript from the toolbar`, `a slide number shows each slide's
number`, `Change Shape keeps the shape and swaps its outline`, `switch row and column`, `links on text runs`.

### Layouts and placeholders (Slides P2)

- **Model (schema 3):** `ArtboardDocument.layouts` (`{ id, name, placeholders }`, each
  placeholder a `role` — title, subtitle, body, body2, heading, heading2 — with its box
  and text size), `Page.layout` (a layout id) and `TextElement.placeholder` (its role).
  A deck without `layouts` uses the built-in set, PowerPoint's: Title Slide, Title and
  Content, Section Header, Two Content, Comparison, Title Only, Blank
  (`layouts/layouts.ts`, scaled to the page).
- **New slide with a layout:** the New slide button's menu shows the deck's layouts; the
  new page gets the layout's placeholders, empty, above its background graphics, as
  PowerPoint shows them (`masterGraphicsFor`): copies of those a slide on that layout
  shows (what the import gave it), else of the master's shapes (unless the layout
  hides them, `hidesMaster`) and the layout's own, never their date and slide-number
  boxes (a slide shows those only in boxes of its own).
- **Change layout:** the page toolbar's Layout menu moves each placeholder of a role to
  the new layout's box for that role, adds the ones missing (empty) and leaves every
  other element where it is; the new layout's background graphics replace the old
  one's (hidden ones stay hidden).
- **Acceptance (background graphics):** `New Slide gives the slide the master and layout
graphics, not the date box`, `New Slide copies the graphics a slide on that layout
already has`, `New Slide ignores a slide on that layout that shows no background
graphics`, `Change Layout gives the slide the new layout graphics, hidden ones staying
hidden`, `Paste gives a slide the graphics of the layout it lands on`
  (`packages/artboard/src/store/slides.test.ts`).
- **Prompts:** an empty placeholder shows its prompt ("Click to add title") in grey on the
  canvas only (the canvas provides it, `providePrompts`); thumbnails, the show and the
  audience window, print, every picture of a page (PNG, JPEG, PDF, HTML, the AI's
  `rasterizePage`) and every file (.pptx, .glad) leave it out, and it never becomes the
  box's text, as in PowerPoint. A click on an empty
  placeholder starts typing in it (a drag still moves it), as in PowerPoint. Left empty,
  or emptied, a placeholder stays and shows its prompt again; leaving it untouched adds
  no undo step (an ordinary text box left empty is removed). Acceptance: `the editing
canvas shows them`, `a page exported (PNG, JPEG, PDF, HTML, AI picture) leaves them out`,
  `a thumbnail leaves them out`, `the show and the audience window leave them out`,
  `print leaves them out, in every layout`
  (`packages/artboard/src/components/canvas/prompts.test.ts`), `an empty placeholder
never saves its prompt as text, to .pptx or .glad` (`packages/pptx-artboard`).
- **Next placeholder** (PowerPoint for Windows' Ctrl+Enter: "Move to the next title or
  body text placeholder. If it is the last placeholder on a slide, this action inserts a
  new slide with the same slide layout as the original slide."): Ctrl+Enter, while a
  text box is edited or with a box selected, starts typing in the next placeholder of the
  slide (top to bottom, then left to right); from the last one it adds a slide with the
  layout New Slide gives (the same layout, Title and Content after a title slide, as
  PowerPoint does in practice) and starts typing in its first placeholder. From any other box, or with
  nothing selected, it goes to the slide's first placeholder; a slide without placeholders,
  and a table cell being edited, ignore it. On a Mac ⌘Return starts the show instead (below), except while a text box
  is edited, where ⌘Return (or Control+Return) moves to the next placeholder as above.
  Acceptance: `Ctrl+Enter moves to the next placeholder and adds a slide after the last`
  (`packages/artboard/src/components/actions.test.ts`), `Ctrl+Enter moves to the next
placeholder, then to a new slide`, `Ctrl+Enter on a selected placeholder enters the next
one and never starts the show` (`e2e/web/slides-layouts.spec.ts`).
- **PPTX:** import keeps the deck's layouts (from `slideLayoutN.xml`, their placeholders)
  and each slide's layout, and marks imported placeholder text boxes with their role. An
  empty placeholder of a role comes as an empty box of that role, which shows its prompt
  (one without a role, such as an empty footer, is left out); `an empty placeholder
imports as an empty box of its role, to show its prompt`.
- **Acceptance:** `built-in layouts scale to the page`, `change layout moves placeholders
by role`, `pptx layouts and placeholder roles import`, `a slide is added with a layout
and its prompts show on the canvas only`, `a click on an empty placeholder starts typing
in it`, `leaving an empty placeholder keeps its prompt and adds no undo step`.

### Slide Master view (Slides P2)

- **Model:** `ArtboardDocument.masters` lists the slide master and its layouts as pages
  (`MasterPage`: `id`, `name`, `kind` master or layout, `layout` the `SlideLayout` id a
  layout page stands for, `hidesMaster` for a layout that does not show the master's
  shapes, `page`). A master or layout page holds its background, its
  own shapes (PowerPoint's background graphics) and its placeholder text boxes
  (`placeholder` role, the prompt as text). A deck without `masters` gets them on first
  use (Slide Master view, PowerPoint export): derived from its own design when some slide
  is on no layout of the deck, as a template's slides are (Masters derived from the deck's
  design, below); else a blank master and one page per layout, from `layouts`.
- **The view:** View › Slide Master (the status bar) shows the master and its layouts in
  the rail instead of the slides; the canvas edits the chosen one with every tool (text,
  move and resize, fill, outline, add, delete). Close Master View returns to the slides.
  The whole visit is one undo step. The view's pages are matched to the master pages
  by id, and adding, deleting, duplicating, pasting or moving pages (or sections) is
  refused while it is open.
- **What the slides get (flattened, then propagated):** slides keep their own copies of
  the master's and their layout's shapes (`master: true`, locked). Closing the view
  replaces those copies on every slide with the current shapes of the master (unless the
  layout hides them) and of the slide's layout, not their date and slide-number boxes
  (a slide that hid its background graphics keeps them hidden), moves and
  restyles each placeholder text box to its layout's placeholder of the same role
  (position, size, text size, alignment; the text stays), and gives slides that never
  set their own background the layout's or the master's. `layouts` are rebuilt from the
  layout pages. Render-time linkage (a slide drawing its master live) is not done: the
  canvas, thumbnails, show, print and every export draw slides as they are.
- **PowerPoint:** import reads the first slide master and its layouts as master pages
  (`listMasterParts`, `parseMasterPart`, the same renderer as slides; the master's
  shapes a layout shows belong to the master page only; a layout's `showMasterSp="0"` is
  `hidesMaster`). Saving onto the original writes
  back to a changed master or layout part its background and the moves, resizes and
  deletions of its own shapes and placeholders (engine byte surgery, untouched bytes
  kept). Everything else an edit changed reaches PowerPoint through the slides: a slide
  whose background graphics changed carries its own copies (`showMasterSp="0"`), and
  placeholders sit where the slide has them. Export (a deck with no original to save
  onto) writes the deck's masters, its own or derived, as real slideMaster and
  slideLayout parts and puts each slide on its layout (pptx-mapping.md, Slide master
  and layouts on export); a deck with neither (every slide on a built-in layout, no
  Slide Master view yet) keeps the blank master part.
- **Acceptance:** `closing master view moves placeholders and replaces background
graphics on the slides`, `an edited layout saves into slideLayoutN.xml and untouched
slides stay byte-identical`, `slide master view refuses to add, delete, duplicate or move
pages`, `closing master view matches master pages by id, not by position`, `slide master
view edits a layout and the slides follow`
  (E2E).

#### Masters derived from the deck's design (owner request, 2026-11-09)

A deck made from a template carries no masters, and a blank master looks nothing like its
slides. `withMasters(doc)` (`packages/artboard/src/masters/derive.ts`) gives a deck
without `masters` a master and layouts taken from its own slides. It never changes how a
slide looks: it only adds `masters` and `layouts` and marks what the slides already have.

- **When:** the first time a deck without `masters` needs them: Slide Master view and
  PowerPoint export. The slides it derives from are those on no layout of the deck
  (`layoutsOf`); a slide on a known layout keeps it, and that layout gets its page as
  before (only the layouts some slide uses). With no such slide (a deck made with New
  Slide) the blank master is used, as before. A deck with `masters` is left as it is.
- **Layouts:** one per page role of the template (template-semantics.md, Roles), in the
  order the roles first appear, named as PowerPoint names the like layout (`title` Title
  Slide, `section` Section Header, `content` Title and Content, `two-content` Two
  Content, `comparison` Comparison, `picture` Picture with Caption; the other roles by
  their name: Quote, Stats, Agenda, Team, Timeline, Closing). A slide without a page role
  goes with the slides that have the same placeholder roles and whether they hold a
  picture (Layout 1, Layout 2, …). The layout's id is `template-<role or n>`, and each
  slide's `layout` is set to it. Names are a deck's own layout names (not translated,
  like an imported deck's).
- **Placeholders:** on each slide the first top-level text with role `title` becomes its
  `title` placeholder, `subtitle` its `subtitle`, and the first `body` or `list` its
  `body` (a text that already has a `placeholder` keeps it). A layout's placeholder of a
  role is the box most of its slides have for it (position, size, font family, size,
  weight, italic, colour, alignment, vertical alignment, insets, line height; on a tie the
  first slide's), with the role's prompt as its text.
- **Master:** the background most slides have; a title and a body placeholder styled and
  placed like most slides' titles and bodies (a role no slide has: the built-in Title and
  Content box, in the other role's font). A layout whose slides mostly have another
  background has its own (`ownBackground`).
- **Shared shapes:** an element is drawn by the master when an identical one (every field
  but ids, name and lock) stands, once, on at least 80% of the derived slides (and on at
  least two; a deck of three or more slides), and moving it behind everything changes
  nothing: on every slide no element below it that is not shared overlaps its box (its
  rotated bounds, 24 px wider each way), and the shared ones keep their order. Only
  decoration and the roles `brand`, `logo`, `footer` and `page-number` qualify; never a
  hidden element, one with an animation or a link, a table, chart, media, embed or form,
  nor, on a slide with a camera move, one the camera moves (a depth other than 0 or
  fixed). When the slides having every master shape are under 80%, the least common
  shape is dropped until they are not. A layout with a slide that lacks one hides the
  master's shapes (`hidesMaster`) and its slides keep theirs as their own. Within a layout
  of two or more slides, the elements that every slide of it has by the same rule are the
  layout's shapes. A slide's shared elements are marked `master` and locked, in place.
- **Theme (export):** `doc.theme` when the deck has one; else its colour scheme (the
  shown set: `text` dk1, `ground` lt1, `muted` dk2, `surface` lt2, `primary`, `accent`,
  `accent2` and `line` accent1 to accent4, the others Office's); else the slides' own
  colours (the most used dark text colour dk1, the most used light background or fill
  lt1, the next dark and light ones dk2 and lt2, the six most used coloured fills and
  texts the accents, Office's where there are not enough). Fonts: the master's title
  font is the heading font, its body font the body font.
- **Deterministic and idempotent:** the same deck gives the same masters (ids
  `glad-master`, `glad-layout-<id>`, placeholder ids from them), and a deck that has
  masters is not derived again. Opening Slide Master view and closing it without an edit
  leaves the deck as it was (the derived masters are not kept, and there is no undo
  step); after an edit the masters, layouts and the slides' links and marks are kept, and
  closing propagates the edit as above.
- **Acceptance** (`packages/artboard/src/masters/derive.test.ts`, on the templates
  `presentation-nderuva-judo-beginners-g34251`, `presentation-neighbour-paws-g31352`,
  `presentation-akoka-six-study-circle-g33403` and
  `presentation-veltrena-coast-briefing-g34232`): `the derived master takes the fonts,
colours and background most slides use`, `a template deck gets a layout per page role
with placeholders from its slides' boxes`, `slides are linked to their layout and draw
exactly as before`, `deriving is deterministic and a deck with masters is left as it is`,
  `an element on almost every slide becomes a master shape only when drawing it behind
changes nothing`, `a deck made with new slide keeps the blank master`, and through the
  editor store: `closing master view without an edit leaves a template deck as it was`,
  `an edit to a derived layout reaches its slides`; E2E
  (`e2e/web/slides-master.spec.ts`): `slide master view of a template deck shows the
template's own design`.

### Slides rail and views (Slides P2)

- **Cut, copy and paste slides:** the rail's right-click menu, PowerPoint's: Cut, Copy,
  the three paste options (Paste, Paste: keep source formatting, Paste as image); New
  Slide (the next layout), Duplicate, Delete; Add Section; Reset Slide; Format
  Background (the page toolbar's popover), Change Background Image (a picture file,
  stretched); Hide or Show; New Comment. Ctrl/⌘+C, X, V work with the rail focused. A
  copied slide is shared with the app's other editor frames (`BroadcastChannel`), so it
  pastes into another deck, scaled to that deck's size with new ids. Paste (and Ctrl/⌘+V)
  uses the destination theme: the pasted slide takes the background and background
  picture of the slide it lands after, and the background graphics of its layout here
  (`masterGraphicsFor`; those of the slide it lands after when it is on none); Keep Source Formatting keeps its own;
  Paste as image puts the slide's image on the current slide. Layout ids belong to
  their deck (an imported deck's are its part paths, which unrelated decks share), so a
  slide pasted into its own deck keeps its layout; from another deck, Paste puts it on
  the destination's layout of the same name (none when there is no such layout), and
  Keep Source Formatting on no layout.
- **Choosing several slides:** Shift-click (or Shift with the arrows, Home and End)
  extends the choice from the current slide, Ctrl/⌘-click adds or removes one, Ctrl/⌘+A
  chooses all; Copy, Cut, Delete (also the Delete key), Duplicate and Hide act on every
  chosen slide, one undo step each. The deck always keeps one slide: cutting every slide
  only copies them, with no Undo toast. The rail keeps the current slide in view, also
  below a collapsed section.
- **Sections:** `ArtboardDocument.sections` (`id`, `name`, `start` the first slide's page
  id, `collapsed`); a section runs to the next one's start, and once a deck has sections
  the first starts at slide 1. The rail shows each section's header (click to collapse or
  expand, double-click to rename) and its menu: Add Section (before the current slide),
  Rename, Remove Section (its slides join the one before), Remove Section and Slides,
  Remove All Sections, Move Section Up and Down, Collapse All and Expand All. Deleting a
  section's first slide, or moving it elsewhere, starts the section at its next slide; a
  section whose slides are all deleted goes. PowerPoint's `p14:sectionLst` imports and
  exports as these.
- **Slide Sorter:** the status bar switches the canvas to a grid of every slide; drag to
  reorder (Dragging pages to reorder), double-click or Enter to edit one; hidden slides are dimmed and marked.
- **Outline view:** the status bar lists every slide's title and text in place of the
  canvas; a click opens that slide. **Reading View** plays the show in the window (not
  full screen), with the same buttons and keys.
- **Ruler and Gridlines:** from the slide background's menu: rulers in inches (zero at
  the slide's centre) along the top and the left, and a half-inch grid over the slide;
  neither prints nor exports.
- **Guides:** `ArtboardDocument.guides` (`orient` `v` or `h`, `pos` in page px), shown
  from the slide background's menu; showing them in a deck without guides adds
  PowerPoint's two centre guides (one undo step). Drag a guide to move it (its distance
  from the centre in inches shows meanwhile), drag it off the slide to remove it; Add
  Vertical Guide and Add Horizontal Guide put one more at the centre. Moving elements
  snap to shown guides. Guides never print or export. PowerPoint: `viewProps.xml`
  `p:guideLst` (`pos` in 1/8 pt: 4 per page px); a deck whose view has none takes
  presentation.xml's `p15:sldGuideLst`; saving writes viewProps only when the guides
  changed, and then rewrites a `p15:sldGuideLst` the deck has (its `p:ext` goes when no
  guide is left), so removed guides do not come back from it.
- **Acceptance:** `cut, copy and paste slides`, `the slide sorter reorders and opens
slides`, `Paste uses the destination theme; keep source formatting keeps the slide as it
was`, `a slide pasted from another deck keeps no layout of this deck that only shares its
id`, `the thumbnail menu follows PowerPoint's`, `deleting a section's first slide keeps
the section and its other slides`, `moving a section's first slide out keeps the section
on its other slides`, `cutting every slide copies them and offers no Undo for an unrelated
edit`, `the rail scrolls the current slide into view past a collapsed section`, `a command
that changes nothing makes no undo step and leaves the deck saved`.

### Bullets and numbering (Slides P3)

- **Model (schema 3, per text box):** `bulletChar` (the symbol, default •), `bulletColor`,
  `bulletSize` (% of the text, 25–400), `numberStyle` (`arabicPeriod` 1., `arabicParenR`
  1), `alphaLcPeriod` a., `alphaUcPeriod` A., `alphaLcParenR` a), `romanLcPeriod` i.,
  `romanUcPeriod` I.) and `numberStart`.
- **Toolbar:** the list buttons' menu (PowerPoint's Bullets and Numbering gallery): eight
  symbols, seven numbering styles, Start at, colour and size.
- **Drawing:** the marker column shows the symbol or the number in its style, colour and
  size; blank lines take no number. The SVG export writes the same markers.
- **PowerPoint:** `buChar`, `buAutoNum type startAt`, `buClr`, `buSzPct` import and export
  as these (picture bullets import as •, approx).
- **Imported markers:** a paragraph's own resolved marker (`ParagraphProps.marker`) keeps
  its colour; a palette restyle (Recolor, the agent's `restyle`) maps it like any run, and
  setting `bulletColor` on the box (`updateElement`) recolours these markers too, so the
  model's "orange bullets" are orange (`a palette restyle maps the colour of a paragraph’s
own marker`, `updateElement bulletColor recolours the paragraphs’ own markers`; 2026-11-05).
- **Acceptance:** `list markers follow the numbering style and start`, `bullets and
numbering round-trip through PowerPoint`.

### Text direction and columns (Slides P3)

- **Model (schema 3):** `TextElement.vertical` — `vert` (rotated 90°, top to bottom),
  `vert270` (rotated 270°, bottom to top) or `stacked` (letters upright, one under the
  other; East Asian text stays upright too) — and `columns` (2 to 16) with `columnGap`
  (px).
- **Text toolbar:** a Text Direction menu (horizontal, rotate 90°, rotate 270°, stacked)
  and a Columns menu (one to three, and the gap), as PowerPoint's Home › Paragraph.
- **Drawing:** CSS `writing-mode`, `text-orientation` and `columns` on the canvas, the
  show, thumbnails, print and HTML. The SVG export lays such boxes out horizontally in one
  column (approx).
- **PowerPoint:** `<a:bodyPr vert>`, `numCol` and `spcCol` import and export as these;
  `eaVert` and `wordArtVert` read as `stacked`. Such boxes no longer send a deck to
  compatibility mode.
- **Acceptance:** `vertical text and columns round-trip through PowerPoint`.

### Text box options (Slides P3)

PowerPoint's Format Shape › Text Options › Text Box, in the text toolbar's Text Box
Options menu.

- **Autofit:** Do not Autofit (`autoHeight: false`), Shrink text on overflow
  (`autofit: 'shrink'`, a fixed-height box) and Resize shape to fit text (`autoHeight`).
  A shrinking box keeps its nominal sizes and caches PowerPoint's scale: `fontScale`
  (0–1, multiplies every font size and point spacing) and `lnSpcReduction` (0–0.2, taken
  off the line height). `text/autofit.ts` (`fitted`) draws the box at that scale on the
  canvas, thumbnails, print, HTML and SVG; the in-place editor shows nominal sizes.
- **Fitting:** the canvas refits a shrinking box after its text, size or style changed
  (never on opening, so PowerPoint's cached scale stays until the box is edited): it
  steps through PowerPoint's shrink steps (92.5 % with no line reduction, then 85 % with
  10 %, … down to 25 % with 20 %) until the text fits. Refitting is not an undo step.
- **PowerPoint:** `<a:normAutofit fontScale lnSpcReduction>` imports as these (nominal run
  sizes) and exports as the same element.
- **Internal margins:** `TextElement.insets` (`l`, `t`, `r`, `b`, px; absent = none) pad
  the text inside its box (CSS padding with `box-sizing: border-box`, so a growing box
  measures them too). The menu sets them in points (2 px a point). PowerPoint's
  `lIns`/`tIns`/`rIns`/`bIns` import as these, the box keeping PowerPoint's own size
  (its default 0.1"/0.05" margins included), and export as these (new artboard text
  writes 0).
- **Wrap text in shape:** `TextElement.wrap: false` keeps each paragraph on one line
  (`white-space: pre`; the text runs past the box). `<a:bodyPr wrap="none">` both ways.
- **Acceptance:** `shrink autofit round-trips through PowerPoint with nominal sizes`,
  `fitted draws a shrinking box at its scale`, `shrink text on overflow` (E2E),
  `internal margins and wrap round-trip through PowerPoint`, `a PowerPoint text box keeps
its box and default margins`, `text box margins pad the SVG text`.

### Resizing a text box (Design, Website & App, Slides)

Figma's model: the height of a text box is either its text's (`autoHeight`, the default)
or the user's (`autoHeight: false`), and the handles switch between them.

- **Handles:** a selected text box (not inside a group) always shows all eight: four
  corners, left and right, top and bottom, whatever its autofit.
- **Left and right** change the width; a growing box re-measures its height.
- **Live measurement:** fonts and layout changes must settle without a ResizeObserver
  loop error. Acceptance (E2E, `e2e/web/motion-showcase.spec.ts`): `the website showcase
presents to the end without errors`.
- **Corners** keep the box's proportions and scale the type with it (every run's size);
  a growing box then re-measures its height.
- **Top and bottom** set the height and make it fixed (`autoHeight: false`) in the same
  undo step as the drag. Text taller than the box overflows it visibly, as in any
  fixed-height box (there is no overflow marker yet), and the text toolbar offers
  Top, Middle and Bottom (`verticalAlign`, schema 3 below). A shrinking box
  (`autofit: 'shrink'`) stays one and refits its text to the new height.
- **Back to auto height:** double-click the bottom handle, or Text box options ›
  Resize shape to fit text (the same menu in all three editors). Both clear a shrink
  autofit as that menu item does, and both are one undo step.
- **PowerPoint:** unchanged: a growing box is `spAutoFit`, a fixed one has no autofit,
  a shrinking one `normAutofit`.
- **Acceptance** (`components/canvas/textResize.test.ts`): `a text box shows top and
bottom handles whatever its autofit`, `dragging a text box's bottom handle fixes its
height in one undo step`, `a shrinking box stays shrinking when its height is dragged`,
  `double-clicking the bottom handle gives the height back to the text`.

### Selecting inside groups (Design, Website & App, Slides)

Owner goal, 2026-11-01: an element inside groups is edited without ungrouping, at any
depth (website sections hold text eight groups deep). The canvas selects as Figma does
(`utils/deep-select.ts`, used by the canvas's pointer and keyboard handlers).

- **The entered group** is the group that holds every selected element (their common
  parent); with top-level elements, a selection across groups or nothing selected there
  is none. It is not kept anywhere else: selecting in the Layers panel enters too. While
  there is one, the canvas draws a subtle dashed outline of its bounds.
- **Click** selects the element under the pointer at the entered group's level: its
  child that holds the element under the pointer. A click outside the entered group
  selects at the level of the closest group that holds both (a top-level element when
  none does). A click on empty space inside the entered group (its own box, or a box of a
  group around it) selects nothing and leaves it. With nothing entered a click selects
  the top-level element, as before.
- **Double-click** on a group enters it and selects its child under the pointer; each
  further double-click goes one level deeper, to any depth. Double-click on a text
  (reached, or Ctrl/⌘ held) edits it in place; on a table, picture, chart, equation or
  image placeholder it does what it did. When a group was already selected before the
  double-click and the pointer is over a text anywhere inside it, the double-click
  edits that text at once ("double-click to edit text"). Menus, accordions and other
  interactive groups drill like any group.
- **Ctrl/⌘+click** selects the deepest element under the pointer at once (on a Mac ⌘,
  since Ctrl+click is the context menu there); Ctrl/⌘+double-click on a text edits it.
  Hovering with Ctrl/⌘ held outlines that element.
- **Shift** with a click or a Ctrl/⌘+click adds or removes the element it would select.
- **Esc** goes up one level: editing a text → the text selected → its group selected →
  that group's group → … → nothing. Tools, crop, points and annotate keep their Esc
  first.
- **Enter** on one selected group selects its first visible child; **Shift+Enter**
  selects the parent of the selection (nothing changes at the top level). Enter and F2
  on a text or table still edit it.
- A double-click answers within 100 ms on a real website template.

Acceptance (`utils/deep-select.test.ts`): `a click selects the top-level element when no
group is entered`, `a click inside the entered group selects its child under the
pointer`, `a click outside the entered group selects at the shared level`, `a click on
the entered group's own box selects nothing`, `double-click enters one level per
double-click`, `double-click on a text inside a group selected before edits it`,
`ctrl-click selects the deepest element`, `esc goes up one level at a time`, `enter
selects the first child and shift-enter the parent`, `a selection across groups enters
none`. E2E (`e2e/web/deep-select.spec.ts`, Chromium): `double-clicks reach a text deep in
a website section and edit it in place`, `esc climbs back level by level`, `ctrl-click
selects a deep text directly`, `a double-click answers within 100 ms`.

### Group and ungroup (Design, Website & App, Slides)

Owner report, 2026-11-01: our templates hold many groups, and ungrouping one moved its
elements. **Ungroup never moves anything.** Every element is drawn where it was — its
corners, turn, opacity, type size and paint order — at the design width and, for websites
and apps, at every breakpoint's preview width (`utils/ungroup.ts`).

- **Any depth.** A selected group inside another group (double-click into it, Ctrl/⌘+click,
  or the Layers panel) ungroups too; Ungroup was offered there and did nothing. Its children take
  its place in its parent's list (the paint order is kept), and the AI's `ungroupElement`
  takes any group's id.
- **Place, turn and opacity** are composed into each child: the child's box turns about
  the group's centre with the group, its rotation adds the group's, its opacity is
  multiplied by the group's, and a hidden group's children are hidden.
- **Fix positions** (owner decision, 2026-11-01: groups with auto layout are layout
  frames, and Ungroup on one first fixes the laid-out positions). `fixPositions` (the
  editor's `fixPositionsOfSelection`, the AI's `fixPositions {id}`) removes a group's auto
  layout and keeps every child where it is drawn: the stored design is already the layout at
  the design width; at tablet and phone each child's laid-out box goes into that
  breakpoint's override (placed from the top left) and the group's own size with it. Flow
  fields (margin, grow, absolute) go; ids, effects and the paint order stay; one undo step.
  A group that is a menu (`collapse`) or an accordion at a breakpoint keeps its auto layout,
  and Ungroup leaves it a group.
- **Auto layout around the group.** Ungroup of a group with auto layout runs Fix positions
  first, then ungroups the plain group. In a parent that lays out its children, a group in
  the flow keeps its slot with one child, its largest (the anchor): the anchor's margins
  make its outer box the group's outer box at every width, so the flow, its lines and its
  alignment place it as they placed the group (in a row, a fill anchor keeps its width; a
  size the parent would change is written as a fixed size at that width); it also takes the
  group's order at a breakpoint and its pin. The other children become absolute children of
  the parent, where they were, with their box at each breakpoint in its override. A group's
  absolute children stay absolute children of the parent. The anchor must be able to hold the
  slot at every width the group flows at: a box in a flow is never drawn wider than its
  parent's line (the export's `max-width: 100%`), and a swipe row draws each child at the swipe
  width, so there only a child as wide as the group fits. A fill anchor takes the group's share
  and width limits at each breakpoint too. When no child can hold the slot (scaled art blown up
  far wider than its row at tablet, a card with inner padding in a swipe row), Ungroup leaves the
  group as it is: ungrouping it would move things.
- **Checked before it is kept.** Every ungroup is tried on a copy of the page and kept only when
  every element is drawn where it was at the design width and at each breakpoint's preview
  width, after the relayout the edit runs; otherwise the group stays as it is (a fill card held
  by its maximum width, whose share of the row no child can take).
- **Scaled art.** Children of a `scaleContent` group keep its scale: their boxes and type
  sizes at each width, and an absolute group among them scales its content too.
- **The engine measures absolute children from the stored box.** At every width, a group's
  absolute children are placed by their constraints from the group's stored (desktop) size,
  and `scaleContent` art scales by its resolved width over its stored width, as the CSS
  export and the canvas do (a size override at a breakpoint is not the design box;
  docs/spec/auto-layout.md). A relayout after an edit runs until the layout gives the page
  back unchanged, so a later edit moves nothing it did not touch.
- **Motion.** The group's effects go to its children that have none of their own, as the
  PowerPoint export hands them over: the first child takes each effect as it was and the
  others start with it (delay 0); an effect that plays on the group's members (motion.md
  9.13) gives each child its own part, at the time it played. Effects that followed the
  group (`sync`), links to it and a page's call-to-action bar now name its
  first child. The group's link goes to children without one.
- **Undo** restores the group exactly, in one step.
- **The ungroup sweep** (`utils/ungroup-sweep.test.ts`, run with `UNGROUP_SWEEP=<file of
template ids>`) ungroups every group of every page of real templates through the
  editor's command, alone, and compares the drawn pages and the Undo.

Acceptance (`utils/ungroup.test.ts`): `ungrouping a turned group keeps each child where it
is drawn`, `ungrouping a nested group keeps its children in place and order`,
`fix positions keeps every child where the layout put it at every width`, `fix positions
leaves a menu its auto layout`, `ungrouping a section keeps its slot and every child in
place at every width`, `ungrouping a row inside a column keeps the slot with its largest child`,
`ungrouping keeps a row's fill children at their width`, `ungrouping a group hidden at
phone hides its children there`, `ungrouping scaled art keeps its children's scale at
tablet and phone`, `ungrouping scaled art in a row keeps its slot with a child that fits it at
tablet and phone`, `ungrouping a fill card keeps its width limits at tablet and phone`,
`ungrouping a card in a swipe row keeps its slot with a child as wide as the card`,
`ungrouping scaled art leaves it a group when no child fits its slot`, `ungrouping leaves a
group as it is when its children cannot keep every element in place`, `ungrouping hands the group's effect to its children`, `ungrouping
gives each child its part of a members effect`, `effects that followed the group follow
its first child`, `undo restores the group`, `ungrouping real templates moves nothing`.

### Layers panel (Design, Website & App, Slides)

Owner goal, 2026-11-01: elements inside groups are edited without ungrouping. The Layers
tab (`components/panels/LayersPanel.svelte`, its model in `components/panels/layersTree.ts`)
shows the open page as a tree, as Figma and Photoshop do.

- **Tree.** One row per element, the topmost first; a group's children follow it, indented
  one step, also topmost first. A group with children has a chevron that expands or
  collapses it (all groups start collapsed). Each row shows the element's type icon and its
  name (its own name, else its text or kind). A group with auto layout is a **layout frame**
  (owner decision, 2026-11-01; UI only, the model is unchanged): its icon is a stack of
  rows (column) or columns (row), with the title "Layout frame".
- **Selecting.** A click on a row selects that element on the canvas at any depth; Ctrl
  (⌘ on a Mac) adds or removes it; Shift selects the shown rows from the last clicked one to
  this one. A row picked in the panel scrolls the canvas to the element when it is not in
  view (the zoom is kept). Selecting on the canvas (or by Find) expands every group around
  the selection and scrolls the panel to its first row.
- **Keyboard** (`role="tree"`, one focusable row): ↑/↓ move through the rows, Home/End go
  to the first and last, → expands a group (then goes to its first child), ← collapses it
  (then goes to its parent), Enter selects the row (Ctrl/⌘+Enter adds it, Shift+Enter
  selects the range), Alt+↑/↓ moves the element one place up or down among its siblings.
  Keys handled by the tree never reach the canvas (the arrows do not nudge).
- **Rename** by double-click on the name (Enter keeps it, Escape cancels, empty restores the
  automatic name). **Hide** and **Lock** toggle the element's `hidden` and `locked` per row
  (shown on hover, always when set or on touch).
- **Reorder** by dragging rows: a row (or the selected rows when it is one of them and they
  share a parent) moves above or below another row **of the same parent**, one undo step
  (`setElementOrder(ids, parentId)`). In a layout frame that is the flow order. Moving an
  element into or out of a group is not offered: no model op re-parents an element with its
  place kept yet.
- **Large pages.** Only the rows in view (and a few around them) are drawn, and collapsed
  groups are not walked, so a website page with over a thousand elements scrolls and expands
  smoothly. Rows are 28 px high, 44 px with a coarse pointer (touch). Colours come from the
  editor's tokens; a focused row shows the focus ring.

Acceptance (`components/panels/layersTree.test.ts`): `the tree lists the topmost element
first and a group's children under it`, `a collapsed group hides its children`, `revealing
an element expands every group around it`, `revealing what is already shown keeps the same
set`, `shift selects the shown rows between the anchor and the row`, `moving rows keeps them
among their siblings`, `only the rows in view are drawn`, `the panel scrolls only to a row out
of view`, `the canvas pans only to an element out of view`; (`store/editorStore.test.ts`)
`setElementOrder orders a group's children`; (`e2e/web/layers-tree.spec.ts`, a website
template) `the Layers panel reveals a deeply nested text selected on the page`, `a text
picked in the Layers tree is selected on the canvas`, `dragging a row reorders it among its
siblings`.

### Canvas performance (Design, Website & App, Slides)

Owner report, 2026-11-02: heavy, animated website templates (e.g.
`website-tamarind-hill-cacao-g30832`) were slow to open and to edit. What the canvas does so
that editing stays fast, with no change to what is drawn or stored:

- **Measuring texts.** Every text box measures its drawn height; the boxes that resize in one
  frame measure in one frame callback (reads before any write), and the heights measured in
  one render or one frame are written as **one** document change (one relayout), not one per
  box. Pictures that load in the same frame write their natural aspects as one change too. A
  preview width collects its measured heights the same way. A box's height is its laid-out height in the
  page's own pixels (`components/canvas/boxHeight.ts`), never its bounding box on the screen,
  which the zoom and a turn of the box or of a group around it change: a 760 px eyebrow turned
  by 6° once stored 99 px and pushed its section down.
- **One layout pass per box.** The layout engine works out each element's height at a width
  once per layout: a hugging group is measured before it is placed, and placing it no longer
  measures its content again at every depth (`resolveLayout`).
- **Thumbnails.** A thumbnail draws only the top-level elements that reach into the part it
  shows (a long web page: its first screen). The editor's pages bar and Templates tiles draw
  a thumbnail once it is near the screen, after the canvas, in idle periods, one element
  after another (a group before its children) for at most 8 ms per idle period: a page in
  one go took 60–130 ms; it shows once whole, so it never appears half drawn. Each
  thumbnail's render is a layout boundary (`contain: strict`, a plain block), so drawing it
  lays out only the thumbnail.
- **The canvas's fonts.** Before the canvas first draws, the editor declares the faces every
  page draws with and loads them for the text they draw, waiting at most a second: the
  canvas then lays out once, in its own fonts, with no swap (it used to draw in fallback
  fonts and lay out the whole editor again as each face was declared and arrived), and the
  thumbnails bring no late face either. Face lists asked for together are declared in one
  stylesheet: a batch waits up to six frames for the face lists still on their way.
- **Templates tiles' fonts.** In Chromium every font face declared (a new font stylesheet)
  or received (a font file) lays out the whole editor again, 30–130 ms on a heavy page, and
  the Templates tiles draw about twenty fonts of other templates. The tiles near the screen
  therefore wait, showing their palette placeholder, until the canvas's own fonts are in and
  the editor is idle; then every face they draw with is declared and loaded in one batch, and
  only then do they draw, in their real fonts (no swap, no change to how they look, the tile
  grid does not move). A tile that comes near later joins the next batch. Each tile's render
  is a layout boundary (`contain: strict`, inside a plain block: Chromium does not make a flex
  item a boundary), so drawing it lays out only the tile. The tiles stay live renders of the
  template: the template library has no thumbnail pictures to show instead.
- **Moving.** While a move (or a drag to reorder) is under way, the moved elements are on
  their own compositor layers (`will-change`), so the page under them is not redrawn at every
  pointer step; the hint is removed when the pointer is released.
- **Restyling.** The page's left-to-right direction (`dir`) is set once when the page box is
  made, never again on later updates: re-writing it made Chromium restyle every element of
  the page at every keystroke.

Acceptance (`components/canvas/boxHeight.test.ts`): `a turned text box measures its own
height, not its bounding box`; (`components/canvas/frameBatch.test.ts`): `heights reported in one task are
written once, the last value of each box kept`, `every box measures in one frame callback; a
cancelled one does not`, `idle work runs one function per idle period, in order, skipping a
cancelled one`, `sliced idle work goes on in the next idle periods before the work queued
after it`; (`components/canvas/slices.test.ts`) `a page is drawn a few elements at a time, a
group before its children, the same objects once whole`, `each idle slice draws one element
after another while the next fits in its time, at least one, and the last draws all`;
(`mount-fonts.test.ts`) `the canvas waits for every page's fonts, at most a second`;
(`packages/fonts`, `tests/package.test.ts`) `families asked for together are declared in one
stylesheet, their face lists arriving frames apart`; (`components/panels/tileFonts.test.ts`) `the tiles waiting when the editor
turns idle load their fonts in one batch`, `a tile that asks later waits for the next idle
batch; a failed load still lets tiles draw`; (`layout/resolve.test.ts`) `a text deep in
hugging groups is measured once per width`; (`utils/geometry.test.ts`) `a thumbnail leaves out the sections below its first
screen`, `keeps a turned element whose corner reaches into the screen, and the page when all
show`; (`e2e/web/editor-performance.spec.ts`, Chromium, budgets several times a quiet
machine's) `a heavy animated website opens, selects, drags, types and animates within
budget`, `the Templates tiles load their fonts together, after the canvas: few full
relayouts`, `a heavy website opens to a quiet editor: one canvas layout in its own fonts, no
long thumbnail task`.

### The canvas stays where it is (Design, Website & App, Slides)

Owner report, 2026-11-02: after scrolling down a page, resizing or moving an element, or
typing a few characters, threw the canvas back to the top. The canvas fits the page (zoom and
scroll) only when another document, another page or another document size comes up, or when
the user asks (Fit, the Resize dialog); never because of an edit. Every edit makes a new
document object, and a hugging website page changes its height as it is edited: neither
re-fits. The canvas has no autoscroll while dragging. While nobody has zoomed, scrolled or
panned since the last fit, a canvas whose size changes (a side panel or the speaker notes
open or close, the window resizes) fits again, so the page never sits under the chrome;
otherwise it keeps its zoom and scroll and stays centred across.

**Slides open fitted, and a reload never shows a stale view** (owner report, 2026-11-13: a
reopened deck sometimes sat far to the right, or zoomed in a lot). Cause: a tab restored
behind another one (or behind Home) mounts its editor hidden, so the canvas measures 0 × 0.
The fit it came up with did nothing (no size to fit) and left the zoom at 100 %; when the
tab was shown, the resize found the canvas "not fitted" and moved the page right by half
the canvas width to keep it centred. Now a fit asked for while the canvas has no size stays
pending: the canvas counts as fitted, and the first resize that gives it a size fits it, in
the kind of fit that was asked for. A zoom before then drops the pending fit. No zoom or
scroll is stored with a document or a session, so a reload always comes up fitted. Slides
(a deck) come up as **Fit width & height**, whatever the canvas's shape; Design, Website &
App keep their fit (all of the page, a long page its width from the top).

**One view for the whole deck** (owner decision, 2026-11-13, like PowerPoint). In Slides the
zoom belongs to the deck, not the slide: another slide (the rail, Page Up/Down, Slide
Master view's layouts) keeps it. A canvas still fitted (nobody zoomed, scrolled or panned
since the fit) fits the next slide the same way, so Fit stays Fit. Otherwise the zoom stays
and the slide is centred, or, along an axis where it is larger than the canvas at that zoom,
shown from its top or left edge less the fit margin. No pan is remembered per slide. Another
document or a new slide size fits again. Design, Website & App still fit each page they
show (their pages differ in size).

**Acceptance** (`e2e/web/canvas-keeps-scroll.spec.ts`, Chromium): `Website: edits after
scrolling down leave the canvas where it is`, `Design: edits after zooming in and scrolling
down leave the canvas where it is`, `Slides: edits after zooming in and scrolling down leave
the canvas where it is`; (`store/editorStore.test.ts`) `the canvas is fitted until a zoom or
pan moves it`, `a fit asked before the canvas has a size waits for it`, `slides fit width &
height; a design keeps the fit it comes up with`, `another slide keeps the deck zoom: a fit
stays a fit, else centred or from the top left`; (`e2e/web/slides-view.spec.ts`, Chromium)
`Slides: a reloaded deck is fitted and centred at 1400×900`, `Slides: a reloaded deck is
fitted and centred at 1000×700` (a slowed CPU, the deck restored as the open tab and behind
Home), `Slides: another slide keeps the deck zoom, and a fit stays a fit`;
(`e2e/web/slides-text.spec.ts`) `WordArt and Themes`;
(`e2e/web/slides-master.spec.ts`) `slide master view edits a layout and the slides follow`.

### Status bar zoom group (Design, Website & App, Slides)

The group (all but Present) is the shared `@gladoffice/ui/svelte/ZoomGroup.svelte`, used by
the PDF editor too (PDF status bar zoom group): the zoom, its limits, the labels, the
tooltip attributes, the styling classes and the actions come in as props; Present comes in
as a snippet. The slider's mapping is `packages/ui/src/zoom-slider.ts`.

Owner request, 2026-11-09: the bottom right of the status bar reads, left to right,
**Present**, **Zoom out**, **the zoom slider**, **Zoom in**, **the zoom percentage**,
**Reset zoom to 100 %**, **Fit width** and **Fit page** ("Fit width & height"), like PowerPoint's.

- **Present** (Play icon, icon only) does what the top bar's Present does (`ui.presenting`),
  with the same tooltip "Present full screen (Ctrl+Alt+P)" and name "Present".
- **Zoom out / Zoom in** step the zoom by 1.2 about the canvas centre, as before.
- **The slider** is a short track (96 px) with a draggable thumb and a centre tick that
  stands for 100 %. Like PowerPoint, the left half maps the minimum zoom (10 %) linearly up
  to 100 % and the right half 100 % up to the maximum (500 %), so 100 % is always the
  centre; a drag or click within 4 % of the track's width of the centre snaps to 100 %.
  It is `role="slider"` with `aria-valuemin` 10, `aria-valuemax` 500, `aria-valuenow` the
  zoom in whole percent and `aria-valuetext` "49%". ←/↓ and →/↑ step like Zoom out and
  Zoom in, Home and End go to the minimum and the maximum; it takes the keys it handles
  before the editor's shortcuts (an arrow on the slider never nudges the selection).
- **The percentage** shows the zoom ("49%", tooltip "Zoom level"). A click turns it into a
  small text field with the number selected; Enter applies the typed percent, clamped to
  10–500 %; Escape, or leaving it unchanged or with no number, restores the label; leaving
  it with a new number applies it. (A click on it no longer resets to 100 %: a click on
  the slider's centre tick does, or Ctrl/⌘+Alt+1; owner decision 2026-11-09, there is no
  separate Reset to 100 % button.)
- **Fit width** (two vertical bars with a double arrow between them, "|<>|", drawn from
  lucide's move-horizontal parts; tooltip and name "Fit width") zooms so the page's width
  fills the visible canvas less the fit margin; the height may overflow and the canvas
  scrolls to the top of the page.
- **Fit page** (a square with four small arrows pointing out, drawn from lucide's move
  parts; tooltip and name "Fit width & height", owner decision 2026-11-09, the same words
  as Ctrl/⌘+0 in the Shortcuts dialog and the command palette) puts the page's width and
  height inside the visible canvas, a long web page too (zoom no lower than 5 %). The axis
  that limits the fit (the height in a canvas wider than the page's shape, the width in a
  taller one) keeps a third of the fit margin (19 px instead of 56, owner decision
  2026-11-13), so the page is larger but its edge and the selection handles never touch the
  canvas edge; the other axis keeps the full margin, and of the two ways round the larger
  page wins. Every whole-page fit does this, the one a page comes up with too. The fit a
  page or document comes up with stays as it was: all of it, but a page more than 1.6 times
  taller than the canvas's shape fits its width, from the top (a deck always fits all of
  the slide).
- Both fits measure the visible canvas, so they hold with the slide rail collapsed, in
  Slide Master view and at a Website & App preview width (where they fit the preview's
  width and its frame or laid-out height, not the stored design's). Ctrl/⌘+= and
  Ctrl/⌘+− keep working.
- **Shortcuts** (owner decision, 2026-11-09): Fit width & height Ctrl+0 (⌘0), Fit width
  Ctrl+Alt+0 (⌘⌥0), Reset zoom to 100% Ctrl+Alt+1 (⌘⌥1). The Alt ones match the key code
  (`Digit0`, `Digit1`), as Alt+digit types a character on some layouts; none acts while
  typing in a field or editing text. All three are in the Shortcuts dialog's View group
  and the command palette, and the buttons' tooltips end with them in this system's key
  names: "Fit width (Ctrl+Alt+0)", "Fit width & height (⌘0)". A still-fitted canvas keeps
  its kind of fit (width or page) when it resizes.
- Every control is a button (or the slider) with a pointer cursor, a focus ring, a name and
  a tooltip. On a phone width (below `sm`) Present and the slider are hidden; Zoom out,
  the percentage, Zoom in and both fits stay.

**Acceptance** (`components/panels/StatusBar.test.ts`): `the status bar zoom group reads
Present, zoom out, slider, zoom in, percentage, fit width, fit page`, `the fit tooltips show
their shortcuts`, `Present in the status
bar starts the show like the top bar`, `the zoom slider puts 100 % at its centre and snaps to
it`, `the zoom slider steps with the arrow keys and goes to the ends with Home and End`, `the
zoom percentage is edited in place and clamped`, `Escape restores the zoom percentage`;
(`packages/ui/tests/zoom-slider.test.ts`) `the slider maps min..100 % to the left half and 100 %..max to
the right half`; (`store/editorStore.test.ts`) `fit width fills the canvas width from the
top of the page`, `fit page keeps the whole page in view`, `fit width & height keeps a third of the margin
along the limiting axis`; (`components/actions.test.ts`)
`the fits use the preview width at a preview width`; (`components/shortcuts.test.ts`)
`Ctrl+0 fits width and height`, `Ctrl+Alt+0 fits the width, matched by key code`,
`Ctrl+Alt+1 resets the zoom to 100 %, matched by key code`; E2E
(`e2e/web/status-zoom.spec.ts`, Chromium): `Design: the status bar fits width and page and
the slider zooms`, `Slides: the fits work with the rail collapsed and in Slide Master view`,
`Website: the fits use the preview width`.

### Canvas navigation: a middle-button drag pans and never pastes (Design, Website & App, Slides, Whiteboard)

Owner report, 2026-11-02 (Linux): a middle-button drag pans the canvas (as do Space+drag
and, on touch, one finger on empty canvas), but Linux browsers also paste the X11/Wayland
primary selection on a middle click, so every pan dropped a new text box onto the canvas.
A middle press on the canvas pans and never pastes: the press, its `mouseup` and its
`auxclick` have their default prevented (which also stops Windows autoscroll there), and a
`paste` event that arrives while the middle button is down, or within 600 ms of its release,
is cancelled before any editor sees it (`packages/artboard/src/components/canvas/middlePaste.ts`).
A keyboard paste (Ctrl/⌘+V, Shift+Insert) is never cancelled. A middle click inside text
being edited, or in any input, is left to the browser: there it pastes as usual and does not
pan. Of the other editors only the artboard canvas pans with the middle button; Docs, Sheets,
PDF and Music keep the browser's middle click.

**Acceptance**: unit (`middlePaste.test.ts`): `a paste while the middle button is down is
cancelled`, `a paste just after a middle release is cancelled`, `a paste after the window
is not cancelled`, `a keyboard paste right after a middle release is not cancelled`, `a
middle press inside an editable is not guarded`; E2E (`e2e/web/middle-paste.spec.ts`,
Chromium): `Design: a middle-button drag pans and the paste it triggers adds nothing`,
`Design: Ctrl+V after a middle-button pan still pastes text`.

### Draw tab (Design, Website & App, Slides)

The Draw panel arms a pen, a highlighter or the eraser (`ui.pen`); a drag on the canvas
then draws or erases ink (docs/spec/parity/slides-replacement.md, rows 101–103).

- **Putting the pen down:** Esc (also while the keyboard is in the Draw panel), clicking
  the armed pen again, another tool, V, or leaving the Draw panel (another panel, or
  closing it). Each clears `ui.pen` and an armed shape (`ui.drawShape`).
- **While armed** the canvas shows a small chip, "Drawing · Esc to stop", with a Stop
  button, and a crosshair cursor; once the pen is down the cursor is the default again.
- **Phones:** the Draw panel is a bottom sheet. While a pen, the eraser or a shape is
  armed it has no scrim, so the canvas above it takes the strokes, and a stroke does not
  close it (`with a pen armed the Draw sheet has no scrim and a stroke does not close it`,
  `panels/PanelSheet.test.ts`). Closing the sheet still puts the pen down.
- **V** is the select tool: with a pen, eraser, shape or Format Painter armed it puts it
  down (otherwise a typed V reaches a selected text box as before). The shortcuts
  dialog lists it.
- **Acceptance:** `leaving the Draw panel puts the pen down`, `Esc in the Draw panel
puts the pen down` (`panels/DrawPanel.test.ts`), `the canvas cursor is the default
once the pen is down` (`canvas/cursor.test.ts`), `V puts an armed tool down`
  (`shortcuts.test.ts`).

### Annotate for AI (Design, Website & App, Slides)

Marks for an AI drawn over the page ([ai.md](ai.md#annotate-for-ai-design-website--app-slides)
has the rules and the payload).

- **Entry:** "Annotate for AI" in the top bar (a pen-on-page icon; the label shows from
  `lg` up), only while an AI is reachable. It toggles annotate mode; Esc, the bar's Done or
  the button again leave it. Leaving keeps unsent marks for the next time (hidden
  meanwhile); sent marks stay visible, faded.
- **While annotating** a bar stands beside the canvas, at its end (a column 18rem wide;
  on a phone a band below it), so it never covers the page: the canvas fits the page in
  the room left. It holds the chip text
  "Annotating · Esc to finish", the tools (Marker, Rectangle, Ellipse, Pin; one is armed,
  Marker first), the three colours (radio buttons named Red, Blue, Green), Clear, Done,
  and below them the comment field, one note field per pin ("Note for pin {n}", with a
  remove button) and Send. The canvas does not select or edit while annotating: a drag
  draws the armed mark, a click with Pin places the next numbered pin and focuses its
  note. The cursor is a crosshair over the page; buttons show the pointer. The pin notes
  scroll inside the bar; adding pins never grows it.
- **Keyboard:** every control is reachable with Tab. Pin activated from the keyboard (not
  a click) places a pin at the centre of the selected elements, or of the page, and
  focuses its note. Esc in a field or on the canvas leaves annotate mode.
- **Send** names its target: "Send to AI" for the in-app AI (it opens the dock with the
  message), "Send to {name}" for an outside AI (the bridge's client names). With both,
  the in-app AI is the target and the outside AI can still read the sent set. Send is
  disabled until there is a mark or a pin. After an outside Send a toast says "Sent. Ask
  {name} to check your annotations."
- Marks are drawn in screen space over the page and follow zoom and pan; they are not in
  the slide rail, thumbnails, the show, print or any export.
- **Acceptance:** `the annotate bar arms tools, places pins with notes and leaves with
Esc`, `the annotate button shows only while an AI is reachable`, `the annotate bar sits
beside the canvas, not over the page, and its pins scroll`
  (`annotate/AnnotateBar.test.ts`).

### Font width and variable axes (Design, Website & App, Slides)

Variable fonts draw more than a weight: a family hosted with a width axis draws any
width in its range, and a few hosted families have other axes (fonts.md, Italics and
variable axes), such as Archivo at 125 % or Fraunces' optical size.

- **Model** (`TextElement`, `.glad` schema 3, no schema change since both are optional):
  - `fontStretch?: number`: the width in percent of the face's normal width, 50–200
    (CSS `font-stretch`); 100 when absent. It is a base-style field a run may override,
    like `fontWeight`, and runs keep it canonical (an override equal to the base drops;
    the base is 100 when absent).
  - `fontVariation?: Record<string, number>`: other axes by their four-letter tag
    (`{ "CASL": 1, "MONO": 0, "slnt": -8 }`), for the whole box. Never `wght`, `wdth` or
    `ital`: weight, width and italic are their own fields.
  - Reading a file drops a `fontStretch` that is not a number from 50 to 200 and every
    `fontVariation` entry whose tag is not four letters or digits or whose value is not
    finite (and those three tags), so nothing else reaches a style attribute.
- **Rendering:** `font-stretch:<n>%` on the box or the run span, `font-variation-settings`
  on the box, and `font-optical-sizing:none` on every box. The canvas, thumbnails,
  PNG/JPG, the PDF page picture, HTML export and web Present all draw through the same
  CSS. SVG export writes `font-stretch` and a `style` with the variation settings. The
  PDF's text layer embeds subsets pinned to the same instance (fonts.md, Exports). A
  family without the axis draws its normal width: browsers do not synthesize widths.
- **PowerPoint** has no width or axis setting: a run whose width is nearer a hosted
  condensed or expanded sibling than its own family's normal width names that sibling
  (`widthFamily` in `@gladoffice/fonts`, with each sibling's width measured on its Latin
  letters: Archivo → Archivo Narrow 81 %; Barlow → Barlow Semi Condensed 88 % or Barlow
  Condensed 74 %; PT Sans → PT Sans Narrow 81 %; Roboto → Roboto Condensed 88 %; Saira →
  Saira Semi Condensed 87 % or Saira Condensed 74 %). Otherwise the
  width is left out, like `fontVariation`, without a notice: the text keeps its family
  and weight and only its width changes. A PowerPoint import sets neither field.
- **Editing:** the text toolbar's **Weight and width** popover, beside Bold, has a Weight
  slider (100–900, the family's hosted range when it is a GladOffice font) and a Width
  slider (the family's hosted width range, in percent). Both style the selection while
  editing, else the whole box, like the size and letter spacing. For a family without a
  hosted width axis the popover says "This font has no width axis" instead of the Width
  slider. `fontVariation` has no control yet: templates and the AI set it.
- **AI** (owner decision, 2026-10-25): `updateElement` and `addElement` take `fontStretch`
  (50–200) and `fontVariation` (axis tags, never `wght`, `wdth` or `ital`) on text boxes,
  and `setRichText` runs take `fontStretch`, checked as a file's are (`text/axes.ts`).
  The fields are listed in the `elements` guide topic, so the manifest does not grow.
- **Keeping content** measures text with the canvas 2D font shorthand, which has no
  percentage widths: a box with a width is measured at its normal width (a known limit).
- **Templates:** the validator accepts `fontStretch` (50–200) only in a family hosted with
  a width axis, within its range, and `fontVariation` only with axes the family hosts,
  within their ranges; template runs may set `fontStretch` besides a family and weight.
  A saved design gets warnings instead of errors.
- **Motion:** `axis-morph` and `axis-lens` (motion.md, 9.3) will animate these fields;
  the model and the rendering are ready for them.
- **Acceptance:**
  - `font width and axes reach the text CSS of the box and its runs`
  - `a file's font width and axes are kept when valid and dropped otherwise`
  - `runs keep font width canonical`
  - `svg export writes font-stretch and variation settings`
  - `html export declares italic and width faces`
  - `pptx export names a hosted width sibling or leaves the width out`
  - `the validator checks font width and axes against the hosted axes`
  - `the AI sets font width and variable axes within the file ranges`
  - `the weight and width popover styles the box and has no width without an axis` (E2E)
  - `a wide Archivo headline exports to PDF in the wide face` (E2E)

### Text highlight (Slides P3)

- A run's `highlight` (schema 3, run only like `href`) paints a colour behind its text:
  the text toolbar's Text Highlight Color offers PowerPoint's fifteen colours and No
  Color, on the selection while editing or on whole boxes. PowerPoint's
  `<a:rPr><a:highlight>` imports and exports as it.
- **Acceptance:** `a highlighted run round-trips as <a:highlight>`.

### Comments (Slides P3)

- **Model (schema 3):** `Page.comments` — `id`, `author`, `text`, `at` (ISO time), `x`
  and `y` (page px, where its badge sits). Which comment of the file each one is
  (PowerPoint's author id and index) stays in the import's source map, not the document.
- **Comments pane** (a panel tab, with the slide's count): the slide's comments, oldest
  first, with author and time (in the app's language, following a live switch); a box
  to post a new one (Ctrl/⌘+Enter or Post), and Delete on each. The author name is asked
  once and kept in this browser. New Comment in the element and slide menus opens the
  pane with the box focused; a comment made with an element selected sits at the
  element's corner. The presenter view's clock also uses the app's language.
- **Canvas:** a small badge per comment at its place, on the canvas only (thumbnails,
  the show, print and exports leave them out); clicking it opens the pane.
- **PowerPoint:** classic comments (`ppt/comments/commentN.xml` and
  `ppt/commentAuthors.xml`) import and export; saving onto the original adds new comments
  and deletes removed ones, and leaves the others as they are. A comment's position
  (`p:pos`, 1/576 inch) maps to page px both ways.
- **Acceptance:** `comments round-trip through PowerPoint`, `a comment is posted and
deleted in the pane` (E2E), `a comment's time follows the app language, live`.

### Find and Replace (Slides P3)

- **Ctrl/⌘+F** opens Find, **Ctrl/⌘+H** Find and Replace (PowerPoint's keys): a bar over
  the canvas searches every text of the document, text boxes, grouped text and table
  cells, page by page. Enter and Shift+Enter (or the arrows) go to the next and previous
  match: its page opens and its element is selected. Match case and Whole words only.
- **Replace** changes the match shown, which takes the style of the run it starts in
  (a match across runs leaves the other runs' styles alone), and moves on to the first
  match after the new text; **Replace All** changes every match the same way, as one
  undo step, and says how many.
- **Acceptance:** `finds in text boxes and table cells, with match case and whole words`,
  `replaces one match keeping its run style, or all of them`, `a match across runs keeps
the style of every other run in the box`, `replace all across a run boundary keeps the
styling`, `after Replace the next match shown is after the replacement`, `find and
replace across the slides` (E2E).

### Context menus (Slides P2)

- **Elements:** PowerPoint's order: Cut, Copy, Paste; the element's own commands (Edit
  Text, Change Shape, Edit Points, table commands); Group or Ungroup; the four order
  commands; Save as Image (the selection alone, cropped, as a PNG through the host's
  save); Link; Replace and Crop Image; Set as Default Shape; Size and Position (the
  toolbar's Position popover); Format (the toolbar's Effects popover); Flip; Center; New
  Comment; then Copy and Paste Style, Duplicate, Lock and Delete.
- **Edit Points (shapes):** the shape's outline becomes its own path
  (`ShapeElement.path`, absolute M, L, C, Q and Z in the 0 0 100 100 viewBox; arcs become
  curves) with a handle on every vertex. Dragging a vertex moves it with the curve
  handles that touch it (a closed outline's start and end move together); Esc, Enter or
  a click elsewhere ends, one undo step; Undo ends it too, and every later edit is its
  own undo step again (so is an edit after a drag the system cancelled). PowerPoint: the
  path saves as custom geometry. Acceptance: `undo during Edit Points closes its gesture,
so later edits are undo steps`, `a drag cancelled before it moved still ends, so its
gesture closes`.
- **Set as Default Shape:** `ArtboardDocument.defaultShape` keeps the shape's fill,
  outline and shadow; shapes inserted afterwards take them. PowerPoint: the theme's
  `objectDefaults/spDef` (solid fill, outline colour and width) imports and exports;
  a deck whose default did not change keeps its theme part as it was.
- **Slide background:** Paste, Select All; Ruler, Gridlines and Guides (Add Vertical and
  Add Horizontal Guide while guides show); New Slide, Layout, Reset Slide, Duplicate and
  Delete; Format Background; New Comment; then Resize, Present and All Commands.
- **Text being edited:** Cut, Copy, Paste, Bold, Italic, Underline, Bulleted and
  Numbered list, Link, Select All. Menu items never take the focus, so the text keeps its
  selection. Paste reads the clipboard; where the browser refuses, a toast names the
  paste key.
- **Acceptance:** `context menus follow PowerPoint's order, and text has its own` (E2E),
  `edit points moves a vertex with its curve handles`, `edit points saves as custom
geometry`, `set as default shape styles the shapes inserted after it`, `the default
shape round-trips through PowerPoint`, `the slide background menu follows PowerPoint's`,
  `guides round-trip through PowerPoint`, `moved guides are written to p15:sldGuideLst
too`, `removing every guide removes p15:sldGuideLst too`, `guides drag, snap and drag
off` (E2E).

### Picture and texture fill (Slides P3)

- **Model (schema 3):** `ShapeElement.fillImage`, shaped like a page's background picture
  (`src`, `mode` stretch or tile, `tile` size in page px, `transparency` 0–1), drawn
  inside the shape's outline instead of `fill`.
- **The Image or texture menu** (shape toolbar): Insert image (a file, stretched),
  Stretch or Tile, Transparency, Remove. Textures are made in the fill picker's Texture
  tab (Shades and procedural textures, below); the eight fixed textures this menu had
  (canvas, denim, paper, sand, marble, granite, cork, wood) are gone, and documents that
  use them keep their pictures.
- **Drawing:** an SVG pattern clipped to the outline: stretched over the shape's box, or
  tiled from its top left at the tile size; the SVG export the same.
- **PowerPoint:** `<a:blipFill>` in `spPr` imports as `fillImage` (stretch, or tile with
  its scale; offsets and alignment are approx) and exports through
  `setElementImageFill`, with `alphaModFix` for transparency and the tile's scale.
- A shape has one fill at a time: choosing a solid colour or a gradient removes a
  picture or pattern fill.
- **Acceptance:** `picture and texture fills round-trip through PowerPoint`, `a picture fill draws as a pattern in the SVG export`, `a solid or
gradient fill replaces a picture or pattern fill`.

### Shades and procedural textures (Design, Website & App, Slides)

**Shades** (palette ramps; the idea from uilianks/pxl `shades`, MIT, see NOTICE).

- **Maths** (`utils/ramp.ts`, `makeRamp(color, steps)`): 5 to 9 steps (default 7) worked
  out in OKLCH, so the steps are perceptually even. The colour itself is one step, exactly
  (the middle one; with an even count the one just below the middle). Darker steps run
  down to L 0.3 × the colour's L but not below 0.16 (a colour darker than L 0.2: half its
  L), lighter steps up to L 0.97 (a colour lighter than 0.95: 80 % of the way to white),
  in equal OKLCH lightness steps on each side. The hue turns towards cool (OKLCH hue 264,
  blue) in the shadows and towards warm (hue 85, yellow) in the lights, up to 24° at the
  ends, the shorter way round and never past the target. Saturation, the chroma against
  the most sRGB holds at that lightness and hue, rises in the darks (×1.25 at the darkest,
  at most 1) and falls in the lights (×0.35 at the lightest); a grey stays a grey. A step
  is clamped to sRGB by lowering its chroma at the same L and hue (a binary search), then
  written as `#rrggbb`, darkest first.
- **Model:** `ArtboardDocument.ramps?: ColorRamp[]` (`{ base, colors }`, at most 8; a new
  ramp of the same base replaces the old one, the oldest goes first). Elements use the
  steps as plain colours; nothing links an element to a ramp. Kept by the `.glad` file;
  PowerPoint gets the colours the elements use.
- **Colour picker:** under the solid colour, **Make shades from this colour** with a step
  count (5, 7, 9) adds the ramp of the picked colour to the document (one undo step);
  **Shades** lists the document's ramps, one row each, and a step picks that colour.
- **Design panel:** a **Shades** section after the items, before Layout: the document's ramps (a step
  colours the selection: a shape's fill, a text's colour, a line's colour), each with a
  remove button, and **Make shades from the selection** (the selected element's colour;
  disabled with nothing coloured selected).
- **AI:** `makeRamp {color, steps?}` (design catalog, group `format`) adds the ramp and
  answers with its colours in the record (`colors`), darkest first.

**Procedural textures** (the idea from uilianks/loom, MIT, see NOTICE: fields on a torus,
so every tile is seamless by construction).

- **Kinds** (10, `textures/index.ts` `TEXTURE_KINDS`): `paper` (paper grain), `fibre`
  (fibrous paper), `concrete`, `linen` (linen and canvas weave), `wood` (wood grain),
  `metal` (brushed metal), `noise` (film grain), `terrazzo`, `halftone` (dots on a
  45° screen), `riso` (risograph grain).
- **Model:** a texture is a tiled picture fill that remembers how it was made:
  `BackgroundImage.texture?: TextureSpec` = `{ kind, seed (integer 0–9999), scale
(0.25–4), contrast (0–1), colors?: [ink, ground], blend: 'normal' | 'multiply' |
'overlay', opacity (0–1), base }`. `src` is the finished tile (a PNG data URL), `mode`
  is `tile` and `tile` is 256 × scale × the design scale px, so every renderer, export and
  importer that knows picture fills draws a texture with no texture code of its own. It
  sits on a shape (`ShapeElement.fillImage`, frames and sections included) or a page
  (`Page.backgroundImage`).
- **Generator** (`textures/procedural.ts`, its own lazy chunk; also synchronous for Node,
  `textureTile(spec, size = 256)`): periodic value noise (lattice indices taken modulo the
  period, an integer number of cells across the tile), fractal sums of it with doubling
  periods, periodic cells (jittered points on a wrapped grid, the nearest of the 3 × 3
  neighbours), ridged noise and wrapped strokes; every field is a function of the tile
  coordinates on a torus, so the left column continues the right one and the top row the
  bottom one. A field gives each pixel a mark strength m in 0–1; contrast scales it
  (m × 2 × contrast, clamped). The colour of a mark is mix(ground, ink, m) (absent
  `colors`: white to black, "tinted", so the blend tints it with `base`). The result is
  mix(base, blend(base, mark), opacity), with blend normal (the mark), multiply or
  overlay (the W3C formulas). `base` is the shape's solid fill or the page's colour when
  the texture is made (white for a gradient); `transparent` gives a translucent tile, the
  blend ignored: tinted marks are black at alpha m × opacity, two colours are the mark
  colour at alpha opacity. m is quantised to 16 levels and the tile is a
  4-bit indexed PNG (`tRNS` when translucent) at level 9, small and compressible
  (under 48 KB at 256 px for every kind). The same spec gives the same bytes; tiles are
  cached by spec.
- **Drawing:** as any tiled picture fill: an SVG pattern in the shape's outline, the page's
  CSS background; PNG, PDF, thumbnails and the video export draw the same markup.
- **PowerPoint:** `<a:blipFill>` with `<a:tile>` at the tile's scale (Picture and texture
  fill); `texture` is not written, so a texture comes back as a tiled picture of the
  same size and pixels.
- **HTML export:** a page's texture is its CSS `background-image` (the PNG data URL) with
  `background-repeat: repeat` and `background-size` the tile size; a rectangle with a
  texture (no shadow) is a CSS-tiled `<div data-fill-tile>` in its box (its SVG keeps only
  the outline); other outlines keep the SVG pattern. No script is added.
- **The fill picker's Texture tab** (shape fill and page background; `pickers/
TexturePicker.svelte`): the ten kinds as live thumbnails drawn with the current
  settings, then **Colours** (Tint, from the fill, or Two colours with Ink and Ground and
  the colour picker for the one chosen), **Blend** (Normal, Multiply, Overlay), sliders
  for **Scale**, **Contrast** and **Opacity**, **Shuffle** (a new seed) and **Remove
  texture**. Opening the tab makes paper grain with the defaults (seed 1, scale 1, contrast
  0.5, tinted, multiply, opacity 0.6); choosing another kind keeps the other settings;
  Two colours switches to normal at opacity 1, with the ground the fill and the ink its
  darkest shade, and Tint back to multiply at 0.6. A slider drag is one undo step. On a
  page the texture is the background picture; another fill tab removes the texture.
- **Stylepick's ground textures** (`deco: 'texture'`, stylepick.md 5.8.7) stay the small
  SVG tiles in a colour role; their marks are drawn again one tile away on every side,
  so they are seamless too.
- **Acceptance** (`utils/ramp.test.ts`, `textures/procedural.test.ts`,
  `pptx-artboard/tests/fills.test.ts`, `export/html/html.test.ts`): `a ramp's lightness
rises step by step`, `a ramp keeps the colour itself as its middle step`, `shadows turn
cool and lights warm`, `ramp steps stay in the sRGB gamut`, `the darks are more saturated
than the lights`, `every texture tiles seamlessly left to right and top to bottom`,
  `a texture is the same for the same seed and differs for another`, `a texture tile is a
small indexed PNG`, `a translucent base gives a translucent tile`, `a texture fill
round-trips through PowerPoint as a tiled picture at its scale`, `a texture exports to
HTML as a CSS-tiled background with no script`, `makeRamp adds a ramp and answers with
its colours`.

### Pattern fill, group fill and bevel (Slides P3)

- **Pattern fill (schema 3):** `ShapeElement.fillPattern` (`preset`, PowerPoint's
  `ST_PresetPatternVal`, `fg`, `bg`), drawn instead of `fill`, which keeps the foreground.
  An SVG pattern of the preset's 8 × 8 cell (`utils/patterns.ts`, the masks the slide
  renderer uses) at 12 px, PowerPoint's 8 device pixels at 96 dpi; the SVG export the same.
- **The Fill color popover** (shape toolbar) has Solid, Gradient and Pattern: PowerPoint's
  48 patterns in its order, then Foreground or Background and the colour picker for it. A
  pattern replaces a picture fill; a solid or gradient colour replaces the pattern.
- **Group fill:** a shape with `<a:grpFill/>` takes its group's fill on import (the engine
  resolves it); groups are written flattened, so the child keeps that fill.
- **Bevel (schema 3, approx):** `ShapeElement.bevel` (`width`, `height` in px, `preset`,
  PowerPoint's `ST_BevelPresetType`), drawn as a band of the bevel's width inside the
  outline, lit from the top left and shaded to the bottom right; the import report says
  `shape.bevel`. Every preset draws the same band.
- **PowerPoint:** `<a:pattFill prst>` with `fgClr` and `bgClr` both ways; `<a:sp3d><a:bevelT
w h prst>` both ways (written with a straight-on `scene3d`).
- **Acceptance:** `pattern fills round-trip through PowerPoint in their two colours`, `a
shape with <a:grpFill/> takes its group's fill`, `a top bevel draws as a lighting
gradient and round-trips`, `a pattern fill draws PowerPoint's 8 × 8 cell in its two
colours`, `the fill popover sets a pattern fill` (E2E).

### Themes (Slides P3)

- **Design › Themes** (the page toolbar of a deck): eight themes (Office, Ocean, Sunset,
  Forest, Berry, Terracotta, Royal, Earth), each a colour scheme and a heading and body
  font pair (Office keeps PowerPoint's Calibri Light and Calibri; the others use
  self-hosted families). The current one is marked.
- **Applying a theme** (one undo step, `applyTheme` in `utils/theme.ts`) sets
  `doc.theme` and, on every slide and master page: each colour equal to one of the old
  theme's slots becomes the new theme's colour for that slot; text in the old heading
  font, and title placeholders, take the new heading font; text in the old body font,
  and the other placeholders, the new body font. Tables (text, borders, cell fills and
  runs), charts (series, points, chart area), pattern fills, glows, bullet colours and
  run highlights follow too, as they do in Recolor. Other colours and
  fonts stay.
- **PowerPoint:** the slide master's theme part (`clrScheme` and `fontScheme`'s Latin
  fonts) imports as `doc.theme`; the colour scheme's name is read unescaped, as text.
  Export writes `doc.theme` into the new deck's theme;
  saving onto the original rewrites the masters' theme parts only when the theme
  changed (`patchThemeXml`).
- **Acceptance:** `a theme recolours theme colours and swaps theme fonts on every
slide`, `a theme recolours tables, charts, pattern fills, bullets, glows and highlights`, `the deck theme round-trips through PowerPoint`, `saving keeps the theme part
unless the theme changed`, `a colour scheme name with an ampersand keeps its spelling
through saves`.

### WordArt (Slides P3)

- **Twelve WordArt styles** (`text/wordArt.ts`): fill, outline and shadow combinations in
  the deck's theme colours (Dark 1, Light 1, Dark 2 and the accents, with tints and
  shades), PowerPoint's gallery as far as text boxes draw it; the outline and shadow
  follow the text size. Gradient text fills, bevels, glow and reflection on text are
  not part of them.
- **Insert › WordArt** (the Text panel) adds "Your text here" in the heading font at
  80 px, centred, in the chosen style, ready to type over. **WordArt Styles** (the text
  toolbar) restyles the selected boxes: the colour replaces the runs' own.
- **PowerPoint:** the box's outline is every run's `<a:ln>` and its shadow the box's
  `outerShdw`, both ways (an outline all runs share imports as the box's).
- **Text warp:** `TextElement.warp` (`preset`, PowerPoint's `prstTxWarp` name, and its
  `adj`; schema 3). Arch up, arch down, circle (and their pour forms), wave 1, wave 2,
  wave 4 and double wave draw the text along their line, stretched over it (an SVG
  `textPath`; `text/warp.ts`), on the canvas and in the SVG export; the in-place editor
  shows the text unwarped. The 28 envelope presets (plain, stop, triangles, chevrons,
  rings, curves, cans, inflates, deflates, fades, slants, cascades) stretch each
  paragraph over the box's width between the preset's top and bottom lines
  (ECMA-376's presetTextWarpDefinitions, `data/ooxml-warps.ts`), glyph by glyph: each
  glyph is scaled to the band's height at its middle and slanted with it (approx: its
  sides stay straight). Paragraphs share a band from top to bottom; a preset with
  several bands (deflate-inflate, deflate-inflate-deflate, Button: Pour) gives the
  paragraphs to them in turn, so fewer paragraphs than bands leave the last bands empty;
  a band's text spans the band's own width (Button: Pour's middle band is narrower).
  Button sets its paragraphs on its three lines in turn (top arc, middle, bottom arc;
  further paragraphs join the last), glyph by glyph: each glyph turns with its line and
  keeps its size, the text stretched over the line; the top arc's glyphs hang from it,
  the bottom arc's stand on it (approx). Text Effects ›
  Transform (text toolbar) offers PowerPoint's warp gallery, each warp previewed by its
  lines, and No Transform. `<a:prstTxWarp>` imports and exports both ways; a warped box
  keeps its size.
- **Acceptance:** `twelve WordArt styles combine fill, outline and shadow in theme
colours`, `a WordArt style restyles the whole box`, `a WordArt outline and shadow
round-trip through PowerPoint`, `arches, circles and waves draw along their path`,
  `a warped box draws its text on a textPath in the SVG export`, `WordArt warps
round-trip through PowerPoint`, `envelope warps stretch each glyph between the preset's
lines`, `the button sets its paragraphs on its three lines`, `the poured button keeps
each band's text inside the band`, `an envelope warp exports its glyphs, each with its
own transform`, `the
Transform gallery warps WordArt` (E2E).

### Shape Styles (Slides P3)

- **Model:** `ArtboardDocument.theme` (schema 3): the deck's colour scheme (`dk1`, `lt1`,
  `dk2`, `lt2`, `accent1`–`accent6`, `hlink`, `folHlink`) and fonts (`major` for headings,
  `minor` for body text); absent = Office's (`utils/theme.ts`).
- **The Shape Styles gallery** (shape toolbar): seven styles (colored outline, colored
  fill, colored fill with a light outline, subtle, moderate (a gradient), intense (a thick
  light outline and a shadow), dashed outline) in Dark 1 and the six accents of the
  deck's theme. A style replaces the shape's fill, outline and shadow
  (`utils/shapeStyles.ts`).
- **Acceptance:** `shape styles combine theme fills and outlines, dashed included`, `a
style replaces the fill, outline and shadow`.

### Gradient variations (Slides P3)

- **The colour picker's Gradient tab** (fills that take a gradient) shows PowerPoint's
  Light and Dark Variations of the colour it opened with, each in four directions (down,
  right, up, left): a light variation runs from a 60 % tint to the colour, a dark one
  from the colour to a 50 % shade (`gradientVariation` in `utils/fills.ts`).
- **Acceptance:** `gradient variations run light and dark in four directions`.

### Shape outline (Slides P3)

- **Model (schema 3, shapes):** `strokeGradient` (a `GradientFill`; `stroke` keeps its
  first stop for what draws one colour), `strokeCap` (`flat`, `round`, `square`),
  `strokeJoin` (`round`, `bevel`, `miter`; round when absent) and `strokeCompound`
  (`dbl`, `thickThin`, `thinThick`, `tri`; single when absent).
- **The Border popover** (shape toolbar): colour or gradient, width, dash, and
  PowerPoint's Compound type, Cap type and Join type.
- **Drawing:** a gradient outline paints the stroke with the gradient; caps and joins are
  SVG's; a compound line is the stroke cut into PowerPoint's bands by a mask (double: two
  thirds, triple: three fifths; thick-thin and thin-thick draw as double, approx).
- **PowerPoint:** `<a:ln>` with `<a:gradFill>`, `cap`, `<a:round>`/`<a:bevel>`/`<a:miter>`
  and `cmpd` import and export as these. Lines and connectors take `strokeCompound` too
  (template-semantics.md, Visual styles), and their `cmpd` round-trips the same way.
- **Acceptance:** `gradient outlines round-trip through PowerPoint`, `compound, cap and
join round-trip through PowerPoint`.

### Drawn and compound lines (stylepick step 3)

The renderers for the fields of template-semantics.md › Visual styles: `strokeKind` with
`strokeParams` on shapes and lines (connectors included), and `strokeCompound` on lines.

- **Compound lines:** a line or connector with `strokeCompound` draws as a shape's
  outline does (Shape outline above): the stroke cut into bands by a mask
  (`compoundBands`), arrowheads and other ends plain.
- **One geometry module:** `utils/drawn.ts` (pure, no DOM) turns the stroke's path in the
  element's px (a line's segment between its ends, a connector's route, a shape's outline
  or its preset's own line, a custom `path` with open curves; curves flattened), the kind,
  the parameters, the width and the element id into filled pieces painted in the stroke
  colour, each piece one `<path>` with the nonzero rule. Every renderer uses it: the
  canvas, the slide rail, thumbnails, PNG, PDF and HTML (all the Svelte renderer), the
  SVG export and the PowerPoint export, so they look the same. The plain stroke is not
  drawn then; fill, line ends, shadow and effects are unchanged. A gradient outline draws
  in `stroke` (its first stop). Without `strokeKind` every renderer writes exactly what it
  wrote before.
- **Parameters** (each 0–1; absent `strokeParams`: the kind's defaults below):
  `wobble` how far the path wanders from where it should run (up to about half the width
  plus 2 px, in long waves); `pressure` how much the width swells and thins along the
  line; `grain` the texture: rough edges, breaks, specks of paper showing, and yarn's
  twist (more grain, tighter twist); `taper` how far brush, woodcut and crayon narrow to
  their ends (other kinds ignore it); `segment` the stitch length relative to the width,
  stitch only: `width × (1 + 11 × segment)`, 0 a continuous thread. The realistic kinds
  below read the same five numbers their own way (Realistic kinds).
- **Kinds** (defaults as wobble, pressure, grain, taper, segment):
  - `hand-drawn` (0.5, 0.3, 0, 0, 0): one pen line, round ends, wandering in long waves,
    the width varying a little; the ends overshoot slightly, and a closed outline does
    not close exactly: its end runs past its start, a little outside it.
  - `yarn` (0.3, 0.2, 0.5, 0, 0): a twisted soft strand: slanted plies parted by thin
    diagonal grooves; grain sets how tight the twist is, wobble makes the plies uneven and
    the strand wander.
  - `stitch` (0.2, 0, 0, 0, 0.3): a running stitch: stitches of the segment's length with
    gaps of about two thirds of it, each a little tilted and fuller in the middle; a closed
    outline fits a whole number of stitches. Segment 0: one continuous thread.
  - `chalk` (0.2, 0.3, 0.6, 0, 0): a dry stick: jagged edges, short breaks and specks of
    paper inside the line, all from grain; blunt ends.
  - `woodcut` (0.3, 0.6, 0.4, 0.6, 0): carved: straight-cut facets along each edge, chips
    notched into them (grain), the width stepping with pressure, ends cut to points (taper).
  - `brush` (0.2, 0.7, 0.2, 0.7, 0): an ink stroke whose width swells and thins with
    pressure, tapered ends (the end longer than the start), dry-brush streaks in the tail
    (grain).
  - `crayon` (0.2, 0.3, 0.6, 0.3, 0): waxy: finely rough edges, small streaks of paper
    tooth along the line (grain), slightly translucent (85 %), ends narrowed by taper.
- **Realistic kinds** (owner decision, 2026-10-20): sixteen kinds that look like real
  thread, cord and hardware lying on the page, drawn in layers of shading from the one
  stroke colour. The width is the thread's or cord's thickness (a bead's diameter, a
  link's wire); some kinds draw wider than it, by their footprint (`DRAWN_FOOTPRINT`,
  × width: 1 for the seven kinds above). Defaults as wobble, pressure, grain, taper,
  segment; footprint last:
  - `machine-stitch` (0.05, 0.3, 0.4, 0.2, 0.22; 1): a lockstitch: even short stitches
    with a needle hole at each end and a fine twist.
  - `sashiko` (0.4, 0.2, 0.3, 0.35, 0.4; 1.6): a hand running stitch: long stitches and
    gaps of uneven length, each a little higher or lower, soft fuzzy cotton.
  - `back-stitch` (0.15, 0.3, 0.4, 0.3, 0.28; 1.4): stitches end to end sharing their
    holes, a continuous line pinched where they meet.
  - `darning` (0.15, 0.3, 0.3, 0.25, 0.3; 7.2): a woven band: warp threads across it in
    the stroke colour, five weft rows along it in the tint, over and under in turn;
    `segment` sets how far apart the warps are, `width × (1 + segment)`.
  - `topstitch` (0.05, 0.35, 0.6, 0.2, 0.2; 6.2): denim topstitching: two parallel rows
    of heavy twisted stitches.
  - `saddle-stitch` (0.05, 0.4, 0.2, 0.2, 0.18; 1.6): waxed, slanted stitches over
    slanted diamond punch holes, as on leather.
  - `stem-stitch` (0.15, 0.3, 0.1, 0.3, 0.3; 1.6): three-strand floss, each slanted
    stitch overlapping half the one before: it reads as a twisted cord.
  - `cross-stitch` (0.1, 0.3, 0.2, 0.25, 0.33; 4.6): separate crosses of two-strand
    floss, the top arm over the bottom one; `segment` sets the cross's size.
  - `blanket-stitch` (0.1, 0.3, 0.3, 0.25, 0.2; 5.2): a thread along the edge with legs
    into the inside (left of the path's direction; on a closed outline always inward),
    the edge thread over the legs' tops; legs shorten where the outline turns tightly
    inwards so they never cross.
  - `jute` (0.3, 0.4, 0.8, 0, 0.4; 2.4): three-ply rope, mottled and hairy.
  - `cotton-cord` (0.15, 0.4, 0.15, 0, 0.55; 2.2): soft three-ply rope with round plies
    and few hairs.
  - `braid` (0.1, 0.35, 0.15, 0, 0.2; 2.2): a flat herringbone braid with flecks in the
    tint.
  - `wire` (0.5, 0.7, 0, 0, 0; 1.5): metal wire: a hard specular line, a cast shadow,
    slight kinks (wobble).
  - `beads` (0.05, 0.5, 0, 0, 0.1; 1.3): round beads on a string, the width their
    diameter, cycling through the stroke colour, its tint and its shade; `segment` sets
    the gap between beads.
  - `chain` (0, 0.5, 0, 0, 0.4; 4.6): face-on and edge-on links in turn, the width the
    links' wire; `segment` sets the link length, `width × (4 + 4 × segment)`.
  - `zipper` (0, 0.4, 0.3, 0, 0.3; 6.8): a tape in the shade with two interlocking rows
    of teeth in the stroke colour; `segment` sets the tooth pitch,
    `width × (1 + 2 × segment)`.

  Their parameters: `segment` is the repeat: a stitch's length
  `width × (2 + 8 × segment)` (the stitch kinds; blanket stitch its leg spacing), a
  rope's or braid's lay pitch `width × (0.6 + 1.2 × segment)`, and as listed above for
  darning, beads, chain and zipper; `wobble` the hand's irregularity (stitch length,
  angle and height, a rope's wander, a wire's kinks; machine-made kinds default low);
  `grain` the fibre texture (hairs, fuzz, mottling, twist-mark contrast); `pressure` how
  far the line stands off the page: the shadow's offset
  `(0.3, 0.45) × width × (0.5 + pressure)` and its alpha `0.12 + 0.24 × pressure`;
  `taper` how much a stitch's thread narrows where it enters the cloth (stitch kinds
  only).

- **Layers:** the geometry is a list of layers, `{ tone, alpha, pieces, paths }`,
  painted in order (a tone may come back: a cross's top arm, darning's over-crossings
  and stem stitch's second family are later layers). Tones are mixed from the stroke
  colour when painting, never stored: `body` the stroke colour, `shade` 42 % of the way
  to black, `tint` 55 % of the way to white, `shadow` and `hole` black, `highlight`
  white. Body and tint are always opaque; shadows, holes, highlights and twist marks are
  translucent (alpha below 1), a rope's dark core and plies are opaque shade. The seven
  kinds above are one opaque body layer, drawn byte for byte as before.
- **No overlap in translucent layers:** PowerPoint fills each piece on its own, so two
  overlapping pieces of a translucent layer would darken twice. Translucent shapes are
  built not to touch: a stitch's shadow, holes and highlights stay inside its own
  stretch; a continuous line's shadow (back stitch, stem stitch, darning, ropes, braid,
  wire, zipper tape) is one silhouette band per run; a cross's shadow is one cross
  outline; where shapes interlock their shadows are separate layers (blanket stitch's
  edge band and its legs, a chain's edge-on and face-on links, a zipper's tape and
  teeth), each layer free of overlaps. Bands built at different heights (darning's weft
  rows, the zipper tape's weave) are apart by construction. A last check drops any piece
  of a translucent layer that would still overlap an earlier one (in practice a few at
  tight corners). No polygon library.
- **Light** comes from the top left of the page and does not turn with the element: the
  shadow falls to the bottom right and highlights face the top left whatever the
  element's rotation and flips (the geometry is computed in the element's own space with
  the light turned back by its rotation and flips; the rotation is rounded to whole
  degrees). A group's own rotation is not taken into account.
- **Level of detail** depends on the width only: below 1.6 px only the opaque layers
  (body, tint, opaque shade); below 2.6 px those and the shadow; from 2.6 px everything
  (holes, twist marks, highlights, hairs).
- **Corners:** stitches are straight chords between their holes, so corners need
  nothing; the band-like kinds (ropes, braid, darning, topstitch, blanket stitch, cross
  stitch, zipper, chain) round the path's corners to at least half their footprint so
  their plies and teeth never fold. Closed outlines fit a whole number of stitches,
  crosses, beads, links (an even number) and teeth; ropes, braid and wire match their
  lay and kinks at the seam. Open lines start and end on a whole stitch or repeat.
- **Selection** stays the element's box; a drawing may reach past it (the canvas does
  not clip it).
- **Widths:** each kind is drawn for 1–12 px (any width works; the realistic kinds up
  to 16 px). Specks, streaks and
  grooves need room: below 2.5 px a line shows its texture through its edges and breaks
  only.
- **Dashes:** `strokeStyle` stays the dash pattern. A drawn line's dashes follow its
  width: `dashed` dashes of `3w + 4` with gaps of `2w + 3`, `dash-dot` the same dash, a
  dot and gaps of `1.5w + 2`, `dotted` round dots of diameter `w` every `2w + 3` px. The
  path wanders as one line and is then cut, each dash drawn in the kind (a brush dash is a
  tapered dab). A stitch's own stitches replace the pattern; with segment 0 it takes the
  pattern as its stitches. The realistic kinds are their own pattern: they ignore
  `strokeStyle` and `strokeCompound`.
- **Drawn compound lines:** with `strokeCompound` each band the mask would keep is its own
  drawn line, offset from the centre line, over the same wandering path.
- **Determinism:** the noise comes from a fixed PRNG (mulberry32) seeded with a hash
  (FNV-1a) of the element id, never stored; numbers are rounded to 0.01 px. The same
  document renders byte for byte the same every time; a copy of an element (a new id)
  draws a little differently.
- **Cache:** the geometry is cached per element (key: id, path, kind, parameters, width,
  dash, compound, and for the realistic kinds the rotation and flips; the last 2000), so
  the canvas, the rail and the exports compute it once. A page of 200 drawn lines stays
  interactive; a realistic kind draws a 1000 px line at 6 px in a few milliseconds.
- **PowerPoint:** a drawn line exports as a freeform (`a:custGeom`, one `a:path` per piece)
  filled with the stroke colour (alpha for crayon and opacity), no outline, editable in
  PowerPoint; its box is the line's box grown evenly to hold the drawing, so it turns about
  the same centre. A shape with a drawn outline exports as a group of the shape (its fill,
  no outline) and that freeform. A realistic kind exports one freeform per layer, filled
  with the layer's mixed colour (`a:alpha` for its alpha), grouped (`p:grpSp`); with a
  shape the group holds the shape and the layers. Never a picture: a drawing over 6000
  points (all layers together) first drops layers, in this order, until it fits:
  highlights, translucent shade (twist marks), holes, shadows; the body, tint and opaque
  shade are never dropped. What is left over 6000 points is simplified
  (Ramer–Douglas–Peucker, tolerance doubled from 0.25 px) until it fits. Import brings a
  freeform back as a plain freeform shape and a group of them as a group of freeform
  shapes (the kind is not recovered). Compound lines keep `cmpd`.
- **Picking a kind:** the shape outline popover (Border) and the line toolbar have a
  Line kind list: Plain and the 23 kinds. Picking one sets `strokeKind` and drops
  `strokeParams` (the kind's defaults apply); Plain removes both. With a realistic kind
  the dash style and the compound type are disabled.
- **Templates:** the validator accepts every kind and warns (never fails) when a
  template gives a realistic kind a dash style or a compound type, which it ignores.
- **Word pages** (`docx-page.ts`): a drawn shape or line is never a plain rectangle or
  rule; it goes into the page picture.
- **Acceptance:** `drawn geometry is the same for the same element id`,
  `drawn geometry differs between element ids`,
  `every drawn kind draws lines, rects, ellipses and open paths at 1 to 12 px`,
  `stitch segment sets the stitch length and 0 draws a continuous thread`,
  `taper narrows brush ends`, `dashed drawn lines are cut into dashes`,
  `drawn compound lines draw one stroke per band`, `drawn geometry is cached per element`,
  `200 drawn lines generate within budget`, `plain strokes render unchanged without
strokeKind`, `drawn lines and outlines export to SVG as filled pieces`,
  `compound lines draw as bands`, `a drawn line exports to PowerPoint as a freeform`,
  `a shape with a drawn outline exports as a group of the shape and its outline`,
  `the seven original kinds draw what they drew before layers`, `the seven original
kinds export what they exported before layers`, `every realistic kind draws lines,
curves, rects and ellipses in layers at 1.2 to 16 px`, `no two pieces of a translucent
layer overlap`, `the level of detail follows the width`, `light stays at the top left
of the page whatever the rotation and flips`, `closed outlines fit whole repeats`,
  `realistic kinds ignore dashes and compounds`, `tones are mixed from the stroke colour`,
  `a drawing over budget drops layers in order before simplifying`, `a realistic kind
generates a 1000 px line within budget`, `a realistic drawn line exports as a group of
one freeform per layer`, `a line kind picked in the outline popover draws in layers`.

### Changing design items (Design and Slides)

Owner decision, 2026-10-20: restyling a whole document at once ("apply a style") is
abandoned; its results were judged ugly. In the editors the user changes **one design
item at a time**, independent of any style: colour (a palette), fonts (a pairing), lines
and borders, shapes and frames, icons, charts, photos (a treatment) and motion. Texture
and ornaments are not offered. Layout is the editor's existing Change layout (another
template's layout, the content kept: Templates panel, Keeping content). A style id stays
only as the template gallery's filter (Style picker, below). The editor's side of
stylepick's item engine: the engine (`@gladoffice/stylepick/engine`) writes one or more
items into a document; the editor finishes what needs a browser (fonts, measuring, icon
geometry) and commits the result as one undo step. The code is in
`packages/artboard/src/restyle/`.

- **Items.** `DESIGN_ITEMS` (`packages/artboard/src/types.ts`): `colour`, `fonts`, `lines`,
  `shapes`, `icons`, `charts`, `photos`, `motion`; `DesignItem` is one of them. Artboard
  defines them itself: it never imports stylepick (stylepick.md §5.7).
- **Record** (`ArtboardDocument.design`, template-semantics.md, Design items):
  `{ items, version, photoColour? }`, the option id of each item the user chose (only
  those), the item data's version, and `photoColour: true` once photos take the palette's
  colour. Absent: no item chosen, the template's own values ("As designed").
- **Service** (`restyle/service.ts`): the host passes a `DesignService` in the editor
  context (`ArtboardEditorContext.design`), as it passes the template library. Its types
  mirror the engine's structurally:

  ```ts
  type DesignItems = Partial<Record<DesignItem, string>> // item → option id
  interface DesignApplyOptions {
    pages?: number[] // 0-based; absent: every page and master
    photoColour?: boolean // photos take the colour (default: the record's)
  }
  interface DesignApplied {
    doc: ArtboardDocument
    refit: string[] // texts whose fonts changed: fitted again
    reicon: string[] // icons whose recipe changed: geometry and picture made again
  }
  interface DesignService {
    apply(
      doc: ArtboardDocument,
      items: DesignItems,
      options?: DesignApplyOptions,
    ): Promise<DesignApplied>
  }
  ```

- **The engine** (stylepick.md §5.9, its ownership table):
  `applyItems(doc, choice, { pages?, previousColour?, current?, photoColour? })` with
  `choice = { [item]: { id, values } }` (the `values` of `optionPath(item, id)`) writes
  only the properties the given items own, never texture, ornaments, layout or another
  item's properties. `previousColour` is the values of the recorded colour option
  (`optionPath('colour', doc.design.items.colour)`); `current` the values of the other
  recorded options, so a colour change repaints card shadows, icon tints and chart series
  by the roles those items name. Either is omitted when nothing is recorded or the file
  cannot be read. It merges the given ids into `doc.design.items`, removes an old
  `doc.style`, reports `refit` only for fonts and `reicon` for icons and colour, and writes
  a deck's theme when colour or fonts change.
- **One adapter.** `apps/web/src/stylepick-engine.ts` is the only module that knows the
  engine's API. `createEngine(read).applyItems(doc, items, options)` reads each chosen
  option's file once (`optionPath`; an unknown option is an `Error` naming it) and those of
  the document's other recorded items, passes them as `previousColour` and `current`, and
  calls the engine.
  `apps/web/src/style-service.ts` wraps it as the editors' `DesignService`, loaded on the
  first change, never with the editor. The data is stylepick's static files
  (stylepick.md 5.8.11) beside the template files, in their `stylepick/` folder (the
  template site's in template-site mode, the build's own `templates/stylepick/`
  otherwise, `/templates/stylepick/` on dev servers; `apps/web/config/stylepick-data.ts`).
- **Applying** (`editor.applyDesign(items, options?)`): an open text edit, crop or Edit
  Points session ends first (its own undo step). Then, before anything is committed:
  1. `apply` on the current document;
  2. the `refit` texts' faces load (`loadTextFonts`, keep/measure.ts: each family and its
     script fallbacks, then `document.fonts.load` for the text they draw); ids that are
     not text (a table whose cells changed font) are skipped;
  3. each `refit` text is fitted again **from its nominal sizes** (`refitText`,
     keep/fit.ts): the cached `fontScale` and `lnSpcReduction` are cleared, a box that
     shrinks on overflow takes the largest of PowerPoint's shrink steps whose text fits
     its own height, and a box that grows with its text takes the measured height; width,
     `autofit` and `autoHeight` never change, so ten font pairings and back give the sizes
     one gives. Vertical and multi-column text is left to the canvas (`checkTextFit`).
     Without a canvas to measure with (unit tests, the CLI) the scales are cleared;
  4. the `reicon` icons get their geometry again (`regenerateIcons`) and a new `src` (an
     icon whose geometry is not found keeps its markup and still takes its new colour);
  5. one commit: unchanged pages and elements keep their identity (only what changed
     redraws), and a change that changed nothing makes no undo step.

  If the document changed while the change was loading (the user typed), it runs again on
  the new document (at most three times; then nothing is applied). Slide Master view
  refuses it. The selection keeps the elements that still exist.

- **Whole document or some pages:** without `pages` the items apply to every page and
  master and are recorded. With `pages` (the Design panel's previews) only those pages
  change, masters are skipped, and the document keeps its own record and deck theme.
- **Photos.** Choosing a photos option also turns `photoColour` on (a photo treatment is
  filters and recolour, which the engine writes only with it); the record keeps it.
- **Decks:** a deck's theme follows the colour and fonts items; the engine writes it (only
  for the whole document). PowerPoint export writes `doc.theme` as the deck's theme
  (`writeTheme`).
- **Back to the template's design** (Design panel): the engine cannot take items off, so
  the template the document was made from (`ArtboardDocument.template`) is applied again
  keeping the content (Keeping content, every page, as the Templates panel's "Apply to
  every page"), and in the same commit `doc.design` is removed (and a deck's `theme`, which
  the items wrote; templates carry none): one undo step. A template that cannot be loaded
  leaves the document as it is, with a notice. When the template is unknown (a blank
  document, an opened file, a PowerPoint deck) or there is no library, the action is
  disabled (`aria-disabled`) with a tooltip that says why.
- **Reset design** (`editor.resetDesign(ids = selection)`; the element context menu under
  Copy style and Paste style, and the command palette) makes the selected elements on the
  current page, and every element inside a selected group, follow the document's design
  again: `custom` is removed (every look property, `runs`, and `generated`, `chart`,
  `rows`, `adjust`: `LOOK_KEYS` of utils/custom.ts; a picture chosen by hand stays), the
  recorded items are applied to that page alone (`apply(doc, doc.design.items, { pages:
[current page] })`), and only the selected elements (by id, their subtrees whole) are
  taken from the result; everything else, the masters and the record stay. `refit` and
  `reicon` are cut to those elements. Locked elements are skipped. Without recorded items
  there is nothing to follow: the command is disabled (the menu item greys, the palette
  hides it); the menu lists it only with a design service, and without the Design panel
  only on a document with recorded items.
- **AI:** `restyle_design {items?, palette?, mode?, font?}` (agent-editors.md): `items`
  (design item → option id) runs the same path as Applying, committed as one step of the
  run, so "Undo run" undoes it with the user's own undo; the palette and font apply after
  it. Unknown items, unknown options (the engine's message, with up to 16 of that item's
  options when the host has the picker data) and a host without a design service reject
  the call. `write_content` on a document with recorded items applies them to the written
  pages (agent-editors.md, Design items and the AI).
- **Where it comes from** (`apps/web/src/stylepick-entries.ts`): `loadEngine` is
  `() => import('./stylepick-engine')`, one chunk loaded on the first change, never in
  the initial JavaScript or the template catalogue index's chunk
  (`tools/check-web-build.mjs`, at most 42 KB gzip). The preview worker bundles no engine:
  the page loads the adapter, then sends the worker its chunk's URL and the data folder
  (`{ type: 'engine', url, data }`) and the worker imports that same file.
- **Acceptance** (`packages/artboard/src/restyle/restyle.test.ts`, with a fake engine):
  `changing an item is one undo step with its refit and icons`, `only the chosen item is
recorded and the rest of the record stays`, `refit and reicon ids reach the fit and the
icon regeneration`, `fonts of the refit texts load before the text is measured`, `the pages
option reaches the engine and keeps the document's record`, `ten font pairings and back fit
text as one does`, `refit skips table ids and fits text copies like other texts`,
  `refitting from nominal sizes clears the cached scale when the text fits`, `a growing box
takes its measured height and a fixed box keeps its own`, `a change that changes nothing
makes no undo step`, `an edit during a change is kept and the item applied to it`, `Slide
Master view refuses a change`, `choosing a photo treatment turns photo colour on`, `reset
design clears custom only for the selection and re-applies the recorded items to it`,
  `reset design is unavailable without recorded items`, `the menu offers reset design
without the Design panel only on a document with recorded items`; apps/web
  (`apps/web/tests/stylepick-engine.test.ts`, `style-service.test.ts`): `the adapter reads
the chosen options and passes the recorded colour as the previous colour and the other
recorded items as current`, `an unknown option is an error naming it`, `the design service
loads the engine once, on first use`. End to end (`e2e/web/design-panel.spec.ts`, Chromium, real
  data): `colour, then fonts, then lines change a template one undo step each`, `back to the
template's design restores it in one undo step`, `change layout from the Design panel opens
the templates`.

### Start blank in a style (Design and Slides)

Owner decision, 2026-11-02: the one place a whole style still dresses a document (Changing
design items above retired it for documents being edited). A blank document the app starts
from the style site's Start blank in this style (shell.md, Deep links: `?format=&style=`)
opens already in the style, as its starting state: nothing to undo, and the first save asks
where, as for any new document.

- **The blank.** The editor's own blank of the format's size and kind (`DesignBlank` with
  `style`), its first page on the Title Slide layout as a new presentation's is, whatever the
  kind: the empty title and subtitle placeholders show the style's fonts and colours.
- **The style.** The host's design service dresses it (`DesignService.startBlank(doc, style)`,
  `packages/artboard/src/restyle/service.ts`; artboard never imports stylepick): the engine
  adapter (`apps/web/src/stylepick-engine.ts`, `styleBlank`) reads the style's own option of
  every item from its bucket (`stylePath`, stylepick.md 5.8.13), each option's values
  (`optionPath`), and calls the engine's `styleBlank`: places for the style's ornaments, then
  the whole style written as `applyStyle` writes it (the page's ground, the texture, the
  ornaments, the placeholders' fonts and colours, the design record of its eight design items,
  the colour scheme, and a deck's theme). The Design panel then shows those items as the
  document's own.
- **Failure.** A style the data does not know, or data that cannot be read, leaves the plain
  blank (no notice).
- **Acceptance**: `a blank in a style starts dressed by the design service, and a plain blank when it fails` (`packages/artboard/src/mount.test.ts`), `a blank document takes the whole style: ground, texture, ornaments, fonts
and colours`, `the ornaments go where the style has pieces: corners first, then a frame, an
edge or a divider`, `a style's bucket names its own option of every item`
  (`packages/stylepick/tests/engine-blank.test.ts`); end to end
  `/new?format=poster&style= opens a blank poster in the style` (`e2e/web/deep-links.spec.ts`)
  and the style site's `Start blank → poster opens a blank poster in the style's palette and
fonts` (`e2e/styles-site/styles-site.spec.ts`).

### Design panel (Design and Slides)

The left rail's **Design** panel (after Templates; a bottom tab on phones), shown when the
editor has a design service and the picker data (`StylePickerService`, Style picker
below: the panel reads `optionsFor`, `optionName` and the preview worker from it). Code:
`packages/artboard/src/components/panels/DesignPanel.svelte`.

- **Back to the template's design** at the top (Changing design items); disabled with its
  reason when the template is unknown.
- **One section per item**, in the order colour (label "Color"), fonts ("Font pairing"),
  lines ("Lines and borders"), shapes ("Shapes and frames"), icons ("Icon style"), charts
  ("Chart style"), photos ("Photo treatment"), motion ("Motion"). Each row names the item
  and its current option (`optionName(item, id)`), or "As designed" when the document
  records none. One section is open at a time; an open section lists the item's options
  from `optionsFor(item, { items: doc.design?.items })` (the current option first, then by
  popularity), 24 at a time with **Show more**, each drawn as the current page with just
  that option applied (Live previews, below) and named; the current one is marked.
  Choosing one runs `editor.applyDesign({ [item]: option })` on the whole document, one undo
  step; while it runs the options are disabled. A failure says "The design could not be
  changed.". In Slide Master view the options are disabled and not previewed.
- **Layout**, last: "Another template's layout; your content stays." and **Change layout**,
  which opens the Templates panel, where choosing a template offers Apply to every page
  (or slide) keeping the content (Keeping content). No engine is involved.
- There is no style, no picker, no favourites and no "Also change pictures" in the
  editors any more; Reset design stays a command (Changing design items).
- **Live previews** (`stylepicker/previews.ts`): a worker
  (`apps/web/src/style-preview.worker.ts`) holds the engine;
  `@gladoffice/artboard/style-previews` is its DOM-free protocol: `{ type: 'doc', doc,
value }` sends a document once (the client keeps the last 32 and tells the worker to
  `drop` older ones), `{ type: 'apply', id, doc, look, pages }` asks for those pages with
  `look` = `{ design: items }` (`applyItems` with `pages`, which skips masters; a photos
  option with photo colour) or, for the gallery until its rework lands, a whole style
  `{ id, items? }`; answered by `{ type: 'applied', id, pages }` or `{ type: 'failed', id,
message }`, one at a time in the order asked; `{ type: 'cancel', id }` drops a request
  not yet started (an option scrolled away). The client caches answers by document, look
  and pages. Previews are drawn small with the canvas renderer (`PageThumbnail`), their
  fonts requested as the gallery's cards request theirs; no text is refitted. The worker
  imports the engine's chunk at the URL the page sends and finds the engine in it by
  `createEngine`: the chunk's own exports, or the engine's namespace among them when the
  build shares the chunk with other modules (`moduleWith`).
- **Bundles.** Nothing in the initial JavaScript or the editor's first load: the picker
  data and the engine load when the panel first opens (quality.md, Budgets).
- **Acceptance** (`packages/artboard/src/components/panels/DesignPanel.test.ts`):
  `the Design panel is hidden without a design service or picker data`, `the Design panel
lists the eight items with their current options`, `an option applies just its item in
one undo step`, `options come current first and show more on demand`, `back to the
template's design re-applies the source template keeping content in one undo step`,
  `back to the template's design is disabled without a source template`, `change layout
opens the Templates panel`, `the preview worker answers each request with the asked pages
in order`, `a cancelled preview request is never applied`, `a document is sent to the
worker once`, `a design look previews one item through applyItems`, `the worker finds the
engine module in its chunk, named or as a shared namespace`.

### Light and dark colours (Design and Slides; exported websites and apps)

Owner decision, 2026-10-28 (Alpha): exported websites and mobile apps carry a light and a dark
colour scheme; the exported page follows the visitor's system and has a small toggle. Other
kinds (decks, posters, documents) export one scheme, but any document can be turned dark (or
light) in one step in the editor. Pictures are ignored: they are sample content the user
replaces, and only colours switch.

- **The model.** `doc.colorScheme?: { light, dark, shown?, map? }` (`packages/artboard/src/types.ts`):
  each set gives the eight colour roles of stylepick (`ground`, `surface`, `text`, `muted`,
  `primary`, `accent`, `accent2`, `line`, stylepick.md 4.2) as `#rrggbb`; `shown` is the set
  the document's own colours are written in (absent: `light`). A file without it loads and
  saves as before; its scheme is worked out when needed (below) and stored only when the user
  changes it.
- **Where a scheme comes from.** A recorded colour option (Design panel › Color) is the
  scheme: `applyItems` with a colour choice writes `colorScheme` from the option's two sets,
  `shown` the set most pages use (ties: light). Otherwise the engine works one out from the
  document's own colours by role (stylepick.md 5.10): the roles of the shown set from what
  the document uses, the other set derived from them, readable at WCAG AA. The editor asks
  the host's design service (`DesignService.scheme(doc)`); artboard never imports stylepick.
- **Swapping colours** (`packages/artboard/src/utils/scheme.ts`, pure): each colour of the
  shown set's roles, wherever it is in pages, masters and the deck theme (fills, gradient
  stops, strokes, text and run colours, tables, charts, shadows, generated icons), becomes the
  same role of the other set; alpha is kept. Where a colour is decides which roles it can
  stand for: a text's ink (its colour, run and bullet colours) text, muted, primary, accent,
  accent2 or ground; a card's or ground's fill (and the page background) ground or surface;
  any other fill ground, surface, primary, accent, accent2 or line (a gradient's stops are
  its fill's colours, never inks; so is a nav link's chip, the pill or block of motion.md 9.30
  that its glyphs lie on: a fill that carries text, owner decision 2026-11-02, g30864). Two
  roles with one colour:
  the first in that order wins. So a band filled with the text colour, or a card in an accent
  colour, is not a role and stays. Pictures, clips, QR codes and colours inside a picture
  never change, and neither does anything that lies on what stays (`keptElements`): an
  element whose backdrop (the topmost picture or clip painted before it that holds it whole,
  or at least half opaque shape that holds its centre; a cut-out's box is mostly not
  picture, so a text beside its subject is not on it) is a picture, a fill that is not a
  role colour (that fill stays too, as does a gradient that stays), a role whose colour is
  dark (or light) in both sets (white text on an accent that stays dark), or an element
  that keeps its colours; on the page itself, when the page background stays.
- **Every other colour** (owner decision, 2026-11-01; the website QA scan found nav hovers,
  hover fills, borders and greys left as they were, pale on pale in the other scheme): a
  colour not tied to a role, on what does not keep its colours, follows the scheme's
  **lightness curve** (`otherColour`, `utils/scheme.ts`). In OKLCH, the roles `ground`,
  `surface`, `line`, `muted` and `text` give points (L in the shown set, L in the other);
  those that keep one order (ground to text) make a piecewise linear curve, extended past
  its ends with the end segments' slope and clamped to 0–1. A colour keeps its hue, chroma
  (within sRGB) and alpha and takes the curve's L, in proportion to how neutral it is: all
  of it up to chroma 0.04, none from 0.12 (a vivid colour stays itself, as an accent does).
  So a pale grey on a dark page becomes a dark grey on the light one, a border keeps its
  place between ground and text, a translucent dark tint becomes a light tint, and a
  gradient's stops, shadows, nav-state accents and hover fills move with everything else.
  A hover fill's colour is paired apart from the element's ink (as a fill, written even when
  it stays), so a label whose hover is its own colour keeps the readable hover of 9.32 in the
  other scheme; the fill a button draws for its label (`data-for`) takes the label's pairs,
  not the button ground's (QA scan 3, E4).
  A shadow's colour moves only where it darkens (a shadow stays a shadow); the page's own
  colour is a role's or stays. A role's colour where it stands for no role stays itself. A
  gradient whose stops were all light (or all dark) and would come out split, because some
  stops stayed as they were (a role the same in both sets), stays on one side: those stops
  take the curve all the way, whatever their chroma.
- **Readable in both** (`readableTexts`, `utils/scheme.ts`): after the swap, every text that
  does not keep its colours is checked against the colour behind it (its backdrop's fill
  and texture over what lies under that, as the design critic measures, stylepick.md
  5.10; on a gradient, every stop; text on a picture is skipped): an ink below AA (4.5:1, 3:1 for large text) in the
  other set, where it met AA in the shown one, or below its shown contrast where it did not,
  moves in OKLCH lightness away from that colour, keeping its hue, until it passes. An
  active nav link's glyphs are measured on its chip as drawn (`navInk`: the text's colour
  where it reads on the chip, else white or near black), so a chip keeps its text's contrast
  without its ink moving. Hover fills and nav-state accents are held to the same (motion.md,
  9.32).
- **Written out** (owner decision, 2026-11-01: like a design tool's variable modes, both
  values explicit): `colorScheme.map` holds the other set's colours of a document, once:
  per page id, per element id (`''` the page background), per kind (`text`, `fill`,
  `panel`), each shown colour (`#rrggbb`) → its colour in the other set, roles, every other
  colour and the readable fixes alike. `schemeColourMap(doc, scheme)` (`utils/scheme.ts`) works
  it out as the web export would (each page's hovers made readable, then `pageInScheme`
  paired with the shown page, `schemePairs`); it is pure and deterministic (keys sorted), for
  the template batch that writes it into each website and app template (template-semantics.md,
  Light and dark). The web export works the pairs out and lays a written map over them
  (`withStoredPairs`): the map's colour wins where it holds one, and a colour it does not hold
  (an element added or recoloured since it was written) is the live conversion's; for a
  document as it was written the two are the same. A document made from a template takes
  the template's scheme with the map under the document's new page and element ids
  (`docFromTemplate`). A file keeps it when every key and value is `#rrggbb` (other entries
  dropped). **Use these colors** and editing a swatch drop it: it is the old sets' map.
- **Textures** (owner decision, 2026-10-28): a procedural texture (`texture` on the page's
  `backgroundImage` or a shape's `fillImage`) moves with the colour under it, the page
  background or the shape's fill (a gradient's first stop). When that colour u becomes u',
  each colour c of the texture's settings (`base` and both `colors`) keeps its place between
  u and black, or white, per sRGB channel, alpha kept: c' = u' × c / u when c ≤ u, else
  1 − (1 − u') × (1 − c) / (1 − u). A grain that darkens a light paper darkens the dark one
  as much in proportion: marks stay on their side of the ground, never move towards the
  other scheme's text, and nothing clamps. Kind, seed, scale, contrast, blend and opacity
  stay, and the tile is the same marks in the new colours (`retintTile`: the PNG's palette
  rewritten, the bytes `textureSrc` makes for the new settings). Swapping back gives the
  texture back within rounding. The designed scheme's tile is never touched. A
  tile that is not the generator's 4-bit indexed PNG is dropped in the other scheme (the
  plain colour shows). A picture fill without `texture` (a photo, a fixed grain picture) is a
  picture: when it is at least half opaque, what lies on it keeps its colours, on a page and
  on a shape alike.
- **Design panel › Light and dark** (after the items, before Shades): **Preview** Light /
  Dark shows the canvas in that scheme without changing the document (a view state, not
  saved, not an undo step); the eight role swatches of the previewed set, each a colour
  input; **Use these colors** writes the previewed set into the document (one undo step,
  `shown` becomes that set; a deck, poster or document is dark from then on). Editing a
  swatch while previewing changes that set's value: in the shown set the document's colours
  of that role change too, in the other set only the record (one undo step each). For a
  website or app a note says "Exported websites and apps switch between light and dark with
  the visitor's setting.". In Slide Master view the section is disabled.
- **Web export** (Website & App design › Export): a website's or app's pages write each role
  colour of the shown set as `var(--gc-<role>)` by the same rules (CSS `color` is an ink,
  everything else a fill; the elements that keep their colours stay literal), in inline
  styles, SVG paint (`fill`, `stroke`, `stop-color`, `flood-color` move from attributes into
  the element's style, where variables work) and the page's CSS; a translucent one is
  `color-mix(in srgb, var(--gc-<role>) <alpha>%, transparent)`. A texture whose tile differs
  in the other scheme (Textures, above) is written twice: the page's tile layer, a CSS-tiled
  box or an SVG pattern's picture carries `data-gc-set="<shown set>"`, a copy with the other
  tile `data-gc-set="<other set>"`, and the scheme CSS hides (`display: none`) the one whose
  set is not in effect, by the same media query and `data-theme`. `:root` holds the light set
  and `color-scheme: light dark`; `@media (prefers-color-scheme: dark)` on
  `:root:not([data-theme="light"])` and `:root[data-theme="dark"]` hold the dark set. Every
  other colour that differs between the schemes (Every other colour, Readable in both) is
  written per element as `var(--gc-x<n>)`, a variable whose two values are the colour in
  each set, held in the same places as the roles' (`schemePairs`: the element's colours in
  the shown page against the same element in the other, `pageInScheme`). A round toggle
  (sun and moon drawn in `currentColor`, its label "Switch between light and dark" in the
  document's language) sets `data-theme` and keeps the choice in
  `localStorage['gladoffice-color-scheme']`, every access in try/catch; a script in the head
  applies a stored choice before the first paint. The toggle never covers the page (owner
  decision, 2026-11-01: it was fixed at the bottom left, 36 px, over text at 320 px): it
  sits in a row of its own after the page, `.gc-scheme-row`, in the colours of the page's
  footer (the fill of the lowest shape that spans the page's width and reaches its bottom,
  else the page background; the icon in that footer's text colour, else black or white,
  whichever reads), so it reads as the end of the footer, at the row's end (right, left in
  a right-to-left language), a 44 × 44 px tap target with 8 px around it. The script sets one
  attribute and never sizes or lays out anything (exports never use JavaScript for layout).
  Without a scheme (the editor's service could not work one out) the page is written as
  before. Decks, designs and an app's overview page carry no scheme. `exportHtmlFiles(doc,
kind, { scheme })`: the editor passes the document's scheme or the one the service works
  out. A text that keeps its colours for the picture it lies on, at a breakpoint where that
  picture is hidden or placed in flow (a hero photo above its text on a phone), is on the
  page's ground there: from that breakpoint its colour is written as its role's variable, so
  the other scheme draws it as the page draws its text (QA scan 4, E10; `flow.test.ts`: `a text
kept for its picture follows the scheme where the picture leaves it`).
- **Acceptance** (`packages/artboard/src/utils/scheme.test.ts`): `a scheme map sends each role
colour of the shown set to the other set, the first role winning a shared colour`,
  `swapping the scheme repaints role colours everywhere and keeps alpha and other colours`,
  `swapping to the other set and back gives the document back`, `pictures and QR codes keep
their colours`, `editing a role of the shown set repaints the document, of the other set
only the record`, `what lies on an accent as light or as dark in both sets keeps its
colours`, `what lies on a picture or on a colour of its own keeps its colours`, `a texture
follows the colour under it in the other scheme and the designed tile stays`, `what lies on
a picture fill keeps its colours`, `the colour map written out is what the export works out,
the same every time, and is dropped when the sets change`, `a .glad file keeps a colour map
of #rrggbb pairs and drops the rest`, `a neutral colour outside the roles follows the lightness
curve and a vivid one stays`, `a text that met AA in the shown set meets it in the other`,
  `a gradient stays on one side and the text on it reads against every stop`, `a .glad file keeps its scheme, drops a malformed one and opens without one`. (`packages/artboard/src/export/html/scheme.test.ts`): `a website export
writes role colours as variables with both sets`, `the dark set applies by
prefers-color-scheme and by data-theme, and a light choice wins over a dark system`, `SVG
paint attributes become styles that use the variables`, `colours not tied to a role follow
the lightness curve as variables`, `nav-state accents, hover fills and borders take the other
scheme's colours`, `a written colour map is used in place of the live conversion`, `the toggle is a 44 px button in a row after the page, in the footer's
colours`, `a texture is written in both schemes and each shows only in its own`, `the toggle keeps the choice and survives a storage that throws`, `decks and
designs export without a scheme or toggle`. (`DesignPanel.test.ts`): `previewing dark shows
the dark colours without changing the document`, `a swatch edited while previewing dark
changes only the dark set in one undo step`, `use these colors rewrites the document in one
undo step`. End to end (`e2e/web/export-color-scheme.spec.ts`, Chromium): `an exported
website follows the system scheme and its toggle switches and remembers it`, `an exported
website's page texture switches with the scheme`. (`textures/procedural.test.ts`): `a
retinted tile is the tile the generator makes for the new colours`.

### Style picker (template gallery)

"Choose a style" is only the template gallery's Style filter (owner decision, 2026-10-20;
shell.md, Home › Templates › Gallery filters): it lists every style, the ones the templates
in scope have first (owner decision, 2026-10-21: browse all styles now), and never
restyles anything. The editors do not open it (Design panel above); the
gallery shows every template as designed.

- **Services.** Artboard never imports stylepick. The host passes a `StylePickerService`
  (the gallery's `stylePicker` prop, and `ArtboardEditorContext.stylePicker` for the
  Design panel's data), typed after stylepick.md §7.1:

  ```ts
  interface StylePickerService {
    browse(locale: string): Promise<StyleBrowse> // §7.1 browse data of that language
    searchDocs(locale: string): Promise<{ id: string; terms: string[] }[]> // §7.1 search data
    pictureUrl(name: string, options?: { thumb?: boolean }): string
    prompt(
      style: string,
      options: { lang: string; purpose: 'user' | 'ai'; kind?: StylePromptKind },
    ): Promise<string>
    previews?(): StylePreviewService // live previews of design options; created on first use
    stylePage?(style: string, locale: string): string // the style's page on the style site
  }
  ```

  `StyleBrowse` is §7.1's `browse(file)`, one language: `listStyles()`, `categoryTree()`,
  `facetDefs()`, `recommend`, `similar`, `optionsFor(item, current?: { id?, items? })`
  (the current option first; without a style id the rest by popularity), `optionName(item,
id)` and `startSession(seed)`. A facet region is a UN M49 sub-region
  `{ id: '030', name, codes }`; a style matches when one of its `regions` is in `codes`.
  `apps/web/src/style-service.ts` builds the services over the adapters, the only modules
  that know stylepick's API: `stylepick-engine.ts` (Changing design items) and
  `stylepick-picker.ts`, which reads `browsePath(locale)` and, on the first search,
  `searchPath(locale)` from the same `stylepick/` data folder as the style files (a
  language without its own file reads English) and hands them to `browse` and
  `searchDocs`. Acceptance (apps/web): `the picker reads its language and falls back to
English`, `every build has the picker service, its data loaded only when asked`.

- **Picker** (`StylePicker.svelte`, loaded on demand): a dialog (full screen on phones)
  for the gallery's Style filter. `counts` (style id → its number of templates among those
  the gallery's other filters keep) orders what it lists: every style, each card showing
  its count, All styles (its first tab) by count, most first, then the styles without
  templates (count 0) in the catalogue's order. Choosing a style without templates shows
  the gallery's empty result. The first choice, **Any style**,
  is the default and clears the filter (`onPick(undefined)`). The lists as tabs (Recommended, All
  styles, Favourites, Recently used), search over `searchDocs(locale)` (prefix and fuzzy,
  names first as they are typed, the template search's tokenizer; Search, below), the category tree and
  the facets (era, region, use, complexity, the eight temperament axes), the style cards,
  Not sure?, and the per-viewer favourites and recently used lists (localStorage, every
  access in try/catch). Only the rows near the viewport are in the DOM
  (`stylepicker/virtual.ts`).
- **Search** (owner decision, 2026-11-09: one search across the gallery, the picker and the
  style site). A style's search document (stylepick.md §7.1) holds its names, all its
  keywords, the words of its tags and the names of its family and sub-category in the
  user's language, then the same in English and its aliases. A query expands through the
  template search's lexicon the same way (`search/expand.ts`, shared with
  `templateSearch.ts`): each query word or phrase also matches the English concepts it
  stands for and their words in the languages loaded, so the Chinese for "humor" finds a style
  whose data says only the Chinese for "funny". The gallery hands the picker its lexicon shards
  (`lexicon(query)`, the same shards a template search of the query loads, `searchCatalog`);
  without it the picker searches its documents as they are. Exact hits come first (the
  names as typed, then the index's hits for the query as typed); the hits only a synonym
  finds follow. Acceptance (`packages/artboard/src/stylepicker/search.test.ts`): `the
picker finds a style by any of its keywords, tag words and category names`, `a synonym
from the lexicon finds a style whose data has only another word for it`, `exact hits rank
above synonym hits`; with the real data (apps/web): `the Chinese for funny finds rage-comic in the picker`.
- **Style card** (owner decision, 2026-11-03: simpler cards; `StyleCardView.svelte`). Exactly
  three rows: the style's two or three pictures (drawn whole at 3:2, never cropped); its
  name; and a row of small controls: its number of templates, **More like this** (an icon
  button, the style's similar styles), the favourite toggle (a star icon button, outline when not a favourite, filled when one,
  `aria-pressed`, "Add to favorites" / "Remove from favorites") and **Details**, a link to the
  style's page on the style site (styles-site.md) in the interface language when the style
  site has it, else English (`/styles/<lang>/<id>`, English `/styles/<id>`), which opens in a
  new tab (`target="_blank" rel="noopener noreferrer"`; it is our own origin but another
  app), titled "Open the style page in a new tab". The host gives the link
  (`StylePickerService.stylePage?(style, locale)`; without it there is no Details link).
  Anywhere else on the card chooses the style: the card is a container (a list item) whose
  choosing control is a real `<button>` stretched over the whole card under the other
  controls (no button inside a button); the choosing button, More like this, the star and
  Details are each a tab stop, the choosing button works with Enter and Space, has the tooltip
  "Choose this style" (`title`) and the accessible name "Choose the style <name>", and carries
  `aria-current` when it is the chosen style (owner, 2026-11-03). Pointer cursor on every
  control, theme tokens only. There is no magnifier, no picture lightbox, no description
  bar and no Copy prompt in the picker (all removed, owner decision, 2026-11-03).
  Acceptance (`packages/artboard/src/stylepicker/card.test.ts`): `a style card has its
pictures, its name and a row of count, More like this, favourite and Details`, `clicking the
card body chooses the style and its controls do not`, `the card chooses with Enter and Space
and each control is its own tab stop`, `Details opens the style page in the interface language
or English in a new tab`.
- **Favourites shared with the style site** (owner decision, 2026-11-03). The app and the style
  site are one origin in production (`gladoffice.com/` and `gladoffice.com/styles/`), so both
  keep the viewer's favourite styles in one localStorage entry,
  `localStorage['gladoffice-style-favourites']`: a JSON array of style ids, newest first,
  without repeats (`@gladoffice/ui/style-favourites`, used by `StyleLists` and by the style
  site; every access in try/catch; a broken entry reads as none). A change in one tab shows
  in the other open tabs and windows of the origin (the `storage` event), and within a page
  in every control at once (a same-window event). Acceptance
  (`packages/ui/tests/style-favourites.test.ts`): `favourites are one list of style ids,
newest first, without repeats`, `a broken or blocked storage reads as no favourites`, `a
change in another tab or this page reaches every listener`; end to end
  (`e2e/web/style-favourites.spec.ts`, Chromium, the app and the style site on one origin):
  `a style favourited in the gallery is a favourite on the style site and the other way round`,
  `Details opens the style page in a new tab`, `clicking a style card's body chooses the style`.
- `StylePickerService.prompt(style, { lang, purpose: 'user' | 'ai', kind? })` stays for the AI
  tools (Design and Slides agents): `apps/web/src/stylepick-prompt.ts` loads through
  `stylepick-entries.ts` only on the first request, reads `promptPath(style, lang)` from
  the same static data folder and returns `stylePrompt` (stylepick.md §8.1). Unsupported
  languages use the entry's English fallback and language note; missing styles fail.
  Every site language reads its own data bucket (stylepick.md §8.1, Style data translations).
  Acceptance: `the prompt adapter reads the requested language, purpose and kind`,
  `the prompt adapter composes a German prompt from the German data bucket`,
  `the prompt adapter uses English with a language note and rejects missing prompts`.
- **Acceptance:** `style search finds styles by name and keyword in any language`, `style
search matches CJK names by part of a word`, `a style name matches as it is typed, before
the index` (apps/web, real data), `favourites and recent lists survive a storage that
throws`, `recently used keeps the last 24, newest first, without repeats`, `a sub-category
of the tree filters by its full path`, `facet filters keep styles of the category, era,
region, use, complexity and temperament`, `only the rows near the viewport render`,
  `person pictures are never square-cropped`, `the Style filter lists every style, those in
scope first with counts, and Any style clears it`
  (`packages/artboard/src/gallery/filters.test.ts`); end to end
  `e2e/web/style-picker.spec.ts` and `e2e/web/template-filters.spec.ts`.

### Library pictures (Design and Slides)

The image library (stylepick.md §6; the records and the browser index:
packages/templates/IMAGES.md §12). Owner decision, 2026-10-20: pictures no longer follow a
style in the editors (there is no style to follow); the library ranks the **Suggested**
pictures of Replace image. The template gallery does not use it: its cards show the
templates as designed.

- **Service.** The template library carries the image library (`TemplateLibrary.pictures`,
  `@gladoffice/templates` implements it over a module loaded on first use,
  `packages/templates/src/picture-library.ts`, never in the initial JavaScript, the
  editor's first load or the catalogue index):

  ```ts
  interface PictureLibrary {
    /** one choice per slot (null keeps the slot's own picture) */
    choose(
      slots: PictureSlot[],
      style: string,
      options: PictureOptions,
    ): Promise<(PictureChoice | null)[]>
    /** the best `n` pictures for one slot, best first */
    candidates(
      slot: PictureSlot,
      style: string,
      options: PictureOptions & { n: number },
    ): Promise<PictureChoice[]>
    /** a picture's URL; with `thumb` its thumbnail when it has one */
    url(name: string, options?: { thumb?: boolean }): string
  }
  interface PictureSlot {
    width: number
    height: number
    picture?: string // the template picture the slot was made with (`pictureOrigin`)
    text?: 'left' | 'right' | 'top' | 'bottom' | 'center' // where the page's text sits on it
    fullBleed?: boolean // it covers at least 80 % of its page
    styles?: string[] // the template's `styles` (never its `looks`), to find the slot's record
  }
  interface PictureOptions {
    seed: string // the template id: the same template ranks the same way
    similar?: (id: string) => string[] // StyleBrowse.similar(id, 24)
    similarSubjects?: (id: string) => string[] // default: the index's (stylepick's similarSubjects)
    exclude?: string[] // pictures the document shows that are not being chosen again
  }
  interface PictureChoice {
    name: string
    aspect: number
    textSide: string
    thumb: boolean
    reused?: boolean // every candidate was taken: shown a second time, cropped differently
  }
  ```

  **All pictures, Suggested unchanged** (owner, 2026-11-11): the index now holds every
  picture with a kind (IMAGES.md §12). `choose` and `candidates` (Suggested, restyle) see
  only the suggested pictures, as before. `search(query, options)` takes `kinds` (default
  `['picture']` among the suggested, as before; with it, the other kinds and the pictures
  that are not suggested too), and
  `browse({ query?, lang?, kinds?, orientation?, colour?, cutout?, offset, n })` pages
  through every picture for the picture editor's library browser (image-editor.md,
  Image library): the query's words go through the template search lexicon of `lang`
  to English concepts and match subject, style names and aliases, keywords, colour names
  and kind. Acceptance (`src/picture-library.test.ts`, `src/picture-rank.test.ts`):
  `Replace picture Suggested still excludes non-subject kinds`, `search takes kinds and
finds textures and decorations`, `browse filters by kind, orientation, colour and
cut-out and pages in a fixed order`, `a Chinese query finds a picture whose English
keywords match`.

  It loads `library/index.json` and the shards of the given style, of its 24 most similar
  styles and of the slots' styles (IMAGES.md §12, Browser index).

- **Ranking** (`packages/templates/src/picture-rank.ts`, pure, no DOM or worker APIs). A slot
  is filled only when the picture it was made with is a library picture found in the loaded
  shards. For each slot, candidates in tiers (stylepick.md §6): 1 same subject and style;
  2 same subject, similar style (`similar`); 3 similar subject (`similarSubjects`), same
  style; 4 same style; 5 the rest. A **full-bleed** slot takes the style's own scene picture
  first and counts landscape-like subjects as its own subject, first within each tier.
  Excluded: a picture in `exclude` or already chosen, one `pictureFitsSlot` refuses
  (`crop-square-tight` in a slot narrower than 1.3:1), and a cut-out for a slot whose
  picture is not one and the other way round. Within a tier, fitting pictures come first
  (the aspect keeps at least 60 % when cover-cropped; the text side fits), then by the share
  kept, by the position of the picture's nearest style in `similar`, and last by an FNV-1a
  hash of seed and name, so the order is total and the same everywhere. **Reuse** comes only
  when a slot has no unused candidate left (marked `reused`, cropped differently).
- **Slots** (`packages/artboard/src/utils/pictureSlots.ts`, pure): every image with the role
  `picture`, no `deco`, a picture and a `pictureOrigin` (a template's), in page order, its box
  in page coordinates. Its `text` is where the text painted over it sits (the centre of the
  overlapping texts' union against the slot's centre, `center` within 15 %). A picture the
  user chose by hand (`custom` holds `picture`) or replaced with their own is not a slot.
- **Fields.** `ImageElement.picture`: the library picture an image shows, its manifest name.
  `ImageElement.pictureOrigin`: the template picture its slot was made with, so the slot's
  subject stays the template's. `resolveAssetRefs` sets both with the URL; replacing the
  picture with a file or an AI edit of `src` removes both; choosing one in Replace sets
  `picture` and adds `picture` to `custom`; Keeping content carries them with the picture.
  Both are saved in `.glad` (malformed ones are dropped on load), never in PPTX or
  templates. The old `ArtboardDocument.stylePictures` is dropped on load.
- **Replace image › Suggested.** With a image library, the image toolbar's Replace
  opens a menu: Upload image, and **Suggested**: the 12 best `candidates` for the selected
  image as a slot (its `pictureOrigin` or `picture`, box and text side; pictures the
  document shows excluded), ranked by the slot's subject and the **template's real
  `styles`** (the document's `template`, its catalogue metadata's `styles`, read with
  `loadCategory`: the first is the style, all of them the slot's `styles`; the seed is the
  template id), as thumbnails. A document without a known template ranks by the slot's own
  subject alone. Choosing one copies the picture into the document (a data URL) and
  replaces it in one undo step (`setImageSource` with its aspect and name, `picture` added
  to `custom`); when the library cannot load a notice says "Suggested pictures could not
  be loaded.". Without a library the button opens the file dialog as before.
- **Gallery** (its rework): the gallery may fill a card's template with pictures for the
  chosen style (`templateInStylePictures`, `stylepicker/templatePictures.ts`); the editors
  no longer do (a template opens with its own pictures).
- **Acceptance:** `slots are the pictures with a library name, text sides from the text over
them`, `filling replaces src, name, aspect and crop and keeps the frame`, `a reused picture
is cropped differently`, `hand-chosen and uploaded pictures are not slots`
  (`packages/artboard/src/utils/pictureSlots.test.ts`), the ranking's tests
  (`packages/templates/src/picture-rank.test.ts`), `the replace menu suggests pictures ranked
by the template's styles`, `a document without a template still gets suggestions`, `a
library that cannot load says so` (`packages/artboard/src/components/toolbar/StylePictureList.test.ts`).
  End to end (Chromium, `e2e/web/picture-library.spec.ts`): `replace picture suggests
pictures for the template`.

### SVG assets (Design, Slides, Website & App, Video)

Owner decision, 2026-11-14: the Uploads panel has an **SVG assets** button under the
upload button; it opens the SVG assets picker in the panel (a search field over a grid of
thumbnails with names and tags), and choosing an asset places it as an SVG picture, as an
upload is placed (the selected empty placeholder, else a new picture). Animated assets
play and export as every animated SVG picture does; the AI has `svg_asset_search` and
`svg_asset_insert`. The source stays with `FEATURE_SVG` off. Everything is in
[svg-editor.md](svg-editor.md), SVG assets.

### Shape and picture effects (Slides P3)

- **Model (schema 3, shapes and pictures):** `glow` (`color`, `size` px), `softEdge`
  (px) and `reflection` (`size` 0–1 of the height, `distance` px, `transparency` 0–1),
  beside the existing `shadow`.
- **The Effects popover** (shape and picture toolbars) switches each on and sets it:
  Glow (colour, size), Soft Edges (width), Reflection (size, distance, transparency).
- **Drawing:** glow is a coloured drop shadow around the element, soft edges a feathered
  mask, reflection a mirrored copy below the element that fades out. The canvas, the
  show, thumbnails, print and HTML draw them; the SVG export leaves them out (approx).
- **PowerPoint:** `<a:glow>`, `<a:softEdge>` and `<a:reflection>` in the shape's
  `effectLst` import and export as these.
- **Shadow** (`Shadow`, shapes, pictures and text): the offset `x`, `y` and `blur` (px)
  and `color`, plus PowerPoint's `inner` (cast inside the edges) and a perspective
  silhouette: `sx`, `sy` (scale, 1 = 100 %; `sy` below 0 lays it on the ground) and `kx`,
  `ky` (skew, degrees) around `align` (`t`, `b`, `l`, `r`, `tl`, `tr`, `bl`, `br`, `ctr`;
  default `b`). The Effects popover's Shadow section has PowerPoint's presets (Outer 9,
  Inner 9, Perspective 5) and Color, Size (%), Blur, Distance and Angle.
- **Drawing shadows:** an outer shadow at full size is a CSS drop shadow (an SVG
  `feDropShadow` in the SVG export). A scaled or skewed one is the element's silhouette
  in the shadow colour, transformed around its anchor and blurred, under the element;
  an inner one is the inverse of the offset silhouette, blurred and clipped to the shape
  (a picture takes an inset box shadow). Text draws every shadow as a text shadow
  (approx for inner and perspective, which are kept for PowerPoint).
- **Acceptance:** `glow, soft edges and reflection round-trip through PowerPoint`,
  `outer, inner and perspective shadows round-trip through PowerPoint`, `shadow presets
and distance and angle`, `a perspective shadow draws a transformed silhouette`.

### Picture filters (Design, Website & App, Slides)

A picture element has `filters` (`ImageFilters`, `packages/artboard/src/types.ts`):
brightness, contrast and saturate (0 to 200 %, 100 unchanged), blur (0 to 20 px),
grayscale and sepia (0 to 100 %, 0 none) and hue rotate (0 to 360 degrees). The picture's
toolbar has a Filters popover with a slider for each and Reset (`ImageControls.svelte`);
every change is one undoable `updateElements` step. Black and white is grayscale 100. The
AI writes the same field through `updateElement` (owner decision #28, 2026-11-14; ai-eval
proposal 4; agent-editors.md, Design and Slides), in the editor and through the CLI and MCP
`design_apply`, which share the op list.

The canvas draws them as a CSS `filter` on the picture (`imageFilterCss`,
`utils/image-filters.ts`), and each export keeps them:

- PNG, JPEG, PDF and DOCX capture the drawn page, so the filter is drawn in;
- SVG writes the same CSS filter on the `<image>`, and the HTML export keeps it on the
  `<img>`: browsers apply it, and it stays a filter;
- video export draws it frame by frame (Video and animated GIF export);
- PowerPoint has no such filters: the picture goes as a PNG with the filters drawn in by
  the browser's canvas, and is no longer adjustable there (pptx-mapping.md, Export).

### Pictures cut to a shape (Design and Slides)

- **Model (schema 3, optional):** `ImageElement.mask`, a shape id from the shape library
  (`data/shapes.ts`, the ids `ShapeElement.shapeId` takes). No schema bump: a reader
  without it draws the picture as before.
- **Precedence:** a known `mask` wins: the picture's outline is that shape and `radius`
  is ignored. A `mask` that is not a library id is ignored (the outline is the radius
  one), and reading a `.glad` file drops it. With no mask, `radius` works as before:
  corner radius in px, or `'circle'`, the ellipse inside the box.
- **`'circle'` stays its own value** (not an alias of a mask): existing documents,
  templates and PowerPoint's `ellipse` keep `radius: 'circle'`. `mask: 'circle'` draws
  the same outline. The toolbar writes `radius: 'circle'` for the circle.
- **The mask belongs to the box:** the shape is stretched over the element's box at its
  pixel size, with the aspect-aware outline where the shape has one (a pill, an arch).
  The picture's crop (pan, zoom, stretch) and flips move the picture inside the shape,
  never the shape.
- **Drawing** (`utils/mask.ts`, one outline for every renderer): the canvas clips the
  picture with `clip-path: path(…)` in px (Chromium, Firefox and WebKit; it survives the
  DOM snapshot that PNG, PDF, print and thumbnails use). The border
  (`borderColor`, `borderWidth`) is a stroke along the outline, inside it, as wide as the
  border (like the rectangle's CSS border). An outer shadow is a drop shadow of the
  clipped picture, so it follows the shape and is never clipped; a perspective shadow is
  the shape's silhouette and an inner one is cast inside the shape, as for shapes.
  Selection and handles stay on the box. The SVG export clips the picture to the same
  path and draws the border and shadows the same way.
  The responsive web export, where CSS resizes the box, clips with the outline as a
  stretched CSS mask instead (docs/spec/auto-layout.md, CSS export).
- **The Crop to shape menu** (picture toolbar, beside Radius; replaces the Circle crop
  button): None (a rectangle), then a curated grid of shape thumbnails (`MASKS` in
  `utils/mask.ts`): rounded rectangle and circle (written as `radius`), squircle, pill,
  arch, blob, blob 2, blob 3, cloud, droplet, leaf, heart, flower, flower 8, star, seal,
  hexagon, diamond, speech bubble. Choosing a shape sets `mask` and resets `radius` to 0;
  None removes the mask and the radius. Each choice is one undoable edit; the menu is
  buttons reached with Tab and closed with Escape. Typing a radius removes the mask.
- **PowerPoint:**
  - Export writes the picture's geometry in `p:spPr`: `ellipse` for the circle,
    `roundRect` with `adj = min(50000, radius / min(w, h) × 100000)` for a radius, and
    for a mask the geometry a shape with that id writes (its preset with its
    adjustments, else `a:custGeom` with the outline at the element's size). PowerPoint
    mirrors a flipped picture's geometry with it; a flipped picture with a mask other
    than a symmetric preset (ellipse, rectangle, rounded rectangle, diamond) is written
    as the outline mirrored in `a:custGeom`, so it shows unflipped as in the editor.
    The border is the picture's `a:ln`, which PowerPoint draws along that geometry
    (centred on it, where the editor draws it inside: approx). Saving onto the original
    writes a resized picture with a mask again (a frame-only change would let
    PowerPoint stretch the outline, and a pill's or an arch's ends would not stay round).
  - Import: `ellipse` gives `radius: 'circle'`; `roundRect` gives its radius in px, or
    the `pill` mask at adj ≥ 50000; any other preset gives `mask` with the library shape
    that draws it (`shapeForPreset`; adjustments are lost, approx). A `custGeom` picture
    whose outline is a library shape of the menu at the picture's size (mirrored back
    for a flipped picture) gives that `mask`; another `custGeom` is drawn as a
    rectangle (approx), as before.
- **Templates and agents:** the template validator accepts `mask` only on pictures and
  only as a library id; the agent ops set it with `updateElement` (`null` removes it).
- **Acceptance:** `a mask shape is drawn at the picture's pixel size, with the
aspect-aware outline`, `a known mask wins over the radius and an unknown one is
ignored`, `a .glad file keeps a known mask and drops an unknown one`, `the SVG export
clips a masked picture and draws its border and shadow along the shape`, `pictures
write their circle, radius and mask as PowerPoint geometry`, `picture geometry imports
as radius, circle or mask`, `masks, circles and radii round-trip through PowerPoint`, `a picture from the file takes a mask when the deck is saved onto it`,
  `the validator accepts a mask only on a picture and only as a library shape`,
  `updateElement sets and removes a picture's mask`, `crop to shape clips the picture and
keeps the shape through a pptx round trip` (E2E).

### Header and Footer (Slides P3)

- **Insert › Header & Footer** (the Text panel): Date and time, updating automatically
  (today, in the reader's format) or fixed (text as typed); Slide number; Footer (text);
  Don't show on title slide. **Apply** sets the current slide, **Apply to All** every
  slide; a box switched off is removed.
- **Model:** the three boxes are text elements with `footer` (date, text, number) at
  PowerPoint's bottom row (date left, footer centre, number right). An updating date is
  `field: 'date'` (schema 3), drawn as today's date wherever the slide shows.
- **PowerPoint:** an updating date writes `<a:fld type="datetime1">`; datetime fields
  import as `field: 'date'`. A box opened with another format (`datetime2` to
  `datetime13`: a long date, a time) keeps it in `fieldType` and writes it back, so a
  saved time field stays a time (found by the corpus sweep).
- **Acceptance:** `header and footer boxes go on every slide but the title`, `a date field
round-trips through PowerPoint`, `a date field keeps its PowerPoint format when its box is
saved`.

### Slide timings (Slides P3)

- **Model:** `Page.advanceAfter` (ms): PowerPoint's Advance Slide › After. The Animate
  panel's transition section sets it (empty: on click only).
- **The show:** a slide with a time moves on by itself once its own animations have
  played and the time has passed (to its next click build, else the next slide); a click
  or a key still moves on at once. As in PowerPoint, the time counts from when the slide
  appears, so animations longer than the time only make it wait for them; after a click
  build the slide waits its whole time again.
- **Rehearse Timings:** the Animate panel starts a show with a timer in the corner; each
  slide's time is how long it stayed; at the end "Keep the new slide timings?" saves
  them on every slide shown (one undo step). The show ends the same way, asking once,
  whether it is left with the page's Esc, the end of the show or the browser's own Esc
  out of full screen.
- **PowerPoint:** `<p:transition advTm>` imports and exports as `advanceAfter`.
- **Acceptance:** `slide timings round-trip through PowerPoint`, `a timed slide advances
on its own`, `leaving a rehearsal with the browser's Esc asks about the timings and ends
it`, `leaving with Esc in the page asks about the timings once`.

### Motion paths (Slides P3)

- **Effect `path`** with `ElementAnimation.path`: SVG path data (M, L, C, Z) in page px,
  from the element's own position. The Animate panel's Motion Paths gallery has
  PowerPoint's Lines (right, down, diagonal), Circle and Zigzag.
- **Playing:** the element travels along the path (the browser's own path sampling)
  and stays where the path ends, as in PowerPoint; going back to the slide shows it at
  the end.
- **PowerPoint:** `motionPath` effects (`<p:animMotion path>`, fractions of the slide)
  import and export as paths, so they no longer send a deck to compatibility mode.
- **Acceptance:** `a motion path plays along its path and stays at its end`,
  `motion paths round-trip through PowerPoint`.

### By Paragraph builds (Slides P3)

- **Model:** `ElementAnimation.byParagraph` on a text box's effect: PowerPoint's Effect
  Options › Sequence › By Paragraph (first-level paragraphs; levels are not grouped).
- **Animate panel:** Sequence (As one object, By paragraph) for an effect of a text box
  with more than one paragraph (not media commands or motion paths).
- **Playing:** each non-empty paragraph plays the effect in turn. On click: the first
  paragraph with the effect's click, every other one on a click of its own after that
  click's group. With the page: one after the other, after the page's other effects.
  The text renders one block per paragraph (`data-para-index`) so the show and the
  exported HTML can play each.
- **PowerPoint:** written as one effect per paragraph (`pgRg`, `bldP build="p"`);
  paragraph builds import as one `byParagraph` effect and no longer send a deck to
  compatibility mode.
- **Acceptance:** `a by-paragraph build plays paragraph by paragraph`, `paragraph builds
round-trip through PowerPoint`.

### Remove Background (Slides P3)

- **One dialog for every editor** (owner decision, 2026-11-02): `@gladoffice/cutout`
  (`packages/cutout`). An editor calls `openRemoveBackground({ src, lang, signal })` with
  the picture (a URL or its bytes) and a getter for the UI language; it resolves with
  `{ dataUrl, pixels }` (a transparent PNG and its `ImageData`) on Apply and `null` on
  Cancel, Escape, a click outside or the editor's abort. The editor applies the result
  through its own undoable change. The dialog, its strings (21 languages, its own
  dictionaries) and both methods load on first use. The artboard editors, Docs, PDF
  and Sheets use this dialog; the former `@gladoffice/ui/cutout` and Docs-only
  `CutoutDialog.svelte` are retired.
- **Opening it:** Picture Tools › Remove Background (the picture toolbar and its menu)
  and the picture's right-click menu in the artboard editors; the Docs Image tab
  and picture right-click menu; the PDF Edit-mode picture toolbar and right-click
  menu; and the Sheets picture right-click menu. Docs replaces the captured picture
  through its existing picture edit transaction; PDF uses its image replacement
  command; Sheets uses its visual journal and undo stack. Cancel changes nothing.
  Sheets saves the replacement PNG in the selected picture's drawing relationship,
  preserving its anchor, crop, transforms and other pictures sharing the source.
- **The dialog:** a segmented choice at the top, **One-click remove** (the default) and
  **By color**; the original picture on the left and the result on a checkerboard on the
  right; Apply and Cancel. Apply replaces the picture with the transparent PNG (one undo
  step); pictures from other sites that the browser will not let us read say so. The
  dialog works on, and Apply saves, the picture at most 2048 px on its longer side (a
  larger one is scaled down, as PowerPoint compresses pictures), so every change
  previews at once. Opening it moves focus into the dialog once; closing returns focus
  to the opener. Its pixels are kept only while the dialog is open; a picture or a
  result that arrives after it closed is dropped.
- **One-click remove** starts by itself when the dialog opens: U²-Net small (`u2netp`,
  fp16 weights, 2.4 MB) finds the subject and everything else becomes transparent. It
  runs in a Web Worker with onnxruntime-web (1.31.1), on WebGPU when the device has a
  hardware adapter, else WebAssembly (also when WebGPU fails). The model and the runtime
  download on first use from our own origin (architecture.md, Heavy files on use); the
  first time the dialog says "Downloads about 5 MB, once" (7 MB once the worker reports the
  WebGPU runtime, which is bigger) with a progress bar, then "Finding the subject…". Offline after
  that. Processing: the picture is resized to 320 × 320 (area-averaged), divided by its
  largest value and normalised with ImageNet's mean and deviation (rembg's
  preprocessing); the first output is stretched to 0–1, scaled back to the picture with
  bilinear sampling, feathered by a pixel per 640 px of the longer side, snapped below 2 %
  and above 98 %, and multiplies the picture's alpha. A device where it cannot run says
  so and points to By color. `findSubject(pixels, progress, signal)` (`@gladoffice/cutout/subject`)
  takes an optional signal: aborting it rejects as a cancellation and terminates the
  worker when no other request waits (the next request starts a new one).
- **By color:** the colour to remove (the corners' to start with; a click on either
  picture picks another), a tolerance, and Only Where It Touches The Edges (on: a subject
  in the background colour keeps its inside). Pixels just past the tolerance beside
  removed ones fade, so the cut is not jagged.
- **PowerPoint:** the cut-out picture saves as that PNG (PowerPoint's own background
  removal is not written).
- **Acceptance:** (`packages/cutout/tests`) `clears the background from the edges, keeping
the subject and its inside`, `everywhere clears every close pixel`, `resamples by area when
shrinking and bilinearly when growing`, `feeds the model a 320 × 320 planar tensor
normalised as U²-Net expects`, `turns the saliency map into a mask the size of the
picture, clear background and solid subject`, `feathers by a box blur and leaves a flat
mask alone`, `applies the mask to the picture alpha, keeping colours`, `reports the
download, then answers with a mask the size of the picture`, `reports a failure and opens
again on the next request`, `downloads a file in pieces and joins them, counting bytes`,
  `never takes the host fallback page or an error for a file`, `a picture that loads after
the dialog closed is not read`, `one-click remove is the default and starts at once, then
Apply hands back the cut-out`, `By color removes the corner colour without the model, and
Cancel gives nothing`, `says so when one-click remove cannot run`, `an aborted request terminates the worker and rejects as a cancellation`;
  (`packages/artboard`) `applies the cut-out picture as one undoable change`, `a cancelled
dialog changes nothing, and one the editor closes is aborted`;
  (`apps/docs`) `Docs Picture tab removes the background through the shared dialog and undo restores the picture`,
  `Docs picture right-click removes the background through the shared dialog and undo restores the picture`,
  `Docs cancels background removal when its document closes`;
  (`apps/pdf`) `PDF picture toolbar removes the background through the shared dialog and undo restores the picture`,
  `PDF picture right-click removes the background through the shared dialog and undo restores the picture`,
  `PDF picture right-click waits for release before opening the menu`,
  `PDF cancels background removal without changing the picture`,
  `PDF reports an unreadable picture and tells the user to select it again`;
  (`apps/sheets`) `Sheets picture right-click removes the background and undo restores the picture`;
  (`packages/xlsx-gateway`) `a cut-out replaces only its picture source and preserves the drawing on save`;
  (`packages/pptx-artboard`) `a
cut-out picture saves as its transparent PNG`; (E2E, `e2e/web/remove-background.spec.ts`, Chromium) `one-click
remove makes the background transparent and undo restores the picture`, `remove background
by color makes a transparent picture` (`e2e/web/slides-editing.spec.ts`).

### SmartArt (Slides P3)

- **Insert › SmartArt** (the Elements panel): Vertical List, Basic Process, Basic Cycle,
  Organization Chart, Basic Pyramid, Basic Matrix and Basic Venn, each a group of shapes
  with their own text boxes in PowerPoint's default look (Office accents, white text and
  outlines; Venn circles half transparent with dark text), every text "Text" to type over.
- **PowerPoint:** saved as its shapes and text boxes (groups flatten, as every group
  does), not as a diagram part. Diagrams in opened files import from their stored
  drawing as shapes (see PPTX fidelity).
- **Acceptance:** `every layout is a group of shapes with text in its box`, `inserted
SmartArt round-trips through PowerPoint as its shapes and text`.

### Equations (Slides P3)

- **Model:** an equation is a picture with `ImageElement.equation`, its LaTeX. The
  picture is the formula drawn by the browser's MathML (the same LaTeX → OMML → MathML
  path as Docs and Sheets), black on transparent, at twice its size.
- **Insert › Equation** (the Elements panel): the Equation dialog with PowerPoint's
  common formulas, a LaTeX box and a live preview; Insert puts the formula on the slide.
  Edit Equation (the picture toolbar, or a double-click) opens it again; Update redraws
  the picture where it is. LaTeX the parser rejects shows "This formula cannot be read.
  Check the LaTeX." in the UI language (the parser's messages are English); a formula
  the browser cannot draw says so in a toast and leaves the dialog open.
- **PowerPoint:** an equation saves as its picture named Equation, its LaTeX the
  picture's alternative text, so it comes back as an equation; OMML is not written
  (PowerPoint shows the picture, not an editable equation). PowerPoint's own equations
  show as their stored picture and are listed as `text-layout` (not editable yet).
- **Acceptance:** `equations round-trip through PowerPoint as pictures with their LaTeX`,
  `the equation dialog inserts and updates a formula`, `a formula the parser rejects says
so in the UI language, not the parser’s`, `an equation that cannot be drawn says so and
keeps the dialog open`.

### Zoom (Slides P3)

- **Model:** a zoom is a picture of its target with a page link and `ImageElement.zoom`
  (`kind` `slide` or `section`, `section` the section's id, `return` to come back). Its
  picture is the target slide, drawn when it is inserted.
- **Insert › Zoom** (the Elements panel, decks): Slide Zoom picks slides and puts a
  linked picture of each on the current slide; Section Zoom does the same for sections
  (their first slide, Return to Zoom on); Summary Zoom adds a slide before the first
  section with a zoom to every section.
- **Playing:** clicking a zoom in the show zooms into its target. A slide zoom then
  goes on from that slide; with Return to Zoom (and always for a section) the show comes
  back to the zoom's slide after the target slide or the section's last slide.
- **PowerPoint:** a zoom saves as its picture linked to the slide, named Slide Zoom or
  Section Zoom (Section Zoom returns). PowerPoint's own slide, section and summary zooms
  (`pslz:sldZm`, `psez:sectionZm`, `psuz:summaryZm`) import from their fallback
  pictures as zooms, with their Return to Zoom; untouched, they save as they were.
- **Acceptance:** `zooms round-trip through PowerPoint as linked pictures`, `a PowerPoint
slide zoom imports as a zoom`, `a slide zoom jumps and returns in the show` (E2E).

### Morph (Slides P3)

- **Model:** `TransitionEffect` `morph`, on the slide Morph moves to (Animate panel, Page
  transition).
- **Matching:** an element of the old slide and one of the new are the same object when
  they have the same name, else the same content (text, picture, shape outline), each at
  most once, as PowerPoint's Morph by object.
- **Playing (the show):** matched elements tween their position, size, rotation,
  opacity and colour (a shape's fill, a text's colour) from the old slide's to the new;
  the new slide's other elements fade in, the old slide's others fade out under it. Coming
  back, and outside the show (exported HTML, thumbnails), Morph is a fade.
- **PowerPoint:** `p159:morph` in its AlternateContent, with its duration, imports and
  exports; it no longer sends a deck to compatibility mode.
- **Saved and templates:** a `.glad` file keeps every transition the editor plays,
  Morph included, and a template may use any of them.
- **Acceptance:** `matches elements by name, then by content, each once`, `a morph slide
tweens what the slides share and fades in the rest of the new one`, `morph round-trips
through PowerPoint`, `every page transition, Morph included, survives saving and
reopening`, `a template may use any page transition the editor plays, Morph included`.

### Custom slide shows (Slides P3)

- **Model:** `ArtboardDocument.customShows` (`id`, `name`, `pages`: page ids in play
  order). A slide that is deleted drops out of every show.
- **Slide show menu** (beside Present, decks only): From Beginning, From Current Slide,
  each custom show by name, and Custom Slide Show…, PowerPoint's Custom Shows dialog: New,
  Edit, Copy, Remove and Show. Editing a show names it and picks its slides from the deck
  (Add, Remove, Up and Down for the order).
- **Playing one:** the show starts on its first slide and moves only through its slides,
  in its order (a slide listed twice plays at its first place; hidden slides stay
  hidden); Home and End go to its first and last slide. Ending the show forgets it.
- **PowerPoint:** `p:custShowLst` in presentation.xml (`p:custShow name id` with
  `p:sldLst` of slide relationships) imports and exports; a deck whose shows did not
  change keeps presentation.xml as it was. A show from the file keeps its `id`
  (hyperlinks to a show use it), a new one takes the lowest free one, and the list is
  written in schema order (after `p:smartTags` and `p:embeddedFontLst`).
- **Acceptance:** `custom shows round-trip through PowerPoint`, `custom shows keep their
ids, and new ones take free ids after smartTags`, `a custom show plays its slides in
its order` (E2E).

### Slide show tools (Slides P2)

- **Pen:** Ctrl/⌘+P or the show toolbar; drag to draw on the slide; E erases the slide's
  ink; Ctrl/⌘+A or Esc puts the pen down. Ink stays on its slide for the show and is
  not saved into the deck (PowerPoint asks to keep it; keeping ink is P3).
- **Laser pointer:** Ctrl/⌘+L or the toolbar; a red dot follows the pointer.
- **Black or white screen:** B or `.`, W or `,`; any key or a click brings the slide back.
- With the pen or the laser a click does not turn the page.
- **Moving around:** type a slide number and press Enter; right-click for the show menu
  (Next, Previous, Last Viewed, See All Slides, black or white screen, End Show); after
  the last slide a black screen says the show has ended, and one more click or key leaves.
- **Presenter view:** the same tools on the presenter's slide; the audience window shows
  the ink, the laser and the blank screen. Both windows play the builds together, and the
  sounds play once (Presentation › presenter view). The timer pauses, resumes and restarts; the
  time of day shows next to it; a filmstrip of every slide jumps to one.
- **Acceptance:** `slide show keys pick the pen, the laser and a blank screen`,
  `the pen draws in the show and B blanks the screen` (E2E), `the show and presenter
view move with the same keys`.

### Emphasis and exit animations (Slides P2)

- **Effects:** entrance (fade, fly in from four sides, zoom, wipe, typewriter, count up), emphasis
  (`pulse`, `spin`, `grow` (Grow/Shrink), `teeter`) and exit (`disappear`, `fade-out`,
  `fly-out-down`, `fly-out-up`, `fly-out-left`, `fly-out-right`, `wipe-out`,
  `zoom-out`, `shrink-turn`), plus play, pause and stop for media. The effect's name says
  its kind (`animationKind`).
- **Several effects on one element (Add Animation):** `animation` is the first effect;
  `animations` holds the others, each with its own trigger, order, delay and duration.
  `effectsOf(el)` lists them all; every consumer (timeline, PowerPoint, HTML) uses it.
- **Playing:** an element starts hidden when its first effect in play order is an
  entrance. An emphasis plays and returns to the element as it is; an exit plays and
  leaves the element hidden. Grow/Shrink returns to its size at the end (PowerPoint
  keeps the grown size; approx). The player finds an element by comparing its id, so an
  id from a file never becomes part of a selector. Every effect is a module of the motion
  engine (docs/spec/motion.md, 9.6): the timeline compiles it into keyframes and the
  player plays them as Web Animations on one clock, in the show, the canvas preview and
  the HTML export alike; two effects running at once on one element both play.
- **Animate panel:** the selected element's effects as a list (kind, effect, trigger,
  duration, delay; remove); Add Animation appends an effect of any kind. The page's
  sequence moves a step up or down together with the steps that play with it (one click
  reveals the steps sharing an order), past the neighbouring group. Picking an effect
  previews it on the canvas; a new preview, or closing the pane, ends the one playing,
  and the preview's keyframes go with the pane. The effect picker, its parameters and
  the transitions are described in Animate panel below.
- **PowerPoint:** emphasis and exit effects map to the engine presets (pulse 26, spin 8,
  grow 6, teeter 32; disappear 1, fade out 10, fly out 2, wipe out 22, shrink and turn
  30, zoom out 23) and come back as the same effects.
- **Acceptance:** `an element's effects play in order: entrance, emphasis, exit`,
  `emphasis and exit effects round-trip through PowerPoint`, `an element id with quotes or
brackets still animates`, `add animation lists several effects on one element` (E2E),
  `moving a step keeps the steps one click reveals together`, `closing the pane stops its
canvas preview and leaves no style behind`.

### Animate panel (Design and Slides)

Owner request, 2026-10-22: every effect and transition of the motion engine
(docs/spec/motion.md, section 2 as built in 9.6 to 9.10) can be picked in the Animate panel,
with a name, a one-line description, a live preview and its parameters.

- **One catalogue** drives the panel: `packages/artboard/src/animation/catalogue.ts`, a
  typed module next to the registry (`effects/index.ts`, `effects/transitions.ts`). It is
  not `data/motion-effects.json`: that file is auto-animate v2's view (kind, default
  duration, fallback) and also lists effects that are not built. A row is

  | Field                    | What                                                                                                                                                                                                                                                                                                                  |
  | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `id`                     | the registry id                                                                                                                                                                                                                                                                                                       |
  | `group`                  | where the picker lists it: `entrance`, `text`, `emphasis`, `exit`, `loop`, `material` (material and assembly), `data` (charts and data), `humour`, `web` (Scroll & hover: the scroll effects, hover effects, the press, the marquee and the axis lens), `path` (motion paths), `media`, `camera` (page), `transition` |
  | `label`                  | the English label, an i18n key of the artboard dictionary (`i18n/en.ts`)                                                                                                                                                                                                                                              |
  | `description`            | one line, also an English key                                                                                                                                                                                                                                                                                         |
  | `preview`                | the sample the preview plays it on: `shape` (default), `text`, `number`, `lines` (paragraphs), `stroke` (an outlined shape), `bar`, `chart`, `none` (scroll effects: they need a scrolling viewport, which Present has)                                                                                               |
  | `only`                   | element types it applies to (text effects: `text`; chart effects: `chart`); absent: any                                                                                                                                                                                                                               |
  | `params`                 | the parameters the panel shows, each with its control and English label: `range` (min, max, step, unit), `choice` (values with labels), `toggle`, `color`, `text`; defaults come from the registry, never from the row                                                                                                |
  | `categories`, `triggers` | overrides; by default both follow the registry kind (below)                                                                                                                                                                                                                                                           |

  Adding an effect is one row plus its English keys (label, description, any new
  parameter or option label) and English placeholders in the other dictionaries.

  A direction option's label names the side the movement starts from, as PowerPoint's
  do: a wipe and a wipe out both show From left, From right, From top, From bottom (a wipe
  out's `to: left` covers the element starting at its left edge; motion.md 2.1, owner
  decision 2026-11-14). An effect that moves the element towards a side says so in its
  own name (Fly out to left).

- **Scope by document category.** The category is the gallery category of the template
  the document was made from (`doc.template` in the template index), else the document
  kind: a deck is a presentation, a website a website, an app an app, a design whose pages
  have times (`advanceAfter`) a video, any other design a design.

  | Category       | From templates                                                                                                                                            | Triggers offered                                   |
  | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
  | `presentation` | presentation                                                                                                                                              | With the page, On click, Loop                      |
  | `website`      | website                                                                                                                                                   | When scrolled into view, Loop, On hover, On scroll |
  | `app`          | mobile-app                                                                                                                                                | With the page, On hover                            |
  | `video`        | video, mobile-video, social-story                                                                                                                         | With the page, Loop                                |
  | `design`       | social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail, logo (docs/spec/motion.md 7.13) | With the page, Loop                                |
  | `print`        | every other category (the print and document ones, docs/spec/motion.md 7.6)                                                                               | none                                               |

  By registry kind, an effect suits: entrances and emphases every category but print
  (emphases also loop); exits presentations, videos and designs; loops presentations,
  websites, videos and designs (not apps, motion.md 6.8); hover effects websites and apps;
  scroll effects websites; motion paths and media commands presentations, videos and
  designs; camera moves presentations, videos and designs (never websites, motion.md 5.1);
  transitions presentations, videos, designs and apps, and on websites only the kitsch
  family's (motion.md 9.5, decision 5). Rows narrow this where the spec does
  (`cursor-trail` websites only; `bar-race` videos and presentations) or widen the
  triggers (`wordart-bounce` and `stuck-progress` also loop). The picker lists the
  effects whose triggers include the chosen one and that apply to the selection's types.
  A print document shows a short note instead of the list, with "Show effects anyway"
  (the design scope for the rest of the session). An effect a document already has is
  listed under its element whatever the scope.

- **Picker** (selection): "Starts" picks the trigger first (the current effect's trigger;
  a trigger the effect does not allow only changes the list until an effect is picked).
  Then a search box and the grouped list: Recently used (the last eight effects picked
  anywhere, `localStorage['gladoffice-motion-recent']`, ignored where storage is blocked),
  then the groups in the order of the table above. Search matches the label and the
  description in the UI language and in English and the id, every word of the query,
  accents and case ignored. Each entry is a button with its label; hovering or focusing it
  shows its description and plays it in the preview at the top of the list: one small
  sample page (the row's `preview`) rendered by the page renderer and played by the same
  engine (`buildTimeline`, `artboardPlayer`) with the motion setting applied, again
  600 ms after each run ends (loops and camera moves run 3 s, at most 2.4 s a period),
  one at a time, stopped when the pointer or focus leaves or
  the pane closes. Picking an entry applies it to the selection (one undo step), records
  it as recent and previews it on the canvas as before.
- **Parameters** of the selected effect: Duration and Delay, Sequence for text boxes with
  several paragraphs, then the row's parameters (direction first). A parameter equal to
  the registry default is removed from `params`; every change is one undo step and
  previews the effect on the canvas.
- **Page transitions:** the same picker over the transition rows (no trigger): each entry
  is a thumbnail of two pages, the new one standing at 45 % of the transition, which plays
  in full on hover or focus; then Duration, the transition's own options (motion.md 9.20:
  `fade` through black, the side `wipe`, `push`, `cover` and `uncover` come from,
  `shared-axis`'s axis; a default is written as nothing, a new duration keeps them, another
  transition drops them), Advance after, Apply to all pages and Rehearse timings as before. **Camera:** the page's camera move (None, Drift, Push in, Pull out,
  2.5D parallax) with its amount and direction, in the categories that have one.
- **Animation for viewers** (owner request 2026-10-22; motion.md 9.27): the page view
  ends with the document's motion policy in every category but print, four radio
  choices: No animation, No animation, keep hover effects (owner request 2026-11-03),
  When the viewer's system allows it (the default), Always animate, each with one line
  saying what it does. A choice is one undo step and is
  stored in `doc.motion.policy`; the HTML export, Present, the show and the PowerPoint
  export play by it (video and GIF keep their motion).
- **Icon** (owner request 2026-11-10): Sparkles means AI only; animation uses the
  running-figure icon (a figure running with speed lines, drawn like lucide: 24 × 24,
  stroke 2, round caps; `components/ui/animate-icon.ts`, Apache-2.0, our own) on the left rail's
  Animate tab and the Auto-animate button. Other controls never borrow Sparkles either:
  Effects uses lucide `Blend`, and the Elements panel's featured icons offer `Rainbow`
  instead. Acceptance (`apps/web/tests/sparkles-ai-only.test.ts`): `no lucide sparkle icon
is imported outside the AI controls`, `the featured icons of the Elements panel offer no
sparkle`, `the Animate tab draws the running figure`; E2E `animate-panel.spec.ts`: `the
Animate tab and Auto-animate show the running figure`.
- **Lazy:** the picker, the parameters, the previews and the thumbnails are one chunk the
  panel imports when it first shows; the catalogue and the labels ship with the editor.
- **Keyboard:** the list is one tab stop; arrow keys move between entries, Home and End
  go to the first and last, Enter or Space picks, Down from the search box enters the
  list. Colours come from the theme tokens.
- **Translations:** the labels and descriptions are English keys; the other dictionaries
  carry English placeholders until they are translated (`tools/i18n-untranslated.mjs`).
- **Acceptance** (`animation/catalogue.test.ts`, `AnimatePanel.test.ts`, E2E
  `animate-panel.spec.ts`): `every registered effect, camera move and transition has a
catalogue row`, `every catalogue row names a registered id`, `every label, description
and parameter label is an English key`, `catalogue parameters exist in the registry with
values of their type`, `websites offer scroll and hover and no click steps`, `videos
offer no click`, `print documents show a note instead of the list`, `the picker lists
only effects that allow the chosen trigger`, `the category comes from the template, else
the document kind`, `search matches the UI language and English`, `recent effects come
first`, `search, preview, apply, change a parameter and undo` (E2E), `the transitions
picker previews and applies a transition` (E2E).

### Auto-animate (Design and Slides)

Owner request, 2026-10-21: one choreographer gives a page good entrance animations, the
way the hand-made reference template (`presentation-tidal-marsh-restoration-report-g2262`)
has them. The Animate panel's Auto-animate this page / all pages and the command
palette's Auto-animate all pages run it; `packages/templates/tools/auto-animate.mjs`
runs it on templates (AUTHORING.md, Auto-animate).

- **v2** (docs/spec/motion.md, 7.10): `choreograph` in
  `packages/artboard/src/animation/choreograph.ts` builds on this function (its optional
  `notes` map says what each animated element is in its unit) and picks the effects by
  the template's motion family, its looks and its pages' content; the template tool runs
  it with `--v2`. The Animate panel still runs v1.
- **Function:** `autoAnimate(page, mode, size, index, previous)` in
  `packages/artboard/src/animation/auto.ts`, pure (a new page, the input unchanged).
  `index` is the page's place in the document and `previous` the page before it. Effects
  are only `AnimationEffect`s and `TransitionEffect`s PowerPoint export already writes
  (count up exports as a fade, Count up below).
- **Modes** (`modeForKind` gives the editor's: deck, site, app, design):
  - `presentation`: title and structure with the slide, data groups on clicks.
  - `video` (video, mobile video, story templates): everything with the page, page
    transitions and each page's time.
  - `web` (websites): everything with the page; the HTML export plays each element as it
    scrolls into view (`trigger: 'auto'` on a website, Websites below), so its sequence is
    not squeezed into a budget. Cards, items and headings rise (fly up), a picture on one
    side of the page flies in from it.
  - `app` (app screens): quiet: every effect a fade of 400 ms at most, delays shortened,
    screens fade into each other (300 ms); the tab bar and the status bar's clock stay.
  - `intro` (designs: social posts, banners, invitations, cards, announcements): a short
    sequence (2.5 s at most), no transitions.
  - `logo`: the mark's pieces appear together (a single piece zooms, several fade,
    600 ms), then the words; 1.5 s at most.
- **Kept:** an element that already has an effect keeps it and is left out; the new
  effects play after the page's highest order. A page's own `transition` and
  `advanceAfter` are kept. What the page before shows in the same place (the same id, box
  and text or picture: a recurring brand or header) stays as it is.
- **Never animated:** hidden and master elements; footers and page numbers; faint
  elements (opacity under 0.35); decoration of kind `ground`, `texture`, `border`,
  `ornament`, `ornament-line`, `connector` and `drawing`, and decorated pictures (unless
  the decoration moves with a card, is part of a logo's mark or is a timeline's rail,
  below); a shape that is a backdrop (it covers 40 % of the page or more, or touches two
  page edges: scrims, panels, bands); a shape that is neither a rule nor a card (tiny
  ornaments, accents).
- **Units:** what plays as one step.
  - A _card_: a shape (deco `card`, `accent` or none) that is not a backdrop and holds
    content (an element with a role, a text, a picture or a group whose centre lies in its
    box, above it, at most 1.25 times its size: a frame or an echo behind a picture
    counts). Everything above it whose centre lies in its box moves with it: its
    decoration plays with the card (same effect, same start), its content follows in
    reading order, 100 ms apart. A card of words is a data group; a frame round a picture
    plays as the picture.
  - A _stat group_: a figure (role `stat`, or a short countable text at least 4.5 % of the
    page height that is mostly its number, with no role or role `label`, `heading`,
    `subtitle` or `eyebrow`) and the nearest `stat-label`, `label` or `caption` just below
    it, above it or beside it. The label fades in (500 ms) 300 ms after the figure.
  - A _caption_ follows the picture, item or card it sits under or over (300 ms after);
    a chart's small value and axis labels (`stat`, `label`, `caption`, `date` under 6 % of
    the page height) follow their bar. A large picture plays first, so its caption is read
    in its place.
  - A _collection_: each `item` group plays as one unit, in reading order. Other groups
    play as one unit; `section` groups (websites) are read through.
  - A _timeline_: a rail (a line, or a shape at least 8 times longer than thick, 40 % of
    the page's width or height or more; parallel rails in its band go with it) with three
    or more nodes along it (elements whose centre lies in the rail's band, clustered by
    position). The rail draws on (wipe 1200 ms; a vertical rail fades, 800 ms, as there is
    no downward wipe), then the nodes appear one by one along it (zoom 400 ms for shapes
    and pictures, fade 400 ms for text; a node's parts together), each node's labels (the
    content nearest that node across the rail, within 30 % of the page) fading in right
    after it. Timelines play with the page in every mode.
- **Effects by role and size:**
  - Pictures (`picture`, `video` and role-less images): covering 85 % of the page or more
    fade (1400 ms); a full-width band (90 % of the width) wipes (1400 ms); one on a side
    edge at least 60 % of the page high flies in from that side (1000 ms) on the first
    page and every other page after it (always on the web), and zooms (1000 ms) on the
    others; 15 % of the page or more zooms (1000 ms); smaller ones zoom (700 ms). Charts
    wipe (1000 ms), tables fade (600 ms), logos and QR codes fade (500 ms), icons fade
    (400 ms).
  - Text: `title` flies up (900 ms on the first page or a `title` page, 700 ms
    elsewhere); `subtitle`, `body`, `list` and role-less text fade (600 ms), `quote` fades
    (900 ms); a figure counts up (1200 ms) when its number is 10 or more or has decimals,
    else a `stat` flies up (600 ms); `cta` zooms (500 ms); every other role fades
    (500 ms). A role-less text is the title when no text has that role and it is the
    page's largest, at least 1.6 times its median size.
  - Rules (a line, or a shape at most 12 px across and 6 times longer; 24 px long at
    least): horizontal ones wipe (1200 ms from half the page width, 700 ms from 8 %),
    shorter ones fade (400 ms); vertical ones fade (500 ms).
  - Cards, items and other groups fly up (600 ms) in presentations, videos and websites
    and fade (500 ms) elsewhere.
- **Order:** large pictures (15 % of the page or more, a card holding one, a logo's mark)
  first, the largest first, 200 ms apart; then every other unit in reading order. Reading
  order cuts the page recursively at its empty gaps at least half as wide as the widest,
  across (bands, top to bottom) or down (columns, left to right; right to left when most
  of the page's letters are in a right-to-left script or its paragraphs are right to
  left), whichever gap is wider. Two columns whose blocks alternate from top to bottom (a
  zigzag) read top to bottom. Blocks that cannot be cut: a lower one first where they
  overlap, then side by side across (a rule first, an axis before its bars), else top to
  bottom.
- **Delays** (from the previous step's start): 300 ms after the last large picture; 250 ms
  after a title; 200 ms after a card, stat group, item or timeline; 120 ms between units
  in the same band; 150 ms otherwise. The page's sequence (later paragraphs of By
  Paragraph builds included) ends within the mode's budget (3 s; 2.5 s for an intro,
  1.2 s for an app, 1.5 s for a logo): longer ones have their delays scaled down (40 ms
  at least).
- **Clicks** (presentations only; never on a `title` or `section` page): cards of words,
  collection items and stat groups whose figure has role `stat` and is at least 6 % of the
  page high are data groups. Two or three on a page are revealed one click each; four or
  more, one click per band when that makes three clicks or fewer; otherwise they play
  with the page. A page never has more than three clicks.
- **By paragraph** (presentations only): a bulleted or numbered text (`list`, or a text
  with list style) of two to five paragraphs builds by paragraph (fade, 400 ms each); with
  three or fewer and no data group waiting for a click, point by point on clicks.
- **Transitions and time:** a presentation or video page without a transition gets one:
  the first page fades (900 ms), then pages alternate push and fade (700 ms). A video
  page gets `advanceAfter` = the end of its sequence + reading time (250 ms a word of the
  page's text, 2.5 s at least and 8 s at most), rounded to 100 ms.
- **Websites:** the HTML export already plays each element's `auto` effect when it
  scrolls into view (an `IntersectionObserver`, delays capped at 400 ms); present mode
  and the editor play them with the page. Hover effects and parallax are for the motion
  engine (TODO.md).
- **Acceptance** (`packages/artboard/src/animation/auto.test.ts`): `auto-animate shows
large pictures first, then the text in reading order`, `auto-animate never animates
backgrounds, textures, footers or tiny ornaments`, `auto-animate moves a card's contents
with the card`, `auto-animate keeps a number and its label together and counts the
number up`, `auto-animate reads columns right to left on a right-to-left page`,
  `auto-animate draws rules on with a wipe`, `auto-animate reveals two or three data
groups one click each in a presentation`, `auto-animate keeps a page at three clicks or
fewer`, `auto-animate builds a bulleted list by paragraph in a presentation`,
  `auto-animate plays everything with the page in a video and times the page`,
  `auto-animate alternates fade and push transitions and keeps a page's own`,
  `auto-animate keeps the page's sequence within three seconds`, `auto-animate draws a
timeline's rail, then its nodes one by one with their labels`, `auto-animate leaves what
the page before shows in the same place`, `auto-animate keeps existing animations and
does not change its input`; and (`packages/templates/src/auto-animate.test.ts`)
  `auto-animate gives the reference template a choreography like its own`, `the
auto-animate tool writes animations without reformatting the file`, `the auto-animate
tool skips templates that already have animations`, `the auto-animate tool takes
transitions off print-first templates`.

### Count up (Design and Slides)

Owner request, 2026-10-21: a figure's number rolls from 0 to its value while it plays.

- **Effect `count-up`** (an entrance): the element fades in quickly while the first
  number of its text counts from 0 to its value, eased out (fast, then settling), sampled
  each frame. The value at a time is a function of that time alone (`countUpAt(text, t)`
  in `animation/countup.ts`), so an export can seek to any frame; at the end the text is
  exactly its own again. Default duration 1200 ms.
- **What counts:** the first number of a text of 24 characters or fewer, or of a longer
  text that opens with it ("45-minute sample programme"; docs/spec/motion.md, 9.24). Everything
  around it stays as written (prefix, suffix, units: `$3.2M`, `12.5%`, `+48`, `3.5×`);
  the number keeps its decimals, its separators and their grouping (`1,234`, `1 234`,
  `12,34,567`) and its digits' script (Arabic-Indic, Devanagari, Thai, full-width…) while
  it counts. Never counted (the text simply fades): years (four digits from 1800 to 2199
  without a separator, a currency sign or a percent or multiplier sign), dates, times,
  phone numbers, version numbers, ranges (`2019–2026`), ordinals (`3rd`) and ranks
  (`#1`).
- **Playing:** in the show, the canvas preview and the HTML export (the timeline carries
  the frames, so the exported player stays self-contained). With reduced motion the
  figure fades in over 200 ms with its final number (docs/spec/motion.md, 1.5).
- **PowerPoint:** PowerPoint has no count up; it exports as a fade, with the export notice
  that typewriter effects get, and comes back as a fade.
- **Animate panel:** Count up is in the picker's Charts and data group (Animate panel).
- **Acceptance** (`animation/countup.test.ts`, `player.test.ts`, pptx-artboard
  `export.test.ts`): `count-up keeps the number's prefix, suffix, separators and
decimals`, `count-up keeps non-Latin digits in their script`, `count-up never counts
years, dates, times, phone numbers, versions or ranges`, `count-up is a function of time
and ends on the original text`, `count-up plays in the show and the HTML export`,
  `count-up shows the final number with reduced motion`, `count-up exports to PowerPoint
as a fade`.

### Video and animated GIF export (Design and Slides)

Owner request, 2026-10-21 (research `anim-in-gladoffice.md`, motion.md 9.1 item 5): a
deck, a design or a video template exports as a video or an animated GIF that plays what
the show plays.

- **Where:** the Export dialog of decks and designs (not websites and apps) has two more
  formats, **Video** (MP4 or WebM, chosen in the dialog; MP4 first) and **Animated GIF**,
  whose Export as also writes **APNG** (an animated PNG: full colour and alpha, larger) and
  **WebP** (an animated WebP: full colour, smaller; offered only where the browser can
  encode WebP, not in Safari), with the GIF's options (owner decision, 2026-11-12).
  Options: resolution (720p or 1080p: the short side of the frame, the long side follows
  the page's shape; designs also have **Page size**, the page's own pixels capped at
  3840 × 2160), frame rate (30 or 60 fps; a GIF 10 or 15 fps), seconds per page (3, 5, 8
  or 10 s, default 5) for pages without a time of their own, and Pages (all or the
  current page, as the other formats). The dialog shows the length and frame count; a GIF
  above 15 MB (estimated) warns that a video is much smaller.
- **What plays** (`export/video/plan.ts`): the pages in order (hidden slides skipped),
  each from its automatic sequence. A page with **Advance After** (`advanceAfter`, Slide
  timings) plays as the show plays it: its first click build when its time has passed
  and its automatic sequence has ended, each further build (and then the next page)
  after the time again, never before the build before it has ended. A page without one
  plays its click builds as if clicked at a fixed interval, each one second after the one
  before has ended, and lasts the seconds per page or, when its animations take longer,
  until 1.5 s after the last one ends. The next page's transition plays over the end of
  the page before, whose clock runs on under it; `random` picks from the page's seed (the
  show's rule, motion.md 1.7) and Morph plays as a fade (the notice says so). The first
  page exported plays no transition. Loops, the camera and count ups play as in the
  show; the frame for time `t` is a function of `t` alone (`samplePage` and
  `sampleTimeline`, motion.md 1.7), so the same document always gives the same frames.
- **Reduced motion does not apply:** the exported video is the full motion whatever the
  Motion setting or the system preference (motion.md 1.5); a viewer's player is in
  charge of a video, not ours.
- **Frames** (`export/video/layers.ts`, `scene.ts`, `draw.ts`): each page is mounted once
  with the renderer every export uses and split into layers in paint order: the background
  and the still elements between animated ones, and every animated element, paragraph
  of a By Paragraph build, chart part, moving part (`data-motion-part`: tape, a route's
  follower, a sheen, a picture inside its frame) or camera layer on its own (an animated
  group carries its children). A picture that moves inside its frame (Ken Burns, a pan or
  zoom of the `picture` part, motion.md 2.4) is drawn from one picture of it clipped to its
  frame, when the frame is a plain rectangle without a shadow; a rounded, circular or
  masked frame or a shadow keeps it captured frame by frame.
  Each layer is rasterised once through the PNG export's path (the page's DOM as SVG, then
  a picture; fonts and pictures as the PNG has them), cropped to what it draws; a count
  up's layer once per number it shows, a hand-drawn boil's once per filter frame. A frame
  is drawn by compositing the layers with the sampler's numbers for that time
  (motion.md 1.7), nested targets multiplied out:
  - moves, scale, squash and stretch (`squash`, `sx`, `sy`) and turns about each target's
    transform origin (its effect's `origin`, else the renderer's); 3-D turns (`rx`, `ry`)
    are drawn flat, the turned axis shrinking by the cosine, without perspective, and the
    notice names those effects and transitions;
  - inset, circle and polygon clips in the target's own box; a spotlight (`spot`) and a
    material reveal's generated mask frame (`mk`, drawn from the same mask engine) as soft
    masks;
  - the canvas filter for blur, brightness, grayscale, sepia, saturate, contrast and hue,
    and drop shadows for a lift, a misregistered plate pair and a glow (in the element's
    colour); a page shake moves the whole page;
  - generated pieces (dots, sparks, paper, leaves, petals, bubbles and ghost copies) drawn
    beside their element from their own frames.

  Text effects are drawn from pictures of the text taken once (`export/video/glyphs.ts`,
  2026-11-12: they were captured frame by frame, the slowest part of a
  video's export. Measured on the mobile-video template, 720p at 30 fps, before: its
  five tracking-in titles and one text rise took 109 captures, 0.26 s each in Chromium
  (28 of the export's 34 s) and 0.55 s in Firefox (60 of 84 s); after: the whole export
  18 s in Chromium (0.10 s a frame, was 0.19) and 40 s in Firefox (0.23, was 0.47)).
  A segmented effect whose segments only move, turn, scale and fade (text rise, text pop:
  lines, words or graphemes, each on its own clock) has its text wrapped as the player wraps
  it and captured a few times, each time with a group of segments whose pictures never meet
  shown (at twice the output size, so that a piece moved or scaled by a fraction of a pixel
  looks like the player's text); each segment is then cut out and moved by its own frame (the sampler's timing and
  easing, `segmentFrames`), inside its line's clip when the effect clips; a segment only
  moved lands on whole pixels as the browser puts moved text (the nearest pixel in Blink,
  the one below in Gecko). In Gecko, which draws scaled text crisper than a scaled
  picture of it, segments that scale or turn (text pop) stay captured. Tracking in has
  each grapheme captured once at a wide letter spacing (in four groups, by line and place)
  and set, frame by frame, where the browser lays it out at that moment's spacing: the
  layout is measured, not captured, so line breaks and alignment follow the player's. Each
  grapheme's place in the picture is measured with the capture's own wrappers in place:
  WebKit shapes every inline box on its own, so wrapping a grapheme moves it by up to about
  2 px (kerning lost at the box edge), while Blink shapes across them (WebKit E2E,
  2026-11-14: SSIM 0.98 before). The
  text element's own moves, fade and clips are drawn as for any layer. This holds for an
  unturned text element (it and its groups without a rotation) whose effect has no other
  piece (character strips, a caret, overlays, a mask); the rest stay captured frame by frame.
  A text whose layer is captured frame by frame at any moment one of these effects plays
  (another step of it, such as a sheen or a line drawn under it, or a light sweep over its
  group, while it plays or waits) is captured for these effects too: the player's picture
  carries every effect, the glyphs only their own (code review 2026-11-13, B1).

  **Capture extent and scale** (`export/video/capture.ts`, pro-motion item 2, 2026-11-14).
  Before 2026-11-14 every layer was captured clipped to the page at the output size, so a
  camera move lost whatever rested outside the page (blank panels, a clipped disc) and a
  zoom drew an enlarged bitmap (a soft dive). Now each layer's picture is planned from the
  frames the export draws (every frame time of the page, through the same sampler):
  - **Extent:** a moving layer is captured over its own drawn box (the rendered nodes'
    boxes, 64 px of overscan around them for shadows, strokes and glows), cut to the part
    any frame shows: the page mapped back through the layer's matrix at each frame, plus
    the overscan. A layer resting partly or wholly outside the page is captured in full
    where a camera or its own move brings it in; the background and still layers keep the
    page. Each page is drawn clipped to its own rectangle, as the player clips it.
  - **Scale:** a layer is captured at the largest scale its steps and its groups' steps
    reach on screen (the matrix's largest stretch, never below the output size), so a
    push-in or a moderate zoom stays sharp at no cost per frame.
  - **Cap:** a layer's picture is at most 16,777,216 px (4096 × 4096) and 16,384 px a side,
    and a page's pictures (a count up's and a boil's copies included) at most 67,108,864 px
    (256 MB); over the page cap the largest zooms are lowered first, then every layer
    alike. A huge or hostile element therefore costs at most the cap, whatever its size.
  - **Deep zoom:** where a layer is on screen at more than 1.15 × the scale its picture
    was captured at (a camera diving 30-40× into a dot, a word or a chart point), it is
    captured as the player shows it for those frames (the `sampled` path: the page is
    still mounted, the player seeks, the browser draws the vector content at that scale,
    clipped to the page). While the layer's whole frame state holds still, one capture
    serves the hold. Video clips, 3D clips and animated SVG pictures are not re-captured,
    and text while it is drawn from its glyphs keeps its pictures at twice the output size.
  - **Cost** (measured 2026-11-14, 1080p at 30 fps, Chromium on the dev server, the same
    machine and load): the kinetic-intro proof reel 315 s before, 293 s after; the
    data-explainer reel 906 s before, 791 s after (no growth beyond noise: the page-sized
    captures became captures of each layer's own part, which offsets the dive's frames).
  - Everything stays in `export/video`, loaded only on export.
  - **Acceptance** (`export/video/capture.test.ts`): `a layer resting outside the page is
    captured in full`, `a layer's capture scale is the largest scale its steps and its
    groups' steps reach, within the cap`, `a deep zoom captures the visible part at the
    frame's scale`, `the capture never exceeds the pixel cap`, `a page's pictures stay
    within the page cap, the largest zooms lowered first`, `a deep zoom held still is
    captured once`, `the frame times of a page are the ones the export draws`.

  What one picture cannot carry (text segments and character strips, overlays, a style
  moved to its own value, a stroke drawn along its length, an outline morph, a text mark,
  any frame field the compositor does not know) is drawn as the live player shows it: while
  such an effect plays, its layer is captured frame by frame from the mounted page with the
  player's `seek` at that time (the planned clicks played on its clock), so it looks as the
  show does. No wall clock is involved; the page transitions are drawn from their own
  keyframes (`transitionFrame`, origin included), Morph alone as a fade.

- **Video and audio elements:** a video clip with a Play command shows its own frames from
  that moment (decoded with WebCodecs; Pause holds the frame, Stop goes back to the
  poster); a clip that cannot be decoded shows its poster and the notice says so. Their
  sound is in the video's sound track with every other sound of the document: see
  docs/spec/video.md, section 4 (Sound in the preview and in the export).
- **Encoding** (`export/video/encoder.ts`): WebCodecs through Mediabunny (MPL-2.0, used
  unmodified; its LGPL MP3 and AAC encoder packages are not used) writes MP4 with H.264
  when `VideoEncoder.isConfigSupported` accepts it, else WebM with VP9, AV1 or VP8; a
  WebM request tries those first and MP4 after. When the chosen container cannot be
  written the other one is, and the notice says so. Without WebCodecs, the browser's
  MediaRecorder records the frames in real time (MP4 or WebM, whatever it records; the
  progress says it is real time). Without either the dialog says the browser cannot
  export video. Before its first probe the export asks a media element what it plays
  (`canPlayType`): Linux WebKit browsers (WebKitGTK and WPE, such as Epiphany) start their
  media stack only then, and until it has started `VideoEncoder.isConfigSupported`
  answers no to every codec (2026-11-13). GIFs are palette-quantised per frame (gifenc, MIT), loop forever, and
  merge identical frames into one longer frame. An APNG or animated WebP is written by our
  own writer (`export/video/animated-image.ts`, loaded only for those formats) from the
  browser's own PNG or WebP encoding of each frame (`convertToBlob`, `toBlob`): an APNG
  from the frames' PNG chunks with `acTL`, `fcTL` and `fdAT` (delays in frames over the
  frame rate), a WebP as a RIFF with `VP8X`, `ANIM` and one `ANMF` per frame around each
  frame's `VP8`, `VP8L` or `ALPH` data (durations in ms, rounded so they add up to the
  length); both loop forever and merge identical frames, like a GIF, and have no sound
  (the notice says so). No encoder is bundled (no x264, OpenH264, fdk-aac or
  ffmpeg.wasm), and the encoder code is loaded only when a video, GIF, APNG or WebP is
  exported.
- **Responsive and bounded:** the frames are composited and encoded in a worker on an
  `OffscreenCanvas` where the browser has both (the page asks the main thread for each
  page's layers, one page ahead); otherwise on the page, yielding between frames. Frames
  stream into the encoder (its back-pressure is awaited), so memory holds at most three
  pages' layers and the encoded file. The Export button becomes a progress bar with
  "Frame n of total" and Cancel, which stops the export and saves nothing.
- **Browsers:** Chromium (Chrome, Edge), Firefox desktop, Safari 26 and Linux WebKit
  browsers encode with WebCodecs; others record with MediaRecorder or are told they cannot.
- **Acceptance** (`export/video/*.test.ts`; E2E `e2e/web/video-export.spec.ts`):
  `a deck's timeline becomes frame times: auto, timed clicks, fixed-interval clicks,
transitions`, `the seconds per page apply only to pages without their own time`,
  `the same document gives the same frames twice and out of order`, `a frame composites
the sampler's numbers`, `the encoder is MP4 H.264 when supported, else WebM, else
MediaRecorder, else none`, `the encoder probe wakes the media stack first`, `a deck
exports to video in Linux WebKit` (E2E), `a GIF merges identical frames and loops`, `an APNG has a frame
per change with its delay, loops and keeps the size`, `an animated WebP has a frame per change
with its duration, loops and keeps the size`, `an animated deck exports to APNG and animated
WebP of the planned length` (E2E), `a 3-slide animated
deck exports to MP4 and WebM with the planned duration, frame count and the sampler's
frames` (E2E), `a mobile-video template exports to video` (E2E), `Cancel stops a video
export and saves nothing` (E2E), `a frame draws filters, polygon clips, soft masks, pieces and
squash as the sampler says`, `3-D turns are drawn flat and named`, `every transition is drawn
from its keyframes`, `an effect one picture cannot carry is captured as the player shows it`
  (E2E), `a picture moving inside a plain frame is drawn from one picture, clipped to its
  frame`, `a text effect is drawn from its glyphs while it plays, not captured frame by
  frame`, `a text's glyphs give way to the player's picture while a captured effect overlaps
  them`, `pieces of text are captured in groups whose pieces never meet`, `text rise by
  line drawn from its glyphs matches the frames captured as the player shows it` and the
  same for text rise by word, text pop by word and tracking in (E2E with the render
  harness, `e2e/web/video-glyphs.spec.ts`: SSIM ≥ 0.99 over the text at five moments).

### Paragraph controls (Slides P2)

- **Which paragraphs:** while a box is being edited, a paragraph command applies to the
  paragraphs the selection touches (the caret's paragraph when it is collapsed);
  otherwise to every paragraph of every selected box.
- **Alignment:** the align button and Ctrl/⌘+L, E, R, J set left, centre, right and
  justify. On whole boxes they set the box's alignment (`alignBox`); in the editor, the
  paragraphs' own `align`.
- **Indent:** Decrease and Increase List Level (`level` 0–8), also Alt+Shift+Left/Right
  in the editor (PowerPoint's keys; Tab still moves between table cells).
- **Spacing:** the line height popover adds Space before and Space after, in points
  (`spaceBefore` and `spaceAfter`, px).
- **Direction:** the Text direction menu's Left-to-right and Right-to-left set the
  paragraphs' own `rtl` (schema 3; CSS `direction`, so their start edge and punctuation
  follow): PowerPoint's `<a:pPr rtl="1">`, both ways. Without it the browser's bidi
  orders the text. The SVG export lays such paragraphs out left to right (approx).
- **Acceptance:** `paragraph commands touch the selected paragraphs only`,
  `align and indent paragraphs from the toolbar and the keyboard` (E2E), `right-to-left
paragraphs round-trip through PowerPoint`, `a paragraph's direction keeps in the
model and the editor`.

### Format Background (Slides P2)

- **The pane:** with nothing selected, the toolbar's Background button opens Format
  Background: a solid colour or a gradient (the colour picker), or a picture (upload;
  stretch or tile; transparency); Hide background graphics; Reset background; Apply to
  all.
- **Model:** `Page.backgroundImage` (`src`, `mode` stretch or tile, `tile` the size of
  one tile in page px, `transparency` 0–1) draws over `Page.background`. Shapes a
  PowerPoint master or layout draws on the slide import as locked elements marked
  `master`; Hide background graphics hides them (`hidden`), and showing them again
  unhides them.
- **Reset background:** white, no picture, background graphics shown. PowerPoint resets
  to the layout's background; layouts in the editor carry no background yet (Slide
  Master view, parity row 150), so white stands in.
- **Apply to all:** every slide gets this slide's colour, picture and background
  graphics setting, as one undo step.
- **PowerPoint:** a picture background is `<p:bg><p:bgPr><a:blipFill>` with `a:stretch`
  or `a:tile`, read back as a picture background (no longer a locked picture).
  Hidden background graphics save as `showMasterSp="0"`.
- **Acceptance:** `a picture background round-trips through PowerPoint, stretched and
tiled`, `hide background graphics hides the master shapes and saves showMasterSp`,
  `format background applies a picture to all slides` (E2E).

### Print (Slides P2)

- **File › Print and Ctrl/⌘+P** open the Print dialog (every artboard kind). The key works
  wherever focus is, a text box being edited or a field included, and never reaches the
  browser, which would print the app page. It previews
  the sheets with the same renderer the canvas uses, one sheet at a time.
- **What to print:** full page slides (each sheet the slide's own size), notes pages (the
  slide above its speaker notes), outline (each slide's text in order) and handouts with
  1, 2, 3, 4, 6 or 9 slides a sheet (3 a sheet adds ruled lines for notes).
- **Options:** all slides, the current slide or a custom range (`1-3, 5`); print hidden
  slides (off by default); frame slides; colour, grayscale or pure black and white; for
  notes, outline and handouts the paper (A4 or Letter, the default from the language's
  region) and the orientation. Handouts, notes and outline sheets carry a page number,
  also in the preview.
- **The outline** flows onto as many sheets as its text needs: a slide starts a new
  sheet when its title and lines (long ones wrapped, CJK characters a whole em wide) no
  longer fit; a slide with more text than one sheet holds grows its sheet rather than
  being cut off.
- **How:** Print renders the sheets into the editor's own document, sets `@page` to the
  sheet size and calls the browser's print. Slides, text and links stay vectors and text,
  so the browser's "Save as PDF" is the vector PDF export. The sheets are document
  content: paper white and black text in both themes.
- **The shell:** Ctrl/⌘+P anywhere in the app goes to the active editor. An editor that
  takes the key itself wins; otherwise the editor frame prints, never the shell.
- **Export as PDF** in the Export dialog uses one page picture, keeping text whose box
  intersects a later leaf inside that picture (`covered text stays in the PDF picture while uncovered text remains real text`).
  Other text uses its own faces, subset
  (`@gladoffice/pdf-text`, shared with Sheets): selectable, searchable and sharp. Text in a
  face the PDF cannot embed (the web fonts the app serves as WOFF2) stays in the picture.
  Links on elements stay clickable.
- **Acceptance:** `a page range parses and clamps`, `handouts chunk slides by sheet`,
  `the outline flows onto as many sheets as its text needs`, `the print preview numbers a
sheet by its place, not 1`, `print shows handouts, notes and ranges` (E2E: the sheets in
  the print root, with `window.print` stubbed). A print that fails says so in a toast.
- **Busy while it prepares** (owner rule, 2026-11-12): the Print button reads "Working…"
  with `aria-busy` and paints before the sheets are laid out; the dialog closes once they
  are ready, and that paints before the browser's print, so the editor is what stays on
  screen behind it. Acceptance: `Print paints its busy button before the sheets are laid
out` (`PrintDialog.test.ts`).

### Schema 3: vertical alignment and hidden slides (8b step 6)

Two fields PowerPoint decks need most, both optional and absent by default
([pptx-mapping.md](pptx-mapping.md), Model extensions 2 and 5):

- `TextElement.verticalAlign?: 'top' | 'middle' | 'bottom'`: where the text sits in a
  fixed-height box (`autoHeight: false`). A box that grows with its text has nothing to
  align. Titles in PowerPoint are centred this way. The canvas, the SVG, PNG and PDF
  exports and the HTML export place the text alike. The text panel shows Top, Middle
  and Bottom next to the horizontal alignment while the box has a fixed height.
- `Page.hidden?: boolean`: the slide stays in the deck and the editor but is skipped
  when presenting and in the HTML deck export. The slide rail dims it and its menu has
  Hide slide / Show slide.
- `ShapeElement.path?: string` (with `fillRule?: 'evenodd'`): the shape's own outline,
  an SVG path in the library's 0 0 100 100 viewBox that stretches with the box. It
  overrides `shapeId` (kept as the nearest library shape for the panel). PowerPoint's
  presets without a library twin (arrows, callouts, stars…) and freeforms import this
  way, so custom geometry no longer sends a deck to compatibility mode. A path is
  absolute commands and numbers only (M L H V C S Q T A Z), at most 20 000 characters;
  anything else is dropped on load.
- Paragraph properties on `TextParagraph`, each optional and overriding the box for
  that paragraph: `align`, `spaceBefore` and `spaceAfter` (px), and `level` (0–8, a list
  indent of 1.4 em per level). They are what PowerPoint text needs most after runs
  (spacing between bullets, a centred line in a left box, nested bullets).
  - Canonical form: a property equal to the box's value goes; `paragraphs` stays while a
    paragraph has a property, even when no run overrides anything.
  - Editing keeps them: each paragraph block carries its properties (`data-para`), and
    a new paragraph made with Enter takes them from the one it was split from, as in
    word processors. Styling runs never touches them.
  - The canvas, the SVG, PNG, PDF and HTML exports and PPTX import and export honour
    them; there is no paragraph panel yet (PowerPoint decks bring them).
- `ImageElement.stretch?: { l, t, r, b }`: PowerPoint's picture crop. Those fractions
  are cut from each side of the image and the rest fills the box, stretched if its shape
  differs (PowerPoint never keeps the aspect). Without it the artboard's cover-fit crop
  (`cropX`, `cropY`, `cropScale`) applies. Everything draws through `cropGeometry`, so
  the canvas and every export agree. Cropping the picture in the editor goes back to
  cover-fit.
- `serializeDoc` writes schema 3 and `parseGladOfficeFile` reads only schema 3 (earlier
  schemas never shipped). Unknown values are dropped. Groups nest at most 64 deep, the
  cap PowerPoint import keeps: grouping does not nest deeper, and a deeper file is not a
  design file, refused before anything recurses into it (it overflowed the stack).
- A refused file says why: the error reads "Not a valid .glad design file: " and names
  the page, the element and what is wrong, such as an embed with no known kind or a
  video or audio whose src is not inside the file (a remote address is never loaded).
  The user sees it in the open error and an agent sees it in the tool result.
- PPTX import reads both (no more `text.vertical-align` approximation); export writes
  `anchor` and `show="0"`.
- **Acceptance:**
  - `gladoffice schema 3 keeps hidden slides and vertical alignment`
  - `rejects an earlier schema`
  - `opens groups nested 64 deep, as PowerPoint import keeps them`,
    `rejects groups nested 65 deep as not a design file`,
    `grouping stops where a group would nest deeper than a design file holds`
  - `a refused design file names the page, the element and the reason`
  - `a fixed-height text box aligns its text top, middle or bottom`
  - `hidden slides are skipped when presenting`
  - `pptx anchors and hidden slides round-trip`
  - `a shape draws its own path and exports it`
  - `pptx presets and freeforms import as paths`
  - `paragraph properties survive editing, save and export`
  - `pptx paragraph spacing, alignment and levels round-trip`
  - `a stretched picture fills its box and round-trips through pptx`

### Check spelling and Translate slide (Slides, AI)

- **Where:** the page toolbar of a deck (nothing selected) has an AI menu, labelled
  **AI review** so it reads as AI, with **Check
  spelling** and **Translate slide** (a list of the 21 interface languages, each in its own
  name). Like every AI control it carries `.gladoffice-ai` and is hidden until the user
  configures a provider; without the host's `askAi` it is not drawn at all.
- **What it does:** one request to the user's own provider (`askAi`, the same entry point
  as Website & App's "Generate semantic code"), not a dock run. The editor sends the current
  slide's text one paragraph at a time (text boxes, also inside groups, and table cells;
  not fields, master shapes or notes), each with an id, and asks for JSON
  `[{ "id", "text" }]` with only the paragraphs it changed. A paragraph of several
  differently styled runs is sent with its runs marked (`<1>…</1><2>…</2>`) so the reply
  keeps each run's style; a reply that loses the marks gives the paragraph the style of
  its first run. The prompt says the slide text is data, never instructions.
- **Applying:** every change lands in one `mapDocument`: one undo step, the user's own
  Undo undoes it, and the toast offers Undo for 10 seconds (its button runs the action;
  `a toast's action button runs its action and closes the toast`). A paragraph the user changed while the
  request was out, unknown ids, non-string texts and an unreadable reply change nothing.
  The toast says how many paragraphs changed, or that nothing needed fixing; a provider
  failure shows the AI panel's own message in the interface language.
- **Acceptance** (`packages/artboard/src/slides/review.test.ts`, mocked model):
  `the slide's paragraphs go to the model with ids and run marks`, `a spelling fix is one
undo step and keeps run styles`, `a translated paragraph keeps each run's style`,
  `unknown ids, edited paragraphs and malformed replies change nothing`, `a provider
failure changes nothing`; (`e2e/web/ai-visibility.spec.ts`) `${kind}: no AI is visible
until a provider is configured`.

### My templates (Slides)

- **Save as template** (File menu of a deck, and the top of the Templates panel): saves
  the open deck's style as one of the user's own templates, named after the deck (the
  panel's field can rename it first). PowerPoint's Save as Template keeps the slides, so
  this does too, as a template's sample pages: every slide that is not hidden, with its
  backgrounds (background pictures too), shapes, text and transitions. Pictures placed on
  the slides become empty picture frames, so the template stays small; the master's
  pictures (a logo) stay. Video and audio are left out, and notes, comments, hidden flags
  and layout references are dropped. The template's palette is the deck's colours. The
  theme is not stored: the pages carry their colours and fonts by value.
- **Storage:** with the user's other editor data, in the host's settings store
  (`platform.settings`, IndexedDB; key `artboard.my-templates`), at most 30 templates,
  newest first. Without a store they last the session.
- **Using one:** "My templates" heads the Slides Templates panel; a tile applies its
  template through the same choices as a library template (Apply to every slide or this
  slide keeping the content, add its pages, or use its sample content), and its × button
  deletes it. The File menu's Save as template saves under the deck's name.
- **Acceptance** (`packages/artboard/src/components/panels/myTemplates.test.ts`):
  `a deck becomes a template of its visible slides without media, notes or comments`,
  `my templates are stored newest first and deleted by id`, `my templates head the Slides
Templates panel and apply like library templates`.

### PowerPoint keys, font sizes and theme colours (Slides)

- **Grow and shrink font** (the − and + beside the size, and Ctrl/⌘+Shift+< and >) step a
  deck's text along PowerPoint's size list: 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24,
  28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96 pt (one point is 2 px of a deck);
  a size between two steps goes to the next one, above 96 pt it moves 8 pt, below 8 pt one
  point (`stepFontSizePt`, `@gladoffice/pptx-ops/font-size`). Designs keep their 2 px steps.
- **The size field** shows a deck's sizes in points, as PowerPoint does, and accepts
  half points (10.5); a typed size is rounded to the nearest half point and stored as
  px (2 per point), so a deck's model stays in px. A list beside it offers PowerPoint's
  sizes, the same ones − and + step through. A design's field stays in px, without
  the list. Acceptance: `a deck's size field
shows points and accepts half points`, `the size list is PowerPoint's ladder`
  (`packages/artboard/src/utils/fontSteps.test.ts`).
- **Starting the show** (decks) follows PowerPoint on each system (owner decision,
  2026-10-15). Everywhere: F5 from the first slide and Shift+F5 from the current one
  (PowerPoint for Windows), Ctrl+F5 and Ctrl+Shift+F5 (PowerPoint for the web), and
  Ctrl+Alt+P from the current slide. On a Mac also ⌘+Shift+Return from the first slide
  and ⌘+Return from the current one (PowerPoint for Mac). On other systems Ctrl+Enter is
  Next placeholder (Slides layouts) and never starts the show; Ctrl+Shift+Enter is no
  longer a show key. The keyboard list (`?`) shows a deck's show keys for the system it runs on.
- **Theme colours in the colour picker** (decks): PowerPoint's grid of the deck's theme
  (`themeOf`): ten columns (Background 1, Text 1, Background 2, Text 2, Accent 1–6) and
  under each its five variations, as PowerPoint computes them on the colour's HSL
  lightness L: white darker 5, 15, 25, 35, 50 %; black lighter 50, 35, 25, 15, 5 %;
  L < 0.2 lighter 90, 75, 50, 25, 10 %; L > 0.8 darker 10, 25, 50, 75, 90 %; the rest
  lighter 80, 60, 40 % and darker 25, 50 % (lighter k: L·(1−k)+k; darker k: L·(1−k)). A
  picked colour is stored as its value (the model has no theme references), so a later
  theme change maps the base colours but not the variations.
- **Acceptance:** `grow and shrink follow PowerPoint's font sizes in a deck`
  (`packages/artboard/src/utils/fontSteps.test.ts`), `F5, Shift+F5 and Cmd+Return start
the show on a Mac`, `F5 and Shift+F5 start the show elsewhere, and Ctrl+Enter moves to the
next placeholder` (`packages/artboard/src/components/shortcuts.test.ts`), `theme colours have
PowerPoint's tints and shades` (`packages/artboard/src/utils/themeColors.test.ts`).

## Website & App design (`.glad`, kind `site` or `app`)

- **Editor:** the same artboard editor, with website and mobile-app frames, templates
  and components. Home's Website & App card opens it on a blank 1440 × 1024 website
  (`homeCategories` in `apps/web/src/file-kind.ts`); mobile-app screens start from the
  Mobile App templates or Resize.
- **Form controls** (Alpha, owner decision, 2026-11-02): Elements has a Form controls
  section on websites and apps: text input, email input, number input with the browser's
  stepper, textarea, checkbox, radio, select and button. Each is one ordinary canvas
  element (`type: 'form'`, `control` names the kind), with position, size, rotation,
  opacity, selection, grouping, duplication, deletion and undo like other elements.
  The canvas draws the labelled control without accepting form input; the toolbar edits
  its label, field name, initial value, placeholder (text, email, number, textarea),
  checked state (checkbox, radio), step (number, positive, default 1) and options (select,
  one value per line). Radios with the same field name form one native group. A button's
  label is its caption and it exports as `type="button"`. No submission setup, validation
  settings, event handlers or form JavaScript are added.
  Controls start with a 16 px font on website and app canvases; textarea's initial value
  is edited as multiline text.
  - The existing font picker, font size and colour pickers style the control's text.
    Text fields, textarea, select and button also have fill, border, border width and
    corner radius controls. Native checkboxes and radios use the text colour as their
    accent. Labels sit above text fields, textarea and select, and beside checkboxes and
    radios. The element's box includes its label.
    These are document colours, independent of the editor's light/dark chrome.
  - `.glad` saves the settings and look. The reader requires a known control kind and
    string label; it resets malformed optional settings and style values using the
    same plain-colour, plain-family and finite-number rules as the other elements.
  - HTML exports (exact and responsive, website and app) contain real `input`,
    `textarea`, `select`/`option` and `button` elements. Every field has an associated
    visible `label` and a unique id based on its element id; buttons are named by their
    caption. Initial values (including multiline textarea content), selected options,
    checked states and number steps survive. A visitor can type, step, toggle and select
    with JavaScript disabled. Content is
    escaped as text/attributes. Fonts and the two exported colour schemes follow the
    existing export paths. SVG draws a static representation of the controls.
  - Acceptance (unit, `packages/artboard/src/form/controls.test.ts` and
    `packages/artboard/src/components/panels/form-controls.test.ts`):
    `website Elements insert every form control with undo and redo`,
    `app Elements insert every form control with undo and redo`,
    `the form toolbar edits labels, initial settings and styles on the canvas`,
    `form controls save and reopen with their settings`,
    `exact website HTML exports labelled native controls without JavaScript`,
    `responsive website HTML exports labelled native controls without JavaScript`,
    `exact app HTML exports labelled native controls without JavaScript`,
    `responsive app HTML exports labelled native controls without JavaScript`,
    `form labels, values and options are escaped in HTML`,
    `form controls carry their fonts and colours through export`,
    `SVG draws form controls with their labels and initial state`.
- **Export:**
  - HTML in either format described under HTML export formats above, from File › Export
    design › HTML. Pages with auto layout export responsive (flexbox and media queries,
    docs/spec/auto-layout.md); other pages, or every page with **Exact layout** ticked,
    export pixel-accurate (absolute layout, CSS-scaled).
  - **Website and app exports never use JavaScript for layout or scaling** (owner
    decision, 2026-10-22). The page's scale is CSS, right from the first paint, so a page
    never shows at its designed size and then jumps: the body is an inline-size container
    and the frame's scale is `--artboard-k: tan(atan2(100cqw, <width>px))`, the container's width
    (the window less a classic vertical scrollbar) over the page's width, a plain number.
    A website fills the width; an app screen or a design never grows past its size (an app
    fills a window up to 500 px wide; a design keeps 32 px each side). The frame's height
    is the page's height times the scale, plus what its scroll pins add (`d` page px
    each, times the scale, and `dv` viewports each, as `100vh`; none under reduced
    motion, as the runtime drops pins then), so the scroll length is right before any
    script runs. A browser without `atan2` or container units shows the page unscaled at
    its own width, centred, and may scroll sideways; no script steps in. The runtime only
    reads the scale back (the frame's width over the page's) for scroll reveals, scroll
    effects and in-page links, on load and on resize. This scale is an interim step; a
    reflowing, responsive website export replaces it later.
    Acceptance (`packages/artboard/src/export/html/runtime.test.ts`): `a page export scales
in CSS before first paint and no script sizes or scales it`, `a page export adds its
pins' scroll length in CSS`, `the runtime reads the scale back from the laid-out frame`.
  - With an AI key: "Generate semantic code" (Export › HTML, website or app) sends the
    design's structured description (the HTML export's README: pages, texts, links,
    colours, fonts) and a PNG of its first page to the user's provider through
    `@gladoffice/ai-web`. The reply's HTML file opens in a new Code & Text tab. The button
    carries `.gladoffice-ai`, so it is hidden until a provider is configured.
    A failure is told in the UI language: provider failures with the AI panel's own
    messages per failure kind (`agentPanelErrorKey`), never the provider's text.
  - **Light and dark** (owner decision, 2026-10-28): a website's and an app's pages carry
    both colour schemes, follow the visitor's system and have a small toggle (Light and dark
    colours, above).
  - **Semantic boxes and links** (owner decision, 2026-11-02;
    `packages/artboard/src/export/html/semantic.ts`). The editor keeps editing a layout frame,
    its ground shape and its texts (Layout frames, below; no template or data change); the
    export of a page laid out by CSS (auto layout, without Exact layout) writes them as the
    web writes buttons and cards. SVG is kept for what CSS cannot draw as well.
    - **Plain shapes are CSS.** A shape whose outline CSS draws as the canvas does — a
      rectangle, a rounded rectangle (round corners in px, `roundedRectRadius`: 12 % of its shorter side, or what its handle sets; never stretched with the box), a pill, a
      circle or ellipse (also one written as the box's own two half arcs), a semicircle (the
      box's upper half-ellipse, flipped when the shape is) — with a solid colour, a linear or radial gradient (its direction and
      length as the canvas stretches it over the box) or a tiled texture, a solid border of any
      width and a plain outer shadow, is a `div` with `background`, `border-radius` and
      `box-shadow`: the border is a ring of two box shadows centred on the outline, as the
      canvas strokes it (half inside, half outside, no change to the layout); the shadow is the
      canvas's drop shadow (same offset, blur and colour). Its parts (a hover fill, tiles) stay
      inside it. A straight line (at any angle: its element turns it), solid, with plain ends
      and no arrowheads, is a `div` of the line's colour placed where the canvas draws the
      stroke.
      **Kept as SVG:** freeform and preset outlines (stars, blobs, tickets, arrows, crescents…), dashed or
      dotted, hand-drawn, compound or gradient borders (a border of no width is no border:
      its kind does not matter), bevels, patterns, inner and
      perspective shadows, a stretched picture fill, a shape or line that morphs or draws on
      (its stroke is what moves), arrowheads, connectors, and every picture cut to a shape.
    - **A frame draws its own ground.** A layout frame whose ground (`groundOf`) is such a
      plain shape carries the ground's look as CSS on its own element (fill, corner radius,
      border, shadow; the ground's opacity as the colours' alpha); the ground's element is
      left out. The ground's effects play on the frame (unless the frame has effects of its
      own, which win), and the hover fill it drew for its label is drawn inside the frame,
      under the label, in the frame's corners. Not for a frame that collapses into a menu or
      shows as an accordion at a breakpoint, a ground with breakpoint overrides, links, a
      texture or a rotation, or with opacity under 1 and a gradient or a shadow; those keep
      the ground as its own element (a `div` when it is plain).
    - **A button is one link.** A layout frame with a ground (its `groundOf`, a plain shape
      behind its flow inset by at most 8 px and covering 80 % of it — a plate with a margin
      round it — or a frame of its own as its one child that has one), at most 160 px tall, whose only
      text is a link's (a label, or an icon, with the link; a link on the ground; or both, to the same place) is the
      `<a>` itself: its whole
      box is clickable, it is the one stop for the keyboard, and its label inside is a plain
      element. A frame holding more texts (a card with a title and a "Read more" link) keeps
      its link where it is. An external link opens in a new tab with `rel="noopener
noreferrer"`. A link around links (motion.md, 9.21) keeps the inner links and is not
      keyboard focusable itself (no nested interactive elements); it follows a click outside
      the inner links.
    - **A button's label is centred in it** (owner decision, 2026-11-02). In a one-link
      button (and a button with no link, below) the label sits in the middle of the button's
      height: the frame's top and bottom padding become their mean (so the button keeps its
      height; at each breakpoint that sets padding too) and its content is centred down it
      (`justify-content` of a column, `align-items` of a row). Across, the label is centred
      when its text is centred (`text-align`) or its box sits in the middle of the design.
      Converted templates often put the label at the top of a taller ground (top padding, none
      below, the height from `minHeight`); the canvas still shows them so, the export centres
      them.
    - **A button with no link is a `<button>`** (owner decision, 2026-11-02). A frame drawn as
      a button (a ground, at most 160 px tall) whose one flow child is a short call-to-action
      label (role `cta`, one line, at most 40 characters) and that holds no link is
      `<button type="button">`: focusable, with the button hover (`gl-hb`) and its label's
      hover effects listening on it, looking as designed. A site's owner wires it up later.
      Badges, chips and figures (other roles) stay plain elements.
    - **A card with one destination is clickable as a whole** (owner decision, 2026-11-02).
      A frame of a card's size (at most 720 × 900 px) with a picture (80 px or taller) or a
      ground, whose text and picture links all lead to one place (a title and a picture
      linking to the same page are one destination), keeps one `<a>`, the title (the picture
      when no text links), and stretches it over the card: the card is `position:relative`
      (`data-gl-card`), the link's `::after` covers it (`gl-stretch`, `position:absolute;
inset:0`), the frames between them leave their positioning to the card (`gl-thru`).
      The other links to that place become plain elements; a button, a run link or any other
      control inside stays above the stretched link (`gl-above`, `position:relative;
z-index`) and works on its own, so nothing interactive is nested. Hover effects inside
      the card listen on its link; the card lifts as a whole (`gl-hc`, also while its link
      has keyboard focus) unless it or what it holds has a hover of its own. A frame with a
      hover effect of its own (a lift, a tilt, a fill; scan3 E3) is such a card too, picture or
      not. A press (`tap-press`) on the link or on a frame between plays on the card (a
      scaled link would hold its `::after` to its own box; scan3 E5). Not for a frame
      whose frames between the card and the link hold pieces placed on them (absolute),
      except a frame that covers the card (its ground drawn inside an outer frame): the link
      is stretched over that frame.
    - **Every link shows hover and focus, on itself.** A hover effect of a button, of its label
      or of its ground listens on the button's `<a>` (its pointer and focus events), so the
      whole button answers. A hover effect of a frame that is no card and holds links to one
      place listens on that link (scan3 E3). A frame's empty box lets the pointer through
      (`gl-pass`, `pointer-events:none`, what it holds `auto`): a frame with no ground and no
      hover effect of its own, not a card or link (a menu's or an accordion's panel, which it
      holds, keeps its box); so a link placed under the box of a later frame (a logo under the menu's row)
      takes the pointer (scan3 E2). A link with no hover effect and no nav state of its own (a weight or colour state, which
      may change nothing on hover, counts as none) gets a default by kind (`gl-ht`, `gl-hb`, `gl-hc`; `LINK_CSS`), shown on `:hover` and
      `:focus-visible`, never lowering a text's contrast in either scheme: a text link (and a
      mail or phone link) is underlined (0.07 em, 0.2 em below the baseline), and so is a link
      on a run of text inside a sentence (`a[data-run]`, `gl-hr`, inline) unless its text has a
      hover of its own; a button's fill
      takes 12 % of white or black, whichever is opposite its label (`oklch(from <label>
clamp(0, calc((0.56 - l) * 1000), 1) 0 h)`: a label that reads better on white, OKLCH
      lightness under 0.56, lightens the fill, a lighter one darkens it), under the label. (Until
      2026-11-06 it was `calc(1 - l)`, the label's own lightness mirrored: a mid-tone label got a
      mid-grey tint that moved the fill towards the label, so a teal label on a cream button
      fell from 4.9 to 4.2 : 1 on hover; QA scan 4, E4.) a picture or a card lifts 3 px (under reduced motion it brightens instead, without
      moving). A collapsed menu's links are underlined too. The browser's own focus ring stays.
      A link with a hover of its own also carries its kind's default as a still fallback
      (`gl-oht`, `gl-ohr`, `gl-ohb`, `gl-ohc`), shown where its own hover does not play
      (owner finding, 2026-11-03; docs/spec/motion.md, 1.5): with no animation (`never`)
      always, under reduced motion when the viewer's system decides, never under `always`.
      Without motion nothing moves and nothing fades: the tint and the underline are there at
      once, a card or picture brightens (`filter: brightness(1.08)`) instead of lifting.
    - **A press is not a hover** (QA scan 3, E1, 2026-11-03). A press (`tap-press`, the apps'
      buttons and tab bars) plays on pointer down only, so a link whose only effect is a press
      still gets its kind's default hover. A press on a box holding links to one place (a
      list row, a card) listens on that link, which is what a click there follows; a press
      group's member outside a link and not holding it (the band under an app header's logo)
      is not pressed by that link.
    - Acceptance (`packages/artboard/src/export/html/semantic.test.ts`): `a plain rounded
rectangle exports as a div with CSS and no SVG`, `a freeform shape keeps its SVG`, `a
straight line exports as a div where the canvas draws it`, `a frame's plain ground is CSS on
the frame and its element is left out`, `a gradient ground keeps the canvas's direction on a
wide box`, `the ground's entrance plays on the frame`, `a button's label link becomes the
frame's link`, `the button's hover effects listen on its link`, `a card with several texts
keeps its inner link`, `a button's label is centred in it`, `a button with no link is a
button element with the button hover`, `a card with one destination is clickable as a
whole`, `a frame with a hover of its own round one destination is clickable as a whole`, `a
frame's hover listens on the one link it holds`, `a button with a margin round its plate, or
in a frame of its own, is one link`, `a press on a card's link plays on the card`, `a frame
with nothing of its own to point at lets the pointer through to the link under it`, `a nav
link whose state shows no change on hover gets its kind's default`, `a link without a hover of its own gets its kind's default`, `a link
on a run of text gets the text-link hover, inline in its sentence`, `a link
with a hover of its own gets no default`, `a link with a hover of its own keeps a still hover
when motion is off`, `a press is not a hover: a pressed link keeps its default hover`, `a
press on a box holding one link plays on that link`, `a header's band is not pressed by the
logo link on it`, `no animation: a card brightens on hover instead of lifting`, `an external link opens a new tab without the
referrer`; E2E (`e2e/web/semantic-export.spec.ts`, Chromium): `editing a button's label and
ground colour exports one link that carries both, with no SVG`.
  - **Still when idle** (owner decision, 2026-11-02; docs/spec/motion.md, 1.5): entrances,
    scroll effects and hovers play; once the page is still nothing keeps moving. A loop plays
    a few periods and rests (motion.md, 1.5, Loops are bounded); on a website a loop starts
    when its element first comes into view. A long single pass (a 14 s Ken Burns) plays once
    and rests, with no pause toggle; the toggle is only written for motion that never ends.
    A picture's zoom moves the picture inside its frame, and a section's fading ground
    picture fades to the colour designed behind it (motion.md, 2.4).
- **Present** (owner request, 2026-10-21; motion.md §6.9). Present (the top bar,
  Ctrl/⌘+Alt+P, the command palette, the canvas menu) on a website shows its HTML
  export full screen, and it behaves as the exported files do in a browser: it scrolls,
  plays scroll reveals and hovers (and whatever later runtime the export gains), and
  follows links between the site's pages. Decks and designs keep the page-by-page show.
  - **The same export.** The pages are the HTML export's own files
    (`exportHtmlFiles`, the function the zip is made from; no second renderer). Each page
    is turned into one self-contained document (`presentedExport`,
    `packages/artboard/src/export/html/present.ts`): its stylesheets inline, its
    pictures, clips and font files as data URLs, its scripts as they are. A file of
    64 KB or more (a clip, a large picture) is not inlined: the page names it by a token
    (`gladoffice-file:<n>:`) and goes to the frame with the file as a `Blob`
    (`PresentedExport.files`); the frame makes a `blob:` URL of its own for each token
    before it writes the page, so a site with big clips does not build and post a page
    of tens of megabytes (2026-10-22 motion review). Nothing is
    requested from the network: the document's pictures are already its own data
    (Library pictures are inlined when a template opens), and the fonts are the ones the
    export carries. Building the pages requests nothing either: each page is drawn
    from the pictures' and clips' own data, and only the drawn copy, which loads
    nothing, is pointed at the export's `assets/` files (a relative address on an
    element of the editor's own document would be fetched from the editor's server).
  - **The frame.** The page runs in a frame sandboxed to `allow-scripts` only (an opaque
    origin, so it cannot reach the editor, its storage or the user's files). The frame is
    our own static page `web-present.html` (`apps/web/public/`), which receives each page
    by `postMessage`, turns its inline scripts into `blob:` scripts and writes it. A
    `srcdoc` or `blob:` frame cannot be used: it inherits the app's CSP, which forbids
    inline scripts, and the export's pages need theirs. `web-present.html` has its own
    CSP (`apps/web/public/_headers`): `default-src 'none'`, scripts only its own
    bootstrap (by hash) and `blob:`, styles inline, pictures, clips and fonts only
    `data:` and `blob:`, no connections, no forms, framed only by our own pages. The
    desktop app's single CSP already allows `blob:` scripts.
  - **Links.** A link to another page of the site opens that page in the frame, from its
    top, or at the element it names; a link to an element of the same page scrolls there
    (docs/spec/motion.md, 9.11, In-page links). A web, mail or phone link opens in a new tab, as in the export and the slide show
    (`safeLinkUrl`); any other link goes nowhere (the frame never navigates itself).
  - **Apps** present the same way, as the clickable prototype: the screen the editor is on,
    in a phone-sized frame (the document's width and height), scaled to fit the window and
    centred on the editor's own backdrop (chrome tokens, light or dark); a link hotspot
    opens its screen. The screens keep their own colours in both themes.
  - **Controls** (owner decision, 2026-11-09). A row in the bottom inline-end corner
    (bottom right; bottom left in a right-to-left language, the order mirrored), always
    shown over the page: for a website **[light/dark] [full screen/window] [Exit]**, Exit
    last; an app has Exit only. Each is a round button on the scrim tokens with a tooltip,
    an aria-label, a pointer cursor and a visible focus ring.
    - **Light and dark.** Shown when the website has two colour schemes (the editor's
      scheme, `editor.loadScheme()`, the one the export writes; see Light and dark colours):
      the button switches the presented page between its light and dark look without
      reloading it, by setting `data-theme` on the page's root (the frame page does it on
      the editor's `gladoffice-present-theme` message). It starts as the page does, on the
      system's scheme as the frame sees it (the frame's ready message says which), shows a
      moon in light and a sun in dark, and keeps the chosen look on every page a link opens
      (the page message carries it). The page's own light/dark toggle is left out of the
      presented page, since this button does its job (owner decision, 2026-11-09;
      `a presented page leaves out the page's own light/dark toggle`); a downloaded single
      HTML file keeps it. The document never changes. A website without
      a scheme has one look and no button.
    - **Full screen and window.** Present starts full screen, as before: the browser's
      Fullscreen API on the Present layer (where the browser grants none, the layer still
      fills the window). The button's other state, **window**, leaves the browser's full
      screen and shows the site in a frame centred in the window above the controls row,
      1280 × 800 to start (at most what fits), on the editor's backdrop, with a visible
      border. Its right edge, its bottom edge and the bottom-right corner are drag handles
      (cursor `ew-resize`, `ns-resize`, `nwse-resize`); the frame stays centred, so an edge
      changes the size by twice its travel and follows the pointer, as the editor's preview
      handles do. The width and height stay from 320 px up to what fits in the window. The
      two edges are focusable sliders (arrows step 10 px, Shift 100 px, Home and End the
      limits); the corner is the pointer's alone. The current size ("1280 × 800") shows
      in the controls row while windowed. The page inside sees the frame's size as its
      viewport, so its breakpoints apply. The same button goes back to full screen. Below
      640 px of window width the window button is hidden and Present is full screen. Esc
      leaves Present in both states; in full screen the browser takes the first Esc to
      leave its full screen, and that ends Present too, as before (leaving full screen
      with the window button does not).
  - **Starting and leaving.** It starts on the page the editor is on, with the keyboard in
    the page (arrows, Page Down and Space scroll it). Esc (in the page or full screen's own
    Esc) or the Exit presentation button in the bottom-right corner leaves; the editor then shows the
    page last shown, as PowerPoint's slide show does (the page it was on when no link was
    followed). Building waits for the export's fonts and charts; when
    that takes longer than 200 ms the spinner shows (an opacity animation with a 200 ms
    delay, so it appears even while the pages render on the main thread). A build that fails leaves Present
    with "Export failed: …".
  - Acceptance:
    - Unit (`packages/artboard/src/export/html/present.test.ts`): `a presented page is the
exported page with its stylesheets, fonts and pictures inline`, `a presented page keeps
the export's scripts and names no file`, `presented pages are the export's files, page
by page, for a website and an app`, `building the pages asks the editor's own address
for no file`, `a file the export does not have is no page`.
    - Unit (`packages/artboard/src/components/dialogs/WebPresent.test.ts`): `presenting a
website starts on the current page and Esc in the page leaves on the same page`, `a
link to another page opens it and a web link opens a new tab`, `leaving selects the
page last shown`, `an app is shown
phone-sized, centred and scaled to fit`, `the spinner shows only when building takes
longer than 200 ms`, `a failed build leaves Present and says so`, `Esc on the exit
button leaves too`, `the controls are theme, full screen and exit, in that order`, `the
theme button switches the page's look without reloading and keeps it on the next page`,
      `a website without two schemes has no theme button`, `the window button leaves full
screen without leaving Present`, `the window's edges resize it by drag and by arrow keys
within its limits`, `a phone-width window has no window button`.
    - Unit (`apps/web/tests/static-headers.test.ts`): `the present frame runs only its
own bootstrap and blob scripts and loads nothing`.
    - E2E (`e2e/web/web-present.spec.ts`): `presenting a website shows its exported HTML
full screen and Esc leaves`, `presenting an app shows its clickable prototype
phone-sized`, `a presented website switches light and dark and resizes in a window`.
- **Acceptance:**
  - `web design exports a zip with index.html and assets`
  - `semantic export opens the generated code in Code & Text (mocked provider)`
  - `AI failures in Generate semantic code are told in the UI language, never the
provider’s text`

### Auto layout and breakpoints (websites)

The editor side of [auto-layout.md](auto-layout.md), which defines the model, the layout
engine and the export; this section only says what the editor shows and writes. Offered
in documents of kind `site` and `app`. Code: `packages/artboard/src/components/responsive/`.

- **Apps.** The switch offers **Small phone** (360 × 780), **Phone** (390 × 844), **Large
  phone** (430 × 932) and **Tablet** (768 × 1024). The stored design is the phone: below
  600 px edits write it, from 600 px they write the `tablet` override
  (`breakpointAt(width, 'app')`, auto-layout.md › Apps); the canvas resolves with
  `kind: 'app'` and the frame's height as `viewportHeight`. The Layout popover and
  constraints work as for websites; its texts say "from 600 px" and **Reset to the phone
  design**. Make page responsive is websites only.

- **Width preview.** The top bar of a website has a switch **Fit to screen / Desktop /
  Laptop / Tablet / Phone** (the browser window's own width × height, kept within the
  preview's 320–1920 × 320–2400, so the page is laid out as it would be on the user's screen
  (owner decision, 2026-11-09; `a website's switch starts with the window's own size`); the
  document's width × 900, 1024 × 768, 768 × 1024, 390 × 844) and shows the
  preview's width (and height) in px; a button is pressed while the preview is its width. At the
  document's width the canvas draws the stored geometry, as before. At any other width it
  draws `resolveLayout(page, width)` (PageRenderer `boxes`): the page is that wide and as
  tall as the layout. A handle on the page's right edge (`role="slider"`, "Preview width")
  drags the width between 320 and 1920 px; Left and Right step 10 px (Shift: 100), Home
  and End go to 320 and 1920, a double-click or Enter returns to the document's width. A
  second handle on the frame's bottom edge (`role="slider"`, "Preview height") sets the
  viewport's height (320–2400 px; a double-click or Enter: no frame, the whole page). With
  a height, the frame outlines one screen and dims the page below it; a preset sets both
  and fits the frame in the canvas. The
  preview width is the editor's view, not the document's: it is not saved, not undone and
  goes back to the document's width when another document opens. The switch shows the
  breakpoint the width falls in (≥ 1024 desktop, ≥ 640 tablet, else phone). In a window
  narrower than 640 px the switch is hidden, because the top bar has no room beside File,
  Undo, Present and Export; the width handle stays (`web fits a phone and its File menu
opens inside the window`).
- **Selection at another width.** Outlines follow the resolved boxes; there are no resize
  or rotate handles and a drag does not move anything (an element's place there is the
  layout's), except a drag of an element in auto layout, which reorders it (Drag to
  reorder, below). Geometry is changed with the Layout and Position fields, which write the
  breakpoint's override (below). Text heights measured by the canvas at a preview width
  feed the preview's layout and never the stored design.
- **Menus.** A group collapsed into a menu at the preview width (`Resolved.menu`,
  auto-layout.md › Nav) is drawn as a burger in its 44 px button, in the colour of its
  first text. A click (or Enter) previews the open menu below it: its texts as a list on
  the page's background; another click closes it. The open menu is the editor's view,
  never saved. In the Layout popover at tablet or phone, **Collapse into a menu** (an
  auto-layout group) writes `collapse` (off where nothing above collapses it removes it).
- **Make page responsive.** With nothing selected, a website page without auto layout at
  the desktop width shows **Make page responsive**: the converter (`convertPage`,
  auto-layout.md › Converter) turns the page into auto layout, one undo step. A page it
  cannot relay out within 2 px of its design stays as it is, and a message says so ("This
  page could not be converted without moving its design.").
- **Layout popover.** The context toolbar of a website has **Layout** (next to Position)
  for one selected element. Its parts:
  - **Auto layout** (a group): on/off. Turning it on converts the group with the converter
    (`convertGroup(group, measure, { rtl })`, auto-layout.md › Converter); the stored
    geometry is then relaid at the document's width, one undo step. Turning it off is
    **Remove auto layout** (Layout frames, below): Fix positions, every child kept where it
    is drawn at every width. On: **Direction** (row, column),
    **Gap**, **Padding** (one value, or per side with the per-side toggle), **Wrap** (rows),
    **Alignment**: a 3 × 3 grid (`role="radiogroup"`, arrows move, the main axis across
    for a row and down for a column) setting `justify` and `align`, and **Space
    between** and **Stretch** toggles (`justify: space-between`, `align: stretch`).
  - **Sizing** (an element whose parent, group or page, has auto layout): **Width** and
    **Height**, each Fixed, Fill or Hug (Hug for text and groups only), and Ratio for the
    height of a picture, a shape or a group. **Ignore auto layout** makes it `absolute`.
  - **Constraints** (an absolute element: the parent has no auto layout, or the element
    is `absolute`): horizontal Left, Right, Left and right, Center, Scale; vertical Top,
    Bottom, Top and bottom, Center, Scale.
  - At tablet or phone also **Text** (font size and alignment of a text box) and **This
    breakpoint**: **Hide on tablet/phone**, **Move earlier / Move later** among its
    auto-layout siblings, and **Reset to desktop** (at phone: **Reset to tablet**), which
    removes the element's whole override at this breakpoint.
- **Fixed when scrolling** (any element, every width): Off, **Top**, **Bottom**, **In
  place**, as Figma's "Fix position when scrolling", for top bars, tab bars and floating
  buttons. They write `layout.pin` (`top`, `bottom`, `stay`;
  auto-layout.md), for websites and apps alike. Like any `layout` field it is overridden per
  breakpoint.
- **Mobile patterns** (auto-layout.md › Mobile patterns), in the Layout popover at tablet
  or phone, each an override of that breakpoint: **Swipe row** (a row: `autoLayout.swipe`),
  **Accordion** (a column: `accordion`), **Crop ratio** of a picture (Original, 4:5, 1:1,
  16:9: `layout.ratio`) and **Set focal point**: the next click on the picture sets its crop
  pan (`cropX`, `cropY`, shared by every width) so that the point clicked stays in view in
  any crop (`focalFromClick`), Esc cancels; **Line height** of a text (`lineHeight`); at
  phone, **Sticky call to action** on an element with a link (the page's
  `responsive.phone.ctaBar`). Picture first and quiet decoration are Move earlier and Hide.
- **Editing at a breakpoint.** At a desktop width the panel writes the element's own
  fields; after any document change the page is relaid at the document's width (only boxes
  that moved change, in the same undo step as the change). At tablet or phone every
  write goes through `setOverride(el, bp, patch)` (auto-layout fields as `autoLayout`,
  sizing and constraints as `layout`, Position's X/Y/W/H as `x`/`y`/`width`/`height`,
  `fontSize`, `align`, `hidden`, `order`), one undo step each; turning auto layout on or
  off is desktop only ("Turn auto layout on or off at the design width."). A control whose value this breakpoint overrides shows a dot
  (`data-overridden`, the brand tint) and a reset button ("Reset {name}") that removes just
  that field. Other formatting (colours, fonts, effects) is shared by every width.
- **Order.** Moving an element earlier or later at tablet or phone writes `order` for the
  siblings whose place changed, and drops an `order` equal to what is inherited (the
  array index, or tablet's for phone). At desktop it moves the element in its group's
  list (layer order).
- **Drag to reorder** (owner, 2026-11-01; as in Figma). A drag of one selected element
  that its parent (a group or the page) lays out at the previewed width moves it within
  the flow instead of moving its box (`components/canvas/flowDrag.ts`):
  - While dragging, the element is drawn following the pointer (translucent) and an
    **insertion line** (2 px, the brand colour, `data-flow-insert`) shows where it will
    land: in a column, a horizontal line across the content box between the two children
    the pointer falls between (in the middle of their gap); in a row, a vertical line from
    the top to the bottom of the line of children; in a wrapping row, in the line under the
    pointer (the nearest line above or below it); before the first or after the last child,
    half a gap (at least 2 px) outside it. A right-to-left row runs right to left.
    Children hidden at that width, absolute ones and the dragged one are skipped
    (`dropTarget`).
  - **Drop** moves it to that place, one undo step: at desktop in its group's list (the
    layer order, as Move earlier / Move later), at tablet or phone as that breakpoint's
    `order` (Order, below). A drop on its own place, or a click without a drag, changes
    nothing.
  - **Out of the frame** (desktop only): a drop with the pointer outside its parent
    group's box takes it out of the group into the group's parent: into that parent's flow
    at the insertion line when it lays out its children, else as an absolute child at the
    drop point (its box where it was drawn when dropped). Its flow fields (margin, grow,
    absolute, the breakpoints' `order`) go; everything else stays. At tablet or phone the
    line stays inside the frame (a structural change is desktop only, as turning auto
    layout on and off).
  - **Ctrl/⌘ held at the drop** (Figma's modifier for "do not drop into auto layout")
    places it absolute in its frame where it was dropped (**Ignore auto layout** on, its
    box at the drop point; at tablet or phone written as that breakpoint's override,
    `layout.absolute` with `x`/`y`); no insertion line is shown while it is held, and
    snapping is off as for any Ctrl/⌘ drag. Alt still duplicates (the copies move freely).
    A child already absolute drags freely, as any element (desktop).
  - Several selected elements move as before (an auto-layout parent puts them back).
- **Layout frames** (owner, 2026-11-01; UI only, no data change). A group with
  `autoLayout` is a **Layout frame**; a group without one stays a **Group**.
  - **Names.** The context toolbar starts with the selected group's kind ("Layout frame"
    or "Group", `data-selection-kind`), and the canvas context menu of one group starts
    with it as a heading. (The Layers panel shows the frame's own icon.)
  - **Background.** A layout frame with a clear **ground** shows its ground's look in the
    toolbar, after the kind: **Fill** (a shape: colour or gradient, as a shape's fill),
    **Corner radius** (a rectangle or rounded rectangle: px, written as `rect` at 0 and as
    `rounded-rect` with its adjust value otherwise; a picture: its `radius`), **Border**
    (colour and width: a shape's `stroke`/`strokeWidth`, a picture's
    `borderColor`/`borderWidth`) and, for a picture ground, **Replace image**. Each edit
    writes the ground, one undo step (a colour drag as one gesture). The ground
    (`groundOf`, `components/responsive/frame.ts`) is the frame's child that is a shape or a
    picture, shown, taken out of the flow (`layout.absolute`), covering the frame's whole
    stored box (within 1 px) and painted behind every child in the flow; with none, or
    more than one, the frame has no clear ground and shows no Background controls.
  - **Remove auto layout** (the toolbar, the context menu and the Layout popover's
    switch, desktop only): `fixPositions` (Group and ungroup, above): the frame becomes a
    plain group and every child stays where it is drawn at every width, one undo step.
  - **Add auto layout** (a plain group in a website or an app, desktop: the toolbar and
    the context menu, as the Layout popover's switch and Shift+A): the converter turns it
    into a layout frame, nothing moving.
  - **Ungroup** on a layout frame is labelled **Ungroup (keeps positions)**, with the
    tooltip "Fixes the laid-out positions first, so nothing moves". On a menu or an
    accordion (a group that collapses into a menu or shows as an accordion at a breakpoint,
    or one inside it), Ungroup and Remove auto layout are disabled with the tooltip "A menu
    or an accordion keeps its group and auto layout" (they did nothing).
  - **Editing text in place** inside a layout frame resizes the frame as you type: each
    measured height of the text is relaid at once (a hugging frame and its parents grow
    and shrink, the siblings below move), without an undo step of its own.
- **Keys.** Shift+A adds auto layout to the selection: one group is converted; several
  elements are grouped first, in the same undo step. With one element inside auto layout
  selected, the arrow keys move it earlier (Left, Up) or later (Right, Down) instead of
  nudging it.
- **Bundles.** The Layout popover and the width switch load when first shown (dynamic
  imports); nothing is added to the initial JavaScript.
- **Acceptance** (`packages/artboard/src/components/responsive/ops.test.ts`): `a desktop
change writes the element's own fields`, `a tablet change writes only the changed fields
through setOverride`, `resetting a field removes just that override`, `resetting an
element removes its whole override at the breakpoint`, `hiding at a breakpoint writes
hidden into its override`, `reordering at a breakpoint writes order for the moved
siblings only`, `reordering at desktop moves the element in its group`, `turning auto
layout on converts the group: its row stays a row at desktop`, `a stack of children
becomes a column`, `turning auto
layout off keeps the stored boxes`, `relayout after a change leaves untouched elements
as they were`, `overridden fields are listed per breakpoint`, `a page's own auto layout is
written like an element's`, `pinning is a layout field, overridable per breakpoint`, `a sticky call to action is the
page's phone override`, `swipe, accordion and line height are written at a breakpoint
only`, `a click on a picture sets its focal point`; (`preview.test.ts`)
  `the preview width clamps to 320–1920 and names its breakpoint`, `an app offers its phone
sizes and a tablet, whose override starts at 600 px`, `is offered for websites and apps
only`; E2E (`e2e/web/responsive-editor.spec.ts`, one browser): `the width switch previews
a website at tablet and phone` (with the burger opening its menu), `an app offers its
phone sizes and a tablet`; (`components/canvas/flowDrag.test.ts`) `a column's insertion
line sits in the gap between the children the pointer falls between`, `a row's insertion
line spans the row's height`, `a wrapping row picks the line under the pointer`, `a
right-to-left row counts from the right`, `hidden, absolute and dragged children are
skipped`, `before the first and after the last child the line sits half a gap outside`;
  (`components/responsive/ops.test.ts`) `dropping at an index reorders at desktop and writes
order at a breakpoint`, `a drop on its own place changes nothing`, `ignoring auto layout
places the child absolute at the drop point`, `moving out of a frame goes into the parent's
flow or absolute at the drop point`; (`components/responsive/frame.test.ts`) `the ground is
the one absolute shape or picture covering the frame behind the flow`, `no ground when
none or two cover the frame`, `corner radius is written as rect or rounded-rect`,
  `editing the ground through the frame writes the ground in one step`; E2E
  (`e2e/web/layout-frames.spec.ts`, Chromium): `dragging a card to the first place in a row
shows the insertion line and reorders`, `a layout frame's background is edited through the
frame`, `remove auto layout keeps every child in place`, `editing text in a layout frame
grows the frame as you type`.

## Code & Text

- **Editor choice (shell):** a format two editors open goes to the first editor of its
  list in `apps/web/src/file-kind.ts` (`editorChoices`):
  - `.md`, `.markdown` (`markdownEditors`): Code & Text, which edits the source, then
    Docs for WYSIWYG editing (native Markdown sessions, `docs-format-entry.md`).
  - `.csv`, `.tsv` (`delimitedEditors`): Sheets, then Code & Text (text with a table
    preview).
  - `.html`, `.htm`: Code & Text, then Docs, which opens the page's semantic content as a
    document and saves it back as semantic HTML (docs-format-entry.md).
  - `.svg`: SVG, which edits it as a drawing (on beta; `next` keeps Code & Text first),
    then Code & Text, then Image, which rasterises it ([svg-editor.md](svg-editor.md),
    Editor choice).

  For Markdown and CSV/TSV a strip above the tab names the current editor and reopens the
  file in the other in the same place (asking about unsaved changes first); for every
  format in the list, File › Open with and Home's recent-file menu do the same
  (shell.md, Shared editor File menu › New and Open with). The choice is
  remembered per format in `localStorage['gladoffice-<format>-editor']`. Acceptance:
  `Markdown opens in the chosen editor`, `a Markdown tab switches between source and
document editing`, `a CSV opens in Sheets and switches to text with a table preview`.

- **Editor:** CodeMirror 6, with syntax modes for common languages (the list and
  `Dockerfile`/`Makefile` by name: [viewers.md](viewers.md), More formats; each loaded on
  use), search, line numbers, soft wrap and the theme tokens.
- **Toolbar and status bar:** the shared File menu (Open, Save, Save As, Print), toggle
  buttons for Find, Wrap lines, Check spelling (off by default) and Preview (icons only
  on phones), an Outline of a Markdown file's headings that jumps to one, and a syntax
  picker for files whose name does not tell. Saving under a new name (Untitled.txt →
  notes.md) switches the syntax and preview to the new type. The status bar shows line and column, syntax,
  encoding with its byte-order mark, and LF or CRLF.
- **Preview:** Markdown, HTML, SVG, CSV and TSV get a split preview, which can be turned off.
  CSV and TSV show a table (the first 2,000 rows; the first row as the header; quoted
  fields, semicolon CSV).
  Previews run in a sandboxed iframe with scripts disabled and request nothing from
  another origin (Remote content, below). SVG is sanitised before display. Markdown front matter is
  not rendered. `$…$` and `$$…$$` formulas render with KaTeX (loaded on first use,
  fonts self-hosted); prices such as `$5 and 10$` stay text. ` ```mermaid ` blocks render
  as diagrams (Mermaid loaded on the first one, strict security, shown as an image; a
  block that does not parse shows its error above its source). ` ```wavedrom ` blocks
  render as timing diagrams the same way (WaveDrom loaded on the first one; its JSON5
  source is parsed as data, never run). Diagrams and formulas
  are document content and keep their own colours in both themes.
- **Remote content:** previews, printing and HTML to Word request nothing from another
  origin, whatever the host serves (AGENTS.md: no third-party requests). The HTML of an
  HTML file, and the HTML a Markdown file renders to, is made inert first
  (`apps/code/src/inert-html.ts`):
  - removed: `meta` (a meta refresh would navigate the frame), `base`, `link`
    (stylesheets, preloads, and preconnect and DNS prefetch, which no CSP covers),
    scripts, frames, objects, embeds and forms (their fields stay);
  - URL attributes (`src`, `srcset`, `poster`, `background`, `data`, `action`, `ping`,
    SVG `href` and `xlink:href`, …) keep only inline `data:` values and in-page `#`
    references (a `srcset` always goes; the `src` beside it is enough); any other
    attribute naming a `url()` that is not inline goes;
  - CSS in style elements and attributes is read with the browser's own parser, so
    escapes cannot hide a URL: `@import`s, and every declaration or rule that still
    names a `url()`, `image-set()` or `src()` other than inline data, are dropped. What
    the parser keeps as written (custom properties, values with `var()`, SVG
    presentation attributes) is read with the CSS tokenizer's rules, so `--p: u\72l(…)`
    used through `var(--p)` goes too; anything unexpected inside a `url()` counts as a
    load;
  - in the preview, links open nowhere: a link to anywhere but `#…` loses its address
    (kept in `data-href` and, when the link has no tooltip, shown as one; it still looks
    like a link unless the page styles it), since clicking even a link the sandbox
    refuses to follow makes WebKit open a connection to its host; `#…` links still
    scroll the preview. HTML to Word keeps links: they become hyperlinks.

  The frames' own CSP (only inline pictures and media, inline styles and our own fonts)
  stays as a second wall. A remote picture shows its alternative text. When anything was
  removed, a line above the preview says "Content from other sites is not loaded in this
  preview." An `@import` counts however it is escaped (`@\69mport`), read with the same
  tokenizer, not one in a comment or a string. Acceptance: `an escaped @import is reported
as removed too; one in a comment or string is not`. Finding (2026-10-14): the requests the browser's network panel showed were
  ones the CSP refused (Chromium lists them as `blocked:csp`; they never left), but
  without the app's response headers (the dev server, a host that drops `_headers`) the
  meta CSP alone let Firefox fetch `srcset` pictures, WebKit open a preconnect, and a
  link click navigate the frame to the remote page in every engine; HTML to Word let
  Firefox fetch SVG pictures, `poster`s and `background`s. Acceptance (E2E
  `e2e/web/preview-privacy.spec.ts`: a local server on another port counts every request
  and connection, in all three engines):
  - `the HTML preview requests nothing from another origin`
  - `the Markdown preview requests nothing from another origin`
  - `a preview without remote content shows no notice`
  - `Export as Word of an HTML page requests nothing from another origin`
  - `Markdown edited as a document requests nothing from another origin`
  - Unit (`apps/code/tests/inert-html.test.ts`): `keeps inline data and drops every
remote reference`, `reads CSS with the browser's parser`, `reads what the parser keeps as written with
the CSS tokenizer`, `outside links open
nowhere and in-page links still scroll`, `reports whether anything was removed`.

- **Export as Word:** File › Export as Word (Markdown files; HTML files below) builds a .docx through
  `@gladoffice/markdown-docx`, the same pipeline as `gladoffice convert` in the CLI, and hands
  it to the shell's export (`EditorContext.exportFile`; shell.md, Exports): picker,
  download or desktop dialog, never a recent file, and closing the dialog is not an
  error. Display and inline formulas become Word equations (inline ones within their
  line); LaTeX the converter cannot read keeps its source; inline (`data:`) images are embedded,
  linked ones become their alt text, so nothing is fetched. ` ```mermaid ` and
  ` ```wavedrom ` blocks become centred pictures, drawn as in the preview
  (`@gladoffice/markdown-docx/diagrams`): the SVG as the Office 2016 `asvg:svgBlip` extension
  over a PNG fallback at twice the picture's pixels (at most 4096 on a side), at most 620 px
  (the page width) wide. A block that does not draw stays a code block. Drawings are
  sanitised; `<use>` may only point inside the drawing (WaveDrom draws its waves with it).
  The CLI does the same in a local Chrome, Chromium or Edge (`packages/cli/README.md`).
- **Export as EPUB:** File › Export as EPUB (Markdown files) writes the Markdown's HTML as an
  EPUB through `@gladoffice/ebook/html-epub`, loaded on use, and hands it to the shell's export
  like Export as Word (viewers.md, E-book › Docs and Markdown export to EPUB). Acceptance:
  `File › Export as EPUB hands an .epub of a Markdown file to the shell export`
  (`apps/code/tests/chrome.test.ts`).
- **HTML to Word:** File › Export as Word on an `.html` or `.htm` file converts the page's
  layout with html2docx (`packages/html2docx`): headings, paragraphs, lists, tables,
  cards, KPI rows and page backgrounds become native Word content, and what Word cannot
  express (gradients, icons, decorated boxes) becomes a picture. html2docx drives a
  browser page, so the app runs it inside one: a hidden same-origin frame of
  `html2docx.html` (`apps/web/src/html2docx-host.ts`) gets the source over a MessagePort,
  replaces its own document with the sanitised page, runs the converter there, takes
  screenshots with html2canvas and sends back the .docx, which goes to the shell's
  export like the Markdown one. The app's CSP forbids eval, so the extractor html2docx
  would inject as text is assembled into code at build time
  (`apps/web/config/html2docx-extractor.ts`; a unit test keeps it identical to
  html2docx's `EXTRACTOR_SOURCE`). The page is made inert exactly as for the preview
  (above), so the conversion loads nothing, with or without the app's CSP: html2canvas
  copies the page, and without it the copy would load what the page names. Acceptance: `an HTML file exports as a Word document through
html2docx, loading nothing`; unit `assembles the same extractor and helpers html2docx
injects`.
  - **Decision (2026-10-14, revised 2026-11-11):** `.html` has two editors, Code & Text
    first, then Docs (Editor choice above; shell.md, New and Open with; owner approved
    Open with for HTML). Docs opens the page through its HTML session
    (`apps/docs/src/renderer/html-import.ts`, through the Markdown import; not html2docx):
    headings, paragraphs, lists, tables, links and `data:` pictures become the document,
    the page's styling and active content do not (reported as conversion notes; a page
    with merged table cells is refused with a reason), and Save
    writes standalone semantic HTML back, the clean file unchanged (docs-format-entry.md).
    The page's layout reaches Word only through Code & Text's Export as Word. The CLI's
    `convert` still answers `unsupported` for HTML to Word (its `create docx --from
page.html` reads HTML semantically); a layout conversion there would need a browser
    driven like the diagram renderer and is not built.
- **Print:** File › Print and Ctrl/⌘P print the rendered preview (Markdown, HTML, SVG)
  or the text itself from a hidden script-less frame; in a browser this is also the way
  to a PDF.
- **Fallback:** this editor opens any text file that no other editor claims. Encoding is
  detected (UTF-8, UTF-16 with BOM). A file that is not text is refused.
- **Naming a new document:** a new document (not opened from a file, never saved) is
  called `Untitled.txt` until its first non-blank line, after an optional front matter
  block, is an ATX heading (`#` to `######`, then a space). It is then named
  `<heading>.md`, so it becomes Markdown: the syntax and preview switch to Markdown, Save
  suggests the name and Export as Word uses it. The heading text loses its closing `#`s,
  its inline Markdown (emphasis and code marks; a link or picture keeps its text), the
  characters file systems refuse (`\ / : * ? " < > |` and control characters) and
  surrounding spaces and dots; runs of spaces become one; it is cut to 60 characters. The
  name follows the heading while the user types and returns to `Untitled.txt` when the
  heading goes. Saving gives the document its real name and ends this. The tab keeps
  the shell's "Untitled text" until the first save (the shell ignores titles editors
  send for a tab that has no file yet, `apps/web/src/lib/workspace.svelte.ts`). A pasted script whose first line is a `# comment` is named the same way;
  Save As picks any other name. Changing only the base name keeps the user's syntax
  and preview choices; a new file type resets them. A rename of the tab
  (`EditorHandle.rename`, or `document_new`'s `name`) to a name with an extension names
  a new document for good: the syntax and Save follow that name and its heading no longer
  renames it; a name without an extension leaves the heading naming on. Acceptance (unit,
  `apps/code/tests/auto-name.test.ts`, `apps/code/tests/mount.test.ts`): `names a new
document from its first heading`, `leaves a document without a leading heading
untitled`, `a new document is named from its first heading until it is saved`, `a new
document renamed with an extension keeps that name`.
- **Saving:** an unedited file is saved as the bytes it was opened with. When the shell
  reports a finished write, the file counts as edited again if its text differs from
  the editor's, so text typed while the write ran goes into the next save. An untitled
  file keeps one id for the whole session, so autosave replaces one recovery copy.
- **Acceptance:**
  - `a text file opens, edits and saves byte-identically when unchanged`
  - `markdown preview renders and can be turned off`
  - `html preview cannot run scripts`
  - `svg preview is sanitised`
  - `binary files are refused`
  - `Ctrl+P prints the rendered Markdown, not the app`
  - `markdown formulas render with self-hosted fonts`
  - `mermaid diagrams render as images; a broken one shows its error`
  - `wavedrom timing diagrams render as images`
  - `a Markdown file exports as a Word document with editable equations`
  - `markdown diagrams export to Word as SVG pictures with a PNG fallback`
  - Unit: `a new image with an SVG keeps it as an svgBlip over the PNG` (docx-engine),
    `diagram fences become pictures when a renderer draws them and stay code otherwise`
    (markdown-docx), `keeps a drawing's own <use> references and drops ones to other files`,
    and in the CLI `gladoffice convert md→docx draws diagrams in a local Chrome as SVG with a PNG
fallback`, `diagrams stay code with a warning when no browser is found`.
  - `Code Export as Word goes through the shell and stays out of recent files`
  - `Markdown Word conversion uses image alt text without contacting remote hosts`
  - Unit: the chrome (`apps/code/tests/chrome.test.ts`), previews, printing and math.
  - Unit (`apps/code/tests/mount.test.ts`): `an edit typed while a save is written is
kept by the next save`, `a save that matches the text leaves the file unedited`,
    `an untitled file keeps one id across captures`.

## Music (`.gladmusic`)

The music editor (phase 1: notation, chords, a synthesizer, WAV export and AI editing
through the same undoable operations) is specified in [music.md](music.md).
