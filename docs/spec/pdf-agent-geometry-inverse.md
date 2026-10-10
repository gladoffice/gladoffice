<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF agent selective geometry inverse

Paper-size changes stage through the existing native `scalePagesToPaper` operation.
Original top-level objects receive saved private identity marks. The receipt retains
exact native before/after snapshots and only annotation properties changed by scaling.
Undo never applies a reciprocal page transform or overwrites the whole document.

Undo preflights original page identity, boxes, every original object (including
resources, clipping, transparency and Forms), and affected annotation properties.
Missing, ambiguous, edited or unsupported targets fail before adoption. Original
objects are restored at current slots; later independent objects, annotations,
resources, pages, page order and rotations survive. Changed appearance conflicts
reject rather than replacing later work. Encrypted structural rewriting fails closed.
The caller owns permission/cancellation checks, reservations and guarded adoption.

Acceptance test names:

- `geometry inverse preserves later object slots, resources, annotations and rotation`
- `geometry inverse restores changed annotation geometry and default appearance only`
- `geometry inverse rejects edited or ambiguous original objects before returning bytes`
- `geometry inverse composes repeated scales without losing later manual work`
- `geometry inverse restores native clips, transparency and object geometry after save and reopen`
- `geometry inverse rejects changed boxes and annotation geometry before returning bytes`

Focused backend tests do not establish adapter, browser or milestone acceptance.

## Resource and work budgets

Snapshots use the original native resource context. The inverse rebuilds only
current affected page content, copying exact used resource graphs into fresh,
collision-free names while retaining existing page resources. Signed or encrypted
structural rewrites reject before adoption; they never silently invalidate a
signature or remove protection. Later changes to the same appearance/geometry are
conflicts; unrelated annotation dictionary properties are retained.

Each transaction caps native captures at 1024 and estimated save/open/save copying
at 512 MiB. Source snapshots and individual retained object resources are capped at
32 MiB; geometry receipts at 64 MiB. Known dense work is rejected before staging,
and actual captures recheck the budget. Cyclic references use bounded traversal;
excessive graph depth, node count and unresolved content references fail closed.
A 32-object page sanity test verifies exact saved pixels within this bounded path.
These limits are explicit current capability limits, not completed dense-document
or signed/encrypted geometry parity.

Technical identity marks from agent object, decoration anchor and redaction object
or result families do not change the visual-content fingerprint. Only exact known
prefixes followed by a canonical hexadecimal UUID and BMC, with the matching EMC,
are ignored. Snapshots preserve those marks. Duplicate family identities reject;
semantic decoration marks and adversarial near-prefix marks remain significant.
Acceptance: `ignores technical cross-tool identity marks in fingerprints while preserving saved marks`.
