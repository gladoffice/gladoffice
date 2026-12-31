<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { onMount } from 'svelte'
  import {
    columnAt,
    digitAt,
    ROW_BYTES,
    ROW_HEIGHT,
    row,
    rowCount,
    rowStep,
    scrollHeight,
    visibleRows,
  } from './dump'
  import type { HexEdits } from './edits'
  import { text, type Strings } from './i18n'

  /**
   * The hex dump (docs/spec/conversions.md, Unknown files): one notice line (size and type
   * only when the user chose hex), then offset, hex and ASCII columns. Only the rows on screen
   * are in the DOM: a spacer has the full height and the rendered block follows the scroll
   * position. Hex digits typed overwrite the byte at the cursor.
   */
  let {
    edits,
    format,
    chosen,
    lang,
    strings,
    readOnly,
    rev,
    changed,
    undo,
    redo,
    ready,
  }: {
    edits: HexEdits
    /** the detected type's own name, if the table knows it */
    format: string | undefined
    /** the user chose to see the file as hex: no word of a format that cannot be opened */
    chosen: boolean
    lang: Lang
    strings: Strings
    /** the file is edited in another window */
    readOnly: boolean
    /** one more for every change: `edits` itself is not reactive */
    rev: number
    changed: () => void
    undo: () => boolean
    redo: () => boolean
    /** hands the shell a way to focus the dump, and undo one to show where it changed */
    ready: (focus: () => void, show: (offset: number) => void) => void
  } = $props()

  let scroller = $state<HTMLDivElement>()
  let scrollTop = $state(0)
  let viewport = $state(0)
  /** the byte at the cursor, and whether its second digit is the next */
  let cursor = $state(0)
  let half = $state(false)
  const rows = $derived(rowCount(edits.length))
  /** the cursor's row and column, and its byte for a screen reader */
  const at = $derived.by(() => {
    void rev
    const index = Math.floor(cursor / ROW_BYTES)
    const byte = edits.length ? edits.at(cursor).toString(16).padStart(2, '0') : ''
    return { row: index, column: cursor % ROW_BYTES, says: `${cursor.toString(16)}: ${byte}` }
  })
  const shown = $derived(visibleRows(scrollTop, viewport, rows))
  const lines = $derived.by(() => {
    void rev
    return Array.from({ length: shown.count }, (_, index) => ({
      index: shown.first + index,
      ...row(edits, shown.first + index),
    }))
  })
  const size = $derived.by(() => {
    const value = edits.length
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

  onMount(() => ready(() => scroller?.focus(), moveTo))

  function moveTo(offset: number) {
    cursor = Math.min(Math.max(0, offset), Math.max(0, edits.length - 1))
    half = false
    if (!scroller) return
    // its row comes into view, whole
    const step = rowStep(rows, viewport)
    const above = Math.floor(cursor / ROW_BYTES)
    const below = above + 1 - viewport / ROW_HEIGHT
    if (above * step < scroller.scrollTop) scroller.scrollTop = above * step
    else if (below * step > scroller.scrollTop)
      scroller.scrollTop = above === rows - 1 ? scroller.scrollHeight : Math.ceil(below * step)
    scrollTop = scroller.scrollTop
  }

  function type(digit: number) {
    if (readOnly || !edits.length) return
    const byte = edits.at(cursor)
    edits.set(cursor, half ? (byte & 0xf0) | digit : (digit << 4) | (byte & 0x0f), half)
    changed()
    if (half) moveTo(cursor + 1)
    else {
      moveTo(cursor)
      half = true
    }
  }

  function onPointerdown(event: PointerEvent) {
    const cells = (event.target as Element).closest<HTMLElement>('[data-hex-cells]')
    const index = Number(cells?.closest<HTMLElement>('[data-hex-row]')?.dataset.hexRow)
    if (event.button !== 0 || !cells || Number.isNaN(index)) return
    const { left, width } = cells.getBoundingClientRect()
    const character = Math.floor(((event.clientX - left) / width) * Number(cells.dataset.hexCells))
    const inHex = cells.classList.contains('hex-bytes')
    moveTo(index * ROW_BYTES + (inHex ? columnAt(character) : Math.min(character, ROW_BYTES - 1)))
  }

  // arrow keys move a byte or a row, Page Up and Down a screen, Home and End to either end
  function onKeydown(event: KeyboardEvent) {
    if (event.altKey) return
    const key = event.key.toLowerCase()
    if (event.ctrlKey || event.metaKey) {
      const run = key === 'y' || (key === 'z' && event.shiftKey) ? redo : key === 'z' ? undo : null
      if (!run) return
      event.preventDefault()
      run()
      return
    }
    if (/^[\da-f]$/.test(key)) {
      event.preventDefault()
      type(parseInt(key, 16))
      return
    }
    const page = Math.max(1, Math.floor(viewport / ROW_HEIGHT - 1)) * ROW_BYTES
    const last = edits.length - 1
    // a row or a screen past either end keeps the column
    const by = (move: number) => {
      const target = cursor + move
      if (target >= 0 && target <= last) return target
      const column = cursor % ROW_BYTES
      return move < 0 ? column : Math.min(last, (rows - 1) * ROW_BYTES + column)
    }
    const moves: Record<string, () => number> = {
      ArrowLeft: () => cursor - (half ? 0 : 1),
      ArrowRight: () => cursor + 1,
      ArrowDown: () => by(ROW_BYTES),
      ArrowUp: () => by(-ROW_BYTES),
      PageDown: () => by(page),
      PageUp: () => by(-page),
      End: () => last,
      Home: () => 0,
    }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    moveTo(move())
  }
</script>

<div class="hex">
  <p class="hex-notice" data-hex-notice>
    {#if !chosen}<span>{text(strings, lang, 'notice')}</span>{/if}
    <span>{text(strings, lang, 'size', { size })}</span>
    <span>{text(strings, lang, 'type', { type: format ?? text(strings, lang, 'unknown') })}</span>
    <output class="hex-at" dir="ltr" data-hex-at>{at.says}</output>
  </p>
  <!-- a scrolling region takes focus so the keys scroll it (WCAG 2.1.1) -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="hex-scroll"
    bind:this={scroller}
    bind:clientHeight={viewport}
    onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)}
    onkeydown={onKeydown}
    onpointerdown={onPointerdown}
    tabindex="0"
    role="region"
    aria-label={text(strings, lang, 'dump')}
    dir="ltr"
  >
    <div class="hex-spacer" style:height="{scrollHeight(rows)}px">
      <div class="hex-rows" style:transform="translateY({shown.top}px)">
        {#each lines as line (line.index)}
          {@const here = line.index === at.row && edits.length > 0}
          <div class="hex-row" data-hex-row={line.index}>
            <span class="hex-offset">{line.offset}</span><span class="hex-bytes" data-hex-cells="48"
              >{line.hex}{#if here}<span
                  class="hex-cursor"
                  data-hex-cursor
                  style:left="{digitAt(at.column) + (half ? 1 : 0)}ch"
                  style:width="{half ? 1 : 2}ch"
                ></span>{/if}</span
            ><span class="hex-ascii" data-hex-cells={line.ascii.length}
              >{line.ascii}{#if here}<span
                  class="hex-cursor"
                  style:left="{at.column}ch"
                  style:width="1ch"
                ></span>{/if}</span
            >
          </div>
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
    font-family: var(--font-mono);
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
  .hex-at {
    margin-inline-start: auto;
    font-family: var(--font-mono);
  }
  .hex-bytes,
  .hex-ascii {
    position: relative;
  }
  .hex-cursor {
    position: absolute;
    inset-block: 1px;
    outline: 1px solid var(--accent);
    pointer-events: none;
  }
</style>
