# Converting native controls (temporary; delete when `tools/native-controls-pending.json` is empty)

Owner decision, 2026-12-05: before Alpha every native `<select>`, date or time input,
`type="color"` input and browser dialog is our own component. Spec: `docs/spec/shell.md`, UI
consistency (Selects are our own; Dates are a shared field; Colours are the shared picker; no
browser dialogs). The check is `bun run check:native-controls`; the files still to convert are
in `tools/native-controls-pending.json` with a count per kind. Convert a file, lower its count
or take it out (the check fails while the list holds more than the file, and when the list grows
against `next`), run the file's package tests and the E2E specs that touch it.

## Select

`Select` behaves as a bound native select: the parity table
`packages/ui/tests/select-parity.test.ts` runs every case below on both and they must end
the same. So a conversion changes the markup only; the binding, the values and the listeners
stay.

```svelte
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
</script>

<!-- before -->
<label
  >{t('Rate')}
  <select bind:value={rate} onchange={(e) => apply(e.currentTarget.value)} data-rate>
    {#each RATES as r (r)}<option value={r}>{r} kbit/s</option>{/each}
  </select>
</label>

<!-- after -->
<div class="field">
  <span id="rate-label">{t('Rate')}</span>
  <Select
    bind:value={rate}
    labelledby="rate-label"
    options={RATES.map((r) => ({ value: r, label: `${r} kbit/s` }))}
    onchange={(e) => apply(e.currentTarget.value)}
    data-rate=""
  />
</div>
```

What carries over unchanged (each is a row of the parity table):

- **The binding.** `bind:value` as before. Values may be strings or numbers; a number stays a
  number in the binding. An undefined binding takes the first enabled option (no event), as
  Svelte's bound select does. A value set from code shows its option and fires no event; a
  value that is no option shows nothing, submits nothing and stays in the binding.
- **The events.** A pick sets the binding and the form field, then fires bubbling `input` and
  `change` on the trigger. `oninput` and `onchange` are those listeners; the event's
  `currentTarget` (and `target`) is the trigger, whose `value` is the chosen value as text,
  so `e.currentTarget.value` reads as on a select (a string, also for numbers). A form's own
  `oninput`/`onchange` sees them too, with the new value already in `FormData`.
- **Options**: `{ value, label, disabled?, group? }`. `<optgroup label>` becomes `group` on
  each of its options (consecutive options with one group form one labelled group). Options may
  share a value; as with a bound select, the first of them is shown. An option with `value=""`
  (a "—" none choice) works as any other value.
- **Disabled**: `disabled` (no list, nothing submitted). **Form field**: `name` adds a hidden
  input with the value, only while an option holds it and the select is enabled.
- **Attributes**: `id`, `class` and every `data-*` go on the trigger (the combobox), as they
  were on the select, so command ids (`data-command`) and test hooks keep working.
- **Name.** Pass `label` (the accessible name), `labelledby` (the id of a visible label), or
  keep a `<label for>` pointing at the `id`. A `<label>` that wrapped the old select becomes
  a `div` (or `span`) with the text in a `span` that has an id: a `<label>` around a button
  forwards clicks.

The one difference: when the chosen option is removed from the options, a native select shows
and submits its first enabled option while its binding keeps the removed value; `Select` shows
and submits nothing, as for any value that is no option.

Tests:

- A test that did `locator('select[data-x]').selectOption('v')` becomes
  `locator('[data-x]').click()` (the trigger) then
  `locator('[role="option"][data-value="v"]').click()`; `toHaveValue('v')` on the select becomes
  `toHaveAttribute('value', 'v')` on the trigger. See `e2e/web/bar-menu-helpers.ts`
  (`chooseProvider`).
- Unit tests: click the `[role="combobox"]`, `flushSync()`, click the
  `[role="option"][data-value="v"]`; `getByRole('combobox', { name })` finds it in Testing
  Library. See `packages/ai-web/tests/provider-menu.ts`.

Look and placement:

- `Select` brings the shared closed-select look into its own document or shadow root; no CSS
  import, no `gladoffice-form` container needed. Remove the old select's own styling
  (`artboard-select`, the PDF `input` class, `appearance:none` chevrons). The trigger is
  `inline-flex`, `max-width: 100%`; give it a width with `class` where the old select had one.
- The list is fixed to its trigger and kept in the window (also when the window narrows while it
  is open); no `overflow: hidden` parent clips it, but a parent with `transform` or `filter`
  becomes its containing block.
- **Ribbon and toolbar dropdowns** that already are `MenuSelect` stay as they are.

Pitfalls:

- Escape closes the list first; inside a modal the second Escape closes the dialog.
- Shortcuts that listen on `keydown` at the window see the list's keys: check that an editor's
  single-letter shortcuts ignore events from `[role="listbox"]` and `[role="combobox"]`
  (type-ahead uses letters).
- A select that drives a live preview on every arrow key (native `change` fires on keyboard
  moves in some engines) now changes only on Enter or click.
- Selects built in code: `packages/ai-web/src/panel.ts` builds three (`acp-agent`, `thinking`,
  `instructions-editor`) in an HTML string; convert them with
  `mount(Select, { target, props: createComponentProps({...}) })`, as the provider menu there
  does (its `onchange` reads `event.currentTarget.value`).
- First-open budgets (`node tools/check-web-build.mjs`): `Select` adds its CSS text (about
  3 KB) to the chunk that imports it the first time; most editors already carry `MenuSelect`.

## Dates

`<input type="date" bind:value={date}>` becomes

```svelte
<DateField
  bind:value={date}
  lang={uiLang}
  label={t('Date')}
  labels={{
    choose: t('Choose a date'),
    previousMonth: t('Previous month'),
    nextMonth: t('Next month'),
  }}
/>
```

The value stays an ISO `YYYY-MM-DD` string (years 1 to 9999). The field reads a date typed
with separators or as digits only (two for the day and the month, the rest the year, in the
language's order), and writes it back in the language's form. No time, month or week input exists; write a
`TimeField` the same way (Intl `formatToParts`, our own popover) when one is needed.

## Colours

A native `<input type="color">` becomes the shared `ColorDropdown` (a well that opens the
Word-style palette with "More colours") or, inside a panel that already shows swatches,
`ColorPicker`; both are in `@gladoffice/ui/svelte`. Pass the editor's palette labels as props
(see the Docs and Sheets ribbons). `ColorPicker` itself still uses a native colour input for
"More colours": the shared `HsvPicker` is the replacement there (one change in
`packages/ui`, then every editor follows).

## Browser dialogs

- `alert(message)` becomes the shared toast: `showToast(message, 'error')` from
  `@gladoffice/ui/toast-bus` (the editor's mounted `ToastHost` shows it).
- `window.confirm(text)` becomes the shell's confirm dialog: in the shell `askConfirm` from
  `apps/web/src/lib/dialogs.svelte.ts`; in an editor through its host (the platform's
  `dialogs.confirm`, which the shell should back with `askConfirm` in every mode, desktop
  included: `packages/platform/src/platform.ts` still falls back to `window.confirm`). These
  are asynchronous: `if (!window.confirm(x)) return` becomes `if (!(await confirm(x))) return`.

## New strings

Any new or changed UI string stays English in the 19 dictionaries (zh-TW is generated) and
gets a `TR38 (Dot)` line in TODO.md. Translations are never written by the converting agent.
