<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { slidesOf } from '../../fly-through/slides'
  import { Plus } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { sceneLength, SCENE_MAX, SCENE_MIN } from '../../video/model'
  import { moveScene, setSceneLength } from '../../video/ops'
  import { snapTime } from '../../video/retime'
  import type { SceneBlock } from '../../video/rows'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { pageShot } from '../../fly-through/shot'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { addScene, deletePageWithUndo } from '../actions'
  import { drag } from './drag'
  import { timeline } from './state.svelte'

  /**
   * The scenes in order as blocks as wide as their lengths (docs/spec/video.md, 3, Scene
   * strip): a click selects one, its right edge sets its length, dragging it reorders, `+`
   * adds a scene after the selected one, the wedge on its left edge is its transition.
   */
  let { blocks, px }: { blocks: SceneBlock[]; px: (ms: number) => number } = $props()
  /** a video with a fly-through plays its moves, not the scenes' transitions (fly-through.md, 2.7) */
  const wedges = $derived(!editor.doc.flyThrough || slidesOf(editor.doc.flyThrough) === 'flat')

  const THUMB_H = 34
  const thumbW = $derived(Math.round((THUMB_H * editor.doc.width) / editor.doc.height))
  /** the block being dragged to a new place, and how far */
  let moving = $state<{ index: number; dx: number } | null>(null)
  /** the length shown while an edge is dragged (written as it goes) */
  const msOf = (dx: number) => (dx * 1000) / timeline.zoom

  function choose(index: number) {
    timeline.stopPreview()
    if (editor.pageIndex !== index) editor.setPageIndex(index)
  }

  function onBlockDown(e: PointerEvent, block: SceneBlock) {
    drag(e, {
      edits: false,
      move: (dx) => void (moving = { index: block.index, dx }),
      end: (moved) => {
        const m = moving
        moving = null
        if (!moved || !m) return choose(block.index)
        // the block's middle where it was dropped: the slot among the other scenes
        const middle = block.start + block.length / 2 + msOf(m.dx)
        const others = blocks.filter((b) => b.index !== block.index)
        const before = others.filter((b) => b.start + b.length / 2 < middle).length
        const target = others[before]
        // the document index the scene goes to: before `target`, else after the last
        let to = target ? target.index : (others.at(-1)?.index ?? block.index) + 1
        if (to > block.index) to -= 1
        if (to !== block.index) moveScene(block.index, to)
      },
    })
  }

  function onEdgeDown(e: PointerEvent, block: SceneBlock) {
    e.stopPropagation()
    const from = sceneLength(block.page)
    drag(e, {
      move: (dx) => {
        const ms = snapTime(from + msOf(dx), {
          on: timeline.snap,
          targets: [timeline.playhead - block.start, ...timeline.beatSnaps(block.start)],
          tolerance: msOf(6),
        })
        // element times fitted from the scene as the drag found it (video/ops.ts)
        const length = Math.min(SCENE_MAX, Math.max(SCENE_MIN, ms))
        setSceneLength(block.index, length, block.page)
        return block.start + length
      },
    })
  }

  function onEdgeKey(e: KeyboardEvent, block: SceneBlock) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    setSceneLength(block.index, sceneLength(block.page) + by)
  }

  function openTransition(index: number) {
    choose(index)
    editor.activePanel = 'animate'
  }
</script>

<div class="scene-strip" data-scene-strip>
  {#each blocks as block, k (block.page.id)}
    {@const selected = block.index === editor.pageIndex}
    {@const w = px(block.length)}
    <!-- the scene's button and its transition and length controls side by side, not one
         inside the other (docs/spec/accessibility.md, Names, roles and states) -->
    <div
      class="scene"
      class:selected
      class:moving={moving?.index === block.index}
      style:left="{px(block.start)}px"
      style:width="{Math.max(4, w - 2)}px"
      style:translate={moving?.index === block.index ? `${moving.dx}px 0` : undefined}
    >
      <!-- the number and thumbnail lie under the scene's button, not in it: the thumbnail draws
           the scene's own text, which would read as the button's text (WCAG 2.5.3) -->
      <div
        class="scene-head"
        class:after-wedge={wedges && block.page.transition && k > 0}
        aria-hidden="true"
      >
        <!-- a transition's wedge takes the left edge: the number starts after it -->
        <span class="scene-number">{k + 1}</span>
        {#if w > thumbW + 28}
          <div class="scene-thumb" style:width="{thumbW}px" style:height="{THUMB_H}px">
            <PageThumbnail
              page={block.page}
              width={editor.doc.width}
              height={editor.doc.height}
              targetWidth={thumbW}
              flyThrough={pageShot(editor.doc, block.page, 'still', true)}
              defer
            />
          </div>
        {/if}
      </div>
      <div
        class="scene-body"
        role="button"
        tabindex="0"
        data-scene={block.index}
        aria-current={selected ? 'true' : undefined}
        aria-label={t('Scene {n}, {s} s', { n: k + 1, s: (block.length / 1000).toFixed(1) })}
        onpointerdown={(e) => onBlockDown(e, block)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            choose(block.index)
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            // the scene, not the canvas selection (the last scene stays)
            e.preventDefault()
            e.stopPropagation()
            timeline.stopPreview()
            deletePageWithUndo(block.index)
          }
        }}
      ></div>
      {#if wedges && block.page.transition && k > 0}
        <button
          type="button"
          class="wedge"
          title={t('Transition')}
          aria-label={t('Transition')}
          data-scene-transition
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => openTransition(block.index)}
        ></button>
      {/if}
      <div
        class="edge"
        role="slider"
        tabindex="0"
        aria-label={t('Scene length')}
        aria-valuemin={SCENE_MIN / 1000}
        aria-valuemax={SCENE_MAX / 1000}
        aria-valuenow={block.length / 1000}
        data-scene-edge
        onpointerdown={(e) => onEdgeDown(e, block)}
        onkeydown={(e) => onEdgeKey(e, block)}
      ></div>
    </div>
  {/each}
  <button
    type="button"
    class="scene-add"
    style:left="{px((blocks.at(-1)?.start ?? 0) + (blocks.at(-1)?.length ?? 0)) + 6}px"
    title={t('Add scene')}
    aria-label={t('Add scene')}
    data-scene-add
    data-command="scene.add"
    onclick={() => {
      timeline.stopPreview()
      addScene()
    }}
  >
    <Icon icon={Plus} size={14} />
  </button>
</div>

<style>
  .scene-strip {
    position: relative;
    display: flex;
    height: 100%;
    align-items: stretch;
  }

  .scene {
    position: absolute;
    top: 0.25rem;
    bottom: 0.25rem;
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-ink-50);
    cursor: pointer;
    touch-action: none;
  }

  /* the scene's button covers its block; its ring stays inside the block's clip */
  .scene-body {
    position: absolute;
    inset: 0;
  }

  .scene-body:focus-visible {
    outline-offset: -2px;
  }

  .selected {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }

  @media (hover: hover) {
    .scene:not(.selected):hover {
      border-color: var(--color-ink-300);
    }
  }

  .scene-head {
    position: absolute;
    inset: 0;
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding-inline: 0.375rem;
  }

  .scene-number {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .scene-thumb {
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
  }

  .scene-add {
    position: absolute;
    top: 50%;
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    translate: 0 -50%;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: dashed;
    border-width: 1px;
    border-color: var(--color-ink-300);
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .scene-add:hover {
      border-color: var(--color-brand-500);
      color: var(--color-brand-600);
    }
  }

  .scene.moving {
    z-index: 2;
    opacity: 0.85;
    cursor: grabbing;
  }
  /* the length edge 10 px, the transition's wedge 16 px */
  .edge {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    cursor: ew-resize;
    touch-action: none;
    width: 10px;
  }
  .edge:hover,
  .edge:focus-visible {
    background: color-mix(in srgb, var(--color-brand-500) 35%, transparent);
  }
  .after-wedge {
    padding-left: 20px;
  }
  .wedge {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 16px;
    cursor: pointer;
    background: var(--color-brand-500);
    clip-path: polygon(0 0, 100% 50%, 0 100%);
    opacity: 0.8;
  }
  .wedge:hover {
    opacity: 1;
  }
</style>
