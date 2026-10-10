<!-- SPDX-License-Identifier: Apache-2.0 -->

# Selective PDF graph inverse

Page-sequence and redaction inverses share a detached canonical-object overlay.
Capture retains bounded original and acknowledged bytes plus explicit ignored
object/key scopes. It never adopts an old document wholesale. Current dictionaries
are patched only at changed keys. Reference-array membership is restored using
surviving original anchors, retaining later unrelated references in current order.
Non-membership values, changed streams and reused object identities require an
exact acknowledged match before restoration. Missing original annotation, field,
page and resource nodes are rehydrated at their original object numbers.

Preflight is atomic and does not mutate its current input. New incoming references
to tool-created structural objects, changed restored dependencies, duplicate array
identities and ambiguous membership order reject. Page/catalog hierarchy boundaries
remain current; domain callers separately own page order and native content. Signed
or encrypted input and bounded graph/resource exhaustion reject before adoption.

Required saved/reopened tests cover removed widget/field restoration with a later
independent widget, conflicting edits to the same field, object-number reuse,
new incoming references, cyclic graph traversal, preserved current metadata and
input immutability on success and failure.

`reserveAgentGraphIdentities(before, after)` must run before adopting a compacted
removal. It writes a fresh harmless catalog-reachable high-water object above both
original and current object-number ranges. PDFium otherwise reuses retired resource
numbers when the user adds a new field. The sentinel contains only its type/version,
not removed strings, streams, annotations or fields. It survives native save/reopen;
the graph inverse ignores its technical catalog property and preserves the current
reservation. Consumers capture the acknowledged reserved output afterward.

`ignoreObjects` suppresses delta patches only. Required removed annotation/resource
dependencies still rehydrate. A restored dependency whose existing before/after
version differs in a separately-owned ignored object is an explicit unsupported
conflict; omission must never produce a dangling reference or wrong appearance.

Unrelated surviving membership entries may be manually deleted: compare only the
relative order of surviving original anchors. Only actual tool-created removal
targets must remain present. Restore removed entries before the next surviving
original entry; otherwise insert after the nearest surviving previous original
entry, or before all later additions when no original anchor survives. This retains
later additions' stacking above a fully restored original annotation group.
Missing owner/container dictionaries still conflict; reconstructing an entire
manually removed field container is not claimed by this primitive.

Indirect membership arrays obey the same selective restoration rules as direct
arrays. Classification requires all incoming references to use Annots, Fields,
Kids or CO. Other indirect reference arrays, including mixed-use arrays, require an
exact acknowledged match rather than treating arbitrary resource/function arrays
as reorderable memberships. Only actually restored member dependencies are checked;
later edits or deletions of unrelated surviving members remain current.

Created nonterminal fields and indirect AcroForm containers are classified through
the Fields/Kids hierarchy even when they have no local FT, Type or Subtype. Their
later edits or incoming references must not disappear during membership removal.
New appearance/resource nodes reached through changed values being discarded also
require their acknowledged state; merely matching the parent reference is not
sufficient when the referenced stream was manually edited later. Reuse of unchanged
resources remains allowed.

When an original dependency is a Resources dictionary or one of its standard named
resource-category dictionaries, later added names are retained. Every acknowledged
entry must still match, and original fonts, XObjects, graphics states and appearance
streams are traversed and checked separately. This allows a later page to add a new
font to a shared inherited dictionary without changing the restored page's original
font mapping or overwriting the new font.

Native regeneration may also prune an unused old resource name after its page was
deleted. Restore that missing name alongside current names, but reject an existing
name rebound to a different resource. Unreferenced unchanged nonstructural resources
that a later canonical save garbage-collected may be rehydrated at their retired
identities; existing or referenced conflicting objects and missing structural/field
owners still reject. Saved pixels on both original and later-edited pages must match.

A dependency container already patched by another inverse delta is not exempt from
validation. Compare and merge its original resource mappings into the detached
post-inverse overlay, then traverse its original dependencies. Later rebinding or
editing an original font must conflict; a pruned original name must be restored
alongside the inverse patch and unrelated later resource names.
For a patched ordinary dependency, its post-inverse value and stream must match the
original dependency before traversal. Checking only changed keys could otherwise
miss a later edit to an unchanged property of the same original font or appearance.
