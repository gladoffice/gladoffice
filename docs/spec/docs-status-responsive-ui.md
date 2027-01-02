<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs narrow status controls

Below 640px, the status bar uses content-sized rows instead of squeezing the
Page/Word Count/Track Changes controls behind the fixed view/zoom strip. The
left controls and status message wrap within the viewport. The view/zoom controls
use a separate row, which may wrap; the zoom slider is hidden there, as in the
artboard and PDF editors (Zoom out, Zoom in and the percentage remain). Every other
button and input stays visible, keyboard reachable and center-point clickable.
Long translated labels may wrap.

Desktop keeps a single row, 32px tall since the status bar icons and zoom group
(editors/pdf.md, Docs and Sheets status bar icons and zoom group) took 28px buttons. Viewing,
zoom, navigation, Word Count and protected tracking callbacks remain unchanged.
The document viewport may become shorter to accommodate the phone status rows;
this changes no document content, saved preferences or export geometry.
However short it gets, the document viewport never draws over the status bar: its
room to scroll past the last page (a quarter of its width, at most 140px) is part of what
scrolls and sets no least height, so on a 320 × 568 phone with the font notice, its details
open and a ribbon of five rows the viewport still fits (2026-11-25, 2026-12-31).
The Styles pane's list keeps the height of two styles there; the pane itself scrolls when
its search field, list and foot do not fit (2027-01-02).

The failing production regression at en/390 reports the Word Count button at
x79.15..125.08 clipped by `status-left`, while the view/zoom strip starts near
x70. This is application-control clipping, not permissible canvas panning.

Acceptance criteria:

- `Docs phone navigation Find and side panes recover from persisted wide state`
- `Docs Svelte status bar preserves navigation, statistics and protected tracking`

The existing browser flow keeps its inner-overflow, bounds, hit-test and saved
byte assertions. Its locale/width matrix must run on a rebuilt production
artifact; component tests alone cannot establish responsive geometry.
