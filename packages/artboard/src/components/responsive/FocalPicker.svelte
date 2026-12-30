<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * Set focal point (editors.md, Auto layout and breakpoints): over the picture being set,
   * a click marks where its subject is; the crop pan keeps that point in view in every
   * crop. By keyboard: it takes the focus, the arrow keys move the point (Shift: finer) and
   * Enter or Space sets it. Esc cancels. The point shows as a ring.
   */
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { pagePlacement } from '../../utils/transform'
  import { t } from '../../i18n'
  import { setFocalPoint } from './actions'
  import { preview } from './preview.svelte'

  const id = $derived(preview.focalPick)
  const shown = $derived(preview.layout?.page ?? editor.page)
  const place = $derived(id ? pagePlacement(shown, id) : null)
  const img = $derived(id ? findElement(shown, id) : undefined)

  /** the point the keyboard moves (fractions of the picture's box); null: not moved yet */
  let point = $state<{ x: number; y: number } | null>(null)
  const ring = $derived(
    point ??
      (img?.type === 'image'
        ? {
            x: img.flipH ? 1 - img.cropX : img.cropX,
            y: img.flipV ? 1 - img.cropY : img.cropY,
          }
        : { x: 0.5, y: 0.5 }),
  )
  let el = $state<HTMLElement | null>(null)

  // the picker takes the focus while it is open and gives it back when it closes
  $effect(() => {
    if (!el) return
    const before = document.activeElement as HTMLElement | null
    el.focus()
    return () => before?.focus?.()
  })

  const close = () => {
    preview.focalPick = null
    point = null
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const d = e.shiftKey ? 0.01 : 0.05
    const move = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[
      e.key
    ]
    if (move) {
      e.preventDefault()
      e.stopPropagation()
      const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000
      point = { x: clamp(ring.x + move[0]!), y: clamp(ring.y + move[1]!) }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      if (id) setFocalPoint(id, ring.x, ring.y)
      close()
    }
  }

  $effect(() => {
    if (!id) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const pick = (e: PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (id) setFocalPoint(id, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    close()
  }
</script>

{#if place && img?.type === 'image'}
  <div
    class="artboard-focal-picker"
    bind:this={el}
    role="button"
    tabindex="0"
    data-focal-picker
    title={t('Click the image where its subject is')}
    aria-label={t(
      'Click the image where its subject is, or move the point with the arrow keys and press Enter',
    )}
    style:left="{place.x}px"
    style:top="{place.y}px"
    style:width="{place.width}px"
    style:height="{place.height}px"
    style:outline-width="{2 / editor.zoom}px"
    onpointerdown={pick}
    onkeydown={onKeyDown}
  >
    <span
      class="artboard-focal-ring"
      style:left="{ring.x * 100}%"
      style:top="{ring.y * 100}%"
      style:width="{20 / editor.zoom}px"
      style:height="{20 / editor.zoom}px"
      style:border-width="{2 / editor.zoom}px"
    ></span>
  </div>
{/if}

<style>
  .artboard-focal-picker {
    position: absolute;
    cursor: crosshair;
    outline-style: dashed;
    outline-color: var(--color-brand-500);
    z-index: 3;
  }
  .artboard-focal-ring {
    position: absolute;
    translate: -50% -50%;
    border-style: solid;
    border-color: var(--color-brand-500);
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--color-surface);
    pointer-events: none;
  }
</style>
