<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/ui

Shared editor UI: the theme tokens, the shared File menu and Quick Access, Svelte menus,
dropdowns and colour pickers, small DOM helpers, the bundled fallback fonts, and the React
panels Sheets still uses. No editor and no shell (`apps/web`); editor-specific controls stay in their apps.

## Public API

Many subpath exports (see `package.json`); the ones that matter:

- `./tokens.css`: the light and dark chrome colour tokens, including `--kind-<kind>*`.
- `./FileMenu.svelte`, `./QuickAccess.svelte`, `./file-menu-host`: the shared File menu.
- `./svelte/*`: `Dropdown`, `MenuSelect`, `MenuButton` (a button that opens a menu of commands, music-library.md, Download), `EditableMenuSelect`, `ColorPicker`, `ColorDropdown`, `HsvPicker`, `HexField`, `ZoomGroup`, `SliderField` (a number field whose slider shows while it has the focus, shell.md, Slider field), `UnitField` and `UnitBox` (a number field with its unit inside, and the box that draws a unit inside any field; `./units` parses, converts and formats typed values with units; shell.md, Units inside number fields), `Icon`, `menu`, `reactive-strings` (a lazy
  dictionary whose labels follow when their language arrives), `listbox-grid` (arrow, Home, End and
  Enter keys over a grid of option tiles; left and right follow the grid's text direction).
- Signing in to publish (docs/spec/publish-sign-in.md): `./svelte/SignIn.svelte`,
  `./svelte/RepositoryChoice.svelte`, `./svelte/TokenField.svelte`, words in `./svelte/sign-in-strings`.
- `./svelte/AccessibilityFindings.svelte`: the findings panel of the accessibility checkers, words
  in `./svelte/accessibility-strings` (docs/spec/document-accessibility.md).
- Diagrams (docs/spec/diagrams.md, docs/spec/smartart.md): `./svelte/DiagramLayoutGallery.svelte`,
  `./svelte/DiagramNodePanel.svelte`, `./svelte/DiagramMermaid.svelte`.
- `./svelte/CurveLane.svelte` (a volume or pan curve drawn by hand, docs/spec/audio.md, Curves),
  `./sound-output` (the words when no sound output opens), `./reduced-motion.css` (the interface
  holds still, docs/spec/shell.md, Interface motion).
- `./svelte/ShortcutsButton.svelte` and `./svelte/ShortcutsDialog.svelte`: every editor's Keyboard
  shortcuts button (the last control before Zoom out) and the list it opens, loaded on use
  (docs/spec/editors.md, Keyboard shortcuts button).
- `./svelte/DocumentPropertiesDialog.svelte`: File › Document properties…, a dialog of sections
  (`DocumentPropertiesSection`: `id`, `label`, `content` snippet, `commit`) with OK (every
  `commit`) and Cancel; hosts load it on use (docs/spec/font-embedding.md, 2).
- The gallery frame (docs/spec/gallery-frame.md): `./gallery-dialog.css`, `./svelte/GalleryFrame.svelte`,
  `./svelte/GalleryGrid.svelte`, `./svelte/GalleryFilterSelect.svelte`, `./svelte/GalleryFilterToggle.svelte`.
- The one AI mark (docs/spec/ai.md, AI mark): `./svelte/AiMark.svelte`, and `./ai-mark`
  (`aiMarkTip(lang)` and `loadAiMarkStrings(lang)` for the localized tooltip, plus
  `AI_MARK_PATH`, `AI_MARK_SVG` and `AI_MARK_STYLE`) for React
  controls: the small star, tooltip "Uses your AI provider", on every control that sends content
  to the user's AI provider and on no on-device feature.
- Helpers: `./plain-click`, `./popover-dismiss` (`onPressOutside`, the one "a press outside
  closes it" listener, and `leaveClosedMenu`, the focus after a ribbon menu's choice),
  `./show-modal` (`showModalWhen`, a `<dialog>` open while wanted),
  `./menu-position`, `./keep-focus` (the focus over a ribbon's refit and a row's Move buttons),
  `./while-mounted` (a dialog's close after its save), `./screentip`, `./safe-external-url`, `./wheel-zoom`, `./font-list`,
  `./shape-library`, `./color-palette`, `./frame-host` (`hostOf`, the app's window above an
  editor's frame, and where the frame lies in it).
- `./css-baseline`: where CSS sets a line's baseline (`baselineInLine`: half the leading plus
  the ascent; `fontExtents`, a canvas font's ascent and descent), so a text drawn on a canvas or
  in SVG and the HTML box that edits it line up (the image editor's Text tool, SVG's editing
  box; docs/spec/image-editor.md, Tools › Text; docs/spec/svg-editor.md, Text).
- `./region-keys`: F6, the key between the top bar and the open editor: `isRegionKey` for the
  shell's binding, `REGION_KEYS` for every editor's Keyboard shortcuts list
  (docs/spec/accessibility.md, No trap).
- `./svelte/ViewTools.svelte`: Hand and Zoom before a zoom group's Zoom out, Zoom's mode in a
  long-press menu (the image editor and SVG; docs/spec/editors.md, View tools); `ZoomGroup`
  re-exports it, so it loads with the group. `./long-press`: a finger held still
  as a right click (the design canvas, the 3D outliner, the Sheets grid). `./press-menu`: the long press that opens a
  button's menu (`pressStep`, the pure state machine; `startPress`), used by it and by the image
  editor's rail flyouts.
- `./zoom-keys`: the zoom keys of Music, the image editor and SVG (`zoomKey`, `editorZoomKey`;
  docs/spec/editors.md, Zoom keys); `ZoomGroup` re-exports them, so they load with the group.
- `./convert-map-core`: `mountConvertMap`, the conversion map's choosing (plain JavaScript, no
  imports), shared by the Help site's maps and Batch convert's formats map
  (docs/spec/conversions.md, 10.8).
- `./convert-map-route`: `routeToBoxes`, Batch convert's arrows, one per target box routed
  through the gutters (the core's `route` option; the Help site never loads it).
- `.` (the root barrel): React components for Sheets. Svelte code never imports the root.

## Layout

- `src/`: one module per helper or style sheet; `src/svelte/`: the Svelte controls; `tests/`: unit tests.
- `src/fonts/`: Carlito, Caladea, Liberation and Noto subsets, wordmark subsets (see `src/fonts/README.md`).

## Test

- `bun run --filter @gladoffice/ui test` and `bun run --filter @gladoffice/ui typecheck` (tsc and svelte-check)
- `bun run check:theme-colors` (from the root: no raw colours in component CSS)

## Rules

- Partly from GenOffice (Apache-2.0); edited files carry `Modified by GladOffice.`
- Chrome colours only from `src/tokens.css`; document content never uses these tokens.
- The Svelte controls carry no strings: every label comes in as a prop, from the app's `@gladoffice/i18n`
  keys. The sign-in, accessibility and sound-output words, which several hosts share, are the exception.
- Subpaths listed in the spec stay free of React (`tests/react-free-subpaths.test.ts`).
- Every button and dropdown shows the pointer cursor (`tests/pointer-cursor.test.ts`).

Spec: [docs/spec/architecture.md](../../docs/spec/architecture.md) (React-free subpaths of `@gladoffice/ui`),
[docs/spec/shell.md](../../docs/spec/shell.md) (Header: brand and kind colours; Shared editor File menu).
