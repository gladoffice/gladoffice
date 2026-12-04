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
  import { calcLiveContext, provideCalcLive } from '../../calc/live.svelte'

  /**
   * Presenter view (docs/spec/editors/presentation.md, Presenter view): this page shows the
   * slides to the audience, full screen (the launch asked for it in the gesture that
   * started the view); the presenter window, a pop-up, shows the current and next slide,
   * the notes and the time. The session lives here; the pop-up is drawn from it.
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
  $effect(() => () => {
    ui.customShow = null
  })

  /** the presenter window while it is open */
  let presenter = $state.raw<Window | null>(null)
  /** the launch answered (the pop-up opened or was blocked) */
  let launched = $state(false)
  let openedAt = 0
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
    const html = document.documentElement
    win.document.documentElement.lang = html.lang
    win.document.documentElement.dir = html.dir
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

  $effect(() => {
    untrack(() => session.arrive())
    void takePresenter(window).then(attach)
    // the page leaves full screen: the audience's Esc ends the show; the pop-up opening or
    // the presenter working in it does not
    const onFullscreen = () => {
      if (document.fullscreenElement) return
      if (leftFullScreenEnds(document.hasFocus(), Date.now() - openedAt)) session.end()
    }
    // the page goes away (the tab closes): the presenter window with it
    const leave = () => presenter?.close()
    document.addEventListener('fullscreenchange', onFullscreen)
    window.addEventListener('pagehide', leave)
    return () => {
      gone = true
      document.removeEventListener('fullscreenchange', onFullscreen)
      window.removeEventListener('pagehide', leave)
      const win = presenter
      detach?.()
      win?.close()
      session.close()
      leaveFullScreen()
    }
  })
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
  data-presenter-audience
  role="dialog"
  aria-modal="true"
  aria-label={t('Presenter view')}
  class="presenter-audience"
>
  <AudienceSlide
    show={session.show}
    onKey={session.onKey}
    onWheel={session.onWheel}
    onplayed={session.played}
    onPresenter={launched && !presenter ? reopen : undefined}
    tools={session.tools}
    motion={session.motion}
    number={session.number}
  />
</div>

<style>
  .presenter-audience {
    position: fixed;
    inset: 0;
    z-index: 95;
  }
</style>
