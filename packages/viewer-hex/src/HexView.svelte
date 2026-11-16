<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { onMount } from 'svelte'
  import { ROW_HEIGHT, row, rowCount, rowStep, scrollHeight, visibleRows } from './dump'
  import { text, type Strings } from './i18n'

  /**
   * The hex dump (docs/spec/conversions.md, Unknown files): one notice line (size and type
   * only when the user chose hex), then offset, hex and ASCII columns. Only the rows on screen are in the DOM: a spacer has the full
   * height and the rendered block follows the scroll position.
   */
  let {
    bytes,
    format,
    chosen,
    lang,
    strings,
    ready,
  }: {
    bytes: Uint8Array
    /** the detected type's own name, if the table knows it */
    format: string | undefined
    /** the user chose to see the file as hex: no word of a format that cannot be opened */
    chosen: boolean
    lang: Lang
    strings: Strings
    /** hands the shell a way to focus the dump */
    ready: (focus: () => void) => void
  } = $props()

  let scroller = $state<HTMLDivElement>()
  let scrollTop = $state(0)
  let viewport = $state(0)
  const rows = $derived(rowCount(bytes.length))
  const shown = $derived(visibleRows(scrollTop, viewport, rows))
  const lines = $derived(
    Array.from({ length: shown.count }, (_, index) => ({
      index: shown.first + index,
      ...row(bytes, shown.first + index),
    })),
  )
  const size = $derived.by(() => {
    const value = bytes.length
    const [amount, unit] =
      value < 1024
        ? [value, 'byte']
        : value < 1024 * 1024
          ? [value / 1024, 'kilobyte']
          : [value / (1024 * 1024), 'megabyte']
    const digits = unit === 'byte' ? 0 : 1
    return new Intl.NumberFormat(lang, {
      style: 'unit',
      unit,
      unitDisplay: 'short',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount)
  })

  onMount(() => ready(() => scroller?.focus()))

  // arrow keys move a row, Page Up and Down a screen, Home and End to either end
  function onKeydown(event: KeyboardEvent) {
    if (!scroller || event.altKey || event.ctrlKey || event.metaKey) return
    const step = rowStep(rows, viewport)
    const page = Math.max(step, Math.floor(viewport / ROW_HEIGHT - 1) * step)
    const moves: Record<string, number> = {
      ArrowDown: step,
      ArrowUp: -step,
      PageDown: page,
      PageUp: -page,
      End: Infinity,
      Home: -Infinity,
    }
    const move = moves[event.key]
    if (move === undefined) return
    event.preventDefault()
    const target = scroller.scrollTop + move
    scroller.scrollTop = Number.isFinite(target) ? target : move > 0 ? scroller.scrollHeight : 0
    scrollTop = scroller.scrollTop
  }
</script>

<div class="hex">
  <p class="hex-notice" data-hex-notice>
    {#if !chosen}<span>{text(strings, lang, 'notice')}</span>{/if}
    <span>{text(strings, lang, 'size', { size })}</span>
    <span>{text(strings, lang, 'type', { type: format ?? text(strings, lang, 'unknown') })}</span>
  </p>
  <!-- a scrolling region takes focus so the keys scroll it (WCAG 2.1.1) -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="hex-scroll"
    bind:this={scroller}
    bind:clientHeight={viewport}
    onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)}
    onkeydown={onKeydown}
    tabindex="0"
    role="region"
    aria-label={text(strings, lang, 'dump')}
    dir="ltr"
  >
    <div class="hex-spacer" style:height="{scrollHeight(rows)}px">
      <div class="hex-rows" style:transform="translateY({shown.top}px)">
        {#each lines as line (line.index)}
          <div class="hex-row" data-hex-row
            ><span class="hex-offset">{line.offset}</span><span class="hex-bytes">{line.hex}</span
            ><span class="hex-ascii">{line.ascii}</span></div
          >
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .hex {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--text);
  }
  .hex-notice {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: 13px;
  }
  .hex-scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    outline: none;
  }
  .hex-scroll:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .hex-spacer {
    position: relative;
  }
  .hex-rows {
    position: absolute;
    inset-inline: 0;
    top: 0;
    padding-inline: var(--space-4);
    font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
    font-size: 13px;
    white-space: pre;
  }
  .hex-row {
    display: flex;
    gap: var(--space-6);
    height: 20px;
    line-height: 20px;
  }
  .hex-offset {
    color: var(--text-secondary);
  }
</style>
