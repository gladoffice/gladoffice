<!-- SPDX-License-Identifier: Apache-2.0 -->

# Exact created-decoration inverse evidence

Created watermark/header-footer undo must compare all saved native evidence,
including blend mode, clipping, embedded fonts, resource graphs and persistent
member identities. Font name/matrix/color alone is not sufficient: review proved
a saved canonical blend-mode change could be deleted by the older fingerprint.

The normal decoration authority now accepts an optional asynchronous onPrepared
hook. It runs on isolated native staging after insertion, with manual/source
assertions before and after its await, before guarded document adoption. The AI
adapter captures bounded native snapshots and fingerprints there. Its onCommitted
callback remains synchronous and publishes the durable receipt only after real
adoption. Snapshot failure, cancellation or source replacement cannot publish
bytes/history/receipts. Signed/encrypted sources are explicitly unavailable where
exact snapshot reconstruction cannot preserve their protected envelope.

Undo compares current native member identities, order and exact normalized
resource fingerprints before removing the exact group through the existing
removeDecorationGroup authority. Later unrelated work remains; changed blend,
clip or font resources produce an atomic conflict. Missing/ambiguous identities,
unsafe structures and snapshot budget overflow also fail closed.

Regression evidence includes a guarded canonical ExtGState/BM edit, page clipping
and a saved font Encoding dependency change, all with native save/reopen
fingerprint-change preconditions. A SetBlendMode-only draft fixture was a no-op
and was replaced, not counted as proof. Tests also cover pre-adoption snapshot
failure, access revocation, source replacement and later unrelated text.
