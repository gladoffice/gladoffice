<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Text tool's Font (docs/spec/image-editor.md, Tools › Text): the family on a button that
     opens the suite's shared font picker (@gladoffice/fonts, docs/spec/fonts.md) under it, with
     every GladOffice font and the device's own; the picker loads on the first open. -->
<script lang="ts">
  import { isLang } from '@gladoffice/i18n'
  import { dropdownOf } from '@gladoffice/ui/menu-position'
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { lateText, type LateKey } from '../late/strings.svelte'

  let {
    /** the family; empty when the selected characters have several (shown as a dash) */
    value,
    label,
    code,
    onPick,
  }: {
    value: string
    /** the button's name (Font) */
    label: string
    /** the UI language */
    code: string
    onPick: (family: string) => void
  } = $props()

  /** the picker's English strings (FONT_PICKER_STRINGS) as late keys; the filters are not shown */
  const KEYS: Readonly<Record<string, LateKey>> = {
    'On this device': 'fontOnDevice',
    'GladOffice fonts': 'fontGladOffice',
    'In this document': 'fontInDocument',
    'Show all fonts on this device': 'fontShowAll',
    'Not available on this device': 'fontUnavailable',
    'Search {count} fonts…': 'fontSearch',
    'No fonts match': 'fontNoMatch',
  }
  const t = (source: string, params?: Record<string, string | number>) => {
    const key = KEYS[source]
    return key ? lateText(code, key, params) : source === 'Font family' ? label : source
  }

  let open = $state(false)
  let button = $state<HTMLButtonElement>()
  let drop = $state<HTMLDivElement>()
  const picker = $derived(open ? import('@gladoffice/fonts/FontPicker.svelte') : undefined)

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [button, drop],
    )
  })
</script>

<button
  bind:this={button}
  type="button"
  class="pe-font-button"
  aria-label={label}
  title={label}
  aria-haspopup="listbox"
  aria-expanded={open}
  onclick={() => (open = !open)}
  data-pe-font><span class="pe-font-name" style:font-family={value ? `"${value}"` : undefined}>{value || '—'}</span><span class="pe-font-arrow" aria-hidden="true"></span></button
>
{#if open && picker}
  <div class="pe-font-drop" bind:this={drop} {@attach dropdownOf(button)} data-pe-font-picker>
    {#await picker then { default: FontPicker }}
      <FontPicker
        {value}
        {t}
        lang={isLang(code) ? code : 'en'}
        height={280}
        onPick={(family) => {
          // the focus goes back to the button before the picker goes, so it stays in the
          // options bar and an open text box stays open (Tools › Text)
          button?.focus({ preventScroll: true })
          open = false
          onPick(family)
        }}
      />
    {:catch}
      <!-- offline before the chunk was cached: nothing to show -->
    {/await}
  </div>
{/if}

<style>
  .pe-font-button {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 160px;
    cursor: pointer;
  }
  .pe-font-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pe-font-arrow {
    flex: none;
    width: 0;
    height: 0;
    border-inline: 4px solid transparent;
    border-top: 5px solid currentColor;
  }
  .pe-font-drop {
    position: fixed;
    z-index: 1050;
    width: 260px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
</style>
