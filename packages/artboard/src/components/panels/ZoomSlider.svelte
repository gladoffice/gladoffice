<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor, MAX_ZOOM, MIN_ZOOM } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { positionToZoom, zoomToPosition } from '../../utils/zoomSlider'

  /** The status bar's zoom slider, like PowerPoint's: 100 % at the centre tick
   *  (docs/spec/editors.md, Status bar zoom group). */
  let { class: className = '' }: { class?: string } = $props()

  let track = $state<HTMLElement>()
  const percent = $derived(Math.round(editor.zoom * 100))

  const zoomAt = (clientX: number) => {
    const r = track!.getBoundingClientRect()
    if (r.width) editor.zoomTo(positionToZoom((clientX - r.left) / r.width))
  }

  const STEP = 1.2
  const keys: Record<string, () => void> = {
    ArrowLeft: () => editor.zoomBy(1 / STEP),
    ArrowDown: () => editor.zoomBy(1 / STEP),
    ArrowRight: () => editor.zoomBy(STEP),
    ArrowUp: () => editor.zoomBy(STEP),
    Home: () => editor.zoomTo(MIN_ZOOM),
    End: () => editor.zoomTo(MAX_ZOOM),
  }
</script>

<div
  role="slider"
  tabindex="0"
  aria-label={t('Zoom')}
  title={t('Zoom')}
  aria-valuemin={MIN_ZOOM * 100}
  aria-valuemax={MAX_ZOOM * 100}
  aria-valuenow={percent}
  aria-valuetext={`${percent}%`}
  aria-orientation="horizontal"
  class="relative flex h-7 w-24 shrink-0 cursor-pointer touch-none items-center rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-500 {className}"
  onpointerdown={(e) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    zoomAt(e.clientX)
  }}
  onpointermove={(e) => {
    if (e.buttons & 1 && e.currentTarget.hasPointerCapture?.(e.pointerId) !== false)
      zoomAt(e.clientX)
  }}
  onkeydown={(e) => {
    const run = keys[e.key]
    if (!run || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    // the slider's keys never reach the editor's shortcuts (an arrow would nudge)
    e.stopPropagation()
    run()
  }}
>
  <div bind:this={track} data-zoom-track class="relative h-full w-full">
    <span class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-ink-400"></span>
    <span class="absolute left-1/2 top-1/2 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 bg-ink-500"
    ></span>
    <span
      class="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-ink-700"
      style:left="{zoomToPosition(editor.zoom) * 100}%"
    ></span>
  </div>
</div>
