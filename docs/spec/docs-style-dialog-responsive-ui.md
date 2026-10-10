<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs narrow style definitions

Below 640px, New/Modify Style rows wrap their name/type, font and paragraph
controls within the dialog. Flexible font/alignment fields retain usable width
instead of shrinking behind the fixed numeric/color controls. Long labels and
checkbox text wrap, and every field, Cancel and OK remain reachable through the
existing vertical modal scrolling. Desktop row layout is unchanged.

This is component-local layout only. Style types, inheritance, draft values,
name validation, preview, apply/cancel, document definitions and undo keep their
existing behavior. The 320px production failure in the existing browser flow
shows the font/color and spacing rows exceeding the dialog content width.

Acceptance criteria:

- `Docs phone list and formatting dialogs keep every field and action reachable`

The existing Svelte Styles suite protects definition semantics and live-language
draft/focus behavior. A rebuilt production browser run must establish actual
geometry; jsdom does not prove responsive fit.
