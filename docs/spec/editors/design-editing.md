<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, editing and the canvas

Part of [editors.md](../editors.md).

### Editing additions (Slides P2, 2026-10-10)

- **Untouched fields:** in Slides and Design, Enter or leaving an inspector field without
  typing keeps imported values, including mixed selections, with no undo step
  (`untouched inspector fields`).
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
  and underlined; otherwise the whole element as before. Accepting the address
  already shown keeps each link and the text's formatting (`untouched slide settings`).
  Run links follow in the show and in HTML exports (`data-link-*` on the run's span). PPTX: `a:hlinkClick` on the run
  (a slide jump or an external address) both ways; a box linked as a whole keeps an
  element link. A typed address with spaces in its path (a file's name) is linked with
  `%20` for each; two addresses in the field are refused (`writes a space after the host as a
browser does`, `refuses two addresses in one`, `links.test.ts`).
- **Slide links** (owner decision, 2026-11-28, Alpha): besides a chosen page (`{ page }`,
  "a place in this document") a link on an element or a run in a deck can go to the
  **First slide, Last slide, Next slide or Previous slide**: `ElementLink` `{ show: 'first' |
'last' | 'next' | 'previous' }`, a run's `href` `show:<step>` (`linkTarget` in
  `utils/links.ts` resolves it against the shown slides: Next and Previous from the slide the
  link is on, hidden slides skipped, the custom show's order in a custom show; the ends
  clamp). The Link popover's "Go to page" list starts with the four (decks only), then the
  pages. In the show a click follows it as the keys would (`data-link-show` on the node), with
  the fly-through's jump animation where the deck has a fly-through (docs/spec/fly-through.md, 11.1).
  PowerPoint: `ppaction://hlinkshowjump?jump=firstslide|lastslide|nextslide|previousslide`
  both ways (element and run) and a
  chosen slide as `ppaction://hlinksldjump` as before. HTML export of a deck: the four are
  in-page anchors the deck runtime turns into its own moves (`#first`, `#last`, `#next`,
  `#previous`; a fly-through deck flies, 5); a website page has no slide steps (the four are
  offered in decks only; a website page link stays a page link, smooth-scrolled on a fly-through
  page). Acceptance: `a link can go to the first, last, next or previous slide`
  (`utils/links.test.ts`), `slide-step links round-trip through PowerPoint as show jumps`
  (`packages/pptx-artboard`), `the Link popover offers the first, last, next and previous
slide in a deck` (`toolbar/LinkPopover.test.ts`), `a slide-step link in the show goes
where the keys would` (`dialogs/PresentMode.controls.test.ts`), `an exported deck follows a
slide-step link` (`export/html`).
  PowerPoint's **Last Slide Viewed** and **End Show** links (2026-12-24) are two more steps,
  `last-viewed` and `end` (`SHOW_STEPS`; `lastslideviewed` and `endshow` both ways). In the
  show and the presenter view the first goes to the slide shown before this one (nothing on the
  first slide shown), the second ends the show; an exported deck's page cannot close, so there
  End Show leaves full screen. The popover shows them only for a link that is one already.
  Acceptance: `End Show and Last Slide Viewed links come in and are saved back`
  (`packages/pptx-artboard`), `a Last Slide Viewed link goes back to the slide before, an End
Show link ends the show` (`dialogs/PresentMode.controls.test.ts`), `Last Slide Viewed and End
Show links work in the presenter window` (`dialogs/PresenterView.controls.test.ts`), `an
exported deck follows Last Slide Viewed and End Show links` (`export/html`), `the Link popover
names an End Show link a PowerPoint file brought` (`toolbar/LinkPopover.test.ts`).
  **Templates:** an element of a presentation template (a deck) may carry `{ "show": <step> }`
  with exactly one of the four steps above and no other key (`page`, `url`, `element` and
  `transition` are not allowed with it); a website, a mobile app and every other non-deck
  template may not (a website page has no slide steps, above). The template validator
  (`template-rules/validate-rules.mjs`, with its own list of the four steps) checks this.
  Acceptance (`packages/templates/src/elements-validate.test.ts`): `a deck template's element
may link to the first, last, next or previous slide`, `a slide step on a website or an app
template is refused`, `a slide step with another step name or another key is refused`,
  `the validator's slide steps are the editor's SLIDE_STEPS`.
- **Keyboard:** Enter or F2 edits a selected text box (or the picked table cell); typing
  with a text box selected replaces its text, as in PowerPoint. Tab and Shift+Tab step
  through the slide's elements in z-order while the canvas has the keyboard focus; past
  the last element Tab wraps to the first, and Shift+Tab past the first to the last, as
  PowerPoint does (2026-11-27). The canvas keeps Tab as the Docs page and a sheet do: F6
  leaves it (accessibility.md, No trap), and a page with no element, and anywhere else,
  Tab moves the focus as usual. Keys pressed inside a modal dialog
  (`aria-modal`) never reach the editor's shortcuts, also for dialogs that keep their
  own open state (Edit data, Insert table). Acceptance (`shortcuts.test.ts`): `keys
pressed in a modal dialog leave the slide behind it alone`, `Tab on the page body moves
the focus, not the selection`, `Tab steps through the elements on the canvas and wraps
past either end`.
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
- **A small circle still draws** (2026-11-27): the library's circle and ring are written as
  two half circles each (`M50,0 A50,50 0 1,1 50,100 A50,50 0 1,1 50,0Z`), never as one arc
  that ends where it starts: such an arc draws nothing once the SVG export rounds its
  numbers, and a small circle or ring vanished. The silhouette is the same. A drawn kind
  (hand-drawn, yarn, …) on a circle follows the new path, so the golden "page" hashes of the
  seven original kinds were regenerated (`utils/drawn.golden.test.ts`, 2026-11-28), and so
  were the PowerPoint export's, whose one slide holds the same circle
  (`pptx-artboard/tests/drawn-golden.test.ts`, 2026-11-29); their stroke output for any
  given path is unchanged (with the old circle path the old hashes come out again).
  Acceptance (`export/svg.test.ts`): `a small
circle or ring still draws: no arc ends where it starts once rounded`.
- **Corner radius is a picture's field** (decided 2026-11-17): `radius` (px or
  `'circle'`) belongs to pictures (Design styles › Pictures cut to a shape) and form
  controls only. A shape has none: the Properties panel shows no radius for it, the design
  ops do not take it, PowerPoint's `roundRect` imports as `rounded-rect` with its `adjust`,
  and no renderer reads it. A shape's rounded corners come from its outline:
  `shapeId: 'rounded-rect'` (12 % of the shorter side), with `adjust.adj` for another size
  (`adj = radius ÷ min(width, height) × 100000`). So that a stray `radius` never passes as
  rounded corners, the template validator and `design_check` reject `radius` on any element
  but a picture or a form control, and addElement and updateElement reject it on a shape,
  each with a message that points to `shapeId "rounded-rect"`. The templates that carried
  it on shapes (1,552 elements in 177 templates, all reviewed as rendered, square or by
  their own outline) dropped the field; their pictures are unchanged. Acceptance:
  `the validator rejects radius on a shape and points to rounded-rect`, `addElement and
updateElement reject radius on a shape and point to rounded-rect`.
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
  boxes (a slide shows those only in boxes of its own). Its background is the one its layout
  inherits, which a .pptx save leaves to the layout; after a slide with a plain colour of its
  own it is that colour. The placeholders have their layout's margins and anchor, and show
  their prompts in its text style. Acceptance: `New Slide has the background and text area its
layout inherits, unless its slide has a colour of its own`, `a new slide on its layout’s
background leaves it to the layout`. A built-in layout names no text
  colour: its boxes are dark, and white on a ground where dark text cannot be read (3:1), as in
  a deck from a dark template. Acceptance: `a new slide on a dark ground has light text where
its layout names no colour` (`packages/artboard/src/store/slides.test.ts`).
- **From this template** (owner decision, 2026-12-05): the New slide menu (the chevron
  beside New slide, `data-add-slide-layout`) starts with a group "From this template"
  (`components/pickers/TemplatePages.svelte`, `data-template-pages`, each page
  `data-template-page="<n>"` counting from 1): the pages of the template the deck was made
  from (`ArtboardDocument.template`, loaded from the editor's template library, My
  templates included). A click adds that
  page, with its sample content, after the current slide in one undo step, and makes it the
  current slide; it always adds, never replaces an empty slide (template-semantics.md, One
  template page). The group is hidden when the deck has no template or the template does
  not load. The layouts follow below it. Acceptance: `the New slide menu's From this
template adds a page of the deck's template`
  (`packages/artboard/src/components/library/TemplateLibrary.test.ts`).
- **Suggested layouts** (2026-12-31): the page toolbar's Layout menu starts with a group
  "Suggested" (`components/pickers/SuggestedLayouts.svelte`, `data-suggested-layouts`): up to four
  pages of the template the deck was made from that hold everything on the slide, best first,
  drawn with the slide's own content. The order is Filling's page choice (`rankLayouts`,
  `keep/apply.ts`: the page role, the room, as many entries); a page counts when each part of
  the content has a slot there and nothing goes to a page after it; the eight best of them are laid
  out to find four. A click is Use this layout on the current page
  (template-semantics.md, One template page), one undo step. Hidden where the deck has no
  template, the slide no content, or no page holds it. Agent, CLI and MCP: `layout` without a
  template page (agent-editors.md, One template page). Acceptance: `the Layout menu suggests the
pages of the deck's template that hold the slide's content`
  (`packages/artboard/src/components/library/TemplateLibrary.test.ts`), `layout without
templatePage takes the page that holds the content best`
  (`packages/artboard/src/keep/template-page.test.ts`).
- **The content placeholder** (Slides only; 2026-11-27): the body placeholder of a
  built-in layout (Title and Content, Two Content, Comparison) is a bulleted list
  (`listStyle: 'bullet'`) that shrinks its text on overflow (`autofit: 'shrink'`, a fixed
  height), as PowerPoint's is; the bullets show while it is typed into as well (the editing
  box marks its paragraphs as list items, `text/dom.ts` `writeEditorDom`). A deck's own
  layouts keep what their file says. A master's layout page keeps it too: read back as a
  layout (`layoutOfPage`), a bulleted body that shrinks is a content placeholder again
  (`masters/masters.test.ts`: `a deck gets a master and a page per layout, with prompts`).
  Acceptance (`layouts/layouts.test.ts`): `a built-in
content placeholder is a bulleted list that shrinks on overflow`;
  (`components/canvas/habits-text.test.ts`): `a list shows its bullets while it is edited`.
- **Change layout:** the page toolbar's Layout menu moves each placeholder of a role to
  the new layout's box for that role, adds the ones missing (empty) and leaves every
  other element where it is; the new layout's background graphics replace the old
  one's (hidden ones stay hidden). Imported placeholders take the layout's text
  formats, alignment, spacing and bullets with indents by level, and its autofit
  (from the master if absent). A recorded property follows the layout only while
  its resolved value matches. A word explicitly matching an inherited value in
  the same paragraph follows it too. Reset restores layout defaults on marked
  placeholders. Acceptance: `Change Layout inherits each level and preserves an explicit word on save and return`,
  `Change Layout keeps corner scaling and assistant fill through reopening`,
  `Change Layout and Reset undo in one step and leave unmarked glad text on Change Layout alone`.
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
  A press in the box of the text being edited, beside its lines (the second press of a
  double-click on a placeholder), leaves the keyboard focus in the text: `a press beside the
lines of the text being edited keeps the focus in it` (`canvas-gestures.test.ts`), `a
double-click on a placeholder leaves the text the keys` (`e2e/web/slides-layouts.spec.ts`).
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

- **Model:** `ArtboardDocument.masters` lists the slide master and its layouts as pages; a
  deck from PowerPoint may have several masters, each followed by its layouts, so a layout
  is of the nearest master before it (`masterOf`)
  (`MasterPage`: `id`, `name`, `kind` master or layout, `layout` the `SlideLayout` id a
  layout page stands for, `hidesMaster` for a layout that does not show the master's
  shapes, `copyOf` for a layout `addLayout` copied: `id`, the source's page id (of a copy of a copy, the first one's source), and `elements`,
  the source's element ids to their copies', kept in `.glad` and by undo and read only by a save
  onto a PowerPoint file, pptx-mapping.md; `page`). A master or layout page holds its background, its
  own shapes (PowerPoint's background graphics) and its placeholder text boxes
  (`placeholder` role, the prompt as text). A deck without `masters` gets them on first
  use (Slide Master view, PowerPoint export): derived from its own design when some slide
  is on no layout of the deck, as a template's slides are (Masters derived from the deck's
  design, below); else a blank master and one page per layout, from `layouts` (ids
  `glad-master` and `glad-layout-<layout id>`, `-page` and `-<n>` for their page and
  boxes, so the agent's read and a later apply agree; agent-editors.md, Slide masters and
  layouts). The agent edits masters with the same model and propagation.
- **The view:** View › Slide Master (the status bar) shows the master and its layouts in
  the rail instead of the slides; the canvas edits the chosen one with every tool (text,
  move and resize, fill, outline, add, delete). Close Master View returns to the slides.
  The whole visit is one undo step. The view's pages are matched to the master pages
  by id, and adding, deleting, duplicating, pasting or moving pages (or sections) is
  refused while it is open.
- **What the slides get (flattened, then propagated):** slides keep their own copies of
  the master's and their layout's shapes (`master: true`, locked). Closing the view
  replaces those copies on every slide with the current shapes of the master (unless the
  layout hides them) and of the slide's layout, not their date, footer and slide-number boxes
  (a slide that hid its background graphics keeps them hidden, one opened from a file with none
  too; a date, footer or number the slide shows of its master stays and goes where that has it),
  moves and
  restyles each placeholder text box to its layout's placeholder of the same role
  (position, size, text size, alignment; the text stays), and gives slides that never
  set their own background the layout's or the master's (fill and picture). With several
  masters each slide follows its own layout's. A slide on a layout these master pages do not
  have, and that layout's entry in `layouts`, stay as they are. `layouts` are rebuilt from the
  layout pages, without the boxes hidden there: those are no boxes of a new slide
  (`masters/masters.test.ts`: `a box hidden on its layout is not a new slide’s`; for a file's
  own layouts `pptx-artboard/tests/masters.test.ts`: `are no boxes of a new slide`).
  Render-time linkage (a slide drawing its master live) is not done: the
  canvas, thumbnails, show, print and every export draw slides as they are.
- **PowerPoint:** import reads every slide master and its layouts as master pages
  (`listMasterParts`, `parseMasterPart`, the same renderer as slides; the master's
  shapes a layout shows belong to the master page only; a layout's `showMasterSp="0"` is
  `hidesMaster`). Saving onto the original writes
  a changed master or layout into its part, its shapes and background, and leaves the slides to
  it (pptx-mapping.md, Saving a Slide Master edit; hiding there: `tests/masters.test.ts`, `is hidden
in the master part, and shown again by a later save`). Export (a deck with no original to save
  onto) writes the deck's masters, its own or derived, as real slideMaster and
  slideLayout parts and puts each slide on its layout (pptx-mapping.md, Slide master
  and layouts on export); a deck with neither (every slide on a built-in layout, no
  Slide Master view yet) keeps the blank master part.
- **Acceptance:** `an edit of the second master reaches its part and its slides alone, and a
fresh export draws it on them` (`pptx-artboard/tests/masters.test.ts`),
  `closing master view moves placeholders and replaces background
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
  hidden element, one with an animation or a link, one whose click starts an effect (`a button whose
click starts an effect is never shared, alone or in a group`; clicked on one slide only, it stays
  that slide's own: `a button whose click starts an effect on one slide of many stays on that slide`), a Header and
  Footer box (the dialog changes it on its slide), a table, chart, media, embed or form,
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
  leaves the deck as it was (the derived masters are not kept, there is no undo
  step and Redo is still there: `closing master view without a change keeps Redo, an edit in
it does not`, `masters/masters.test.ts`); after an edit the masters, layouts and the slides' links and marks are kept, and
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
  stretched); Hide or Show; New Comment. Ctrl/⌘+C, X, V work with the rail focused. What was
  copied last pastes, as with one clipboard: copying elements drops the copied slides in every
  frame and tab, and copying slides marks the system clipboard as copying elements does. The rail's
  Ctrl/⌘+V and Paste go to the canvas's own paste: the slides copied, after the slide chosen (or
  clicked), or onto it whatever was copied since, here or in another program. A copied slide is shared with the app's other editor frames, also with one opened later
  (Copied elements and the clipboard, below), so it
  pastes into another deck, scaled to that deck's size with new ids (Cut and paste in one document,
  below, for its own), its embedded objects and
  charts with their own parts (pptx-mapping.md, Objects of a pasted slide). Paste (and Ctrl/⌘+V)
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
- **Cut and paste in one document** (decision 2027-01-01): a pasted page whose id no page of the
  document has, copied from this document (its id), is that page again. It keeps its id and those of
  its elements and comments, so what goes by them holds: links and buttons to it, the words recorded
  on it, a website page's address, its stored colour scheme and fly-through, and the slide it has in
  the .pptx (pptx-mapping.md, Save). Pasted a second time, after Undo of the cut, from Copy or in
  another document it is a new page. Paste still gives it the destination's background and layout
  graphics. The cut takes it out of custom shows and may move a section's start, as Delete does, and
  the paste does not bring that back; Undo does. The same for Design, Website and Video. Acceptance
  (`a slide cut and pasted in its deck is the same slide`): `with its ids, links and comments`,
  `pasted again, or copied, it is a new slide`, `links between slides cut together stay`, `in another
deck it is a new slide`, `a cut and pasted page keeps its fly-through` (`post-names.test.ts`), `also after its .glad file is saved without it and opened again`.
- Links between pages duplicated or pasted together follow the copies, including links
  to an element. A connector copied with a shape stays attached to the copied shape.
  Acceptance: `links between copied pages follow the copied targets`,
  `a connector pasted with a shape follows the pasted shape`.
- **Acceptance:** `cut, copy and paste slides`, `the slide sorter reorders and opens
slides`, `Paste uses the destination theme; keep source formatting keeps the slide as it
was`, `a slide pasted from another deck keeps no layout of this deck that only shares its
id`, `the thumbnail menu follows PowerPoint's`, `deleting a section's first slide keeps
the section and its other slides`, `moving a section's first slide out keeps the section
on its other slides`, `cutting every slide copies them and offers no Undo for an unrelated
edit`, `the rail scrolls the current slide into view past a collapsed section`, `a command
that changes nothing makes no undo step and leaves the deck saved`, `Ctrl+V in the rail pastes
what was copied last: elements onto the slide chosen, else slides`, `the thumbnail menu's Paste
puts copied elements on the slide clicked`, `elements copied after slides are the last copy, in
every tab`, `Ctrl+V in the rail pastes text copied in another program after a slide, never the
slide`, `the thumbnail menu's Paste reads the clipboard: the slide copied, or newer text`; E2E `a box
copied last pastes onto the slide chosen in the rail, a slide copied last as a slide`, `text copied
in another program after a slide pastes in the rail as text, not the slide`
  (`e2e/web/slides-paste.spec.ts`).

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
- **Wingdings bullets** (l, n, q, u, v, §, Ø, ü, also as U+F0xx) draw as the Unicode symbols
  Docs draws for them, on the canvas and in exports of the drawing (SVG, PDF, pictures), as the
  font is missing on most systems. The document and the saved file keep the font and its code
  (`Wingdings bullets draw as the symbols Docs draws, and stay Wingdings in the document`).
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
  a growing box then re-measures its height. With Shift held a corner frees them: it sets
  the width and a fixed height, as top and bottom do, and the type keeps its size
  (Corner resizing below).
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
- **Dragging** moves the selection and snaps it to the page, its siblings and the shown
  guides. Shift held while dragging, also from before the press, keeps the move on one
  axis; Shift+click without a drag still adds or removes the element. Ctrl+drag (⌘ on a
  Mac, PowerPoint's habit) and Alt+drag (Canva's and Figma's) both move a copy and leave
  the original (one undo step); the copy is of what a plain drag would move, while a
  Ctrl/⌘+click without a drag still selects the deepest element. No modifier turns
  snapping off (2026-11-27). The cheat sheet lists them.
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
none`. (`components/canvas/canvas-gestures.test.ts`): `a drag snaps to a sibling
edge near it`, `a drag with Shift held moves along the axis dragged further only`, `an
Alt-drag moves a copy and leaves the original; one undo removes the copy`, `a Ctrl-drag
(⌘ on a Mac) moves a copy and still snaps`, `Shift held before the press drags along one
axis; a Shift+click toggles the element`, `a Ctrl-drag copies the group a plain drag
moves; a Ctrl-click selects the deepest element`. E2E (`e2e/web/deep-select.spec.ts`, Chromium): `double-clicks reach a text deep in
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
  width, after the relayout the edit runs; otherwise the group stays as it is (a card with inner
  padding in a swipe row, whose swipe-width slot no child can take; a fill card held by its
  maximum width is no longer such a case since the layout engine shares a row's space as CSS
  does, auto-layout.md, Container algorithm).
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
  automatic name). Delete and Cut (keys and menus) leave a locked element where it is and take the
  unlocked ones of the selection (`components/actions.test.ts`: `Delete and Cut leave a locked
element where it is`). **Hide** and **Lock** toggle the element's `hidden` and `locked` per row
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
  shows (a long web page: its first screen). The editor's pages bar draws
  a thumbnail once it is near the screen, after the canvas, in idle periods, one element
  after another (a group before its children) while the idle period lasts (8 ms in a call
  after the idle timeout or without idle callbacks): a page in one go took 60–130 ms; it
  shows once whole, so it never appears half drawn. A slice fills its idle period rather than
  a few milliseconds of it, because every slice costs the editor a frame (style, layout and
  layerizing the whole page, 20–60 ms in the video editor): with 8 ms slices the video
  editor's thumbnails took over 40 s to draw. Each
  thumbnail's render is a layout boundary (`contain: strict`, a plain block), so drawing it
  lays out only the thumbnail.
- **The canvas's fonts.** Before the canvas first draws, the editor declares the faces every
  page draws with and loads them for the text they draw, waiting at most a second: the
  canvas then lays out once, in its own fonts, with no swap (it used to draw in fallback
  fonts and lay out the whole editor again as each face was declared and arrived), and the
  thumbnails bring no late face either. Face lists asked for together are declared in one
  stylesheet: a batch waits up to six frames for the face lists still on their way.
- **No template tiles beside the canvas** (owner decision, 2026-12-05). The side Templates
  panel and its live template tiles, with their idle font batches, are gone: templates are
  browsed in the template library over the editor (design.md, Template library in the
  editor), which loads only when it is opened.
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
after another while the next fits in the idle period, at least one, and the last draws all`,
`a slice after the idle timeout, or without idle callbacks, draws for at most 8 ms`;
(`mount-fonts.test.ts`) `the canvas waits for every page's fonts, at most a second`;
(`packages/fonts`, `tests/package.test.ts`) `families asked for together are declared in one
stylesheet, their face lists arriving frames apart`; (`layout/resolve.test.ts`) `a text deep in
hugging groups is measured once per width`; (`utils/geometry.test.ts`) `a thumbnail leaves out the sections below its first
screen`, `keeps a turned element whose corner reaches into the screen, and the page when all
show`; (`e2e/web/editor-performance.spec.ts`, Chromium, budgets several times a quiet
machine's) `a heavy animated website opens, selects, drags, types and animates within
budget`, `a heavy website opens to a quiet editor: one canvas layout in its own fonts, no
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
scroll is stored with a document or a session, so a reload always comes up fitted, with its
kind's fit (Status bar zoom group, The fit a document comes up with).

**One view for the whole deck** (owner decision, 2026-11-13, like PowerPoint). In Slides the
zoom belongs to the deck, not the slide: another slide (the rail, Page Up/Down, Slide
Master view's layouts) keeps it. A canvas still fitted (nobody zoomed, scrolled or panned
since the fit) fits the next slide the same way, so Fit stays Fit. Otherwise the zoom stays
and the slide is centred, or, along an axis where it is larger than the canvas at that zoom,
shown from its top or left edge less the fit margin. No pan is remembered per slide. Another
document, a template taking the deck over or Resize fits again. Design, Website & App still
fit each page they show (their pages differ in size).

**Acceptance** (`e2e/web/canvas-keeps-scroll.spec.ts`, Chromium): `Website: edits after
scrolling down leave the canvas where it is`, `Design: edits after zooming in and scrolling
down leave the canvas where it is`, `Slides: edits after zooming in and scrolling down leave
the canvas where it is`; (`store/editorStore.test.ts`) `the canvas is fitted until a zoom or
pan moves it`, `a fit asked before the canvas has a size waits for it`, `fit width & height
shows a long page whole, a slide and a design alike`, `another slide keeps the deck zoom: a fit
stays a fit, else centred or from the top left`; (`e2e/web/slides-view.spec.ts`, Chromium)
`Slides: a reloaded deck is fitted and centred at 1400×900`, `Slides: a reloaded deck is
fitted and centred at 1000×700` (a slowed CPU, the deck restored as the open tab and behind
Home), `Slides: another slide keeps the deck zoom, and a fit stays a fit`;
(`e2e/web/slides-text.spec.ts`) `WordArt`;
(`e2e/web/slides-master.spec.ts`) `slide master view edits a layout and the slides follow`.

### Status bar zoom group (Design, Website & App, Slides)

The group (all but Present) is the shared `@gladoffice/ui/svelte/ZoomGroup.svelte`, used by
the PDF editor too (PDF status bar zoom group): the zoom, its limits, the labels, the
tooltip attributes, the styling classes and the actions come in as props; Present comes in
as a snippet. The slider's mapping is `packages/ui/src/zoom-slider.ts`.

Owner request, 2026-11-09 (the keyboard button and the order of the first two, 2026-11-20 and
2026-11-27): the bottom right of the status bar reads, left to right, **Keyboard shortcuts**,
**Present**, **Zoom out**, **the zoom slider**, **Zoom in**, **the zoom percentage**,
**Reset zoom to 100 %**, **Fit width** and **Fit page** ("Fit width & height"), like PowerPoint's.

- **Present** (Play icon, icon only) does what the top bar's Present does (`ui.presenting`),
  with the same tooltip "Present full screen (Ctrl+Alt+P)" and name "Present".
- **Keyboard shortcuts** (owner request, 2026-11-20) comes first in the group and Present
  right after it (owner request, 2026-11-27: Present was before the button), so Present is the
  last control before Zoom out: the shared button and list (editors.md, Keyboard shortcuts
  button); like Present it is hidden on a phone, where its key `?` opens the list. Test
  (`StatusBar.test.ts`): `Present follows the shortcuts button and is the last control before Zoom out`.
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
  as Ctrl/⌘+0 in the Shortcuts dialog) puts the page's width and
  height inside the visible canvas, a long web page too (zoom no lower than 5 %). The axis
  that limits the fit (the height in a canvas wider than the page's shape, the width in a
  taller one) keeps a third of the fit margin (19 px instead of 56, owner decision
  2026-11-13), so the page is larger but its edge and the selection handles never touch the
  canvas edge; the other axis keeps the full margin, and of the two ways round the larger
  page wins. Every whole-page fit does this, the one a page comes up with too.
- **The fit a document comes up with** (owner request, 2026-12-05) is one per kind, in one
  table (`OPENING_FIT` in `components/actions.ts`): Design, Slides and Video come up with
  **Fit width & height** (a long design page too: there is no long-page width fit any
  more), Website & App with **Fit viewport**.
  - **When.** One rule, derived from what the canvas shows, never from what caused it
    (coordinator decision, 2026-12-05): the canvas (`comeUp` in
    `components/actions.ts`) keeps the key of its last fit, made of `editor.opened`, the
    page shown and the document's page size (width × height), and runs the kind's fit
    whenever that key changes. `editor.opened` counts the whole documents that came in: a
    new file, an opened file, a template taking the whole design over in the Templates
    panel (with or without keeping the content, a website replaced by an app template
    too), and the agent's `apply_template`, `write_design` and `write_content`. Undo and redo
    never count; they fit only when they change the page size or the page shown. So any
    size change fits, whatever made it: Resize, the new-design size chooser, the agent's
    `resizeDocument`, an AI run undone as one step, a restored review snapshot, Slide
    Master view closing, and their undo and redo. Resize confirmed at the same size
    changes nothing and does not fit, and so does a template that leaves the document as it
    was. Undoing a template applied to a deck at the same size keeps the zoom (intended:
    another slide of the same size); on a design, a website or an app the template's pages
    have fresh ids, so its undo shows another page and fits. Another page of a design, a
    website or an app comes up with the kind's fit (at a preview width too, where Fit
    viewport fits the preview's screen); another slide of a deck at the same size keeps
    the deck's view (a fit, or the zoom). The preview width is not in the key: a width
    switch button keeps the zoom (website-app.md, Width preview). A hugging website page's
    own height is not in it either, so no edit moves the view. A canvas mounted again with
    the same key (Slide Sorter or Outline back to Normal) keeps the view the user left.
  - **Preview.** A whole document that comes in drops the preview size before its fit, so
    it never fits the old document's screen. A canvas still fitted, at a preview width too,
    fits again in the same way as it resizes; a zoom by hand stays.
  - **Stored zoom.** None: no setting or saved view overrides the fit a document comes up
    with, and a zoom the user chose lasts until one of the moments above.
  - Acceptance (`components/actions.test.ts`): `each kind comes up with its own fit: design,
slides and video fit width & height, website and app fit viewport`;
    (`components/opening-fit.test.ts`, a 1200 × 700 canvas) `a new <kind> comes up with
<fit>`, `an opened <kind> comes up with <fit>`, `a <kind> that takes a template again comes
up with <fit>` for each of Design, Slides, Video, Website and App, `a website that takes an
app template comes up with the app's screen, not the old preview's`, `another page at a
preview width comes up with fit viewport at that width`, `a canvas fitted at a preview width
fits again as it resizes; a zoom by hand stays`, `back from Slide Sorter the deck keeps the
zoom the user chose`, `Resize comes up with the kind's fit at the new size` (its undo and
    redo too), `Resize at the same size changes nothing: undoing the edit before it keeps
the zoom`, `a template that leaves the document as it was keeps the zoom`, `undoing a
template applied at the same size keeps the zoom` (a deck), `a size change
without a history step of its own fits (a section collapsed after Resize, then undo)`,
    `write_design comes up with the
fit, at a preview width too`, `write_content comes up with the fit`, `resizeDocument comes
up with the fit of the new size, and so does undoing the run it was merged into`, `restoring
a review snapshot of another size comes up with its fit`, `the size chooser's undo and redo
come up with the fit`; (`agent/surface-templates.test.ts`) `apply_template takes the whole
document in, so it comes up with its kind's fit`.
  - **The wheel at a fit** turns the page only while the page as drawn is wholly in the
    canvas: its top (the pan) and its bottom (the pan plus its drawn height) inside the
    canvas. At a preview width the drawn height is the laid-out one (a laid-out height of 0
    is 0), not the stored desktop height. Acceptance (`components/canvas/habits.test.ts`):
    `at a preview width the wheel measures the laid-out page: a phone page longer than its
screen scrolls`, `a phone page laid out to no height turns the page, not the desktop
height`, `a fitted phone page whose bottom is below a 400 × 900 canvas scrolls`.
- Both fits measure the visible canvas, so they hold with the slide rail collapsed, in
  Slide Master view and at a Website & App preview width (where they fit the preview's
  width and its laid-out page, not the stored design's). Fit width & height always fits the
  whole long page, at the design width and at any preview width alike, whatever the
  viewport frame's height (owner request, 2026-11-24). Ctrl/⌘+= and Ctrl/⌘+− keep working.
- **Fit viewport** (Website & App only, owner request 2026-11-24): between Fit width and Fit
  width & height, lucide's `fullscreen` icon (a screen inside four corner marks; tooltip and
  name "Fit viewport", with its shortcut). It fits the width switch's screen, the preview's
  width × its viewport height (the design height when no frame is set), in the visible
  canvas, as a whole-page fit fits a page, with the frame's top at the page's top. Shortcut
  Ctrl+Alt+2 (⌘⌥2), by key code (`Digit2`), the next of the Alt zoom digits; no artboard key
  uses it. It is in the Shortcuts dialog's View group of a website or an app only, and
  command search runs it as `zoom.fit-viewport`.
- Composition and AltGr brackets leave the selection alone (`Typing preserves canvas layers`).
- Fit and actual size also accept AZERTY and keypad digits (`Canvas zoom follows digit positions`).
- **Shortcuts** (owner decision, 2026-11-09): Fit width & height Ctrl+0 (⌘0), Fit width
  Ctrl+Alt+0 (⌘⌥0), Reset zoom to 100% Ctrl+Alt+1 (⌘⌥1). The Alt ones match the key code
  (`Digit0`, `Digit1`), as Alt+digit types a character on some layouts; none acts while
  typing in a field or editing text. All three are in the Shortcuts dialog's View group,
  and the buttons' tooltips end with them in this system's key
  names: "Fit width (Ctrl+Alt+0)", "Fit width & height (⌘0)". A still-fitted canvas keeps
  its kind of fit (width, viewport or page) when it resizes.
- Every control is a button (or the slider) with a pointer cursor, a focus ring, a name and
  a tooltip. On a phone width (below `sm`) Present and the slider are hidden; Zoom out,
  the percentage, Zoom in and the fits stay.

**Acceptance** (`components/panels/StatusBar.test.ts`): `the status bar zoom group reads
keyboard shortcuts, Present, zoom out, slider, zoom in, percentage, fit width, fit page`, `the fit tooltips show
their shortcuts`, `Present in the status
bar starts the show like the top bar`, `the zoom slider puts 100 % at its centre and snaps to
it`, `the zoom slider steps with the arrow keys and goes to the ends with Home and End`, `the
zoom percentage is edited in place and clamped`, `Escape restores the zoom percentage`,
`a website's status bar offers Fit viewport between Fit width and Fit width & height`;
(`packages/ui/tests/zoom-slider.test.ts`) `the slider maps min..100 % to the left half and 100 %..max to
the right half`; (`store/editorStore.test.ts`) `fit width fills the canvas width from the
top of the page`, `fit page keeps the whole page in view`, `fit width & height keeps a third of the margin
along the limiting axis`; (`components/actions.test.ts`)
`the fits use the preview width at a preview width`, `fit width & height fits the whole
laid-out page, never the viewport frame`, `fit viewport fits the preview's width and
viewport height`; (`components/shortcuts.test.ts`)
`Ctrl+0 fits width and height`, `Ctrl+Alt+0 fits the width, matched by key code`,
`Ctrl+Alt+1 resets the zoom to 100 %, matched by key code`, `Ctrl+Alt+2 fits the viewport of a
website, matched by key code`; E2E
(`e2e/web/status-zoom.spec.ts`, Chromium): `Design: the status bar fits width and page and
the slider zooms`, `Slides: the fits work with the rail collapsed and in Slide Master view`,
`Website: the fits use the preview width`.

### Canvas scrollbars (Design, Website & App, Slides, Video)

Owner request, 2026-11-24: while the page (a slide, a video's frame, a website's preview
width) is not wholly in view, a horizontal and a vertical scrollbar over the canvas show
where the view is and pan it; the scrollable area is the page with the fit margin around it
(56 px, where the wheel stops a long page; 24 px for a video's frame). They are the shared
`CanvasScrollbars` (`../editors.md`, Canvas scrollbars), drawn by the canvas's overlays
(`components/canvas/CanvasOverlays.svelte`), and a drag on them is a pan like any other: a
fitted canvas no longer counts as fitted (The canvas stays where it is).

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

### Copied elements and the clipboard (Design, Website & App, Slides, Whiteboard)

Copied elements and slides stay in the app (`store/shared-copy.ts`, over `sharedCopy` of
`@gladoffice/platform/shared-copy`): in the frame's memory,
sent to the app's other frames and tabs over a same-origin `BroadcastChannel`, given by the
frame that made it to a frame that opens later, and, under a million characters, kept in the
tab's `sessionStorage`, so a cut survives closing the document it came from. The system clipboard
gets the copy's id (`application/x-gladoffice-elements`) and the plain text of the elements, or of
those on the slides, never their data: no page or program can bring elements in through the clipboard.

A paste, on the canvas or in the slide rail, takes the copied elements or slides only when the
clipboard carries that copy's id, or no more than its text where a browser drops the id; anything
newer pastes as itself, and an unknown id pastes the text beside it. Copy with nothing selected changes nothing. Paste in the
right-click menu reads the system clipboard and goes the same way. Where the browser refuses
the read, it pastes nothing and says which keys paste ("Press Ctrl+V to paste"): until
2026-12-24 it pasted the editor's own copy, however old. The desktop app allows
the read for the click on Paste (desktop-electron.md, Permissions). The mobile apps refuse every
read; where an app refuses, it still pastes the editor's own copy, and names the keys without one. The menu of a
slide thumbnail pastes slides copied last in GladOffice also where the browser refuses the read.

**Acceptance** (`components/canvas/clipboard.test.ts`): `text copied in another program after
an element pastes as that text`, `a copied element pastes as the element, also when only its
text reached the clipboard`, `Ctrl+C with nothing selected leaves the clipboard and the last
copy alone`, `a mark that names no copy of ours pastes the text beside it, never an older
copy`, `Paste in the menu reads the system clipboard, and in an app that may not,
takes our own copy`, `Paste in the menu names the keys where the clipboard may not be read,
and pastes no older copy`; (`store/shared-copy.test.ts`): `elements paste into a tab opened after the copy, and still once the first is closed`,
`a copy too large for the session store reaches a tab opened later from the open one`,
`slides copied before the other deck is opened paste there`, `the parts of the objects on a
copied slide reach the other deck, but not a paste before them`; E2E
(`e2e/web/slides-paste.spec.ts`): `words copied elsewhere after a box paste as words`,
`Paste in the menu names the keys where the browser refuses the clipboard, and pastes no older box`.

### Canvas clipboard keys in Safari (Design, Website & App, Slides, Whiteboard)

Found by the WebKit E2E run of 2026-12-20: WebKit fires `paste`, `copy` and `cut` for
Ctrl/⌘+V, C and X only when the focus is in an editable element, so with the focus on the
canvas (a non-editable `role="application"` div), a toolbar button or the page, outside
text and pictures did not paste and the editor's own copied elements did not mark the system
clipboard (Chromium and Firefox fire the events on any focus). The artboard keeps one hidden
text area as the clipboard target (`@gladoffice/ui/clipboard-target`, the usual canvas-editor
answer): on a Ctrl/⌘+V, C or X keydown (no Alt or Shift; Ctrl/⌘+Shift+V stays the style
paste) that no handler took (the slide rail lets them through), with the focus
on no editable element and in no modal dialog (other than one that holds the canvas, as the
Edit image modal holds the image editor), the focus moves to it, the browser's own event
fires there, and the focus goes back to where it was right after that event (or on the next
keyup, when no event came). C and X move it only when no text is selected, so a selected
label still copies as text. The target holds a caret, never a selected range, and Safari
enables Copy and Cut there only when `beforecopy`/`beforecut` is cancelled, so the target
cancels them; its text is 16px, so iOS Safari does not zoom to it. In every browser, not
only WebKit, so one path is tested everywhere. The target counts as no editable element
(`isEditableTarget`), so the canvas reads its events as aimed at the canvas, never as
typing.

**Acceptance**: unit (`packages/ui/tests/clipboard-target.test.ts`): `Ctrl+V on a
non-editable focus moves the focus to the target until its paste`, `a key on an editable
or in a modal dialog keeps the focus`, `a modal dialog that holds the canvas moves the
focus to its target`, `the target enables Copy and Cut without a selected range, as Safari
asks`, `a clipboard key another handler took keeps the focus`, `copy with selected text
keeps the focus`, `the focus comes back on keyup when no event came`;
(`editable-target.test.ts`): `the clipboard target is not a place to type`; E2E
(`e2e/web/no-third-party-hostile.spec.ts`, all browsers): `pasting hostile HTML into Slides
asks no other site for anything`, the same for Design; (`middle-paste.spec.ts`) `Design:
Ctrl+V after a middle-button pan still pastes text`, now with the real clipboard in WebKit
too; (`slides-paste.spec.ts`) `a box copied with Ctrl+C pastes over an older table on the
clipboard`.

### PowerPoint and Canva habits on the canvas (Design, Website & App, Slides, Video)

Owner rule, 2026-11-27: the design-based editors (the shared artboard) keep one UX; a habit
goes to all of them unless the feature exists only in decks (then Slides only). From the
PowerPoint habits audit of 2026-11-27. One implementation in `packages/artboard`.

- **New page (Ctrl/⌘+M):** with the canvas or the pages rail focused (not while text is
  typed), a new page after the current one, as the rail's New button makes it (a deck's
  slide takes the next layout, a video's scene keeps the 30-minute limit:
  `newPageAfter` in `components/actions.ts`). Enter on a focused page thumbnail adds a page
  after that one (Space still opens it). Acceptance (`shortcuts-keys.test.ts`):
  `Ctrl+M adds a page after the current one, a deck's with the next layout`,
  (`canvas/habits.test.ts`): `Enter on a focused thumbnail adds a page after it`.
- **Pages from the canvas:** with the canvas focused, Page Down and Page Up go to the next
  and previous page. The mouse wheel does the same, one page per notch and one per
  trackpad swipe (`@gladoffice/ui`'s `createWheelPager`, loaded with the first such
  wheel: it sits in the colour chunk Docs and Sheets open with, out of the artboard
  editor's opening and its CSS budget, quality.md), only while the zoom is a fit
  that nothing has zoomed or scrolled since and the whole page is in view; zoomed in, or on
  a page taller than the window, the wheel scrolls as before. Acceptance
  (`shortcuts-keys.test.ts`): `Page Down and Page Up on the canvas go to the next and
previous page`; (`canvas/habits.test.ts`): `the wheel turns the page at a fit and
scrolls when zoomed in`.
- **List levels with Tab:** while a text is edited, Tab and Shift+Tab demote and promote
  the list level (as Alt+Shift+→ and ←) when the caret is at the start of a list
  paragraph or the selection spans whole paragraphs of a list; anywhere else Tab does what
  it did (a table moves to the next cell). Acceptance (`text/runs.test.ts`): `Tab changes
the list level at a list paragraph's start or over whole paragraphs only`;
  (`canvas/habits.test.ts`): `Tab and Shift+Tab demote and promote a bullet while it is
edited`.
- **Corner resizing:** a corner drag resizes a shape (and a table, chart, embed or form
  control) freely and Shift keeps its proportions; pictures, videos, text boxes and groups
  keep their proportions and Shift frees them. Ctrl/⌘ held resizes about the centre,
  for every kind, with or without Shift. Edges keep their behaviour (Shift keeps the
  proportions about the middle of the edge). Acceptance (`utils/geometry.test.ts`): `a
resize about the centre keeps the centre, also turned`; (`canvas/habits.test.ts`): `a
corner drag frees a shape and keeps a picture's proportions; Shift swaps them; Ctrl
resizes about the centre`.
- **Rotating:** Shift held snaps the turn to 15° steps; without it the turn still settles
  on a 15° stop within 3°. Acceptance (`canvas/canvas-gestures.test.ts`): `turns the element,
snapping to 15° stops within 3°, in one undo step`, `turns in 15° steps with Shift held`.
- **Font size from the keyboard:** while a text is edited, or with only text boxes
  selected, Ctrl/⌘+] and Ctrl/⌘+[ make the type 1 pt larger or smaller (2 px in a deck,
  1 px elsewhere; PowerPoint's Increase Font Size by 1 point), where Ctrl/⌘+Shift+> and <
  step through the size list; with anything else selected they keep the layer order.
  Acceptance (`shortcuts-keys.test.ts`): `Ctrl+] and Ctrl+[ change a selected text box's
size by 1 pt and keep the layer order for other elements`; (`canvas/habits.test.ts`):
  `Ctrl+] grows the edited text by 1 pt`.
- **Spelling:** the in-place text editor has the browser's spell check on, with the
  document's language as its `lang` (a website's language setting, else the language of
  the document's text as the HTML export detects it, else the app's). Acceptance
  (`canvas/habits.test.ts`): `the text editor checks spelling in the document's
language`.
- **A new text's colour:** a text added from the Text panel, with `T` or as a calculated
  result is near-black. Where that does not read (4.5 : 1) on the plain fill behind it, it takes
  the first of the document's scheme colours text, ground, surface and primary that does, else
  white (`components/panels/panels.test.ts`: `a new text takes a colour that reads on a dark
page`).
- **Typing in a shape:** a shape has no text of its own (no data-model change). Enter, F2
  or a double-click on a shape gives it a centred text box grouped with it, the same
  structure the PowerPoint import makes for a shape with text (the shape, then a text box
  of the shape's size, centred in the middle, wrapping, in a contrasting colour), and puts
  the caret in it; the group takes the shape's place, box and turn. Text left empty takes
  the group off again, with no undo step. Enter, F2 or a double-click on such a group (or
  on the shape in it) edits its text. Acceptance (`utils/shape-text.test.ts`): `a shape
gets a centred text box grouped with it, in its place`, `a shape-and-text group is found
from the group or the shape`; (`canvas/habits.test.ts`): `Enter on a shape starts typing
in a centred text grouped with it; left empty it leaves the shape as it was`, `a
double-click on a shape with text edits its text`.
- **Letter keys:** T, R, C and L (insert text, rectangle, circle, line) and typing into a
  selected text box act only while the canvas (or the page body) has the focus: never in
  a text field, the notes, the outline view or the pages rail. Acceptance
  (`shortcuts-keys.test.ts`): `letter keys insert only from the canvas, never from the
outline view or the notes`.
- **Snapping** (owner decision, 2026-11-27): now that Ctrl copies, View › Snapping turns
  snapping off and on. The artboard's view items (ruler, gridlines, guides) sit on the page
  background's right-click menu, so Snapping sits there too, its state as the item's second
  line (On or Off), and command search finds it. On by default and kept per user
  (`gladoffice.artboard.snapping` in local storage). Off, a dragged selection lands where it is dropped:
  no snapping to the page, siblings or guides, and no snap lines (resizing does not snap
  either way). Acceptance (`canvas/canvas-gestures.test.ts`): `with View › Snapping off a
drag lands where it is dropped, and the choice is kept`; E2E
  (`e2e/web/design-ux-habits.spec.ts`): `Snapping off in the View items lets a drag land off
the snap line`.
- **Kept on purpose:** the arrow keys nudge 1 px and Shift+arrow 10 px (the Figma and Canva
  convention), not PowerPoint's grid step.
- E2E (`e2e/web/design-ux-habits.spec.ts`, Chromium, each for Slides and Design): `a
click anywhere in the show goes forward`, `Ctrl+M and Enter on a thumbnail add a page
after`, `Tab and Shift+Tab change a list level`, `Shift before the press drags along one
axis`, `Ctrl-drag and Alt-drag copy`, `corner resizing follows the kind, Shift and Ctrl`,
  `Page Down and the wheel at a fit turn the page`, `Enter on a new shape types centred text
in it`.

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

### Check design (Slides, Design)

- **Open.** File › Check design (`file.checkDesign`) opens a side panel with no tab of its own.
  Not in Slide Master view. It needs no AI and sends nothing.
- **What it lists.** The design critic's errors and warnings (agent-editors.md, Design critic),
  slide by slide or page by page: the finding in the interface's language
  (`panels/check-titles.ts`) and the element's name. Infos, the checks for websites and the `style`
  check are left out. With nothing to list it says "No problems found".
- **A press on a finding** shows its page and selects its elements, by their group when they are
  in one.
- **Fix** is there only for a finding with `ops` (agent-editors.md, Fix ops). It runs them as one
  undo step.
- **It follows the document.** 300 ms after an edit it checks the changed pages again. The
  others keep their result, unless the page size changed.

- Acceptance (`packages/artboard/src/components/panels/CheckPanel.test.ts`): `Check design lists
the findings and a press selects the element`, `Fix is one undo step and the finding goes`,
  `an edit checks only its page again`, `another page size checks every page again`; E2E (`check-design.spec.ts`): `Check design finds a text
off the slide, shows it and fixes it in one undo step`.

### Annotate for AI (Design, Website & App, Slides)

Marks for an AI drawn over the page ([ai.md](../ai.md#annotate-for-ai-design-website--app-slides)
has the rules and the payload).

- **Entry** (owner design, 2026-12-05): the Annotate tool button in the agent dock's composer
  (shell.md, Agent dock, Composer tool buttons), shown while this editor's tab is active and
  offers annotate mode. With only an outside AI connected (no in-app provider, so no
  assistant), "Annotate for AI" in the top bar instead (a pen-on-page icon; the label shows
  from `lg` up). Neither shows in Slide Master view. Either toggles annotate mode; Esc, the
  bar's Done or the button again leave it. Leaving keeps unsent marks for the next time
  (hidden meanwhile); sent marks stay visible, faded.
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
Esc`, `the top bar offers Annotate for AI only to an outside AI without an in-app provider`, `the annotate bar sits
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
  width is left out, like `fontVariation`: the text keeps its family and weight and only
  its width changes. The CLI and MCP name both losses, the app does not (pptx-mapping.md,
  Lossy on export). A PowerPoint import sets neither field.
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
- **Measuring** (Keeping content, `measure_text`, the design critic, the layout engine's
  and the validator's estimates): the width counts wherever text is measured before it is
  drawn, clamped to the family's hosted axis (`hostedWidth`; 100 without one).
  - The canvas 2D font shorthand has nine width keywords and no percentages: `cssFont` names
    the next wider one, so a text measured to fit does (80 % is measured at 87.5 %). Chromium
    and Firefox then measure exactly as they draw; Safari ignores the keyword on a canvas and
    measures the normal width (checked 2026-12-31: a known limit).
  - The CLI measures with the font files, their width axis set to that step.
  - Without a canvas or a font file the average advance of a letter is multiplied by the
    percentage; Chinese, Japanese, Korean and Arabic, which fall back to families without the
    axis, are not. The families' own letters differ (75 % draws 0.55 to 0.9 of the normal
    width), so this stays an estimate.
- **Templates:** the validator accepts `fontStretch` (50–200) only in a family hosted with
  a width axis, within its range, and `fontVariation` only with axes the family hosts,
  within their ranges; template runs may set `fontStretch` besides a family and weight.
  A saved design gets warnings instead of errors.
- **Motion:** `axis-morph` and `axis-lens` (motion/build-foundation.md, 9.3) will animate these fields;
  the model and the rendering are ready for them.
- **Acceptance:**
  - `font width and axes reach the text CSS of the box and its runs`
  - `a file's font width and axes are kept when valid and dropped otherwise`
  - `runs keep font width canonical`
  - `svg export writes font-stretch and variation settings`
  - `html export declares italic and width faces`
  - `pptx export names a hosted width sibling or leaves the width out`
  - `the canvas font names the next wider step of a width the family has`
  - `kept content is estimated at its font width`
  - `every text estimate knows the font width`
  - `the overflow estimate knows the font width`
  - `the CLI measures text with the GladOffice fonts' own advances`
  - `the validator checks font width and axes against the hosted axes`
  - `the AI sets font width and variable axes within the file ranges`
  - `the weight and width popover styles the box and has no width without an axis` (E2E)
  - `a wide Archivo headline exports to PDF in the wide face` (E2E)
