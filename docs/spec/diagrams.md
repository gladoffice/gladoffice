<!-- SPDX-License-Identifier: Apache-2.0 -->

# Mind maps and flowcharts (Beta)

Insert › Diagram draws a mind map or a flowchart from an outline. The user types nodes; the
places always come from the layout, never by hand in this version.

## Decision (2026-12-31): three more layouts of a diagram

A mind map and a flowchart are layouts of the diagram we have ([smartart.md](smartart.md)), not a
new document kind, editor or element. The outline, its operations, the group with `diagram` and
`diagramParts`, the node panel, the gallery, the `.glad` fields, the Docs block and the agent
ops are used as they are; this page says only what is added. A page holds the diagram, so it lies
on Slides, Design and Whiteboard pages and leaves through every export those have.

- Layout ids: `mind-map`, `flowchart-down`, `flowchart-right` (`GRAPH_LAYOUTS`).
- The layout engine is our own (diagram-core `mind-map.ts`, `flowchart.ts`, `route.ts`): a tidy
  tree and a layered column layout with three-segment links. No dependency is added: elkjs is
  1.4 MB and EPL-2.0, dagre has no elbow links that PowerPoint's connectors can hold.
- Size budget: 1,000 source lines, of them 600 in diagram-core.

## Decision (2026-12-31): the second part

Moving a branch, collapsing one, a link's own look and Mermaid text are added to the diagram above:
a field of the outline, ops and one more reader and writer in diagram-core; no new element, editor
or dependency. Size budget: 950 source lines, of them 450 in diagram-core. It took 1,060, of them
620 there: a Mermaid flowchart is a graph, and an outline that draws all its links needs more
than a parser. The outline in `.pptx` and a node's text inside its PowerPoint shape came after these
(2027-01-01), with a budget of their own of 350 source lines (Files, PowerPoint).

## Model

`DiagramNode` gains three optional fields, which only a flowchart draws and every layout keeps:

| field   | meaning                                                                           |
| ------- | --------------------------------------------------------------------------------- |
| `kind`  | `start`, `decision` or `end`; absent: a step                                      |
| `label` | the text on the link that reaches the node from the node before it in the outline |
| `links` | `[{to, label?}]`: links to other nodes, forward or back, at most 20 a node        |

A fourth, `collapsed: true`, is a mind map's too: what is below the node is not drawn.
`normalizeDiagram` drops a link to a node that is not there, to the node itself, or named twice.

### What an outline means

- **Mind map:** the first node is the root; its children are the main branches. A later top-level
  node is drawn as a main branch too, so no text is ever hidden.
- **Flowchart:** nodes on one level follow each other. The children of a decision are its
  branches, side by side, and each branch runs into the node after the decision. The children of
  any other node go on from it, so a branch of three steps is a node with two children. An end
  goes nowhere but where its `links` say. A step with `links` goes there and to its children, not
  to the next node; a decision's `links` are more of its answers.
  A decision with fewer than two answers also goes on to the node after it.

### Outline text

`outlineText(diagram)` and `diagramFromText(layout, text, previous?)`: one line a node, two spaces
(or a tab) a level. In a flowchart `(Text)` is a start (the first node) or an end, `{Text}` a
decision, as is a line that ends in a question mark; `[Label]` before the text is the link's label,
and ` -> Text` after it a link to the first node with that text, ` -> [Label] Text` one with a label.
A line break in a node is written `\n`, an empty node `-`; a list's mark before a text is dropped.
A line that is unchanged keeps its node with all it has (id, picture, look), also where it was
moved, and the nth changed line between two unchanged ones takes the nth node there. A mind map's
text says nothing of kinds, labels and links, so an edit keeps them. A link whose target is not
found stays as text. More than 500 lines are refused.

### Mermaid text

`diagramFromText` also takes Mermaid text, known by its first line: `flowchart` or `graph` with a
direction (or with a link below it), or `mindmap` with one node under it. It sets the layout: `LR`
and `RL` the flowchart from left to right, any other direction the one downwards. A node keeps the
id and picture of the old one with its id, else with its text. Our own code reads this subset:

- **`flowchart`:** nodes `id`, `id[text]` and all other brackets. `{text}` is a decision; `(text)`
  with two or three brackets and `([text])` a start when no link reaches it or when it is the
  first node, and an end when no link leaves it; every other shape is a step. A text may be quoted, with `<br>` and `#quot;` or `#35;`.
  Links `-->`, `---`, `-.->`, `==>`, `--x`, `--o`, longer ones and `<-->` (two links), each drawn as
  one plain arrow; `-->|text|` and `-- text -->`; chains, `a & b`, several statements with `;`.
- **`mindmap`:** a tree by its indents, any shape.
- Comments, front matter and a Markdown fence are passed over.

What else it says is left out and named: `subgraph`, styles, classes and clicks, `direction`, icons,
`BT` and `RL`, invisible links, a link from a node to itself, a second one between the same two
nodes, more than 20 links from a node, and any statement not understood. The nodes in a `subgraph`
are read. The dialog lists it as the text is typed, an op returns it (`leftOut`).

A flowchart there is a graph. The outline is made by walking it from its starts: a decision's ways
are its branches up to where they come together again. Then the links that this order draws
(`flowsOf`) are compared with the text's, and a node where they differ gets `links`; so every link of the
text is drawn, and no other. A step where the way stops is an end when another node comes after it,
and a decision with one way out that is not to the node after it is a step.

`mermaidText(diagram)` writes the same subset, collapsed branches open: **Copy as Mermaid** in the
Outline dialog, and `diagram.mermaid` in `design read`.

## Layouts

Sizes are worked out in ems from an estimate of the text's width (no DOM), then the whole drawing
is scaled to fit the diagram's box and centred. The font is never larger than 40 px, a tenth of the
box's height or a fourteenth of its width; it has no smallest size: a large diagram needs a large box.

- **Mind map:** root in the middle, branches in outline order down the right side and then the
  left, split where the two sides' heights differ least; children stacked beside their parent, the
  parent level with the middle of them. Curved links, one accent a main branch. A box is as wide as
  its text up to 14 em, and wider for a very long text.
- **Flowchart:** one column (row) with a decision's branches side by side. When a run of steps
  would be too small to read (below 14 px) and turning into several columns makes it at least
  1.3 times larger, it does. Start and end are terminators, a decision is a diamond, a step a
  rectangle. Links are straight or have three segments, end in an arrow and go round the boxes:
  each link of `links` takes, of the lanes beside and between the boxes, the one that crosses the
  fewest boxes and links and is shortest. A label lies beside its link where it covers least.
- **Right to left** (smartart.md, Model, `rtl`): when the first letter with a direction in the
  outline is Hebrew or Arabic, the drawing is mirrored: the first branches go left, a flowchart to
  the right goes left. Each paragraph has the direction of its own letters, in Docs and its files too.
- **Look:** the document's theme: accents, the page's own light or dark ground, the minor font. In
  Docs the theme's accents and its first dark and light colour (`themePalette`): a diagram takes a
  new theme at once and is saved in it, also through the CLI; one of an opened file stays as the
  file has it until then. A
  main shape is filled with its accent and has white or black text, whichever reads better; the
  others have a tint of it. The other ten layouts keep Office's colours. A node's or a link's look
  that the user changed stays; a look the layout gave follows the node's new place or kind. A node
  added after a recolour takes the colour its branch has now, and a new branch one of the diagram's
  (`accentsNow`, the ten layouts too: `a node added after a recolour takes the colour its branch has
now`, `a node added to a recoloured diagram has a colour of it and a text that reads on it`). A link
  keeps its look while the node it goes into is there (a flowchart's other links: while both its
  nodes are). A new link is as wide as the others when these all have one width.

## Editing

- **Insert › Diagram** (Elements panel; Docs: at the top of the SmartArt gallery): Mind map,
  Flowchart, Flowchart, left to right.
- **On the canvas**, with a node selected: Tab adds a child, Enter a sibling (of a mind map's
  root, a child), each ready to type in; F2 or a double-click types in the node; Delete removes the
  node with what is below it, and with the root the diagram. While typing, Tab and Enter do the
  same after the text, Shift+Enter breaks the line and Esc ends it. Alt+Up and Alt+Down move a
  branch among its siblings, Alt+Left and Alt+Right one level up or down, the other way round where the
  branch grows to the left: at the left of a mind map's root, and in a right-to-left drawing
  (`Alt with the arrow away from the root moves a branch a level down, on either side`); the
  panel's arrows point the same way (`the arrows of a node point the way its branch runs`). A node left empty right
  after it was added goes again, in the same undo step; an old one that is emptied keeps its box.
  With the whole diagram selected, Tab steps to the next element of the page and Enter goes into
  the diagram, as with any group.
- **Moving a branch:** a drag on a selected node takes it with all below it: the branch follows the
  pointer, half clear, the node under the pointer that can take it is outlined, and the drop makes the
  branch that node's last child, in one undo step. A drop anywhere else, on a node of the branch or
  on the parent it is already last under changes nothing. By keyboard: Alt+Enter picks the branch
  up, the arrow keys go through the nodes that can take it, in outline order, Enter drops it and
  Esc or any other key leaves it where it was.
- **The whole diagram** is moved by a drag while it is selected and no node of it is, by a drag on
  the mind map's root or on a link, with Alt, Ctrl or ⌘ (a copy) or Shift, and by the arrow keys; a
  node has no place and no resize handles of its own. A link's label is typed in place; emptied, it is gone.
- **Node panel:** the buttons SmartArt has, a flowchart's node kind (Step, Start, Decision, End)
  and **Outline…**, a dialog with the outline text, which takes Mermaid text too. Its button is one undo step.
- Everything above is a diagram-core op through the same undoable path as SmartArt's.

### Collapsing a branch

A node with something below it is collapsed and opened with the panel's button (Collapse branch,
Open branch) or Alt+. on the node. A collapsed node shows `+3`, the number of nodes it hides:
outside its box in a mind map, over its right corner in a flowchart. A click on the number, or Enter
on it, opens the branch. The rest of the diagram is laid out without the hidden nodes, and a link to
one goes to the node that hides it. A node added to or moved into a collapsed branch opens it. The
page, its exports and Word show the diagram as it is; the outline text always has all nodes and
does not say which are collapsed. On the page the hidden nodes stay in the group as hidden
elements, so they have the look the user gave them when they are shown again; a layout without
branches to collapse shows them. Find and Replace pass over them, a translation does not.

## Operations

| op                   | arguments           | effect                                                        |
| -------------------- | ------------------- | ------------------------------------------------------------- |
| `setKind`            | `id`, `kind`        | `step`, `start`, `decision` or `end`                          |
| `setLabel`           | `id`, `text`        | the label of the link into the node; `''` removes it          |
| `link`               | `id`, `to`, `text?` | a link to another node; one that is there gets the new label  |
| `unlink`             | `id`, `to`          | removes that link                                             |
| `setOutline`         | `text`              | the whole outline from its text                               |
| `move`               | `id`, `to`          | the node with all below it becomes `to`'s last child          |
| `collapse`, `expand` | `id`                | hides or shows what is below a mind map's or flowchart's node |

`remove` also drops the links to what it removed. A text in a script the theme's font does not
draw takes a font that does (`fitScriptFonts`), as a deck the assistant writes. Agents, CLI and MCP reach them as actions of
`editSmartArt` (design) and ops of `edit_smart_art` (Docs); `addSmartArt` and `insert_smart_art`
take the three layouts, and `outline` instead of labels and levels. `design read` and the block
list show kinds, labels and links.

## Files

- **`.glad`:** the fields above are minor 1, as diagrams are; the released version opens such a file
  read-only with every shape in place. A connector may have `bend`: where its middle segment
  crosses, as a share of the way from start to end (absent: 0.5; below 0 or above 1 it runs round
  the outside). Label boxes are named in `diagramParts` as `label:<node>` and
  `link:<node>><target>`, the number of hidden nodes as `more:<node>`, the lines as `line:<node>` (the link into that
  node) and `line:<node>><target>`.
- **PowerPoint:** a group of shapes and PowerPoint connectors joined to them (`stCxn`, `endCxn`;
  `bend` is `adj1`), since PowerPoint has no such SmartArt.
  - **Text:** a node's text is its shape's own (`p:txBody`), its insets the way from the preset's
    text rectangle to the node's text box, never below 0. A text with a look only a box of its own can
    have (insets, a shadow, a warp, a link, another direction), whose shape is turned, flipped or
    drawn by hand, or that is wider than that rectangle (a decision's long text), stays a text box
    over the shape.
  - **Outline:** in a PowerPoint tag part of the group (`p:custDataLst`, tag `GLADOFFICE_DIAGRAM`):
    the diagram as JSON, for each child its shape id, kind and part name (`diagramParts`), and as
    `drawn` what a node edit would lay out again: each part's place among the others, turn and text
    sizes, and the shapes a link joins. It has no text and no picture: those are read from the shapes,
    so that what is changed or deleted in PowerPoint does not stay in the file.
  - **Opening:** a drawing changed in PowerPoint wins over the outline. The outline counts only while
    the group has exactly those shape ids, each of its kind and as in `drawn`, and is not flipped.
    Else, without a tag, and on a master or layout, the group is plain shapes. Typed text is the
    node's; new colours, another order and the whole group moved or stretched keep the outline, as node
    edits keep them.
  - **Saving onto the file:** a diagram that only moved keeps its XML; any other change writes the
    group and its tag part anew.
  - **Without the outline**, with the export note `smartart-shapes`: a diagram that is written as loose
    shapes (half clear, or with links or animations on it or in it), or with a hand-drawn shape in it.
- **Word:** as every diagram: SmartArt parts with our drawing. A link is written in presets, which
  Docs reads again: `line` segments with a `triangle` as head, a mind map's curve as
  `curvedConnector3`. The data part names the nearest
  layout Office has (`hierarchy2`, `process2`, `process1`), which Word uses when it lays the diagram
  out again, and an extension of ours with the layout, kinds, labels, links and collapsed nodes by point id, so it
  comes back here as it was. A diagram without that extension is Word's own.

## Not in this version

Notes and icons on nodes, swimlanes, free places.

## Acceptance

packages/diagram-core/tests/graph.test.ts: `one node, a hundred nodes, long, deep and lopsided
outlines fit the box and overlap nothing`, `a mind map has its root in the middle and branches on
both sides in outline order`, `a mind map draws later top-level nodes as branches`, `a decision's
branches lie side by side and meet at the next step`, `a label on the step where branches meet is shown once`, `an end and a step with links go nowhere
else`, `links forward and back go round the boxes`, `crossing links keep apart`, `a long flow turns
into columns when that is easier to read`, `right-to-left text mirrors the drawing`, `labels lie
beside their links and on no box`, `a collapsed branch is a number beside its node`; tests/outline-text.test.ts: `an outline comes back from its own
text`, `an edited line keeps its node and an unchanged one all it has`, `a moved line keeps its node,
and an empty or listed text stays`, `an outline edited as a mind map keeps what only a flowchart
shows`, `links name nodes by their
text`; tests/ops.test.ts: `kinds, labels and links are ops, and remove drops links to what is gone`,
`a branch moves under another node with all below it`, `a branch collapses, and opens for what goes
into it`;
tests/ooxml.test.ts: `a flowchart comes back from its Word data part`.

packages/diagram-core/tests/mermaid.test.ts: `a flowchart comes in as an outline that draws its
links`, `every link of a graph is drawn, and no other`, `shapes, quotes, entities, line breaks and
all kinds of links are read`, `what is not understood is named and the rest is read`, `a mindmap comes
in by its indents`, `a diagram comes back from its Mermaid text`.

packages/artboard/src/smartart/graph.test.ts: `another layout shows what was collapsed`, `a carried branch and a number of hidden nodes take no
typing`, `Find and Replace pass over a collapsed branch`, `Mermaid text sets the layout and what is
left out is named`, `links are connectors glued to their nodes`, `the look
is the theme's and the user's own look stays`, `a changed kind takes its shape and colour`, `a label
typed on the page is kept`, `a node picture is an image in its box`, `an edit that typed nothing is no
step`, `a changed text keeps the runs beside what changed`, `a flowchart that was a pyramid for a
while has its shapes again`, `right-to-left texts have the direction of their letters`, `an agent’s
diagram takes a font that draws its script`, `Tab, Enter and Delete add and remove nodes in one step each`, `the arrow
keys on a node move the diagram`, `a branch is carried to another node by keyboard in one step`,
`only nodes outside a branch can take it`,
`a collapsed branch keeps its own look and text`, `a link keeps its own colour and width`, `the outline dialog's text is one step`, `a flowchart survives a .glad
save and open`, `the design ops make and edit a flowchart`.

packages/pptx-artboard/tests/graph-diagram.test.ts: `a flowchart is shapes with text and joined
connectors in PowerPoint`, `a bent connector keeps its bend through PowerPoint`, `a diagram comes back
from PowerPoint with its outline, parts, pictures and collapsed branches`, `a reopened diagram goes on
being edited`, `text typed in PowerPoint is the node’s`, `a diagram whose shapes no longer fit its
outline opens as its shapes`, `a diagram moved and stretched as a whole keeps its outline`, `a node
turned, moved, resized, rejoined or of another text size in PowerPoint makes the diagram shapes`, `the
tag part has no word of the diagram`, `a decision’s text too wide for its shape’s text rectangle stays
a box over it`, `a reopened node given a right-to-left text runs that way`, `a file without our tag opens as its shapes`, `a text with a look of its
own stays a box over its shape`, `a save keeps a moved diagram and writes an edited one with one tag
part`, `an ungrouped diagram has each text once`, `a copied slide and a diagram in a group keep their
outline`, `a diagram on a master is saved whole`.
packages/docs-core/tests/smartart-docs.test.ts: `a flowchart in Docs is drawn, edited and saved as
Word SmartArt`, `a flowchart in Docs takes the document’s theme colours, on the page and in the saved
file`, `the links of a flowchart and a mind map keep their shape through a Word file`;
packages/cli/tests/docx-smartart.test.ts: `docs apply setDesign gives a flowchart of the file the new
theme’s colours`; packages/diagram-core/tests/drawing.test.ts: `a mind map and a flowchart take the theme’s
colours, the other layouts Office’s`. E2E (e2e/web/mind-map.spec.ts, Chromium): `a mind map grows by Tab and Enter and
undoes step by step`, `a flowchart is edited as an outline`, `a branch is dragged onto another node`;
e2e/web/docs-design-layout.spec.ts: `a flowchart takes a new theme at once and goes back with its undo`.
