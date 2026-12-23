<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The ribbon's font box (docs/spec/fonts.md, Sheets): the selection's family on a
     button that opens the shared font picker, fetched on first open. Device fonts are
     listed in full only from the picker's own "Show all fonts on this device" row. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { closeOnEscape, dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { CARET_SVG } from '@gladoffice/ui/svelte/menu'
  import { getChrome } from '../context'
  import { applyFontFamily, loadFontPicker, pickerTranslate } from '../font-family'

  let {
    label,
    value,
    command,
  }: {
    label: string
    value: string
    /** the box's command id (`data-command`) */ command?: string | undefined
  } = $props()

  const chrome = getChrome()
  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  let picker: ReturnType<typeof loadFontPicker> | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })
  $effect(() => {
    if (open && wrap) return closeOnEscape(wrap, close)
  })

  /** closed from inside the list: its focus goes back to the box */
  function close(): void {
    open = false
    wrap?.querySelector('button')?.focus()
  }

  function toggle(): void {
    picker ??= loadFontPicker()
    open = !open
  }
</script>

<div bind:this={wrap} class="menu-select">
  <button
    type="button"
    class="select-like font-name"
    data-command={command}
    aria-label={label}
    data-tip={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={toggle}
  >
    <span class="menu-select-value">{value}</span>{@html trustedHtml(CARET_SVG)}
  </button>
  {#if open && picker}
    <div class="menu-select-drop font-picker-drop">
      {#await picker then { default: FontPicker }}
        <FontPicker
          {value}
          t={pickerTranslate(chrome)}
          lang={chrome.lang}
          height={300}
          onPick={(family) => {
            close()
            void applyFontFamily(chrome, family)
          }}
        />
      {:catch}
        <!-- offline before the chunk was cached: nothing to show -->
      {/await}
    </div>
  {/if}
</div>
