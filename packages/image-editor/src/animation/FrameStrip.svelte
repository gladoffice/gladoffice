<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The frame strip (docs/spec/image-editor.md, Animation), docked under the canvas: the
     transport at its left, a thumbnail a frame in play order with its number, eye (skip) and
     delay, and the actions. Loaded with src/animation/ (Budgets). -->
<script lang="ts">
  // shown as an animated image opens: the closed field at once, the list code while idle
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import Icon from '../Icon.svelte'
  import type { EditorState } from '../editor/state.svelte'
  import { drawThumb } from '../thumb'
  import type { Layer } from '../pixels'
  import { Layers, Pause, Play, Repeat, Ungroup } from '../vendor/lucide/anim-icons'
  import { Eye, EyeOff, Plus, Trash2 } from '../vendor/lucide/icons'
  import { X } from '../vendor/lucide/late-icons'
  import { DEFAULT_DELAY, delayOf, MAX_DELAY, MAX_PLAYS, MIN_DELAY } from './frames'
  import { SPEEDS, type Animator } from './strip.svelte'

  let { ed, anim }: { ed: EditorState; anim: Animator } = $props()

  /** the Set delay field's value */
  let delayAll = $state(DEFAULT_DELAY)

  /** a frame's own picture, redrawn when the picture changes */
  function thumb(canvas: HTMLCanvasElement, layer: () => Layer) {
    $effect(() => {
      void ed.version
      drawThumb(canvas, layer().pixels, 48)
    })
  }

  /** a delay field's Enter or leaving it: one undo step, when it changed */
  function commitDelay(input: HTMLInputElement, frames: readonly Layer[]) {
    const ms = Number(input.value)
    if (input.value === '' || !Number.isFinite(ms)) return
    anim.setDelay(frames, ms)
    input.value = String(delayOf(frames[0]!))
  }

  // ---- dragging a thumbnail reorders the frames (one undo step) ----
  let drag: { from: number; x: number; y: number; moved: boolean; to: number } | null = $state(null)
  let dragged = false
  function down(e: PointerEvent, from: number) {
    if (e.button !== 0) return
    drag = { from, x: e.clientX, y: e.clientY, moved: false, to: from }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    window.addEventListener('pointercancel', up, { once: true })
  }
  function move(e: PointerEvent) {
    if (!drag) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
    drag.moved = true
    const over = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('[data-pe-frame]')
    if (over) drag.to = Number(over.dataset.peFrame)
  }
  function up() {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    const done = drag
    drag = null
    if (!done?.moved) return
    dragged = true
    setTimeout(() => (dragged = false))
    if (done.to !== done.from) anim.move(done.from, done.to)
  }
  $effect(() => () => up())

  // the current frame (or the one playing) scrolls into the strip's view
  let list = $state<HTMLOListElement>()
  $effect(() => {
    const at = anim.frames.findIndex((f) => f.layer === (anim.shown ?? anim.current))
    list
      ?.querySelector(`[data-pe-frame="${at}"]`)
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })

  function frameKey(e: KeyboardEvent, at: number) {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    // left to right is play order, also in a right-to-left language
    const to = at + (e.key === 'ArrowRight' ? 1 : -1)
    if (to < 0 || to >= anim.frames.length) return
    anim.move(at, to)
    queueMicrotask(() =>
      document.querySelector<HTMLElement>(`[data-pe-frame="${to}"] .pe-frame-thumb`)?.focus(),
    )
  }
</script>

<section class="pe-frames" aria-label={ed.t('frames')} data-pe-frames>
  <!-- the transport and the actions: beside the thumbnails on a desktop, one row above them on a phone -->
  <div class="pe-frames-bar">
    <div class="pe-frames-transport" role="group" aria-label={ed.t('animation')}>
      {#if anim.playing}
        <button
          type="button"
          aria-label={ed.t('pause')}
          title={ed.t('pause')}
          onclick={() => anim.stop()}
          data-command="image.frames.pause"><Icon icon={Pause} /></button
        >
      {:else}
        <button
          type="button"
          aria-label={ed.t('play')}
          title={ed.t('play')}
          onclick={() => void anim.play()}
          data-command="image.frames.play"><Icon icon={Play} /></button
        >
      {/if}
      <button
        type="button"
        aria-label={ed.t('loop')}
        title={ed.t('loop')}
        aria-pressed={anim.loop !== 1}
        onclick={() => anim.setLoop(anim.loop === 1 ? 0 : 1)}
        data-command="image.frames.loop"><Icon icon={Repeat} /></button
      >
      {#if anim.loop !== 1}
        <label title={ed.t('loopTimesHint')}
          ><span class="pe-frames-times">{ed.t('loopTimes')}</span>
          <input
            type="number"
            class="pe-number"
            aria-label={ed.t('loopTimes')}
            min="0"
            max={MAX_PLAYS}
            value={anim.loop}
            onchange={(e) => {
              const input = e.currentTarget
              const plays = Math.round(Number(input.value))
              // 1 is Loop off; Times is 0 (forever) or 2 to 100
              anim.setLoop(plays === 1 ? 2 : plays)
              input.value = String(anim.loop)
            }}
            data-command="image.frames.times"
          /></label
        >
      {/if}
      <LazySelect
        aria-label={ed.t('previewSpeed')}
        title={ed.t('previewSpeed')}
        value={anim.speed}
        options={SPEEDS.map((speed) => ({
          value: speed,
          label: `${new Intl.NumberFormat(ed.code).format(speed)}×`,
        }))}
        onchange={(e) => (anim.speed = Number(e.currentTarget.value))}
        data-command="image.frames.speed"
      />
      <button
        type="button"
        aria-label={ed.t('onionSkin')}
        title={ed.t('onionSkin')}
        aria-pressed={anim.onionOn}
        onclick={() => anim.setOnion(!anim.onionOn)}
        data-command="image.frames.onion"><Icon icon={Layers} /></button
      >
    </div>
    <div class="pe-frames-actions">
      <button
        type="button"
        aria-label={ed.t('addFrame')}
        title={ed.t('addFrame')}
        onclick={() => anim.add()}
        disabled={!anim.current || !!anim.current.kind}
        data-command="image.frames.add"><Icon icon={Plus} /></button
      >
      <button
        type="button"
        aria-label={ed.t('deleteFrame')}
        title={ed.t('deleteFrame')}
        onclick={() => anim.remove()}
        disabled={anim.frames.length < 2}
        data-command="image.frames.delete"><Icon icon={Trash2} /></button
      >
      <span class="pe-frames-set">
        <input
          type="number"
          class="pe-number"
          min={MIN_DELAY}
          max={MAX_DELAY}
          step="10"
          bind:value={delayAll}
          aria-label={ed.t('delayMs')}
          title={ed.t('delayMs')}
          onkeydown={(e) => {
            if (e.key === 'Enter') anim.setDelay(anim.selected, delayAll)
          }}
          data-command="image.frames.set-delay-ms"
        />
        <button
          type="button"
          class="pe-text-button"
          onclick={() => anim.setDelay(anim.selected, delayAll)}
          data-command="image.frames.set-delay">{ed.t('setDelay')}</button
        >
      </span>
      <button
        type="button"
        aria-label={ed.t('flattenFrames')}
        title={ed.t('flattenFrames')}
        onclick={() => anim.flatten()}
        data-command="image.frames.flatten"><Icon icon={Ungroup} /></button
      >
      <button
        type="button"
        aria-label={ed.t('closeFrames')}
        title={ed.t('closeFrames')}
        onclick={() => (ed.framesClosed = true)}
        data-command="image.frames.close"><Icon icon={X} /></button
      >
    </div>
  </div>

  <ol class="pe-frame-list" bind:this={list} aria-label={ed.t('frames')}>
    {#each anim.frames as frame, at (frame.layer.id)}
      {@const selected = anim.selected.includes(frame.layer)}
      <li
        class="pe-frame"
        class:pe-frame-skipped={!frame.visible}
        class:pe-frame-drop={drag?.moved && drag.to === at && drag.from !== at}
        data-pe-frame={at}
        data-command="image.frames.reorder"
        onpointerdown={(e) => down(e, at)}
      >
        <button
          type="button"
          class="pe-frame-thumb"
          aria-pressed={selected}
          aria-current={anim.shown === frame.layer ? 'true' : undefined}
          aria-label={ed.t('frameNumber', { n: at + 1 })}
          title={ed.t('frameNumber', { n: at + 1 })}
          onclick={(e) => {
            if (dragged) return
            anim.pick(frame.layer, e.ctrlKey || e.metaKey || e.shiftKey)
          }}
          onkeydown={(e) => frameKey(e, at)}
          data-command="image.frames.select"
          ><canvas use:thumb={() => frame.layer}></canvas><span class="pe-frame-n">{at + 1}</span
          ></button
        >
        <div class="pe-frame-foot">
          <button
            type="button"
            class="pe-frame-eye"
            aria-label={ed.t('skipFrame')}
            title={ed.t('skipFrame')}
            aria-pressed={!frame.visible}
            onclick={() => anim.skip(frame.layer)}
            data-command="image.frames.skip"
            ><Icon icon={frame.visible ? Eye : EyeOff} size={12} /></button
          >
          <input
            type="number"
            class="pe-frame-delay"
            min={MIN_DELAY}
            max={MAX_DELAY}
            step="10"
            value={frame.delay}
            aria-label={`${ed.t('frameNumber', { n: at + 1 })}: ${ed.t('delayMs')}`}
            title={ed.t('delayMs')}
            onkeydown={(e) => {
              if (e.key === 'Enter') commitDelay(e.currentTarget, [frame.layer])
            }}
            onchange={(e) => commitDelay(e.currentTarget, [frame.layer])}
            data-command="image.frames.delay"
          />
        </div>
      </li>
    {/each}
  </ol>
</section>

<style>
  .pe-frames {
    flex: none;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'transport list actions';
    align-items: center;
    gap: 6px 12px;
    padding: 6px 8px;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .pe-frames-bar {
    display: contents;
  }
  .pe-frames-transport,
  .pe-frames-actions,
  .pe-frames-set {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pe-frames-transport {
    grid-area: transport;
  }
  .pe-frames-actions {
    grid-area: actions;
    justify-content: flex-end;
  }
  .pe-frames :global(button[aria-pressed='true']:not(.pe-frame-thumb)) {
    background: var(--bg-selected);
  }
  .pe-frames-transport label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .pe-frames-set .pe-number,
  .pe-frames-transport .pe-number {
    width: 5em;
  }
  .pe-frame-list {
    grid-area: list;
    /* play order runs left to right in every language */
    direction: ltr;
    display: flex;
    gap: 6px;
    margin: 0;
    /* room for the focus ring inside the scroller */
    padding: 4px;
    list-style: none;
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
  .pe-frame {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-6, 6px);
    touch-action: pan-x;
  }
  .pe-frame-drop {
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .pe-frame-thumb {
    position: relative;
    box-sizing: border-box;
    width: 60px;
    height: 52px;
    padding: 2px;
    border: 2px solid var(--border);
    border-radius: var(--radius-6, 6px);
    background: var(--canvas);
    cursor: pointer;
  }
  .pe-frame-thumb:hover {
    border-color: var(--border-strong);
  }
  .pe-frame-thumb[aria-pressed='true'] {
    border-color: var(--accent);
  }
  .pe-frame-thumb[aria-current='true'] {
    background: var(--bg-selected);
    border-color: var(--accent);
  }
  .pe-frame-thumb canvas {
    display: block;
    max-width: 100%;
    max-height: 100%;
    margin: auto;
    image-rendering: pixelated;
  }
  .pe-frame-skipped .pe-frame-thumb canvas {
    opacity: var(--disabled-opacity, 0.5);
  }
  .pe-frame-n {
    position: absolute;
    inset-block-start: 1px;
    inset-inline-start: 2px;
    padding: 0 3px;
    border-radius: 3px;
    background: var(--surface);
    color: var(--color-text-secondary);
    font-size: 10px;
    line-height: 14px;
    font-variant-numeric: tabular-nums;
  }
  .pe-frame-foot {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .pe-frame-eye {
    padding: 0;
  }
  .pe-frame-delay {
    box-sizing: border-box;
    width: 4.2em;
    height: 28px;
    padding: 0 2px;
    font: inherit;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  /* on a phone: one row of the transport and the actions, the thumbnails under it */
  @media (max-width: 640px) {
    .pe-frames {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: 'bar' 'list';
      padding: 4px;
    }
    .pe-frames-bar {
      grid-area: bar;
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 4px;
      overflow-x: auto;
      overscroll-behavior-x: contain;
    }
    .pe-frames-bar > *,
    .pe-frames-bar :global(:is(button, input, label, .gladoffice-select)) {
      flex: none;
    }
    .pe-frames-transport,
    .pe-frames-actions {
      gap: 2px;
    }
    /* the Times field keeps its name for screen readers (aria-label), not its visible label */
    .pe-frames-times {
      display: none;
    }
    .pe-frames-set .pe-number,
    .pe-frames-transport .pe-number {
      width: 4em;
    }
  }
  /* a touch screen: the frame's delay field as high as the other fields (44 px) */
  @media (pointer: coarse) {
    .pe-frame-delay {
      height: 44px;
    }
  }
</style>
