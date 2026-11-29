<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { setFlyThroughStop, flyThroughOf } from '../../fly-through/edit'
  import { KIND_DEFAULTS, flyThroughTrack } from '../../fly-through/track'
  import { sceneFlyThrough } from '../../fly-through/slides'
  import { isVideo } from '../../video/model'
  import type { Track } from '../../fly-through/track'
  import { currentStop, flyThroughFrame, flyThroughTarget, flyThroughView } from './state.svelte'
  import FlyThroughStill from './FlyThroughStill.svelte'
  import TransitionChip from './TransitionChip.svelte'
  import { gapBounds, RIBBON_STEP, ribbonLayout } from './ribbon'

  /**
   * Fly-through mode's ribbon (docs/spec/fly-through.md, 4.1), in place of the speaker notes: the
   * whole fly-through as a strip of stills, a numbered marker per stop (a click goes to its slide or
   * section), the space between two markers dragged to change the arriving stop's gap (strip
   * and road, one undo step per drag), and a transition chip per move.
   */

  const STILL_HEIGHT = 56

  const target = $derived(flyThroughTarget(editor.doc, editor.page.id))
  const own = $derived(flyThroughOf(editor.doc, target))
  const flyThrough = $derived(own && isVideo(editor.doc) ? sceneFlyThrough(own) : own)
  const at = $derived(currentStop(editor.doc, editor.page.id))
  const frame = $derived(flyThroughFrame(editor.doc))
  const track = $derived<Track | null>(
    flyThrough ? flyThroughTrack(flyThrough, at.stops, frame) : null,
  )
  const layout = $derived(track ? ribbonLayout(track) : null)
  const stillWidth = $derived(Math.round((STILL_HEIGHT * frame.width) / frame.height))
  const draggable = $derived(track?.kind === 'strip' || track?.kind === 'road')

  /** a stop's number: its slide's place in the deck (as in the rail), or its section's */
  const numberOf = (id: string, index: number) =>
    target.page === undefined ? editor.doc.pages.findIndex((p) => p.id === id) + 1 : index + 1

  function go(id: string) {
    if (target.page === undefined) {
      editor.setPageIndex(editor.doc.pages.findIndex((p) => p.id === id))
      return
    }
    flyThroughView.section = id
    // the canvas scrolls to the section's top
    const el = editor.page.elements.find((e) => e.id === id)
    if (el) editor.setViewport(editor.zoom, { x: editor.pan.x, y: 24 - el.y * editor.zoom })
  }

  /** a drag on the space before stop `index`: its gap follows the pointer (one undo step) */
  function dragGap(e: PointerEvent, index: number) {
    if (!track || !layout || !draggable || e.button !== 0) return
    const stop = track.stops[index]!
    const startX = e.clientX
    const startGap = stop.gap
    const { min, max } = gapBounds(track)
    const node = e.currentTarget as HTMLElement
    node.setPointerCapture?.(e.pointerId)
    editor.beginGesture()
    const move = (ev: PointerEvent) => {
      const gap = Math.round(
        Math.min(max, Math.max(min, startGap + (ev.clientX - startX) / layout.perUnit)),
      )
      editor.mapDocument((d) => setFlyThroughStop(d, stop.id, { gap }, target), { transient: true })
    }
    const up = () => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
      editor.endGesture()
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
  }
</script>

<section class="ribbon" data-fly-through-ribbon aria-label={t('Fly-through ribbon')}>
  {#if flyThrough && track && layout}
    <div class="track" style:width="{layout.width}px">
      {#each track.stops as stop, i (stop.id)}
        {@const x = layout.xs[i]!}
        {@const next = layout.xs[i + 1]}
        <div
          class="cell"
          class:draggable={draggable && next !== undefined}
          data-fly-through-space={next === undefined ? undefined : i + 1}
          title={draggable && next !== undefined ? t('Drag to change the distance') : undefined}
          role="presentation"
          style:left="{x}px"
          style:width="{(next ?? x + RIBBON_STEP) - x}px"
          onpointerdown={(e) => next !== undefined && dragGap(e, i + 1)}
        >
          <span class="cell-still" style:width="{stillWidth}px">
            <FlyThroughStill {flyThrough} {track} t={i} width={stillWidth} height={STILL_HEIGHT} />
          </span>
        </div>
        {#if i > 0}
          <TransitionChip
            {stop}
            kind={flyThrough.kind}
            defaults={KIND_DEFAULTS[flyThrough.kind]}
            left={(layout.xs[i - 1]! + x) / 2}
            onChange={(patch) =>
              editor.mapDocument((d) => setFlyThroughStop(d, stop.id, patch, target))}
          />
        {/if}
        <button
          type="button"
          class="marker"
          class:current={i === at.index}
          data-fly-through-marker={stop.id}
          aria-current={i === at.index ? 'step' : undefined}
          title={t('Go to stop {n}', { n: numberOf(stop.id, i) })}
          style:left="{x}px"
          onclick={() => go(stop.id)}
        >
          {numberOf(stop.id, i)}
        </button>
      {/each}
    </div>
  {:else}
    <p class="empty">{t('Choose a fly-through')}</p>
  {/if}
</section>

<style>
  .ribbon {
    position: relative;
    height: 6.5rem;
    flex-shrink: 0;
    overflow-x: auto;
    overflow-y: hidden;
    border-top: 1px solid var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .track {
    position: relative;
    height: 100%;
  }

  .cell {
    position: absolute;
    top: 2.25rem;
    height: 3.5rem;
    overflow: hidden;
    border-left: 1px solid var(--color-ink-200);
  }

  .cell.draggable {
    cursor: ew-resize;
    touch-action: none;
  }

  .cell-still {
    display: block;
    height: 100%;
    max-width: 100%;
    pointer-events: none;
  }

  .marker {
    position: absolute;
    top: 1.5rem;
    display: flex;
    min-width: 1.5rem;
    height: 1.5rem;
    align-items: center;
    justify-content: center;
    transform: translateX(-50%);
    border: 1px solid var(--color-ink-300);
    border-radius: 999px;
    background-color: var(--color-surface);
    padding-inline: 0.25rem;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--color-ink-700);
    cursor: pointer;
    font-variant-numeric: tabular-nums;
  }

  .marker.current {
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .empty {
    margin: 0;
    padding: 1rem;
    font-size: 0.75rem;
    color: var(--color-ink-500);
  }
</style>
