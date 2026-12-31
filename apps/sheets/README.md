<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice Sheets

The spreadsheet editor of GladOffice. It runs inside the GladOffice shell (`apps/web`) in its
own frame: [Univer](https://univer.ai) draws and edits the grid, the XLSX engine
(`packages/xlsx-gateway`, with the Rust engine compiled to WebAssembly in
`packages/xlsx-wasm`) reads and writes the file, and the toolbar, menus and dialogs
are Svelte (`src/chrome`). The rules the editor shares with the CLI (operations, formats, table
edits, the accessibility check) are in `packages/sheets-core`; `.gladsheet` files go through
`packages/gladsheet`.

What it does and how it behaves is specified in
[docs/spec/editors.md](../../docs/spec/editors.md) (Spreadsheet) and the parity list in
[docs/spec/parity/sheets.md](../../docs/spec/parity/sheets.md);
[docs/compatibility.md](docs/compatibility.md) is the XLSX compatibility contract.

## Develop

From the repository root:

```bash
bun install
bun run build:wasm                        # the XLSX engine, once
bun run --filter @gladoffice/sheets fixtures # generated test workbooks
bun run --filter @gladoffice/sheets test
bun run dev                               # the whole suite, Sheets included
```

Opening a file never changes it: an unchanged workbook saves byte for byte, and an
edit rewrites only the parts it touches.
