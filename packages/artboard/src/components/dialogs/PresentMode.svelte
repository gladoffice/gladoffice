<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight, stepShown } from '../../utils/pages'
  import { safeLinkUrl } from '../../utils/links'
  import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
  import { oabPlayer } from '../../animation/player'
  import { buildTimeline } from '../../animation/timeline'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Full-screen presenter: one page at a time, scaled to fit.
   * → / Space / PageDown / click = next build or page · ← / PageUp = back (shown finished)
   * · Home/End · Esc = exit. Entrance animations, click builds, page transitions and links play.
   */
  type Nav = 'forward' | 'back'

  let index = $state(editor.pageIndex)
  let nav = $state<Nav>('forward')
  let size = $state({ w: window.innerWidth, h: window.innerHeight })
  let chrome = $state(true)
  let root: HTMLElement
  /** the current page's node (a new one per page) */
  let pageNode = $state<HTMLElement>()
  let player: ReturnType<typeof oabPlayer> | null = null
  let hideTimer: ReturnType<typeof setTimeout> | undefined

  const doc = $derived(editor.doc)
  const count = $derived(doc.pages.length)
  const page = $derived(doc.pages[Math.min(index, count - 1)])
  const ph = $derived(pageHeight(doc, page))
  // long web pages fit the width and scroll; everything else fits the screen
  const long = $derived(ph / doc.width > (size.h / size.w) * 1.6)
  const scale = $derived(long ? size.w / doc.width : Math.min(size.w / doc.width, size.h / ph))
  const hasBuilds = $derived(buildTimeline(page).clicks.length > 0)

  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    ui.presenting = false
    // leave the editor on the page the talk ended on
    editor.setPageIndex(index)
  }

  const go = (i: number, how: Nav = i < index ? 'back' : 'forward') => {
    nav = how
    index = Math.max(0, Math.min(count - 1, i))
  }
  /** the next or previous page the talk shows (hidden slides are skipped) */
  const nextIndex = $derived(stepShown(doc.pages, index, 1))
  const prevIndex = $derived(stepShown(doc.pages, index, -1))
  /** the next click build, or the next page once the builds are used up */
  const forward = () => {
    if (!player?.next() && nextIndex !== index) go(nextIndex, 'forward')
  }
  const back = () => {
    if (prevIndex !== index) go(prevIndex, 'back')
  }

  const poke = () => {
    chrome = true
    clearTimeout(hideTimer)
    hideTimer = setTimeout(() => (chrome = false), 2200)
  }

  $effect(() => {
    root.requestFullscreen?.().catch(() => undefined)
    poke()
    const onResize = () => (size = { w: window.innerWidth, h: window.innerHeight })
    // leaving fullscreen with the browser's own Esc ends the presentation
    const onFs = () => {
      if (!document.fullscreenElement) ui.presenting = false
    }
    const onKey = (e: KeyboardEvent) => {
      // on a long page the up/down arrows scroll it instead of turning pages
      if (long && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) forward()
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) back()
      else if (e.key === 'Home') go(stepShown(doc.pages, -1, 1))
      else if (e.key === 'End') go(stepShown(doc.pages, doc.pages.length, -1), 'back')
      else if (e.key === 'Escape') exit()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFs)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFs)
      window.removeEventListener('keydown', onKey, true)
      clearTimeout(hideTimer)
    }
  })

  // start each page hidden and play it in, or show it finished when coming back to it
  $effect(() => {
    const node = pageNode
    if (!node) return
    return untrack(() => {
      // a new page starts at its top (the previous one may have been scrolled)
      root.scrollTop = 0
      const p = oabPlayer(node, buildTimeline(page))
      player = p
      if (nav === 'back') p.finish()
      else {
        p.reset()
        void p.playAuto()
      }
      return () => p.finish()
    })
  })

  const onClick = (e: MouseEvent) => {
    const linked = (e.target as HTMLElement).closest?.('[data-link-page],[data-link-url]')
    const target = linked?.getAttribute('data-link-page')
    const url = linked?.getAttribute('data-link-url')
    if (target) {
      const i = doc.pages.findIndex((p) => p.id === target)
      // a link to a deleted page is ignored
      if (i >= 0) return go(i, 'forward')
    } else if (url) {
      const safe = safeLinkUrl(url)
      if (safe) window.open(safe, '_blank', 'noopener')
      return
    }
    // left part goes back, the rest forward (like most slide viewers)
    if (e.clientX < window.innerWidth * 0.3) back()
    else forward()
  }

  const ROUND_BTN = 'flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15'
</script>

<svelte:head>
  {@html `<style>${ANIMATION_CSS}</style>`}
</svelte:head>

<div
  bind:this={root}
  role="presentation"
  class="fixed inset-0 z-[120] flex select-none justify-center bg-black {long
    ? 'items-start overflow-y-auto overflow-x-hidden'
    : 'items-center overflow-hidden'}"
  style:cursor={chrome ? 'default' : 'none'}
  onpointermove={poke}
  onclick={onClick}
>
  {#key page.id}
    <div
      class="oab-tr"
      style:width="{doc.width * scale}px"
      style:height="{ph * scale}px"
      style:animation={page.transition && nav === 'forward'
        ? transitionAnimation(page.transition.effect, page.transition.duration)
        : undefined}
    >
      <div bind:this={pageNode} style:transform="scale({scale})" style:transform-origin="0 0">
        <PageRenderer
          {page}
          width={doc.width}
          height={ph}
          number={Math.min(index, count - 1) + 1}
        />
      </div>
    </div>
  {/key}

  <div
    role="toolbar"
    tabindex="-1"
    class="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-scrim/75 px-2 py-1 text-white shadow-lg backdrop-blur transition-opacity {chrome
      ? 'opacity-100'
      : 'opacity-0'}"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <button
      type="button"
      aria-label={t('Previous page')}
      onclick={back}
      disabled={prevIndex === index}
      class="{ROUND_BTN} disabled:opacity-30"
    >
      <Icon icon={ChevronLeft} size={18} />
    </button>
    <span class="min-w-14 text-center text-xs font-semibold tabular-nums">
      {index + 1} / {count}
    </span>
    <button
      type="button"
      aria-label={t('Next page')}
      onclick={forward}
      disabled={nextIndex === index && !hasBuilds}
      class="{ROUND_BTN} disabled:opacity-30"
    >
      <Icon icon={ChevronRight} size={18} />
    </button>
    <span class="mx-1 h-4 w-px bg-white/25"></span>
    <button
      type="button"
      aria-label={t('Exit presentation')}
      title={t('Exit presentation (Esc)')}
      onclick={exit}
      class={ROUND_BTN}
    >
      <Icon icon={X} size={16} />
    </button>
  </div>
</div>
