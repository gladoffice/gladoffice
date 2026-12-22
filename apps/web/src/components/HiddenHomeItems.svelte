<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { htmlLang } from '@gladoffice/i18n'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import type { HomeItem } from '../home-layout'

  /**
   * Hidden Home items (docs/spec/shell.md, Home choices). An item with `href` opens by a
   * link to that address (a library); one with `open: false` has Restore only.
   */
  let {
    items,
    onOpen,
    onRestore,
    onRestoreAll,
  }: {
    items: { id: HomeItem; label: string; open: boolean; href?: string }[]
    onOpen: (id: HomeItem) => void
    onRestore: (id: HomeItem) => void
    onRestoreAll: () => void
  } = $props()
  let open = $state(false)
  let root: HTMLDivElement
  let trigger: HTMLButtonElement
  let wasOpen = false
  let closeTimer: number | undefined
  const label = $derived(
    t('hiddenHomeItemsCount', {
      count: new Intl.NumberFormat(htmlLang(currentLang())).format(items.length),
    }),
  )
  onDestroy(() => clearTimeout(closeTimer))

  $effect(() => {
    if (!open) return
    return onPressOutside(
      () => root,
      () => (open = false),
      { capture: false },
    )
  })
  function escape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault()
    trigger.focus()
    open = false
  }
</script>

<svelte:window onkeydown={escape} />

<div
  class="hidden-home-items"
  bind:this={root}
  onpointerenter={(event) => {
    clearTimeout(closeTimer)
    if (event.pointerType === 'mouse') open = true
  }}
  onpointerleave={(event) => {
    // a finger that lifts leaves too
    if (event.pointerType === 'mouse' && !root.contains(document.activeElement))
      closeTimer = window.setTimeout(() => (open = false), 250)
  }}
  onfocusout={(event) => {
    // Safari focuses no button on a press, so the focus goes nowhere when one in the list is
    // pressed; closing then would take the button away before its click
    const to = event.relatedTarget
    if (to instanceof Node && !root.contains(to)) open = false
  }}
  role="presentation"
>
  <button
    class="icon-button hidden-items-trigger"
    bind:this={trigger}
    title={label}
    aria-expanded={open}
    aria-controls="home-hidden-items"
    onfocus={() => {
      clearTimeout(closeTimer)
      open = true
    }}
    onpointerdown={() => (wasOpen = open)}
    onclick={(event) => (open = event.detail === 0 || !wasOpen)}
    ><svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      ><path
        d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.8 5.2A10.8 10.8 0 0 1 12 5c6 0 10 7 10 7a16 16 0 0 1-3.1 3.8M6 6.1A20 20 0 0 0 2 12s4 7 10 7a11 11 0 0 0 5-1.3"
      /></svg
    ><span>{label}</span></button
  >
  <div id="home-hidden-items" class="hidden-items-dropdown menu-pop" hidden={!open}>
    <strong class="hidden-items-title">{t('hiddenHomeItems')}</strong>
    {#each items as item (item.id)}
      <div class="hidden-home-item" role="group" aria-label={item.label}>
        <span>{item.label}</span>
        {#if item.href}
          <a
            class="quiet-button"
            href={item.href}
            onclick={(event) => {
              if (!plainClick(event)) return
              event.preventDefault()
              open = false
              onOpen(item.id)
            }}>{t('openHiddenItem')}</a
          >
        {:else if item.open}
          <button
            class="quiet-button"
            onclick={() => {
              open = false
              onOpen(item.id)
            }}>{t('openHiddenItem')}</button
          >
        {/if}
        <button
          class="quiet-button hidden-item-restore"
          onclick={() => {
            trigger.focus({ preventScroll: true })
            onRestore(item.id)
          }}>{t('restore')}</button
        >
      </div>
    {/each}
    {#if items.length > 1}
      <div class="hidden-items-footer">
        <button
          class="quiet-button"
          onclick={() => {
            open = false
            onRestoreAll()
          }}>{t('restoreAll')}</button
        >
      </div>
    {/if}
  </div>
</div>
