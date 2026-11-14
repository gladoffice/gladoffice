<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/xlsx-gateway

The xlsx package layer of Sheets and the CLI: read a workbook's parts, plan edits (cells,
styles, charts, drawings, tables, pivots, filters, validation, protection, notes) and splice
them into the original package, plus the workbook DSL that AI and the CLI write. Formula
evaluation and xls/xlsb/ods conversion are `@gladoffice/xlsx-wasm`; the grid UI is `apps/sheets`.

## API

No root export: modules are imported by path (`"./*"` → `src/*.ts`). The one special entry is
`./gateway/xlsx-gateway`, which resolves to `src/gateway/xlsx-core.ts` in browsers and adds
the Node file helpers (`src/gateway/xlsx-node.ts`) elsewhere.

- `readBasicWorkbook`, `inventoryXlsx`, `applyPlanToXlsx`, `applyCellEditsToXlsx` (`xlsx-core`).
- `mutateXlsxFile`, `writeXlsxAtomically` (Node, `xlsx-node`).
- The workbook DSL (`domain/workbook-dsl.ts`, zod), `domain/in-memory-workbook.ts`,
  `gateway/csv-import.ts`.

## Layout

- `src/gateway/`: OOXML readers and writers, one file per feature (`xlsx-*.ts`).
- `src/domain/`: workbook model, DSL, pivots, formula shifting; `src/shared/`: edit schemas.

## Test

`bun run --filter @gladoffice/xlsx-gateway test` and
`bun run --filter @gladoffice/xlsx-gateway typecheck`; much coverage is in `apps/sheets/tests/`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream fixes cherry-pick
  cleanly, and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/sheets-agent.md](../../docs/spec/sheets-agent.md) (workbook DSL), [docs/spec/ai.md](../../docs/spec/ai.md)
(Operation catalogs), [docs/spec/conversions.md](../../docs/spec/conversions.md) (CSV import).
