<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    MIN_SIZE,
    renderPicture,
    type Picture,
    type PictureFormat,
    type RenderOptions,
    type RenderSource,
  } from '@gladoffice/scene3d-core/render'
  import type { RenderStrings } from './strings.en'

  /** Size, format and background of a rendered picture (docs/spec/scene3d.md). */
  let {
    strings,
    source,
    onPicture,
    onClose,
    render = renderPicture,
  }: {
    strings: RenderStrings
    source: RenderSource | (() => RenderSource)
    onPicture: (bytes: Uint8Array, mimeType: string, extension: string) => void | Promise<void>
    onClose: () => void
    render?: ((source: RenderSource, options: RenderOptions) => Promise<Picture>) | undefined
  } = $props()

  const PRESETS = [
    { id: 'hd', key: 'renderPresetHd', width: 1920, height: 1080 },
    { id: 'square', key: 'renderPresetSquare', width: 1080, height: 1080 },
    { id: 'portrait', key: 'renderPresetPortrait', width: 1080, height: 1920 },
    { id: '4k', key: 'renderPreset4k', width: 3840, height: 2160 },
  ] as const
  const FORMATS: { id: PictureFormat; label: string }[] = [
    { id: 'png', label: 'PNG' },
    { id: 'jpeg', label: 'JPEG' },
    { id: 'webp', label: 'WebP' },
  ]

  let preset = $state<string>('hd')
  let width = $state(1920)
  let height = $state(1080)
  let format = $state<PictureFormat>('png')
  let transparent = $state(false)
  let ground = $state(false)
  let busy = $state(false)
  let failure = $state('')
  let dialog: HTMLDivElement | undefined = $state()

  const jpeg = $derived(format === 'jpeg')

  $effect(() => {
    dialog?.querySelector<HTMLElement>('select, input, button')?.focus()
  })

  function pickPreset(id: string) {
    preset = id
    const chosen = PRESETS.find((p) => p.id === id)
    if (chosen) {
      width = chosen.width
      height = chosen.height
    }
  }

  function pickFormat(id: PictureFormat) {
    format = id
    if (id === 'jpeg') transparent = false
  }

  /** a typed size switches the preset to Custom */
  function sizeTyped() {
    const match = PRESETS.find((p) => p.width === width && p.height === height)
    preset = match ? match.id : 'custom'
  }

  function reason(error: unknown): string {
    const { code, limit } = (error ?? {}) as { code?: string; limit?: number }
    if (code === 'size')
      return strings.renderErrorSize
        .replace('{min}', String(MIN_SIZE))
        .replace('{max}', String(limit ?? ''))
    if (code === 'transparent-jpeg') return strings.renderErrorTransparent
    if (code === 'webgl') return strings.renderErrorWebgl
    if (code === 'format')
      return strings.renderErrorFormat.replace(
        '{format}',
        FORMATS.find((f) => f.id === format)?.label ?? format,
      )
    return strings.renderFailed
  }

  async function start() {
    if (busy) return
    busy = true
    failure = ''
    try {
      const picture = await render(typeof source === 'function' ? source() : source, {
        width: Number(width),
        height: Number(height),
        format,
        background: transparent ? 'transparent' : 'scene',
        ground,
      })
      await onPicture(picture.bytes, picture.mimeType, picture.extension)
      onClose()
    } catch (error) {
      failure = reason(error)
    } finally {
      busy = false
    }
  }
</script>

<div class="r3-backdrop">
  <div
    bind:this={dialog}
    class="r3-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="r3-title"
    tabindex="-1"
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (!busy) onClose()
      }
    }}
  >
    <h2 id="r3-title">{strings.renderTitle}</h2>
    <label class="r3-field"
      >{strings.renderSize}
      <select
        value={preset}
        disabled={busy}
        onchange={(e) => pickPreset(e.currentTarget.value)}
        data-testid="render-preset"
      >
        {#each PRESETS as p (p.id)}
          <option value={p.id}>{strings[p.key]}</option>
        {/each}
        <option value="custom">{strings.renderPresetCustom}</option>
      </select></label
    >
    <div class="r3-size">
      <label class="r3-field"
        >{strings.renderWidth}
        <input
          type="number"
          min={MIN_SIZE}
          max="8192"
          step="1"
          disabled={busy}
          bind:value={width}
          oninput={sizeTyped}
          data-testid="render-width"
        /></label
      >
      <label class="r3-field"
        >{strings.renderHeight}
        <input
          type="number"
          min={MIN_SIZE}
          max="8192"
          step="1"
          disabled={busy}
          bind:value={height}
          oninput={sizeTyped}
          data-testid="render-height"
        /></label
      >
    </div>
    <label class="r3-field"
      >{strings.renderFormat}
      <select
        value={format}
        disabled={busy}
        onchange={(e) => pickFormat(e.currentTarget.value as PictureFormat)}
        data-testid="render-format"
      >
        {#each FORMATS as f (f.id)}
          <option value={f.id}>{f.label}</option>
        {/each}
      </select></label
    >
    <label class="r3-check" title={jpeg ? strings.renderTransparentJpeg : undefined}
      ><input
        type="checkbox"
        disabled={busy || jpeg}
        bind:checked={transparent}
        data-testid="render-transparent"
      />{strings.renderTransparent}</label
    >
    <label class="r3-check"
      ><input
        type="checkbox"
        disabled={busy}
        bind:checked={ground}
        data-testid="render-ground"
      />{strings.renderGround}</label
    >
    {#if failure}
      <p class="r3-failure" role="alert">{failure}</p>
    {/if}
    <div class="r3-actions" aria-live="polite">
      <button
        type="button"
        class="r3-button r3-primary"
        disabled={busy}
        onclick={start}
        data-testid="render-start">{busy ? strings.renderWorking : strings.renderStart}</button
      >
      <button type="button" class="r3-button" disabled={busy} onclick={onClose}
        >{strings.renderCancel}</button
      >
    </div>
  </div>
</div>

<style>
  .r3-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 20;
  }
  .r3-dialog {
    width: min(360px, calc(100% - 32px));
    padding: 16px;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    display: grid;
    gap: 8px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: var(--text-md);
  }
  .r3-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  .r3-size {
    display: grid;
    gap: 8px;
  }
  .r3-field select,
  .r3-field input {
    width: 180px;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .r3-field input {
    width: 96px;
  }
  .r3-field select,
  .r3-check,
  .r3-check input {
    cursor: pointer;
  }
  .r3-check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-sm);
  }
  .r3-field select:disabled,
  .r3-check input:disabled {
    cursor: default;
  }
  .r3-failure {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--danger);
  }
  .r3-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  .r3-button {
    padding: 4px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .r3-button:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .r3-button:disabled {
    cursor: default;
    opacity: 0.6;
  }
  .r3-primary,
  .r3-primary:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--color-btn-primary-text);
  }
</style>
