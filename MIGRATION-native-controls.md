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
  `oninput`/`onchange` sees them too, with the new value already in `FormData`, also when the
  pick removes the select (an `{#if}` on its value), and a listener on a shadow root's host
  sees them (they are `composed`). A pick-to-run select is `action`: see the table below.
- **Options**: `{ value, label, disabled?, group? }`. `<optgroup label>` becomes `group` on
  each of its options (consecutive options with one group form one labelled group). Options may
  share a value; as with a bound select, the first of them is shown. An option with `value=""`
  (a "—" none choice) works as any other value.
- **Disabled**: `disabled` (no list, nothing submitted). **Form field**: `name` adds a hidden
  input with the value, only while an enabled option holds it and the select is enabled.
- **Attributes**: every other attribute the select carried (`id`, `class`, `title`, `style`,
  `aria-*`, `data-*`, `onfocus`, `onkeydown`, `onpointerdown`) goes on the trigger (the
  combobox), so command ids (`data-command`) and test hooks keep working; `aria-label` and
  `aria-labelledby` name the list too.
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
- First-open budgets (`node tools/check-web-build.mjs`): `Select` with `MenuSelect` and its
  CSS text is about 4 KB Brotli. A component an editor imports statically at its opening (the
  PDF editor's `Dialogs.svelte` imports every dialog) brings them into that first open: load
  a converted dialog on use, as `Dialogs.svelte` loads `SignDialog` and `OcrDialog`
  (`{#await import('./XDialog.svelte') then x}<x.default … />{/await}`) and list it in the
  editor's `onUseAfterOpen` (`apps/web/src/shell-registry.ts`) so it opens offline, and `await import`
  the Select in code that is preloaded (`packages/ai-web/src/panel.ts`). Never raise a budget
  for it.
- **Fields of an opening.** A select that is always on screen when an editor opens (a ribbon
  or toolbar field, an always-open side panel) cannot load on use: it becomes
  `LazySelect` (`@gladoffice/ui/svelte/LazySelect.svelte`), with exactly `Select`'s props.
  It draws the closed field at once and loads `Select` while idle or on the first focus,
  click or key. Add `{ module: /\/packages\/ui\/src\/svelte\/Select\.svelte$/, why: … }` to
  the kind's `likelyAfterOpen` in `apps/web/src/shell-registry.ts` so it loads while idle
  and works offline (when the field sits behind a dynamic import of the opening, the rule
  must also match that module, or the preload walk never reaches Select). It costs about
  2.3 KB Brotli (some 11 ms) in that opening; where that breaks a budget, leave the field
  native and in the pending list for the owner (the Home sort, the image Layers blend mode,
  the SVG Properties and Effects fields). Write no lazy wrapper of your own. A unit test
  that picks in a LazySelect field first awaits `loadSelect()` from
  `@gladoffice/ui/svelte/lazy-select` (in `beforeAll(async () => { await loadSelect() })`).

## Native APIs: convert by recipe, not by markup alone

Most selects only bind a value or read `e.currentTarget.value` in `onchange`: the markup change
above is all. The files below also use the select as a DOM element; each pattern has a recipe.
The scan (2026-12-05) covered every file in `tools/native-controls-pending.json`: attributes on
each `<select>` (onchange 117, value 106, class 76, bind:value 70, aria-label 49, disabled 36,
data-* 28 kinds, title 15, id 8, bind:this 4, style 3, autocomplete 3, name 1, multiple and size

1. and the element APIs listed here. A file not named below has none of them.

| Pattern                                                                       | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Recipe                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bind:this` and `.focus()`                                                    | `apps/audio/src/BitrateDialog.svelte` (focus on mount), `apps/docs/src/web-svelte/Find.svelte` (`gotoField`, a select or an input)                                                                                                                                                                                                                                                                                                                                                                                                                    | `bind:this` on `Select` gives the component; it has `focus(options?)`. Type the variable `{ focus(o?: FocusOptions): void }` (or `HTMLInputElement \| { focus(): void }` in Find) and drop `instanceof HTMLSelectElement` checks.                                                                                                                                          |
| Pick-to-run (the handler writes the value back so the same choice runs again) | `apps/music/src/Panel.svelte` (accompaniment style, `select.value = ''`), `packages/artboard/src/components/fly-through/layers/Panel.svelte` (theme pieces and presets, `value = ''`), `packages/artboard/src/components/fly-through/space/Objects.svelte` (`value = ''`), `apps/docs/src/web-svelte/MarkdownTools.svelte` (block style: shows the current kind, writes it back), `apps/music/src/LyricVersions.svelte` (actions `:new`/`:rename` among the versions, writes `shown` back)                                                            | `<Select action value={shown} …>` with the one-way value the select showed (`''` for a "Choose…" first option, or the current state). A pick fires `onchange` with `e.currentTarget.value` the picked value and the Select keeps showing `value`; delete the write-back line. Never write `e.currentTarget.value` (it is the trigger's, and changes nothing).              |
| `selectedOptions[0].text` (the chosen label)                                  | `packages/artboard/src/components/fly-through/layers/Panel.svelte` (`choosePreset`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Look the label up in the options array by value.                                                                                                                                                                                                                                                                                                                           |
| A form reads the select through the DOM                                       | `apps/music/src/LyricVersions.svelte` (`form.querySelector('select')!.value` on submit)                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Bind the Select to a `$state` and read that; or give it `name` and read `new FormData(form).get(name)`.                                                                                                                                                                                                                                                                    |
| A value set on the element from code                                          | `packages/ai-web/src/panel.ts` (`acpAgentSelect.value = acpChosen`; three selects built in an HTML string)                                                                                                                                                                                                                                                                                                                                                                                                                                            | Mount each with `createComponentProps` and set `props.value` (as the provider menu there does).                                                                                                                                                                                                                                                                            |
| A query for the element by tag                                                | `apps/svg/src/trace/TraceDialog.svelte` (`querySelector('select')?.focus()`), `apps/music/src/LyricVersions.svelte`                                                                                                                                                                                                                                                                                                                                                                                                                                   | `querySelector('[role="combobox"]')`, or a `bind:this` and `focus()`. Lists that already match `button` (`apps/scene3d/src/render/RenderDialog.svelte`, `apps/scene3d/src/video/VideoDialog.svelte`, `apps/pdf/src/web-svelte/PageToolsDialog.svelte`, `packages/artboard/src/components/video/ClipMenu.svelte`) find the trigger already; check the order is still right. |
| Key handlers that let a select keep its keys (`closest('input, select')`)     | `packages/image-editor/src/formats/Quality.svelte`, `packages/image-editor/src/adjust/Buttons.svelte`, `packages/image-editor/src/batch/BatchDialog.svelte`, `packages/ebook/src/EbookViewer.svelte`, `packages/artboard/src/components/fly-through/FlyThroughMode.svelte`, `apps/audio/src/AudioEditor.svelte`, `apps/scene3d/src/Scene3dEditor.svelte`, `apps/scene3d/src/timeline/model.svelte.ts`, `apps/music/src/MusicEditor.svelte`, `apps/docs/src/renderer/ribbon-focus.ts`, `apps/pdf/src/engine/text/util/dom.ts` (`tagName === 'SELECT'`) | Use `isEditableTarget` (`@gladoffice/ui/editable-target`), which counts the shared Select's `[role="combobox"]` trigger as a select, or add `[role="combobox"], [role="listbox"]` to the selector. The open list's rows are inside `[role="listbox"]`: Escape and Enter there belong to the list.                                                                          |
| `multiple` or `size` (a listbox)                                              | `apps/pdf/src/app/components/stage/FormFillControl.svelte` (PDF list fields: `selectedOptions`, `option.selected`)                                                                                                                                                                                                                                                                                                                                                                                                                                    | Not a Select: see Listboxes below. Its combo field above it is a plain Select.                                                                                                                                                                                                                                                                                             |
| A select that is document content                                             | `packages/artboard/src/components/canvas/FormBody.svelte` (a design's form field drawn on the canvas, written as a native `<select>` in the exported site)                                                                                                                                                                                                                                                                                                                                                                                            | Do not convert: the owner decides (pending since 2026-12-06) whether the canvas keeps the native select the export ships (a document-content exemption in the check) or shows the Select's look on the canvas only. It stays in the pending list until then.                                                                                                               |

Tests: 94 `selectOption` calls in 51 E2E specs and the unit tests that change a select's value
through the DOM follow the test recipes above.

### Listboxes

A `<select multiple>` or `<select size>` shows several rows and may hold several choices; the
check counts it as the kind `listbox`, apart from `select`. The only one is the PDF list
field (`FormFillControl.svelte`). The plan: a shared `ListBox` in `packages/ui`
(`role="listbox"`, `aria-multiselectable`, value `string[]`; arrows move, Space toggles,
Shift extends, Ctrl or ⌘ adds, Home and End; `input` and `change` as the Select fires them,
the trigger's `value` being the first choice and a `values` array on the event's target),
with its own parity table against a native multiple select, then the PDF field moves to it.
Until then the file stays in the pending list with `listbox: 1`.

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
`ColorPicker`; both are in `@gladoffice/ui/svelte`. "More colours" (`MoreColors.svelte`, also
in Docs' own ribbon palette, with an Apply button there) opens the shared `HsvPicker` and
`HexField` in the panel; both the palette and the square load on first use. The palette's strings default to the picker's own table
(`packages/ui/src/strings-color-picker.ts`), so a field needs only its `label`. A field whose
native input used `oninput` (live) passes `onPick`; one that used only `onchange` (one undo
step) adds `live={false}`, which holds "More colours" in the well and picks once when the
palette closes. Without a `popClass` the palette places itself in the window (`dropdownOf`).
A `data-*` attribute goes onto the well. Never wrap the field in a `<label>`: a press inside
the panel would reach the well.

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
