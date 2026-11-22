<!-- SPDX-License-Identifier: Apache-2.0 -->

# Accessibility of the interface

GladOffice's own interface (the shell, Home and its pages, every editor's chrome, the viewers'
chrome, Settings, the AI panel and the dialogs) works with the keyboard alone and with a
screen reader, in both themes and every interface language (owner decision 2026-11-22: the
interface's own accessibility is Alpha work; checks of the user's documents, such as alt text
or reading order in an exported file, stay Beta, `TODO.md`).

Scope: chrome, not content. A document's text, a slide, a canvas, a PDF page, a picture or a
viewer's rendering is the user's content; its accessibility is the document checker's (Beta).
The controls around it are in scope, and so are the editors' keyboard paths into their content
(a canvas that takes the keys, the Docs page).

The target is WCAG 2.1 AA for the chrome. Colour contrast is measured by
`e2e/web/ui-consistency.spec.ts` in both themes on every push (docs/testing/ui-consistency.md),
and Lighthouse's accessibility score of 100 on Home and the first opens is a release check
(quality.md, Release checks).

## Keyboard

- **Reachable.** Every control is reachable with Tab and Shift+Tab, in reading order (top
  bar, then the editor's File row, toolbar or ribbon, panels, the document, the status bar).
  A row a pointer selects (a layer, a bookmark, a comment) is a focusable control or has
  a focusable control inside that does the same.
- **No trap.** Tab never stays inside one region unless it is a modal dialog: from inside an
  editor's frame, Tab past its last control reaches the next part of the page, and Shift+Tab
  from its first control goes back to the shell. A text surface that takes Tab (a code
  editor's indent) leaves with Escape then Tab, or Ctrl+M style toggles that the editor's own
  spec names.
- **Escape.** Escape closes the open menu, popover or dialog, the innermost first, and the
  focus goes back to the control that opened it (shell.md, Menus; quality.md, Web platform,
  Modal dialogs).
- **Composite widgets** follow their ARIA pattern: menus and menu bars move with the arrow keys
  (shell.md, Menus), tab lists with Left and Right (Home and End to the ends), a ribbon's tab
  row likewise; a toolbar keeps plain Tab between its controls (an editor's toolbar has many
  groups, and Tab through it is what the owner tested).
- **Focus shows.** Every keyboard focus has a visible ring: `:focus-visible` with the shared
  outline (`packages/ui/src/tokens.css`, 2 px `--accent`, offset 2 px) or a component's own
  visible change; both themes; never `outline: none` without a replacement. A focus the shell
  hands over (opening a tab) shows none (shell.md, Focus).
- **Skip link.** The page's first Tab stop is a "Skip to editor" link, hidden until focused,
  that moves the focus past the top bar into the open editor (or, on Home, to Home's main
  content). It is the one visible addition of this work; it appears only while focused.

## Names, roles and states

- Every control has an accessible name in the interface language: an icon-only button has an
  `aria-label` (or `title` plus `aria-label`) from an i18n key; a visible label is part of the
  accessible name (WCAG 2.5.3: the name starts with the visible text).
- Interactive controls do not nest (a tab holds no focusable button; its close icon is a pointer
  shortcut beside Delete and the tab menu).
- Dialogs are `<dialog>` with an accessible name (`aria-labelledby` its heading, or
  `aria-label`); menus are `role="menu"` with `menuitem`, `menuitemcheckbox` or
  `menuitemradio` rows.
- Toggles expose their state: `aria-pressed` on toggle buttons, `aria-expanded` on disclosure
  and menu buttons, `aria-checked` on checkable menu rows and switches, `aria-selected` on tabs.
- Toasts and progress are live regions: the shared toast is `role="status"` (`alert` for an
  error); a long action's progress text is `role="status"` or `aria-live="polite"`.

## Automated scan (release check)

axe-core (MPL-2.0, a devDependency for this check only, never in the build; owner decision
2026-11-22) scans the interface: Home, Settings, Download & storage, the template library, the
Other viewers and Batch convert pages, every editor in `homeCardRegistry` (its shell and its
frame) with its File menu open, and every viewer with a sample file. WCAG 2.1 A and AA rules;
contrast is left to ui-consistency.spec.ts; document content (`[contenteditable="true"]`,
`canvas`, sandboxed frames) is excluded.

It is a manual release check, like Lighthouse (owner decision 2026-11-22): not on pushes, pull
requests, the nightly run or a deploy. Run it on an idle machine against a production preview:

```bash
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 GLADOFFICE_A11Y_REPORT=../tmp/a11y/axe.json \
  flock ../tmp/e2e.lock bun run check:a11y
```

`e2e/a11y/` has its own Playwright config, so the E2E suites never pick it up. Acceptance (the
scan's test names): `Home has no axe violations`, `Settings has no axe violations`,
`Download & storage has no axe violations`, `the template library has no axe violations`,
`<page> page has no axe violations`, `<card> has no axe violations`,
`<card>: the File menu has no axe violations`, `<kind> viewer has no axe violations`.

## Keyboard regressions (E2E, push tier)

Quick specs in `e2e/web/` that join the normal E2E set: `e2e/web/a11y-keyboard.spec.ts`.
Acceptance:

- `the skip link is the first Tab stop and moves the focus into the open editor`
- `the skip link on Home moves the focus to Home's content`
- `the tab close icon is not a nested control and Delete closes the tab`
- `<card>: Tab leaves the editor frame and Shift+Tab comes back` (no keyboard trap)
- `<card>: Escape closes the File menu and the focus returns to File`

## Screen reader spot checks (owner, before each release)

VoiceOver (macOS Safari) and NVDA (Windows Firefox or Chrome) cannot run on the Linux build
machine; they are a manual release check by the owner. The list is in
[quality.md](quality.md), Release checks, Screen readers.
