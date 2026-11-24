<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The preview frame's handles (editors.md, Auto layout and breakpoints): the right edge
   * drags the width (320–1920 px; the page stays centred, so the edge follows the pointer
   * when the width changes by twice its travel); a short bar left of the frame, at the
   * viewport's bottom edge, the viewport's height (320–2400 px). Keys step them; a
   * double-click or Enter goes back to the design width or height.
   */
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    MAX_PREVIEW,
    MAX_PREVIEW_HEIGHT,
    MIN_PREVIEW,
    MIN_PREVIEW_HEIGHT,
    preview,
  } from './preview.svelte'

  let { height }: { height: number } = $props()

  let dragging = $state<'width' | 'height' | null>(null)

  const drag = (axis: 'width' | 'height') => (e: PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const node = e.currentTarget as HTMLElement
    node.setPointerCapture(e.pointerId)
    dragging = axis
    const [x0, y0] = [e.clientX, e.clientY]
    const w0 = preview.width
    const h0 = preview.height ?? height
    const move = (ev: PointerEvent) =>
      axis === 'width'
        ? preview.set(w0 + ((ev.clientX - x0) * 2) / editor.zoom)
        : preview.setHeight(h0 + (ev.clientY - y0) / editor.zoom)
    const up = () => {
      dragging = null
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
  }

  /** a slider's keys: arrows step 10 px (Shift: 100), Home and End the ends, Enter resets */
  const keys =
    (value: () => number, set: (v: number | null) => void, min: number, max: number) =>
    (e: KeyboardEvent) => {
      const step = e.shiftKey ? 100 : 10
      const next =
        e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? value() - step
          : e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? value() + step
            : e.key === 'Home'
              ? min
              : e.key === 'End'
                ? max
                : e.key === 'Enter'
                  ? null
                  : undefined
      if (next === undefined) return
      e.preventDefault()
      e.stopPropagation()
      set(next)
    }

  const frameHeight = $derived(preview.height ?? height)
  const right = $derived(editor.pan.x + preview.width * editor.zoom)
  const bottom = $derived(editor.pan.y + frameHeight * editor.zoom)
  const left = $derived(editor.pan.x)
  const top = $derived(Math.max(editor.pan.y, 8) + 16)
  const span = $derived(Math.max(32, Math.min(96, frameHeight * editor.zoom - 32)))
  /** the handles' thickness, and the height handle's length */
  const THICK = 8
  const SHORT = 32
</script>

<div
  role="slider"
  tabindex="0"
  aria-label={t('Preview width')}
  aria-orientation="horizontal"
  aria-valuemin={MIN_PREVIEW}
  aria-valuemax={MAX_PREVIEW}
  aria-valuenow={preview.width}
  aria-valuetext={t('{width} px', { width: preview.width })}
  title={t('Drag to change the preview width; double-click for the design width')}
  class="artboard-preview-handle"
  class:dragging={dragging === 'width'}
  data-preview-handle
  data-command="responsive.preview.Preview width"
  style:left="{right + 6}px"
  style:top="{top}px"
  style:width="{THICK}px"
  style:height="{span}px"
  style:cursor="ew-resize"
  onpointerdown={drag('width')}
  ondblclick={() => preview.set(null)}
  onkeydown={keys(
    () => preview.width,
    (v) => preview.set(v),
    MIN_PREVIEW,
    MAX_PREVIEW,
  )}
></div>
<div
  role="slider"
  tabindex="0"
  aria-label={t('Preview height')}
  aria-orientation="vertical"
  aria-valuemin={MIN_PREVIEW_HEIGHT}
  aria-valuemax={MAX_PREVIEW_HEIGHT}
  aria-valuenow={Math.round(frameHeight)}
  aria-valuetext={t('{width} px', { width: Math.round(frameHeight) })}
  title={t('Drag to change the preview height; double-click for the design height')}
  class="artboard-preview-handle"
  class:dragging={dragging === 'height'}
  data-preview-height-handle
  data-command="responsive.preview.Preview height"
  style:left="{left - 6 - SHORT}px"
  style:top="{bottom - THICK / 2}px"
  style:width="{SHORT}px"
  style:height="{THICK}px"
  style:cursor="ns-resize"
  onpointerdown={drag('height')}
  ondblclick={() => preview.setHeight(preview.designHeight)}
  onkeydown={keys(
    () => frameHeight,
    (v) => preview.setHeight(v ?? preview.designHeight),
    MIN_PREVIEW_HEIGHT,
    MAX_PREVIEW_HEIGHT,
  )}
></div>

<style>
  .artboard-preview-handle {
    position: absolute;
    border-radius: 4px;
    background: var(--color-ink-300);
    touch-action: none;
    z-index: 5;
  }
  .artboard-preview-handle:hover,
  .artboard-preview-handle.dragging,
  .artboard-preview-handle:focus-visible {
    background: var(--color-brand-500);
    outline: none;
  }
</style>
