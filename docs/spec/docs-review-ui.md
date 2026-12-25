<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Review UI

The Review ribbon and Comments and Compare panes render in Svelte. Temporary React
mount adapters preserve the existing editor root's entry points; the Svelte graph
uses the framework-free Docs core and existing translations. Review operations,
comment anchors, revision tracking, comparison parsing and undo retain their
existing authority. No provider request is introduced by this migration.

Review preserves proofing, translation, comment commands, revision display modes,
accept/reject current or all, navigation, comparison and protection. AI controls
retain the host's provider visibility gate and whole-document rewrite consent;
a range selection uses the existing selection prompt. Read mode and protection
block mutations, comments-only restrictions permit comment mutations, and forced
tracking blocks toggling or accepting/rejecting revisions. Open menus recheck those
conditions before dispatch. Display, navigation, comparison and protection remain
available as appropriate for a loaded document. Compare parses the chosen file in
the parse worker (the UI thread stays responsive) and drops its result when the
document was replaced meanwhile.

The menus of Accept and Reject name the changes the editor does not list, with their number:
"Also in: headers (2), footnotes (1)". Accept All and Reject All settle them
(docs-word-fidelity.md, 10), so they are open for a file whose only changes are there.

Comments preserve drafts while switching any of the 21 UI languages. New comments,
replies and edits trim submitted text and support Control/Command+Enter and Escape.
Resolving a thread first saves its pending nonempty edit; deleting its comment or
thread cancels that edit. Resolved threads stay collapsed by default, with a toggle
and navigation-triggered reveal. Clicking a thread scrolls to and highlights all
of its document anchors. Navigation scrolls only on a new focus request. Existing
composers cannot mutate after permissions change. Comparison preserves added,
removed and changed paragraphs, collapsed unchanged runs, counts, empty paragraphs,
identical-document feedback and close.

Comments accepts an optional `anchorRoot` for its owning editor DOM. When supplied,
anchor summaries, scrolling and highlighting stay inside that root, even when
another mounted editor uses identical comment IDs. An explicitly null root means
there are no available anchors; it never falls back to another document. The
temporary legacy adapter retains the document-wide lookup only when the prop is
omitted. Editor roots pass `editor.view.dom` (or null while unavailable), and a root
change updates summaries and subsequent navigation without losing comment drafts.
Comment dates are formatted in the UI language.

Deleting a comment (one thread, or Delete All) is one undoable step for its anchor and
its body: Undo lists the comment again at its place and saves it, Redo removes it again.
The bodies of deleted comments are kept until another document opens.

Acceptance criteria:

- `shows comment dates in the UI language`
- `a deleted comment comes back with Undo, and stays through save and reopen` (E2E,
  `e2e/web/docs-review.spec.ts`), and `reconcileDeletedComments`
  (`apps/docs/tests/comment-delete-undo.test.ts`)

- `Docs Svelte Review dispatches comment commands and revision menus`
- `Docs Svelte Review names the places beside the text that hold changes, and Accept All is open for them alone`
- `Docs Svelte Review rechecks read-only protection and forced tracking in open menus`
- `Docs Svelte Review retains menu focus across all UI languages`
- `Docs Svelte Review preserves selection and whole-document AI consent`
- `Docs Svelte Review keeps revision summaries readable and gates comment targets`
- `Docs Svelte Comments creates replies and preserves drafts across all UI languages`
- `Docs Svelte Comments retains reply and edit focus across languages and cancels with Escape`
- `Docs Svelte Comments does not submit a reply after permission or target removal`
- `Docs Svelte Comments commits edits before resolve and cancels deleted drafts`
- `Docs Svelte Comments blocks stale composers after permissions change`
- `Docs Svelte Comments reveals focused resolved threads and follows document anchors`
- `Docs Svelte Comments isolates anchors between editors with overlapping comment IDs`
- `Docs Svelte Comments follows root changes without losing drafts or using unrelated anchors`
- `Docs Svelte Compare renders changes unchanged runs and identical results`
- `Docs Compare parses off the UI thread and drops a result for a replaced document`
- `Docs Review comments and tracked changes persist through save and reopen`
