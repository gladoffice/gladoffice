<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang, LANGS, type Lang } from '@gladoffice/i18n'
  import { icon } from '../icons'
  import { nativeLanguageNames } from '../language'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { changeLanguage } from '../lib/language-switch'

  // Opens on mouse hover, on tap or click, and on keyboard focus (docs/spec/shell.md).
  let open = $state(false)
  // the last input: a pointer type, or 'keyboard'
  let pointer = 'mouse'
  // set while the menu hands focus back to its button, which must not reopen it
  let returning = false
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
  function press(event: MouseEvent): void {
    // Enter and Space click with detail 0
    const keyboard = event.detail === 0
    // A mouse already opened the menu by hovering; a tap or a key toggles it.
    if (!keyboard && pointer === 'mouse' && open) return
    if (open) hide()
    else show(keyboard || (pointer !== 'mouse' && pointer !== 'touch'))
  }
  function focused(): void {
    if (pointer === 'keyboard' && !returning) show()
  }
  function returnFocus(): void {
    returning = true
    root.querySelector<HTMLElement>('.language-button')?.focus()
    returning = false
  }
  async function choose(lang: Lang): Promise<void> {
    hide()
    returnFocus()
    await changeLanguage(lang)
  }
  function keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      hide()
      returnFocus()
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
    pointer = event.pointerType
    if (open && !root.contains(event.target as Node)) hide()
  }
</script>

<svelte:window onpointerdown={outside} onkeydowncapture={() => (pointer = 'keyboard')} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="language-menu"
  bind:this={root}
  onpointerenter={enter}
  onpointerleave={leave}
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
    aria-controls="language-list"
    aria-label={t('language')}
    title={t('language')}
    onfocus={focused}
    onclick={press}>{@html icon('language')}</button
  >
  <div
    class="language-list"
    id="language-list"
    role="menu"
    aria-label={t('language')}
    hidden={!open}
    inert={!open}
    bind:this={list}
  >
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
</div>
