<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * Trace image (docs/spec/svg-editor.md, Trace image): the picture and its live trace with
   * a before/after slider, the figures and the settings. Cancel terminates the worker.
   */
  import {
    countNodes,
    DEFAULTS,
    MAX_PALETTE_COLORS,
    presetSettings,
    toSvg,
    withTexts,
    type ImageKind,
    type KeptText,
    type Rgb,
    type TraceResult,
    type TraceSettings,
  } from '@gladoffice/trace-wasm'
  import { rememberedOcrLanguage } from '@gladoffice/i18n/ocr-languages'
  import { TraceClient } from '@gladoffice/trace-wasm/client'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { onDestroy, untrack } from 'svelte'
  import { fillTemplate, type TranslationVars } from '../i18n'
  import { loadTraceStrings, traceEnglish, type TraceStrings } from '../i18n/trace'
  import type { InsertOptions } from './insert'
  import { keepText as liftKept } from './keep-text'

  let {
    picture,
    lang,
    onClose,
  }: {
    picture: Blob
    lang: string
    onClose(result: TraceResult | null, options?: InsertOptions): void
  } = $props()
  const uid = $props.id()

  let strings = $state<TraceStrings>(traceEnglish)
  loadTraceStrings(untrack(() => lang)).then(
    (loaded) => (strings = loaded),
    () => undefined,
  )
  const t = (key: keyof TraceStrings, vars?: TranslationVars) => fillTemplate(strings[key], vars)

  type Choice = 'auto' | ImageKind | 'custom'
  const KINDS: ImageKind[] = ['flat', 'illustration', 'photo', 'lineart']
  const client = new TraceClient()
  const originalUrl = untrack(() => URL.createObjectURL(picture))
  let opened = $state<{
    width: number
    height: number
    source: { width: number; height: number }
    kind: ImageKind
    auto: TraceSettings
  }>()
  /** what Automatic sets; the rest (quality, palette, decimals, warning) stays the user's */
  const AUTO_KEYS = [
    'preset',
    'mode',
    'colors',
    'detail',
    'smoothness',
    'corners',
    'layers',
    'ignoreBackground',
    'perfectShapes',
    'gradients',
  ] as const
  const automatic = (auto: TraceSettings) =>
    Object.fromEntries(AUTO_KEYS.map((key) => [key, auto[key]])) as Partial<TraceSettings>
  let choice = $state<Choice>('auto')
  let settings = $state<TraceSettings>({ ...DEFAULTS })
  let keepOriginal = $state(false)
  let paletteText = $state('')
  let result = $state.raw<TraceResult>()
  let markup = $state('')
  let busy = $state(true)
  let tuning = $state(false)
  let failed = $state(false)
  let split = $state(50)
  let subject = $state.raw<Uint8ClampedArray>()
  let findingSubject = $state(false)
  let panel = $state<HTMLDivElement>()
  const headingId = `trace-${Math.random().toString(36).slice(2)}`

  const previewUrl = $derived(
    markup ? URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' })) : '',
  )
  $effect(() => {
    const url = previewUrl
    return () => url && URL.revokeObjectURL(url)
  })
  const stats = $derived.by(() => {
    if (!result) return null
    const colors = new Set(result.shapes.map((s) => s.color)).size
    const kb = new Intl.NumberFormat(lang, {
      style: 'unit',
      unit: 'kilobyte',
      maximumFractionDigits: 0,
    })
    return {
      shapes: result.shapes.length,
      nodes: countNodes(result),
      colors,
      size: kb.format(Math.max(1, markup.length / 1000)),
    }
  })
  const percent = $derived(new Intl.NumberFormat(lang, { style: 'percent' }))
  const scaled = $derived(
    opened && (opened.width < opened.source.width || opened.height < opened.source.height)
      ? opened
      : null,
  )

  let openedAs: { blob: Blob; quality: TraceSettings['quality'] } | undefined
  async function reopen(quality: TraceSettings['quality'], blob = picture) {
    if (openedAs?.quality === quality && openedAs.blob === blob) return
    const reply = await client.open(blob, quality)
    // the picture without its text may be smaller than the picture itself
    opened = { ...reply, source: opened?.source ?? reply.source }
    openedAs = { blob, quality }
    subject = undefined
  }

  /** Keep text as text: the text is read once, when it is first chosen */
  let keepText = $state(false)
  let kept: KeptText<Blob> | undefined
  let reading = $state<number>()
  let textNote = $state<'trace.noText' | 'trace.textFailed'>()
  let stopReading: AbortController | undefined
  function chooseText(on: boolean) {
    keepText = on
    textNote = undefined
    if (!on) stopReading?.abort()
  }
  /** without any text to keep the choice goes off again */
  async function readText() {
    const { signal } = (stopReading = new AbortController())
    reading = 0
    openedAs = undefined
    const language = rememberedOcrLanguage(lang)
    // it fails only when it is stopped
    const found = await liftKept(client, picture, language, signal, (v) => (reading = v)).catch(
      () => null,
    )
    reading = undefined
    if (found?.texts.length) kept = found
    else if (found) {
      textNote = found.unread === undefined ? 'trace.noText' : 'trace.textFailed'
      keepText = false
    }
  }
  // decode once, then start from Automatic's settings for this picture
  reopen(DEFAULTS.quality).then(
    () => opened && (settings = { ...settings, ...automatic(opened.auto) }),
    (error: Error) => error.name !== 'AbortError' && ((failed = true), (busy = false)),
  )

  let queued: TraceSettings | null = null
  let running = false
  async function retrace(next: TraceSettings) {
    queued = next
    if (running) return
    running = true
    try {
      while (queued) {
        const current = queued
        queued = null
        busy = true
        if (keepText && !kept) await readText()
        const text = keepText ? kept : undefined
        await reopen(current.quality, text?.ground)
        if (current.ignoreBackground === 'subject' && !subject) await findSubject()
        const reply = await client.request<'traced'>({
          type: 'trace',
          settings: $state.snapshot(current) as TraceSettings,
          ...(current.ignoreBackground === 'subject' && subject ? { subject } : {}),
        })
        result = text ? withTexts(reply.result, text, current) : reply.result
        markup = toSvg(result, current.decimals)
        failed = false
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') failed = true
    } finally {
      running = false
      busy = timer !== undefined
    }
  }

  async function findSubject() {
    findingSubject = true
    try {
      const { rgba } = await client.request<'pixels'>({ type: 'pixels' })
      const { findSubject: find } = await import('@gladoffice/cutout/subject')
      subject = await find(rgba)
    } finally {
      findingSubject = false
    }
  }

  // the first open, then a re-trace a moment after each change
  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const next = $state.snapshot(settings) as TraceSettings
    void keepText
    // the preset that follows the first open starts the first trace
    if (!untrack(() => opened)) return
    clearTimeout(timer)
    // the result on screen is the old settings' until the re-trace: Trace waits for it
    busy = true
    timer = setTimeout(
      () => {
        timer = undefined
        void retrace(next)
      },
      untrack(() => result) ? 250 : 0,
    )
  })

  function pickPreset(next: Choice) {
    choice = next
    if (next === 'custom' || !opened) return
    settings =
      next === 'auto'
        ? { ...settings, ...automatic(opened.auto) }
        : presetSettings(next, { ...settings })
  }
  /** a setting the user changes by hand makes the preset Custom */
  function set<K extends keyof TraceSettings>(key: K, value: TraceSettings[K]) {
    settings = { ...settings, [key]: value }
    choice = 'custom'
  }
  function setPalette(text: string) {
    paletteText = text
    const colors = [...text.matchAll(/#?([0-9a-f]{6})\b/gi)]
      .slice(0, MAX_PALETTE_COLORS)
      .map((m) => [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) as Rgb)
    set('palette', colors.length ? { colors, strict: settings.palette?.strict ?? false } : null)
  }

  async function findBest() {
    tuning = true
    try {
      if (settings.ignoreBackground === 'subject' && !subject) await findSubject()
      const reply = await client.request<'tuned'>({
        type: 'tune',
        settings: $state.snapshot(settings) as TraceSettings,
        ...(settings.ignoreBackground === 'subject' && subject ? { subject } : {}),
      })
      settings = reply.settings
      choice = 'custom'
    } catch {
      // the settings stay as they were
    } finally {
      tuning = false
    }
  }

  let closed = false
  function cancel() {
    if (closed) return
    closed = true
    stopReading?.abort()
    client.dispose()
    onClose(null)
  }
  function apply() {
    if (!result || failed || busy || closed) return
    closed = true
    client.dispose()
    onClose(result, { keepOriginal, decimals: settings.decimals, name: t('trace.groupName') })
  }
  onDestroy(() => {
    clearTimeout(timer)
    stopReading?.abort()
    client.dispose()
    URL.revokeObjectURL(originalUrl)
  })

  $effect(() => {
    if (!panel) return
    const opener = document.activeElement as HTMLElement | null
    // the first setting (Preset), the shared Select's trigger
    untrack(() =>
      panel?.querySelector<HTMLElement>('[role="combobox"]')?.focus({ preventScroll: true }),
    )
    const onKey = (e: KeyboardEvent) => {
      // an open Select's list closes first, as a select's did
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('[role="listbox"], [role="combobox"][aria-expanded="true"]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })

  const presetLabel = (kind: ImageKind) => t(`trace.preset.${kind}` as keyof TraceStrings)
  const options = <T extends string>(prefix: string, values: readonly T[]) =>
    values.map((value) => ({ value, label: t(`${prefix}.${value}` as keyof TraceStrings) }))
</script>

<div
  role="presentation"
  class="trace-scrim"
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
    class="gladoffice-dialog trace-panel"
    data-trace-dialog
  >
    <div class="gladoffice-dialog-header">
      <h2 id={headingId} class="gladoffice-dialog-title">{t('trace.title')}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('trace.close')}
        onclick={cancel}
      ></button>
    </div>
    <div class="trace-body">
      <div class="trace-view">
        <div
          class="trace-compare"
          style:aspect-ratio={opened ? `${opened.width} / ${opened.height}` : undefined}
        >
          <img src={originalUrl} alt={t('trace.original')} draggable="false" />
          {#if previewUrl}
            <img
              class="trace-result"
              src={previewUrl}
              alt={t('trace.apply')}
              draggable="false"
              style:clip-path={`inset(0 0 0 ${split}%)`}
              data-trace-result
            />
          {/if}
          <div class="trace-split" style:left={`${split}%`}></div>
          <input
            class="trace-slider"
            type="range"
            min="0"
            max="100"
            bind:value={split}
            aria-label={t('trace.compare')}
          />
        </div>
        <p
          class="trace-stats"
          aria-live="polite"
          data-trace-stats
          data-trace-busy={busy || undefined}
        >
          {#if failed}
            {t('trace.failed')}
          {:else if reading !== undefined}
            {t('trace.readingText', { percent: percent.format(reading) })}
          {:else if findingSubject}
            {t('trace.background.finding')}
          {:else if tuning}
            {t('trace.finding')}
          {:else if busy && !stats}
            {t('trace.tracing')}
          {:else if stats}
            {t('trace.stats', stats)}
          {/if}
        </p>
        {#if textNote}
          <p class="trace-note" role="status" data-trace-text-note>{t(textNote)}</p>
        {/if}
        {#if scaled}
          <p class="trace-note" data-trace-scaled>
            {t('trace.scaled', {
              width: scaled.width,
              height: scaled.height,
              sourceWidth: scaled.source.width,
              sourceHeight: scaled.source.height,
            })}
          </p>
        {/if}
        {#if stats && stats.nodes > settings.nodeWarning}
          <p class="trace-note trace-warning" data-trace-many-nodes>
            {t('trace.manyNodes', { nodes: stats.nodes, limit: settings.nodeWarning })}
          </p>
        {/if}
      </div>
      <div class="trace-settings">
        <div class="trace-field">
          <span id="{uid}-preset">{t('trace.preset')}</span>
          <Select
            value={choice}
            labelledby="{uid}-preset"
            options={[
              {
                value: 'auto',
                label: t('trace.preset.auto', { kind: opened ? presetLabel(opened.kind) : '…' }),
              },
              ...KINDS.map((kind) => ({ value: kind, label: presetLabel(kind) })),
              { value: 'custom', label: t('trace.preset.custom') },
            ]}
            onchange={(e) => pickPreset(e.currentTarget.value as Choice)}
            data-trace-preset=""
          />
        </div>
        {#snippet pick<T extends string>(
          key: keyof TraceSettings,
          label: keyof TraceStrings,
          list: { value: T; label: string }[],
        )}
          <div class="trace-field">
            <span id="{uid}-{key}">{t(label)}</span>
            <Select
              value={settings[key] as T}
              labelledby="{uid}-{key}"
              options={list}
              onchange={(e) => set(key, e.currentTarget.value as TraceSettings[typeof key])}
              data-trace-setting={key}
            />
          </div>
        {/snippet}
        {#snippet slider(key: 'detail' | 'smoothness', label: keyof TraceStrings)}
          <label>
            <span>{t(label)}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={settings[key]}
              onchange={(e) => set(key, Number(e.currentTarget.value))}
              data-trace-setting={key}
            />
            <output>{settings[key]}</output>
          </label>
        {/snippet}
        {@render pick('mode', 'trace.mode', options('trace.mode', ['color', 'bw'] as const))}
        <div class="trace-field">
          <span id="{uid}-colors">{t('trace.colors')}</span>
          <Select
            value={settings.colors}
            labelledby="{uid}-colors"
            options={[
              { value: 0, label: t('trace.auto') },
              ...Array.from({ length: 31 }, (_, i) => ({ value: i + 2, label: String(i + 2) })),
            ]}
            onchange={(e) => set('colors', Number(e.currentTarget.value))}
            disabled={settings.mode === 'bw'}
            data-trace-setting="colors"
          />
        </div>
        {@render slider('detail', 'trace.detail')}
        {@render slider('smoothness', 'trace.smoothness')}
        {@render pick(
          'corners',
          'trace.corners',
          options('trace.corners', ['smooth', 'auto', 'sharp'] as const),
        )}
        {@render pick(
          'layers',
          'trace.layers',
          options('trace.layers', ['stacked', 'cutout'] as const),
        )}
        {@render pick(
          'ignoreBackground',
          'trace.background',
          options('trace.background', ['off', 'color', 'subject'] as const),
        )}
        {@render pick(
          'draw',
          'trace.draw',
          options(
            'trace.draw',
            (settings.mode === 'bw'
              ? ['fill', 'stroke', 'centerline']
              : ['fill', 'stroke']) as readonly ('fill' | 'stroke' | 'centerline')[],
          ),
        )}
        {@render pick(
          'quality',
          'trace.quality',
          options('trace.quality', ['low', 'medium', 'high'] as const),
        )}
        <label class="trace-check">
          <input
            type="checkbox"
            checked={settings.perfectShapes}
            onchange={(e) => set('perfectShapes', e.currentTarget.checked)}
          />
          {t('trace.perfectShapes')}
        </label>
        <label class="trace-check">
          <input
            type="checkbox"
            checked={settings.gradients}
            onchange={(e) => set('gradients', e.currentTarget.checked)}
          />
          {t('trace.gradients')}
        </label>
        <label class="trace-check">
          <input
            type="checkbox"
            bind:checked={() => keepText, chooseText}
            disabled={tuning}
            data-trace-text
          />
          {t('trace.keepText')}
        </label>
        <label class="trace-check">
          <input type="checkbox" bind:checked={keepOriginal} data-trace-keep />
          {t('trace.keepOriginal')}
        </label>
        <details>
          <summary>{t('trace.advanced')}</summary>
          <label>
            <span>{t('trace.palette')}</span>
            <input
              type="text"
              value={paletteText}
              placeholder={t('trace.paletteHint')}
              onchange={(e) => setPalette(e.currentTarget.value)}
              data-trace-palette
            />
          </label>
          <label class="trace-check">
            <input
              type="checkbox"
              checked={settings.palette?.strict ?? false}
              disabled={!settings.palette}
              onchange={(e) =>
                settings.palette &&
                set('palette', { ...settings.palette, strict: e.currentTarget.checked })}
            />
            {t('trace.strict')}
          </label>
          <label>
            <span>{t('trace.decimals')}</span>
            <input
              type="number"
              min="0"
              max="4"
              value={settings.decimals}
              onchange={(e) =>
                set(
                  'decimals',
                  Math.max(0, Math.min(4, Math.round(Number(e.currentTarget.value)))),
                )}
            />
          </label>
          <label>
            <span>{t('trace.nodeWarning')}</span>
            <input
              type="number"
              min="100"
              step="1000"
              value={settings.nodeWarning}
              onchange={(e) =>
                set(
                  'nodeWarning',
                  Math.max(100, Number(e.currentTarget.value) || DEFAULTS.nodeWarning),
                )}
            />
          </label>
        </details>
        <button
          type="button"
          class="trace-secondary"
          disabled={busy || tuning}
          onclick={findBest}
          data-trace-find-best>{t('trace.findBest')}</button
        >
      </div>
    </div>
    <div class="gladoffice-dialog-actions">
      <button type="button" class="trace-secondary" onclick={cancel} data-trace-cancel
        >{t('trace.cancel')}</button
      >
      <button
        type="button"
        class="gladoffice-dialog-primary"
        disabled={!result || failed || busy || tuning}
        onclick={apply}
        data-trace-apply>{t('trace.apply')}</button
      >
    </div>
  </div>
</div>

<style>
  .trace-scrim {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--color-bg-overlay);
  }
  .trace-panel {
    width: min(980px, 100%);
    max-height: calc(100dvh - 32px);
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    outline: none;
  }
  .trace-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 260px;
    gap: 16px;
  }
  .trace-view {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .trace-compare {
    position: relative;
    max-height: 60dvh;
    max-width: 100%;
    margin: 0 auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    overflow: hidden;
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
  .trace-compare img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    user-select: none;
  }
  .trace-result {
    position: absolute;
    inset: 0;
  }
  .trace-split {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--accent, var(--color-btn-primary));
    pointer-events: none;
  }
  .trace-slider {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: ew-resize;
  }
  .trace-stats,
  .trace-note {
    margin: 0;
    font-size: 12px;
    color: var(--color-text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .trace-warning {
    color: var(--color-text-primary);
  }
  .trace-settings {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 13px;
  }
  .trace-settings label,
  .trace-settings .trace-field {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }
  .trace-settings :global(.gladoffice-select),
  .trace-settings input[type='text'],
  .trace-settings input[type='number'] {
    grid-column: 2 / 4;
    min-width: 0;
    font: inherit;
    cursor: pointer;
  }
  .trace-settings input[type='text'],
  .trace-settings input[type='number'] {
    cursor: text;
  }
  .trace-settings output {
    width: 2rem;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .trace-settings .trace-check {
    display: flex;
    gap: 8px;
  }
  .trace-settings summary {
    cursor: pointer;
    margin-bottom: 8px;
  }
  .trace-settings details label + label {
    margin-top: 8px;
  }
  .trace-secondary {
    cursor: pointer;
  }
  @media (max-width: 720px) {
    .trace-body {
      grid-template-columns: 1fr;
    }
  }
</style>
