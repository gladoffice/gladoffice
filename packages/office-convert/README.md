<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/office-convert

Converts legacy and open office formats to and from OOXML in the browser with LibreOffice
built for WebAssembly: doc, rtf and odt through Writer, ppt and odp through Impress, xls and
ods through Calc. Apple Pages, Numbers and Keynote, Visio and Publisher are open-only. Each
module (about 26 MB brotli) is served from our own origin and downloads only when a file
needs it. The LibreOffice build and frame runtime are in `tools/lo-wasm/`, not here.

## API

Two exports. `./page-runner`: `ownPageRunner()`, which the shell and the desktop quick bar call
at start to own the shared runner; the runner itself loads on the first conversion. `.`
(`src/index.ts`):

- `convert(bytes, from, to, options?)`: one conversion, with progress and `AbortSignal`;
  `resetConverter`, `FILTERS`, the `ConvertFormat` types.
- `available`, `canConvert`, `moduleFor`, `isOpenOnly`: what the build can do (`convert/manifest.json`).
- `ConverterUnavailableError` (`not-deployed`, `not-isolated`): shown as a message, not a failure.
- `ConvertRefusedError` (`converterOffline`, `needsPassword`): what the person can act on;
  `refusalIn(lang, error)` says it in their language.
- In the desktop app on Linux and Windows with an installed LibreOffice, `convert` runs it natively and falls back
  to the WebAssembly modules on any failure (`NativeConverter`; docs/spec/native-compute.md,
  LibreOffice), through `@gladoffice/platform/native-compute`.

## Layout

- `src/odt.ts`: before an `.odt` converts, its hidden sections become hidden text, and what the
  way to Word loses is named (`ConvertResult.notes`).
- `src/frame.ts`: the runner, one LibreOffice per module and page in a hidden frame.
- `tests/`: unit tests; the real conversions in `convert.test.ts` skip without the converter.

## Test

`bun run --filter @gladoffice/office-convert test` and
`bun run --filter @gladoffice/office-convert typecheck`. E2E: `e2e/web/convert.spec.ts` (needs a
build with `GLADOFFICE_CONVERT_DIR`) and `e2e/web/convert-offline.spec.ts`.

## Rules

- Needs a cross-origin isolated page (LibreOffice runs threads).
- The shell imports only `./page-runner` at start (`apps/web/src/main.ts`), so keep it small
  and free of imports; the runner and the LibreOffice modules load only on use.

## Spec

[docs/spec/architecture.md](../../docs/spec/architecture.md) (File formats: The converter),
[docs/spec/viewers.md](../../docs/spec/viewers.md) (More formats in the existing editors).
