<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    removeBackground,
    sampleBackgroundColors,
    type PixelImage,
    type RGB,
  } from '@gladoffice/ui/cutout'
  import PictureDialog from './PictureDialog.svelte'
  import { createPictureDialogSession } from './picture-dialog-session.svelte'
  import {
    PREVIEW_MAX,
    DEFAULT_TOLERANCE,
    fitCropPreview,
    type PictureDialogProps,
  } from './picture-dialog-model'

  let props: PictureDialogProps = $props()
  const session = createPictureDialogSession(() => props)
  const t = (key: StringKey, params?: Record<string, string | number>) =>
    translate(props.lang, key, params)
  let tolerance = $state(DEFAULT_TOLERANCE)
  let loaded = $state(false)
  let error = $state<StringKey | null>(null)
  let removedPct = $state(0)
  let applying = $state(false)
  let canvas: HTMLCanvasElement
  let full: PixelImage | null = null
  let preview: PixelImage | null = null
  let colors: RGB[] = []
  let frame: number | null = null
  let timer: number | null = null
  const disabled = $derived(!loaded || !!error || applying || !session.writable)

  function clearPending() {
    if (frame !== null) cancelAnimationFrame(frame)
    if (timer !== null) window.clearTimeout(timer)
    frame = timer = null
  }
  function cancel() {
    clearPending()
    session.cancel()
  }
  function renderPreview(value: number) {
    if (!preview || !canvas || !session.valid()) return
    try {
      const result = removeBackground(preview, value, colors)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.putImageData(new ImageData(result.data, preview.width, preview.height), 0, 0)
      removedPct = Math.round((result.removedCount / (preview.width * preview.height)) * 100)
    } catch {
      error = 'ribbonImageProcessFail'
    }
  }
  function onTolerance(value: number) {
    if (disabled) return
    tolerance = Math.min(100, Math.max(0, value))
    if (frame !== null) cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = null
      renderPreview(tolerance)
    })
  }
  onMount(() => {
    let disposed = false
    const image = new Image()
    image.onload = () => {
      if (disposed || !session.valid()) return
      const width = image.naturalWidth
      const height = image.naturalHeight
      if (!width || !height) {
        error = 'ribbonImageLoadFail'
        return
      }
      try {
        const grab = (w: number, h: number): PixelImage => {
          const buffer = document.createElement('canvas')
          buffer.width = w
          buffer.height = h
          const context = buffer.getContext('2d')
          if (!context) throw new Error('Canvas unavailable')
          context.drawImage(image, 0, 0, w, h)
          return { data: context.getImageData(0, 0, w, h).data, width: w, height: h }
        }
        full = grab(width, height)
        const view = fitCropPreview(width, height)
        preview = view.w === width && view.h === height ? full : grab(view.w, view.h)
        colors = sampleBackgroundColors(full)
        canvas.width = preview.width
        canvas.height = preview.height
        loaded = true
        renderPreview(tolerance)
      } catch {
        error = 'ribbonImageProcessFail'
      }
    }
    image.onerror = () => {
      if (!disposed && session.valid()) error = 'ribbonImageLoadFail'
    }
    image.src = props.dataUrl
    return () => {
      disposed = true
      image.onload = image.onerror = null
      clearPending()
      full = preview = null
      colors = []
    }
  })
  function apply() {
    if (disabled || !full || !session.valid()) return
    applying = true
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    // Give the processing label one render before recomputing at original resolution.
    timer = window.setTimeout(async () => {
      timer = null
      // the label returns to Apply whenever the dialog stays open
      if (!session.valid() || !full) {
        applying = false
        return
      }
      try {
        const result = removeBackground(full, tolerance, colors)
        const output = document.createElement('canvas')
        output.width = full.width
        output.height = full.height
        const context = output.getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.putImageData(new ImageData(result.data, full.width, full.height), 0, 0)
        await session.apply(output.toDataURL('image/png'))
      } catch {
        error = 'ribbonImageProcessFail'
      } finally {
        applying = false
      }
    }, 30)
  }
</script>

<PictureDialog label={t('ribbonRemoveBg')} onClose={cancel} returnFocus={props.returnFocus}>
  <div class="picture-preview">
    <canvas
      bind:this={canvas}
      style:display={loaded && !error ? 'block' : 'none'}
      style:max-height={`${PREVIEW_MAX}px`}
    ></canvas>
    {#if error}
      <span class="picture-error" role="alert">{t(error)}</span>
    {:else if !loaded}
      <span class="picture-loading">{t('ribbonLoading')}</span>
    {/if}
  </div>
  <label class="tolerance">
    <span>{t('ribbonCutoutTolerance')}</span>
    <input
      type="range"
      min="0"
      max="100"
      step="1"
      value={tolerance}
      {disabled}
      oninput={(event) => onTolerance(Number(event.currentTarget.value))}
    />
    <span class="tolerance-value">{tolerance}</span>
  </label>
  <div class="picture-hint">{t('ribbonCutoutHint', { pct: removedPct })}</div>
  <div class="modal-actions">
    <button onclick={cancel}>{t('ribbonCancel')}</button>
    <button class="primary" onclick={apply} {disabled}
      >{t(applying ? 'ribbonProcessing' : 'ribbonApply')}</button
    >
  </div>
</PictureDialog>

<style>
  canvas {
    max-width: 100%;
    object-fit: contain;
  }
  .tolerance {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
  }
  .tolerance input {
    flex: 1;
    min-width: 0;
  }
  .tolerance-value {
    width: 32px;
    text-align: right;
  }
</style>
