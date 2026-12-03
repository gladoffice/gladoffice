<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# @gladoffice/zip-gate

The zip-bomb gate shared by the docx and pptx engines, the e-book viewer, the CLI and the
shell's template opener. It inflates each part through a metered stream that stops one byte
past the size the part declares, so a forged header costs what it claims, not what it hides.
It does not unzip anything for you: callers keep their own zip reader (JSZip, fflate).

## API

One export, `.` (`src/index.ts`):

- `assertZipInflatesWithinLimits`: the metered gate that holds against lying headers.
- `assertDeclaredSizesWithinLimits`: reserves each declared size against the total before
  inflation. The metered gate then rejects any entry that exceeds its reservation.
- `readVerifiedZipDirectory`: the metered gate with the checked records as its result,
  including the central extra fields. The DOCX loader uses `readCentralDirectory` to locate
  Unicode Path fields before it meters the prepared bytes.
- `DEFAULT_ZIP_LIMITS` (10,000 parts, 256 MB per part, 512 MB in all), `ZipLimits`.
- `decompressionStream`, `streamBytes` (`src/byte-stream.ts`).
- `readCentralDirectory`, `CentralEntry` (`src/central-directory.ts`, a GladOffice addition):
  the central directory as JSZip reads it, ZIP64 included, refusing every layout where
  another reading could land on other records; the gate and `@gladoffice/platform`'s
  `unzipCapped` both use it. The CLI and lazy DOCX reader use the same end-record,
  central-record and local-header checks with file ranges (docs/spec/quality.md, Malformed files).

## Layout

- `src/`: the gate and the byte-stream helpers. No Node built-ins and no JSZip: it runs in
  renderer bundles, and `tsc --noEmit` checks it with the DOM lib only.
- `tests/zip-gate.test.ts`: forged sizes, stored parts, directory entries.

## Test

`bun run --filter @gladoffice/zip-gate test` and
`bun run --filter @gladoffice/zip-gate typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream fixes cherry-pick
  cleanly, and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.

## Spec

[docs/spec/quality.md](../../docs/spec/quality.md) (Malformed files) and
[docs/spec/architecture.md](../../docs/spec/architecture.md) (File formats: templates and
directory entries).
