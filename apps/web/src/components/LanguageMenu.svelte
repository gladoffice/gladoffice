<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
  import { icon } from '../icons'
  import { nativeLanguageNames } from '../language-names'
  import type { LanguageLink } from '../topbar'
  let {
    lang,
    languages,
    label,
    onChoose,
  }: {
    lang: Lang
    languages: LanguageLink[]
    label: string
    onChoose?: (lang: Lang) => Promise<unknown>
  } = $props()

  // Opens on mouse hover, on tap or click, and on keyboard focus (docs/spec/shell.md).
  let open = $state(false)
  // The menu's three columns: the two long names (Bahasa Indonesia, Bahasa Melayu) trade
  // places with Tiếng Việt and Hebrew so both land in the last column (owner, 2026-10-26).
  const swaps: [Lang, Lang][] = [
    ['id', 'vi'],
    ['ms', 'he'],
  ]
  const ordered = $derived.by(() => {
    const out = [...languages]
    for (const [a, b] of swaps) {
      const i = out.findIndex((entry) => entry.code === a)
      const j = out.findIndex((entry) => entry.code === b)
      if (i >= 0 && j >= 0) [out[i], out[j]] = [out[j], out[i]]
    }
    return out
  })
  // the last input: a pointer type, or 'keyboard'
  let pointer = 'mouse'
  // set while the menu hands focus back to its button, which must not reopen it
  let returning = false
  let closeTimer: number | undefined
  let root: HTMLDetailsElement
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
    await onChoose?.(lang)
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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- its open list is no part of a title bar's drag region (shell.md, Header) -->
<details
  class="language-menu"
  data-tauri-drag-region="false"
  {open}
  bind:this={root}
  onpointerenter={enter}
  onpointerleave={leave}
  onkeydown={keydown}
  onfocusout={(event) => {
    if (!root.contains(event.relatedTarget as Node)) hide()
  }}
>
  <!-- Keep the same button role as the app language control. -->
  <!-- svelte-ignore a11y_no_redundant_roles -->
  <summary
    class="icon-button language-button"
    id="language-button"
    role="button"
    aria-haspopup="menu"
    aria-expanded={onChoose ? open : undefined}
    aria-controls="language-list"
    aria-label={label}
    title={label}
    onfocus={focused}
    onclick={(event) => {
      event.preventDefault()
      press(event)
    }}>{@html trustedHtml(icon('language'))}</summary
  >
  <div
    class="language-list menu-pop"
    id="language-list"
    hidden={onChoose ? !open : undefined}
    inert={onChoose ? !open : undefined}
    role={onChoose && open ? 'menu' : undefined}
    aria-label={label}
    bind:this={list}
  >
    {#each ordered as entry (entry.code)}
      <a
        href={entry.href}
        data-file-href={entry.fileHref}
        hreflang={entry.code === 'zh' ? 'zh-CN' : entry.code}
        role={onChoose ? 'menuitemradio' : undefined}
        aria-checked={onChoose ? entry.code === lang : undefined}
        aria-current={entry.code === lang ? 'true' : undefined}
        lang={htmlLang(entry.code)}
        dir={htmlDir(entry.code)}
        tabindex={onChoose ? -1 : undefined}
        onclick={onChoose
          ? (event) => {
              event.preventDefault()
              void choose(entry.code)
            }
          : undefined}>{nativeLanguageNames[entry.code]}</a
      >
    {/each}
  </div>
</details>
