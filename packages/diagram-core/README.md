<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/diagram-core

SmartArt diagrams without a DOM: the node outline, our own layout engine for ten of
Office's layouts, mind maps and flowcharts, and the node operations (docs/spec/smartart.md,
docs/spec/diagrams.md). Shared by the artboard's diagram element
(Slides and the design editors), the design ops the in-app agent, the CLI and MCP call, the
pptx import and export (pptx-artboard), Docs (docs-core) and the docx reader and writer
(docx-engine).

## API (`.`)

- Model: `Diagram`, `DiagramNode`, `DiagramLayout`, `DIAGRAM_LAYOUTS`, `createDiagram`,
  `sampleDiagram`, `normalizeDiagram`, `subtreeEnd`, `childIndexes`, `nextNodeId`, and the
  limits `MAX_DIAGRAM_NODES` (500) and `MAX_DIAGRAM_LEVEL` (32).
- Ops: `applyDiagramOp(diagram, op)` → `{ diagram, nodeId? }` (a new diagram; the input is
  never changed), `DiagramOp`, `DiagramOpError`.
- Mind maps and flowcharts: `GRAPH_LAYOUTS`, `isGraphLayout`, `isFlowchart`,
  `outlineText(diagram)` and `diagramFromText(layout, text, previous?)`.
- Layout: `layoutDiagram(diagram, width, height)` → `{ nodes, connectors }`: per drawn node
  its shape (geometry, accent, opacity), text box (font size, alignment) and picture box;
  arrows and line segments between them.

## API (`./ooxml`)

SmartArt parts, the same in PowerPoint and Word: `diagramFromData(dataXml, layoutId)` (the
outline of a data part whose layout is ours, else null), `dataModelXml(diagram, n,
drawingRel, pictures?)`, `definitionParts(diagram)` (layout, quick style and colours by
uniqueId), `drawingPartXml(shapes)`, `relIdsXml(ids)`, `SMARTART_PARTS` (content and
relationship types), `smartArtGuid`.

## Rules

- Environment-free core package (`bun run check:core-env`): no browser global, no UI.
- Geometry in the box's own units with the top left at 0, 0; rounding is the caller's.

## Tests

`bun run --filter @gladoffice/diagram-core test`: `tests/layout.test.ts` (geometry
invariants of every layout and outline, `tests/check.ts`), `tests/graph.test.ts` (mind maps and
flowcharts), `tests/outline-text.test.ts`, `tests/ops.test.ts`,
`tests/ooxml.test.ts` (reading an Office data part).
