<!-- SPDX-License-Identifier: Apache-2.0 -->

# UI sweep

A rerunnable click-through of every editor and viewer that writes a report, not a gate. It
runs by hand and in the full release suite (never on push; [`ci.md`](ci.md)). Its findings are leads for a
person to triage; the ones that can be asserted become tests in
`e2e/web/ui-consistency.spec.ts`.

## Run it

```bash
# a server of the build under test on 4174 (AGENTS.md › Commands), then:
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 TMPDIR=~/.cache/gladoffice-e2e-tmp \
  flock ../tmp/e2e.lock bun run sweep:ui
```

| variable                   | default                                              | meaning                                        |
| -------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| `GLADOFFICE_TEST_URL`      | `http://127.0.0.1:4174`                              | the app under test (a preview or a dev server) |
| `GLADOFFICE_SWEEP_OUT`     | `../tmp/ui-sweep/<YYYY-MM-DD>/` next to the checkout | where the report and screenshots go            |
| `GLADOFFICE_SWEEP_KINDS`   | every kind                                           | a comma list of kinds (`docs,sheets,font`)     |
| `GLADOFFICE_SWEEP_PROJECT` | `chromium`                                           | the browser (`chromium`, `firefox`, `webkit`)  |
| `GLADOFFICE_SWEEP_STATES`  | `light-desktop,dark-desktop,light-phone,dark-phone`  | which of the four states to sweep              |

It exits 0 when it has findings and nonzero only when it crashes. A rerun with
`GLADOFFICE_SWEEP_KINDS` replaces those kinds' results in the same output folder and rewrites
the report from every kind found there.

## What it does

The sweep lives in `e2e/sweep/` with its own Playwright config (Chromium by default, one
worker, long timeouts); `e2e/web/playwright.config.ts` never picks it up. For each kind of
`apps/web/src/shell-registry.ts` that the build has (feature switches as in
`e2e/web/helpers.ts`), it opens the editor on a small sample file (the conversion-matrix
fixtures and the repository's own samples; a new document for SVG, whose `.svg` opens in
Code & Text first), in four states: light and dark, desktop (1280 × 800) and phone (390 × 844, touch).

In each state it:

1. probes the editor at rest;
2. clicks every visible top-level control that opens UI: first those that say so (a control
   with `aria-haspopup`, `aria-expanded`, a tab, or a name ending in `…`), then every other
   named button (many toolbars open panels and popovers without ARIA; links are left alone),
   and a tab last, so that each ribbon tab's controls are swept while they show;
3. in each menu it opened, and in each fold or panel it expanded (a phone's ribbon group),
   clicks every item that opens UI (a submenu or a name ending in `…`), one level deep, and
   probes what came; a state is probed and photographed whenever a menu, dialog, listbox or
   popover opened, a tab or expander changed, a plain button showed new controls, or
   something now covers the editor's File button (a preview without a dialog role);
4. waits while the control it clicked is `aria-busy` (a conversion that opens a tab when it
   is done), then closes what it opened with Escape, then the dialog's or the cover's own Cancel, Close or
   Back, collapses an expander Escape left open (a fold's item whose dropdown names no role,
   such as a ribbon gallery, shows only as its trigger's `aria-expanded`: Escape, then its own
   click), and reopens the editor when the click left it or nothing closed it.

It never clicks a destructive or leaving control. The deny-list (`e2e/sweep/deny.ts`)
matches the English accessible name and the data attributes: Close, Close all, Delete,
Clear, Remove, Reset, Discard, Sign out, Quit, Print, Download, Save (a Save As… that asks
first is allowed), Open (the file picker), New, Present and Slide show, Full screen, Install,
Revert, Send, Record, and every link to another site. AI controls stay hidden until a
provider is configured, so the sweep does not reach them.

## Findings

Each probe looks at the shell page and at the editor's own frame:

| type             | what it records                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `console-error`  | a console error or an uncaught page error, with the state it came in                                    |
| `click-failed`   | a control the sweep could not click or close (the sweep goes on)                                        |
| `open-failed`    | the editor did not open on its sample                                                                   |
| `clipped-text`   | text in a control with hidden overflow whose content is wider than its box; `ellipsis` when it has one  |
| `low-contrast`   | text under 4.5:1 against its background (3:1 for large text: 24 px, or 18.66 px bold)                   |
| `native-control` | a visible `<select>`, range or number input that keeps the browser's own look (`appearance` not `none`) |
| `off-viewport`   | an interactive element partly outside the viewport and not inside a scroll container                    |

Disabled controls, hidden text and the document's own content (`contenteditable`, pages,
slides, canvases, thumbnails, previews, WordArt) are left out; text over a picture or a
gradient is not judged. An element with a class or a hand-written id is named by them, not by
its text, so a row of alike items is one finding with an example. Identical findings in
several states are one entry with a count. A `click-failed` marked _covered, perhaps by the
sweep_ is most likely a panel the sweep opened and could not close: check it before filing.

A control wholly outside the viewport when the sweep clicks it is hidden on purpose (a
pre-rendered menu), as for `off-viewport`, and is left alone; a File button scrolled out of
sight with its toolbar row (a phone's ribbon) is not taken for a cover. A toast (a popover
with the role `status` or `alert`) closes itself and is not taken for something left open.

A number field drawn as a plain text field (`appearance: textfield`, the shared form look in
`packages/ui/src/form-controls.css`) is not a `native-control` finding; only one that keeps
the browser's spin buttons is.

## Triage and the allow-list

Each finding is a real bug (fix it: colours through the tokens, native controls only under the
native-controls rule in `docs/spec/shell.md`, a click that fails with a test first), a false
positive of the sweep (fix the rule here and in `e2e/sweep/`, with a unit test), or intended.
An intended finding gets an entry in `e2e/sweep/allow.ts`: the kind, the type, the target
(exact or a pattern) and the reason. The report still lists it, counted in the `allowed` column
and shown with its reason in a closed block under its kind, so an allow-list entry that stops
matching anything is easy to see and delete.

## Output

- `<out>/<kind>/<scheme>-<width>-<n>-<slug>.png`: a screenshot of every state the sweep
  probed (`n` counts the states of that kind);
- `<out>/<kind>/findings.json`: that kind's raw findings;
- `<out>/findings.json`: every kind's findings, deduplicated;
- `<out>/REPORT.md`: a table of kinds × finding types, then each kind's findings with the
  states and the first screenshot; ellipsis clipping and allow-listed findings are counted
  apart and listed in closed blocks.

Shell findings (outside the editor panel) are reported once, under `shell`.

## Limits

- One kind takes at most `GLADOFFICE_SWEEP_KIND_MINUTES` (default 2.5) minutes; the sweep
  notes where it stopped. Every kind in four states takes about 35 minutes on Chromium; a
  larger cap sweeps deeper.
- Contrast is measured on computed colours, not on pixels: a translucent layer over a
  picture is skipped, not guessed.
- The pure parts (contrast, the deny-list, the allow-list, the report) have unit tests in
  `tools/tests/ui-sweep.test.mjs` (`bun run test:web:unit`).
