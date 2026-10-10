<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native Ribbon regression coverage

The existing Ribbon regression suites exercise the rendered Svelte Ribbon directly,
with an explicit language, document identity and injected host capabilities. Removing
the transitional React mount must preserve the assertions about editor state,
permissions, selections, undo and saved DOCX content.

Acceptance criteria retain the existing test names:

- Direction controls: `hides them in an LTR paragraph under an LTR UI language`,
  `shows them when the cursor sits in an RTL paragraph`, and
  `always shows them under an RTL UI language`.
- Draw: `Docs Draw refuses ink changes in the read-only ribbon`,
  `Docs Draw refuses ink changes in the protected ribbon`, and
  `Docs leaving Draw returns to text selection`.
- Spelling: `shows an active toggle that reports the flipped state on click` and
  `renders inactive when spellcheck is off and re-enables on click`. The persisted
  preference and editable DOM attribute tests remain intact.
- Insert Comment: `starts a new comment when an anchor is available`,
  `is disabled with nothing to anchor on`, `stays live under the comments-only
restriction`, and `is disabled when a protection forbids commenting`.
- Fonts: `blanks the size box on mixed sizes and Enter on a typed value applies it`,
  `Esc and blur restore the previous value without applying`, `type-ahead opens
the list, highlights the first match and Enter commits it`, `opens on the common
fonts section and commits a list click`, and `keeps an explicit caret size instead
of overwriting it with a pending font step`.
- Script fonts: `shows one font box naming the caret script and routes picks like
Word`. All existing script routing, inheritance and save/reopen assertions remain
  intact, including the undo assertion.
- Format Painter: `Docs ribbon cancels a queued painter stroke after Escape`,
  `unmount`, `sub-editor`, `read-only`, or `destroy`; and `Docs ribbon formatting
shortcuts respect claimed keys, inputs and live body ownership`.
- Styles: `shows no expander while every card fits`, `shows the expander when cards
wrap out of view and hides it when they fit again`, and `expander opens a grid
with every style, and picking one applies it and closes`.
- Shape arrangement: `is only on screen while a shape is selected`, `applies wrap
text to the selected shape`, and `runs the stacking commands on the selected
shape`.
- Shape text: `bolds the whole shape, because there is no selection to bold
instead`, `leaves the sibling shapes of a shared node alone`, `aligns every
paragraph of the shape at once`, `stays on screen while the text inside the
shape is being edited`, and `carries the bold into the saved file`. Existing
  mixed-format and inherited-color assertions remain intact.

These are focused jsdom regressions. Their migration does not establish browser
layout coverage or authorize deletion of the transitional source before the
parent integration gate.

Browser acceptance selects ribbon tabs by their native `tab` role; document-action
buttons retain their `button` role. This preserves the same click paths and output
assertions after replacing the legacy tab markup.
