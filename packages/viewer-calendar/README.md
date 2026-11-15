<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-calendar

The Calendar and contacts viewer: `.ics` events in a list and a month view, `.vcf` contacts
with their details; Save As CSV and XLSX. It writes XLSX with its own minimal writer, not
the Sheets engine, which is far too heavy for this.

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`ics`, `vcf`).
- `./lines`: content lines shared by iCalendar and vCard (DOM-free).
- `./ics`: our own iCalendar reader (RFC 5545, time zones, repeat rules).
- `./vcard`: our own vCard reader (2.1, 3.0, 4.0).
- `./rule-text`: a repeat rule as a sentence; `./table`: events and contacts as rows.
- `./locales/en`: the English strings (the CLI's tables use them).

The CLI uses all of these subpaths.

## Layout

- `src/viewer.svelte.ts`, `src/CalendarView.svelte`, `src/ContactsView.svelte`: the views.
- `src/xlsx.ts`: the one-sheet XLSX writer (fflate), for Save As XLSX.
- `src/reader.ts`: what the agent reads; `src/i18n.ts`, `src/locales/`: dictionaries.
- `tests/`: calendar, viewer and reader tests.

## Tests

- `bun run --filter @gladoffice/viewer-calendar test` and `bun run --filter @gladoffice/viewer-calendar typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As).

## Rules

- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Calendar and contacts, Budgets).
