<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/annotate

Annotate for AI: the marks and numbered pins a user draws over a page and hands to an AI. An
editor gives it a host (`src/host.ts`) that says which page is in view, what lies on it and
how it looks; the package does the rest. The marks are never part of the document.

## Public API

- `./state`: `annotate`, the one state of an editor's frame: whether an AI is reachable, the
  mode, the tool, the set being drawn or sent.
- `./AnnotateLayer.svelte`: the marks over a page; the editor maps the page's units to px.
- `./AnnotateBar.svelte`: the tools, the notes, the comment and Send. Load it on use.
- `./host`: `AnnotateHost`, what an editor gives the bar.
- `./payload`: what an AI receives (`annotationPayload`, `annotationText`, `fittedAnnotation`).
- `./draw`: the marks drawn over the page's picture. Load it on use.
- `./report`: the mode as the shell's agent dock sees and toggles it.
- `./tool`: the agent tool `annotations_read`.

## Test

- `bun run --filter @gladoffice/annotate typecheck`
- The tests drive it through its editors: `packages/artboard/src/annotate/*.test.ts` and
  `apps/pdf/tests/app/annotate.test.ts`.

## Rules

- Nothing of an editor is imported here; what differs between editors goes through the host.
- The strings are the artboard's (`packages/artboard/src/i18n`), read through the host's `t`;
  `packages/artboard/src/i18n/coverage.test.ts` reads this package's source.
- Colours only from theme tokens; the mark colours are fixed, like document content.

Spec: [docs/spec/ai.md](../../docs/spec/ai.md) (Annotate for AI).
