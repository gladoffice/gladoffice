<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Recognize text (docs/spec/image-editor.md, Recognize text): the language, the area, then
     Recognize; the text in a read-only box with Copy, and Add as text layers. The editor's
     notice shows the progress with its Cancel while the text is read. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import {
    OCR_LANGUAGES,
    ocrLanguagesWith,
    rememberedOcrLanguage,
    rememberOcrLanguage,
  } from '@gladoffice/i18n/ocr-languages'
  import { recogniserFor } from '@gladoffice/ocr/large-models'
  import { isPlatformCancellation, platform } from '@gladoffice/platform'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import DialogHeader from '../DialogHeader.svelte'
  import { group } from '../doc-steps'
  import type { DialogProps } from '../tools/context'
  import { ocrArea } from './area'
  import { recognize as read } from './engine'
  import type { Reading } from './fonts'
  import OcrFonts from './OcrFonts.svelte'
  import {
    lineSpec,
    linesOf,
    TEXT_LAYERS_MB,
    textLayersSize,
    textOf,
    type LineStyle,
    type OcrLine,
  } from './lines'
  import { lateText, type LateKey } from '../late/strings.svelte'

  let { ctx, close, style }: DialogProps & { style: LineStyle } = $props()
  const uid = $props.id()

  /** the dialog's own strings, in the UI language as it is now */
  const ot = (key: LateKey, params?: Record<string, string | number>) =>
    lateText(ctx.lang ?? 'en', key, params)

  /** the last language chosen in either OCR dialog, else the UI language's */
  // svelte-ignore state_referenced_locally
  let language = $state(rememberedOcrLanguage(ctx.lang ?? 'en'))
  let phase = $state<'idle' | 'running' | 'done' | 'failed'>('idle')
  let lines = $state.raw<OcrLine[]>([])
  let reading = $state.raw<Reading>()
  let result = $state('')
  let copied = $state(false)
  let tooMany = $state('')
  let box = $state<HTMLTextAreaElement>()
  const selection = $derived.by(() => {
    void ctx.version
    return !!ctx.doc.selection
  })
  /** stops the reading: the notice's Cancel and Escape, closing the dialog */
  let stop: AbortController | null = null

  let working = $state(false)
  /** runs `work` with the editor held, its share in the notice, and the notice's Cancel and Escape */
  async function long(
    key: LateKey,
    work: (signal: AbortSignal, progress: (share: number) => void) => Promise<void>,
  ): Promise<'done' | 'stopped' | 'failed'> {
    working = true
    ctx.hold('ocr')
    ctx.notice(ot(key, { percent: ctx.percent(0) }))
    const own = (stop = new AbortController())
    ctx.cancellable().addEventListener('abort', () => own.abort(), { once: true })
    try {
      // the notice paints before the area is flattened and the engine loads
      await nextPaint()
      own.signal.throwIfAborted()
      await work(own.signal, (share) => {
        if (!own.signal.aborted) ctx.notice(ot(key, { percent: ctx.percent(share) }))
      })
      return 'done'
    } catch (error) {
      return isPlatformCancellation(error) ? 'stopped' : 'failed'
    } finally {
      stop = null
      working = false
      ctx.notice('')
      ctx.release('ocr')
    }
  }

  async function recognize() {
    phase = 'running'
    copied = false
    tooMany = ''
    const how = await long('ocrRecognising', async (signal, progress) => {
      const area = ocrArea(ctx.doc)
      const pass = await read(area.pixels, ocrLanguagesWith(language), signal, progress)
      const offset = [area.box[0], area.box[1]] as const
      lines = linesOf(pass.words, pass.rotation, area.pixels.width, area.pixels.height, offset)
      reading = { pixels: area.pixels, offset, pass, language }
      result = textOf(lines)
    })
    phase = how === 'done' ? 'done' : how === 'stopped' ? 'idle' : 'failed'
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(result)
      copied = true
    } catch {
      // the Clipboard API refused: the text is selected for Ctrl/⌘+C
      box?.select()
    }
  }

  /** one text layer a line, as one undo step named as the Text tool's */
  async function addLayers() {
    if (!lines.length) return
    const size = textLayersSize(lines.length, ctx.doc.width, ctx.doc.height)
    if (size.tooMany) {
      tooMany = ot('ocrTooManyLayers', { count: lines.length, mb: size.mb, limit: TEXT_LAYERS_MB })
      return
    }
    const specs = lines.map((line) => lineSpec(line, style))
    await ctx.enqueue(async () => {
      const { commitText } = await import('../text/commit')
      await group(ctx.doc, 'text', async () => {
        for (const spec of specs) await commitText(ctx, spec)
      })
    })
    close()
  }

  export function cancel() {
    stop?.abort()
  }
  onDestroy(cancel)

  /**
   * Enter on the closed language field reads the text, as on the select it replaced, and never
   * closes the dialog; Enter on a button, or in the field's open list (a pick), is theirs
   */
  function onkeydown(e: KeyboardEvent) {
    const target = e.target as Element
    const closedField = target.closest('[role="combobox"][aria-expanded="false"]')
    if (e.key !== 'Enter' || (target.closest('button') && !closedField)) return
    e.preventDefault()
    e.stopPropagation()
    if (phase !== 'running') void recognize()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-ocr" {onkeydown} data-pe-ocr>
  <DialogHeader title={ot('ocrTitle')} close={ctx.t('close')} onclose={() => (cancel(), close())} />
  <div class="pe-ocr-body">
    <div class="pe-ocr-row pe-field">
      <span id="{uid}-language">{ot('ocrLanguage')}</span>
      <Select
        bind:value={language}
        labelledby="{uid}-language"
        options={OCR_LANGUAGES.map((option) => ({ value: option.code, label: option.name }))}
        onchange={() => rememberOcrLanguage(language)}
        disabled={phase === 'running'}
        data-pe-ocr-language=""
      />
    </div>
    {#if platform.app === 'desktop' && recogniserFor([language])}
      {#await import('@gladoffice/cutout/LargerModel.svelte') then { default: LargerModel }}
        <LargerModel id="ocr" lang={() => ctx.lang ?? 'en'} />
      {/await}
    {/if}
    <p class="pe-ocr-row">
      <span>{ot('ocrArea')}</span><span data-pe-ocr-area
        >{selection ? ot('ocrAreaSelection') : ot('ocrAreaWhole')}</span
      >
    </p>
    {#if phase === 'failed'}
      <p role="alert" data-pe-ocr-failed>{ot('ocrFailed')}</p>
    {:else if phase === 'done' && !result}
      <p role="status" data-pe-ocr-nothing>{ot('ocrNothing')}</p>
    {:else if phase === 'done'}
      <label class="pe-ocr-result"
        ><span>{ot('ocrResult')}</span>
        <textarea readonly rows="6" bind:this={box} value={result} data-pe-ocr-text
        ></textarea></label
      >
      {#if tooMany}
        <p role="alert" data-pe-ocr-too-many>{tooMany}</p>
      {/if}
      {#key reading}
        <OcrFonts {ctx} reading={reading!} {lines} {long} disabled={working} />
      {/key}
    {/if}
  </div>
  <div class="gladoffice-dialog-actions">
    {#if phase === 'done' && result}
      <button type="button" onclick={copy} data-pe-ocr-copy
        >{copied ? ot('ocrCopied') : ctx.t('copy')}</button
      >
      <button type="button" onclick={addLayers} data-pe-ocr-add>{ot('ocrAddLayers')}</button>
    {/if}
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={recognize}
      disabled={phase === 'running'}
      data-pe-ocr-recognise>{ot('ocrRecognise')}</button
    >
  </div>
</div>

<style>
  .pe-ocr-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-ocr-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
  }
  .pe-ocr-row > span:first-child {
    flex: 1;
  }
  .pe-ocr-result {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .pe-ocr-result textarea {
    box-sizing: border-box;
    width: min(320px, 100%);
    resize: vertical;
    font: inherit;
  }
</style>
