<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import { TextSelection } from '@tiptap/pm/state'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { snapshotPages, pageIndexAtY, type ThumbSnapshot } from '../renderer/navigation-pages'
  import NavigationThumbnail from './NavigationThumbnail.svelte'
  let {
    editor,
    zoom,
    width,
    layoutVersion,
    currentPage,
    hitPositions,
    lang,
  }: {
    editor: Editor
    zoom: number
    width: number
    layoutVersion: number
    currentPage: number
    hitPositions: number[] | null
    lang: Lang
  } = $props()
  let snap = $state.raw<ThumbSnapshot | null>(null)
  let wrapHeight = $state(0)
  $effect(() => {
    snap = null
    const wrap = editor.view.dom.closest<HTMLElement>('.page-wrap')
    if (!wrap) return
    const observer = new ResizeObserver(() => (wrapHeight = wrap.offsetHeight))
    observer.observe(wrap)
    return () => observer.disconnect()
  })
  $effect(() => {
    const current = editor,
      factor = zoom
    void layoutVersion
    void wrapHeight
    let raf = 0
    const timer = setTimeout(
      () =>
        (raf = requestAnimationFrame(() => {
          if (!current.isDestroyed) snap = snapshotPages(current.view.dom, factor)
        })),
      250,
    )
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
    }
  })
  const hitPages = $derived.by(() => {
    if (!snap || !hitPositions) return null
    const wrap = editor.view.dom.closest<HTMLElement>('.page-wrap')
    if (!wrap) return null
    const top = wrap.getBoundingClientRect().top
    const pages = new Set<number>()
    for (const pos of hitPositions) {
      try {
        pages.add(pageIndexAtY(snap.pages, (editor.view.coordsAtPos(pos).top - top) / zoom))
      } catch {
        /* Stale document position. */
      }
    }
    return pages
  })
  const scale = $derived(snap ? Math.max(0.05, Math.min(width - 24, 200) / snap.pageW) : 1)
  const indices = $derived(
    snap?.pages.map((_, i) => i).filter((i) => !hitPages || hitPages.has(i)) ?? [],
  )
  function pick(index: number) {
    if (!snap || editor.isDestroyed) return
    const view = editor.view
    const wrap = view.dom.closest<HTMLElement>('.page-wrap')
    const scroller = view.dom.closest<HTMLElement>('.editor-scroll')
    if (!wrap || !scroller) return
    const page = snap.pages[index]
    const wrapTop =
      wrap.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    const target = wrapTop + page.top * zoom - 8
    const onPage = (block: ThumbSnapshot['blocks'][number]) =>
      block.el.isConnected && block.top + block.height > page.top + 1
    const first =
      snap.blocks.find(
        (block) => onPage(block) && block.top >= page.top - 1 && block.top < page.top + page.height,
      ) ?? snap.blocks.find(onPage)
    let pos: number | undefined
    try {
      if (first) pos = view.posAtDOM(first.el, 0)
    } catch {
      /* Stale block: the page is still shown. */
    }
    if (pos !== undefined) {
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos), 1)))
      view.focus()
    }
    // scrolled last: WebKit scrolls a focused editor to its old DOM selection first
    scroller.scrollTop = target
  }
</script>

{#if !snap}<div class="nav-empty">{translate(lang, 'appNavPagesPending')}</div>
{:else if !indices.length}<div class="nav-empty">{translate(lang, 'appNavNoResults')}</div>
{:else}<div class="nav-pages">
    {#each indices as index (index)}<NavigationThumbnail
        {snap}
        {index}
        {scale}
        active={currentPage === index + 1}
        hit={!!hitPages?.has(index)}
        onPick={pick}
        {lang}
      />{/each}
  </div>{/if}
