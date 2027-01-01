<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs navigation and find UI

The Svelte navigation pane and Find panel retain the GenOffice behavior and use
framework-free Docs core search, outline, and Go To operations. Temporary React
adapters keep the original exports until the document root is migrated. Their
Svelte dependency graph must not import React.

The navigation pane keeps headings, page thumbnails and search results. Heading
menus retain promote/demote, insert before/after, delete, select content, collapse
and expand all, and levels 1–9. Dragging moves the entire heading subtree and is
undoable. Read-only documents allow selection and navigation but no mutation.
Page thumbnails clone the measured canvas blocks, load near the viewport, follow
pagination and zoom, indicate the current page and search hits, and jump on click.
Pane width and heading depth/tab preferences survive reopening; queries and
collapsed headings belong to the editor session. New documents never inherit an
old query. Storage errors do not interrupt interaction.

In Arabic and Hebrew the pane stands at the right: its separator lies on its left edge, and a drag
or an arrow key to the left makes it wider. Headings are indented from the line's start:
`Docs Svelte navigation grows towards the page in a right-to-left language`.

Below 640px, the displayed navigation width is capped at 60% of the editor viewport,
so a saved desktop width cannot hide Close or
consume the entire phone document area. The ordinary 180px minimum lowers with
that cap on smaller viewports. Window resizing never overwrites the saved preferred
width; returning to desktop restores its existing 180–560px bounds. Pointer and keyboard resize start from
the displayed width, and the separator values and thumbnails use that same width.

Find retains case, whole-word, wildcard, regex and half/full-width options,
validation errors, capped result lists, replacement groups and paragraph marks,
Replace/Replace All and undo. Enter and Shift+Enter use fresh search results even
before the debounce elapses. Changes to the document rescan the current query. Result clicks also flush pending
scans so they cannot navigate positions from an older document.
Large scans cancel when superseded or disposed. Closing clears owned decorations.
Replace All is one transaction with a step a hit. What reads the changed places of a transaction
asks `changedRanges` (`packages/docs-core/src/editor/carried-ranges.ts`), whose cost grows with the
hits, not with their square as Tiptap's `getChangedRanges` does: 14,400 hits froze the page for a
minute and a half (`Replace All with the last hit first maps no position`,
`packages/docs-core/tests/carried-ranges.test.ts`).
A regex search steps over whole characters: a zero-length or rejected match next to an
emoji or a supplementary-plane character moves past the whole character, so the scan
always ends, and whole word reads whole characters on both sides (`apps/docs/tests/find-replace.test.ts`:
`ends on zero-length matches next to an emoji or a supplementary ideograph`, `ends when a
whole-word match is rejected beside an emoji, and reads whole characters`).
Find and Replace step through the body text. Replace All also replaces in headers, footers,
footnotes, endnotes and text boxes, as Word does, in the same Undo step, and as tracked changes
where Track Changes is on (docs-word-fidelity.md, 10). It can be pressed when only those places
hold the text. Then the panel says how many it replaced (counted in the file as it was opened, so too many
when a text box or nested table was deleted or edited since), and names the places that still hold
the text, found by the function the assistant's findReplace uses (`ai/find-places.ts`):
comments, charts, fields, locked or data-bound content controls, another author's pending
insertion while changes are tracked, the text beside a text box in the paragraph that holds it, and headers, notes and text boxes edited since the last save, which
no source holds yet. A replacement with `^p` stays in the body. When the new text holds the old
one, no place is named. The places are named too when the body has no match, so a word seen in
the header is not reported as missing. The line goes with the query or an option.
Below 640px, Find stays inset within the editor workspace, including its expanded
results. Search, replacement and Go To rows may wrap; their inputs shrink within
the available width, and every option, result and Close control remains reachable.
Short viewports use vertical panel scrolling rather than clipping controls.
Desktop positioning and field widths remain unchanged. The existing phone browser
flow checks panel bounds and inner overflow after expanding results, then checks
replacement and Go To controls without applying a replacement.
Go To retains page, section, line, bookmark, comment, footnote, endnote, table and
heading targets, absolute and relative numbers, Previous/Next and missing-target
feedback. A jump keeps the Go To field focused and synchronizes the native caret when
returning to the document, so the browser retains the target. Repeated jumps
replace the pending focus handler; editor destruction removes it.
Shortcut nonces focus the appropriate field, including bookmark select.
Live language changes retain focus and inputs. Editor replacement and unmount
release listeners, observers, timers and pending scans. Closing a heading menu
from inside it (Escape, an action that leaves focus there) returns focus to the
heading row it was opened from.

Acceptance criteria (test names):

- `Docs Svelte navigation jumps, collapses and restores the editor session`
- `Docs Svelte navigation opens heading menus from the keyboard and closes on Escape`
- `Docs Svelte navigation menus change heading levels, insert, select and delete with undo`
- `Docs Svelte navigation reorders complete subtrees and fences read-only edits`
- `Docs Svelte navigation searches immediately, follows edits and restores its previous tab`
- `Docs Svelte navigation remembers width and survives unavailable storage`
- `Docs Svelte navigation caps saved width on phones without replacing the desktop preference`
- `Docs phone navigation Find and side panes recover from persisted wide state`
- `Docs Svelte page thumbnails clone canvas blocks, filter hits and jump to the page`
- `Docs Svelte Find refreshes options, validates patterns and navigates capped results`
- `Docs Svelte Find replaces fresh matches, groups and paragraph marks with undo`
- `Docs Svelte Find says how many Replace All changed, and names the places that keep the text`
- `Docs Svelte Find replaces all in the other places too, also where the body has no match`
- `Replace All also replaces in headers, footers, notes and text boxes, in one Undo step`
- `with Track Changes on every one is a tracked change, which Reject All takes back`
- `a header edited in this session stays as it is; the other places are replaced`
- `Replace All in a nested table leaves the struck one beside it pending, on the page and in the file`
- `Docs Svelte Find names the places that hold a text the body does not`
- `Docs Svelte Find routes every Go To target and relative movement`
- `Docs Svelte Go To synchronizes the document caret without losing field focus`
- `Docs Svelte Find focuses shortcut targets and preserves inputs across language changes`
- `Docs Svelte search cancels stale scans and clears decorations on disposal`
- `Docs navigation browser menus reorder, select and edit headings with undo`
- `Docs navigation browser pages and results jump to document content`
- `Docs find browser shortcuts replace and navigate Go To targets`

These tests cover audited gaps DOCS-220, DOCS-221, DOCS-222 and DOCS-228.
