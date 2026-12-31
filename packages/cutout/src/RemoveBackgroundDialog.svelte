<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { filesInApp } from '@gladoffice/heavy-files/in-app'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import { isDownloadError } from './channel'
  import { findSubject, isStored } from './client'
  import { cornerColor, removeBackground, type Pixels } from './colour'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
  import LargerModel from './LargerModel.svelte'
  import { applyMask } from './mask'
  import type { RemoveBackgroundResult } from './index'

  /**
   * Remove Background (docs/spec/editors.md, Remove Background), shared by every editor:
   * One-click remove (the subject found by U²-Net small, the default, started at once)
   * or By color (a colour and a tolerance); the picture on the left, the result on a
   * checkerboard on the right; Apply hands back a transparent PNG, Cancel nothing.
   */
  let {
    src,
    lang,
    onDone,
  }: {
    src: string
    lang: () => string
    onDone: (result: RemoveBackgroundResult | null) => void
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

  let method = $state<'subject' | 'colour'>('subject')
  /** the picture's own pixels, at most 2048 px on its longer side (kept while open only) */
  let original = $state.raw<Pixels | null>(null)
  let unreadable = $state(false)
  let color = $state<[number, number, number]>([255, 255, 255])
  let tolerance = $state(15)
  let fromEdges = $state(true)
  let mask = $state.raw<Uint8ClampedArray | null>(null)
  let subject = $state<'idle' | 'working' | 'failed' | 'offline'>('idle')
  /** bumped by Try again, which runs One-click remove once more */
  let attempt = $state(0)
  let progress = $state<{ loaded: number; total: number } | null>(null)
  let stored = $state(true)
  let before = $state<HTMLCanvasElement>()
  let after = $state<HTMLCanvasElement>()
  let panel = $state<HTMLDivElement>()
  const headingId = $props.id()

  // a picture or a mask that arrives after the dialog closed is dropped, and the model's
  // download and run stop (the worker goes when no other cut-out waits on it)
  let open = true
  const closed = new AbortController()
  $effect(() => () => {
    open = false
    closed.abort()
  })

  $effect(() => {
    const url = src
    untrack(() => {
      original = null
      unreadable = false
      mask = null
    })
    let live = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (!live || !open) return
      const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight, 1))
      const width = Math.max(1, Math.round(img.naturalWidth * k))
      const height = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d', { willReadFrequently: true })
      if (!ctx) return void (unreadable = true)
      ctx.drawImage(img, 0, 0, width, height)
      try {
        const data = ctx.getImageData(0, 0, width, height).data
        original = { width, height, data }
        color = cornerColor(original)
      } catch {
        // a picture from another site without permission to read it
        unreadable = true
      }
    }
    img.onerror = () => {
      if (live) unreadable = true
    }
    img.src = url
    return () => {
      live = false
    }
  })

  // One-click remove starts by itself, once a picture is there
  $effect(() => {
    const from = original
    void attempt
    if (!from || method !== 'subject' || untrack(() => mask || subject !== 'idle')) return
    subject = 'working'
    void isStored().then((yes) => {
      if (open) stored = yes
    })
    findSubject(
      from,
      (loaded, total) => {
        if (open) progress = { loaded, total }
      },
      closed.signal,
    ).then(
      (found) => {
        if (!open || original !== from) return
        mask = found
        subject = 'idle'
        progress = null
      },
      (error: unknown) => {
        if (!open) return
        subject = isDownloadError(error) ? 'offline' : 'failed'
        progress = null
      },
    )
  })

  function draw(node: HTMLCanvasElement | undefined, pixels: Pixels) {
    if (!node) return
    node.width = pixels.width
    node.height = pixels.height
    node
      .getContext('2d')
      ?.putImageData(
        new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height),
        0,
        0,
      )
  }

  $effect(() => {
    if (original) draw(before, original)
  })

  /** the result: what Apply hands back, or null while One-click remove is still working */
  const result = $derived.by((): Pixels | null => {
    if (!original) return null
    const pixels = { ...original, data: new Uint8ClampedArray(original.data) }
    if (method === 'colour') removeBackground(pixels, color, tolerance, fromEdges)
    else if (mask) applyMask(pixels, mask)
    else return null
    return pixels
  })
  $effect(() => {
    if (result) draw(after, result)
    else if (original) draw(after, original)
  })

  /** a click on either picture picks the colour there (By color) */
  function pick(e: MouseEvent) {
    const node = e.currentTarget as HTMLCanvasElement
    if (method !== 'colour' || !original) return
    const r = node.getBoundingClientRect()
    const x = Math.min(
      original.width - 1,
      Math.floor(((e.clientX - r.left) / r.width) * original.width),
    )
    const y = Math.min(
      original.height - 1,
      Math.floor(((e.clientY - r.top) / r.height) * original.height),
    )
    const i = (Math.max(0, y) * original.width + Math.max(0, x)) * 4
    color = [original.data[i]!, original.data[i + 1]!, original.data[i + 2]!]
  }

  let done = false
  function finish(value: RemoveBackgroundResult | null) {
    if (done) return
    done = true
    onDone(value)
  }
  function apply() {
    if (!result || !after) return
    draw(after, result)
    finish({
      dataUrl: after.toDataURL('image/png'),
      pixels: new ImageData(new Uint8ClampedArray(result.data), result.width, result.height),
    })
  }
  const cancel = () => finish(null)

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
  // the dialog takes focus on open (its first control) and gives it back on close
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

  const hex = $derived(`#${color.map((c) => c.toString(16).padStart(2, '0')).join('')}`)
  /**
   * what the first use downloads, measured compressed on the way: about 5 MB with the
   * WebAssembly runtime (17 MB raw with the model), 7 MB with the WebGPU one (31 MB raw)
   */
  const firstUseSize = $derived(
    new Intl.NumberFormat(code, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 0,
    }).format(progress && progress.total > 25_000_000 ? 7 : 5),
  )
  const percent = $derived(
    progress ? Math.min(100, Math.floor((progress.loaded / Math.max(progress.total, 1)) * 100)) : 0,
  )
  /**
   * the files are on their way (from the network the first time, else from the cache); the
   * desktop app reads them from disk, which is no download
   */
  const downloading = $derived(
    !filesInApp() &&
      (progress ? progress.loaded < progress.total : subject === 'working' && !stored),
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
    onkeydown={(e) => wrapTab(e.currentTarget, e)}
    {@attach keepFocus}
    class="gladoffice-dialog cutout-panel"
    data-remove-background
    data-busy-exempt
  >
    <div class="gladoffice-dialog-header cutout-head">
      <h2 id={headingId} class="gladoffice-dialog-title">{t('title')}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={cancel}
      ></button>
    </div>
    {#if unreadable}
      <p class="cutout-note">{t('cannotChange')}</p>
    {:else}
      <div class="cutout-methods" role="radiogroup" aria-label={t('method')}>
        {#each [['subject', 'oneClick'], ['colour', 'byColor']] as const as [value, label] (value)}
          <button
            type="button"
            role="radio"
            aria-checked={method === value}
            tabindex={method === value ? 0 : -1}
            data-cutout-method={value}
            onclick={() => (method = value)}
            onkeydown={(e) => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                e.preventDefault()
                method = method === 'subject' ? 'colour' : 'subject'
                panel?.querySelector<HTMLElement>(`[data-cutout-method="${method}"]`)?.focus()
              }
            }}>{t(label)}</button
          >
        {/each}
      </div>
      <div class="cutout-panes">
        <figure>
          <canvas
            bind:this={before}
            class:cutout-picking={method === 'colour'}
            title={method === 'colour' ? t('clickColor') : undefined}
            onclick={pick}
            data-cutout-before
          ></canvas>
          <figcaption>{t('original')}</figcaption>
        </figure>
        <figure>
          <canvas
            bind:this={after}
            class="cutout-checker"
            class:cutout-picking={method === 'colour'}
            class:cutout-waiting={method === 'subject' && !mask}
            title={method === 'colour' ? t('clickColor') : undefined}
            onclick={pick}
            data-cutout-after
          ></canvas>
          <figcaption>{t('result')}</figcaption>
        </figure>
      </div>
      {#if method === 'subject'}
        <LargerModel
          id="cutout"
          {lang}
          onReady={() => {
            mask = null
            subject = 'idle'
            attempt++
          }}
        />
        <div class="cutout-status" aria-live="polite" data-cutout-status={subject}>
          {#if subject === 'failed'}
            <p class="cutout-note">{t('failed')}</p>
          {:else if subject === 'offline'}
            <p class="cutout-note">{t('upscaleDownloadFailed')}</p>
            <button
              type="button"
              class="cutout-secondary cutout-retry"
              data-cutout-retry
              onclick={() => {
                subject = 'idle'
                attempt++
              }}>{t('retry')}</button
            >
          {:else if subject === 'working'}
            {#if !stored}
              <p class="cutout-note" data-cutout-first-use>
                {t('firstUse', { size: firstUseSize })}
              </p>
            {/if}
            {#if downloading}
              <progress max="100" value={percent} aria-labelledby={headingId}></progress>
              <p class="cutout-note">{t('downloading', { percent })}</p>
            {:else}
              <p class="cutout-note">{t('finding')}</p>
            {/if}
          {/if}
        </div>
      {:else}
        <div class="cutout-row">
          <span>{t('colorToRemove')}</span>
          <!-- the picked colour itself: picture content -->
          <span class="cutout-swatch" style:background-color={hex} data-cutout-color={hex}></span>
          <span class="cutout-hint">{t('clickColor')}</span>
        </div>
        <label class="cutout-row">
          <span class="cutout-label">{t('tolerance')}</span>
          <input type="range" min="0" max="60" bind:value={tolerance} data-cutout-tolerance />
          <span class="cutout-number">{tolerance}</span>
        </label>
        <label class="cutout-row">
          <input type="checkbox" bind:checked={fromEdges} />
          {t('fromEdges')}
        </label>
      {/if}
    {/if}
    <div class="gladoffice-dialog-actions cutout-actions">
      <button type="button" class="cutout-secondary" onclick={cancel}>{t('cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-primary cutout-primary"
        data-cutout-apply
        disabled={!result}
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
  .cutout-panel {
    width: min(720px, 100%);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    outline: none;
  }
  /* with the panel's 12 px gap: the frame's 16 px under the title bar, 20 px above the actions */
  .cutout-head {
    margin-bottom: 4px;
  }
  .cutout-actions {
    margin-top: 8px;
  }
  .cutout-methods {
    display: flex;
    align-self: flex-start;
    padding: 3px;
    gap: 2px;
    border-radius: var(--radius-8, 8px);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
  }
  .cutout-methods button {
    font: inherit;
    padding: 5px 14px;
    border: 0;
    border-radius: var(--radius-6, 6px);
    background: none;
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 600;
  }
  .cutout-methods button:hover {
    color: var(--color-text-primary);
  }
  .cutout-methods button[aria-checked='true'] {
    background: var(--surface);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-btn-hover);
  }
  .cutout-panes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  figure {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  figcaption {
    font-size: 12px;
    color: var(--color-text-tertiary);
  }
  canvas {
    display: block;
    max-width: 100%;
    max-height: 18rem;
    border-radius: var(--radius-8, 8px);
    border: 1px solid var(--border);
  }
  .cutout-checker {
    background-color: var(--checker-a);
    background-image:
      linear-gradient(45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker-b) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker-b) 75%);
    background-size: 16px 16px;
    background-position:
      0 0,
      0 8px,
      8px -8px,
      -8px 0;
  }
  .cutout-picking {
    cursor: crosshair;
  }
  .cutout-waiting {
    opacity: 0.35;
  }
  .cutout-status {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 2.5em;
  }
  .cutout-retry {
    align-self: flex-start;
    cursor: pointer;
  }
  progress {
    width: 100%;
    height: 6px;
    accent-color: var(--accent, var(--color-btn-primary));
  }
  .cutout-note {
    margin: 0;
    color: var(--color-text-secondary);
  }
  .cutout-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .cutout-row input[type='range'] {
    flex: 1;
    min-width: 0;
  }
  .cutout-label {
    min-width: 6rem;
  }
  .cutout-number {
    width: 2rem;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .cutout-swatch {
    width: 32px;
    height: 20px;
    border-radius: 4px;
    border: 1px solid var(--border-strong);
  }
  .cutout-hint {
    font-size: 12px;
    color: var(--color-text-tertiary);
  }
  @media (max-width: 520px) {
    .cutout-panes {
      grid-template-columns: 1fr;
    }
    canvas {
      max-height: 12rem;
    }
  }
</style>
