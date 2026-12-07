<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of ColorDropdown.tsx for the chrome, moved from the
     Sheets chrome (@gladoffice/ui/svelte/ColorDropdown.svelte); labels and palette come in
     as props. -->
<!-- A colour tool and the Word-style palette anchored below it (.menu-select and the
     `popClass` panel). A ribbon passes a glyph with a colour bar as `children`;
     dialogs get a plain colour well. As an Excel split button the face applies the
     current colour and the caret opens the palette. No close on window blur: the
     native "More Colors" dialog blurs the window while it is open. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { Snippet } from 'svelte'
  import type { ColorSwatch } from '../color-palette'
  import { closeOnEscape, dismissPopover } from '../popover-dismiss'
  import ColorPicker from './ColorPicker.svelte'
  import { CARET_SVG } from '../caret'

  let {
    label,
    tip,
    value,
    auto,
    disabled = false,
    split = false,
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
  }: {
    label: string
    tip?: string | undefined
    /** #rrggbb */
    value: string
    /** label of the automatic / no-fill entry; picking it emits null */
    auto?: string | undefined
    disabled?: boolean
    split?: boolean
    /** aria-label of the split button's caret (e.g. "Font Color options"); defaults to `label` */
    caretLabel?: string | undefined
    /** palette section titles (see ColorPicker) */
    themeColors: string
    standardColors: string
    /** label of the native-picker row; omitted hides it */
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
  } = $props()

  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  let face: HTMLButtonElement | undefined = $state()
  let caret: HTMLButtonElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
      { blur: false },
    )
  })
  $effect(() => {
    if (!open || !wrap) return
    return closeOnEscape(wrap, () => {
      open = false
      ;(split ? caret : face)?.focus()
    })
  })
</script>

<div bind:this={wrap} class="menu-select" class:color-split={split}>
  <button
    bind:this={face}
    type="button"
    class={children ? 'color-tool' : 'color-well'}
    data-tip={tip}
    data-command={command}
    aria-label={label}
    aria-haspopup={split ? undefined : 'dialog'}
    aria-expanded={split ? undefined : open}
    {disabled}
    style:background={children ? undefined : value}
    onclick={() => (split ? onPick(value) : (open = !open))}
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
      onclick={() => (open = !open)}
    >
      {@html trustedHtml(CARET_SVG)}
    </button>
  {/if}
  {#if open}
    <ColorPicker
      className={popClass}
      {value}
      {auto}
      {themeColors}
      {standardColors}
      {moreColors}
      {themeSwatches}
      {themeShades}
      {standardSwatches}
      onPick={(hex) => {
        onPick(hex ? hex.toLowerCase() : null)
        open = false
      }}
      onMoreInput={(hex) => onPick(hex.toLowerCase())}
    />
  {/if}
</div>
