<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pptx-ops

The slide operation vocabulary: named, validated ops (text, elements, inserts, tables,
slides, arrange, animation, equations) run as one transaction against a pptx through
`@gladoffice/pptx-engine`. The CLI/MCP server (`packages/cli`) and AI tooling use it. It
does not parse or render pptx (`pptx-engine`, `pptx-render`); the Slides editor's model is
`@gladoffice/artboard`.

## API

Exports `.`, `./op-docs`, `./font-size`:

- `runTxn` (`TxnRequest`, `TxnResult`): apply a batch of ops, with dry run and guided errors.
- `register`, `opNames`, `GuidedError`: the op registry (`src/ops/registry.ts`).
- `opVocabulary`, `opSignatureIndex`, `opGuide`, `opUsage` (`./op-docs`): op docs for AI prompts.
- `stepFontSizePt` (`./font-size`): PowerPoint's font-size steps, also used by the Slides editor.

## Layout

- `src/ops/`: one file per op group, plus `executor.ts`, `registry.ts`, `units.ts`, `script-map.ts`.
- `src/prompts/ops/*.md`: op docs, the single source for every AI surface (format in
  `_format.md`); `tests/op-docs-sync.test.ts` checks they match the registry and examples run.

## Test

`bun run --filter @gladoffice/pptx-ops test` and
`bun run --filter @gladoffice/pptx-ops typecheck`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream's updates merge
  cleanly (`UPSTREAM.md`), and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.
- Add or change an op together with its `prompts/ops/*.md` entry.

## Spec

[docs/spec/ai.md](../../docs/spec/ai.md) (Operation catalogs), [docs/spec/agent-editors.md](../../docs/spec/agent-editors.md).
