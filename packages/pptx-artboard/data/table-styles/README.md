<!-- SPDX-License-Identifier: Apache-2.0 -->

# Built-in DrawingML table style source data

## Microsoft definitions

`base-styles.xml` contains the 15 base `a:tblStyle` definitions from
[MS-OE376 section 2.1.1343](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/d1f27e91-0523-459b-bc14-ba61b29e95e6),
last published 2022-08-16, retrieved 2026-10-10. `manifest.mjs` records the same page's
74 GUIDs, names, base IDs and 59 replacement algorithms, in source order. The
source's note applies to Office 2007, SP1 and SP2.

Extraction selected the page's 74 table rows and 15 XML fragments following
"And all base built-in tblStyles are defined as follows". HTML entities were
decoded, nonbreaking spaces became ordinary spaces, and formatting whitespace was
normalized. A DrawingML namespace and table-style-list wrapper were added. The
base definitions themselves, including their empty style names, are unchanged.
Manifest names use ASCII hyphens and consistent spacing around accent names.

- Retrieved source HTML SHA-256:
  `6b91ae7b899a890cddc3a3640ee1c5b32f467bce14bd5cd17084a730bcd7619d`
- Checked-in base XML SHA-256:
  `ae0493d9fffc1635ebccae8312773717dd742405a5c4bf4fa49069e77d75456f`

Microsoft retains copyright in the XML definitions. The full relevant permission
notice is in `MICROSOFT-LICENSE.txt`, reproduced from the
[MS-OE376 documentation landing page](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/db9b9b72-b10b-4e7e-844c-09f88c972219).
It expressly permits distributing schemas and code samples, with or without
modification, as part of implementations. GladOffice's code and documentation are Apache-2.0;
that does not relicense the Microsoft XML.

## PowerPoint serialization cross-check

The published replacement descriptions need one scope clarification: preserve the
`wholeTbl/tcTxStyle` subtree during color replacement. Replacing its text color
would turn dark body text into accent-colored text for 39 styles. The correction
applies to:

- Light Styles 1, 2 and 3, Accents 1 through 6: 18 GUIDs, retain `tx1`
- Medium Styles 1, 2 and 4, Accents 1 through 6: 18 GUIDs, retain `dk1`
- Dark Style 2's three accent pairs: 3 GUIDs, retain `dk1`

The exact affected GUIDs are marked `preserveBodyText` in
`powerpoint16-reference.mjs`. No other property differs from the published bases and
replacement rules. Dark Style 2 also retains the total-row top-border color as the
Microsoft algorithm explicitly requires.

The independent comparison source is
[PPTX Studio's C8 PowerPoint serialization corpus](https://github.com/Dewiride-Open-Source/Dewiride-PPTX-Studio/blob/ed8b40a975535eed77f7f89040a805271d821e02/corpus/ground-truth/table-styles.json),
commit `ed8b40a975535eed77f7f89040a805271d821e02` (2026-09-29). Its recorded measurement
is PowerPoint 16.0 build 20326, English UI, two sessions. It attributes the 74 XML
strings to PowerPoint's own writer after enumerating the Table Styles gallery.
The repository is Apache-2.0, Copyright 2026 Dewiride Technologies; its
[NOTICE](https://github.com/Dewiride-Open-Source/Dewiride-PPTX-Studio/blob/ed8b40a975535eed77f7f89040a805271d821e02/NOTICE)
and [LEGAL.md](https://github.com/Dewiride-Open-Source/Dewiride-PPTX-Studio/blob/ed8b40a975535eed77f7f89040a805271d821e02/LEGAL.md)
separately disclose the definitions as Microsoft-generated output. The Apache
license is already included at the repository root as `LICENSE-APACHE`.

Only factual metadata and SHA-256 hashes derived from that corpus are checked in
here. No third-party scripts or full corpus are copied or executed. With the
text-color scope clarification, all 74 generated XML fragments match that corpus's
`definitions` entries byte for byte. This is a serialization cross-check against
recorded external measurements, not a claim that GladOffice ran PowerPoint or visually
validated every style.

To reproduce the independent check:

1. Download the pinned `table-styles.json` from the link above.
2. Verify its SHA-256 is
   `4d9a420bc013a41b21b797b0909d257240a422d68852a0228881011324e21613`.
3. For each GUID, hash the UTF-8 bytes of `definitions[guid]` without a trailing
   newline. Compare to `powerpoint16-reference.mjs` and the generated catalog.
4. Run the focused `builtin-table-styles.test.ts` suite. It checks all 74 hashes,
   preserves every base region, exercises every replacement rule, and validates
   the entire catalog against the repository's DrawingML schema when `xmllint`
   is installed.

## Regeneration

From the repository root:

```sh
node packages/pptx-artboard/scripts/generate-builtin-table-styles.mjs
node packages/pptx-artboard/scripts/generate-builtin-table-styles.mjs --check
```

Both commands are offline and use existing development dependencies. The browser
loads the resulting TypeScript data only; it never fetches these research sources.
