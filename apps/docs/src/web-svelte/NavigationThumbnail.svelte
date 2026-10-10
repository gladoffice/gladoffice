<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: migrate lazy canvas page thumbnails to Svelte. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { ThumbSnapshot } from '../renderer/navigation-pages'
  let {
    snap,
    index,
    scale,
    active,
    hit,
    onPick,
    lang,
  }: {
    snap: ThumbSnapshot
    index: number
    scale: number
    active: boolean
    hit: boolean
    onPick(index: number): void
    lang: Lang
  } = $props()
  let host: HTMLButtonElement
  let root = $state<HTMLDivElement>()
  let visible = $state(false)
  const page = $derived(snap.pages[index])
  $effect(() => {
    const io = new IntersectionObserver(
      (entries) => (visible = entries.some((e) => e.isIntersecting)),
      { root: host.closest('.nav-body'), rootMargin: '200px 0px' },
    )
    io.observe(host)
    return () => io.disconnect()
  })
  $effect(() => {
    const el = root
    if (!el || !visible) return
    el.replaceChildren()
    const bottom = page.top + page.height
    for (const block of snap.blocks) {
      if (block.top >= bottom || block.top + block.height <= page.top) continue
      const slot = document.createElement('div')
      slot.className = 'nav-thumb-slot'
      slot.style.top = `${block.top - page.top}px`
      slot.style.left = `${block.left}px`
      slot.style.width = `${block.width}px`
      const clone = block.el.cloneNode(true) as HTMLElement
      clone.style.margin = '0'
      clone.style.transform = 'none'
      clone.removeAttribute('contenteditable')
      // A thumbnail is presentation-only, including embedded editable descendants.
      for (const child of clone.querySelectorAll('[contenteditable], [id]')) {
        child.removeAttribute('contenteditable')
        child.removeAttribute('id')
      }
      clone.removeAttribute('id')
      slot.appendChild(clone)
      el.appendChild(slot)
    }
    return () => el.replaceChildren()
  })
  $effect(() => {
    if (active) host?.scrollIntoView({ block: 'nearest' })
  })
</script>

<button
  bind:this={host}
  type="button"
  class="nav-thumb"
  class:on={active}
  class:hit
  style:width="{snap.pageW * scale}px"
  style:height="{page.height * scale}px"
  aria-label={translate(lang, 'appNavPage', { n: index + 1 })}
  aria-current={active ? 'page' : undefined}
  onclick={() => onPick(index)}
>
  {#if visible}<div
      bind:this={root}
      class="nav-thumb-page doc-page ProseMirror"
      style="width:{snap.pageW}px;height:{page.height}px;transform:scale({scale});{snap.vars}"
      aria-hidden="true"
      inert
    ></div>{/if}
  <span class="nav-thumb-num">{index + 1}</span>
</button>
