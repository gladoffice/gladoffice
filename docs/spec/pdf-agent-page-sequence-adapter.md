<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF agent selective page-sequence integration

The mounted delete, blank-insert and duplicate tools use the existing guarded
byte-operation authority and the shared staged page-sequence backend. Native
preparation is isolated; source identity, revision, cancellation, access epoch and
manual PDF permissions remain current before adoption. Receipt publication is
synchronous at the authoritative commit point. No provider or persistence API is
introduced.

Blank insertion retains the catalog's count of 1–100 pages in one staging
transaction, shared native-copy budget and receipt. Duplication retains source
order and inserts after the last selected source page. Every successful receipt
uses the backend's selective page/graph inverse, never a whole-file replacement.

Acceptance tests:

- Deleting a page restores its original persistent identity, text, widget and
  graph references while preserving later manual pages, fields and rotations.
- Inserting several blank pages or duplicating selected pages removes only the
  unchanged created identities; later original-page edits and manual pages stay.
- Editing a created page or adding an incoming reference causes an atomic
  conflict, with the current file and history unchanged.
- A run containing multiple page-sequence operations can undo them together in
  reverse receipt order while retaining unrelated later manual edits.
- A single receipt inverse preserves another still-applied page-sequence receipt
  and unrelated later manual rotation.
- A five-operation run combines duplication, nonoverlapping header creation,
  resize, exact text redaction and deletion; whole-run undo restores the original
  pages while retaining later manual pages, fields and rotation.
- Centered decoration that geometrically overlaps the redacted phrase is not an
  unrelated scope: native rectangle redaction can remove its characters too.
  Exact saved-output scope verification must refuse that operation before live
  adoption. A disposable native diagnostic proves the overlap rather than
  weakening the scope assertion to make the composition test pass.
- Staging failure, source replacement, permission revocation or provider
  cancellation cannot publish bytes or an undo receipt.
- Signed/encrypted sources do not advertise these exact-rewrite capabilities,
  even when a caller supplies a modify permission override.

The backend's explicit unsigned/unencrypted security gate, 32 MiB input cap,
1,000-page cap, graph/object budgets and exact conflict rules still apply. Those
limits are product capabilities, not test-environment failures. Actual saved
bytes are reopened in the adapter regressions. Full mounted browser and provider
acceptance remain separate gates.
