# PDF agent selective redaction inverse

Status: implemented in the shared PDF adapter with native saved/reopened and
mock-provider runtime tests. Full browser/provider and P15–P18 acceptance remain
provisional.

## Authority and scope

`prepareRedactionInverse(bytes, { pageIndex, quads, text? }, password?, assertCurrent?)`
opens an isolated native document, rejects pending manual redactions, and calls
existing `markTextRedaction` and `applyRedactions` with rasterization disabled.
The adapter derives quads from its exact captured selection or unique bounded
text target and passes only that source-validated phrase as sensitiveTerms.
No selection is expanded, no provider/file lifecycle is reachable from the
executor, and caller authority is checked after every native snapshot await.
Live adoption remains guarded `runBytesOp` with synchronous committed receipts.

For exact text targets, the helper also records all unselected visible Unicode
characters and native positions. Saved output is reopened and checked against
that evidence before adoption. Selecting only `f` in an inseparable `fi` glyph
fails without changing file/history/receipts; selecting the complete glyph works
and preserves unrelated character positions. No-effect native redactions fail.

## Content and graph inverse

Original page identity, crop/media geometry, native object families, saved native
content/resources, post-operation result identities and relative order are
captured. Unchanged original objects serve as anchors, not owned content. Restore
preflights changed object fingerprints and original order, then rebuilds the page
from saved changed objects plus current unrelated objects. Later manual content,
notes, rotation and edits to untouched siblings remain intact. Resource graphs,
clipping and alpha use the shared native snapshot writer, not pointer transfer.

One-to-one result identities survive both mutation and restoration. Independent
per-tool inverse order and reverse-order overlapping operations retain future
receipt identities. Later technical identities are merged only when mapping to
one original object is unambiguous; incompatible identities conflict atomically.

The shared graph inverse restores only changed dictionary properties and reference
memberships. Removed annotations, linked reply threads and shared field/widget
graphs retain original identities, while later unrelated notes, fields and
membership removals are preserved. A harmless live high-water object reserves
retired numbers so later native allocation cannot reuse a removed identity. It
contains no redacted values or content. Missing, reused or changed dependencies,
new incoming relationships to removed tool output and changed owned appearances
conflict before any bytes are adopted. Native content streams are domain-owned;
annotation appearance resources remain checked graph dependencies.

## Explicit limits

- Encrypted and signed documents are not advertised. Canonical reconstruction must
  not silently drop encryption or invalidate signed byte ranges.
- Entire missing owner/container dictionaries, unsupported changed shared
  dependencies, malformed identities, replaced pages, overlapping edits and
  unsafe resources fail closed. Ordinary unrelated edits are not rolled back.
- Snapshot work uses one transaction-wide budget and retained receipt material is
  capped at64MiB. Graph inputs are capped at32MiB each.
- Rectangle-only native no-ops are rejected; these text tools do not claim vector
  area-redaction support. Inseparable partial glyph selections are unsupported.
- No browser/full-product milestone is inferred from engine or mock-provider tests.

## Evidence

Tests cover exact removed/restored saved text and pixels, later object/note edits,
untouched-sibling recolor, alpha resources, result order and identity conflicts,
independent and overlapping receipt order, shared widgets across pages, nested
reply restoration, source/permission drift with no adoption, exact phrase cleanup,
Unicode/ligatures, protection refusal, and actual shared-provider runtime selective
undo. The original character-quad annotation loss is separately fixed and
specified in `pdf-redaction-text-scope.md`.
