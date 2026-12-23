<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import type { PictureFormat } from '@gladoffice/scene3d-core/render'

  /** what the dialog shows when it opens again in the same session */
  export interface RenderSettings {
    preset?: string
    width?: number
    height?: number
    format?: PictureFormat
    transparent?: boolean
    ground?: boolean
  }
</script>

<script lang="ts">
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import {
    MIN_SIZE,
    renderPicture,
    type Picture,
    type RenderOptions,
    type RenderSource,
  } from '@gladoffice/scene3d-core/render'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { RenderStrings } from './strings.en'

  /**
   * Size, format and background of a rendered picture (docs/spec/scene3d.md). It opens with
   * the session's last settings; Cancel works during a render and drops its picture.
   */
  let {
    strings,
    source,
    onPicture,
    onClose,
    render = renderPicture,
    settings = {},
  }: {
    strings: RenderStrings
    source: RenderSource | (() => RenderSource)
    onPicture: (bytes: Uint8Array, mimeType: string, extension: string) => void | Promise<void>
    onClose: () => void
    render?: ((source: RenderSource, options: RenderOptions) => Promise<Picture>) | undefined
    settings?: RenderSettings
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

  // svelte-ignore state_referenced_locally
  const last = settings
  let preset = $state<string>(last.preset ?? 'hd')
  let width = $state(last.width ?? 1920)
  let height = $state(last.height ?? 1080)
  let format = $state<PictureFormat>(last.format ?? 'png')
  let transparent = $state(last.transparent ?? false)
  let ground = $state(last.ground ?? false)
  $effect(() => {
    Object.assign(last, { preset, width, height, format, transparent, ground })
  })
  let busy = $state(false)
  /** closed during the render: its picture is dropped */
  let cancelled = false
  let failure = $state('')
  let dialog: HTMLDivElement | undefined = $state()

  const jpeg = $derived(format === 'jpeg')

  $effect(() => {
    dialog?.querySelector<HTMLElement>('[role="combobox"], input, button')?.focus()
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

  function cancel() {
    cancelled = true
    onClose()
  }

  async function start() {
    if (busy) return
    busy = true
    failure = ''
    try {
      // the busy state and the status line paint before the render blocks the page
      await nextPaint()
      if (cancelled) return
      const picture = await render(typeof source === 'function' ? source() : source, {
        width: Number(width),
        height: Number(height),
        format,
        background: transparent ? 'transparent' : 'scene',
        ground,
      })
      if (cancelled) return
      await onPicture(picture.bytes, picture.mimeType, picture.extension)
      onClose()
    } catch (error) {
      if (!cancelled) failure = reason(error)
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
    aria-busy={busy}
    tabindex="-1"
    onkeydown={(e) => {
      wrapTab(e.currentTarget, e)
      if (e.key === 'Escape') {
        e.stopPropagation()
        cancel()
      }
    }}
  >
    <h2 id="r3-title">{strings.renderTitle}</h2>
    <div class="r3-field">
      <span id="r3-preset">{strings.renderSize}</span>
      <Select
        class="r3-select"
        labelledby="r3-preset"
        value={preset}
        disabled={busy}
        options={[
          ...PRESETS.map((p) => ({ value: p.id as string, label: strings[p.key] })),
          { value: 'custom', label: strings.renderPresetCustom },
        ]}
        onchange={(e) => pickPreset(e.currentTarget.value)}
        data-testid="render-preset"
      />
    </div>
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
    <div class="r3-field">
      <span id="r3-format">{strings.renderFormat}</span>
      <Select
        class="r3-select"
        labelledby="r3-format"
        value={format}
        disabled={busy}
        options={FORMATS.map((f) => ({ value: f.id, label: f.label }))}
        onchange={(e) => pickFormat(e.currentTarget.value as PictureFormat)}
        data-testid="render-format"
      />
    </div>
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
    <div class="r3-actions">
      <p class="r3-status" role="status">{busy ? strings.renderWorking : ''}</p>
      <button
        type="button"
        class="r3-button r3-primary"
        disabled={busy}
        onclick={start}
        data-testid="render-start">{busy ? strings.renderWorking : strings.renderStart}</button
      >
      <button type="button" class="r3-button" onclick={cancel}>{strings.renderCancel}</button>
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
  .r3-field :global(.r3-select) {
    width: 180px;
  }
  .r3-field input {
    box-sizing: border-box;
    min-height: 28px;
    width: 96px;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .r3-check,
  .r3-check input {
    cursor: pointer;
  }
  .r3-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    font-size: var(--text-sm);
  }
  .r3-failure {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--danger);
  }
  .r3-status {
    flex: 1;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .r3-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  .r3-button {
    min-height: 28px;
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
  .r3-primary,
  .r3-primary:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--color-btn-primary-text);
  }
</style>
