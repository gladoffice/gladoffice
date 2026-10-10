<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs source-format entry points

This work remains provisional while production 6b acceptance is environment-blocked.
Filename extensions select docx/docm/dotx/dotm, txt, md/markdown or html/htm,
case-insensitively. MIME metadata follows the extension. Conflicting OOXML main
content types are rejected. Macros are opaque preserved parts, never executed.
Templates retain their identity on open/save/recovery. Explicit copies get new IDs.
Clean saves are exact; edited archives use the existing engine and retain macro
payloads, relationships, main content types and unrelated parts.

Save As under the existing shell contract is a same-format rename. Cross-format
Save As needs a destination selected before serialization, which the shell cannot
yet supply. Do not advertise that absent capability.

Markdown reuses its existing native session and shared converter. Plain text uses
the same guarded session with literal paragraphs, preserving UTF-8/UTF-16, BOM,
line endings, empty lines and Markdown-looking punctuation. Unrepresentable edits
fail with diagnostics and no replacement bytes. HTML reuses shared HTML/Markdown
conversion for its semantic subset, with explicit normalization and styling/media
warnings. Input is parsed inertly; scripts and remote resources never execute or
load. Clean HTML remains exact. Edited output is standalone semantic HTML, not a
pixel-faithful page reproduction. Unsupported content must never disappear silently.

Capturing bytes does not acknowledge saving. Matching exact-byte receipts adopt a
baseline; cancellation leaves it alone, later edits remain dirty. Superseded opens,
source changes, disposal and aborted conversion cannot publish output. Recovery
retains the source extension. Source/visual editor choice remains shell-owned;
Code & Text remains available and is not silently displaced.

The doc/odt/rtf consumer requires an injected converter, cancellation signal and
explicit diagnostics. Without it these formats fail explicitly. Import validates
DOCX; export validates the requested family. No second LibreOffice or RTF engine
is created. Runtime, deployment, fidelity corpus, licensing and production provider
injection remain Claude-owned dependencies.

Acceptance criteria:

- `Docs formats resolve source extensions and MIME types without guessing unknown files`
- `Docs OOXML families preserve main content types and macro parts after editing`
- `Docs formats reject mismatched OOXML main content types`
- `Docs text sessions preserve literal text, encoding, empty lines and edited reopen`
- `Docs text sessions refuse unrepresentable edits without replacement bytes`
- `Docs HTML sessions preserve clean bytes and report semantic conversion limits`
- `Docs browser entry preserves source-format identity through save and copies`
- `Docs legacy converter consumer refuses unavailable, invalid and aborted output`
- `Docs legacy converter consumer retains diagnostics and guards source identity`

## Shell format routing

The shared registry routes docm, dotx and dotm extensions and their standard MIME
types to Docs alongside docx. The file picker includes those extensions. Plain
text, Markdown and HTML keep the existing Code default; visual Docs choice
requires explicit shell integration. Missing legacy converters are not advertised.

Saving an already-serialized Word family file to a picked name with another
extension is rejected before createWritable. Renaming bytes is not format
conversion; this protects macros and template identity until explicit target
serialization exists. Matching extensions are case-insensitive.

Desktop launch argument filtering and declared file associations include all four
Word families. Native routing tests verify upper-case extensions and existing
files; installing associations on each operating system remains platform QA.
