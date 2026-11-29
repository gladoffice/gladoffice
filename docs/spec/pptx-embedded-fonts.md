<!-- SPDX-License-Identifier: Apache-2.0 -->

# PPTX embedded fonts

`packages/pptx-artboard/src/embedded-fonts.ts` owns Slides font-container
adapter. Upstream engine code remains unchanged. The binary layout and processing
order follow Microsoft's [EOT submission](https://www.w3.org/submissions/EOT/),
sections 3 and 4.4.

## Decoder

`decodeEmbeddedFont(bytes: Uint8Array): Uint8Array | null` returns independent,
single-face sfnt bytes (TrueType, including the legacy `true` signature, or OpenType
with CFF outlines). Bare sfnt parts are accepted too. Collections are not single
faces and are unsupported.

- Read little-endian EOT versions `0x00010000`, `0x00020001` and `0x00020002`.
  Validate the file length, magic, font-data size, string lengths and padding.
  Walk the version-specific fields, including root strings, signatures and EUDC
  data, rather than trusting a font-looking suffix. Return the primary font only.
- The 2.2 root-string checksum must match. EUDC font data is bounded and skipped;
  merging an EUDC face is outside this adapter's scope.
- De-obfuscate font data when flag `0x10000000` is set by XORing each byte with
  `0x50`. This happens before any decompression and never changes the input.
- MTX flag `0x4` invokes the separate [MicroType Express decoder](pptx-mtx.md)
  after XOR removal. Validate its reconstructed sfnt before returning it. Invalid
  or unsupported compressed fonts return null, even if their input bytes happen
  to resemble sfnt data. Never pass compressed bytes off as a decoded font.
- Validate the sfnt signature, table-directory extent and table ranges. Do not
  claim to replace a browser font sanitizer or enforce font licensing through
  binary decoding. There is no font registration, installation or network access.
- Truncated, malformed and unsupported input returns null without throwing.

## Presentation import

`importPptx` additionally returns `fonts: EmbeddedFont[]`, always an array. Each
face has `family: string`, `bold: boolean`, `italic: boolean`, and
`bytes: Uint8Array`. The family comes from `p:font/@typeface`; the style comes from
the `regular`, `bold`, `italic` or `boldItalic` relationship, not a guess from the
font filename or font weight. Missing styles are not synthesized.

Resolve only internal font relationships on `ppt/presentation.xml`. Missing,
external, non-font and undecodable parts are skipped independently, preserving
other usable faces. Only the exact OOXML Transitional and Strict font relationship
types qualify; an unrelated vocabulary with a `/font` suffix does not. Font family
names decode XML numeric character references as well as named XML entities.
Read-only extraction does not edit archive bytes. Returning
faces does not add them to the artboard model; the deck's embedding setting does
(`embedTrueTypeFonts`, `saveSubsetFonts` and the list's families become `doc.fonts`,
`readFontEmbedding`; docs/spec/font-embedding.md, 1), and the faces become the deck's stored
faces (`storedFaces`, `packages/artboard/src/fonts/deck-fonts.ts`), which a save with
embedding on writes back (`embedPptxFonts`, `packages/artboard/src/pptx/embed-fonts.ts`).
MTX support has the version and resource boundaries documented in its own
specification.

A large compressed (MTX) face takes seconds to decode, and an editor frame shares the
tab's thread. So the import takes an optional `decodeFonts`, which receives the faces as
stored and returns the decoded ones. Slides and Design run the whole import in a worker
(`importPptxOffThread`, `packages/pptx-artboard/src/pptxImport.worker.ts`; quality.md, Long
actions › Saves and opens off the page), which decodes the faces there and transfers their
own copies back; where there is no worker the import, decode included, runs on the page.

**Drawing with them** (`packages/artboard/src/fonts/deck-fonts.ts`): when the new
Slides opens a deck, each returned face is registered from its bytes with the
browser's `FontFace` API under the deck's family name, bold and italic as their own
faces; nothing is fetched or installed. A face the browser rejects is skipped. An
embedded family wins over the app's own faces: it is not loaded as a hosted or
metric-compatible font, and the missing-font notice does not list it. Each document
runs in its own frame, so its faces end with it. The PDF export draws text in an
embedded face as part of the page picture, not as PDF text.

## Acceptance tests

- `deck fonts register as faces of their families, bold and italic apart`
- `a deck font the browser rejects is skipped`
- `an embedded family is neither loaded nor listed as missing`
- `a deck's embedded font draws its text` (E2E)

- `an EOT built from the repository TTF decodes back to the same bytes`
- `all supported EOT versions locate the font after variable metadata`
- `obfuscated EOT decodes without changing the input`
- `bare single-face sfnt data decodes from a nonzero byte offset`
- `corrupt input returns null without throwing`
- `compressed bytes are not mistaken for an uncompressed font`
- `compressed EOT reconstructs TrueType glyphs after optional XOR removal`
- `import decodes compressed embedded fonts with their declared styles`
- `import returns every declared embedded face with its family and style`
- `bad font relationships do not discard other embedded faces`
- `a presentation without embedded fonts returns an empty font list`
- `font families decode numeric XML character references once`
- `import hands the stored embedded fonts to a supplied decoder, off the import thread`
- `decodes in a worker and leaves the stored bytes usable`
- `decodes on the page without a worker, or when the worker fails`
- `font relationships use the exact Transitional or Strict vocabulary`
- `embedded font extraction leaves an unchanged package byte-identical`

Tests construct EOT containers around the existing Carlito TTF and minimal PPTX
archives in memory, plus real LZCOMP/CTF payloads from the MTX test-only encoder.
No binary fixture or copied implementation is introduced.

The two original-release EOT fonts documented in [MTX verification](pptx-mtx.md)
also pass through this complete EOT decoder, including generated XOR-obfuscated
variants. The decoded outputs match the pure MTX results, and FontTools verifies
all 391 Font Awesome and 279 Glyphicons glyphs, instructions and checksums. This
checks container/decompression integration without claiming browser registration.
