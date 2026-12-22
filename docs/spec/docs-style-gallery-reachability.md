<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs style gallery overflow reachability

The Home style gallery shows complete cards in its first row. Wrapped cards stay
in the layout for measurement, but have hidden visibility, no tab stop, no
accessibility-tree exposure and no inline activation. They must never appear as
visible commands that a pointer cannot reach through the clipped gallery.

More Styles retains every original choice, preview, active state, editing guard
and undoable operation. Its cards remain visible and focusable independently of
the inline card's overflow state. Width, card size, density, language and style
changes recalculate the visible row and restore cards that fit again. Measuring
must not use `display: none` or the `hidden` attribute for overflow cards. The
first row's physical span is computed from both edges, in either text direction.
The Styles group's minimum width is the same with and without More Styles, so More
Styles appearing after the ribbon folded its groups never makes the ribbon row
scroll sideways.

When resizing clips the focused inline card, focus moves to More Styles after
its render. When the focused More Styles button disappears, focus moves to the
first visible card. An open menu still supports Escape and a visible return
focus target if resizing removes its launcher. Deferred focus never overrides a
new focus choice or runs after disposal. These changes preserve the document's
selection and do not write to the document.

A card preview shows the style's own colour; on a dark card (the dark theme) that
colour is remapped like the dark page, so black text stays readable.

Acceptance criteria (test names):

- `Style gallery hides clipped inline cards from keyboard and accessibility without removing layout`
- `Style gallery More retains and applies every clipped choice with undo`
- `Style gallery restores cards after width, language and density changes`
- `Style gallery measures the complete first row in RTL`
- `keeps the Styles group as wide without the expander as with it`
- `Style gallery moves clipped card and removed launcher focus to visible controls`
- `style previews keep authored colours readable on a dark card`
- `Style gallery preserves a newer focus choice and cancels deferred focus on disposal`
- `Style gallery Escape restores visible focus after its overflow launcher disappears`

The existing browser ribbon visibility and hit-testing acceptance remains
unchanged. The parent runs that acceptance against the integrated production
build; geometry unit tests do not count as a browser pass.
