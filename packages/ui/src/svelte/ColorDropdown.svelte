<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of ColorDropdown.tsx for the chrome, moved from the
     Sheets chrome (@gladoffice/ui/svelte/ColorDropdown.svelte); labels and palette come in
     as props. -->
<!-- A colour tool and the Word-style palette anchored below it (.menu-select and the
     `popClass` panel, or kept in the window by `dropdownOf` without one). A ribbon passes a
     glyph with a colour bar as `children`; fields and dialogs get a plain colour well, the
     suite's colour field (docs/spec/shell.md, Colours are the shared picker). As an Excel
     split button the face applies the current colour and the caret opens the palette. -->
<script lang="ts">
  import '../color-picker.css'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { onDestroy, type Snippet } from 'svelte'
  import type { ColorSwatch } from '../color-palette'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import { CARET_SVG } from '../caret'

  // The palette and its strings load on the first open, so a field costs a well at first.
  const loadPalette = () =>
    Promise.all([import('./ColorPicker.svelte'), import('../strings-color-picker')])
  type Loaded = Awaited<ReturnType<typeof loadPalette>>

  let {
    label,
    tip,
    value,
    auto,
    disabled = false,
    split = false,
    live = true,
    caretLabel,
    themeColors,
    standardColors,
    moreColors,
    themeSwatches,
    themeShades,
    standardSwatches,
    popClass = '',
    onPick,
    children,
    command,
    ...rest
  }: {
    label: string
    tip?: string | undefined
    /** #rrggbb */
    value: string
    /** label of the automatic / no-fill entry; picking it emits null */
    auto?: string | undefined
    disabled?: boolean
    split?: boolean
    /** More Colors picks as it moves (a live preview); false holds the colour in the well and
     *  picks it once when the palette closes (one undo step) */
    live?: boolean
    /** aria-label of the split button's caret (e.g. "Font Color options"); defaults to `label` */
    caretLabel?: string | undefined
    /** palette section titles and the More Colors row (see ColorPicker); default to the
     *  shared picker's own strings */
    themeColors?: string | undefined
    standardColors?: string | undefined
    moreColors?: string | undefined
    /** palette overrides (see ColorPicker); default to the Office palette */
    themeSwatches?: readonly ColorSwatch[] | undefined
    themeShades?: readonly (readonly string[])[] | undefined
    standardSwatches?: readonly ColorSwatch[] | undefined
    /** classes of the palette panel (the app's anchoring class) */
    popClass?: string
    onPick: (hex: string | null) => void
    children?: Snippet
    /** the face's command id (`data-command`) */
    command?: string | undefined
    /** other attributes for the face, such as a test's `data-*` hook */
    [attribute: `data-${string}`]: string | undefined
  } = $props()

  let open = $state(false)
  let held: string | null = $state(null)
  let wrap: HTMLDivElement | undefined = $state()
  let face: HTMLButtonElement | undefined = $state()
  let caret: HTMLButtonElement | undefined = $state()
  let loaded = $state.raw<Loaded | null>(null)
  const Picker = $derived(loaded?.[0].default)
  const labels = $derived(open && loaded ? loaded[1].colorPickerLabels() : null)

  async function show(): Promise<void> {
    try {
      loaded ??= await loadPalette()
      open = true
    } catch {
      // offline or a stale chunk after a deploy: the field stays closed, a later press retries
    }
  }

  // a pick during this open; the close reports it as a bubbling `change`, as a colour input's
  // dialog did (the image editor's options bar refocuses its text box on one)
  let changed = false

  function close(): void {
    open = false
    const hex = held
    held = null
    if (hex) onPick(hex)
    if (hex || changed) wrap?.dispatchEvent(new Event('change', { bubbles: true }))
    changed = false
  }

  // a held colour is the user's pick even when an outer popover's Escape unmounts the field
  onDestroy(() => {
    if (held) onPick(held)
  })

  // No close on window blur, which a dialog or another window can cause while it is open.
  $effect(() => {
    if (!open) return
    return dismissPopover(close, () => [wrap], { blur: false })
  })
  $effect(() => {
    if (!open || !wrap) return
    return closeOnEscape(wrap, () => {
      // focus first, so a `change` listener may move it on
      ;(split ? caret : face)?.focus()
      close()
    })
  })
</script>

<!-- a press inside a field wrapped in a <label> (Sheets' Format Cells) must not also click the
     well, which would close the palette under the colour square -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  bind:this={wrap}
  class="menu-select"
  class:color-split={split}
  onclick={(event) => event.preventDefault()}
  onchange={(event) => {
    // the hex field's own change on blur is not a pick: only the close reports one
    if (event.target !== wrap) event.stopPropagation()
  }}
>
  <button
    {...rest}
    bind:this={face}
    type="button"
    class={children ? 'color-tool' : 'color-well'}
    data-tip={tip}
    data-command={command}
    data-picker={split ? undefined : ''}
    aria-label={label}
    aria-haspopup={split ? undefined : 'dialog'}
    aria-expanded={split ? undefined : open}
    {disabled}
    style:background={children ? undefined : (held ?? value)}
    onclick={() => (split ? onPick(value) : open ? close() : show())}
  >
    {@render children?.()}
  </button>
  {#if split}
    <button
      bind:this={caret}
      type="button"
      class="color-tool-caret"
      class:is-active={open}
      aria-label={caretLabel ?? label}
      aria-haspopup="dialog"
      aria-expanded={open}
      {disabled}
      onclick={() => (open ? close() : show())}
    >
      {@html trustedHtml(CARET_SVG)}
    </button>
  {/if}
  {#if open && labels && Picker}
    {#snippet palette()}
      <Picker
        className={popClass}
        value={held ?? value}
        {auto}
        themeColors={themeColors ?? labels.themeColors}
        standardColors={standardColors ?? labels.standardColors}
        moreColors={moreColors ?? labels.moreColors}
        {themeSwatches}
        {themeShades}
        {standardSwatches}
        onPick={(hex) => {
          held = null
          onPick(hex ? hex.toLowerCase() : null)
          changed = true
          close()
        }}
        onMoreInput={(hex) => {
          if (!live) held = hex.toLowerCase()
          else {
            onPick(hex.toLowerCase())
            changed = true
          }
        }}
      />
    {/snippet}
    {#if popClass}
      {@render palette()}
    {:else}
      <div class="gcp-drop" {@attach dropdownOf(face)}>{@render palette()}</div>
    {/if}
  {/if}
</div>
