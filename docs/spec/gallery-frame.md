<!-- SPDX-License-Identifier: Apache-2.0 -->

# Gallery frame: the template gallery, the image library and the SVG assets

Owner request, 2026-11-17: the **image library browser** (image-editor.md, Image library)
and the **SVG assets picker** (svg-editor.md, SVG assets) look and work like the
**template gallery** (shell.md, Home › Templates): the same dialog size, a left column of
categories, search and filters along the top, the same card grid and the same look. The
three share one frame; none of them copies it. The template gallery looks and behaves
exactly as before (its unit tests, E2E and the visual-diff harness are unchanged).

Since 2026-11-18 the image library, the SVG assets and the new sound library are
shell libraries with addresses of their own, held by one dialog (libraries.md); the frame
below is unchanged.

## The frame (`@gladoffice/ui`)

- **`@gladoffice/ui/gallery-dialog.css`**: the dialog the frame sits in. `.gallery-dialog`
  is `min(1600px, 100vw − 32px)` wide and `min(1000px, 100vh − 48px)` high, padding 0, a
  flex column when open, with the shell dialog's box (border, `--radius-lg`, the dialog frame's radius, modal shadow,
  surface, overlay backdrop; tokens only). `.gallery-dialog-body` scrolls with a 20px
  padding; `.gallery-dialog-close` is the close button at the top end corner (12px, above
  the content); the frame's heading row keeps its end clear of it
  (`--gallery-dialog-close-room`, the button's 12px inset and 28px size plus an 8px gap,
  less the body's padding), so the button never covers the heading's controls at any width
  or in any language. The template gallery's dialog (`#template-gallery`) takes these classes in
  place of its own rules in `apps/web/src/panels.css`; its size, padding and close button
  stay where they were.
- **`@gladoffice/ui/svelte/GalleryFrame.svelte`**: the frame inside the dialog. From the
  template gallery, unchanged in look:
  - a **category rail** at the start (12rem, from 64rem of viewport width): its title
    (Categories), **All** first, then the host's categories, each optionally with an
    icon, a count, and children that a fold button hides and shows. The chosen one is
    marked (`aria-current="page"`). A category is a link when the host gives addresses
    (the template gallery: `galleryHref`, `plainClick`; the shell's libraries: the address
    keeps the search, the filters and the mode, `insert` and `into` included), otherwise a
    button;
  - the **heading** (`h1`): the chosen category's name, or the host's title; a host's
    `headingAside` snippet sits at the right of it on the same row (the shell's library
    mode dropdown, libraries.md, 3); without one the heading is as before;
  - the **search box** (magnifier, placeholder, Clear ✕ while it has text);
  - the host's **filter row** and **active-filter chips** (snippets) under it;
  - under 64rem the rail is hidden and the categories are a row of **chips** that scroll
    sideways (the gallery's phone layout); a host in a narrow place (`compact`) always
    has the chips; a chip's label and count take the full text colour (`--text`), and the
    current chip's `--on-accent` on the accent, never dimmed with opacity (the UI sweep of
    2026-11-18 measured 3.1-4.3:1 for the dimmed counts and the grey labels in dark);
  - the **status line** (the result count, or Searching…);
  - the host's results, in **`GalleryGrid`** (`@gladoffice/ui/svelte/GalleryGrid.svelte`):
    the gallery's card grid (2 columns, 3 from 40rem, 4 from 80rem; a host may ask for
    denser columns with a minimum card width) and the sentinel that adds the next page as
    the grid nears the viewport (`inView`, 800px ahead), so the DOM never holds the whole
    list.
- **Counts:** a category may show a count (the image library and the SVG assets do; the
  template gallery does not). A count follows every other filter and the search: it is
  how many results choosing that category would give. All shows the total. Counts are in the
  interface language's number format (32,019), as the status line.
- **Filter controls:** `@gladoffice/ui/svelte/GalleryFilterSelect.svelte` (a labelled
  select, for short lists) and `GalleryFilterToggle.svelte` (a checkbox chip) carry the look
  of the template gallery's select and toggle filters. The select is the shared Select
  (shell.md, UI consistency: Selects are our own) in the gallery chip look, as
  `GalleryColorSelect`: the Select brings its closed-select look, chevron and list itself,
  since not every host loads `menu-select.css`, and its focus ring is the shared one. Inside
  the gallery body (`.gladoffice-artboard`) the open list still looks as in the shell: the
  artboard reset and the frame's own reset (for hosts without it) leave the shared menu's list
  and rows alone, since they and the menu's sheet all weigh nothing and the menu's sheet goes
  first in the head. The gallery's filter row uses the
  toggle; its select filters are long lists (every catalogue language), so they are the
  shared `MenuSelect` with the same chip look (shell.md, UI consistency, Selects are our own).
- **Strings:** the frame has no dictionary; every host passes its translated strings
  (heading, Categories, All, search placeholder, Clear, status).
- **Look:** the template gallery's colours, sizes and spacing. Colours are the artboard
  chrome tokens where the frame sits in `.gladoffice-artboard` (the template gallery and
  the artboard editors), with the shell tokens (`packages/ui/src/tokens.css`) as their
  fallbacks elsewhere; never raw colours. Light and dark, RTL (logical properties; the
  fold and the chip row mirror), `cursor: pointer` on every control, visible focus: the
  shared ring (shell.md, UI consistency), except that a card rings its picture in the
  accent, as the template gallery's cards do.
- **Keyboard:** every category, filter and card is a focusable control; Tab moves through
  rail, search, filters and grid; Enter or Space on a card chooses it (as a click);
  Escape closes the dialog (the native `<dialog>`).
- **Loading:** the frame is in the lazy chunks that already hold the gallery, the image
  library browser and the SVG assets picker; no first-open budget changes
  (`node tools/check-web-build.mjs` passes without raising one; AGENTS.md pitfall 9).

## The image library browser

image-editor.md, Image library, changes as follows; everything else there stays.

- The browser is a **modal dialog** of the gallery's size (`.gallery-dialog`, a native
  `<dialog>` opened with `showModal`), no longer a panel beside the canvas. Its heading
  is the command's name (Insert from image library, Open from image library); Close,
  Escape and the backdrop leave. Every flow that opened it opens it the same way:
  Insert from image library (Image tab and Edit image modal), Open from image library,
  and `#/new/image?library`.
- **The rail:** the 14 subject groups (the picture index's groups, their names in the
  interface language), each with its count; All first. Choosing one keeps the pictures
  whose subject is in that group (the subject chips go: the rail replaces them).
- **The top bar:** the search box, then **Asset**, **Orientation**, **Type** (selects), **Color**
  (a dropdown) and **Transparent background** (toggle). Each select says what it filters in
  its default option (owner decision, 2026-12-04): **All assets** (the kind select, formerly
  All), **Any orientation** (formerly Any) and **All types** (the image type, formerly Any);
  their hidden labels (the accessible name and the tooltip) are **Asset**, **Orientation**
  and **Type**.
- **Color** (owner decision, 2026-12-04, replacing the row of twelve swatch buttons): the
  shared colour filter `@gladoffice/ui/svelte/GalleryColorSelect.svelte`, a dropdown in the
  look of the other filters (the shared `MenuSelect` with the gallery chip look: the same
  border, radius, padding, type and chevron as `GalleryFilterSelect`). Its first option is
  **Any color**; then the twelve colours, each a swatch (a small circle drawn in a typical
  shade of the colour, data, not chrome) and its name. Closed, it shows the choice: Any
  color, or the chosen colour's swatch and name. Keyboard: Enter, Space or Arrow Down opens
  it, the arrows, Home and End move, Enter picks, Escape closes, focus returns to the
  trigger. Its hidden label is **Color**; closed, its accessible name also says the choice
  (**Color: Any color**, **Color: Blue**), and in the open list Any color is selected while it
  is the choice, like any colour (`MenuSelect`'s `emptyIsOption` and `valueText`; other menus
  keep '' as no value). Its strings (Color, Any color and the twelve
  names) are its own, every language in one small table (`packages/ui/src/strings-colours.ts`,
  as `strings-file-menu.ts`; the names moved there from the image library browser's
  dictionary), the same in every library, in the library view's chunk. The ids are the library's colour names
  (`COLOUR_NAMES`, `@gladoffice/platform/picture-colours.mjs`); the choice is the address's
  `color` (libraries.md, 1). Transparent background stays the toggle it was.
- **Search:** as before (subject, style names, keywords, colour names, kind, in the
  interface language with English, through the lexicon).
- **The grid:** `GalleryGrid` with denser columns (thumbnails at least 140px wide, two columns on phones), the
  next 60 pictures as it nears the end; thumbnails lazy as before.
- The browser's new strings (Categories, the count, Searching…, Clear) are a dictionary of its
  own (`src/library/locales/`, `src/library/strings.ts`), loaded with the browser, so the
  image editor's first open does not grow (its cap stays 93 KiB).
- `browsePictures` (`@gladoffice/templates/picture-library`) takes `group` (a subject
  group id) and returns `groups`: each group's count for the same filters and query
  without the group.

## The SVG assets picker

svg-editor.md, SVG assets, and svg-asset-library.md, 14, change as follows.

- **Every asset has a category.** The library's assets carry theirs in the index; each
  of the 42 samples carries one in `samples/samples.json` (`category`, one of
  `SVG_ASSET_CATEGORIES`), chosen from its tags: icons, patterns, loaders, badges,
  logos, cursors, charts and infographics, interface pictures → symbols; animal
  characters → animals; human and robot characters → people; transport → vehicles;
  maps, rooms and camp scenes → buildings; weather, plants, flowers and snow → nature;
  the rest → objects. The samples contract checks it.
- **The rail:** the eight categories (people, animals, objects, vehicles, buildings,
  nature, symbols, tiles), each with its count; All first.
- **The top bar:** the search box, then **Style** (a select: All styles and the nine
  styles, each only when some asset has it; shown when any asset has a style), **Color** (the
  same colour dropdown as the image library's, owner decision 2026-12-04: Any color, then the
  twelve colours; an asset matches a colour that is one of its main colours, the index's
  `colours`, svg-asset-library.md, 14; a sample, which has none, matches only Any color) and
  **Animated or rigged** (a toggle: the assets that move or stand on a rig, `animated` or
  `rig` other than `none`).
- **Search:** every word of the query in the names or tags, in the interface language
  with English as the fallback (as before).
- **The grid:** `GalleryGrid` with denser columns (tiles at least 140px wide), pages of
  60 as it scrolls, thumbnails lazy; a tile shows the thumbnail and the name, with the
  tags in its tooltip. A click or Enter places or opens the asset as before; while one is
  placed, its tile shows busy and the others wait.
- **Hosts:** the shell's **New from asset…** dialog (`SvgAssetsDialog.svelte`, also
  `#/new/svg?assets`) is a `.gallery-dialog` with the frame. The artboard editors'
  Uploads panel and Docs' Insert › SVG assets panel keep their open and close flows
  (the picker in the panel) and show the frame `compact`: chips for the categories,
  the same top bar and grid.

## Acceptance

Unit (`packages/ui/tests/GalleryFrame.test.ts`): `the frame lists All and every
category with its count`, `a category without an address is a button that chooses it`,
`a category with an address is a link a plain click chooses in place`, `a parent's fold
button hides and shows its children`, `the search box clears with its clear button`,
`the compact frame shows the categories as chips`, `the counts take the language's number
format in the rail and the chips`; (`packages/ui/tests/GalleryGrid.test.ts`) `the grid
asks for the next page as its end nears the viewport`; (`packages/ui/tests/GalleryColorSelect.svelte.test.ts`)
`the colour filter shows Any color, then a swatch and a name for each colour`, `the closed
colour filter shows the chosen colour's swatch and name`, `the colour filter works from the
keyboard`, `the colour filter opens on Any color by default from the keyboard`;
(`packages/ui/tests/MenuSelect.svelte.test.ts`) `a value menu treats '' as no value unless it
is an option of its own`; (`packages/ui/tests/ui-consistency.test.ts`) `a chip's label and count are not dimmed`.

Template gallery (existing, unchanged): `packages/artboard/src/gallery/filters.test.ts`,
`packages/templates/src/gallery.integration.test.ts`; plus `the template gallery renders in
the shared gallery frame` (`filters.test.ts`).

Image library (`packages/templates/src/picture-library.test.ts`): `browse keeps one
subject group and counts every group for the other filters`; (`packages/image-editor/tests/library.test.ts`):
`the library browser is a modal dialog of the gallery's size`, `the library rail lists the
subject groups with their counts`, `choosing a group keeps its pictures`, `the kind,
orientation, colour and transparent filters narrow the grid and the counts`, `the filters name
what they filter in their default option`, `Enter on a
picture chooses it`.

SVG assets (`apps/svg/src/samples.test.ts`): `every asset has a category`, `every sample's
category is one of the library's`; (`apps/svg/src/assets/AssetPicker.test.ts`): `the picker
rail lists the categories with their counts`, `choosing a category keeps its assets`, `the
style filter and the animated or rigged toggle narrow the grid and the counts`, `the colour
filter keeps the assets of that colour`, `search
matches names and tags in the interface language and English`, `Enter on a tile picks the
asset`, `the compact picker shows the categories as chips`.

E2E (Chromium): `e2e/web/library-pickers.spec.ts` `the image library opens in a gallery-size
dialog and inserts a picture`, `the SVG assets dialog has the gallery frame and opens an
asset`, `the SVG assets panel in Design inserts an asset from a category`;
`e2e/web/library-heading.spec.ts` `the library mode list is the shared menu, as in the
shell`, `the close button covers no heading control (en, 1440 px)`, `(en, 640 px)`,
`(en, 390 px)`, `(fr, 390 px)` and `(ar, 1440 px)`; unit
(`packages/artboard/src/styles.test.ts`) `the reset leaves the shared menu's list and rows to
their own sheet`; the existing
template gallery specs and `e2e/web/visual-diff.spec.ts` (gallery) unchanged.
