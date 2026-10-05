import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { PageRenderer } from '../canvas/renderers'
import { useUi } from '../uiState'
import { pageHeight } from '../../utils/pages'
import { safeLinkUrl } from '../../utils/links'
import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
import { oabPlayer } from '../../animation/player'
import { buildTimeline } from '../../animation/timeline'

type Nav = 'forward' | 'back'

/**
 * Full-screen presenter: one page at a time, scaled to fit.
 * → / Space / PageDown / click = next build or page · ← / PageUp = back (shown finished)
 * · Home/End · Esc = exit. Entrance animations, click builds, page transitions and links play.
 */
export function PresentMode() {
  const presenting = useUi((s) => s.presenting)
  if (!presenting) return null
  return <Presenter />
}

function Presenter() {
  const t = useT()
  const doc = useEditor((s) => s.doc)
  const setPresenting = useUi((s) => s.setPresenting)
  const [index, setIndex] = useState(() => useEditor.getState().pageIndex)
  const [nav, setNav] = useState<Nav>('forward')
  const pageRef = useRef<HTMLDivElement>(null)
  const player = useRef<ReturnType<typeof oabPlayer> | null>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const [chrome, setChrome] = useState(true)
  const rootRef = useRef<HTMLDivElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const count = doc.pages.length

  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    setPresenting(false)
    // leave the editor on the page the talk ended on
    useEditor.getState().setPageIndex(index)
  }

  const go = (i: number, how: Nav = i < index ? 'back' : 'forward') => {
    setNav(how)
    setIndex(Math.max(0, Math.min(count - 1, i)))
  }
  /** the next click build, or the next page once the builds are used up */
  const forward = () => {
    if (player.current?.next()) return
    go(index + 1, 'forward')
  }

  useEffect(() => {
    rootRef.current?.requestFullscreen?.().catch(() => undefined)
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    const onFs = () => {
      // leaving fullscreen with the browser's own Esc ends the presentation
      if (!document.fullscreenElement) setPresenting(false)
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  const page = doc.pages[Math.min(index, count - 1)]
  const ph = pageHeight(doc, page)
  // long web pages fit the width and scroll; everything else fits the screen
  const long = ph / doc.width > (size.h / size.w) * 1.6

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // on a long page the up/down arrows scroll it instead of turning pages
      if (long && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) forward()
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(index - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(count - 1, 'back')
      else if (e.key === 'Escape') exit()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [index, count, long])

  const poke = () => {
    setChrome(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setChrome(false), 2200)
  }
  useEffect(() => {
    poke()
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [])


  // start each page hidden and play it in, or show it finished when coming back to it
  // biome-ignore lint/correctness/useExhaustiveDependencies: replay only when the page changes
  useLayoutEffect(() => {
    const el = pageRef.current
    if (!el) return
    // a new page starts at its top (the previous one may have been scrolled)
    if (rootRef.current) rootRef.current.scrollTop = 0
    const p = oabPlayer(el, buildTimeline(page))
    player.current = p
    if (nav === 'back') p.finish()
    else {
      p.reset()
      void p.playAuto()
    }
    return () => p.finish()
  }, [page.id])

  const hasBuilds = buildTimeline(page).clicks.length > 0
  const scale = long ? size.w / doc.width : Math.min(size.w / doc.width, size.h / ph)

  return createPortal(
    <div
      ref={rootRef}
      className={`fixed inset-0 z-[120] flex select-none justify-center bg-black ${
        long ? 'items-start overflow-y-auto overflow-x-hidden' : 'items-center overflow-hidden'
      }`}
      style={{ cursor: chrome ? 'default' : 'none' }}
      onPointerMove={poke}
      onClick={(e) => {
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
        if (e.clientX < window.innerWidth * 0.3) go(index - 1)
        else forward()
      }}
    >
      <style>{ANIMATION_CSS}</style>
      <div
        key={page.id}
        className="oab-tr"
        style={{
          width: doc.width * scale,
          height: ph * scale,
          animation:
            page.transition && nav === 'forward'
              ? transitionAnimation(page.transition.effect, page.transition.duration)
              : undefined,
        }}
      >
        <div ref={pageRef} style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          <PageRenderer page={page} width={doc.width} height={ph} />
        </div>
      </div>

      <div
        className={`absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-ink-950/75 px-2 py-1 text-white shadow-lg backdrop-blur transition-opacity ${
          chrome ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label={t('Previous page')}
          onClick={() => go(index - 1)}
          disabled={index === 0}
          className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-30"
        >
          <ChevronLeft size={18} />
        </button>
        <span className="min-w-14 text-center text-xs font-semibold tabular-nums">
          {index + 1} / {count}
        </span>
        <button
          type="button"
          aria-label={t('Next page')}
          onClick={forward}
          disabled={index === count - 1 && !hasBuilds}
          className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-30"
        >
          <ChevronRight size={18} />
        </button>
        <span className="mx-1 h-4 w-px bg-white/25" />
        <button
          type="button"
          aria-label={t('Exit presentation')}
          title={t('Exit presentation (Esc)')}
          onClick={exit}
          className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
        >
          <X size={16} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
