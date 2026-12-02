<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { filesInApp } from '@gladoffice/heavy-files/in-app'
  import type { Pixels } from './colour'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
  import { fitsMaxSide, isUpscaleStored, upscale, upscaleSize } from './upscale-client'
  import type { UpscaleResult, UpscaleScale } from './upscale-dialog'

  /**
   * AI Upscale & Enhance (docs/spec/image-editor.md, AI Upscale & Enhance): 2×, 4× or Keep size, the sizes
   * before and after, a before/after preview of a 96 px crop at the layer's centre (made as
   * soon as the dialog opens), Apply with the tiles' progress; Cancel and Escape stop the
   * worker and change nothing.
   */
  let {
    pixels,
    lang,
    maxSide,
    onDone,
  }: {
    pixels: Pixels
    lang: () => string
    maxSide: number
    onDone: (result: UpscaleResult | null) => void
  } = $props()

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
  const PREVIEW_SIDE = 96

  const fits = (scale: UpscaleScale) =>
    scale === 1 || fitsMaxSide(pixels.width, pixels.height, scale, maxSide)
  let scale = $state<UpscaleScale>(untrack(() => (fits(2) ? 2 : 1)))
  let phase = $state<'preview' | 'ready' | 'working' | 'failed'>('preview')
  let download = $state<{ loaded: number; total: number } | null>(null)
  let tiles = $state<{ done: number; total: number } | null>(null)
  let stored = $state(true)
  /** the crop at the layer's centre and the model's 4× of it */
  let crop = $state.raw<Pixels | null>(null)
  let crop4 = $state.raw<Pixels | null>(null)
  let canvas = $state<HTMLCanvasElement>()
  let panel = $state<HTMLDivElement>()
  const id = $props.id()
  const headingId = `${id}-title`
  const tooLargeId = `${id}-too-large`

  /** the job running now (the preview or Apply); stopped on close */
  let job: AbortController | null = null
  let open = true
  $effect(() => () => {
    open = false
    job?.abort()
  })

  const onDownload = (loaded: number, total: number) => {
    if (open) download = { loaded, total }
  }

  // the preview starts as soon as the dialog opens
  $effect(() => {
    untrack(() => {
      const from = pixels
      const w = Math.min(PREVIEW_SIDE, from.width)
      const h = Math.min(PREVIEW_SIDE, from.height)
      const x0 = Math.floor((from.width - w) / 2)
      const y0 = Math.floor((from.height - h) / 2)
      const data = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++)
        data.set(
          from.data.subarray(
            ((y0 + y) * from.width + x0) * 4,
            ((y0 + y) * from.width + x0 + w) * 4,
          ),
          y * w * 4,
        )
      crop = { width: w, height: h, data }
      void isUpscaleStored().then((yes) => {
        if (open) stored = yes
      })
      const controller = (job = new AbortController())
      upscale(crop, 4, { onDownload, signal: controller.signal }).then(
        (result) => {
          if (!open || job !== controller) return
          crop4 = result
          phase = 'ready'
          download = null
        },
        () => {
          if (!open || job !== controller) return
          phase = 'failed'
          download = null
        },
      )
    })
  })

  /** each `k` × `k` block of `p` averaged (the 4× preview at 2× or the same size) */
  function shrink(p: Pixels, k: number): Pixels {
    if (k === 1) return p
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

  // the preview at the chosen scale: the crop's pixels enlarged (nearest neighbour) on the
  // left half, the model's result on the right
  $effect(() => {
    if (!canvas || !crop) return
    const s = scale
    const width = crop.width * s
    const height = crop.height * s
    const after = crop4 && shrink(crop4, 4 / s)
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

  let done = false
  function finish(value: UpscaleResult | null) {
    if (done) return
    done = true
    job?.abort()
    onDone(value)
  }
  const cancel = () => finish(null)

  function apply() {
    if (phase !== 'ready' || !fits(scale)) return
    const chosen = scale
    const controller = (job = new AbortController())
    phase = 'working'
    tiles = null
    upscale(pixels, chosen, {
      onDownload,
      onTiles: (doneTiles, total) => {
        if (open) tiles = { done: doneTiles, total }
      },
      signal: controller.signal,
    }).then(
      (result) => {
        if (open && job === controller) finish({ scale: chosen, pixels: result })
      },
      () => {
        if (!open || job !== controller) return
        phase = 'failed'
        tiles = null
      },
    )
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
        ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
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
   * what the first use downloads, measured compressed on the way: the model (2.4 MB) and the
   * WebAssembly runtime Remove background shares, about 5 MB; 7 MB with the WebGPU runtime
   */
  const firstUseSize = $derived(
    new Intl.NumberFormat(code, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 0,
    }).format(download && download.total > 25_000_000 ? 7 : 5),
  )
  const percent = $derived(
    download ? Math.min(100, Math.floor((download.loaded / Math.max(download.total, 1)) * 100)) : 0,
  )
  /** the desktop app reads the files from disk, which is no download (as Remove background) */
  const downloading = $derived(
    !filesInApp() && (download ? download.loaded < download.total : phase === 'preview' && !stored),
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
  >
    <div class="gladoffice-dialog-header upscale-head">
      <h2 id={headingId} class="gladoffice-dialog-title">{t('upscaleTitle')}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={cancel}
      ></button>
    </div>
    <div class="upscale-choices" role="radiogroup" aria-label={t('upscaleScale')}>
      {#each CHOICES as [value, label] (value)}
        <button
          type="button"
          role="radio"
          aria-checked={scale === value}
          tabindex={scale === value ? 0 : -1}
          disabled={!fits(value) || phase === 'working'}
          aria-describedby={fits(value) ? undefined : tooLargeId}
          data-upscale-scale={value}
          onclick={() => (scale = value)}
          onkeydown={step}>{t(label)}</button
        >
      {/each}
    </div>
    {#if anyTooLarge}
      <p class="upscale-note" id={tooLargeId} data-upscale-too-large>
        {t('upscaleTooLarge', { max: number.format(maxSide) })}
      </p>
    {/if}
    <p class="upscale-sizes" data-upscale-sizes>
      {t('upscaleSizes', {
        before: size(pixels.width, pixels.height),
        after: size(after.width, after.height),
      })}
    </p>
    <figure class="upscale-preview">
      <canvas bind:this={canvas} class:upscale-waiting={!crop4} data-upscale-preview></canvas>
      <figcaption><span>{t('upscaleBefore')}</span><span>{t('upscaleAfter')}</span></figcaption>
    </figure>
    <p class="upscale-note">{t('upscaleHelp')}</p>
    <div class="upscale-status" aria-live="polite" data-upscale-status={phase}>
      {#if phase === 'failed'}
        <p class="upscale-note">{t('upscaleFailed')}</p>
      {:else if phase === 'working' && tiles}
        <progress max={tiles.total} value={tiles.done}></progress>
        <p class="upscale-note">
          {t('upscaleWorking', {
            done: number.format(tiles.done),
            total: number.format(tiles.total),
          })}
        </p>
      {:else if phase !== 'ready'}
        {#if !stored}
          <p class="upscale-note" data-upscale-first-use>{t('firstUse', { size: firstUseSize })}</p>
        {/if}
        {#if downloading}
          <progress max="100" value={percent}></progress>
          <p class="upscale-note">{t('downloading', { percent })}</p>
        {:else if phase === 'preview'}
          <p class="upscale-note">{t('upscalePreviewing')}</p>
        {:else}
          <progress></progress>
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
        disabled={phase !== 'ready' || !fits(scale)}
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
  .upscale-choices button:disabled {
    cursor: default;
    opacity: 0.45;
  }
  .upscale-choices button[aria-checked='true'] {
    background: var(--surface);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-btn-hover);
  }
  .upscale-actions button:not(:disabled) {
    cursor: pointer;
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
  .upscale-preview canvas {
    display: block;
    width: min(100%, 384px);
    aspect-ratio: auto;
    image-rendering: pixelated;
    border-radius: var(--radius-8, 8px);
    border: 1px solid var(--border);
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
