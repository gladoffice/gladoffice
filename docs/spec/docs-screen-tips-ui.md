<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs Screen Tip interactions

DOCS-031 is Screen Tips in the immutable parity audit. The complete Svelte ribbon
uses the production delegated Screen Tip installer. Hovering a nested icon or
focusing an annotated control describes that control without executing it or
changing the document selection. The tooltip is linked to its control for
assistive technology.

Pointer movement uses the existing warm delay. Clicking suppresses the tip until
the pointer leaves that control, including a move to unannotated ribbon space.
The ribbon may restore editor focus during a click; that focus change must not
prematurely clear pointer suppression. Escape, blur, scroll and disposal release
the visible tip and its association. A later hover reads the current live
language. Pending tips for controls removed during a tab change must not appear.

Acceptance criteria:

- `Svelte ribbon screen tips describe nested targets without editing the selection`
- `Svelte ribbon screen tips use the warm delay and suppress clicked controls`
- `Svelte ribbon screen tips support keyboard focus Escape and blur`
- `Svelte ribbon screen tips read live labels while preserving a font draft`
- `Svelte ribbon screen tips ignore removed controls and release pending work`
- `Visible Svelte ribbon screen tips update through every live language without moving focus`
- `Visible Svelte ribbon screen tips retain their dismissal deadline after label updates`
- `Visible Svelte ribbon screen tips stop observing hidden removed and disposed anchors`

These tests exercise mounted Svelte controls and the shared installer together.
They do not enumerate annotations on every command or verify browser geometry.
The first focused run reproduced suppression persisting after the pointer left
for empty ribbon space. The behavior helper now clears suppression on pointer
movement outside the clicked control. Five new Svelte interaction tests and all
four existing shared Screen Tip accessibility tests pass; no styles, tokens or
shared Svelte components change.

An already visible tip must also update when its active control's label changes.
This must preserve control focus, input drafts, the accessibility association and
the original auto-hide deadline. Only the active anchor's label attributes are
observed. Hiding, removal of the anchor or an ancestor, and disposal disconnect
observation; later changes to an old anchor cannot reopen a tip.

The three added regressions first failed for stale visible labels and a visible
orphan after its ribbon tab was removed. With scoped observation, all eight Svelte
interaction tests and the four existing shared accessibility tests pass. No
provider requests, browser run or build is part of this focused verification.
