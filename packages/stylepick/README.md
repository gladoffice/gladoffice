<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/stylepick

Visual styles for every GladOffice document and template: the style catalogue (1,085
styles with names, briefs and search keywords), its category tree and facets, the item
libraries (colour, fonts, lines, shapes, layout, motion, texture, ornaments, icons, charts,
photo treatment) and the pure engine that applies a style to a document. The catalogue and
the design core come from byeskills, with their history. See
[docs/spec/stylepick.md](../../docs/spec/stylepick.md).

- `bun run --filter @gladoffice/stylepick validate` checks the data.
- `bun run stylepick:vocabulary` writes the template style vocabulary
  (`packages/templates/styles/`) from `data/`.

Licence: MIT; `data/bans.json` and the base fragments are Apache-2.0 (see NOTICE); pictures
are CC0-1.0 and live outside the repository.
