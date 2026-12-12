<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { CodeElement } from '../types'
  import { motionLevel } from '../animation/motion-level'
  import { t } from '../i18n'
  import { lightFieldUi, showLightFields } from '../lightfield/live.svelte'
  import { codeStageClock } from './context'
  import { codeInit, runnable } from './model'
  import { drawPoster, isPosterStale } from './poster'
  import { startCode, type CodeRunner } from './runner'
  import { codeDigest, isTrusted } from './trust.svelte'
  import { clockTime, codeClock, codeErrors } from './ui.svelte'

  /**
   * A code element's frame where it may run (docs/spec/code-layer.md, 6): started once its
   * script is trusted on this device, started again when the script, runtime or params
   * change, and drawn at the moment its place gives: the video stage's time, the show's
   * clock from the page's start, the page preview's, the editing canvas's code clock, or at
   * rest its poster time; outside the show it captures its poster when that is missing or
   * stale. `onstate` says what the element shows.
   */
  let { el, onstate }: { el: CodeElement; onstate: (state: string) => void } = $props()

  const show = showLightFields()
  const stage = codeStageClock()
  const shownAt = performance.now()
  const ratio = () => globalThis.devicePixelRatio || 1
  /** a drag or typing settles before the poster is drawn, ms */
  const POSTER_DELAY = 500

  // the string, not the element: a new element object with the same script (its poster
  // written, a move) must not restart the frame
  const script = $derived(el.src)
  let digest = $state<string | null>(null)
  $effect(() => {
    const src = script
    let gone = false
    digest = null
    void codeDigest(src).then((d) => {
      if (!gone) digest = d
    })
    return () => {
      gone = true
    }
  })
  const trusted = $derived(digest !== null && isTrusted(digest))
  const runs = $derived(trusted && runnable(el))
  // what a new frame is started for
  const key = $derived(runs ? `${el.src}|${el.runtime}|${JSON.stringify(el.params ?? {})}` : '')

  let frame = $state<HTMLIFrameElement>()
  let runner = $state.raw<CodeRunner | null>(null)
  let failed = $state(false)
  let drawn = $state(false)

  $effect(() => {
    onstate(
      digest === null
        ? 'loading'
        : !runnable(el)
          ? 'off'
          : !trusted
            ? 'untrusted'
            : failed
              ? 'error'
              : drawn
                ? 'running'
                : 'loading',
    )
  })

  $effect(() => {
    const target = frame
    if (!target) return
    return untrack(() => {
      const id = el.id
      failed = false
      drawn = false
      delete codeErrors[id]
      const started = startCode(target, codeInit(el, ratio()), {
        onError: (message) => (codeErrors[id] = message),
      })
      let current = true
      started.ready.then(
        () => (runner = started),
        // close() rejects it too, after the next frame has started
        () => current && (failed = true),
      )
      return () => {
        current = false
        started.close()
        if (runner === started) runner = null
      }
    })
  })

  // a new size: the canvas follows, then the moment is drawn again (below); a runner that
  // just became ready gets the size of now, which may have changed during its setup
  $effect(() => {
    const [r, width, height] = [runner, el.width, el.height]
    untrack(() => r?.resize(width, height, ratio()))
  })

  // a frame that failed shows the poster until one draws again; a runner closed meanwhile
  // (a new script) says nothing
  const markDrawn = (r: CodeRunner) => () => {
    if (runner !== r) return
    drawn = true
    failed = false
  }
  const markFailed = (r: CodeRunner) => () => {
    if (runner === r) failed = true
  }

  /** a capture drew the poster's moment on show: the moment at rest is drawn again */
  let captured = $state(0)

  // a missing or stale poster, once the element settles; never in the show (code-layer.md, 5)
  $effect(() => {
    const [r, d] = [runner, digest]
    if (!r || !d || show || !isPosterStale(el, d)) return
    const timer = setTimeout(
      () =>
        void drawPoster(el, d, (t) => r.capture(t)).then(
          () => runner === r && captured++,
          // the frame's own failure shows on the element
          () => {},
        ),
      POSTER_DELAY,
    )
    return () => clearTimeout(timer)
  })

  $effect(() => {
    const r = runner
    if (!r) return
    void [el.width, el.height]
    const rest = el.posterTime ?? 0
    const started = performance.now()
    let at: ((now: number) => number) | number
    if (stage) at = stage.time()
    else if (show) at = show() === 'full' ? (now) => (now - shownAt) / 1000 : rest
    else if (lightFieldUi.preview && motionLevel() === 'full') at = (now) => (now - started) / 1000
    else if (codeClock.playing) at = (now) => clockTime(now) ?? 0
    else at = codeClock.at ?? rest
    if (typeof at === 'number') void captured
    return untrack(() => {
      const [ok, bad] = [markDrawn(r), markFailed(r)]
      if (typeof at === 'number') {
        void r.render(at).then(ok, bad)
        return
      }
      const moment = at
      let stopped = false
      let raf = 0
      const tick = () => {
        if (stopped) return
        void r
          .render(moment(performance.now()))
          .then(ok, bad)
          .finally(() => {
            if (!stopped) raf = requestAnimationFrame(tick)
          })
      }
      raf = requestAnimationFrame(tick)
      return () => {
        stopped = true
        cancelAnimationFrame(raf)
      }
    })
  })

  /** a pointer over the element in the show, in the element's px */
  function point(type: 'down' | 'move' | 'up' | 'leave', event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (!box.width || !box.height) return
    runner?.pointer({
      type,
      x: ((event.clientX - box.left) * el.width) / box.width,
      y: ((event.clientY - box.top) * el.height) / box.height,
    })
  }
</script>

{#key key}
  {#if runs}
    <iframe
      bind:this={frame}
      class="artboard-code-frame"
      title={el.name ?? t('Code')}
      tabindex="-1"
      data-code-frame
      style:pointer-events="none"
      style:visibility={drawn && !failed ? 'visible' : 'hidden'}
    ></iframe>
  {/if}
{/key}
{#if runs && show}
  <div
    class="artboard-code-pointer"
    role="presentation"
    onpointerdown={(e) => point('down', e)}
    onpointermove={(e) => point('move', e)}
    onpointerup={(e) => point('up', e)}
    onpointerleave={(e) => point('leave', e)}
  ></div>
{/if}

<style>
  /* the frame never takes the pointer (inline above): the element is selected, moved and
     sized as any other */
  .artboard-code-frame {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    background: transparent;
    /* the same scheme as the page inside, or the browser paints an opaque ground under it */
    color-scheme: normal;
  }
  .artboard-code-pointer {
    position: absolute;
    inset: 0;
  }
</style>
