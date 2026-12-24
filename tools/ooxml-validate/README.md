<!-- SPDX-License-Identifier: Apache-2.0; Modified by GladOffice. -->

# ooxml-validate

Schema gate for `.pptx` output, and (`validateOoxml`) for `.docx` and `.xlsx`. `validate-pptx.mjs` runs every
PresentationML / DrawingML part through Markup Compatibility preprocessing
and validates it with `xmllint` against the ISO/IEC 29500-4 (Transitional)
XML schemas in `schemas/`.

Well-formedness checks and python-pptx cannot see a second fill child in an
`a:rPr`, an `a:ln` after `a:effectLst`, or `sz="50"`; PowerPoint can, and
answers with a repair prompt that drops shapes. This tool sees them too.

```bash
node tools/ooxml-validate/validate-pptx.mjs deck.pptx                 # absolute
node tools/ooxml-validate/validate-pptx.mjs --base original.pptx edited.pptx   # only what the edit introduced
node tools/ooxml-validate/validate-pptx.mjs --json ...                # machine-readable
```

Diagram parts under `ppt/diagrams/` (data, layout, quick style, colours) are
validated against `dml-diagram.xsd`; the cached drawing part is a Microsoft
extension with no schema here and is skipped.

Requires `xmllint` (macOS ships it; Debian/Ubuntu: `libxml2-utils`).

Consumers: `packages/pptx-engine/tests/ooxml-schema.test.ts` (engine output
must validate; fixture edits must add no violation) and
`packages/pptx-engine/tests/corpus-edit-fuzz.test.ts`, which runs with `--base`
so a foreign deck's pre-existing quirks are not charged to the edit.

## Schemas

`schemas/*.xsd` are the ISO/IEC 29500-4:2016 Transitional schemas (identical
to ECMA-376 Part 4), taken from the `ref/xsd` directory of python-docx. Only
the closure the gate needs is kept: PresentationML (`pml`, `dml-main`, `dml-chart`,
`dml-chartDrawing`, `dml-diagram`, `dml-lockedCanvas`, `dml-picture`,
`shared-commonSimpleTypes`, `shared-relationshipReference`) and, for docx and xlsx
(`validateOoxml`, the Office compatibility check on save, 2026-11-03), `wml`, `sml`,
`dml-wordprocessingDrawing`, `dml-spreadsheetDrawing`, `shared-math`,
`shared-customXmlSchemaProperties` and the W3C `xml.xsd`.

Local amendments (marked `GladOffice amendment` in the file):

- `wml.xsd` and `shared-math.xsd` import the `xml:` namespace from `xml.xsd` beside
  them, so `xml:space` resolves without a network fetch.
- `sml.xsd` imports `xml.xsd` too, and its `t` (cell, rich-text run and phonetic text)
  is `CT_Xstring`, `ST_Xstring` with an optional `xml:space`. The published schema
  types `t` as a bare string, which rejects the `xml:space="preserve"` Excel itself
  writes (and the Open XML SDK reads), so every workbook with a typed-in cell failed.
- `dml-main.xsd` `CT_TextBulletSizePercent/@val` is bound to `ST_TextBulletSize`
  (the union that includes the 25000..400000 decimal form). The published
  schema binds it to the percent-string form only, which rejects every
  `a:buSzPct` PowerPoint writes.

`schemas/am3d.xsd` is the 3D model schema (`http://schemas.microsoft.com/office/drawing/2017/model3d`)
from [MS-ODRAWXML] 5.29, with the amendments listed at its top. A model lives in an
`mc:Choice`, which MCE preprocessing drops, so every `am3d:model3d` of a slide is
validated against it separately.

Calibration: 41 PowerPoint-authored decks (built-in themes and layouts)
validate clean; edited copies of them add no violation over their originals.

## MCE preprocessing

No extension namespace is treated as understood: attributes and elements in
`mc:Ignorable` namespaces are dropped, every `mc:AlternateContent` collapses
to its `mc:Fallback`, `mc:*` attributes are removed. Extension payloads in
`a:ext` / `p:ext` are `lax` in the schema and pass untouched.

**The Choice pass** (GladOffice, 2026-10-22). A part that has an
`mc:AlternateContent` is validated a second time with each one collapsed to
its first `mc:Choice` instead. Inside the Choice, every element and attribute
in a namespace these schemas do not define is taken out first (`p14`, `p15`,
`p159`, `a14`, …), so what the Choice holds in the ISO namespaces is checked:
the `p:transition` around PowerPoint 2010–2015 transitions (`spd`, `advTm`,
child order, a sound action), and any PresentationML or DrawingML a Choice
carries. A problem only this pass finds is reported under the part's name;
one both passes find is reported once.

What is still not checked, and why: the content of the extension elements
themselves (`p14:ripple`, `p14:flythrough`, `p14:prism`, `p15:prstTrans` and
its `prst` names, `p159:morph`, `p14:dur`). Their schemas are Microsoft's
[MS-PPTX] extension schemas, not part of ISO/IEC 29500; they are not in this
directory and were not found on the development machine (no `p14`/`p15` XSD
under the system, `~/.local` or `node_modules`), and validating against
schemas written from memory would gate output on guesses. With the ISO schemas
alone, keeping those elements would make every native transition fail
(`p:transition` has no wildcard child). The engine's tests pin the exact
extension XML instead (`packages/pptx-artboard/tests/motion.test.ts`,
native transitions, and `tests/review2.test.ts`). Adding the [MS-PPTX] XSDs to
`schemas/` (and their namespaces to `SCHEMA_NAMESPACES`) would make this pass
check them too.

Chart builds (`p:bldGraphic` with `a:bldChart`, `p:graphicEl` targets) are
ISO PresentationML and were already validated by the plain pass.
