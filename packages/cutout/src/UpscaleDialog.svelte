<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { modelInApp } from './channel'
  import type { Pixels } from './colour'
  import { COLORIZE_MODEL_FILE } from './folder'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
  import {
    denoise,
    firstUseMegabytes,
    fitsLimits,
    formatDuration,
    isDownloadError,
    upscale,
    upscaleSize,
    workPixels,
  } from './upscale-client'
  import { colorizeAb, mergeChroma } from './colorize-client'
  import type { ColorizeResult, DenoiseResult, UpscaleResult, UpscaleScale } from './upscale-dialog'
  import LargerModel from './LargerModel.svelte'
  import { alphaAt, TILE_MODELS } from './upscale-tiles'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'

  /**
   * The dialog of the tiled models (docs/spec/image-editor.md, Smart Upscale & Enhance and
   * Smart Denoise). Upscale: 2×, 4× or Keep size, the sizes before and after, a before/after
   * preview of a 96 px crop at the layer's centre at the chosen scale. Denoise: Keep grain and a
   * 192 px crop at 1:1, the grain mixed in on the page. The preview is made as soon as the
   * dialog opens, with the margin of context and the alpha the whole job has, and gives the
   * time the job takes on this device; Apply hands the choice to the editor, which runs the job
   * in the background. Colorize: one run of the model on the whole layer is the preview and the
   * job; Colour strength mixes its answer on the page over the layer scaled to fit, and Apply
   * hands the answer over. Cancel, Close, Escape and a click outside change nothing.
   */
  let {
    pixels,
    lang,
    maxSide = Infinity,
    maxArea = Infinity,
    kind = 'upscale',
    onDone,
  }: {
    pixels: Pixels
    lang: () => string
    maxSide?: number
    maxArea?: number
    kind?: 'upscale' | 'denoise' | 'colorize'
    onDone: (result: UpscaleResult | DenoiseResult | ColorizeResult | null) => void
  } = $props()
  const denoising = untrack(() => kind === 'denoise')
  const colouring = untrack(() => kind === 'colorize')
  /** Colorize's colour strength, in %, and the model's a*b* for the whole layer */
  let strength = $state(100)
  let ab = $state.raw<Float32Array | null>(null)
  /** Colorize's preview: the whole layer, nearest neighbour, at most this long a side */
  const COLORIZE_PREVIEW = 384

  const code = $derived(uiLang(lang()))
  let strings = $state.raw<Strings>(en)
  $effect(() => {
    const want = code
    let live = true
    void stringsFor(want).then((loaded) => {
      if (live) strings = loaded
    })
    return () => {
      live = false
    }
  })
  const t = (key: Key, params?: Record<string, string | number>) => text(strings, code, key, params)

  const CHOICES = [
    [2, 'upscale2x'],
    [4, 'upscale4x'],
    [1, 'upscaleKeep'],
  ] as const
  const PREVIEW_SIDE = denoising ? 192 : 96
  const MARGIN = TILE_MODELS[denoising ? 'denoise' : 'upscale'].margin
  /** the model's own factor: the preview's output is this much larger than its input */
  const FACTOR = denoising ? 1 : 4

  const fits = (scale: UpscaleScale) =>
    scale === 1 || fitsLimits(pixels.width, pixels.height, scale, maxSide, maxArea)
  let scale = $state<UpscaleScale>(untrack(() => (!denoising && fits(2) ? 2 : 1)))
  /** Denoise's share of the layer mixed back over the model's output, in % */
  let keepGrain = $state(0)
  let phase = $state<'preview' | 'ready' | 'failed' | 'offline'>('preview')
  let download = $state<{ loaded: number; total: number } | null>(null)
  /** about how many MB the first use downloads (0: none) */
  let firstUse = $state(0)
  /** the crop at the layer's centre and the model's 4× of it, with the crop's alpha */
  let crop = $state.raw<Pixels | null>(null)
  /** the crop's top-left corner in the picture */
  let corner = [0, 0]
  let crop4 = $state.raw<Pixels | null>(null)
  /** the model's time a pixel on this device, measured by the preview */
  let rate = $state(0)
  let canvas = $state<HTMLCanvasElement>()
  let panel = $state<HTMLDivElement>()
  const id = $props.id()
  const headingId = `${id}-title`
  const tooLargeId = `${id}-too-large`

  /** the preview running now; stopped on close */
  let job: AbortController | null = null
  let open = true
  $effect(() => () => {
    open = false
    job?.abort()
  })

  /** `p`'s pixels in the box (x, y, width, height) */
  const cut = (p: Pixels, x: number, y: number, width: number, height: number): Pixels => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let row = 0; row < height; row++)
      data.set(
        p.data.subarray(((y + row) * p.width + x) * 4, ((y + row) * p.width + x + width) * 4),
        row * width * 4,
      )
    return { width, height, data }
  }

  /**
   * The preview: the crop with the margin of real neighbours each tile of the job has, run
   * as the job's tiles are (the upscaler at 4×), its own part kept; it measures the model's
   * time a pixel
   */
  function preview() {
    if (colouring) return previewColour()
    const from = pixels
    const w = Math.min(PREVIEW_SIDE, from.width)
    const h = Math.min(PREVIEW_SIDE, from.height)
    const x0 = Math.floor((from.width - w) / 2)
    const y0 = Math.floor((from.height - h) / 2)
    const ex = Math.max(0, x0 - MARGIN)
    const ey = Math.max(0, y0 - MARGIN)
    const ew = Math.min(from.width, x0 + w + MARGIN) - ex
    const eh = Math.min(from.height, y0 + h + MARGIN) - ey
    crop = cut(from, x0, y0, w, h)
    corner = [x0, y0]
    phase = 'preview'
    void firstUseMegabytes(denoising ? 'denoise' : 'upscale').then((mb) => {
      if (open) firstUse = mb
    })
    const controller = (job = new AbortController())
    const options = {
      onDownload: (loaded: number, total: number) => {
        if (open) download = { loaded, total }
      },
      signal: controller.signal,
    }
    const input = cut(from, ex, ey, ew, eh)
    ;(denoising ? denoise(input, options) : upscale(input, 4, options)).then(
      (result) => {
        if (!open || job !== controller) return
        const f = FACTOR
        crop4 = cut(result, (x0 - ex) * f, (y0 - ey) * f, w * f, h * f)
        rate = result.ms / workPixels(ew, eh, denoising ? 'denoise' : 'upscale')
        phase = 'ready'
        download = null
      },
      (error: unknown) => {
        if (!open || job !== controller) return
        phase = isDownloadError(error) ? 'offline' : 'failed'
        download = null
      },
    )
  }
  /** Colorize: the layer scaled to fit, and the model's one run on the whole layer */
  function previewColour() {
    const k = Math.max(1, Math.max(pixels.width, pixels.height) / COLORIZE_PREVIEW)
    const width = Math.max(1, Math.round(pixels.width / k))
    const height = Math.max(1, Math.round(pixels.height / k))
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const j = (Math.floor(y * k) * pixels.width + Math.floor(x * k)) * 4
        data.set(pixels.data.subarray(j, j + 4), (y * width + x) * 4)
      }
    crop = { width, height, data }
    phase = 'preview'
    void firstUseMegabytes('colorize').then((mb) => {
      if (open) firstUse = mb
    })
    const controller = (job = new AbortController())
    colorizeAb(pixels, {
      onDownload: (loaded, total) => {
        if (open) download = { loaded, total }
      },
      signal: controller.signal,
    }).then(
      (result) => {
        if (!open || job !== controller) return
        ab = result.ab
        phase = 'ready'
        download = null
      },
      (error: unknown) => {
        if (!open || job !== controller) return
        phase = isDownloadError(error) ? 'offline' : 'failed'
        download = null
      },
    )
  }
  $effect(() => untrack(preview))

  /** each `k` × `k` block of `p` averaged (the 4× preview at 2× or the same size) */
  function shrink(p: Pixels, k: number): Pixels {
    if (k === 1) return { ...p, data: new Uint8ClampedArray(p.data) }
    const width = Math.floor(p.width / k)
    const height = Math.floor(p.height / k)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let c = 0; c < 4; c++) {
          let sum = 0
          for (let dy = 0; dy < k; dy++)
            for (let dx = 0; dx < k; dx++)
              sum += p.data[((y * k + dy) * p.width + x * k + dx) * 4 + c]!
          data[(y * width + x) * 4 + c] = Math.round(sum / (k * k))
        }
    return { width, height, data }
  }

  /** the model's output with `keep` % of the crop's colours mixed back (Denoise's Keep grain) */
  function grain(out: Pixels, from: Pixels, keep: number): Pixels {
    const data = new Uint8ClampedArray(out.data)
    for (let i = 0; i < data.length; i++)
      if (i % 4 !== 3) data[i] = data[i]! + ((from.data[i]! - data[i]!) * keep) / 100
    return { ...out, data }
  }

  // the preview at the chosen scale: the crop's pixels enlarged (nearest neighbour) on the
  // left half, the model's result on the right, both over the checkerboard where transparent
  $effect(() => {
    if (!canvas || !crop) return
    const s = colouring ? 1 : scale
    const width = crop.width * s
    const height = crop.height * s
    const after = colouring
      ? ab && { ...crop, data: mergeChroma(crop, ab, strength / 100) }
      : crop4 && (denoising ? grain(crop4, crop, keepGrain) : shrink(crop4, 4 / s))
    // the alpha the job writes at this scale (bilinear from the picture's), not the 4× one
    // averaged, which would soften a thin opaque line at Keep size; Colorize keeps the alpha
    const [cx, cy] = corner
    if (after && !colouring)
      for (let y = 0; y < after.height; y++)
        for (let x = 0; x < after.width; x++)
          after.data[(y * after.width + x) * 4 + 3] = alphaAt(pixels, s, cx! * s + x, cy! * s + y)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        if (after && x >= width / 2) data.set(after.data.subarray(i, i + 4), i)
        else {
          const j = (Math.floor(y / s) * crop.width + Math.floor(x / s)) * 4
          data.set(crop.data.subarray(j, j + 4), i)
        }
      }
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0)
  })

  const number = $derived(new Intl.NumberFormat(code))
  const size = (w: number, h: number) =>
    t('upscalePixels', { width: number.format(w), height: number.format(h) })
  const after = $derived(upscaleSize(pixels.width, pixels.height, scale))
  const anyTooLarge = $derived(!fits(2) || !fits(4))
  /** the whole job's time on this device: the preview's time a pixel times the job's pixels */
  const estimateMs = $derived(
    rate * workPixels(pixels.width, pixels.height, denoising ? 'denoise' : 'upscale'),
  )

  let done = false
  function finish(value: UpscaleResult | DenoiseResult | ColorizeResult | null) {
    if (done) return
    done = true
    job?.abort()
    onDone(value)
  }
  const cancel = () => finish(null)

  function apply() {
    if (phase !== 'ready') return
    if (colouring) {
      if (ab) finish({ strength, ab })
    } else if (denoising) finish({ keepGrain, estimateMs })
    else if (fits(scale)) finish({ scale, estimateMs })
  }

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  // the dialog takes focus on open (the chosen size) and gives it back on close
  $effect(() => {
    if (!panel) return
    const opener = document.activeElement as HTMLElement | null
    untrack(() => {
      panel
        ?.querySelector<HTMLElement>(
          '[role="radio"][aria-checked="true"], [data-denoise-grain], [data-colorize-strength]',
        )
        ?.focus({ preventScroll: true })
    })
    return () => {
      if (opener?.isConnected) untrack(() => opener.focus({ preventScroll: true }))
    }
  })

  /** the arrow keys move to the next size that fits */
  function step(e: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    const open = CHOICES.map(([value]) => value).filter(fits)
    scale = open[(open.indexOf(scale) + by + open.length) % open.length]!
    panel?.querySelector<HTMLElement>(`[data-upscale-scale="${scale}"]`)?.focus()
  }

  /**
   * what the first use downloads, as it travels compressed (firstUseMegabytes): one number from
   * one source; the progress is a share of the worker's own count and never changes it
   */
  const firstUseSize = $derived(
    new Intl.NumberFormat(code, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 1,
    }).format(firstUse),
  )
  const percent = $derived(
    download ? Math.min(100, Math.floor((download.loaded / Math.max(download.total, 1)) * 100)) : 0,
  )
  /**
   * the apps read the model they carry from disk, which is no download (as Remove background);
   * Colorize's and Smart Denoise's they download (docs/spec/desktop.md, What the app carries)
   */
  const inApp = modelInApp(
    colouring ? COLORIZE_MODEL_FILE : TILE_MODELS[denoising ? 'denoise' : 'upscale'].file,
  )
  const downloading = $derived(
    !inApp && (download ? download.loaded < download.total : phase === 'preview' && firstUse > 0),
  )
</script>

<div
  role="presentation"
  class="cutout-scrim"
  onpointerdown={(e) => {
    if (e.target === e.currentTarget) cancel()
  }}
>
  <div
    bind:this={panel}
    role="dialog"
    aria-modal="true"
    aria-labelledby={headingId}
    tabindex="-1"
    class="gladoffice-dialog upscale-panel"
    data-upscale
    data-busy-exempt
    onkeydown={(e) => wrapTab(e.currentTarget, e)}
    {@attach keepFocus}
  >
    <div class="gladoffice-dialog-header upscale-head">
      <h2 id={headingId} class="gladoffice-dialog-title">
        {t(colouring ? 'colorizeTitle' : denoising ? 'denoiseTitle' : 'upscaleTitle')}
      </h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={cancel}
      ></button>
    </div>
    {#if colouring}
      <SliderField
        bind:value={strength}
        min={0}
        max={150}
        unit="%"
        label={t('colorizeStrength')}
        fieldAttrs={{ 'data-colorize-strength': '' }}
      />
    {:else if denoising}
      <SliderField
        bind:value={keepGrain}
        min={0}
        max={100}
        unit="%"
        label={t('denoiseKeepGrain')}
        fieldAttrs={{ 'data-denoise-grain': '' }}
      />
    {:else}
      <div class="upscale-choices" role="radiogroup" aria-label={t('upscaleScale')}>
        {#each CHOICES as [value, label] (value)}
          <button
            type="button"
            role="radio"
            aria-checked={scale === value}
            tabindex={scale === value ? 0 : -1}
            disabled={!fits(value)}
            aria-describedby={fits(value) ? undefined : tooLargeId}
            data-upscale-scale={value}
            onclick={() => (scale = value)}
            onkeydown={step}>{t(label)}</button
          >
        {/each}
      </div>
      {#if anyTooLarge}
        <p class="upscale-note" id={tooLargeId} data-upscale-too-large>
          {maxArea < maxSide * maxSide
            ? t('upscaleTooLargeArea', {
                max: number.format(maxSide),
                megapixels: number.format(maxArea / 1e6),
              })
            : t('upscaleTooLarge', { max: number.format(maxSide) })}
        </p>
      {/if}
      <p class="upscale-sizes" data-upscale-sizes>
        {t('upscaleSizes', {
          before: size(pixels.width, pixels.height),
          after: size(after.width, after.height),
        })}
      </p>
    {/if}
    <figure class="upscale-preview">
      <canvas bind:this={canvas} class:upscale-waiting={!(crop4 || ab)} data-upscale-preview
      ></canvas>
      <figcaption><span>{t('upscaleBefore')}</span><span>{t('upscaleAfter')}</span></figcaption>
    </figure>
    <p class="upscale-note">
      {t(colouring ? 'colorizeHelp' : denoising ? 'denoiseHelp' : 'upscaleHelp')}
    </p>
    {#if !colouring && !denoising}
      <LargerModel
        id="upscale"
        {lang}
        onReady={() => {
          job?.abort()
          preview()
        }}
      />
    {/if}
    <div class="upscale-status" aria-live="polite" data-upscale-status={phase}>
      {#if phase === 'failed'}
        <p class="upscale-note">
          {t(colouring ? 'colorizeFailed' : denoising ? 'denoiseFailed' : 'upscaleFailed')}
        </p>
      {:else if phase === 'offline'}
        <p class="upscale-note">{t('upscaleDownloadFailed')}</p>
        <button
          type="button"
          class="upscale-secondary upscale-retry"
          onclick={preview}
          data-upscale-retry>{t('retry')}</button
        >
      {:else if phase === 'ready'}
        <!-- Colorize's run is done: there is no job left to estimate -->
        {#if !colouring}
          <p class="upscale-note" data-upscale-estimate>
            {t('upscaleEstimate', { time: formatDuration(estimateMs, code) })}
          </p>
        {/if}
      {:else}
        {#if firstUse > 0 && !inApp}
          <p class="upscale-note" data-upscale-first-use>{t('firstUse', { size: firstUseSize })}</p>
        {/if}
        {#if downloading}
          <progress max="100" value={percent} aria-labelledby={headingId}></progress>
          <p class="upscale-note">{t('downloading', { percent })}</p>
        {:else}
          <p class="upscale-note">{t('upscalePreviewing')}</p>
        {/if}
      {/if}
    </div>
    <div class="gladoffice-dialog-actions upscale-actions">
      <button type="button" class="upscale-secondary" onclick={cancel} data-upscale-cancel
        >{t('cancel')}</button
      >
      <button
        type="button"
        class="gladoffice-dialog-primary upscale-primary"
        data-upscale-apply
        disabled={phase !== 'ready' || (!denoising && !fits(scale))}
        onclick={apply}>{t('apply')}</button
      >
    </div>
  </div>
</div>

<style>
  .cutout-scrim {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--color-bg-overlay);
  }
  /* the frame (border, radius, padding, title bar, actions) is the shared dialog frame,
     @gladoffice/ui/dialog-frame.css, which every host page loads (shell.md, UI consistency) */
  .upscale-panel {
    width: min(480px, 100%);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    outline: none;
  }
  .upscale-head {
    margin-bottom: 4px;
  }
  .upscale-actions {
    margin-top: 8px;
  }
  .upscale-choices {
    display: flex;
    align-self: flex-start;
    padding: 3px;
    gap: 2px;
    border-radius: var(--radius-8, 8px);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
  }
  .upscale-choices button {
    font: inherit;
    padding: 5px 14px;
    border: 0;
    border-radius: var(--radius-6, 6px);
    background: none;
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .upscale-choices button:hover:not(:disabled) {
    color: var(--color-text-primary);
  }
  .upscale-choices button[aria-checked='true'] {
    background: var(--surface);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-btn-hover);
  }
  .upscale-actions button:not(:disabled),
  .upscale-retry {
    cursor: pointer;
  }
  .upscale-retry {
    align-self: flex-start;
  }
  .upscale-sizes {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .upscale-preview {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  /* transparent pixels over a checkerboard, as the job's result keeps the layer's alpha */
  .upscale-preview canvas {
    display: block;
    width: min(100%, 384px);
    aspect-ratio: auto;
    image-rendering: pixelated;
    border-radius: var(--radius-8, 8px);
    border: 1px solid var(--border);
    background: repeating-conic-gradient(var(--surface-subtle) 0 25%, var(--surface) 0 50%) 0 0 /
      16px 16px;
  }
  .upscale-preview figcaption {
    display: flex;
    justify-content: space-around;
    width: min(100%, 384px);
    font-size: 12px;
    color: var(--color-text-tertiary);
  }
  .upscale-waiting {
    opacity: 0.6;
  }
  .upscale-status {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 2.5em;
  }
  progress {
    width: 100%;
    height: 6px;
    accent-color: var(--accent, var(--color-btn-primary));
  }
  .upscale-note {
    margin: 0;
    color: var(--color-text-secondary);
  }
</style>
