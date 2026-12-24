<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# @gladoffice/zip-gate

The zip-bomb gate shared by the docx and pptx engines, the e-book viewer, the CLI and the
shell's template opener. It inflates each part through a metered stream that stops one byte
past the size the part declares, so a forged header costs what it claims, not what it hides.
It does not unzip anything for you: callers keep their own zip reader (JSZip, fflate).

## API

One export, `.` (`src/glad/index.ts`: upstream's `src/index.ts` with our gate over its names):

- `assertZipInflatesWithinLimits`: the metered gate that holds against lying headers.
- `assertDeclaredSizesWithinLimits`: reserves each declared size against the total before
  inflation. The metered gate then rejects any entry that exceeds its reservation.
- `readVerifiedZipDirectory`: the metered gate with the checked records as its result,
  including the central extra fields. The DOCX loader uses `readCentralDirectory` to locate
  Unicode Path fields before it meters the prepared bytes.
- `DEFAULT_ZIP_LIMITS` (10,000 parts, 256 MB per part, 512 MB in all), `ZipLimits`.
- `decompressionStream`, `streamBytes` (`src/byte-stream.ts`).
- `readCentralDirectory`, `CentralEntry` (`src/glad/central-directory.ts`):
  the central directory as JSZip reads it, ZIP64 included, refusing every layout where
  another reading could land on other records; the gate and `@gladoffice/platform`'s
  `unzipCapped` both use it. The CLI and lazy DOCX reader use the same end-record,
  central-record and local-header checks with file ranges (docs/spec/quality.md, Malformed files).

## Layout

- `src/glad/`: the gate that ships and its directory reader; the rest of `src/` is upstream's,
  with its byte-stream helpers. No Node built-ins and no JSZip: it runs in
  renderer bundles, and `tsc --noEmit` checks it with the DOM lib only.
- `tests/glad/`: forged sizes, stored parts, directory entries, ZIP64. `tests/zip-gate.test.ts`
  is upstream's, for its own gate.

## Test

`bun run --filter @gladoffice/zip-gate test` and
`bun run --filter @gladoffice/zip-gate typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0) outside `glad/`: where a change goes and how to update is
  in [UPSTREAM.md](../../UPSTREAM.md). This README is Apache-2.0.

## Spec

[docs/spec/quality.md](../../docs/spec/quality.md) (Malformed files) and
[docs/spec/architecture.md](../../docs/spec/architecture.md) (File formats: templates and
directory entries).
