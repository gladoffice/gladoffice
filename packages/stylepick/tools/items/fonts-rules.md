<!-- SPDX-License-Identifier: Apache-2.0 -->

# Rules for the font pairing library

`data/items/fonts.json` is an array of about 300 options in the `ItemOption` shape
(`src/items/types.ts`): `id` (kebab case, describes the pairing, for example
`playfair-inter` or `editorial-serif-1`), `name` (`en` and `zh`: a short label a designer
would give the pairing, for example "Classic editorial", and its Chinese equivalent), `suits`
(`temperament` scores −2…2 on the axes of `data/temperament.json`, `categories` level-1 or
level-2 ids of `data/taxonomy.json`), and `values`:

```ts
{ heading: Face; body: Face; accent?: Face; scripts: Record<Script, { heading: Face; body: Face }> }
// Face = { family, weight }; Script = zh-Hans zh-Hant ja ko arabic hebrew devanagari thai cyrillic greek
```

1. Only families of the GladOffice font catalogue, with weights they have and the subsets
   their script needs (`tools/items/check-fonts.ts` enforces it; `bun tools/validate.ts`
   must report 0 errors).
2. Start with the twelve byeskills voices (once `data/voices.json`, deleted with the taste-test
   engine on 2026-11-28; Latin `display` = heading,
   `body` = body), one option each, replacing families missing from the catalogue (for
   example Alegreya Sans, Gloock, Big Shoulders Display, Silkscreen) by the nearest catalogue
   family of the same category and character.
3. Then pairings across the catalogue: serif headings with sans bodies, sans headings with
   serif bodies, display headings with neutral sans bodies, handwriting or brush headings
   with calm bodies, slab headings, condensed headings, rounded, geometric, grotesque,
   humanist, old-style, didone, monospace accents for technical looks, pixel and retro
   display faces for game and internet looks. Each pairing has clear contrast (category or
   weight) and the heading must suit headings. Prefer popular families (low `popularity`),
   but include character faces the styles need (for example art deco, Victorian, brush,
   blackletter, typewriter if the catalogue has them).
4. `accent` only where a third face adds something (a script or monospace accent).
5. Fill all ten scripts for every pairing. For CJK pick by CJK style class (`cjkStyleOf`):
   song for serif and old-style headings, hei for sans headings, kai or calligraphy for
   handwriting and brush, round for rounded faces, decorative for display faces where one
   exists; bodies are song or hei. For arabic, hebrew, devanagari, thai, cyrillic and greek
   pick families with that subset whose category matches the heading and body as closely as
   the catalogue allows; reusing a family across pairings is expected.
6. `suits.temperament`: what the pairing feels like (for example a didone heading:
   maturity −2, intensity +1; a rounded pair: maturity +2, sweetness −1; pixel: era +1,
   nature +2). `suits.categories`: one to four ids where the pairing is the natural choice
   (for example `graphic-design/modernist-graphic` for a Swiss grotesque pair).
7. Ids unique; the file is JSON with indent 1 and a final newline.
