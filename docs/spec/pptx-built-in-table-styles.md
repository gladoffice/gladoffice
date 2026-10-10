<!-- SPDX-License-Identifier: Apache-2.0 -->

# PowerPoint built-in table style definitions

## Source and scope

The adapter supplies all 74 DrawingML built-in table style IDs listed in
[Microsoft MS-OE376 section 2.1.1343](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/d1f27e91-0523-459b-bc14-ba61b29e95e6).
The same primary source supplies 15 complete base `a:tblStyle` definitions and the
59 color-replacement rules used to derive the other definitions. ECMA-376 defines
the XML vocabulary; the Microsoft implementation note defines this preset catalog.
The published note covers Office 2007. The generated catalog is independently
cross-checked against all 74 serialized definitions recorded from PowerPoint 16.0
build 20326, with one documented text-color substitution clarification. This does
not claim that GladOffice ran PowerPoint or pixel-validated every preset.

The source data keeps the base XML and the full ID/name/base/replacement manifest.
A deterministic, offline generator emits a browser-safe TypeScript catalog. It
preserves theme references, ordered color transforms, table background and effect
references, fills, line references and line attributes, text styles, all supplied
banding and edge regions, and corner overrides. It does not approximate the
presets with fixed colors or use the existing engine's family fallback.

Dark Style 2 substitutions are region-sensitive: the header uses the paired accent,
other parts use the primary accent, and the total row's top border retains `dk1`.
Dark Style 1 Accent 1 and Medium Style 3 Accent 1 have their own source bases; they
must not be derived from the corresponding monochrome style. Whole-table text
colors are preserved during color replacement: the serialized PowerPoint corpus
confirms this clarification for 39 styles. Exact per-GUID hashes, the affected GUIDs,
source commit, attribution and reproduction instructions accompany the data.

## API

`packages/pptx-artboard/src/builtin-table-styles.ts` provides:

- `BUILTIN_TABLE_STYLES`: immutable `{ id, name, xml }` entries in Microsoft catalog order.
- `getBuiltinTableStyleXml(styleId)`: a complete `a:tblStyle` fragment or `undefined`;
  GUID lookup is case-insensitive and accepts surrounding whitespace.
- `builtinTableStyleListXml(styleIds?)`: a namespace-qualified `a:tblStyleLst`;
  omitted IDs select all presets, explicit IDs select unique known presets in the
  supplied order, and unknown IDs are omitted.

Definitions retain scheme colors for the importing deck's theme. The table-style
import adapter chooses an embedded custom definition where appropriate, applies
conditional regions according to the six table flags, and applies direct cell
formatting last. Runtime lookup does no file or network access. Custom style IDs
must never be assigned a made-up preset definition.

## Reproduction and attribution

The data directory records the exact Microsoft source, retrieval date and hashes.
Microsoft's Open Specifications copyright permission allows distributing these
schema/code samples in implementations, with or without modification. The copied
base definitions retain their Microsoft attribution and permission notice rather
than being relicensed as GladOffice code. GladOffice's generator, API and tests are Apache-2.0.
No LibreOffice implementation is copied.

Run `node packages/pptx-artboard/scripts/generate-builtin-table-styles.mjs` to
regenerate the catalog, or append `--check` to detect stale output. The generator
requires only checked-in data and the existing development dependencies.

## Acceptance criteria

- `contains exactly the 74 published style IDs with unique XML definitions`
- `regenerates the checked-in catalog without network access`
- `retains every base style region and all theme references`
- `applies all 56 ordinary color replacements while preserving body text`
- `matches all 74 independently recorded PowerPoint 16 XML hashes`
- `validates all 74 generated definitions against the DrawingML schema`
- `keeps distinct accent bases for Medium Style 3 and Dark Style 1`
- `uses paired Dark Style 2 accents while preserving the total-row border`
- `retains Medium Style 2 fills, text, banding, and border geometry`
- `retains themed fill, line, and effect references and explicit no-fill overrides`
- `looks up GUIDs case-insensitively and leaves unknown styles undefined`
- `emits a valid table-style list with deterministic subset ordering`
- `rejects malformed, duplicate, missing-base, and unsupported source records`

Import/export behavior and the six flags are covered separately by the table-style
round-trip tests. A generated data catalog alone does not establish renderer parity.
