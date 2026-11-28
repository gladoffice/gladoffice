<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/stylepick

Visual styles for every GladOffice document and template: the style catalogue (1,085
styles with names, briefs and search keywords), its category tree and facets, the item
libraries (colour, fonts, lines, shapes, layout, motion, texture, ornaments, icons, charts,
photo treatment) and the pure engine that applies a style to a document. The catalogue and
the design core come from byeskills, with their history. See
[docs/spec/stylepick.md](../../docs/spec/stylepick.md).

- `bun run --filter @gladoffice/stylepick validate` checks the data.
- `bun run styles:bundle` writes every style as a folder another project or an AI can take
  whole (DESIGN.md, tokens.css, W3C Design Tokens tokens.json, links.json) to
  `dist-style-bundles/` (docs/spec/stylepick.md 8.2).
- `bun run stylepick:vocabulary` writes the template style vocabulary
  (`packages/templates/styles/`) from `data/`.

Subpaths: the data ones (`.`, `./prompt`, `./designmd`, `./picker`, `./tokens`) never import
`@gladoffice/artboard`, so the styles can be used without the editor
(`tests/data-closure.test.ts`); only the engine (`./engine`, `./engine/blank`,
`./designmd/import`) applies a style to an artboard document. `./picker/pictures` (plain
JavaScript, for Node scripts too) names a style picture's file from its row of
`stimuli/manifest.json`, `img<N>-` in front on picture site N (`stylePictureFile`,
`stylePicturesByStyle`; docs/spec/architecture.md, Pictures site → img2).

Licence: Apache-2.0 (`LICENSE`); `data/bans.json` and the base fragments are adapted from
Apache-2.0 and MIT sources (see NOTICE); pictures are CC0-1.0 and live outside the repository.
