<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/styles-site

The style site, `gladoffice.com/styles` (other languages `/<lang>/styles`): a static Astro
site (`base: '/styles'`) with a page for every visual style of the stylepick catalogue in all
21 interface languages (its colours, fonts, sample pictures, live preview, style prompt and
the templates that use it), plus Today's style and its calendar. The same Astro project also
builds the Help site, `/help` (`astro.help.config.mjs`, `src/help/`), and the developer docs,
`/docs` (`astro.docs.config.mjs`, `src/docs/`). The style data is `packages/stylepick`, the
templates `packages/templates`; this app only renders them. It has no package exports.

## Layout

- `src/pages/`, `src/layouts/`, `src/components/`: Astro pages and the Svelte 5 islands.
- `src/lib/`: data shaping, search, SEO, prompts, preview, stars. `src/styles/`: the CSS.
- `src/i18n/`: the site's strings per language; `src/guides/`: the translated design guide.
- `src/help/`: the Help site's pages, content and strings.
- `src/docs/`: the developer docs' pages, strings and the model that makes them from the
  repository's sources (`lib/model.ts`); translations in `content/<lang>/` once delivered.
- `scripts/`: `build.mjs`, `build-help.mjs`, `build-docs.mjs`, `docs-data.ts`,
  `docs-untranslated.ts`, `render.mjs` (thumbnails, heroes, live previews, cached in
  `.cache/`), `data.ts`, `share.mjs`, `sitemaps.ts`, `site-headers.mjs`.
- `today-overrides.json`: hand fixes for Today's style. `STATIC-HOSTING.md`: how it is hosted.
- `tests/`: unit tests for data, search, prompts, previews, SEO, headers, the Help site and the
  docs.

## Build and test

- `bun run build:styles-site` (from the root: renders what is missing, astro build into dist-styles/)
- `bun run build:help-site` and `bun run build:docs-site` (from the root)
- `bun apps/styles-site/scripts/docs-untranslated.ts --out <dir>`: the docs' untranslated text,
  per language, for a translation package
- `bun run --filter @gladoffice/styles-site test` and `bun run --filter @gladoffice/styles-site typecheck`

`render` needs the artboard render harness (`GLADOFFICE_RENDER_URL`, or its own dev server).
E2E: `e2e/web/style-favourites.spec.ts` (skipped unless `/styles/` is served with the app).

## Rules

- Never deployed from here; `bun run build:site` builds it beside the app (see `STATIC-HOSTING.md`).
- Pages are plain HTML that read without JavaScript; islands only enhance them.
- Light and dark themes shared with the app; no horizontal scroll at any width; pointer cursor on every control.
- Strings in `src/i18n/` per language; translations are not written by coding agents.
- The docs are generated from the repository's sources; fix a source, never a page.

Spec: [docs/spec/styles-site.md](../../docs/spec/styles-site.md), [docs/spec/help-site.md](../../docs/spec/help-site.md), [docs/spec/docs-site.md](../../docs/spec/docs-site.md).
