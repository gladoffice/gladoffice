<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of ColorDropdown.tsx for the chrome. -->
<!-- A colour tool and the Word-style palette anchored below it (.menu-select /
     .sheets-color-pop). The ribbon passes a glyph with a colour bar as `children`;
     dialogs get a plain colour well. As an Excel split button the face applies the
     current colour and the caret opens the palette. No close on window blur: the
     native "More Colors" dialog blurs the window while it is open. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { getChrome } from '../context'
  import { ICONS } from '../icons'
  import { dismissPopover } from '../popover'
  import ColorPicker from './ColorPicker.svelte'

  let {
    label,
    tip,
    value,
    auto,
    disabled = false,
    split = false,
    onPick,
    children,
  }: {
    label: string
    tip?: string | undefined
    /** #rrggbb */
    value: string
    /** label of the automatic / no-fill entry; picking it emits null */
    auto?: string | undefined
    disabled?: boolean
    split?: boolean
    onPick: (hex: string | null) => void
    children?: Snippet
  } = $props()

  const chrome = getChrome()
  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
      { blur: false },
    )
  })
</script>

<div bind:this={wrap} class="menu-select" class:color-split={split}>
  <button
    type="button"
    class={children ? 'color-tool' : 'color-well'}
    data-tip={tip}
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
      type="button"
      class="color-tool-caret"
      class:is-active={open}
      aria-label={chrome.t('colorOptions', { label })}
      aria-haspopup="dialog"
      aria-expanded={open}
      {disabled}
      onclick={() => (open = !open)}
    >
      {@html ICONS.caret}
    </button>
  {/if}
  {#if open}
    <ColorPicker
      className="sheets-color-pop"
      {value}
      {auto}
      themeColors={chrome.t('appThemeColors')}
      standardColors={chrome.t('appStandardColors')}
      moreColors={chrome.t('appMoreColors')}
      onPick={(hex) => {
        onPick(hex ? hex.toLowerCase() : null)
        open = false
      }}
      onMoreInput={(hex) => onPick(hex.toLowerCase())}
    />
  {/if}
</div>
