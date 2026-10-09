<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shell

The shell is `apps/web`, written in Svelte 5 with runes. It owns everything outside an
editor's document area.

## Header

From the start of the line to the end:

- the GladOffice logo, which goes to Home;
- the open tabs;
- the connection state, shown only when offline;
- the language menu;
- the theme toggle;
- AI settings;
- the GitHub link (https://github.com/gladoffice/gladoffice).

In right-to-left languages the order mirrors.

- **Tabs.** Each tab shows the file-type icon, the title and a dot when the file has
  unsaved changes. The tooltip states the save status. Middle-click or Delete closes the
  tab. Arrow keys move between tabs.
- **Language menu.**
  - A language icon. Hovering it (mouse) or tapping it (touch) opens a menu that lists each
    language in its own script; keyboard focus opens it too.
  - Choosing a language switches immediately: the shell, open editors and the AI panel
    all re-render.
  - The page is not reloaded, and the scroll position and unsaved work are kept.
  - The choice is stored in `localStorage['gladoffice-lang']`. Until the user chooses, the
    first supported browser language is used.
- **Theme toggle.** Two states. It shows a sun in light mode and a moon in dark mode.
  The first visit follows the system. A choice is stored in
  `localStorage['gladoffice-theme']`.

## Home

- **Heading:**
  - Slogan: "Free Office directly in your browser, no account, no tracking."
  - Note: "Open-source, local, optional AI with your own key."
  - An **Open file** button with the platform shortcut (⌘O on macOS, Ctrl+O elsewhere).
- **Create.** One card per category, in this order: Document, Spreadsheet, Presentation,
  PDF, Design, Web & App, Code & Text.
- **Templates.** A strip of artboard templates for the current language, with
  category filters. "See all" opens the gallery, which has search, category, orientation
  and colour filters.
- **Recent files.** A list with search. Each entry shows its type, size and date.
- Dropping files anywhere opens them. Supported types and the editor that opens each:

  | Types                                                              | Editor      |
  | ------------------------------------------------------------------ | ----------- |
  | docx                                                               | Docs        |
  | xlsx                                                               | Sheets      |
  | pptx                                                               | Slides      |
  | pdf                                                                | PDF         |
  | oab                                                                | Design      |
  | md, txt, html, htm, svg, json, css, js, ts, xml, yaml, csv-as-text | Code & Text |

  Any other text file opens in Code & Text. Binary files that no editor supports are
  rejected with a message.

## Files

- **Opening.** Open (Ctrl/⌘O), from the file picker, a drop, or the PWA file handler.
- **Saving.** Save (Ctrl/⌘S) and Save As (Ctrl/⌘⇧S) go through `@gladoffice/platform`:
  - With the File System Access API, the file is written in place.
  - Without it, the file is downloaded, and the shell says so.
- **Recovery.**
  - A recovery copy is written within seconds of each edit.
  - Open tabs come back after a reload.
  - Closing a tab with unsaved changes asks Save, Discard or Cancel.
- Every editor shows the same **File** menu: Open, Save, Save As, then that editor's
  export items.
- **PowerPoint files** open in a Slides tab with a strip above the editor that says
  which Slides editor shows the file, what looks different, and switches between the
  new Slides and compatibility mode in place (docs/spec/editors.md, Opening PowerPoint
  files). A `.pptx` rebuilt by the new Slides asks where on its first save.

## Focus

An editor frame never takes focus from the shell on its own. Inside its frame an
editor moves focus freely while the frame has focus, while it handles a key or pointer
press of the user, or just after the shell hands focus over (activating its tab). Any other
programmatic focus is ignored, so a menu, the palette or a dialog of the shell stays
open while an editor updates in the background (`apps/web/src/focus-guard.ts`).

## Command palette

Ctrl/⌘K opens the palette, unless the focused editor has its own Ctrl/⌘K (Docs and
Sheets insert a link, Design opens its own commands): the editor's meaning wins, as
in the desktop suites, and the palette opens from any editor that leaves the key
unused. It offers: new document of each kind, open file, recent
files, switch tab, theme, language, AI settings, and the active editor's commands.

## Acceptance (test names)

- `home lists the seven categories in order`
- `new document of each kind opens an editor with a File menu`
- `the language menu opens on hover and on tap`
- `switching language updates shell and open editors without a reload`
- `switching language keeps unsaved work in place`
- `a first visit follows the system theme; a choice persists`
- `right-to-left languages mirror the header`
- `dropping a file opens it in the matching editor`
- `the file picker includes Design projects and all registered editors`
- `an unknown text file opens in Code & Text`
- `unsaved work survives a reload and is offered on close`
- `Ctrl+K opens the command palette and runs a command`
- `an editor's own Ctrl+K wins over the command palette`
- `an editor never pulls focus out of an open shell menu`
- `the initial JavaScript stays under the budget`
