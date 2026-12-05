# Converting native controls (temporary; delete when `tools/native-controls-pending.json` is empty)

Owner decision, 2026-12-05: before Alpha every native `<select>`, date or time input,
`type="color"` input and browser dialog is our own component. Spec: `docs/spec/shell.md`, UI
consistency (Selects are our own; Dates are a shared field; Colours are the shared picker; no
browser dialogs). The check is `bun run check:native-controls`; the files still to convert are
in `tools/native-controls-pending.json`. Convert a file, take it out of the list (the check
fails while a converted file is still listed), run the file's package tests and the E2E specs
that touch it.

## Select

```svelte
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
</script>

<!-- before -->
<label
  >{t('Quality')}
  <select bind:value={quality} onchange={apply} data-pe-quality>
    {#each QUALITIES as q (q)}<option value={q}>{t(q)}</option>{/each}
  </select>
</label>

<!-- after -->
<div class="field">
  <span id="quality-label">{t('Quality')}</span>
  <Select
    bind:value={quality}
    labelledby="quality-label"
    options={QUALITIES.map((q) => ({ value: q, label: t(q) }))}
    onchange={apply}
    data-pe-quality=""
  />
</div>
```

- **Values are strings.** A numeric select (`value={w}` with numbers) maps `String(n)` in and
  `Number(v)` out: `value={String(width)}` and `onchange={(v) => (width = Number(v))}` instead of
  `bind:value`.
- **`onchange` gets the value**, not an event, and runs only when a pick changed it. Replace
  `event.currentTarget.value` with the argument. It never runs when `value` is set from code.
- **Name.** Pass `label` (the accessible name) or `labelledby` (the id of a visible label). A
  `<label>` wrapping the old select becomes a `div` (or `span`) with the text in a `span` that
  has an id: a `<label>` around a button forwards clicks and confuses the name. `id` sets the
  trigger's id for an existing `<label for>`.
- **Options**: `{ value, label, disabled?, group? }`. `<optgroup label>` becomes `group` on each
  of its options (consecutive options with one group form one labelled group). An option with
  `value=""` (a "—" none choice) works as any other value.
- **Disabled select**: `disabled`. **Form field**: `name` adds a hidden input with the value.
- **Test hooks**: `data-*` attributes go on a wrapper around the list, not on the trigger; a
  test that did `locator('select[data-x]').selectOption('v')` becomes
  `locator('[data-x] [role="combobox"]').click()` then `locator('[role="option"][data-value="v"]').click()`.
  Unit tests: click the `[role="combobox"]`, `flushSync()`, click the `[role="option"][data-value="v"]`.
  `getByRole('combobox', { name })` finds it in Testing Library. See
  `e2e/web/bar-menu-helpers.ts` (`chooseProvider`) and `packages/ai-web/tests/provider-menu.ts`.
- **Look**: `Select` brings the shared closed-select look into its own document or shadow root;
  no CSS import, no `gladoffice-form` container needed. Remove the old select's own styling
  (`artboard-select`, the PDF `input` class, `appearance:none` chevrons). Width: the trigger is
  `inline-flex`, `max-width: 100%`; give the wrapper a width where the old select had one
  (`class` goes on the trigger).
- **Ribbon and toolbar dropdowns** that already are `MenuSelect` stay as they are.
- **Pitfalls.**
  - The list is a popover fixed to the trigger: no `overflow: hidden` parent clips it, but a
    parent with `transform` or `filter` becomes its containing block (dropdownOf measures it).
  - Escape closes the list first; inside a modal the second Escape closes the dialog.
  - Shortcuts that listen on `keydown` at the window see the list's keys: check that an
    editor's single-letter shortcuts ignore events from `[role="listbox"]` and `[role="combobox"]`
    (type-ahead uses letters).
  - A select that drives a live preview on every arrow key (native `change` fires on keyboard
    moves in some engines) now changes only on Enter or click.
  - `packages/ai-web/src/panel.ts` still builds three native selects with `createElement`
    (`acp-agent`, `thinking`, `instructions-editor`); the check reads `.svelte` markup only, so
    convert them by hand with `mount(Select, { target, props: createComponentProps({...}) })`, as
    the provider menu there does.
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

The value stays an ISO `YYYY-MM-DD` string. No time, month or week input exists; write a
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
