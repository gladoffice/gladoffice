<!-- SPDX-License-Identifier: Apache-2.0 -->

# Picture recolour effects

An image may carry `ImageElement.recolor`, a discriminated union:

- `{ kind: 'grayscale' }` for `a:grayscl`;
- `{ kind: 'duotone', colors: [string, string] }` for the two resolved colours in
  `a:duotone`, in source order (black and white input endpoints);
- `{ kind: 'biLevel', threshold: number }` for `a:biLevel`, with a threshold in 0..1;
- `{ kind: 'clrChange', from: string, to: string, useA: boolean }` for `a:clrChange`.

Colours are resolved `#rrggbb` or `#rrggbbaa` values, as elsewhere in the import.
Grayscale remains distinct from a black-to-white duotone. `useA` defaults to true
when absent in the source, as specified by `CT_ColorChangeEffect` in the repository's
DrawingML schema. True compares and replaces alpha; false compares RGB only and
preserves each source pixel's alpha. See [Microsoft's Office implementation note](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/bda9479c-a102-4807-9008-14549fb40e2d).

The pure `recolorFilter(recolor): string` (in `packages/artboard/src/utils/recolor-filter.ts`,
re-exported by `packages/pptx-artboard`) returns a complete SVG `filter` without an id.
The renderer assigns a unique id and applies it to the picture: on the page, an inline
SVG holds the filter beside the picture and the picture's CSS `filter` points at it
(before its brightness and other adjustments), so the PDF and image exports, which
picture the page, keep it; the SVG export puts the filter in its `defs` and the
`image` refers to it.
An absent or invalid effect returns an empty string. All filters use sRGB and stay
within the picture bounds. Grayscale and duotone use the existing renderer's
0.299/0.587/0.114 luminance weights and preserve image alpha. Duotone interpolates
RGB between its two colours by luminance; its colour alpha is retained in the model
and PPTX, while rendering preserves the source alpha, matching the existing
renderer. Bi-level maps luminance below the threshold to black and values at or
above it to white. Colour change uses a whole-pixel 8-bit channel mask, rather
than replacing matching channels independently, and then composites the matching
replacement and untouched source pixels.

Import reads the upstream resolved colours and threshold, plus the original blip
for the grayscale distinction, endpoint order and `useA`. A mixed colour-type
duotone retains its source order even when the first endpoint is brighter; the
upstream luminance sort is reversed by matching its non-theme endpoint. Export writes the corresponding blip
effect with explicit RGB colours, alpha transforms where needed, threshold in
1/1000 percent, and explicit `useA`. Element-patch save already uses the export
writer for changed images; unchanged images and their original effects retain
their bytes. The optional field needs no document schema migration.

Scope is one recolour effect per image. A source with multiple recolour effects
retains one supported effect; its complete original XML remains intact during an
untouched save. The import notes `picture.recolor` as approximate only for an effect it
could not map.

## Acceptance criteria

- `picture recolour effects import, export and import again unchanged`
- `picture recolour survives the native document format`
- `mixed-type duotone endpoints keep their source order`
- `mixed-type duotone matching distinguishes colour alpha`
- `grayscale stays distinct from a black-to-white duotone`
- `colour change defaults useA to true and preserves explicit false`
- `recolour effects survive editing and clearing a picture`
- `untouched recoloured pictures keep their original bytes when a sibling changes`
- `recolorFilter gives a grayscale matrix for grayscl`
- `recolorFilter gives a duotone ramp from its two colours`
- `recolorFilter gives a biLevel threshold with an inclusive white boundary`
- `recolorFilter gives a clrChange mask that compares complete pixels`
- `recolorFilter honours useA when matching and replacing alpha`
- `a recoloured picture draws through a filter of its own on the page`
- `the svg export recolours a picture through a filter in its defs`
- `recolorFilter rejects invalid parameters without emitting unsafe XML`

Minimal PPTX fixtures are assembled in Vitest, with no new binary fixture.
