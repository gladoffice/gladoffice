<!-- SPDX-License-Identifier: Apache-2.0 -->

# SmartArt diagrams (Beta)

A SmartArt diagram is a node outline and a layout; our own layout engine turns them into
shapes, connectors and text boxes. Editing a node (add, remove, promote, demote, move, change
layout) changes the outline and lays the diagram out again, as PowerPoint's text pane does.
Slides, Design and Docs insert and edit diagrams; `.pptx` and `.docx` hold them as Office's
own SmartArt. Mind maps and flowcharts are three more layouts of the same diagram:
[diagrams.md](diagrams.md) says what they add.

## Layers

- **Core:** `@gladoffice/diagram-core` (packages/diagram-core), an environment-free core
  package (architecture.md, Environment-free core packages). It holds the model, the ten
  layouts and the operations, and knows nothing about artboard elements or OOXML, so the
  artboard, Docs and the pptx and docx readers and writers share it. A package rather
  than a folder of `artboard`: the engines (`pptx-engine`, `docx-engine`) and `docs-core`
  may not import the artboard.
- **Element:** in `@gladoffice/artboard` a diagram is a `GroupElement` with
  `diagram: Diagram` and `diagramParts` (child id → node id, '' for a connector: which child draws which node,
  so z-order inside the group does not matter; a copy maps its own children). Its
  children are drawn from the diagram (src/smartart/element.ts): per drawn node a shape,
  a text box and a picture (a node drawn as text only has the text box), then the
  connectors. The group draws, moves, resizes, exports and round-trips like any group;
  nothing else in the editor needs to know about diagrams. A group with auto layout is
  never a diagram: turning auto layout on drops `diagram` and `diagramParts` (the flow
  lays the children out, as for a hive), and the reader drops them from such a group too.
- **Agent, CLI and MCP:** the design ops `addSmartArt` and `editSmartArt`
  (src/agent/action-ops.ts) call the same core and element code as the editor; the CLI and
  MCP reach them through the design catalogue, as every design op.

## Model

```ts
type DiagramLayout =
  | 'basic-list'
  | 'vertical-bullet-list'
  | 'basic-process'
  | 'chevron-process'
  | 'basic-cycle'
  | 'org-chart'
  | 'basic-pyramid'
  | 'basic-matrix'
  | 'basic-venn'
  | 'radial'
interface DiagramNode {
  id: string
  text: string
  level: number
  picture?: string
}
interface Diagram {
  layout: DiagramLayout
  nodes: DiagramNode[]
  rtl?: boolean
}
```

- `nodes` is the outline in reading order, like PowerPoint's text pane; `level` 0 is a
  top-level node. The tree follows from it: a node's parent is the nearest earlier node one
  level up. A flat outline makes promote, demote and move one splice each.
- Invariants (`normalizeDiagram` restores them; the `.glad` reader calls it): at least one
  node; the first node is at level 0; a node is at most one level deeper than the node
  before it; ids are unique non-empty strings; text is a string (may be empty).
- `picture`: an optional picture source (a data URL or a document asset URL). A node with
  a picture gets a picture box beside its text.
- `rtl`: the diagram runs from the right (`true`) or from the left (`false`) whatever its text
  says. Absent, the first letter with a direction in the outline says it (`isRightToLeft`). It is
  set for a right-to-left table made into a diagram and for a file whose direction is not its
  text's; ops keep it, and a translation drops it, so that the new text says it.

## Layouts

Every layout fits the diagram's box (width × height, top left at 0, 0): every shape, text
box and connector lies inside it. Shapes of one layout and level have the same size. Text
boxes lie inside their node's shape. Rounding to whole pixels happens in the element, not
in the core.

| id                     | PowerPoint name       | top-level nodes                                                                                     | deeper nodes                                                                                                |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `basic-list`           | Basic Block List      | rounded rectangles in a grid, columns chosen so blocks are near 3:2, rows top to bottom             | text lines inside their top-level block, under its title                                                    |
| `vertical-bullet-list` | Vertical Bullet List  | full-width rounded bars stacked top to bottom                                                       | text lines under their bar, indented by level, no shape                                                     |
| `basic-process`        | Basic Process         | rectangles in one row, left to right, a right arrow between each two                                | text lines inside their box                                                                                 |
| `chevron-process`      | Basic Chevron Process | chevrons in one row (the first a pentagon arrow), each overlapping the next by a fifth              | text lines under their chevron                                                                              |
| `basic-cycle`          | Basic Cycle           | circles evenly on a circle, the first at the top, clockwise, an arrow between each two              | text lines inside their circle                                                                              |
| `org-chart`            | Organization Chart    | each top-level node a tree: one row per level, each subtree as wide as its leaves; elbow connectors | own boxes in the tree                                                                                       |
| `basic-pyramid`        | Basic Pyramid         | bands of one triangle, top to bottom, the first the apex                                            | text lines inside their band                                                                                |
| `basic-matrix`         | Basic Matrix          | the first four in a 2×2 grid (reading order), one accent each                                       | text lines inside their quadrant                                                                            |
| `basic-venn`           | Basic Venn            | equal half-transparent circles on a ring, overlapping, dark text in each circle's outer part        | text lines under their title                                                                                |
| `radial`               | Basic Radial          | the first is the centre circle; the rest are not drawn                                              | the centre's children on a ring round it, a spoke to each; their own children as text lines in their circle |

- **Right to left** (`rtl`, Model) every layout is its own mirror image, as PowerPoint's Right to
  Left button makes it: the first node on the right, lists hanging from the right, a cycle
  counterclockwise, chevrons and arrows turned half round so that they point the reading way.
  Text is never mirrored: its boxes stay upright, and each paragraph has the direction of its own
  letters, one without letters that of its text (`rtlParagraphs`, `@gladoffice/platform/text-direction`,
  for the page, Word and PowerPoint alike).
- PowerPoint layout ids (`LAYOUT_IDS`, `@gladoffice/diagram-core/ooxml`; the uniqueId
  is `urn:microsoft.com/office/officeart/2005/8/layout/<id>`): `default`, `vList2`,
  `process1`, `chevron1`, `cycle2`, `orgChart1` (`hierarchy1` also imports as
  `org-chart`), `pyramid1`, `matrix3`, `venn1`, `radial1`. Microsoft publishes the names
  by gallery index only
  (learn.microsoft.com/en-us/archive/blogs/officedevdocs/smartart-graphic-index-numbers-in-word-2010),
  so the ids were checked against three independent name-to-URN tables that agree on all
  ten (checked 2026-12-10): paulstsmith.blogspot.com/2023/10/changing-layout-of-smartart-in.html,
  vbaplanet.com/appoffice.php, and the table checked against PowerPoint for Windows
  16.0.20326 in github.com/ykuwai/ppt-mcp/pull/307 (which notes that older tables swap
  `cycle1`, Text Cycle, and `cycle2`, Basic Cycle). `chevron2` is Vertical Chevron List;
  `matrix1` is Titled Matrix and `matrix2` Grid Matrix.
- Nodes a layout does not draw (the fifth top-level node of a matrix, a second top-level
  node of a radial) stay in the model, as in PowerPoint's text pane, and come back when
  the layout changes.
- Accent: one accent for every node, but per top-level node in `basic-matrix` and
  `basic-venn`. The element maps accent indexes to the Office theme's accents (document
  content, the same in both UI themes).
- Font size: one size for a level in a diagram, from the smallest top-level shape
  (between 10 and 40 px); deeper text 80 % of it.
- Connector kinds: `arrow` (a right-arrow shape, with a rotation in degrees) and `line`
  (a straight segment, from point to point; an elbow is three segments).

## Operations

`applyDiagramOp(diagram, op)` returns a new diagram (the input is never changed) and the
node id the op made or moved; `layoutDiagram(diagram, width, height)` returns the items.
An op that cannot apply throws `DiagramOpError` with a sentence saying why.

| op           | arguments                   | effect                                                                                                                              |
| ------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `add`        | `after?`, `text?`, `child?` | a node after `after`'s subtree at its level (default: after the last node, at level 0); `child: true` makes it `after`'s last child |
| `remove`     | `id`                        | the node and its subtree; refused for the only top-level node                                                                       |
| `promote`    | `id`                        | the node and its subtree one level up; refused at level 0                                                                           |
| `demote`     | `id`                        | the node and its subtree one level down, becoming the previous sibling's last child; refused without a previous sibling             |
| `moveUp`     | `id`                        | the node's subtree swaps with the previous sibling's subtree; refused for a first child                                             |
| `moveDown`   | `id`                        | the node's subtree swaps with the next sibling's subtree; refused for a last child                                                  |
| `setLayout`  | `layout`                    | the layout; the outline is unchanged                                                                                                |
| `setText`    | `id`, `text`                | the node's text                                                                                                                     |
| `setPicture` | `id`, `picture`             | the node's picture; `null` removes it                                                                                               |

## Element and editor

- **Insert › SmartArt** (Elements panel, Slides and the design editors): the ten layouts;
  each inserts a diagram of three top-level nodes "Text" (org chart: one with three
  children; radial: one centre with four children), 60 % of the page wide, centred.
- **Text:** the node text boxes are ordinary text boxes in the group: double-click and
  type. Before an op the element reads the texts back into the model (`syncDiagramText`),
  each through `diagramParts`; a node whose text box was deleted by hand keeps its stored
  text, the others keep what was typed.
- **Look:** an op keeps each node's children with their ids and their own look (text
  runs, font, colours, fill, outline); only their geometry and font size come from the
  layout. Changing the layout keeps the text runs and font and gives fills, text colour
  and alignment the new layout's defaults.
- **Direction:** a text that turns the diagram round, by an op, by typing (in the typing's own
  undo step) or by a translation, lays it out again; kept text boxes change sides with it. A
  file's own drawing keeps its direction until the first node op.
- **The user's own shapes** in the group (children `diagramParts` does not name) stay through
  an op, below or above the diagram as they were. A file's drawing names none: the first op
  replaces it whole.
- **Pictures:** a node picture is a picture of the document itself (a data URL, a blob or
  a same-origin path: the `.glad` reader's `safeImageSrc`); the reader drops any other,
  the node panel and `editSmartArt` refuse it, and the element never draws one.
- **Limits:** a diagram holds at most 500 nodes, 32 levels deep (`MAX_DIAGRAM_NODES`,
  `MAX_DIAGRAM_LEVEL`): the `.glad` reader cuts a longer outline, and add or demote past
  them is refused with a sentence. A longer outline in an Office file is not cut: its
  diagram is shown as its drawing only.
- **Node panel:** with a diagram group or one of its children selected, the context
  toolbar shows a SmartArt section: Add, Add below (child), Remove, Promote, Demote, Move
  up, Move down, Choose picture… (the shared picture file picker, `pickPicture`), Remove
  image (only when the node has a picture), and a layout picker (the shared dropdown,
  never a native select). The node acted on is the selected child's node, else the last
  node. Each button is one undo step and re-lays out the group in its current box; a
  picture that fails `safeImageSrc` changes nothing. The panel adds no new strings
  (`Choose picture…` and `Remove image` are existing keys).
- **Resize:** resizing the group scales its children like any group; the next op lays the
  diagram out in the new box.
- **Ungroup** turns the diagram into plain shapes (the `diagram` field goes with the
  group), PowerPoint's Convert to Shapes.

## Agent, CLI and MCP

- `addSmartArt { page, layout, labels?, levels?, x?, y?, width?, height?, index? }`:
  `labels` are the nodes' text in outline order, `levels` their levels (default 0 each, or
  the layout's sample outline when `labels` is absent or empty). More than 500 labels are
  refused by the op, not by its schema (API version 2 shipped without a bound). Returns the group id and
  `texts`, each node id with its text box id (`nodes`, all node ids, only when a node has no
  text box). `vertical-list`, the Alpha name, is read as
  `vertical-bullet-list`.
- `editSmartArt { id, action, node?, text?, child?, layout?, picture? }`: one core op on a
  diagram group (`action`: add, remove, promote, demote, moveUp, moveDown, setLayout,
  setText, setPicture); `node` is a node id from `addSmartArt` or `design read`;
  `picture` is a `data:image` URL that passes `safeImageSrc`, or `null` to remove it.
  Returns the nodes after the op, in the same way.
- `design read` shows a diagram group's layout and outline (`diagram`).

## SmartArt in opened files

A file's own SmartArt is never lost by opening and saving, whatever else is edited:

|                                                                              | Slides and Design (`.pptx`)                                                                                                                                                                                                                                                                | Docs (`.docx`)                                                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Shown                                                                        | a group of the shapes in the drawing part PowerPoint stored, over the data part's own background and outline (`dgm:bg`, `dgm:whole`; `a SmartArt's own background is drawn under its shapes, and its parts are saved as they were`); without one, laid out from its data (pptx-mapping.md) | the drawing part Word stored; without one, outlined frames with its texts (docs-word-fidelity.md, 1)              |
| Saved untouched, or only moved                                               | the same graphic frame and the same parts, byte for byte (a move changes the frame's place)                                                                                                                                                                                                | the same paragraph and the same parts, byte for byte                                                              |
| Text typed into the drawing                                                  | saved as its shapes, with the notice `smartart-shapes`                                                                                                                                                                                                                                     | not possible: the drawing is not editable                                                                         |
| Drawing changed otherwise (a colour, a size), or an edit undone after a save | written again as SmartArt: its outline, and its drawing as it is shown                                                                                                                                                                                                                     | not possible: the drawing is not editable                                                                         |
| Node op                                                                      | possible when its outline was read: laid out by us, saved as new SmartArt                                                                                                                                                                                                                  | the same                                                                                                          |
| Copied                                                                       | in the document: a group with the same outline, saved as SmartArt                                                                                                                                                                                                                          | in the document: a copy keeps it, edited or not (docs-native-clipboard.md); an edited copy saves parts of its own |

**The outline is read** when its layout is one of ours (`default`, `vList2`, `process1`,
`chevron1`, `cycle2`, `orgChart1` and `hierarchy1`, `pyramid1`, `matrix3`, `venn1`,
`radial1`) and it holds all the diagram says (`diagramFromData` in
`@gladoffice/diagram-core/ooxml`): points of type node, or asst, in `parOf` order by
`srcOrd`; paragraphs, line breaks and fields as text; a node's picture from its point's
`a:blipFill` or that of a `pres` point whose `presAssocID` names it, resolved through the
data part's own rels. An outline past the limits, or with a picture that cannot be read or
written again, is not read, so an edit can never drop what it does not show. Every other
layout is shown and kept, never offered for node edits.

**The first node op redraws the diagram.** It is laid out again by our layout in its own box
and default colours: the file's own quick style, colours, fonts, per-node formatting and
assistants go. It is one undo step, and nothing changes before it.

## PowerPoint files

- **Export:** a diagram group writes a real SmartArt graphic frame (pptx-artboard
  `export-smartart.ts` around the parts shared with Word, `@gladoffice/diagram-core/ooxml`):
  `dgm:dataModel` (dataN.xml) with a `doc` point, one node point per node (its lines as
  paragraphs; a node picture as the point's `a:blipFill`, through the data part's own rels)
  and a `parOf` connection to its parent (the doc point for top-level nodes) with `srcOrd`
  in outline order, each with its `parTrans` and `sibTrans` points; a layout part naming
  the built-in layout by its uniqueId, the `simple1` quick style and `accent1_2` colours,
  each a definition with its uniqueId only (Office's own definitions are not ours to ship);
  and the drawing cache (drawingN.xml): our own layout's shapes as written for the slide,
  moved into the frame's coordinates, a picture as a shape filled with it (the drawing part
  holds shapes only), with the media and outside links they use in the drawing part's own
  rels. The drawing is what PowerPoint shows until it lays the diagram out again; whether it
  then takes its built-in definition by uniqueId is checked by hand in PowerPoint.
- Text typed into a node's text box is in the outline written to the file.
- **Direction:** a diagram that runs from the right has the presentation point of its layout's root
  node, with the layout variables Office writes there and `<dgm:dir val="rev"/>` among them
  (ECMA-376 Part 1, `presLayoutVars`), and the `presOf` connection from the doc point
  to it; its paragraphs with right-to-left text have `rtl="1"`. One that runs from the left is
  written without that point. Read, the same variable says the direction, in Word files too: an
  Arabic diagram without it runs from the left, as Office shows it. A `.pptx` diagram laid out from
  its data for want of a drawing is mirrored by it (pptx-engine `glad/mirror-shapes.ts`); a picture
  in it only changes its place. The root names and
  variables of `default`, `process1`, `process2` and `orgChart1` are those of real files; the
  others are from Office's definitions as known and need a check by hand in PowerPoint.
- **One rule on a save:** a diagram the save does not keep byte for byte is written from its
  outline as a new frame with five new parts, numbered past every diagram part of the file; a
  frame that goes takes its parts along, the drawing part its data part names included, unless
  another frame uses them (pptx-engine `resource-cleanup.ts`).
- **Saved as shapes instead**, with the export note `smartart-shapes` (`exportLosses` lists the
  slides in `smartArtAsShapes`, the CLI warns `smartart_as_shapes`): a diagram group that is
  rotated, holds a nested group, or whose own shapes carry a link, a link to a slide in their
  text or an animation, none of which a graphic frame can hold; and a file's diagram whose
  drawing had text typed into it before any node op. Nothing drawn is lost, only the outline in the
  `.pptx`; `.glad` keeps it. The app shows no notice for it yet.
- **Import:** the engine passes the data part, the layout id and the node pictures on as
  `PassthroughElement.diagramData`; the group of the stored drawing gets the outline as
  `diagram`, without `diagramParts`. Once its drawing's text no longer matches the outline
  it is a plain group for the node panel and the ops, so typed text is never replaced by the
  outline's.
- Acceptance (packages/pptx-artboard/tests/smartart-diagram.test.ts):
  `reads the outline of a data part in parOf order`,
  `a picture placeholder’s fill is its node’s picture`,
  `a layout that is not ours keeps the drawing only`,
  `a SmartArt whose layout is ours imports its outline beside its drawing`,
  `every layout exports as SmartArt and imports with the same outline`,
  `a right-to-left diagram exports with PowerPoint’s reversed direction and opens from the right`,
  `a right-to-left file without a stored drawing opens from the right`,
  `a node picture exports as its point’s fill and in the drawing`,
  `a rotated diagram saves as its shapes with an export note`,
  `text typed into a node saves in the outline PowerPoint draws from`,
  `links and animations of a diagram’s own shapes keep it as shapes`,
  `a file’s own SmartArt stays byte for byte beside an edit, and a node op writes a new one`,
  `a replaced or deleted diagram takes its drawing part along`,
  `a new diagram takes a number none of the five part kinds uses`,
  `a node op undone after a save writes the file’s diagram as SmartArt again`,
  `a copy of a file’s diagram with a node picture saves as SmartArt`,
  `text typed into a file’s drawing saves as shapes, and the save says so`,
  `a turned diagram saves as shapes, in place and on a new slide, and the save says so`,
  `a turned diagram in a file’s group saves as shapes there, and the save says so`.

## Word files

- **Read:** docx-engine reads the outline (data part `r:dm`, layout part `r:lo`) into
  `DiagramDisplay.diagram`, beside the drawing Word stored, when the diagram is its
  paragraph's one drawing.
- **Edited:** the save writes the paragraph Word wrote, with its text, alignment, anchor,
  content control and any section break (docx-engine save block `xml` with
  `replaceDiagram`); only the four references of `dgm:relIds` move to new parts, numbered
  past the file's own. The old parts go once nothing names them. The block keeps its
  `docxIndex`, so page setup edits, revisions and content controls treat it as any patched
  paragraph; a second copy of it saves as a new diagram.
- **New:** a save block `diagram`: data, layout, quick style and colours from the shared
  writers and a drawing part of our shapes (`drawingShapesXml`: presets, custom outlines for
  polygons, see-through fills, a line's direction as `flipH`), in an inline drawing.
- **Node pictures** are PNG, JPEG or GIF bytes in a `data:image` URL (diagram-core
  `pictureBytes`; anything else is refused), saved as a media part named by the data part's
  point fill and the drawing's picture shape, each through its own part's rels. A picture a
  large file keeps in the source file (a lazy media URL) is named where it is.

## Editing in Docs

- What draws and picks a block opens with Docs (docs-core `editor/smartart-attrs.ts`,
  `editor/smartart-pick.ts`); the layout engine and the actions load on use (quality.md, Docs).
- A SmartArt block (docs-core `editor/smartart.ts`) keeps an inserted or edited outline in
  `genDiagram` and shows `diagramDisplay` drawn by our layout (`diagramDrawing` in
  diagram-core: the shapes Slides draws, as flat boxes with the shared colours
  `DIAGRAM_COLORS`, in a 624 × 360 px box for a new one, smaller where the text column is narrower,
  as on A4: `Docs Svelte Insert fits a new SmartArt in the text column`,
  apps/docs/tests/svelte-insert.test.ts, and `docs apply insertSmartArt fits the diagram in the text
column of a narrower page`, packages/cli/tests/docx-smartart.test.ts). Node actions are diagram-core's
  `actionOp` and `canApplyAction`, the ones Slides' node panel uses. Docs draws chevrons,
  arrows and polygons with a clip path and diagonal lines as rotated rules. Text keeps its side
  and direction, and on an arrow that Word turned half round it stands upright
  (`dsp:txXfrm`).
- **Insert › SmartArt** opens the layout gallery Slides' Insert panel shows (`@gladoffice/ui`
  `DiagramLayoutGallery`: each layout's sample drawn by `diagramDrawing` as a thumbnail) and
  inserts the layout's sample at the selection. A selected SmartArt block with an outline
  opens the contextual tab SmartArt Design with the node panel Slides' context toolbar shows
  (`@gladoffice/ui` `DiagramNodePanel`; each app draws the buttons its own way). The drawn
  shapes carry their node ids (`data-node-id`): a click on one selects the block and picks
  the node, outlined (docs-core `editor/smartart-pick.ts`); else the panel acts on the last
  node. Each action is one undo step and keeps the block selected, a new node picked.
- Choose picture… prepares the picture as an inserted one is (docs-core `wordPictureSrc`:
  WebP and AVIF converted, a turned JPEG drawn upright, an SVG drawn as a PNG).
- **Agent, CLI and MCP:** the tools `insert_smart_art { layout, items: [{ text, level? }],
afterBlockIndex? }` and `edit_smart_art { blockIndex, ops }` (ops are diagram-core's
  `DiagramOp`s, each checked field by field by `checkDiagramOp` with a sentence that names the
  wrong field, applied in order, all or nothing) are the `docs apply` ops `insertSmartArt` and
  `editSmartArt`; the block list and `docs read` show a diagram as its layout and its nodes'
  ids, levels and text.
- Acceptance: packages/docx-engine/tests/smartart-outline.test.ts:
  `a Word SmartArt whose layout is ours imports its outline beside its drawing`,
  `a Word SmartArt saves back as SmartArt with the same outline`,
  `a node picture comes back into the outline through the data part rels`,
  `a node picture our save cannot write again leaves the diagram as a drawing only`,
  `a node picture served from the source file saves as its own media part`,
  `a new diagram saves as SmartArt drawn by our layout`,
  `a new diagram’s node picture saves in its data and drawing parts and reads back`,
  `an edited Word diagram keeps its paragraph: text beside it, alignment, its drawing`,
  `an edited floating Word diagram keeps its anchor and its section break`,
  `a diagram that shares its paragraph with another drawing keeps the drawing only`,
  `an untouched Word SmartArt stays byte for byte beside an edit`,
  `a layout that is not ours keeps the drawing only`;
  packages/docs-core/tests/smartart-docs.test.ts:
  `our drawing shows chevrons, polygons and diagonal lines in Docs`,
  `a click on a drawn node picks it for the node panel, whose action is one undo step`,
  `a node picture in Docs is PNG, JPEG or GIF bytes, drawn in the node and refused otherwise`,
  `insert_smart_art and edit_smart_art build a diagram the save writes as Word SmartArt`,
  `an outline whose levels skip or start above 0 is normalized before it is drawn or saved`,
  `an edited Word diagram saves into its own paragraph and keeps its place on the page`,
  `a Word diagram in a content control saves in place after an edit, and its copy as a new one`,
  `a picked SVG becomes a PNG node picture and an undrawable one is refused`,
  `the node panel actions are diagram-core’s and refuse what cannot apply`,
  `right-to-left diagrams in Docs run from the right, with right-to-left paragraphs in the file`,
  `text on an arrow that Word turned half round stands upright, and a flipped arrow points left`,
  `each paragraph of a node has the direction of its own letters`;
  apps/docs/tests/section-layout-edited-block-save.test.ts: `reaches a section break kept in
an edited SmartArt’s paragraph`; packages/cli/tests/docx-smartart.test.ts: `docs apply
insertSmartArt then editSmartArt saves Word SmartArt with the edited outline`;
  packages/ui/tests/diagram-panels.svelte.test.ts: `the layout gallery draws every layout and
picks one`, `the node panel enables what diagram-core can apply and sends the action`.

## Acceptance

Unit (packages/diagram-core/tests):

- `every layout fits its box and gives each drawn node one text box`
- `basic list grid is near 3:2 and in reading order`
- `vertical bullet list draws children as text under their bar`
- `basic process alternates boxes and arrows left to right`
- `chevron process chevrons overlap by a fifth`
- `basic cycle places nodes clockwise from the top with one arrow each`
- `org chart centres a parent over its children and joins them with elbow lines`
- `basic pyramid bands make one triangle`
- `basic matrix draws the first four top-level nodes`
- `basic venn circles overlap and are half transparent`
- `radial draws the first node in the centre and its children round it`
- `a node picture gets a box beside its text`
- `add puts a node after the subtree or as a last child`
- `remove takes the subtree and keeps the last top-level node`
- `promote and demote move the subtree one level`
- `move up and down swap sibling subtrees`
- `set layout keeps the outline`
- `ops never change their input and refuse what cannot apply`
- `normalize restores the outline invariants`
- `every op re-lays out inside the box`
- `a right-to-left outline lays out as the mirror image, its arrows pointing left`
- `a right-to-left diagram says so on its root presentation point, as PowerPoint writes it`
- `right-to-left texts are right-to-left paragraphs, and a list hangs from the right`
- `each paragraph of a node has the direction of its own letters in the file`

Artboard (packages/artboard/src/smartart):

- `a diagram group's children are its layout`
- `edited text is read back before an op`
- `a hand-deleted text child keeps the model text`
- `nodes are matched to their children by id, not by z-order`
- `a node op keeps each child's own look; a new layout gives its colours`
- `a node op keeps what else is in the group, in its place, and draws the connectors anew`
- `a remote node picture is never drawn or kept`
- `auto layout on a diagram group makes it a plain group`
- `addSmartArt and editSmartArt round-trip through the design ops`
- `the node panel acts on the selected node in one undo step`
- `the node panel sets and removes a node picture, from the document only`
- `a diagram survives a .glad save and open`
- `a right-to-left diagram runs from the right, and a text of the other direction turns it`
- `each paragraph of a node has the direction of its own letters`
- `a kept text box changes sides with its diagram, centred text stays`
- `Arabic typed into the first node turns the diagram round in the step of the typing`
- `SmartArt runs from the right in Arabic, and from the left again in English` (src/translate)
- `a right-to-left table has its timeline and cards from the right` (src/agent)

E2E (e2e/web/smartart.spec.ts, Chromium): `Insert › SmartArt adds a diagram whose node
panel adds a node and changes the layout, undone in one step each`.

Core limits (packages/diagram-core/tests): `a diagram keeps its node and depth limits`,
`many nodes still fit with boxes of their own`.
