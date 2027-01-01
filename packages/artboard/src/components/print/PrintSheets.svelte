<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ArtboardDocument } from '../../types'
  import { handoutGrid, outlineOf, sheetSize, type PrintOptions } from '../../export/print'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { provideStillMedia } from '../../media/playing.svelte'
  import { pageShot, type FlyThroughShot } from '../../fly-through/shot'

  /**
   * Printed sheets (docs/spec/editors.md, Print): full slides, notes pages, handouts or
   * the outline. Document content: white paper and black text in both themes. Sizes are
   * CSS px at 96 an inch, so the print root and the preview draw the same sheets.
   */
  let {
    doc,
    options: o,
    sheets,
    first = 0,
    stills,
  }: {
    doc: ArtboardDocument
    options: PrintOptions
    /** the pages on each sheet (`sheetsOf`) */
    sheets: number[][]
    /** how many sheets come before these (the preview shows one at a time) */
    first?: number
    /** each slide's fly-through with its still made beforehand, by page index (printing) */
    stills?: Map<number, FlyThroughShot>
  } = $props()

  const DPI = 96
  const size = $derived(sheetSize(doc, o))
  const W = $derived(size.width * DPI)
  const H = $derived(size.height * DPI)
  const margin = 0.5 * DPI
  const filter = $derived(
    o.color === 'grayscale' ? 'grayscale(1)' : o.color === 'bw' ? 'grayscale(1) contrast(100)' : '',
  )
  const grid = $derived(handoutGrid(o.perSheet, o.orientation, doc.height > doc.width))
  provideStillMedia()
</script>

{#snippet slide(index: number, boxW: number, boxH: number)}
  {@const page = doc.pages[index]!}
  {@const ph = pageHeight(doc, page)}
  {@const k = Math.min(boxW / doc.width, boxH / ph)}
  <div
    class="print-slide"
    class:print-frame={o.frame}
    data-print-slide={index + 1}
    style:width="{doc.width * k}px"
    style:height="{ph * k}px"
  >
    <div style:transform="scale({k})" style:transform-origin="0 0">
      <PageRenderer
        {page}
        width={doc.width}
        height={ph}
        number={index + 1}
        flyThrough={stills?.get(index) ?? pageShot(doc, page, 'still')}
      />
    </div>
  </div>
{/snippet}

<div class="print-sheets" style:filter={filter || undefined}>
  {#each sheets as pages, s (s)}
    <section
      class="print-sheet"
      data-print-sheet={first + s + 1}
      data-print-layout={o.layout}
      style:width="{W}px"
      style:height={o.layout === 'outline' ? undefined : `${H}px`}
      style:min-height="{H}px"
    >
      {#if o.layout === 'slides'}
        {@render slide(pages[0]!, W, H)}
      {:else if o.layout === 'notes'}
        {@const i = pages[0]!}
        <div class="print-notes-slide" style:height="{H * 0.45}px">
          {@render slide(i, W - 2 * margin * 1.5, H * 0.45 - margin * 1.5)}
        </div>
        <div class="print-notes" data-print-notes style:padding="0 {margin * 1.5}px">
          {doc.pages[i]!.notes ?? ''}
        </div>
      {:else if o.layout === 'handouts'}
        {@const cellW = (W - 2 * margin) / grid.cols}
        {@const cellH = (H - 2 * margin - 0.3 * DPI) / grid.rows}
        <div
          class="print-handout"
          style:inset="{margin}px"
          style:grid-template-columns="repeat({grid.cols}, 1fr)"
          style:grid-template-rows="repeat({grid.rows}, 1fr)"
        >
          {#each pages as i (i)}
            <div class="print-cell" class:print-ruled-cell={o.perSheet === 3}>
              {@render slide(
                i,
                (o.perSheet === 3 ? cellW / 2 : cellW) - 0.2 * DPI,
                cellH - 0.2 * DPI,
              )}
              {#if o.perSheet === 3}
                <div class="print-lines" aria-hidden="true">
                  {#each { length: 7 } as _, l (l)}<span></span>{/each}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <ol class="print-outline" style:padding="{margin}px {margin * 1.5}px">
          {#each pages as i (i)}
            {@const outline = outlineOf(doc.pages[i]!)}
            <li data-print-outline={i + 1}>
              <strong>{i + 1}. {outline.title}</strong>
              {#each outline.lines as line, l (l)}<p>{line}</p>{/each}
            </li>
          {/each}
        </ol>
      {/if}
      {#if o.layout !== 'slides'}
        <span class="print-number">{first + s + 1}</span>
      {/if}
    </section>
  {/each}
</div>

<style>
  /* printed paper, the same in both themes */
  .print-sheets {
    --print-paper: #ffffff;
    --print-ink: #000000;
    --print-rule: #9a9a9a;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .print-sheet {
    position: relative;
    overflow: hidden;
    background: var(--print-paper);
    color: var(--print-ink);
    font-family: Calibri, Carlito, Arial, sans-serif;
    box-sizing: border-box;
  }
  /* a slide with more text than a sheet holds grows its sheet, never cut off */
  .print-sheet[data-print-layout='outline'] {
    overflow: visible;
  }
  .print-sheet[data-print-layout='slides'] {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .print-slide {
    direction: ltr;
    position: relative;
    overflow: hidden;
    flex: none;
  }
  .print-frame {
    outline: 1px solid var(--print-ink);
  }
  .print-notes-slide {
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .print-notes {
    margin-top: 24px;
    white-space: pre-wrap;
    font-size: 12pt;
    line-height: 1.4;
  }
  .print-handout {
    position: absolute;
    display: grid;
  }
  .print-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
  }
  .print-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-evenly;
    align-self: stretch;
  }
  .print-lines span {
    border-bottom: 1px solid var(--print-rule);
  }
  .print-outline {
    margin: 0;
    list-style: none;
    font-size: 12pt;
    line-height: 1.4;
  }
  .print-outline li {
    margin-bottom: 10px;
  }
  .print-outline p {
    margin: 0 0 0 24px;
  }
  .print-number {
    position: absolute;
    right: 0.5in;
    bottom: 0.3in;
    font-size: 10pt;
  }
</style>
