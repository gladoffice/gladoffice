<!-- SPDX-License-Identifier: Apache-2.0 -->

# Folded leaflets

A design's page can be a folded sheet: one side of a brochure, menu or map. The page says how it
is folded, and everything else (panels, their names, fold lines, safe margins, fold marks) is
computed from that (approved 2026-12-30). Code: `packages/artboard/src/fold/`.

## Model

`Page.fold` (types.ts `PageFold`), on a design's pages only, so a file with a fold and no `kind` is a
design; a page without it is as before:

| Field       | Meaning                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`      | `half`, `roll`, `z`, `gate`, `accordion` or `cross`                                                                                                                         |
| `direction` | `horizontal`: the fold lines run across and the panels stack from top to bottom. Absent: they run down the page and the panels stand side by side                           |
| `panels`    | the panels' widths in proportion, as on the outside from its left (top) edge to the cover; they are scaled to fill the page, so a resize keeps them. Absent: the type's own |
| `side`      | `inside`: the sheet's other side. Absent: the outside, which has the cover                                                                                                  |

Proportions need no unit and no sum check, and a resize needs no code. The type's own widths, from
the page's real size (`pxPerInch`): `half`, `z` and `accordion` equal (an accordion has 4 panels
unless `panels` says otherwise, 3 to 12); `roll` three, the flap that folds in **3 mm** narrower (A4
gives 97, 100 and 100 mm); `gate` two flaps, each **1 mm** less than half the middle, so they meet
without overlapping; `cross` 2 columns (up to 8, a map fold) by 2 equal rows. `half`, `roll`, `z` and
`gate` take exactly 2, 3, 3 and 3 widths.

`foldLayout(doc, page)` gives `{ panels, lines }`: each panel's box, its safe box (**5 mm** inside,
never more than a quarter of the panel) and its name; `lines` as ruler guides. The inside is the
outside turned over, so its widths are mirrored: the narrow flap is on the left outside and on the
right inside. A design in a right-to-left language mirrors both sides, since it opens the other way.

Names, on the outside of a left-to-right sheet from the left: `half` back cover, cover; `roll` inside
flap, back cover, cover; `gate` cover (right half), back cover, cover (left half), with horizontal lines bottom and top; `z` and
`accordion` outside 1…, cover. The panel at the other end of an accordion is the back cover, on the
outside with an even number of panels and on the inside with an odd one (a Z fold's back cover is
the last panel of its inside). `cross`: the lower row as an accordion; the upper row is what shows
when the cover opens, printed **upside down** (`turned`). Every other inside panel is inside 1….

## File

A core page field, so a print program can read it. It is the first field above minor 0: a file that
has a fold is written with `"minor": 1`, any other file byte for byte as before (docs/format/README.md,
How a writer writes the version). An earlier GladOffice opens it read-only without the fold, all its
content in place. A malformed `fold` is dropped.

## Editor

Resize design has a **Fold** row under the size: the type, the direction and, for an accordion or a
cross fold, the number of panels. It sets every page, the first one outside, the next inside, and so
on; None removes it. A page added after a folded one is the sheet's other side. On the canvas a folded
page shows its fold lines, safe boxes and panel names (above the page, never on it); elements snap to
the fold lines. The page's context menu hides and shows them. They never print or export.

## Folded preview

A folded page's context menu has **Folded preview…**, a dialog that shows the sheet in space, one
slider from flat to closed; it opens partly closed. Each panel is the page's picture cut to the
panel's box, the sheet's other side on its back; a sheet whose other side has no page yet shows blank
paper there. The panel beside the cover stays still and the others turn about the edge they share with
their neighbour (`fold/pose.ts`): a gate fold's flaps come over it together, a
roll's inside flap before its cover, an accordion's panels go to and fro, and a cross fold closes its upper row
first, then its columns. A closed sheet shows its cover. It is a look, not a proof: paper has no
thickness, and the preview prints and exports nothing. Nothing to do for an agent or the CLI: it reads
the panels, and changes nothing.

## Print PDF

Export › PDF of a design has **Bleed and crop marks**: `exportPdf` with `marks`. The page stays the
trim size (`TrimBox`); 3 mm around it is bleed (`BleedBox`), filled with the page picture mirrored
at its edges, so a design that ends at its edge needs no change; crop marks stand at the corners
outside the bleed, and a dashed mark at both ends of every fold line. Without it the PDF is as before.
CLI: `convert x.glad --to pdf --marks`; MCP: `marks` of `convert`; the app's exports by an agent:
`settings.marks`.

## Agents

`setFold` in the shared design catalog, so in the app, `design apply` and MCP: `{ type, direction?,
panels?, page?, side? }`; `type: null` removes it. Without `page` it sets every page, as the dialog.
It answers with each page's panels, and a read lists them beside the page's `fold`: name, box and
safe box, so an agent places text by panel. Other document kinds refuse it.

## Templates

A leaflet template carries `fold` on both its pages, `outside` then `inside`, at the sheet's flat
size. Text keeps inside the panels' safe boxes; a picture may cross a fold on purpose.

## Not included

A page has one fold system (no letter fold inside a gate fold), and no creep per paper weight:
`panels` sets the widths a printer asks for.

## Acceptance

- `fold.test.ts`: `an A4 roll fold is 97, 100 and 100 mm, mirrored inside`, `the flaps of a gate fold
meet`, `a Z fold's back cover is on the inside, a four-panel accordion's on the outside`, `the
opening row of a cross fold is upside down`, `horizontal folds stack the panels`, `widths are
proportions and survive a resize`, `a folded file that names no kind is a design, at its paper size`, `a right-to-left leaflet opens the other way`
- `fold-file.test.ts`: `a file without a fold has no minor`, `a fold is written as minor 1 and read
back`, `a malformed fold is dropped`
- `fold-ops.test.ts`: `setFold folds every page, outside and inside in turn`, `a read lists the panels`,
  `the answer outlives the edit, and its boxes end with the page`
- `packages/templates/src/template-schema.test.ts`: `a fold takes as many panels as its type has`
- `pdf-marks.test.ts`: `the trim box is the page and the bleed is 3 mm around it`, `a fold line has a
mark at both ends`, `without marks the page is as before`
- `ResizeDialog.test.ts`: `the fold is chosen where the size is, and one undo takes both back`;
  `fold-layer.test.ts`: `a folded page
shows its lines and names, and the menu hides them`
- `pose.test.ts`: `an open sheet is flat and shows its inside`, `a closed one is one stack with its
cover to the reader`;
  `FoldPreview.test.ts`: `the preview shows each panel's two sides and closes with the slider`
- `e2e/web/leaflets.spec.ts`: `the folded preview closes from flat to the cover`, `a roll fold shows its panels, a new page is its inside, and the PDF has
marks`, `undo takes the fold away in one step`
