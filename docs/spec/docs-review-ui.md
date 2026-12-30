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
identical-document feedback and close. Compare reads the full text of editable
tables on both sides, including unsaved edits, with tabs between cells and newlines
between rows or paragraphs. Each table remains one comparison entry.

- `Compare shows an unsaved row deletion`
- `Compare finds saved cell edits beyond the table preview`

Comments accepts an optional `anchorRoot` for its owning editor DOM. When supplied,
anchor summaries, scrolling and highlighting stay inside that root, even when
another mounted editor uses identical comment IDs. An explicitly null root means
there are no available anchors; it never falls back to another document. The
temporary legacy adapter retains the document-wide lookup only when the prop is
omitted. Editor roots pass `editor.view.dom` (or null while unavailable), and a root
change updates summaries and subsequent navigation without losing comment drafts.
Comment dates are formatted in the UI language.

The body of a comment, reply, footnote or endnote is added in the undo step of its mark, and
deleted in one step with it (a thread, or Delete All, in one): Undo and Redo take both, at their
place in the list, and nothing of an undone one is saved. A reply, a new text and Resolve are
steps of their own. A missing mark is never read as a deletion: the list keeps the comment until
a command deletes it.

An edit that deletes no commented text leaves the comment its anchor, as in Word:

- Clear Formatting takes the marks in `FORMAT_MARKS` (`caret-marks.ts`), the list the format
  painter has too. All else is content and stays: a comment, a note reference, a bookmark, a link,
  a tracked change, a field, a content control.
- A spelling correction, Replace, Replace All, Change Case and the assistant's `findReplace` go
  through `replaceText`: the new text takes the format of the first text it replaces, a link, a
  field or a tracked change that is on all of it, and every comment that covers any part of it.
- A comment over paragraphs that loses its first one, joined or deleted, stands at its last with
  its reference: in the file, in Previous and Next Comment and for the assistant. Without its
  first and its last it is saved, with its replies, at the last paragraph left between them.
- Word writes `w:date` as the writer's clock time, although it ends in `Z`, and the true time as
  `dateUtc`: a comment's in `commentsExtensible.xml`, by the durable id `commentsIds.xml` gives its
  last paragraph. We write both for a new comment (`wordTimes`), and show its `dateUtc` in the
  reader's time zone where the file has one, else its clock time (`wordDate`). The times a file
  has are written back as they are. A tracked change gets the clock time alone (`wordNow`).

Acceptance criteria:

- `shows comment dates in the UI language`
- `shows when a comment was written on the clock of its reader`
- `a comment has the clock of its writer, and one true time in every zone`
  (`packages/platform/tests/wall-time.test.ts`)
- `reads the true time Word wrote beside a clock time`,
  `a new comment joins the times of the file, which stay as they were`,
  `an edited comment keeps its times`,
  `the first comment of a file brings the parts its time needs, once`,
  `a file <without the ids, without the times> is read by its clock times, and a new comment gets its own`,
  `a time of a comment that is gone is nobody else's`,
  `a file that keeps no dates gets no true time either`
  (`packages/docx-engine/tests/glad/comment-times.test.ts`)
- `a deleted comment comes back with Undo, and stays through save and reopen` (E2E,
  `e2e/web/docs-review.spec.ts`)
- `an undone comment and footnote are not in the saved file` (E2E, `e2e/web/docs-review.spec.ts`)
- `a comment stays in the list and in the file`: `through <edit>, its Undo and its Redo`,
  `on the new text, when Replace puts it over <text>`,
  `with its reply, at the paragraph left of it when its first and its last are deleted`,
  `and a <link, field> takes only the new text of a Replace within it`,
  `when Replace All leaves live text live, and struck text struck`,
  `and so does all else that is content, when Clear Formatting takes the format`,
  `at its paragraph when its text is typed over, and goes from the text with that`; and
  `the body of a comment or note is part of the step of its mark`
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
