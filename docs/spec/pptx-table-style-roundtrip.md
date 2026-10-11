<!-- SPDX-License-Identifier: Apache-2.0 -->

# PowerPoint table style round trips

Table import/export preserves the table's `styleId` and the six independent optional
flags `firstRow`, `firstCol`, `lastRow`, `lastCol`, `bandRow` and `bandCol`. Explicit
false values remain false. Valid GUIDs are canonicalized to uppercase for the
DrawingML schema; malformed identifiers are ignored. A custom definition in `ppt/tableStyles.xml` takes priority
over the built-in GUID catalog. Unknown IDs remain intact.

Style resolution applies whole-table defaults, horizontal and vertical bands, edge
columns, total/header rows and corner regions. Direct cell fills (including no-fill),
borders (including no-line), and explicitly authored text override regional defaults.
Theme colors are resolved with the slide's own theme and color mapping.

The existing canvas consumes computed cell formatting. Import therefore retains a
serializable provenance snapshot beside those computed values. Export uses that
snapshot to distinguish inherited formatting from authored formatting: unchanged
inherited fills, borders and text are not emitted as cell overrides; explicit
formatting is retained even when it happens to match the style. Changed values become
explicit overrides. Style definitions are retained at table level, not reconstructed
from cell fills. Theme references in exported style definitions follow the existing
PPTX interchange policy: materialize theme colors in the style definition itself.
Unedited patch saves continue to preserve original package parts byte for byte.

This task does not add gallery controls or reactive canvas restyling when a style ID
or flag changes. Import resolves the look, and the next PowerPoint round trip resolves
changed flags again. Those UI/rendering hooks remain separate work.

## Acceptance

- `a Medium Style 2 - Accent 1 table keeps its style and banding through PowerPoint`
- `first column and total row flags round-trip`
- `custom table styles override built-ins and explicit cell formatting wins`
- `explicit formatting equal to a style remains explicit`
- `changed fills and borders export as overrides without baking other cells`
- `changing banding flags does not retain old computed cell fills`
- `unknown style IDs and absent flags remain intact`
- `table style provenance survives an gladoffice round trip`
- `unchanged styled tables save byte-identically`
- `all 74 built-in definitions resolve and round-trip without cell fill overrides`
- `first row overrides bottom corners in a single-row table`
- `transparent and alpha cell fills composite over the table background`
- `typing into an empty styled header retains its inherited text look`
- `table text retains the order of runs and soft breaks`
- `retained table text remaps hyperlinks into the destination slide relationships`
- `style identifiers are schema-valid canonical GUIDs on export`

Solid fills, text color/weight/italic/font defaults and per-side region borders are
resolved for the canvas. Other style XML is retained for PowerPoint; effects,
diagonal borders and non-solid cell fill rendering remain approximate.

## Known boundaries

- Reapplying an identical computed value through a future formatting command must
  clear/update its provenance explicitly. Comparing document values cannot distinguish
  a no-op assignment from a newly authored equal-valued override. Original authored
  equal-valued overrides are retained, and ordinary changed values become explicit.

- Provenance is indexed by grid position. A row/column insertion, deletion or merge
  invalidates the grid signature; export then retains visible formatting explicitly
  rather than applying another cell's provenance. Maintaining provenance across such
  edits requires table model/editing work outside this task's allowed files.
- Fixed: `sanitizeTable` in `packages/artboard/src/export/gladoffice-file.ts` used to lose
  uniform cell run formatting (it went through a temporary text holder). It now cleans a
  cell's paragraphs with `cleanParagraphs`, so a cell keeps its runs' formatting as
  written. `gladoffice table sanitization preserves uniform cell run formatting` passes.

## Verification (2026-10-10)

All 74 catalog definitions are exercised through import/export/import with real
OOXML schema validation, along with explicit formatting edits, first/last flags,
corners, background compositing, text editing, malformed metadata, hyperlinks and
mixed run/break order. An unedited patch save preserves every input package part.
This is unit-level interoperability validation, not an interactive Microsoft
PowerPoint or browser-rendering acceptance run.

## Multiple themes using the same style GUID

A table style part is global to the presentation. If two slide themes resolve the
same source GUID to different definitions, writing both under that GUID makes the
second table adopt the first table's colors. Export compares resolved definitions
against the destination slide theme. Compatible definitions keep their original GUID;
only a conflicting definition receives a deterministic custom GUID. The in-memory
source table identity is not mutated. Re-import preserves the exported custom GUID
and its conditional styling. This exception preserves both looks without baking
inherited colors into cells; exact original GUID identity for the conflicting table
requires a future full theme round trip.

Acceptance: `conflicting resolved definitions from different slide themes preserve
both table looks` uses a schema-valid deck with distinct slide masters and themes.

Compatible built-in definitions retain their theme references in the destination,
so rewriting one table on an original-package save cannot recolor an untouched table
that uses the same GUID under another theme. The regression also checks the untouched
slide XML remains byte-identical.

Each theme and `ppt/tableStyles.xml` are parsed once per package while their bytes
are unchanged; every slide or master part still gets its own colour map. Acceptance:
`table style contexts parse each theme and the table styles part once per archive`.

## Retained cell image resources

Retained cell XML can reference images in picture fills, borders and text picture
bullets. Import snapshots the referenced internal image bytes into serializable
table provenance before replacement can delete the source parts. Export writes those
bytes to the destination package and remaps relationship IDs in the retained XML.
The original relationship IDs and media filenames are not document identities.
Custom style image references use the style part's separate relationship scope.
Exact image content types and relationship types are retained. External image links
are copied as external relationships without downloading them. Untouched source
saves remain byte-identical. Missing, corrupt or unsupported retained resources must
not produce dangling references; export reports `image-source` and drops the broken
reference instead.

Acceptance:

- `retained table picture fills resolve to their original bytes after fresh export`
- `retained table picture fills resolve to their original bytes after patch save`
- `retained table picture bullets resolve to their original bytes after fresh export`
- `retained table picture bullets resolve to their original bytes after patch save`
- `table image resources survive an gladoffice metadata round trip`
- `retained custom style picture fills keep their own image relationships and bytes`
- `copied tables with colliding source image IDs retain their distinct resources`
- `missing table image metadata reports an image-source notice without dangling refs`
- `external table picture links are preserved without fetching their targets`

These are package-level preservation checks, not new canvas image-fill rendering.

### Image resource verification (2026-10-10)

The recovered resource change is verified; the recovery WIP checkpoint is resolved.
On the table worktree, the complete `pptx-artboard` suite passes 126 ordinary tests
plus the one expected-failure reproduction of the pre-existing `.gladoffice` text sanitizer
issue above. This includes nine image resource tests and the enabled local fixture
corpus. Real `xmllint` schema validation is available and used. Eight independent
fresh/patch probes also verify image bytes, MIME types, separate slide/style scopes,
coexisting ordinary pictures, relationships and schemas.

PPTX and artboard typechecks, changed-file ESLint and Prettier, and the repository's
English-comment check pass. The complete artboard suite passes all 355 tests with a temporary, untracked
Vite filesystem allowlist for the dependency directory shared with the owning checkout.
Without that environment adjustment, 13 UI files cannot load the shared test setup.
No engine, UI, translation or tracked test-runner configuration changes are part of
this resource fix.
