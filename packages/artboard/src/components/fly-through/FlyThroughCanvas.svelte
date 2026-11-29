<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { slidesOf } from '../../fly-through/slides'
  import { resolveKind } from '../../export/html/kind'
  import { flyThroughOf } from '../../fly-through/edit'
  import { editor } from '../../store/editorStore.svelte'
  import { flyThroughTarget, flyThroughView } from './state.svelte'
  import FlyThroughPreview from './FlyThroughPreview.svelte'

  /**
   * Fly-through mode over the canvas (docs/spec/fly-through.md, 4.1): the slide's elements are
   * dimmed to 40 % and locked (this surface takes the pointer; the wheel still pans and
   * zooms), and Preview transition plays here in place of the editing view. A kind's own
   * editing on the canvas (a strip's items, 4.3) goes inside `[data-fly-through-canvas]`.
   */

  let surface = $state<HTMLElement>()
  const page = $derived(flyThroughTarget(editor.doc, editor.page.id).page)
  const target = $derived({ page })
  const flyThrough = $derived(flyThroughOf(editor.doc, target))
  const orbit = $derived(flyThroughView.spaceView === 'orbit')

  /** the wheel goes on to the canvas below, which pans and zooms */
  function wheel(e: WheelEvent) {
    const viewport = surface?.parentElement?.querySelector('.artboard-viewport')
    if (!viewport) return
    e.preventDefault()
    viewport.dispatchEvent(new WheelEvent('wheel', e))
  }
</script>

<div
  bind:this={surface}
  class="fly-through-canvas"
  data-fly-through-canvas
  role="presentation"
  onwheel={wheel}
>
  {#if flyThrough?.kind === 'space' && (slidesOf(flyThrough) !== 'canvas' || resolveKind(editor.doc) === 'video')}
    {#key page}
      {#await import('./space/OrbitView.svelte') then { default: OrbitView }}
        <OrbitView {flyThrough} {target} hidden={!orbit || !!flyThroughView.previewing} />
      {/await}
    {/key}
    {#if !flyThroughView.previewing}
      <button
        class="space-view-toggle"
        type="button"
        onclick={() => (flyThroughView.spaceView = orbit ? 'stop' : 'orbit')}
        onkeydown={(e) => orbit && e.key !== 'Escape' && e.stopPropagation()}
        onkeyup={(e) => orbit && e.stopPropagation()}
      >
        {orbit ? t('View from stop|3D space') : t('Orbit view|3D space')}
      </button>
    {/if}
  {/if}
  {#if flyThroughView.previewing}
    {#key flyThroughView.previewing}<FlyThroughPreview
        controller={flyThroughView.previewing}
      />{/key}
  {/if}
</div>

<style>
  .fly-through-canvas {
    position: absolute;
    inset: 0;
    z-index: 1;
  }

  .space-view-toggle {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    z-index: 1;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    padding: 0.375rem 0.625rem;
    color: var(--color-ink-800);
    font-size: 0.75rem;
    cursor: pointer;
  }

  .space-view-toggle:hover {
    background: var(--color-ink-100);
  }

  /* the slide's own elements, dimmed while the fly-through is edited */
  :global(
    .canvas-area:has(> [data-fly-through-canvas])
      .artboard-page-shell
      [data-artboard-page]
      > [data-el-id]
  ) {
    opacity: 0.4;
  }
</style>
