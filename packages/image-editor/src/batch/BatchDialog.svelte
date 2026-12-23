<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Batch convert… (docs/spec/conversions.md, 4): several chosen pictures converted,
     resized and compressed one at a time into one ZIP, handed to the shell's export.
     Opened beside the canvas from the Image tab's File menu; loaded on use with
     ./batch.ts, which the shell's Batch convert runs too (conversions.md 10). -->
<script lang="ts">
  import '../late/words'
  import type { OfficeFile } from '@gladoffice/platform'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { canEncode, QUALITY_START, PICTURE_FORMATS } from '../convert'
  import DialogHeader from '../DialogHeader.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { ToolContext } from '../tools/context'
  import { X } from '../vendor/lucide/late-icons'
  import {
    BATCH_ACCEPT,
    BATCH_TARGETS,
    batchOutput,
    convertPictures,
    hasQuality,
    pictureCodec,
    pictureReasonKey,
    type BatchTarget,
    type Resize,
  } from './batch'

  let {
    ctx,
    close,
    exportFile,
  }: {
    ctx: Pick<ToolContext, 't'>
    close: () => void
    /** the shell's export: it picks the destination */
    exportFile: (file: OfficeFile) => Promise<boolean>
  } = $props()
  const uid = $props.id()

  const NAMES: Record<Exclude<BatchTarget, 'keep'>, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WebP',
    avif: 'AVIF',
    tiff: 'TIFF',
    bmp: 'BMP',
    ico: 'ICO',
  }

  let files = $state.raw<File[]>([])
  let webp = $state(false)
  void canEncode('webp').then((yes) => (webp = yes))
  const targets = $derived(BATCH_TARGETS.filter((target) => target !== 'webp' || webp))
  let target = $state<BatchTarget>('keep')
  // the start of the chosen format's quality ("keep": JPEG's, for compress only)
  const startQuality = (t: BatchTarget) =>
    QUALITY_START[PICTURE_FORMATS[t === 'keep' ? 'jpeg' : t]] ?? 90
  let quality = $state(startQuality('keep'))
  let mode = $state<Resize['mode']>('none')
  let percent = $state(50)
  let fitWidth = $state(1920)
  let fitHeight = $state(1080)

  let running = $state(false)
  let progress = $state<{ current: number; total: number } | null>(null)
  let skipped = $state.raw<{ name: string; reason: string }[]>([])
  let status = $state('')
  let controller: AbortController | undefined
  let input: HTMLInputElement

  // closing the dialog cancels a run after the current file; nothing is exported then
  $effect(() => () => controller?.abort())

  function chooseTarget(next: BatchTarget) {
    target = next
    quality = startQuality(next)
  }

  function added() {
    files = [...files, ...(input.files ?? [])]
    input.value = ''
  }

  const reason = (error: unknown): string => ctx.t(pictureReasonKey(error))

  const whole = (n: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(Number(n) || min)))

  async function run() {
    const signal = (controller = new AbortController()).signal
    running = true
    skipped = []
    status = ''
    const resize: Resize =
      mode === 'percent'
        ? { mode, percent: whole(percent, 1, 400) }
        : mode === 'fit'
          ? { mode, width: whole(fitWidth, 1, 16384), height: whole(fitHeight, 1, 16384) }
          : { mode }
    try {
      const result = await convertPictures(
        files,
        {
          target,
          quality: whole(quality, 1, 100),
          resize,
          writes: (format) => format !== 'webp' || webp,
          signal,
          progress: (current, total) => (progress = { current, total }),
          reason,
        },
        pictureCodec,
      )
      skipped = result.skipped
      if (result.canceled) {
        status = ctx.t('batchCanceled')
        return
      }
      const out = await batchOutput(result.files)
      if (!out || signal.aborted) return
      const saved = await exportFile({ id: crypto.randomUUID(), lastModified: Date.now(), ...out })
      if (saved && !skipped.length) close()
    } catch (error) {
      status = ctx.t('batchFailed', {
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      running = false
      controller = undefined
    }
  }

  export function cancel() {
    controller?.abort()
  }

  function onkeydown(e: KeyboardEvent) {
    // a Select counts as the select it replaced while its list is closed (the open list keeps it)
    if (
      e.key !== 'Escape' ||
      !(e.target as Element).closest('input, [role="combobox"]:not([aria-expanded="true"])')
    )
      return
    e.preventDefault()
    e.stopPropagation()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-batch gladoffice-form" {onkeydown} data-pe-batch>
  <DialogHeader
    title={ctx.t('batchConvert')}
    close={ctx.t('close')}
    onclose={() => (running ? cancel() : close())}
  />
  <div class="pe-batch-body">
    <input
      bind:this={input}
      type="file"
      multiple
      accept={BATCH_ACCEPT}
      hidden
      onchange={added}
      data-pe-batch-input
    />
    <button
      type="button"
      class="pe-text-button"
      disabled={running}
      onclick={() => input.click()}
      data-pe-batch-add>{ctx.t('batchAdd')}…</button
    >
    {#if files.length}
      <ul class="pe-batch-files" data-pe-batch-files>
        {#each files as file, i (i)}
          <li>
            <span class="pe-batch-name">{file.name}</span>
            <button
              type="button"
              class="pe-batch-remove"
              disabled={running}
              aria-label={ctx.t('batchRemove', { name: file.name })}
              title={ctx.t('batchRemove', { name: file.name })}
              onclick={() => (files = files.filter((_, j) => j !== i))}><Icon icon={X} /></button
            >
          </li>
        {/each}
      </ul>
    {/if}
    <div class="pe-field">
      <span id="{uid}-format">{ctx.t('batchFormat')}</span>
      <Select
        value={target}
        labelledby="{uid}-format"
        disabled={running}
        options={targets.map((t) => ({
          value: t,
          label: t === 'keep' ? ctx.t('batchKeep') : NAMES[t],
        }))}
        onchange={(e) => chooseTarget(e.currentTarget.value as BatchTarget)}
        data-pe-batch-format=""
      />
    </div>
    {#if hasQuality(target) || target === 'keep'}
      <label
        ><span>{ctx.t('quality')}</span>
        <input
          type="range"
          min="1"
          max="100"
          bind:value={quality}
          disabled={running}
          data-pe-batch-quality
        /><span class="pe-num">{quality}</span></label
      >
    {/if}
    <div class="pe-field">
      <span id="{uid}-resize">{ctx.t('batchResize')}</span>
      <Select
        bind:value={mode}
        labelledby="{uid}-resize"
        disabled={running}
        options={[
          { value: 'none', label: ctx.t('batchNone') },
          { value: 'percent', label: ctx.t('percent') },
          { value: 'fit', label: ctx.t('batchFit') },
        ]}
        data-pe-batch-resize=""
      />
    </div>
    {#if mode === 'percent'}
      <div class="pe-batch-sub">
        <UnitField
          unit="%"
          class="pe-number"
          min={1}
          max={400}
          label={ctx.t('percent')}
          value={percent}
          oninput={(n) => (percent = n)}
          onCommit={(n) => n !== null && (percent = n)}
          disabled={running}
          attrs={{ 'data-pe-batch-percent': '' }}
        />
      </div>
    {:else if mode === 'fit'}
      <div class="pe-batch-sub pe-batch-fit">
        <UnitField
          unit="px"
          class="pe-number"
          min={1}
          label={ctx.t('width')}
          value={fitWidth}
          oninput={(n) => (fitWidth = n)}
          onCommit={(n) => n !== null && (fitWidth = n)}
          disabled={running}
          attrs={{ 'data-pe-batch-width': '' }}
        />
        ×
        <UnitField
          unit="px"
          class="pe-number"
          min={1}
          label={ctx.t('height')}
          value={fitHeight}
          oninput={(n) => (fitHeight = n)}
          onCommit={(n) => n !== null && (fitHeight = n)}
          disabled={running}
          attrs={{ 'data-pe-batch-height': '' }}
        />
      </div>
    {/if}
    {#if progress}
      <p class="pe-batch-status" aria-live="polite" data-pe-batch-progress>
        {ctx.t('batchProgress', progress)}
      </p>
    {/if}
    {#if status}
      <p class="pe-batch-status" role="status" data-pe-batch-message>{status}</p>
    {/if}
    {#if skipped.length}
      <div data-pe-batch-skipped>
        <h4>{ctx.t('batchSkipped')}</h4>
        <ul class="pe-batch-files">
          {#each skipped as entry, i (i)}
            <li>
              <span class="pe-batch-name">{entry.name}</span>
              <span class="pe-batch-reason">{entry.reason}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </div>
  <div class="gladoffice-dialog-actions">
    {#if running}
      <button type="button" onclick={cancel} data-pe-batch-cancel>{ctx.t('cancel')}</button>
    {:else}
      <button type="button" onclick={close} data-pe-batch-close>{ctx.t('close')}</button>
    {/if}
    <button
      type="button"
      class="gladoffice-dialog-primary"
      disabled={running || !files.length}
      onclick={() => void run()}
      data-pe-batch-run>{ctx.t('batchRun')}</button
    >
  </div>
</div>

<style>
  /* the look of the editor's dialogs (ImageEditor.svelte), also outside it (the Other viewers page) */
  .pe-batch {
    width: 320px;
    max-width: 100%;
  }
  .pe-batch-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  h4 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
  }
  label,
  .pe-field,
  .pe-batch-fit {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  :is(label, .pe-field) > span:first-child {
    min-width: 72px;
  }
  label input[type='range'],
  .pe-field :global(.gladoffice-select) {
    flex: 1;
    min-width: 0;
  }
  .pe-batch-sub {
    padding-inline-start: 78px;
  }
  /* the fields are the shared number field with its unit (UnitField) */
  .pe-batch-sub :global(.pe-number) {
    width: 5em;
  }
  .pe-num {
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  }
  .pe-batch-body button {
    cursor: pointer;
    font: inherit;
    color: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 28px;
    height: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-6, 6px);
    background: none;
  }
  .pe-batch-body button:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .pe-text-button {
    border-color: var(--border);
  }
  .pe-text-button[data-pe-batch-add] {
    align-self: flex-start;
  }
  .pe-batch-files {
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: 160px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-6, 6px);
  }
  .pe-batch-files li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 0 0 8px;
  }
  .pe-batch-files li + li {
    border-top: 1px solid var(--border);
  }
  .pe-batch-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  [data-pe-batch-skipped] li {
    flex-wrap: wrap;
    padding: 4px 8px;
  }
  .pe-batch-reason {
    flex-basis: 100%;
    color: var(--color-text-secondary);
    font-size: 12px;
  }
  .pe-batch-status {
    margin: 0;
    color: var(--color-text-secondary);
    font-variant-numeric: tabular-nums;
  }
</style>
