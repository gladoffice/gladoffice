<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/artboard

The design editor of GladOffice (Design, Website & App and Slides), under Apache-2.0.
Svelte 5, mounted directly in the shell page.

## Entry points

- `@gladoffice/artboard/mount`: `mountEditor(container, context)`, the editor contract of
  `docs/spec/architecture.md`. It opens `context.file` (`.glad`), or a design made from
  `context.template` (a template id, with `context.templates`), or a blank design
  (`context.blank`). `save()` returns the `.glad` bytes; one editor is mounted at a time.
- `@gladoffice/artboard/gallery`: `TemplateGallery`, `TemplateStrip`, `pickOnePerCategory`,
  `setLang`, `setTheme`. They take a `TemplateLibrary` (`templateLibrary` from
  `@gladoffice/templates`) and an `onOpen` callback.
- `@gladoffice/artboard/model`: the document model without Svelte (PowerPoint import and
  export, the CLI).
- `@gladoffice/artboard/export/glad-package`: `readGlad(bytes, notes?, prepare?)` and
  `writeGlad(doc, cache?)` run in a browser worker, with an inline codec for Node, environments
  without a worker, and reads that use a `prepare` hook.
- `@gladoffice/artboard`: the editor contract and the types the template library uses.

## Styles

Components carry their own scoped styles. `src/styles.css` gathers the shared ones:
`src/reset.css` (elements start bare), `src/theme.css` (chrome tokens, light and dark) and
`src/editor.css` (canvas chrome, shared classes, keyframes). Every rule is scoped under
`.gladoffice-artboard`, which each entry point puts around its markup (`src/styles.test.ts`
checks it); the stylesheet is imported by the entry points. The only global addition is one `<style>` element of
`@font-face` rules for the fonts in use.

## Fonts

Fonts are self-hosted: `fonts/` holds the families the templates use (written by
`packages/templates/tools/fonts/fetch.mjs`, with their licenses and a manifest). The bundler
copies them into the build with hashed names; nothing is requested from a third party, and
exports carry their fonts (HTML as files, SVG as data URLs).

## Languages

`src/i18n/en.ts` defines the UI strings (natural keys); `src/i18n/locales/<lang>.ts` hold the
other 20 languages and load on demand. Template content stays in English, French and Chinese.

## Dev harness

`bun run --filter @gladoffice/artboard dev` serves `dev/` on port 4177: blank, template and `.glad`
documents, save and reopen, language and theme switches, and the template gallery.
`dev/render.html` is the page `packages/templates/tools/render.mjs` drives.
