<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { movedPause, pausesOf, withoutPause } from '../../animation/slide-timeline'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { SlideTimeline } from '../../types'
  import { snapTime } from '../../video/retime'
  import { sceneEdges, type ElementRow } from '../../video/rows'
  import { drag } from './drag'
  import { clock, timeline } from './state.svelte'

  /**
   * A slide's pause points on the timeline's ruler (docs/spec/editors/design-animation.md,
   * Animated presentations): dragged, moved with the arrow keys, removed with Delete; a
   * click moves the playhead to one.
   */
  let { rows, px, label }: { rows: ElementRow[]; px: (ms: number) => number; label: number } =
    $props()

  const own = $derived(editor.page.timeline)
  const pauses = $derived(own ? pausesOf(own) : [])
  const set = (next: SlideTimeline) =>
    editor.mapDocument((d) => {
      d.pages[editor.pageIndex]!.timeline = next
    })

  function onDown(e: PointerEvent, i: number) {
    const from = own!
    const start = pauses[i]!
    e.stopPropagation()
    drag(e, {
      move: (dx) => {
        const at = snapTime(start + (dx * 1000) / timeline.zoom, {
          on: timeline.snap,
          targets: [...sceneEdges(rows, from.length), timeline.playhead],
          tolerance: 6000 / timeline.zoom,
        })
        const next = movedPause(from, i + 1, at)
        set(next)
        return next.segments[i + 1]!.start
      },
      end: (moved) => {
        if (!moved) timeline.seek(start)
      },
    })
  }
  function onKey(e: KeyboardEvent, i: number) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (by) set(movedPause(own!, i + 1, pauses[i]! + by * (e.shiftKey ? 1000 : 100)))
    else if (e.key === 'Delete' || e.key === 'Backspace') set(withoutPause(own!, i + 1))
    else if (e.key === 'Enter') timeline.seek(pauses[i]!)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
</script>

{#each pauses as at, i (i)}
  <div
    class="pause-point"
    style:left="{label + px(at)}px"
    role="slider"
    tabindex="0"
    aria-label={t('Pause point {n}', { n: i + 1 })}
    aria-valuemin={0}
    aria-valuemax={own!.length / 1000}
    aria-valuenow={at / 1000}
    aria-valuetext={clock(at)}
    title={t('Pause point {n}', { n: i + 1 })}
    data-pause-point
    onpointerdown={(e) => onDown(e, i)}
    onkeydown={(e) => onKey(e, i)}
  ></div>
{/each}

<style>
  .pause-point {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 2;
    width: 11px;
    transform: translateX(-50%);
    cursor: ew-resize;
    touch-action: none;
  }

  .pause-point::before {
    position: absolute;
    inset: 4px 2px;
    border-inline: 2px solid var(--color-brand-600);
    content: '';
  }
</style>
