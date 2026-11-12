<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs ruler and page setup UI

The horizontal ruler, Custom Margins and More Paper Sizes dialogs render in
Svelte 5. Temporary React adapters retain their existing public APIs while the
editor root migrates. Shared ruler math remains framework-free and retains its
existing exports and tests. These Svelte components do not import React.

The ruler keeps the five tab types, inherited-stop cancellation, relative stops,
default half-inch guides, stable stop identities, keyboard nudges, direct and
style-derived paragraph indents, table-cell bounds, margin constraints and all
five measurement units. Geometry is physical page geometry, independent of the
chrome language direction. Mouse coordinates use the displayed ruler width at
any zoom. Drag previews stay local to their ruler and write exactly once on
release. Escape, editor/selection changes, read-only mode and disposal cancel
previews without writing; tab stops can be deleted by dropping outside the ruler.
Ruler actions preserve the current selection and use the active paragraph editor
through the caller's existing undoable operations.

Custom Margins retains top, bottom, left/right or inside/outside values and the
normal/mirrored page choice. Values are nonnegative and leave at least one inch
of body in both dimensions. More Paper Sizes retains width, height and document/
section scope, preserves the supplied orientation, and accepts dimensions from
0.1 to 22 inches provided the existing margins still fit. Drafts survive language
and unit changes. Enter commits a readable field before submitting; invalid text
reverts to its last valid value. Unreadable partial input never creates NaN or
silently corrupts exact stored twips. Dialogs are native modal dialogs (Tab stays
inside), close on Escape or the backdrop, and restore focus through the shared Svelte
Dialog. A dialog opened
before the editor becomes read-only keeps its draft but disables edits and
rejects late submissions.

All labels use existing translation keys and update live for all 21 languages.
All visual chrome continues using the existing token-based styles.

Acceptance criteria (test names):

- `ruler tab drags use the displayed width and preserve relative stops`
- `ruler drag previews stay within their own ruler`
- `Escape cancels ruler tab and indent drags without writing`
- `read-only rulers reject pointer and keyboard mutations`
- `selection changes cancel pending ruler writes`
- `ruler active-editor changes refresh paragraph markers and cancel drags`
- `ruler commits once through undoable paragraph operations`
- `Svelte page setup validates margins and applies mirror settings on Enter`
- `Svelte paper size preserves orientation, validates limits and applies scope`
- `Svelte length fields keep drafts and exact twips across live unit changes`
- `Svelte page setup and ruler switch all 21 languages without losing drafts or focus`
- `Docs page setup applies margins and paper sizes from the Layout ribbon`
- `Docs ruler preserves tab and indent edits through undo`
- `page setup dialogs reject a draft submission after entering read-only mode`
- `page margin validation rejects negative and nonfinite dimensions`
- `page setup restores a stable launcher after its menu item is removed`
- `keeps the focused inherited stop when its move inserts a clear marker`
