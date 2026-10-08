<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang, LANGS, type Lang } from '@gladoffice/i18n'
  import { icon } from '../icons'
  import { nativeLanguageNames } from '../language'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { changeLanguage } from '../lib/language-switch'

  // Opens on mouse hover, on tap or click, and from the keyboard.
  let open = $state(false)
  let pointer = 'mouse'
  let closeTimer: number | undefined
  let root: HTMLElement
  let list = $state<HTMLElement>()

  function show(focusCurrent = false): void {
    clearTimeout(closeTimer)
    open = true
    if (focusCurrent)
      queueMicrotask(() =>
        list?.querySelector<HTMLElement>('[aria-checked="true"], [role="menuitemradio"]')?.focus(),
      )
  }
  function hide(): void {
    clearTimeout(closeTimer)
    open = false
  }
  function enter(event: PointerEvent): void {
    pointer = event.pointerType
    if (pointer === 'mouse') show()
  }
  function leave(event: PointerEvent): void {
    if (event.pointerType === 'mouse') closeTimer = window.setTimeout(hide, 250)
  }
  function press(): void {
    // A mouse already opened the menu by hovering; a tap or a key toggles it.
    if (pointer === 'mouse' && open) return
    if (open) hide()
    else show(pointer !== 'mouse' && pointer !== 'touch')
  }
  async function choose(lang: Lang): Promise<void> {
    hide()
    root.querySelector<HTMLElement>('.language-button')?.focus()
    await changeLanguage(lang)
  }
  function keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      hide()
      root.querySelector<HTMLElement>('.language-button')?.focus()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!open) return show(true)
    const items = [...(list?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  function outside(event: PointerEvent): void {
    if (open && !root.contains(event.target as Node)) hide()
  }
</script>

<svelte:window onpointerdown={outside} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="language-menu"
  bind:this={root}
  onpointerenter={enter}
  onpointerleave={leave}
  onpointerdown={(event) => (pointer = event.pointerType)}
  onkeydown={keydown}
  onfocusout={(event) => {
    if (!root.contains(event.relatedTarget as Node)) hide()
  }}
>
  <button
    class="icon-button language-button"
    id="language-button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={t('language')}
    title={t('language')}
    onclick={press}>{@html icon('language')}</button
  >
  {#if open}
    <div class="language-list" role="menu" aria-label={t('language')} bind:this={list}>
      {#each LANGS as code (code)}
        <button
          role="menuitemradio"
          aria-checked={code === currentLang()}
          lang={htmlLang(code)}
          tabindex="-1"
          onclick={() => choose(code)}>{nativeLanguageNames[code]}</button
        >
      {/each}
    </div>
  {/if}
</div>
