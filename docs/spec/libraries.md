<!-- SPDX-License-Identifier: Apache-2.0 -->

# Libraries everywhere

Owner request, 2026-11-18, before Alpha: every library works as the music library does
(music-library.md, Library view and Shell): it has its own address, opens from Home and from
its editor, and has categories and search. The five libraries share one rule for what a
click on an item does, and the design editors (Design, Slides, Website & App, Video) reach
the picture, SVG asset and sound libraries from the places where those things are inserted.

The libraries reuse what exists: the gallery frame (gallery-frame.md) for the picture, SVG
asset and sound libraries, the template gallery (shell.md, Home › Templates) and the music
library view (music-library.md). Nothing is copied (`bun run check:duplicates`).

## 1. The five libraries

| Library                  | Address                                             | Its editor                                                        | An item      |
| ------------------------ | --------------------------------------------------- | ----------------------------------------------------------------- | ------------ |
| Template library         | `#/templates?category=designs` (shell.md)           | the template's own editor: Design, Slides, Website & App or Video | a template   |
| Image library (pictures) | `#/image-lib?category=nature`                       | Image                                                             | a picture    |
| SVG asset library        | `#/svg-lib?category=animals`                        | SVG Vector                                                        | an SVG asset |
| Sound library            | `#/sound-lib?category=interface`                    | Audio                                                             | a sound      |
| Music library            | `#/music-lib?style=world` (music-library.md, Links) | Music                                                             | a piece      |

- **Names and addresses** (owner decision, 2026-12-04, "unify the libraries"): the five are
  the Template library, the Image library, the SVG asset library, the Music library and the
  Sound library, at `#/templates`, `#/image-lib`, `#/svg-lib`, `#/music-lib` and
  `#/sound-lib`. The former addresses (the routes `pictures`, `svg-assets`, `music-library`
  and `sounds`) and names (SVG assets, SVG vector asset library, Sound effects library) are
  gone, with no redirect (before the first release, nothing links to them). The code keeps
  its library ids (`pictures`, `svg-assets`, `sounds`, `music`); only the address names
  the library (`LIBRARY_ROUTES`, `apps/web/src/libraries.ts`). Command ids
  (`data-command`) keep their former words, so the command search's aliases stay keyed.

- **Address parameters** of the picture, SVG asset and sound libraries: `category` (the rail's
  choice: a subject group id, an SVG asset category, a sound category; stable ids, never
  labels) and `q` (the search words, `+` for a space). The template gallery keeps its own
  parameters (shell.md, Gallery addresses) and the music library its own (music-library.md,
  Links). Defaults are left out: `#/image-lib` is All with no search.
- The image library also takes **`type`** (owner decision, 2026-12-01): the Type filter's
  choice, one of `photo`, `3d`, `illustration`, `painted`, `drawn`, `print`, `vector`,
  `collage`, `texture` (packages/templates/IMAGES.md §12, Type filter), by the same rules
  (none is Any and is left out; any other value, a fine medium id too, is dropped, checked
  against the shared list `PICTURE_TYPES` of `@gladoffice/platform/picture-mediums.mjs`; it
  comes after `q` and before the origin; a change replaces the address; the rail's links keep
  it). The browser's Type select sits beside Kind and Orientation: Any, Photo, 3D render,
  Illustration (all) with Painted, Drawn, Print, Vector and Collage indented under it, then
  Texture & pattern.
- The image library and the SVG asset library also take **`color`** (owner decision,
  2026-12-04): the Color filter's choice, one of the twelve colour names `red`, `orange`,
  `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `brown`, `black`, `white`,
  `grey` (`COLOUR_NAMES` of `@gladoffice/platform/picture-colours.mjs`), by the same rules
  as `type` (none is Any color; another value is dropped; it comes after `type` and before
  the origin; a change replaces the address; the rail's links and the Pictures | SVG switch
  keep it). The sound library takes none.
- **What choosing does** (every library; owner decision, 2026-12-03): the address says it.
  The bare address is **New file** from Home; `new=<tabId>` is New file opened from that tab
  (File › New from…; the tab is reused when it is empty, 3); `insert=<tabId>` is **Insert**
  into that tab (5), and with `insert`, `into=background` when the picture is for the page's
  background. These come after the library's own parameters, in this order. The former
  `from=<tabId>` is read as `new=<tabId>` and the address rewritten at once (the music
  library's too). `into=background` belongs to the image library only, and `into=effect` (the
  sound is for the animation or transition whose Sound row opened the library) to the sound
  library only. A `new` or `insert`
  naming a tab that is not open (a reloaded page, a shared link) is dropped, and the library
  behaves as opened from Home. The template gallery and the music library take the same
  `new` (they share the code that reads and writes it) but have no mode dropdown.
- The template gallery also takes `project=astro` or `project=hugo`, without `new` or `insert`: a
  website template chosen there opens as a website with articles (site-content.md, 1); any other
  template opens as always. A preview opened from the gallery has it in its address
  (`#/templates/<id>?project=hugo`) and its links in theirs, so a tag's link and a reload keep it; a
  card's own link, which a person shares, has none. Tests: `a new website's project stays through a preview, its links
and a reload` (`apps/web/tests/components/template-shelf.test.ts`), `the template gallery keeps the project a new website is for`
  (`apps/web/tests/libraries.test.ts`).
- An unknown parameter or value is ignored and dropped from the address once the library has
  loaded. Every change of category or search replaces the address (`history.replaceState`),
  so Back closes the library in one step, as the music library does. The category entries are
  links (`<a href>` to the address with that category, `plainClick`): a modified click opens
  the view in a new tab.
- The picture, SVG asset and sound libraries show **over whatever is in front** (Home or the
  editor), as the music library does; opened by a control they add one history entry, and
  closing returns to the address they were opened over (`hashOverlay`). The template gallery
  stays on Home (shell.md); opened from an editor it returns there when it closes.
- **Loading:** each library's view is a lazy chunk loaded on first open, in a chunk that
  already exists where possible (apps/web/config/shared-helpers.ts); nothing of a library is
  in the shell's initial bundle or any editor's first open, and every first-open budget in
  `kindBuild` passes `node tools/check-web-build.mjs` unchanged.
- The old new-links `#/new/image?library`, `#/new/svg?assets` and `#/new/audio?sounds` become
  the library addresses `#/image-lib`, `#/svg-lib` and `#/sound-lib` (the address is
  rewritten); the editors' special start templates for them go.

## 2. Where each library opens

| Library    | From Home                                     | From its editor                                                                                                                                                                                                      |
| ---------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Templates  | the template counts and See all (as before)   | the rail's **Templates** button opens the editor's own template library over the editor (Design, Slides, Website & App, Video; editors/design.md, Template library in the editor); File › New from template… (`new`) |
| Pictures   | the Image card's picture count                | the Image editor's File › New from image library… (`new`); Image › Insert from image library… and the library button (insert; image-editor.md)                                                                       |
| SVG assets | the SVG Vector card's asset count             | the SVG Vector editor's File › New from asset… (`new`); its Assets button (insert; svg-editor.md, SVG assets)                                                                                                        |
| Sounds     | the Audio card's sound count                  | **Sound library…** in the Audio editor's Sound effects popover (insert, at the cursor as the popover's sounds)                                                                                                       |
| Music      | the Music card's piece count, search, See all | File › Music library…, the toolbar's Library control (as before; `new`)                                                                                                                                              |

Every control above is an `<a href>` to the library's address handled on an unmodified
primary click only (`plainClick`), except File menu items, which ask the shell as before.
From a design editor's insert controls the libraries open in insert mode (5).

## 3. Choosing an item

When an item is chosen (a click, or Enter on a card), it does what the mode says (the
address, 1). Choosing **never asks** (owner decision, 2026-12-03: the former "Use {name}?"
question with Overwrite current, New and Cancel is gone):

1. **Insert into ‹tab›** (`insert`): the item goes into that tab's document as one undoable
   operation (5); a template only into a tab of its own editor, which asks how to use it
   (5); another editor's template opens as in 2.
2. **New file** (no origin, or `new`): the item opens as a **new document** in a new tab, as
   from Home (a template's tab, a new Image tab with the picture, a new SVG tab with the
   asset, a new Audio tab with the sound rendered as a clip, a copy of the piece) — except 3.
3. **New file from an empty tab of the item's editor** (`new` names it, its document
   **empty**): the item is **applied**: it takes the document's place in that tab (the tab
   stays where it is, now the item's document, named after it and saved nowhere yet; its
   first save asks where). A tab with content is left as it is (2). This is decided when the
   item is ready, not when it is chosen (review, 2026-12-03): a tab edited (or closed) while
   the item loaded keeps its document and the item opens beside it; nothing is ever
   discarded (`replaceTab` refuses a tab that is no longer blank). A library the user left
   meanwhile (Escape, Back) voids the choice: nothing opens (the ticket, below). The item also takes the empty tab's **history entry**, as the Image start card's
   Open image does: the library closes back onto that entry (Back, waited for, when the tab
   opened it), the item's tab is made unshown, takes the tab's place and then that entry
   (`replaceState`), so Back never shows the closed tab's address. The entry is rewritten
   only while the replaced tab is still the one shown at that moment; another tab shown
   meanwhile keeps its entry and the item gets one of its own (Open image too). Back is
   waited for however long it takes. A tab that refuses to close (a save under way) is no
   replacement: both stay. The template gallery and its preview go back over their own
   entries onto the empty tab's: Back never reopens the gallery or the closed tab.

**Late completions** (review round 3, three rules that close the class):

- **One choice ticket.** Each opening of a library issues a ticket (`libraries.session`, the
  music library's `musicLibrary.session`); the user leaving it (Close, Escape, Back) voids
  it, and so does any later opening. Every side effect of a choice that completes late —
  handing the item to a tab, making or showing a tab, changing the address, closing the
  library — checks the ticket synchronously right before it; a void ticket does nothing at
  all (no tab, no insert, the library opened since left as it is). This covers pictures,
  SVG assets, sounds, music, templates (the gallery and its preview: Close, Back or an edited
  address leave them) and the Image start card. Leaving includes the Pictures | SVG switch
  (the other library is another opening) and any address the shell follows before the
  libraries (Settings, Install, a page); a download that fails after the user left says
  nothing. A piece chosen on Home's Music strip has no library origin: it never replaces the
  score an earlier opening of the music library came from (review round 4), and one that
  arrives after the music library opened leaves it open, its copy behind it; Settings and
  Install end a music library opening too (review round 5).
- **Answered or opened apart.** An item sent to a tab is kept by the shell until the
  editor answers (`library-taken` or `library-refused`, by the item's message id); a tab
  closed before it answered opens the item as a new file too. An item refused late opens in
  the background whenever the page shows anything but a tab or Home (any library, the
  template gallery or a preview, Settings, a page; review round 5), that address left as
  it is. Closing a library (Close, the backdrop, Escape) voids its choices at that moment,
  not when the dialog's `close` event comes; a card of an opening left since keeps no other
  card waiting; a view that fails to load closes only the library it belongs to. A refused template opens as a new document made from it, in the language its preview
  chose. A refused item opens apart only once the library has closed, so Back never reopens
  the library over the new tab.
- **All-or-nothing insert.** An editor does all slow work first (download, decode,
  rasterise), changing nothing, then in one synchronous step checks it can still take the
  item (still open, mounted, editable, Docs' Read Mode off, a PDF's permissions on the
  document object open at that moment — edit preparation replacing the object is no
  protection change) and inserts. When it cannot, `insertLibraryItem` answers `false` (a
  frame sends `library-refused`) and the shell opens the item as a new file with the notice
  (`apps/web/src/lib/library-fallback.ts`), never dropping it; an item already loaded is never
  fetched again.
- **One write gate** (review round 4). The two steps are separate in the contract: the
  editor's `insertLibraryItem` does the slow work and answers the synchronous step
  (`LibraryApply`, a function), or `false`; it changes nothing itself. One shared delivery,
  `deliverLibraryItem` (`@gladoffice/platform/library-insert`), used by the editor frame and
  by in-page editors alike, checks the shell's file lock (the tab is writable: not edited in
  another window, not read-only) right before it calls that step, with no await between.
  Another window that takes the file while the item is prepared therefore always wins: the
  step never runs and the item opens as a new file. Anything else than a function (an
  `undefined`, a thrown error) and a step that answers anything but `true` count as refused.
  Review round 5: an editor **frame** decides on the shell's lock, never on its own copy
  (which a port message brings later): it prepares the item, sends `library-ready`, and the
  shell answers `library-commit {run}` from its lock at that moment (not edited elsewhere,
  not read-only, not closing); the frame runs or cancels the step in that message's handler,
  and as the port delivers in order, a later read-only message comes after the step. A tab
  whose close is already decided (`closing`) takes nothing; its item opens apart. A step
  whose preparation changed editor state of its own carries `cancel` (a PDF's edit session
  entered for the picture: its tool and tab are put back) and is cancelled when it does not
  run or take the item. A template the Design and Slides editors ask about is the one
  exception to a single step: its dialog's answer is the user's own edit, and the slow part
  after it (the chosen language, keeping the content) applies nothing once the frame has
  gone read-only; the template then opens as a new file, late (`openNew` with `late`): the
  shell shows it under the refused items' rule below, never over Settings or a library
  (review round 6; `apps/web/tests/workspace-file-menu.test.ts` `an editor's late new
document follows the refused items' rule: behind Settings, shown over a tab`).
- **One history queue** (`apps/web/src/lib/history-queue.ts`). Every shell history step —
  Back, `replaceState`, the `pushState` of a tab, an overlay (Settings, Install, a library),
  the template gallery and preview — goes through one serial queue that waits for each Back
  to land before the next step runs. A Back has landed once the shell has followed it: at its
  `popstate`, or, when it changes the address's hash, at the `hashchange` the browser fires a
  task later, after the shell's own listener (`a Back that changes the hash lands after the
shell has followed its hashchange`, `apps/web/tests/history-queue.test.ts`; without it the
  shell followed the empty tab's address after the template had replaced it, and Back showed
  the closed tab's address). A hashchange that never comes (a history call outside the queue
  already made the landed address current) lands it after 100 ms, so the queue never stalls
  (`a Back whose hashchange never comes still lands, so the queue never stalls`). "The empty
  tab is still shown" means it is the active tab and its own address is current (no overlay
  such as Settings or a gallery on top), checked in a queue step. The gallery and the preview
  record their depth in their own history entry's state (`templateDepth`), so the template
  collapse goes back exactly over them, whatever Back and Forward happened between them.
  Closing the gallery reads the same depth: an entry it pushed (a depth above 0, after a Back
  and Forward too) is left by Back, to where it was opened; an address opened by itself is
  replaced by Home's (`the gallery closes back to where it was opened after Back and Forward`,
  `apps/web/tests/components/template-shelf.test.ts`).

### The library switch

The picture and SVG asset libraries share the frame; at the right of the title, before the
mode dropdown, a **Pictures | SVG** switch (owner decision, 2026-12-03; with SVG on) jumps to
the other library: two links (`<a href>` to the other library's address, `plainClick`;
`data-library-switch`, the current one `aria-current="page"`), named "Library" as a group.
It keeps the **search words** and the **mode**: New file with its `new` tab, or Insert into
the same tab when that tab can take the other library's items (else New file from that tab:
an Image tab takes no SVG asset). The category and the image library's type are each
library's own and are left; `into=background` is the pictures' only. The address is replaced,
so Back still closes the library in one step. It is no merged library: each keeps its own
search, rail and filters (`switchedView`, `apps/web/src/libraries.ts`).

### The mode dropdown

The picture, SVG asset and sound libraries show the mode as a dropdown at the right of the
view's big title (the gallery frame's heading row; the frame's `headingAside`), the shared
gallery filter select (`GalleryFilterSelect`), named "When you choose an item"
(`data-library-mode` on its wrapper). The template gallery and the music library have none.

- **New file** comes first, always.
- Then **Insert into ‹tab name›** for every open tab that can insert this library's items,
  in the tab strip's order: pictures into Image, Design, Slides, Website & App, Video, Docs
  and PDF tabs; SVG assets into SVG Vector tabs and the same design, Docs and PDF tabs (with
  SVG on); sounds into Audio tabs and the same design tabs (`canInsertLibrary`,
  `apps/web/src/libraries.ts`, by the tab's kind: `image`, `svg`, `audio`, `design`,
  `slides`, `docs`, `pdf`). A tab is offered only while it can **receive** the item
  (`receives`, `apps/web/src/lib/libraries.svelte.ts`): its editor is mounted and it is not
  read-only (a file edited in another window, a git Preview). An address or a control that
  names a tab that cannot receive (another kind, locked, still loading) opens in New file and
  says so ("That tab cannot take items now, so a choice opens a new file."). Eligibility is
  checked again at delivery, after the item loaded: a target closed or locked meanwhile gets
  nothing, the item (already loaded, never fetched again) opens as a new file and the same
  notice shows. An editor that cannot take the item when it arrives (Docs in Read Mode or
  protected, a PDF whose permissions forbid changes, a picture it cannot decode) refuses it
  and the shell opens it as a new file with that notice (3, Late completions).
- It shows the address's mode: Insert into the `insert` tab, else New file.
- Each entry point preselects a mode; every one opens the same view (owner decisions,
  2026-12-03). Two rows of one editor that the dropdown makes alike (File › New from image
  library… and Image › Insert from image library…) both stay: they open the same view with
  different modes. Insert into ‹this file› exists only where there is a document to insert
  into (an open tab that can).

  | Entry point                                                                                                                                                                 | Library              | Preselected mode                                             |
  | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------ |
  | Home's Image, SVG Vector and Audio counts; an address without origin                                                                                                        | its own              | New file (`#/<library>`)                                     |
  | Image: File › New from image library…                                                                                                                                       | Pictures             | New file (`new=` this tab)                                   |
  | Image: the start card's Image library                                                                                                                                       | Pictures             | New file (`new=` this blank tab, which the picture replaces) |
  | Image: the toolbar's Image library button (Insert from image library)                                                                                                       | Pictures             | Insert into this file                                        |
  | Image: Image › Insert from image library…                                                                                                                                   | Pictures             | Insert into this file                                        |
  | SVG Vector: File › New from asset…                                                                                                                                          | SVG assets           | New file (`new=` this tab)                                   |
  | SVG Vector: the toolbar's Assets button (Insert from SVG asset library)                                                                                                     | SVG assets           | Insert into this file                                        |
  | Audio: the Sound effects popover's Sound library…                                                                                                                           | Sounds               | Insert into this file                                        |
  | Design editors: Elements panel's Image library, SVG asset library, Sound library; Format Background's Choose from image library; Video's Add a sound effect › Sound library | as named             | Insert into this file (`into=background` for the background) |
  | Docs: Insert › Image › Image library…, SVG asset library…                                                                                                                   | Pictures, SVG assets | Insert into this file                                        |
  | PDF: Edit › Image › Image library…, SVG asset library…                                                                                                                      | Pictures, SVG assets | Insert into this file                                        |

- A change **replaces the address** (`history.replaceState`): New file takes `new=` the tab
  the library was opened with (its `new` or `insert` tab, still open), or no origin from
  Home; Insert into a tab takes `insert=` that tab, and `into=background` only when it is the
  tab that opened it for its background. The view's category, search and type stay. A tab
  that waited for the item (the SVG Vector editor's Assets button) and is no longer the choice
  stops waiting; chosen again, the item reaches it as a `library-insert`.

- **The item's editor** of a template is the editor the template opens in (EDITOR_ENTRY,
  `tileKind`: a Video template's editor is a Design tab whose kind is video); of a picture
  the Image editor; of an SVG asset the SVG Vector editor; of a sound the Audio editor; of a
  piece the Music editor.
- **Empty:** the tab opened as a new blank document (no file, no template) and its editor
  has not reported a change since (`Tab.untouched`). An opened file, a template, a library
  item or a document that was ever changed is not empty, even after Undo.
- After 2 or 3 the library closes, its history entry gives way to the tab's (as the music
  library's Open), and the tab is shown. After 1 it closes on the tab it inserted into: Back
  when that tab opened it, else its history entry becomes that tab's address (Home's count,
  then Insert into a design: the design shows, never Home again).

## 4. The sound library

The built-in sounds (sound-effects.md: 22, the 79 of SFX1, then the later groups) are a library.

- **Manifest:** each row of `SFX` (`packages/music-core/src/sfx/list.ts`) has a `category`
  and `tags` (English search words). `SFX_CATEGORIES` lists the categories in rail order:

  | id                 | Sounds                                                       |
  | ------------------ | ------------------------------------------------------------ |
  | `interface`        | click, pop, coin, success, sparkle                           |
  | `transitions`      | whoosh, push, arrow, page-turn                               |
  | `nature`           | breeze, wind; weather, water, fire                           |
  | `animals`          | pets, farm and wild animals, birds, insects                  |
  | `people`           | applause; the body, voices without words, crowds             |
  | `home`             | doors, bathroom, cleaning, tools of the house                |
  | `kitchen`          | cooking, dishes, appliances                                  |
  | `objects`          | camera, typewriter, hammer; paper, materials                 |
  | `vehicles`         | cars, trains, boats, planes                                  |
  | `machines`         | cash-register; motors, factory, office and digital machines  |
  | `sport`            | balls, rackets, whistles, gym                                |
  | `games`            | jumps, power-ups, menus, board and card games                |
  | `music`            | chime, drum-roll; percussion, stings                         |
  | `cartoon`          | boing, record-scratch, thud                                  |
  | `science-fiction`  | laser; robots, computers, space                              |
  | `horror-and-magic` | tension, ghosts, spells, sparkles                            |
  | `ambience`         | places: room tone, café, office, city traffic, forest, beach |

  The named ones are of the first 22. A category without a sound is not in the rail.

  A sound's category is the first line that fits; the first 101 keep theirs, but for
  thirteen moved to `animals`, `home`, `people`, `machines`, `kitchen` and `science-fiction`. What makes the sound counts, not
  its use, except in 4, 12, 15 and 16:

  1. `ambience`: a place one is in, several kinds of source together
  2. `animals`: animals and nothing else, one or many
  3. `science-fiction`: a machine or a force that does not exist
  4. `horror-and-magic`: by its effect: made to frighten, or a spell
  5. `games`: an event of a video game or a quiz show, or a board, card or dice game
  6. `sport`: a sport's ball, tool, signal or crowd
  7. `vehicles`: what drives, sails or flies, with its doors, horn, siren and warnings
  8. `kitchen`: food, drink, dishes and kitchen appliances
  9. `home`: other fixtures, appliances and alarms of a house, its doors and floors
  10. `machines`: other motors, mechanisms and powered devices, of a mill, workshop, factory, office or
      shop, and telephones
  11. `people`: a body or a voice, footsteps on any ground too
  12. `cartoon`: a comic exaggeration
  13. `music`: an instrument, a beat or a sting of notes
  14. `nature`: weather, water, fire, ground and plants
  15. `interface`: a tone with no real source that answers an action
  16. `transitions`: a whoosh, riser, hit or glitch with no real source
  17. `objects`: any other thing that is handled, dropped or broken, cameras and toys too

  A test keeps every sound in exactly one known category, with at least one tag.

- **Search:** every word of the query must match the sound's name (in the interface language
  and English), its category's name (both) or a tag; a Latin word matches the start of a
  word, a word in a script without spaces anywhere. Ranked: name, then category, then tag;
  ties in the order of the names in the interface language. No query lists every sound in
  the browse order (8). A word of another language finds sounds through the lexicon (9):
  `searchSfx(query, names, lang, positions?)`. Pure code
  (`packages/music-core/src/sfx/search.ts`), no DOM.
- **View** (`@gladoffice/audio/sound-library`): the gallery frame in a `.gallery-dialog`,
  heading **Sound library**; the rail lists the categories with their counts, All
  first; the search box; the grid's cards show the name, the length and a ▶ button that plays
  the sound once (■ while it plays; one at a time; closing stops it; without a sound output it
  stops after 5 s and a line above the cards says to connect speakers or headphones, until the
  next ▶: music/editor.md, Transport; `a sound preview without a sound output stops after 5 s
and says so, until the next one`, `apps/audio/tests/sound-library.test.ts`); a click on the card or
  Enter chooses. The cards show a page at a time, more as the grid nears its end, as the SVG
  asset picker's do. Its strings are a dictionary of its own (`src/sound-library/locales/`),
  loaded with the view; sound names come from `soundLabelsIn` (sound-effects.md, Names).
- **A sound as a new document** (3, 2): a new Audio tab whose document is the sound rendered
  at 48 kHz (`soundFile(id)`, the same rendering as the Audio editor's Sound effects insert),
  named after the sound.
- The Audio editor's **Sound effects** popover stays (insert at the cursor) and gains a
  **Sound library…** link at its end (`data-command="audio.Sound effects library"`).
- Home's Audio card count (its sound effects count, as before) links to `#/sound-lib`.

## 5. Insert mode

An editor opens a library to insert by asking the shell (`EditorContext.openLibrary`
with `insert: true`; an editor frame sends `open-library`). The shell opens the library at
`#/<library>?insert=<tabId>` (plus `into=background` for the background); the mode dropdown
(3) can also choose any other tab that inserts the library's items. Choosing an item
sends the tab a `library-insert` message (in-page editors: `EditorHandle.insertLibraryItem`)
and closes the library, back to the editor. The editor inserts the item as **one undoable
operation**, as its own insert controls do. The items' own editors (owner decision,
2026-12-03):

- **Image**: a picture becomes a new layer named after it (the picture's title in the
  interface language, the item's `name`), centred and scaled down to fit, active, with the
  Move tool chosen (image-editor.md, Image library);
- **SVG Vector**: an SVG asset joins the drawing as one group of editable shapes, centred and
  selected, as its Assets button does (svg-editor.md, SVG assets);
- **Audio**: a sound goes in at the cursor (the playhead while playing), as a sound of the
  Sound effects popover does (sound-effects.md).
- **Docs** (Insert › Image's Image library… and SVG asset library…): a picture at the caret as an
  uploaded image; an SVG asset as an SVG picture over its PNG (docs-insert-ui.md, Picture).
- **PDF** (Edit › Image's Image library… and SVG asset library…): on the current page as an
  uploaded image, an SVG asset rasterised (pdf-image-tools.md, Insert image).

The design editors (Design, Slides, Website & App, Video):

- a **picture**: a picture element centred on the page, scaled down to fit as Insert image
  does, selected; with `into=background`, the page's background picture (Format Background's
  Insert image: the current mode and transparency kept; the picture is only decoded to check
  it, its own bytes kept); a pixel-art picture (the pick's
  `pixelated`, carried as the item's `pixelated: true`) is placed with `pixelated: true` at
  a whole multiple of its pixel size, 4×, or the largest that fits the selected empty frame
  (editors/design-styles.md, Pixel-art pictures);
- an **SVG asset**: native elements, as the Uploads panel's SVG assets did
  (svg-asset-library.md, 13);
- a **sound**: in Design, Slides and Website & App an audio element (as Insert audio, the
  sound rendered as a WAV file named after the sound); in Video a clip on the sound effects
  lane at the playhead (as Add a sound effect). With `into: 'effect'` (the Animate panel's
  Sound menu opened the library) it becomes that row's transition or effect sound instead;
  refused when the row is gone;
- a **template** (owner decisions, 2026-11-21 and 2026-12-05): a template of the tab's own
  editor goes to that editor, which opens its own template library on that template's
  preview page (`ui.templateLibrary = { id, lang }`; editors/design.md, Template library in
  the editor), where the user takes one of the choices (template-semantics.md, The choice
  and Entry points). Nothing is applied before that. The item carries the template's id and
  the language its preview chose, which the editor's preview starts in. The editor loads
  the template's catalogue entry before it answers, so the preview opens when the shell is
  told it did. A template the editor's library does not hold, one whose catalogue cannot
  load, or any template in Slide Master view, is refused, and the shell opens it apart. A template of another editor opens as a new document (3.2).

The design editors' controls:

| Control                                | Where                                                                                                                                                 | Opens                        | `data-command`                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| **Image library**                      | Elements panel, a **Libraries** section at its top                                                                                                    | Pictures, insert             | `panel.elements.Image library`                                              |
| **SVG asset library** (when SVG is on) | Elements panel, Libraries section                                                                                                                     | SVG assets, insert           | `panel.elements.SVG vector asset library`                                   |
| **Sound library**                      | Elements panel, Video and audio section (Design, Slides, Website & App); in Video, the sound effects lane's Add a sound effect menu, after the sounds | Sounds, insert               | `panel.elements.Sound effects library`, `video.audio.Sound effects library` |
| **Sound library…**                     | Animate panel, at the end of a Sound menu (sound-effects.md, Menus)                                                                                   | Sounds, insert, effect       | `animate.Sound effects library`                                             |
| **Choose from image library**          | Format Background, under Insert image                                                                                                                 | Pictures, insert, background | `format.background.Choose from image library`                               |

- The **Uploads** panel no longer holds the SVG assets (its toggle and compact picker go);
  an uploaded SVG library asset still inserts as native elements. Docs' Insert › SVG assets
  panel is unchanged.
- **Format Background** gets the panel padding of the other format popovers (12px on every
  side, `--space-4`), so its rows no longer touch the edge.
- The template library is not in this table: the rail's Templates button opens the
  editor's own (editors/design.md, Template library in the editor; owner decision,
  2026-12-05, which removed the Templates panel and its Open template library button).
- Every new control has the pointer cursor, theme tokens only, and a key in the artboard
  dictionary.

## 6. The image library's order

The library holds real photos and illustrations and the style site's sample pictures (each
style's sample pictures). Samples crowded the results (a search for "nature" showed real
nature pictures only far down). Now every list of pictures, with or without a query, in the
browser and in `picture_search`, puts the **real photos and illustrations first** and the
**style sample pictures after** them; within each group the order is as before (relevance
for a query, the browse order of 8 without one). Counts do not change.
Within a group, a match in a picture's subject, keywords, subject sentence, colour or kind
ranks above a match in its style's name: a style name counts only for a query word nothing
else matched, and a picture that matched a style name comes right after those of the same
score that did not ("nature" shows nature photos before the "Nature print" style's
illustrations; owner follow-up, 2026-11-18). Test: `subject and tag matches rank above
style-name matches, in the browser and picture_search`
(`packages/templates/src/picture-library.test.ts`).

## 7. Protocol and interfaces

```ts
// @gladoffice/platform
type LibraryId = 'templates' | 'pictures' | 'svg-assets' | 'sounds' | 'music'
type LibraryInsertId = 'pictures' | 'svg-assets' | 'sounds'
interface LibraryOpenOptions { insert?: boolean; into?: LibraryInto } // 'background' | 'effect'
type LibraryInsertItem =
  | { library: 'pictures'; file: OfficeFile; name?: string; into?: 'background'; pixelated?: true } // the picture's bytes and title; pixel art
  | { library: 'svg-assets'; file: OfficeFile; pack?: string } // the asset's SVG file and pack
  | { library: 'sounds'; sound: string; name: string; into?: 'effect' } // an SfxId and its name in the UI language
  | { library: 'templates'; id: string; lang: string } // a template and its preview's language
EditorContext.openLibrary?(library: LibraryId, options?: LibraryOpenOptions): void
type LibraryApply = () => boolean // the synchronous insert; true when it went in
EditorHandle.insertLibraryItem?(item: LibraryInsertItem): LibraryApply | false | Promise<LibraryApply | false>
// @gladoffice/platform/library-insert: the one write gate
deliverLibraryItem(handle: EditorHandle, item: LibraryInsertItem, writable: () => boolean): Promise<boolean>
// apps/web protocol
EditorToShell: { type: 'open-library'; library: LibraryId; insert?: boolean; into?: LibraryInto }
ShellToEditor: { type: 'library-insert'; item: LibraryInsertItem; id: string }
EditorToShell: { type: 'library-ready'; id: string } // a frame prepared it: may it run?
ShellToEditor: { type: 'library-commit'; id: string; run: boolean } // the shell's lock now
EditorToShell: { type: 'library-taken' | 'library-refused'; id: string } // the editor's answer
```

The shell's library code: `apps/web/src/libraries.ts` (addresses: parse and encode, pure),
`apps/web/src/lib/libraries.svelte.ts` (open, close, follow the address; the overlay state),
`apps/web/src/lib/library-choose.ts` (3), `apps/web/src/components/LibraryDialog.svelte` (the
dialog that holds the picture, SVG asset and sound views; it replaces SvgAssetsDialog).
The views it holds: `PictureBrowser.svelte` (`@gladoffice/image-editor/library`, the image
library browser; the Image editor has no browser of its own since 2026-12-03),
`AssetPicker` (`@gladoffice/svg/asset-picker`), `SoundBrowser`
(`@gladoffice/audio/sound-library`). Each takes `lang`, the address's `category` and `query`,
`href(category)` for the rail's links, `onView({ category, query })` when they change,
`onpick(item)` and `headingAside` (a snippet the gallery frame shows at the right of its
heading: the mode dropdown, 3); `PictureBrowser` also takes the address's `type` and reports
it in `onView`. The address's origin is `LibraryOrigin { new?: string; insert?: string;
into?: LibraryInto }`.

## 8. Browse order (owner decision, 2026-11-23)

A library view that lists items **without a query** lists them in the browse order: the
image library browser (`browsePictures`), the SVG asset picker (`filterSvgAssets`) and the
sound library (`searchSfx`), wherever they open (Home, an editor, insert mode, the
editors' own pickers). A query keeps its relevance order (4, 6; svg-asset-library.md, 4).
Nothing is scored by hand and nothing is delivered for it: the order comes from the
templates and from data each library already has, counted at build time.

1. **Category.** The rail is unchanged. All lists one category after another in the rail's
   order (pictures: the subject groups in the names file's order; SVG assets:
   `SVG_ASSET_CATEGORIES`; sounds: `SFX_CATEGORIES`); a picture without a subject group comes
   after the groups. The pictures' outer rule stays (6): the real photos and illustrations,
   then the style samples, each part in this order. The SVG samples stay before the library
   assets, in their manifest's order.
2. **Use**, most first: how many templates (`packages/templates/templates/*.json`) use the
   item, each template once however often it uses it:
   - a picture: a template with an `asset:<name>` image, page background or fill
     (`pictureUses`, IMAGES.md §12);
   - an SVG asset: a template with an element (groups' children included) whose `assetId` is
     the id or whose `assetIds` lists it (`assetUses`, `tools/svg-assets/usage.mjs`,
     svg-asset-library.md, 14);
   - a sound: a template with a `sound` (an effect's), a `transitionSound` (a page's) or an
     audio clip's `src` that names it.
3. **Ties:**
   - pictures: a typical picture (`origin: "typical"`, `assets/manifest.json`) first;
   - SVG assets: a standard rig's character (`humanoid-v1`, `quadruped-v1`) first, then an
     asset that moves its own way (`parts`, the pixel `frames`), then a still (`none`);
   - sounds: the shorter first (`seconds`), so short interface sounds come before long
     loops.
4. **Newest import first:**
   - pictures: by the manifest's `createdAt` (a date), the newest first;
   - SVG assets: by `batch`, in the order of `SVG_BATCHES`
     (`apps/svg/src/library-order.ts`, the batches oldest first, as their packs were
     published), the newest first; a batch the list does not hold is newer than every listed
     one, so a new import needs no code change (add it to the end of the list with the next
     change there), and an asset without a batch (`null`) is the oldest;
   - sounds: the later row of `SFX` first (the SFX1 rows follow the first 22).
5. **Last**, for a fixed order: the picture's name, the SVG asset's id (code-point order);
   the sounds are already in a fixed order.

**Where the counts live:**

- Pictures: the browser index (IMAGES.md §12) holds each row's template count and import
  day and a typical flag; `writeLibraryIndex` reads the manifest and the templates for them.
  Every file stays within its 48 KB gzip budget (a shard the fields push over it is split, as
  before).
- SVG assets: `apps/svg/library-usage.json` (in git beside `library-provenance.json`; the
  library folder is a pack and needs no rebuild): `{ "version": 1, "uses": { "<id>": n } }`,
  the ids that a template uses (n ≥ 1) in code-point order. The picker's module bundles it.
- Sounds: `packages/music-core/src/sfx/usage.json`, the same shape by sound id.
- `scripts/build-index.mjs` (the template build) writes the index and both files from the
  templates, so a new or changed template moves its items on the next build.

**Not here:** the CLI and the MCP server list no library without a query (`design pictures`
needs a topic, `svg_asset_search` a query; `guide audio sounds` gives the categories), and the in-app
`picture_search` without a query ranks pictures for a frame; their orders are unchanged.

## 9. Search in any language (owner decision, 2026-11-30)

Every searchable library finds its items for a word of any of the lexicon's 25 languages,
whatever the interface language: the SVG asset library (svg-asset-library.md, Search), the
music library (music-library.md, Search), the sound library (4) and the 3D model and
scene libraries (scene3d.md, Model library). The image library already did (IMAGES.md §12,
Searching). Fonts and icons are not in it yet.

- **The lexicon** is the template search's (docs/spec/editors/design.md, Templates › Search):
  concept (English) → its terms per language, in numbered shards. A query goes through
  `lexiconExpander` (`@gladoffice/artboard/search/expand`), which loads the shards of the
  interface language, of English for a query with a Latin letter, of the query's writing
  systems, and of every Latin-script language once a Latin word is no term of those. It
  gives the query's positions: each the typed words and every English concept they stand
  for. `@gladoffice/templates/lexicon` holds the one expander over the template files'
  shards (`expandQuery`), which the picture library uses too.
- **Positions** (review of 2026-12-17): since every position is a required word, a function
  word is never one: the stop words of the command search's ranking (`search-rank`'s, for the
  interface language, English and the languages of the query's writing systems) are dropped,
  even where the lexicon lists them as a term (French "de"). A word written without spaces is
  split into the lexicon's words, longest first: CJK by its letters, a word of one letter
  included (the Japanese for "black cat" is black + cat; one or two kana right after a word are
  its ending, and one other character there the end of a compound: the Chinese for "technology
  product launch event" is technology + product launch), Thai by the platform's dictionary words ("sound of rain": sound + rain). A word
  the lexicon lacks is tried in its plain form: without the Arabic article ("the rain": rain),
  or a Russian or Ukrainian word with another case ending (дождя: дождь), loading those forms'
  shards.
- **How a library reaches it:** `@gladoffice/platform/search-lexicon`. The web shell
  provides the lexicon once, after its first paint (`provideSearchLexicon` with a literal
  import of `@gladoffice/templates/lexicon`, in `apps/web/src/library-search.ts`, which
  `main.ts` loads with the middle-click rule in the `middle-click` chunk); a library view
  asks for a query's positions (`watchQueryPositions(query, lang, set)` in an effect, or
  `queryPositions(query, lang)`); a view's query typed before the lexicon is provided waits
  for it. Nothing loads before a query has words: the lexicon module and the shards it
  needs load on the first search, never at a first open. Without a provider (a
  package's dev harness, the CLI, a unit test that sets none) or when a load fails, a query
  has no positions and the search is the library's own, unchanged.
- **Matching:** each library's search takes the positions as an optional argument. An item
  its own matching finds (the interface language and English, unchanged) is found as before,
  in the same order. An item it does not find is found too when every position matches it
  through one of its alternatives (a typed word or a concept), matched the way the library
  matches a word (a Latin word starts a word of the item's names and tags, a word in a script
  without spaces is found anywhere), against the same texts. These extra items come after the
  library's own hits, each group in the library's own order. So the change only adds hits.
- **Coverage** is the lexicon's: only words that are terms of a concept expand, and an item
  is found only through an English tag or name word that is a concept. Measured 2026-11-30
  (`share of the distinct English tags that are lexicon concepts`; most items have at least
  one): SVG assets 1,402 of 2,680 tags (52 %; 99 % of the assets have one), sound effects
  130 of 292 (45 %; 86 % of the sounds), 3D models 320 of 538 (59 %; every model), 3D
  scenes 57 of 70 (81 %; every scene), music (moods, uses, instruments and tags) 103 of 177
  (58 %; every piece). Nothing is translated for this; the concepts for the rest went to the
  lexicon as a package for Dot (LX1, below).
- **Library tags are concepts** (Dot LX1, 2026-11-30): the English tags of the SVG assets, sound
  effects, 3D models and scenes and the music library that were no concept went to Dot as a
  package of concepts (1 to 3 terms in each of the 25 languages). A tag that every language has terms
  for is listed in `lexicon/sources/library-concepts.json` (written by the import; the folder keeps
  it apart from the language tables, which are every `.json` file of `lexicon/`) and is a concept
  as long as it is listed there: `scripts/lexicon-concepts.mjs` reads the file (`libraryTags()`) beside
  the template tags, the intents, the hubs and the typical pictures' tags, so regenerating
  `lexicon/concepts.json` never drops one, and the shard build (`catalog-files.mjs`) keeps each
  even when no template or picture keyword names it (the other concepts stay only when their words
  occur there). An alias of an existing concept (a number, a
  synonym or a variant: `balls` for `ball`, `automobile` for `car`) adds its terms to the concept's line,
  becomes an English term of the concept in `lexicon/en.json` and is a concept line of its own with
  the same terms, so an item tagged only with the alias is reached from every language. With the
  import the same measure reads: SVG assets 2,657 of 2,680 tags (99 %; every asset), sound effects 288 of
  292 (99 %; every sound), 3D models 533 of 538 (99 %; every model), 3D scenes 70 of 70, music 157 of 177
  (89 %; every piece; the measure also counts the music library's camelCase instrument ids, which the search
  reads by their English labels instead).

## 10. Search order (owner decision, 2026-11-27)

A search lists first the items its query names: the shared ranking's name tiers
(`@gladoffice/i18n/search-rank`, the one ranking of command search; command-search.md,
Ranking) reorder the library's own results, and never drop one (only the templates add those
the interface language's names file names: editors/design.md, Templates › Names first).

1. An item whose name is the query (case, diacritics, punctuation and spacing aside) comes
   first; then names that start with the query at a word boundary; then names that hold
   every query word as a whole word; then the library's other results. Each group keeps the
   library's own relevance order. A word inside another word never counts ("cat" does not
   name "Catalogue"). Chinese, Japanese and Korean are written without word boundaries: in
   a name in these scripts a query word of two characters or more counts anywhere, a word
   of one character only on its own (the Chinese for "red" and "poster" typed apart do not
   name a name holding "red-coloured poster" as one run), and every character of such a run
   is a boundary for the prefix (a Chinese word and "m" do not start the name of that word
   and "modern"). Where a Latin letter or digit meets one of these characters there is a
   word boundary, in names and queries alike ("Forma" and the Japanese for "hiring" name
   "Studio Forma" glued to the Japanese for "hiring notice"). Thai, Lao, Khmer and Myanmar
   names match by whole words only, as spaced scripts do (a short run inside a Thai word
   would name nearly everything); their words are written without spaces, so a name's and
   a query's words there are the platform's dictionary words (`Intl.Segmenter`; second
   review, 2026-12-03: the Thai for "map" names the template whose Thai title starts "map
   of sounds after rain"), found in the text as written, before normalizing decomposes
   some vowels (third review: the Thai for "car" starts the name "police car"). Known and accepted (review of 2026-12-02): a Japanese or
   Korean name with a space between its parts is not named by the parts typed as one run
   ("명함카드" does not name "명함 카드"; typed with the space, it names both).
2. Function words (the shared stop-word lists: "the", "a", "an", "of", "and" and their
   equivalents in the interface language and English) are never required words, but they
   count for the whole name and the prefix. A query of one character, or of function words
   alone, keeps the library's order and builds no index. Every library reads the lists of
   the interface language (Portuguese "do" alone keeps the fonts' popularity order). The lists
   cover all 21 interface languages. Chinese, Japanese, Korean, Thai, Arabic, Hindi,
   Vietnamese and Hebrew were written by the translator (TR36, 2026-12-03): standalone
   particles, prepositions and conjunctions, never command words, nouns or negation; Traditional
   Chinese is generated from the Chinese list. A word is a stop word only when it stands alone
   between spaces, so a Chinese or Japanese query without spaces is matched inside the name as
   before.
3. An item's names are its name, its English name and its name in the interface language
   (a template's base name may be in another language than English, so its English name in
   the metadata counts too). `namesIndex` and `namesFirst` (`@gladoffice/i18n/search-rank`)
   index them by whole word once per library and language, in slices that yield to the
   event loop (`buildNamesIndex`, which reads its items only as each slice is indexed), so a
   query costs what the names holding its first word cost, never a pass over every
   result's names.

Every library does it with the ranking's `namesIndex` (or `buildNamesIndex`) over its items'
names, built once per item list and language (a library or agent loads its list once per
language a session, as the fly-through panel and the SVG agent tools do, so its index is
built once too), and `namesFirst` (or the index's tiers where
the library orders within a tier, as the SVG set styles). A library that shows only its
first results (a limit, a page) reorders first and cuts after, so a named item is never cut.

Where it applies (owner decisions, 2026-11-27 and 2026-12-02), in every place that
searches the library (its panel or picker, the in-app agent, the CLI and MCP):

- the templates (editors/design.md, Templates › Names first);
- the icons (Elements › Icons; editors/design-objects.md, Icons), by the icon's name;
- the SVG asset library (svg-asset-library.md, 14, Search), by the asset's name in the
  reader's language and English; the set styles' assets come first within each group;
- the 3D model library (scene3d.md, Model library), by the model's name in the interface
  language and English;
- the fonts (fonts.md, the picker's GladOffice fonts), by the family name.

The image library (IMAGES.md §12) and the sound library (4) keep their own order;
the music library keeps its own names-first rule (music-library.md); the 3D scene list and
Sheets' Insert › Icons dialog keep theirs until their specs take this rule up.

## Acceptance (test names)

Shell (`apps/web/tests/libraries.test.ts`): `each library's address round-trips its category,
search and origin`, `the image library's address round-trips its type`, `the default view of a library is its bare address`, `unknown parameters
and a tab that is not open are dropped`, `the old library new-links become the library
addresses`, `the former from is read as new`, `the tabs that can insert a library's items`,
`a mode change replaces the origin`, `the library switch keeps the search words and the
mode`, `an insert target that cannot take the items now falls back to New file`;
(`apps/web/tests/library-choose.test.ts`, review rounds 2 and 3) `a target locked while the
item loaded gets nothing; the loaded item opens apart, with a notice`, `a choice whose ticket
was voided while it loaded does nothing at all`;
(`apps/web/tests/components/library-dialog.test.ts`) `a choice still loading when the library
closed never acts on the library opened again`, `a malformed insert address opens the
library, never an error`; (`apps/web/tests/components/music-library.test.ts`) `a piece chosen
in an opening that ended closes nothing and replaces no score`, `the score a piece replaces is
the one the address names when it arrives`; (`apps/web/tests/workspace-file-menu.test.ts`) `Open
image never rewrites another tab's history entry`; (`apps/web/tests/hash-overlay.test.ts`)
`closing onto the tab it was opened over goes Back and resolves once Back landed`; E2E
`a template used from a blank tab takes its place and its history entry`;
(`apps/web/tests/library-choose.test.ts`) `an item that replaces an empty tab takes that
tab's history entry`, `an empty tab edited while the item loaded is
kept, the item opens beside it`, `a target that cannot take items gets nothing; the item
opens as a new document, said so`; (`apps/web/tests/components/library-dialog.test.ts`) `an address naming a tab
that cannot take the items opens in New file with a notice`; (`apps/web/tests/library-choose.test.ts`) `an item from
Home opens as a new document`, `an item from another editor opens as a new document`, `an
item from its own editor applies to an empty document in its tab`, `an item opens beside a
document with content without asking`, `insert mode sends the item to its tab and closes the
library`, `a template's editor is the editor it opens in`, `the Templates panel's library
sends a template to its own editor only`, `a pixelated pick goes into the insert payload`;
(`apps/web/tests/components/library-dialog.test.ts`)
`the mode dropdown lists New file and the tabs that can insert`, `changing the mode replaces
the address and the item goes to the chosen tab`, `the Pictures | SVG switch keeps the
search words and the mode`, `a category link keeps the library's mode: its insert tab and the
background`;
(`apps/web/tests/components/libraries-home.test.ts`) `Home's Image, SVG Vector and Audio
counts link to their libraries`.

Editors (5): `Insert from image library opens the shell's image library to insert here` and
`a library picture sent to the Image tab is a fitted layer, one undo step, Move chosen`
(`packages/image-editor/tests/library.test.ts`); `a library asset sent to the SVG editor
joins the drawing as one group` (`apps/svg/src/store/insert-asset.test.ts`); `a library sound
sent to the Audio editor goes in at the cursor` and `the Sound effects popover links to the
sound library` (`apps/audio/tests/sound-library.test.ts`).

One write gate (review round 4) (`packages/platform/tests/library-insert.test.ts`): `the step
runs only while the file is writable, right after the preparation`, `anything but a step that
answers true is refused`; per editor kind, `a file taken by another window while the item was
prepared gets nothing` (Image `packages/image-editor/tests/library.test.ts`, SVG
`apps/svg/src/store/insert-asset.test.ts`, Audio `apps/audio/tests/sound-library.test.ts`,
Docs `apps/docs/tests/svg-picture.test.ts`, PDF
`apps/pdf/tests/app/cov-edit-object-ribbon.test.ts`, Design and Slides
`packages/artboard/src/components/panels/libraries.test.ts`); the shell's two deliveries
(`apps/web/tests/editor-runtime-library.test.ts`) `a read-only message during the preparation
refuses the item`; (`apps/web/tests/workspace-file-menu.test.ts`) `a read-only tab refuses
library items (libraries.md, 3)`.

Review rounds 7 and 8: an item taken while a close is under way waits for the close's outcome:
it opens apart, in the background, only if the tab goes, and is dropped if the close fails
(the tab keeps the edit) (`apps/web/tests/workspace-tabs.test.ts` `an item taken during a
close that fails stays only in the tab; a later close opens nothing`); a refused sound or
template decides its tab after it has loaded; a cancelled template choice closes nothing and
keeps the gallery's return address.

Review round 6: an item an editor answers `library-taken` for while its tab's close is under
way opens apart too (`apps/web/tests/workspace-file-menu.test.ts` `an item taken just as the
tab’s close was decided still opens apart`); a late refusal is decided where history settles
(`apps/web/tests/library-fallback.test.ts` `a refusal that comes while the library’s Back is
under way is decided where it lands`); a failed card holds nothing busy
(`apps/web/tests/components/library-dialog.test.ts` `a choice that fails says so and keeps the
dialog open`); a template choice holds only until the next gallery or preview opens; an editor
frame provides the libraries' search lexicon to its agents
(`apps/web/tests/editor-runtime-library.test.ts` `an editor frame provides the libraries'
search lexicon to its agents`).

Review round 5: (`packages/platform/tests/library-insert.test.ts`) `a step that is not run or
does not take the item is cancelled, its preparation put back`;
(`apps/web/tests/editor-runtime-library.test.ts`) `a frame runs a prepared item only on the
shell's commit, decided on the shell's own lock`; (`apps/web/tests/workspace-file-menu.test.ts`)
`a tab whose close was decided while the item was prepared refuses it, and it opens apart`;
(`apps/web/tests/components/library-dialog.test.ts`) `Close voids a choice still loading at
once, before the dialog’s close event; a switch never blocks the new library`;
(`packages/artboard/src/components/panels/libraries.test.ts`) `a template whose chosen
language arrives after the file was taken opens as a new file`;
(`apps/audio/tests/sound-library.test.ts`) `a library sound chosen during playback goes in at
the playhead, not the cursor`; (`apps/audio/tests/project.test.ts`) `a library sound sent to
a read-only project while it plays is refused and playback goes on`; (`apps/pdf/tests/app/cov-edit-object-ribbon.test.ts`) `a
refused library picture leaves a PDF on its Home ribbon with its tool and tab`.

Review round 4 (the class of late completions): (`apps/web/tests/components/library-dialog.test.ts`)
`leaving a library voids its choice: the switch, an address such as Settings, a failed
download says nothing`; (`apps/web/tests/library-choose.test.ts`) `a library opened again
while the blank tab was replaced keeps its address`; (`apps/web/tests/library-fallback.test.ts`)
`a refused template opens as a new document made from it, in the chosen language`, `an item
refused while a library is open opens in the background, the library left as it is`;
(`apps/web/tests/workspace-tabs.test.ts`) `a library item its editor never answered opens
apart when the tab closes`; (`apps/web/tests/components/music-library.test.ts`) `a piece from
Home's Music strip never replaces the score an earlier opening came from`;
(`apps/web/tests/history-queue.test.ts`) `a push's computed state reads the entry it lands
on, after a pending Back`; (`apps/web/tests/workspace-file-menu.test.ts`) `Settings opened
while Open image reads the file closes, and the picture takes the blank tab's entry (review
r4)`.

Names and addresses (1, owner decision 2026-12-04) (`apps/web/tests/libraries.test.ts`):
`the libraries live at #/image-lib, #/svg-lib and #/sound-lib and the old routes are no
library`, `the color parameter is kept for pictures and SVG assets and dropped elsewhere`;
(`apps/web/tests/routes.test.ts`) `the music library lives at #/music-lib`.

Artboard (`packages/artboard/src/components/panels/libraries.test.ts`): `the Elements panel
lists the image and SVG vector asset libraries`, `the sound effects library is where audio
is added`, `the Uploads panel no longer lists the SVG assets`, `Format Background offers the
image library`, `a library insert is one undo step: picture, background, SVG asset, sound`,
`a template from the shell's library opens on the editor's preview page`, `a file taken by
another window while the item was prepared gets nothing`, `an item that cannot be read is
refused for the shell to open apart, never a toast alone`, `a library background picture is
decoded to check it, never scaled and encoded again`.

Search in any language (9) (`packages/platform/tests/search-lexicon.test.ts`): `a query
without words or without a provider has no positions`, `a query's positions are its words
and their English concepts`, `a failed lexicon load leaves the library's own search`, `the
lexicon loads only for a query with words`, `a search before the shell provides the lexicon
gets its positions once it does`; (`packages/templates/src/lexicon.test.ts`) `the
lexicon expands a Chinese word to its English concepts whatever the interface language`,
`<lang>: every position of "<query>" stands for a concept` (the review's queries in ja, zh, th,
hi, he, ar, ru and fr),
`the words the libraries' tests stand in for expand to the concepts those tests use` (the
music, sound and 3D packages, which do not reach templates, test with those words' concepts),
`every library tag the lexicon lists is a concept with terms in every language`, `the
generated shards keep every library tag, whatever the catalogue says`, `the first term of a
library tag in two languages expands to the tag`.

Sounds (`packages/music-core/src/sfx/library.test.ts`): `every sound has one known category
and tags`, `search matches names, categories and tags and ranks names first`, `with a French
interface the sound library finds sounds for a Chinese word`, `a cross-language hit comes
after the hits of the query's own words`;
(`apps/audio/tests/sound-library.test.ts`) `the sound library rail lists the categories with
their counts`, `choosing a category keeps its sounds`, `a card plays its sound and Enter
chooses it`, `the Sound effects popover links to the sound library`.

Pictures (`packages/templates/src/picture-library.test.ts`): `style sample pictures come
after real photos and illustrations, each group in its own order`;
(`packages/image-editor/tests/library.test.ts`) `the picture browser takes its category and
search from its host and reports changes`, `the picture browser's Type select filters the grid
and reports the type`.

Browse order (8): pictures (`packages/templates/src/picture-library.test.ts`) `browse
without a query lists the subject groups in rail order, most used first, typical then newest
on ties`, `the browser index rows carry the template count, the import day and the typical
flag`, `a template that uses a picture moves it up`; SVG assets
(`apps/svg/src/library-order.test.ts`) `the SVG browse order is the category rail, then most
used, rigged characters, newest batch and id`, `a batch the list does not hold is the newest
and a missing one the oldest`, `a template that uses an SVG asset moves it up`, `the picker
browses in the browse order and searches in its own`; sounds
(`packages/music-core/src/sfx/library.test.ts`) `an empty search lists the sounds by
category, most used, shortest and newest`, `a template that uses a sound moves it up`; the
counts (`tools/tests/library-usage.test.mjs`) `asset uses count each template once, assetIds
included`, `sound uses count effects, page transitions and audio clips`, `the usage files
are rebuilt from the templates`.

E2E (Chromium, `e2e/web/libraries.spec.ts`): `each library opens at its address from Home`,
`an image library picture inserts into a design as one undo step`, `a sound effects library
sound inserts into a slide`, `the image library's mode inserts into another open tab`, `a template
the shell's library sends to a design with content opens on the editor's preview with its
choices`, `the template library opens over a design editor from its rail's Templates`;
`the rail's Templates button opens the library over the editor`
(`e2e/web/editor-template-library.spec.ts`); `image-editor-library.spec.ts`; the existing `library-pickers.spec.ts`, `svg-assets.spec.ts`,
`music-library*.spec.ts` and the template gallery specs; `visual-diff.spec.ts`.
