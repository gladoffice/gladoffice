<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Recognize text's Identify font and Replace with editable text (docs/spec/image-editor.md,
     Recognize text): one line at a time, the tallest first, as a picture's lines are seldom in
     one font. The fonts are compared on the first press. -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { FontMatch } from '@gladoffice/fonts/identify'
  import { group } from '../doc-steps'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import type { ToolContext } from '../tools/context'
  import type { FoundFonts, Reading } from './fonts'
  import { TEXT_LAYERS_MB, textLayersSize, wordsByLine, type OcrLine } from './lines'

  interface Props {
    ctx: ToolContext
    reading: Reading
    lines: readonly OcrLine[]
    /** a long job with the notice's progress and Cancel; false when it failed or was stopped */
    long: (
      key: LateKey,
      work: (signal: AbortSignal, progress: (share: number) => void) => Promise<void>,
    ) => Promise<'done' | 'stopped' | 'failed'>
    disabled: boolean
  }
  let { ctx, reading, lines, long, disabled }: Props = $props()
  const uid = $props.id()
  // svelte-ignore state_referenced_locally
  /** the picture's revisions the reading holds for: the one read, and those Replace makes of it */
  const seen = new Set([ctx.doc.history.savedRevision])
  const ot = (key: LateKey, params?: Record<string, string | number>) =>
    lateText(ctx.lang ?? 'en', key, params)

  // svelte-ignore state_referenced_locally
  let at = $state(
    lines.reduce((best, line, n) => (line.thickness > lines[best]!.thickness ? n : best), 0),
  )
  /** each asked line's fonts, null where there is none */
  let found = $state.raw(new Map<number, FoundFonts | null>())
  let chosen = $state(0)
  /** the text layer each replaced line became: an undo takes it away, and another font can be tried */
  let laid = $state.raw(new Map<number, number>())
  const replaced = $derived.by(() => {
    void ctx.version
    return ctx.doc.layers.some((layer) => layer.id === laid.get(at))
  })
  let message = $state('')

  const fonts = $derived(found.get(at))
  /** the line's longest word: what the fonts were compared on */
  const sample = $derived(
    wordsByLine(reading.pass.words)[at]!.reduce((a, b) => (b.text.length > a.text.length ? b : a))
      .text,
  )
  const styleOf = (m: FontMatch) =>
    `font-family: "${m.family}"; font-weight: ${m.weight}; font-style: ${m.italic ? 'italic' : 'normal'}`

  async function identify(): Promise<FoundFonts | null> {
    if (found.has(at)) return found.get(at)!
    const line = at
    message = ''
    const how = await long('ocrComparing', async (signal, progress) => {
      const { lineFonts, loadFinder } = await import('./fonts')
      const result = await lineFonts(reading, line, loadFinder, signal, progress)
      const usable = result?.matches.length ? result : null
      const { ensureFont } = await import('@gladoffice/fonts')
      const word = sample
      for (const m of usable?.matches ?? []) void ensureFont(m.family, m.weight, word, m.italic)
      found = new Map(found).set(line, usable)
      chosen = 0
    })
    if (how === 'failed') message = ot('ocrFontFailed')
    else if (how === 'done' && !found.get(line)) message = ot('ocrNoFont')
    return found.get(line) ?? null
  }

  async function replace() {
    const line = at
    if (!seen.has(ctx.doc.history.savedRevision)) {
      message = ot('ocrChanged')
      return
    }
    const result = await identify()
    if (!result) {
      if (found.has(line)) message = ot('ocrNoFont')
      return
    }
    const size = textLayersSize(2, ctx.doc.width, ctx.doc.height)
    if (size.tooMany) {
      message = ot('ocrTooManyLayers', { count: 2, mb: size.mb, limit: TEXT_LAYERS_MB })
      return
    }
    const face = result.matches[chosen]!
    const how = await ctx.enqueue(() =>
      long('ocrReplacing', async (signal, progress) => {
        const [{ loadFinder, replaceLines }, { commitText }] = await Promise.all([
          import('./fonts'),
          import('../text/commit'),
        ])
        await group(ctx.doc, 'text', async () => {
          const count = await replaceLines(
            ctx.doc,
            reading,
            [{ line: lines[line]!, found: result, face }],
            {
              load: loadFinder,
              text: (doc, spec, transform) => commitText({ doc }, spec, transform),
              groundName: ot('ocrGround'),
              signal,
              progress,
            },
          )
          if (!count) throw new Error('the line could not be placed')
        })
      }),
    )
    if (how === 'failed') message = ot('ocrReplaceFailed')
    if (how !== 'done') return
    seen.add(ctx.doc.history.savedRevision)
    laid = new Map(laid).set(line, ctx.doc.layers.at(-1)!.id)
  }
</script>

<div class="pe-ocr-fonts" data-pe-ocr-fonts>
  {#if lines.length > 1}
    <div class="pe-ocr-line pe-field">
      <span id="{uid}-line">{ot('ocrLine')}</span>
      <Select
        bind:value={at}
        labelledby="{uid}-line"
        options={lines.map((line, n) => ({ value: n, label: line.text }))}
        onchange={() => ((chosen = 0), (message = ''))}
        {disabled}
        data-pe-ocr-line=""
      />
    </div>
  {/if}
  {#if fonts}
    <fieldset {disabled}>
      <legend>{ot('ocrFonts')}</legend>
      {#each fonts.matches as match, n (match.family)}
        <label data-pe-ocr-font={match.family}>
          <input type="radio" name="{uid}-font" value={n} bind:group={chosen} />
          <span>{match.family}</span>
          <span class="pe-ocr-sample" style={styleOf(match)}>{sample}</span>
        </label>
      {/each}
    </fieldset>
  {/if}
  {#if message}<p role="alert" data-pe-ocr-font-message>{message}</p>{/if}
  <div class="gladoffice-dialog-actions">
    {#if !fonts}
      <button type="button" onclick={identify} {disabled} data-pe-ocr-identify
        >{ot('ocrIdentifyFont')}</button
      >
    {/if}
    <button type="button" onclick={replace} disabled={disabled || replaced} data-pe-ocr-replace
      >{ot('ocrReplace')}</button
    >
  </div>
</div>

<style>
  .pe-ocr-fonts,
  fieldset {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* inside the dialog's body, whose rows are 8px apart */
  .gladoffice-dialog-actions {
    justify-content: flex-start;
    margin: 0;
  }
  .pe-ocr-line {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    padding: 0 0 4px;
  }
  label {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  label > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pe-ocr-sample {
    font-size: 20px;
    line-height: 1.4;
  }
  p {
    margin: 0;
  }
</style>
