<!-- SPDX-License-Identifier: Apache-2.0 -->

# Selective PDF page sequence inverses

This is a mandatory continuation of per-tool and whole-run undo. It does not
claim completion while the backend or adapter remains unimplemented.

The backend stages the existing native delete, blank insertion and duplicate-page
helpers. The receipt records persistent original/created page identities, original
page positions and affected object-graph relationships. Restore is a byte-producing
preflighted operation; the caller owns one guarded adoption, receipts and history.

Inserted/duplicated-page undo removes only the unchanged created page identities.
Original pages and later unrelated inserted pages retain their current content,
rotation and relative order. A manual edit on a created page, or a new external
link, bookmark, named destination, field or other relationship to a removed target,
is a conflict. It must not silently delete manual work or leave a new broken link.

Deleted-page undo restores the original page and widget/annotation identities and
its retained content/resource graph. It restores original incoming references
only when they still match the acknowledged deletion; unrelated later dictionary
properties, fields, links and bookmarks remain. Original surviving anchor order
must permit an unambiguous reinsertion. Later independent page insertions and edits
survive; removed/reordered anchors or conflicting graph edits reject before adoption.
No old document snapshot replaces current state, and page imports that remint all
original identities are not an inverse.

Acceptance test names:

- `page insertion inverse retains later manual pages, text, rotations and order`
- `page duplication inverse removes only unchanged created page identities`
- `created-page inverse rejects edited pages and new incoming references atomically`
- `page deletion inverse restores original page, widget, link and bookmark identities`
- `page deletion inverse preserves later unrelated content and field edits`
- `page deletion inverse rejects conflicting graph edits and ambiguous anchors atomically`
- `mixed page sequence inverses compose by persistent identities after save and reopen`

Signed/encrypted formats and structural/resource limits must be advertised honestly
and reject before adoption when unsupported. Saved/reopened native assertions are
required; focused backend tests do not replace adapter/runtime or browser acceptance.

Before invoking the unchanged native mutation helpers, staging materializes page
inheritance and flattens the page tree without reminting identities. This ensures a
restored page cannot silently inherit a later unrelated parent geometry/resource
edit. Created-page content comparison uses native resource snapshots with technical
identity marks normalized; page attributes and annotation graphs remain exact.
Graph preflight owns original annotation/field relationships and new incoming edges;
the domain owns page-tree rebasing and created-page content conflicts.

Equivalent explicit/default MediaBox, CropBox and Rotate forms compare by their
native effective values. A geometry inverse may materialize a default CropBox or
Rotate; that alone must not block a subsequent duplicate-page inverse in whole-run
undo. Other page attributes and annotation relationships remain conflict-sensitive.

Blank insertion accepts optional `count` (default 1), an integer from 1 through 100,
and inserts the complete group under one native preparation, conflict receipt and
shared budget. Undo removes only that unchanged group and retains manual pages
inserted within it. Reject invalid counts and a resulting page count above 1,000
before performing the insertion loop.

- `counted blank insertion uses one receipt and preserves interleaved manual pages`
- `counted blank insertion rejects invalid group sizes before adoption`
