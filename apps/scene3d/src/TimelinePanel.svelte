<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  /** the panel's height, kept for the session (scene3d.md, Timeline) */
  const HEIGHT_KEY = 'gladoffice-scene3d-timeline-height'
  export const TIMELINE_HEIGHT = { initial: 220, min: 120, max: 0.6 }

  function storedHeight(): number {
    try {
      const value = Number(sessionStorage.getItem(HEIGHT_KEY))
      return value > 0 ? value : TIMELINE_HEIGHT.initial
    } catch {
      return TIMELINE_HEIGHT.initial
    }
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import type { SceneController } from './controller.svelte'
  import { coreDoc } from './core'

  /**
   * The timeline's place under the viewport (docs/spec/scene3d.md, Phase 2: animation ›
   * Timeline): hidden until opened from the toolbar; the first open loads `./timeline` with
   * `import()` and mounts it here. A handle on its top edge resizes it between 120 px and
   * 60 % of the editor.
   */
  let { controller, limit }: { controller: SceneController; limit: number } = $props()
  const c = $derived(controller)

  let host = $state<HTMLDivElement>()
  let height = $state(storedHeight())
  // before the editor is measured (height 0) nothing caps it
  const max = $derived(
    limit > 0 ? Math.max(TIMELINE_HEIGHT.min, limit * TIMELINE_HEIGHT.max) : Infinity,
  )
  const shown = $derived(Math.min(max, Math.max(TIMELINE_HEIGHT.min, height)))
  let loading = false

  // mounted on the first open; it stays mounted (closed is hidden) until the editor goes
  $effect(() => {
    const element = host
    if (!c.timelineOpen || !element) return
    untrack(() => {
      if (c.timeline || loading) return
      loading = true
      const controller = c
      void import('./timeline')
        .then(({ mountTimeline }) => {
          if (controller.timeline) return
          controller.timeline = mountTimeline({
            target: element,
            strings: controller.strings,
            lang: controller.lang,
            doc: coreDoc(controller.doc),
            selection: () => controller.selection,
            onPose: () => controller.posed(),
          })
        })
        .catch((error: unknown) => {
          controller.message = error instanceof Error ? error.message : String(error)
        })
        .finally(() => (loading = false))
    })
  })

  // a language switch reaches the timeline
  $effect(() => {
    const strings = c.strings
    const lang = c.lang
    untrack(() => c.timeline?.setStrings(strings, lang))
  })

  function resize(to: number) {
    height = Math.round(Math.min(max, Math.max(TIMELINE_HEIGHT.min, to)))
    try {
      sessionStorage.setItem(HEIGHT_KEY, String(height))
    } catch {
      // storage blocked: the height lasts while the editor is open
    }
  }

  function pointerdown(event: PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture?.(event.pointerId)
    const startY = event.clientY
    const start = shown
    const move = (e: PointerEvent) => resize(start + startY - e.clientY)
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }

  function keydown(event: KeyboardEvent) {
    const step = event.shiftKey ? 40 : 10
    if (event.key === 'ArrowUp') resize(shown + step)
    else if (event.key === 'ArrowDown') resize(shown - step)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<div
  class="s3-timeline"
  data-testid="timeline-host"
  hidden={!c.timelineOpen}
  style:height="{shown}px"
>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="s3-timeline-handle"
    data-testid="timeline-resize"
    role="separator"
    aria-orientation="horizontal"
    aria-label={c.t('tlResize')}
    aria-valuemin={TIMELINE_HEIGHT.min}
    aria-valuemax={Number.isFinite(max) ? Math.round(max) : undefined}
    aria-valuenow={Math.round(shown)}
    tabindex="0"
    onpointerdown={pointerdown}
    onkeydown={keydown}
  ></div>
  <div class="s3-timeline-body" bind:this={host}></div>
</div>

<style>
  .s3-timeline {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .s3-timeline[hidden] {
    display: none;
  }
  /* a 12 px hit area around the 6 px line it draws */
  .s3-timeline-handle {
    position: absolute;
    top: -6px;
    left: 0;
    right: 0;
    height: 12px;
    z-index: 2;
    cursor: row-resize;
    touch-action: none;
    outline: none;
  }
  .s3-timeline-handle::after {
    content: '';
    position: absolute;
    inset: 3px 0;
  }
  .s3-timeline-handle:hover::after,
  .s3-timeline-handle:focus-visible::after {
    background: var(--accent);
  }
  .s3-timeline-body {
    flex: 1;
    min-height: 0;
  }
</style>
