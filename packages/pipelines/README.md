<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pipelines

Generation stages for building a slide deck from specs, and the agent guides that
describe the flow. Today only slides, and today only the `gladoffice` CLI imports it
(`packages/cli`: `slides-run`, `guide-run`, `formats/slide-spec`). It writes PPTX through
`@gladoffice/pptx-engine` and audits rendered slides from `@gladoffice/pptx-render`; slide
editing operations are in `@gladoffice/pptx-ops`, not here. A page's native chart and table
elements are built by running those ops (`src/slides/page-spec-native.ts`).

## Public API

- `.`: `slides`, the namespace of everything below.
- `./slides`: page specs (`parsePageSpec`, `buildPagePptx`, `SPEC_CANVAS_W`/`_H`), deck specs
  (`parseDeckSpec`, `buildDeckPptx`), the outline (`parseOutline`, `PAGE_TYPES`,
  `LAYOUT_VARIANTS`), stage checks (`checkPageAgainstOutline`, `offPaletteColors`),
  `auditDeck`, `coverCropFractions`, and `SLIDES_GUIDES` (the guide text the CLI prints).
- `./slides/outline`: the outline alone.
- `./slides/layout-audit`: `auditSlideLayout`, `auditSlideFindings`, `formatAudit`, on its
  own subpath because `./slides` pulls in pptx-engine (Node only).

## Layout

- `src/slides/`: page and deck specs, outline, stage checks, layout audit, cover crop.
- `src/slides/guides/`: `design.md` and `spec.md`, the agent guides (imported as raw text).
- `tests/`: one test file per stage (`layout-audit.test.ts`, `page-spec.test.ts`, …).

## Test

- `bun run --filter @gladoffice/pipelines test` and `bun run --filter @gladoffice/pipelines typecheck`

No E2E spec; the CLI tests (`packages/cli/tests`) cover the deck and audit commands.

## Rules

- Most files come from GenOffice (Apache-2.0); an edited one carries `Modified by GladOffice.`
- `./slides` is Node only; browser code may import only `./slides/layout-audit`.

Spec: [docs/spec/ai.md](../../docs/spec/ai.md) (Operation catalogs; Outside agents: CLI and MCP);
[docs/spec/agent-editors.md](../../docs/spec/agent-editors.md) (the staged deck over MCP; Slides
charts and tables for outside agents).
