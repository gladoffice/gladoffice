<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The Design card's sizes (docs/spec/shell.md, Create › Design sizes): a menu of
  // common sizes and a custom size; the card itself still opens a square design.
  import { htmlLang } from '@gladoffice/i18n'
  import { onDestroy } from 'svelte'
  import type { DesignBlank } from '@gladoffice/platform'
  import { DESIGN_SIZE_MAX, DESIGN_SIZE_MIN, designSizes } from '../file-kind'
  import { currentLang, t } from '../i18n/runtime.svelte'

  let {
    onCreate,
    open = $bindable(false),
  }: { onCreate(blank: DesignBlank): void; open?: boolean } = $props()
  let root: HTMLElement
  let button = $state<HTMLButtonElement>()
  let list = $state<HTMLElement>()
  let dialog = $state<HTMLDialogElement>()
  let width = $state(1080)
  let height = $state(1080)
  let pointer = 'mouse'
  let closeTimer: number | undefined
  onDestroy(() => clearTimeout(closeTimer))
  const number = $derived(new Intl.NumberFormat(htmlLang(currentLang())))
  const size = (w: number, h: number) => `${number.format(w)} × ${number.format(h)}`
  const valid = (value: number) =>
    Number.isInteger(value) && value >= DESIGN_SIZE_MIN && value <= DESIGN_SIZE_MAX

  function show(focusFirst = false): void {
    clearTimeout(closeTimer)
    open = true
    if (focusFirst)
      queueMicrotask(() => list?.querySelector<HTMLElement>('[role="menuitem"]')?.focus())
  }
  function hide(focusButton = true): void {
    clearTimeout(closeTimer)
    open = false
    if (focusButton) button?.focus()
  }
  function enter(event: PointerEvent): void {
    pointer = event.pointerType
    if (pointer === 'mouse') show()
  }
  function leave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') closeTimer = window.setTimeout(() => hide(false), 250)
  }
  function press(event: MouseEvent): void {
    if (event.detail === 0) show(true)
    else if (pointer !== 'mouse' && open) hide(false)
    else show()
  }
  function choose(blank: { width: number; height: number }): void {
    hide(false)
    onCreate({ width: blank.width, height: blank.height, name: t('untitled_design') })
  }
  function custom(): void {
    hide(false)
    dialog?.showModal()
  }
  function submit(event: SubmitEvent): void {
    event.preventDefault()
    if (!valid(width) || !valid(height)) return
    dialog?.close()
    choose({ width, height })
  }
  function keydown(event: KeyboardEvent): void {
    if (!open) return
    if (event.key === 'Escape') {
      event.preventDefault()
      hide()
      return
    }
    if (event.key === 'Tab') return hide(false)
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = [...(list?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (open && !root.contains(event.target as Node)) hide(false)
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="design-sizes"
  bind:this={root}
  onpointerenter={enter}
  onpointerleave={leave}
  onkeydown={keydown}
  onfocusout={(event) => {
    if (!root.contains(event.relatedTarget as Node)) hide(false)
  }}
>
  <button
    class="design-size-button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={t('designSizes')}
    title={t('designSizes')}
    bind:this={button}
    onpointerdown={(event) => (pointer = event.pointerType)}
    onclick={press}
    onkeydown={(event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        show(true)
      }
    }}
    ><svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      ><path d="m9 9-5-5m11 5 5-5M9 15l-5 5m11-5 5 5M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5" /></svg
    ></button
  >
  {#if open}
    <div class="design-size-list" role="menu" aria-label={t('designSizes')} bind:this={list}>
      {#each designSizes as preset (preset.id)}
        <button role="menuitem" tabindex="-1" data-size={preset.id} onclick={() => choose(preset)}
          ><span>{t(`size_${preset.id}`)}</span><span class="design-size-px"
            >{size(preset.width, preset.height)}</span
          ></button
        >
      {/each}
      <button role="menuitem" tabindex="-1" data-size="custom" onclick={custom}
        >{t('customSize')}</button
      >
    </div>
  {/if}
</div>

<dialog
  class="shell-dialog custom-size-dialog"
  aria-labelledby="custom-size-title"
  bind:this={dialog}
>
  <form onsubmit={submit}>
    <h2 id="custom-size-title">{t('customSizeTitle')}</h2>
    <div class="custom-size-fields">
      <label
        >{t('sizeWidth')}<input
          type="number"
          name="width"
          min={DESIGN_SIZE_MIN}
          max={DESIGN_SIZE_MAX}
          step="1"
          required
          bind:value={width}
        /></label
      >
      <label
        >{t('sizeHeight')}<input
          type="number"
          name="height"
          min={DESIGN_SIZE_MIN}
          max={DESIGN_SIZE_MAX}
          step="1"
          required
          bind:value={height}
        /></label
      >
    </div>
    <div class="dialog-actions">
      <button type="button" class="quiet-button" onclick={() => dialog?.close()}
        >{t('cancel')}</button
      >
      <button class="primary-button" disabled={!valid(width) || !valid(height)}
        >{t('createDesign')}</button
      >
    </div>
  </form>
</dialog>
