<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'
  import {
    RAIL_DEFAULT,
    RAIL_MAX,
    RAIL_MIN,
    RAIL_STEP,
    clampRailWidth,
    readRailWidth,
    writeRailWidth,
  } from './railWidth'

  /**
   * The slide rail's resize handle, on its inner edge: drag, ←/→ or Home/End to resize,
   * double-click for the default width. The width is kept per document kind.
   */
  let { kind }: { kind: string } = $props()

  ui.railWidth = readRailWidth(untrack(() => kind))

  let handle = $state<HTMLDivElement>()
  let drag: { id: number; x: number; width: number; dir: number } | null = null
  /** towards the canvas grows the rail: right in left-to-right, left in right-to-left */
  const direction = () => (handle && getComputedStyle(handle).direction === 'rtl' ? -1 : 1)
  const set = (width: number, keep = true) => {
    ui.railWidth = clampRailWidth(width)
    if (keep) writeRailWidth(kind, ui.railWidth)
  }
  const finish = (cancel: boolean) => {
    if (!drag) return
    set(cancel ? drag.width : ui.railWidth)
    if (handle?.hasPointerCapture?.(drag.id)) handle.releasePointerCapture(drag.id)
    drag = null
  }
</script>

<!-- a focusable window splitter: a separator with value bounds -->
<div class="relative w-0 shrink-0">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    bind:this={handle}
    data-rail-resize
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    aria-label={t('Resize slide thumbnails')}
    aria-valuemin={RAIL_MIN}
    aria-valuemax={RAIL_MAX}
    aria-valuenow={ui.railWidth}
    class="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none transition-colors hover:bg-brand-300/60 focus-visible:bg-brand-500/60"
    onpointerdown={(e) => {
      if (e.button !== 0 || drag) return
      e.preventDefault()
      handle?.focus()
      drag = { id: e.pointerId, x: e.clientX, width: ui.railWidth, dir: direction() }
      handle?.setPointerCapture?.(e.pointerId)
    }}
    onpointermove={(e) => {
      if (drag?.id === e.pointerId) set(drag.width + (e.clientX - drag.x) * drag.dir, false)
    }}
    onpointerup={(e) => {
      if (drag?.id === e.pointerId) finish(false)
    }}
    onpointercancel={() => finish(true)}
    ondblclick={() => set(RAIL_DEFAULT)}
    onkeydown={(e) => {
      if (e.key === 'Escape' && drag) finish(true)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        set(ui.railWidth + (e.key === 'ArrowRight' ? 1 : -1) * direction() * RAIL_STEP)
      else if (e.key === 'Home' || e.key === 'End') set(e.key === 'Home' ? RAIL_MIN : RAIL_MAX)
      else return
      e.preventDefault()
      e.stopPropagation()
    }}
  ></div>
</div>
