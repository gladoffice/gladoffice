<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The page of a PDF to open (docs/spec/image-editor.md, Full image editor → Formats):
     its number and its thumbnail, asked when the PDF has more than one page. -->
<script lang="ts">
  import '../late/words'
  import DialogHeader from '../DialogHeader.svelte'
  import type { DialogProps } from '../tools/context'
  import type { PdfPages } from './pdf-page'

  let {
    ctx,
    close,
    pages,
    done,
  }: DialogProps & {
    pages: PdfPages
    /** the page chosen (from 0), or null (Cancel) */
    done: (index: number | null) => void
  } = $props()

  // replaced by another chooser, or closed without an answer: Cancel, so the import waiting
  // for it ends (an answer given first stands: a promise settles once)
  $effect(() => {
    const answer = done
    return () => answer(null)
  })

  let page = $state(1)
  let thumb = $state<HTMLCanvasElement>()
  $effect(() => {
    if (!thumb) return
    const p = pages.render(page - 1, 160)
    thumb.width = p.width
    thumb.height = p.height
    thumb
      .getContext('2d')
      ?.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0)
  })

  export function ok() {
    done(page - 1)
  }
  export function cancel() {
    done(null)
  }

  function onkeydown(e: KeyboardEvent) {
    if (!(e.target as Element).closest('input') || (e.key !== 'Enter' && e.key !== 'Escape')) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    else cancel()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-pdf-page" {onkeydown} data-pe-pdf-page>
  <DialogHeader
    title={ctx.t('pdfPage')}
    close={ctx.t('close')}
    onclose={() => (cancel(), close())}
  />
  <div class="pe-pdf-body">
    <label
      ><input
        type="number"
        aria-label={ctx.t('pdfPage')}
        class="pe-number"
        min="1"
        max={pages.count}
        value={page}
        oninput={(e) => {
          const n = e.currentTarget.valueAsNumber
          if (Number.isInteger(n) && n >= 1 && n <= pages.count) page = n
        }}
        data-pe-pdf-page-number
      />
      {ctx.t('pageOf', { count: pages.count })}</label
    >
    <canvas bind:this={thumb} class="pe-pdf-thumb"></canvas>
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={() => (ok(), close())}
      data-pe-pdf-page-ok>{ctx.t('ok')}</button
    >
  </div>
</div>

<style>
  .pe-pdf-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-pdf-thumb {
    align-self: center;
    max-width: 160px;
    max-height: 160px;
    border: 1px solid var(--border);
  }
</style>
