<!-- SPDX-License-Identifier: Apache-2.0 -->

# Embedded MicroType Express font decoding

Task 2b adds a pure `decodeMtx(bytes: Uint8Array): Uint8Array | null` in
`packages/pptx-artboard/src/mtx.ts`. The caller removes the EOT header and XOR
obfuscation first. No DOM, network request, font registration or engine changes are
involved. Invalid or unsupported input returns `null`, never the compressed bytes.

## Format and implementation

The source of truth is Monotype's
[MicroType Express format, W3C Member Submission of 5 March 2008](https://www.w3.org/submissions/MTX/):
sections 2–7 and Appendix C. The OpenType
[`glyf`](https://learn.microsoft.com/en-us/typography/opentype/spec/glyf),
[`loca`](https://learn.microsoft.com/en-us/typography/opentype/spec/loca) and
[font-file](https://learn.microsoft.com/en-us/typography/opentype/spec/otff)
specifications define the reconstructed output.

- Accept MTX version 3 and validate the ten-byte header and three block ranges.
- Decode each LZCOMP block using its three adaptive Huffman trees, predefined
  7,168-byte dictionary, literals, DUP2/DUP4/DUP6, general copy commands and the
  optional run-length stage. Follow Appendix C where the prose disagrees: a set
  length bit means continuation, the long-distance threshold is inclusive at 512,
  and distance is measured from the end of the source phrase.
- Rebuild the CTF `glyf` and `loca` tables, including empty, simple, explicit-box
  and composite glyphs, all 128 coordinate triplets, initial PUSH values, Hop3/Hop4
  values and the separate instruction stream. A zero-contour record with an
  explicit bounding box retains its ten-byte TrueType glyph header; only a bare
  zero-contour record becomes an empty `loca` interval. The actual contour count
  after the explicit-box marker supports the full nonnegative signed-16-bit range.
- Decode the transformed `cvt `, `hdmx` and `VDMX` tables rather than passing their
  compressed representation into the output font.
- Preserve other table contents, rebuild aligned sfnt directory offsets, table
  checksums and the `head.checkSumAdjustment`. Reconstructed bytes need not match
  the original TTF's compression choices, padding or table ordering.
- Reject unknown MTX versions, non-TrueType/collection sfnt data, missing required
  tables, invalid table ranges, impossible references, truncated streams, unused
  instruction data and invalid reconstructed values. No partial font is returned.
- Cap compressed input, combined expanded blocks and reconstructed output at
  32 MiB; bound all counts by their format and buffer lengths. Enforce copy-window,
  source and destination bounds before copying. Glyph programs stay within the
  TrueType 65,535-byte instruction-length limit.

The TypeScript implementation is newly authored from the published algorithms;
no third-party implementation or binary font fixture is copied. The specification
is © 2008 Monotype Imaging, published under the
[W3C Document License](https://www.w3.org/copyright/document-license/).
Its code examples are reference material only. Third-party implementations such as
libeot carry their own licenses and are not vendored or silently relicensed here.

## Acceptance

Fixtures are built in tests from byte arrays and a test-only LZCOMP encoder.

- `LZCOMP decodes literals, dictionary copies and all duplicate commands`
- `LZCOMP decodes multi-symbol lengths, distances and run-length data`
- `LZCOMP rejects truncation, source underflow and output overflow`
- `MTX reconstructs simple and composite glyphs with long loca and valid checksums`
- `MTX decodes all coordinate triplet ranges and preserves explicit bounding boxes`
- `MTX restores glyph push values, hop codes and separate instructions`
- `MTX reconstructs cvt, hdmx and VDMX tables`
- `MTX rejects malformed headers, invalid CTF tables and excessive expansion`
- `MTX does not mutate its input`

## Verification status

The version-3 decoder is implemented. Nineteen generated-fixture tests cover the
acceptance cases, all 128 triplet flags, signed push values, composite transforms,
malformed hop references, all truncated MTX and LZCOMP prefixes, invalid block offsets,
run-length expansion past 32 MiB,
auxiliary-table fallbacks, overlapping compact CVT encodings, cyclic composites
and bounded expansion.

Independent interoperability was checked on 2026-10-10 using the original releases:

- [Font Awesome 3.2.1 EOT](https://raw.githubusercontent.com/FortAwesome/Font-Awesome/v3.2.1/font/fontawesome-webfont.eot)
  and its [TTF](https://raw.githubusercontent.com/FortAwesome/Font-Awesome/v3.2.1/font/fontawesome-webfont.ttf):
  all 391 glyph outlines, contour endpoints, on-curve flags and instruction programs
  match after normalizing initial PUSH operations. Decoded output is 131,700 bytes.
- [Bootstrap 3.3.7 Glyphicons EOT](https://raw.githubusercontent.com/twbs/bootstrap/v3.3.7/fonts/glyphicons-halflings-regular.eot)
  and its [TTF](https://raw.githubusercontent.com/twbs/bootstrap/v3.3.7/fonts/glyphicons-halflings-regular.ttf):
  the same checks pass for all 279 glyphs. Decoded output is 74,020 bytes.
- FontTools 4.61.1 independently parses both outputs. Every emitted table checksum
  and the whole-font checksum are valid. Untransformed tables match their source
  TTFs except `name`, which the source EOT producer can rewrite. Computed simple-glyph
  bounding boxes match the outline extrema; original TTF boxes can be looser.
- The independent [LZCOMP compatibility vectors](https://github.com/anthrotype/lzcomp/tree/master/tests/data)
  for `quickfox` and `zeros` decompress identically to their uncompressed inputs,
  including the 262,144-byte zero sequence. These were temporary validation inputs,
  not copied source code or committed fixtures.

Reproduction: obtain the paired EOT/TTF files above, remove the EOT framing, call
`decodeMtx`, and use a separate TrueType parser to compare contour points, component
records and the initial stack plus remaining program bytes. Verify each sfnt table
checksum with the `head` adjustment zeroed and verify the complete font sums to
`0xB1B0AFBA`. Compare semantics rather than encoded glyph bytes or table positions.

The EOT SHA-256 values used were:

- Font Awesome: `a9595e5bf3b6dbbc076902b9abdea356053d69a2fe66506706de9bb39a126b8f`
- Glyphicons: `13634da87d9e23f8c3ed9108ce1724d183a39ad072e73e1b3d8cbf646d2d0407`

## Remaining boundaries

Legacy MTX versions other than 3, font collections and non-TrueType outlines are
rejected. The 32 MiB resource ceiling is deliberate; no arbitrary-size font support
is claimed. Tests exercise `cvt `, `hdmx` and `VDMX` through generated examples;
the two external icon fonts are not a comprehensive text-font or CJK corpus.
EOT framing and font registration remain separate tasks. No browser or rendering
compatibility is claimed by these pure decoder tests.
