<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/tools-core

What the tools of the Tools page compute, as pure functions: no browser global, no UI, no request.
The page, the command line and the assistants call the same code.

## Public API

One entry a subject: `./calc`, `./units`, `./qr`, `./zones`, `./timer`, `./dates`, `./holidays`, `./text`.

## Test

`bun run --filter @gladoffice/tools-core test` and `bun run --filter @gladoffice/tools-core typecheck`.
Tests are in `tests/<subject>/`.

## Spec

[docs/spec/tools.md](../../docs/spec/tools.md)
