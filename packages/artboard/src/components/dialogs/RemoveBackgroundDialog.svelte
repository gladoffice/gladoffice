<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { cornerColor, removeBackground, type Pixels } from '../../utils/cutout'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Picture Tools › Remove Background (docs/spec/editors.md, Remove Background): the
   * colour to remove (the corners', or a click on the picture), how close counts, and
   * whether only what touches the edges goes. Apply makes it a transparent PNG.
   */
  const open = $derived(ui.dialog === 'remove-background')
  const target = $derived.by(() => {
    if (!open || editor.selection.length !== 1) return null
    const el = findElement(editor.page, editor.selection[0]!)
    return el?.type === 'image' && el.src ? el : null
  })

  /** the picture's own pixels, at most 2048 px on its longer side (kept while open only) */
  let original = $state.raw<Pixels | null>(null)
  let failed = $state(false)
  let color = $state<[number, number, number]>([255, 255, 255])
  let tolerance = $state(15)
  let fromEdges = $state(true)
  let canvas = $state<HTMLCanvasElement>()

  $effect(() => {
    const src = target?.src
    untrack(() => {
      original = null
      failed = false
    })
    if (!src) return
    // a picture that arrives after the dialog closed or moved on is dropped
    let live = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (!live) return
      const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight, 1))
      const width = Math.max(1, Math.round(img.naturalWidth * k))
      const height = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d', { willReadFrequently: true })
      if (!ctx) return void (failed = true)
      ctx.drawImage(img, 0, 0, width, height)
      try {
        const data = ctx.getImageData(0, 0, width, height).data
        original = { width, height, data }
        color = cornerColor(original)
      } catch {
        // a picture from another site without permission to read it
        failed = true
      }
    }
    img.onerror = () => {
      if (live) failed = true
    }
    img.src = src
    return () => {
      live = false
    }
  })

  // the preview: the picture with what goes removed
  $effect(() => {
    const from = original
    const node = canvas
    if (!from || !node) return
    const pixels = { ...from, data: new Uint8ClampedArray(from.data) }
    removeBackground(pixels, color, tolerance, fromEdges)
    node.width = from.width
    node.height = from.height
    node.getContext('2d')?.putImageData(new ImageData(pixels.data, from.width, from.height), 0, 0)
  })

  /** a click on the preview picks the colour there */
  function pick(e: MouseEvent) {
    if (!original || !canvas) return
    const r = canvas.getBoundingClientRect()
    const x = Math.floor(((e.clientX - r.left) / r.width) * original.width)
    const y = Math.floor(((e.clientY - r.top) / r.height) * original.height)
    const i = (Math.max(0, y) * original.width + Math.max(0, x)) * 4
    color = [original.data[i]!, original.data[i + 1]!, original.data[i + 2]!]
  }

  const close = () => (ui.dialog = null)
  function apply() {
    if (!target || !canvas) return
    editor.updateElements([target.id], { src: canvas.toDataURL('image/png') })
    close()
  }
  const hex = $derived(`#${color.map((c) => c.toString(16).padStart(2, '0')).join('')}`)
</script>

<Modal {open} onClose={close} title={t('Remove background')} width={520}>
  <div class="flex flex-col gap-3 text-sm text-ink-700" data-remove-background>
    {#if failed}
      <p class="text-ink-500">{t('This picture cannot be changed here.')}</p>
    {:else}
      <canvas
        bind:this={canvas}
        class="artboard-checker mx-auto max-h-72 max-w-full cursor-crosshair rounded-lg border border-ink-100"
        title={t('Click the color to remove')}
        onclick={pick}
      ></canvas>
      <div class="flex items-center gap-2">
        <span>{t('Color to remove')}</span>
        <!-- the picked colour itself: picture content -->
        <span
          class="h-5 w-8 rounded border border-ink-200"
          style:background-color={hex}
          data-cutout-color={hex}
        ></span>
        <span class="text-xs text-ink-400">{t('Click the color to remove')}</span>
      </div>
      <label class="flex items-center gap-2">
        <span class="w-24">{t('Tolerance')}</span>
        <input
          type="range"
          min="0"
          max="60"
          bind:value={tolerance}
          data-cutout-tolerance
          class="flex-1"
        />
        <span class="w-8 text-right tabular-nums">{tolerance}</span>
      </label>
      <label class="flex items-center gap-2">
        <input type="checkbox" bind:checked={fromEdges} />
        {t('Only where it touches the edges')}
      </label>
    {/if}
    <div class="flex justify-end gap-2">
      <button
        type="button"
        class="rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
        onclick={close}>{t('Cancel')}</button
      >
      <button
        type="button"
        data-cutout-apply
        disabled={!original}
        class="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700 disabled:opacity-40"
        onclick={apply}>{t('Apply')}</button
      >
    </div>
  </div>
</Modal>
