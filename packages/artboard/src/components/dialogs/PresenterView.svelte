<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { mount, unmount, untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { ANIMATION_CSS } from '../../animation/keyframes'
  import { ui } from '../uiState.svelte'
  import AudienceSlide from './AudienceSlide.svelte'
  import PresenterPanel from './PresenterPanel.svelte'
  import { PresenterSession } from '../show/presenter-session.svelte'
  import { leftFullScreenEnds, openPresenterWindow, takePresenter } from '../show/presenter-launch'
  import { EscapeLock, fullScreenLeft } from '../show/escape-lock'
  import { keepAwake } from '../show/wake-lock'
  import { calcLiveContext, provideCalcLive } from '../../calc/live.svelte'
  import { htmlDir, htmlLang } from '@gladoffice/i18n'
  import { locale } from '../../i18n'
  import { focusShow } from '../actions'

  /**
   * Presenter view (docs/spec/editors/presentation.md, Presenter view): this page shows the
   * slides to the audience, in its window until its next click or F puts it full screen (the
   * gesture that started the view opened the presenter window); the presenter window, a
   * pop-up, shows the current and next slide, the notes and the time. The session lives
   * here; the pop-up is drawn from it.
   */
  const leaveFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => undefined)
  }
  // ended from either window: this page leaves full screen and the editor follows the talk
  const session = new PresenterSession((index) => {
    leaveFullScreen()
    ui.presenter = false
    ui.customShow = null
    editor.setPageIndex(index)
  })
  provideCalcLive(session.live)
  $effect(keepAwake)
  $effect(() => () => {
    ui.customShow = null
  })

  /** the presenter window while it is open */
  let presenter = $state.raw<Window | null>(null)
  /** the launch answered (the pop-up opened or was blocked) */
  let launched = $state(false)
  let openedAt = 0
  /** when the page last went full screen; one it already was (Alt+F5 from Present) counts as before */
  let fullScreenAt = 0
  let detach: (() => void) | null = null
  let gone = false

  /** draws the presenter view into its window: this page's styles and fonts, then the panel */
  const attach = (win: Window | null) => {
    launched = true
    // the view closed before the browser answered: no window outlives it
    if (gone) win?.close()
    if (!win || gone) return
    detach?.()
    openedAt = Date.now()
    const mirror = () => {
      win.document.head.replaceChildren(
        ...[...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) =>
          win.document.importNode(n, true),
        ),
      )
      win.document.title = `${session.show.doc.name} – ${t('Presenter view')}`
    }
    mirror()
    // fonts the slides need arrive later as new @font-face rules
    const watch = new MutationObserver(mirror)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    win.document.body.style.margin = '0'
    win.document.body.replaceChildren()
    const app = mount(PresenterPanel, {
      target: win.document.body,
      props: { session, win },
      context: calcLiveContext(session.live),
    })
    // the presenter closed the window: the show goes on here
    const closed = () => detach?.()
    win.addEventListener('pagehide', closed)
    presenter = win
    detach = () => {
      detach = null
      win.removeEventListener('pagehide', closed)
      watch.disconnect()
      void unmount(app)
      presenter = null
    }
  }
  /** "Open presenter view": a click, which the browser lets open a pop-up */
  const reopen = () => attach(openPresenterWindow(window))
  let root: HTMLElement

  // the pop-up's language, direction and title follow a live switch
  $effect(() => {
    const html = presenter?.document.documentElement
    if (!html) return
    html.lang = htmlLang(locale.current)
    html.dir = htmlDir(locale.current)
    presenter!.document.title = `${session.show.doc.name} – ${t('Presenter view')}`
  })

  // Escape in full screen, as in Present (show/escape-lock.ts): with Keyboard Lock a short
  // Esc reaches the keys (the pen first) and ends the show on its release; a held one leaves
  // full screen, the show going on
  const escLock = new EscapeLock()
  const audienceKey = (e: KeyboardEvent) => session.onKey(e, escLock.held)

  // set up once: the session, the pop-up and the listeners live as long as the view; nothing
  // read here (the text edit left, the language) may run it again, which would close the pop-up
  $effect(() => untrack(setUp))
  function setUp() {
    session.arrive()
    // the keys are the show's, not the field the editor had focused
    focusShow(root)
    attach(takePresenter(window))
    // the page leaves full screen: the audience's Esc ends the show (with the pen or laser it
    // puts the tool down; in a number field it leaves the field); the pop-up opening or the
    // presenter working in it does not
    const onFullscreen = () => {
      if (document.fullscreenElement) {
        fullScreenAt = Date.now()
        return escLock.lock()
      }
      const locked = escLock.held
      escLock.unlock()
      session.escapeCancel()
      const active = document.activeElement
      const inInput = active instanceof HTMLElement && !!active.closest('[data-show-input]')
      const left = fullScreenLeft(locked, inInput)
      if (left === 'keep') return
      if (left === 'leave-input') return (active as HTMLElement).blur()
      if (session.tools.tool !== 'arrow') return session.tools.use('arrow')
      const ends = leftFullScreenEnds(
        document.hasFocus(),
        Date.now() - openedAt,
        fullScreenAt > openedAt,
      )
      if (ends) session.end()
    }
    // the page goes away (the tab closes): the presenter window with it
    const leave = () => presenter?.close()
    const keyUp = (e: KeyboardEvent) => session.escapeUp(e, !!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFullscreen)
    window.addEventListener('pagehide', leave)
    window.addEventListener('keyup', keyUp, true)
    // already full screen (Alt+F5 from Present keeps it): the lock now, not on a later change
    if (document.fullscreenElement) escLock.lock()
    return () => {
      gone = true
      escLock.unlock()
      document.removeEventListener('fullscreenchange', onFullscreen)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('keyup', keyUp, true)
      const win = presenter
      detach?.()
      win?.close()
      session.close()
      leaveFullScreen()
    }
  }
  // the slide shown and the next are readied in idle time, not the whole deck at the start
  // (docs/spec/sound-effects.md, Ready before they play)
  $effect(() => {
    void session.show.index
    untrack(() => session.prepare())
  })
</script>

<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

<div
  bind:this={root}
  data-presenter-audience
  role="dialog"
  aria-modal="true"
  aria-label={t('Presenter view')}
  tabindex="-1"
  class="presenter-audience"
>
  <AudienceSlide
    show={session.show}
    onKey={audienceKey}
    onWheel={session.onWheel}
    onFollow={session.follow}
    onplayed={session.played}
    onPresenter={launched && !presenter ? reopen : undefined}
    tools={session.tools}
    clips={session.clips}
    motion={session.motion}
    number={session.number}
  />
</div>

<style>
  .presenter-audience {
    position: fixed;
    inset: 0;
    z-index: 95;
    outline-style: none;
  }
</style>
