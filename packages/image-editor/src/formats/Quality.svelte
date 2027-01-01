<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The save options of a Save As (docs/spec/image-editor.md, Full image editor → Formats,
     Save options): the chosen format's options with the file size they make, shown before
     the file is written. Loaded on the first such Save As. -->
<script lang="ts">
  import '../late/words'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import DialogHeader from '../DialogHeader.svelte'
  import type { SaveType } from '../codec'
  import type { DialogProps } from '../tools/context'
  import {
    FORMAT_NAMES,
    GIF_COLORS,
    PNG_COLORS,
    TIFF_COMPRESSIONS,
    type SaveOptions,
    type TiffCompression,
  } from './save-options'

  let {
    ctx,
    close,
    type,
    start,
    frames = 1,
    timed = false,
    measure,
    done,
  }: DialogProps & {
    /** the format being written */
    type: SaveType
    /** the options the card starts at */
    start: SaveOptions
    /** the frames a GIF will have (its visible layers): the timing shows for more than one */
    frames?: number
    /** the layers carry a GIF's own frame delays: Use original timing shows */
    timed?: boolean
    /** the size in bytes of the file with these options, or none to show */
    measure: (options: SaveOptions) => Promise<number | undefined>
    /** the options chosen, or null (Cancel) */
    done: (options: SaveOptions | null) => void
  } = $props()
  const uid = $props.id()

  // svelte-ignore state_referenced_locally
  const first = { ...start }
  let quality = $state(first.quality ?? 90)
  let lossless = $state(first.lossless ?? false)
  // svelte-ignore state_referenced_locally
  let colors = $state(first.colors ?? (type === 'image/gif' ? 256 : 0))
  let dither = $state(first.dither ?? false)
  let delay = $state(first.delay ?? 100)
  let original = $state(first.original ?? false)
  let compression = $state<TiffCompression>(first.compression ?? 'none')

  const lossy = $derived(type === 'image/jpeg' || type === 'image/webp' || type === 'image/avif')
  const gif = $derived(type === 'image/gif')
  /** the options shown, in the shape the codec reads */
  const options = $derived.by((): SaveOptions => {
    switch (type) {
      case 'image/webp':
        return { quality, lossless }
      case 'image/png':
        return { colors, dither }
      case 'image/gif':
        // a delay asks for frames (save-options.ts, keepsLayers): none where the card shows no Frame delay
        return { colors, dither, ...(frames > 1 ? { delay, original: timed && original } : {}) }
      case 'image/tiff':
        return { compression }
      default:
        return { quality }
    }
  })

  let bytes = $state<number | null | undefined>(null)
  let asked = 0
  // the size follows the options (… until the new one is known); an older answer that comes
  // late is dropped
  $effect(() => {
    const o = options
    const ask = ++asked
    bytes = null
    const timer = setTimeout(() => {
      measure(o).then(
        (n) => ask === asked && (bytes = n),
        () => ask === asked && (bytes = null),
      )
    }, 150)
    return () => clearTimeout(timer)
  })

  const size = (n: number) =>
    new Intl.NumberFormat(document.documentElement.lang || 'en', {
      style: 'unit',
      unit: n < 1024 * 1024 ? 'kilobyte' : 'megabyte',
      unitDisplay: 'short',
      maximumFractionDigits: 1,
    }).format(n < 1024 * 1024 ? n / 1024 : n / (1024 * 1024))

  /** a whole number typed in the delay field (ms; `1s` converts), kept within 10 ms and 60 s */
  function typedDelay(n: number | null) {
    if (n !== null && n > 0) delay = Math.min(60_000, Math.max(10, Math.round(n)))
  }

  export function ok() {
    done(options)
  }
  export function cancel() {
    done(null)
  }

  function onkeydown(e: KeyboardEvent) {
    // a Select counts as the select it replaced while its list is closed (the open list keeps them)
    if (
      !(e.target as Element).closest('input, [role="combobox"]:not([aria-expanded="true"])') ||
      (e.key !== 'Enter' && e.key !== 'Escape')
    )
      return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    else cancel()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-quality" {onkeydown} data-pe-quality data-pe-save-options={type}>
  <DialogHeader
    title={ctx.t('saveOptions', { format: FORMAT_NAMES[type] ?? '' })}
    close={ctx.t('close')}
    onclose={() => (cancel(), close())}
  />
  <div class="pe-quality-body">
    {#if lossy}
      <label class="pe-quality-row"
        ><span>{ctx.t('quality')}</span><input
          type="range"
          min="1"
          max="100"
          bind:value={quality}
          disabled={type === 'image/webp' && lossless}
          aria-label={ctx.t('quality')}
          data-pe-quality-slider
          data-command="image.save.quality"
        /><span class="pe-num">{quality}</span></label
      >
    {/if}
    {#if type === 'image/webp'}
      <label class="pe-check"
        ><input
          type="checkbox"
          bind:checked={lossless}
          data-pe-save-lossless
          data-command="image.save.lossless"
        />
        {ctx.t('lossless')}</label
      >
    {/if}
    {#if type === 'image/png' || gif}
      <div class="pe-quality-row pe-field">
        <span id="{uid}-colors">{ctx.t('saveColors')}</span>
        <Select
          bind:value={colors}
          labelledby="{uid}-colors"
          options={(gif ? GIF_COLORS : PNG_COLORS).map((n) => ({
            value: n,
            label: n ? String(n) : ctx.t('fullColor'),
          }))}
          data-pe-save-colors=""
          data-command="image.save.colors"
        />
      </div>
      <label class="pe-check"
        ><input
          type="checkbox"
          bind:checked={dither}
          disabled={!colors}
          data-pe-save-dither
          data-command="image.save.dither"
        />
        {ctx.t('dithering')}</label
      >
    {/if}
    {#if gif && frames > 1}
      {#if timed}
        <label class="pe-check"
          ><input
            type="checkbox"
            bind:checked={original}
            data-pe-save-original
            data-command="image.save.originalTiming"
          />
          {ctx.t('originalTiming')}</label
        >
      {/if}
      <label class="pe-quality-row"
        ><span>{ctx.t('frameDelay')}</span>
        <UnitField
          unit="ms"
          class="pe-number"
          min={1}
          max={60_000}
          step={10}
          value={delay}
          oninput={typedDelay}
          onCommit={typedDelay}
          disabled={timed && original}
          attrs={{ 'data-pe-save-delay': '', 'data-command': 'image.save.frameDelay' }}
        /></label
      >
    {/if}
    {#if type === 'image/tiff'}
      <div class="pe-quality-row pe-field">
        <span id="{uid}-compression">{ctx.t('compression')}</span>
        <Select
          bind:value={compression}
          labelledby="{uid}-compression"
          options={TIFF_COMPRESSIONS.map((c) => ({
            value: c,
            label: c === 'none' ? ctx.t('compressionNone') : c === 'lzw' ? 'LZW' : 'Deflate',
          }))}
          data-pe-save-compression=""
          data-command="image.save.compression"
        />
      </div>
    {/if}
    <span class="pe-quality-size" data-pe-quality-size aria-live="polite"
      >{bytes === null
        ? '…'
        : bytes === undefined
          ? ''
          : ctx.t('fileSize', { size: size(bytes) })}</span
    >
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => (ok(), close())}
      data-pe-quality-ok>{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-quality {
    min-width: 240px;
  }
  .pe-quality-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-quality-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pe-quality-row > span:first-child {
    flex: 0 0 auto;
    min-width: 72px;
  }
  .pe-quality-row input[type='range'],
  .pe-quality-row :global(.gladoffice-select) {
    flex: 1;
  }
  .pe-quality input[type='range'],
  .pe-quality input[type='checkbox'],
  .pe-check {
    cursor: pointer;
  }
  .pe-check:has(:disabled) {
    color: var(--muted);
  }
  .pe-quality-size {
    color: var(--muted);
  }
</style>
