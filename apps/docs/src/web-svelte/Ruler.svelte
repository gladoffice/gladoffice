<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render ruler controls in Svelte, isolate zoom-aware drags and fence stale writes. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { TabStop } from '@gladoffice/docx-engine'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    getActiveSubEditor,
    subscribeSubEditorState,
  } from '@gladoffice/docs-core/editor/active-editor'
  import { createLengthMeasurement } from '../renderer/length-measurement.svelte'
  import { twipsToPx } from '../renderer/units'
  import {
    rulerDims,
    rulerTicks,
    stableStopIds,
    paraAttrsOf,
    paragraphIndents,
    bodyBounds,
    indentMarkerPositions,
    applyIndentDrag,
    clampMarginDrag,
    directTabStops,
    isRenderableTabStop,
    snapTabTwips,
    snapIndentTwips,
    INDENT_SNAP_TWIPS,
    type RulerProps,
    type IndentMarker,
  } from '../renderer/ruler-model'

  let {
    section,
    editor,
    onTabStopsChange,
    onIndentsChange,
    onMarginsChange,
    lang,
    revision = 0,
  }: RulerProps & {
    lang: Lang
    /** Temporary adapter revision while the React parent owns editor renders. */
    revision?: number
  } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const measure = createLengthMeasurement(() => lang)
  const dims = $derived(rulerDims(section))
  const width = $derived(twipsToPx(dims.pageWidth))
  let serial = $state(0)
  let ruler: HTMLDivElement
  let nextTabType = $state<TabStop['val']>('left')
  let cancelDrag: (() => void) | undefined
  let suppressClick = false
  let clickTimer: ReturnType<typeof setTimeout> | undefined
  let previous: { stops: TabStop[]; ids: string[] } = { stops: [], ids: [] }
  const target = $derived.by(() => {
    void serial
    void revision
    return getActiveSubEditor() ?? editor
  })
  const writable = $derived.by(() => {
    void serial
    void revision
    return canWrite(target)
  })
  const paragraph = $derived.by(() => {
    void serial
    void revision
    let all: TabStop[] = []
    if (target && !target.isDestroyed) {
      try {
        const raw = paraAttrsOf(target)?.tabStops
        const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : []
        if (Array.isArray(parsed))
          all = parsed.filter(
            (stop): stop is TabStop =>
              !!stop &&
              typeof stop === 'object' &&
              Number.isFinite(stop.pos) &&
              stop.val in TAB_TYPE_KEYS,
          )
      } catch {
        /* Invalid imported stops cannot create unbounded geometry. */
      }
    }
    const stops = all.filter((stop) => !stop.rel)
    const ids = stableStopIds(previous.stops, previous.ids, stops)
    previous = { stops, ids }
    return { stops, ids, relative: all.filter((stop) => stop.rel) }
  })
  const indents = $derived.by(() => {
    void serial
    void revision
    return target && !target.isDestroyed
      ? paragraphIndents(target)
      : { left: 0, right: 0, firstLine: 0 }
  })
  const body = $derived.by(() => {
    void serial
    void revision
    return target && !target.isDestroyed
      ? bodyBounds(target, dims)
      : { left: dims.marginLeft, right: dims.pageWidth - dims.marginRight, inCell: false }
  })
  const positions = $derived(indentMarkerPositions(indents, body))
  const ticks = $derived(rulerTicks(dims.pageWidth, body.left, measure.unit))
  const defaultStops = $derived.by(() => {
    const stops: number[] = []
    if (!paragraph.stops.some(isRenderableTabStop))
      for (let pos = dims.marginLeft + 720; pos < dims.pageWidth - dims.marginRight; pos += 720)
        stops.push(pos)
    return stops
  })
  const TAB_TYPES: TabStop['val'][] = ['left', 'center', 'right', 'decimal', 'bar']
  const TAB_GLYPHS: Record<string, string> = {
    left: 'L',
    center: '⊥',
    right: '⌐',
    decimal: '.',
    bar: '|',
  }
  const TAB_TYPE_KEYS: Record<TabStop['val'], StringKey> = {
    left: 'appTabLeft',
    center: 'appTabCenter',
    right: 'appTabRight',
    decimal: 'appTabDecimal',
    bar: 'appTabBar',
    clear: 'appTabClear',
  }
  const INDENT_KEYS: Record<IndentMarker, StringKey> = {
    firstLine: 'appRulerFirstLineIndent',
    hanging: 'appRulerHangingIndent',
    left: 'appRulerLeftIndent',
    right: 'appRulerRightIndent',
  }
  const INDENTS: IndentMarker[] = ['firstLine', 'hanging', 'left', 'right']
  const SIDES = ['left', 'right'] as const

  function canWrite(current: Editor | null): current is Editor {
    return (
      !!current &&
      !current.isDestroyed &&
      current.isEditable !== false &&
      editor?.isEditable !== false &&
      !editor?.isDestroyed
    )
  }
  function refresh() {
    cancelDrag?.()
    serial++
  }
  onMount(() => {
    const unsubscribe = subscribeSubEditorState(refresh)
    return () => {
      unsubscribe()
      cancelDrag?.()
      clearTimeout(clickTimer)
    }
  })
  $effect(() => {
    const current = target
    if (!current || current.isDestroyed) return
    current.on?.('transaction', refresh)
    current.on?.('selectionUpdate', refresh)
    current.on?.('update', refresh)
    current.on?.('destroy', refresh)
    return () => {
      cancelDrag?.()
      current.off?.('transaction', refresh)
      current.off?.('selectionUpdate', refresh)
      current.off?.('update', refresh)
      current.off?.('destroy', refresh)
    }
  })
  // Moving a keyed DOM node can clear browser focus. Preserve the actual
  // marker node so queued arrow keys keep editing the same stop after sorting.
  let focusedMarker: HTMLElement | null = null
  $effect.pre(() => {
    void paragraph
    const active = ruler?.ownerDocument.activeElement
    focusedMarker =
      active instanceof HTMLElement && active.matches('[data-ruler-stop]') && ruler.contains(active)
        ? active
        : null
  })
  $effect(() => {
    void paragraph
    if (
      focusedMarker?.isConnected &&
      ruler.ownerDocument.activeElement === ruler.ownerDocument.body
    )
      focusedMarker.focus({ preventScroll: true })
    focusedMarker = null
  })
  function withRelative(edited: TabStop[], original = paragraph) {
    const direct = directTabStops(original.stops, edited)
    return direct.length || original.relative.length ? [...direct, ...original.relative] : null
  }
  function stopLabel(stop: TabStop) {
    return (
      t('appTabStopTitle', { type: t(TAB_TYPE_KEYS[stop.val]), pos: measure.format(stop.pos) }) +
      (stop.leader ? t('appTabLeader', { leader: stop.leader }) : '')
    )
  }
  function rulerClick(event: MouseEvent) {
    if (suppressClick || !canWrite(target) || !(dims.pageWidth > 0)) return
    const rect = ruler.getBoundingClientRect()
    if (!(rect.width > 0)) return
    const abs = ((event.clientX - rect.left) * dims.pageWidth) / rect.width
    if (abs < dims.marginLeft || abs > dims.pageWidth - dims.marginRight) return
    const pos = snapTabTwips(abs)
    onTabStopsChange(
      withRelative(
        [
          ...paragraph.stops.filter((stop) => Math.abs(stop.pos - pos) > 60),
          { pos, val: nextTabType },
        ].sort((a, b) => a.pos - b.pos),
      ),
      target,
    )
  }

  /** Every gesture has a captured editor, selection and geometry. Native DOM
   * previews never write to the document, including during cancellation. */
  function startDrag(
    event: MouseEvent,
    preview: (event: MouseEvent, rect: DOMRect) => void,
    drop: (event: MouseEvent, rect: DOMRect, target: Editor) => void,
    restore: () => void,
  ) {
    event.stopPropagation()
    event.preventDefault()
    if (event.button !== 0 || !canWrite(target)) return
    const current = target
    const rect = ruler.getBoundingClientRect()
    if (!(rect.width > 0) || !(dims.pageWidth > 0)) return
    cancelDrag?.()
    const capturedDoc = current.state?.doc
    const selection = current.state?.selection
    const geometry = dims
    const valid = () =>
      canWrite(current) &&
      (getActiveSubEditor() ?? editor) === current &&
      current.state?.doc === capturedDoc &&
      current.state?.selection === selection &&
      dims.pageWidth === geometry.pageWidth &&
      dims.marginLeft === geometry.marginLeft &&
      dims.marginRight === geometry.marginRight
    const doc = ruler.ownerDocument
    const win = doc.defaultView!
    suppressClick = true
    const finish = () => {
      doc.removeEventListener('mousemove', move)
      doc.removeEventListener('mouseup', up)
      doc.removeEventListener('keydown', key, true)
      win.removeEventListener('blur', cancel)
      cancelDrag = undefined
      restore()
      clearTimeout(clickTimer)
      clickTimer = setTimeout(() => {
        suppressClick = false
      }, 0)
    }
    const cancel = () => finish()
    const move = (next: MouseEvent) => {
      if (valid()) preview(next, rect)
      else cancel()
    }
    const up = (next: MouseEvent) => {
      const allowed = valid()
      finish()
      if (allowed) drop(next, rect, current)
    }
    const key = (next: KeyboardEvent) => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      next.stopPropagation()
      cancel()
    }
    cancelDrag = cancel
    doc.addEventListener('mousemove', move)
    doc.addEventListener('mouseup', up)
    doc.addEventListener('keydown', key, true)
    win.addEventListener('blur', cancel)
  }
  function tabDown(event: MouseEvent, id: string) {
    const original = paragraph
    const index = original.ids.indexOf(id)
    const stop = original.stops[index]
    if (!stop) return
    const marker = event.currentTarget as HTMLElement
    const left = marker.style.left
    const startX = event.clientX
    const startY = event.clientY
    const position = (next: MouseEvent, rect: DOMRect) =>
      snapTabTwips(((next.clientX - rect.left) * dims.pageWidth) / rect.width)
    startDrag(
      event,
      (next, rect) => {
        marker.style.left = `${twipsToPx(position(next, rect))}px`
      },
      (next, rect, current) => {
        if (next.clientX === startX && next.clientY === startY) return
        const abs = ((next.clientX - rect.left) * dims.pageWidth) / rect.width
        const outside =
          abs < dims.marginLeft ||
          abs > dims.pageWidth - dims.marginRight ||
          next.clientY < rect.top - 12 ||
          next.clientY > rect.bottom + 12
        const edited = outside
          ? original.stops.filter((_, i) => i !== index)
          : original.stops
              .map((item, i) => (i === index ? { ...item, pos: position(next, rect) } : item))
              .sort((a, b) => a.pos - b.pos)
        onTabStopsChange(withRelative(edited, original), current)
      },
      () => {
        marker.style.left = left
      },
    )
  }
  function markerDown(
    event: MouseEvent,
    original: number,
    preview: (abs: number) => void,
    drop: (abs: number, target: Editor) => void,
    restore: () => void,
  ) {
    if (event.button !== 0 || !canWrite(target)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const startX = event.clientX
    const rect = ruler.getBoundingClientRect()
    if (!(rect.width > 0)) return
    const guide = ruler.ownerDocument.createElement('div')
    guide.className = 'ruler-drag-guide'
    guide.style.top = `${rect.bottom}px`
    guide.style.height = `${Math.max(0, ruler.ownerDocument.defaultView!.innerHeight - rect.bottom)}px`
    guide.style.left = `${rect.left + (original / dims.pageWidth) * rect.width}px`
    ruler.ownerDocument.body.appendChild(guide)
    const position = (next: MouseEvent, rect: DOMRect) =>
      next.clientX === startX
        ? original
        : snapIndentTwips(
            original + ((next.clientX - startX) * dims.pageWidth) / rect.width,
            !next.altKey,
          )
    startDrag(
      event,
      (next, rect) => {
        const abs = position(next, rect)
        preview(abs)
        guide.style.left = `${rect.left + (abs / dims.pageWidth) * rect.width}px`
      },
      (next, rect, current) => {
        const abs = position(next, rect)
        if (abs !== original) drop(abs, current)
      },
      () => {
        guide.remove()
        restore()
      },
    )
  }
  function indentDown(event: MouseEvent, marker: IndentMarker) {
    if (!onIndentsChange) return
    const original = indents
    const originalPositions = positions
    const bounds = body
    const place = (next: Record<IndentMarker, number>) => {
      for (const key of INDENTS) {
        const element = ruler.querySelector<HTMLElement>(`.ruler-ind-${key}`)
        if (element) element.style.left = `${twipsToPx(next[key])}px`
      }
    }
    markerDown(
      event,
      originalPositions[marker],
      (abs) =>
        place(
          indentMarkerPositions(
            applyIndentDrag(marker, original, abs, bounds, dims.pageWidth).indents,
            bounds,
          ),
        ),
      (abs, current) =>
        onIndentsChange?.(
          applyIndentDrag(marker, original, abs, bounds, dims.pageWidth).attrs,
          current,
        ),
      () => place(originalPositions),
    )
  }
  function marginDown(event: MouseEvent, side: 'left' | 'right') {
    if (!onMarginsChange) return
    const original = side === 'left' ? dims.marginLeft : dims.marginRight
    const zone = ruler.querySelector<HTMLElement>(`.ruler-zone[data-side="${side}"]`)!
    const left = zone.style.left
    const zoneWidth = zone.style.width
    markerDown(
      event,
      side === 'left' ? original : dims.pageWidth - original,
      (abs) => {
        const margin = clampMarginDrag(side, abs, dims)
        zone.style.width = `${twipsToPx(margin)}px`
        if (side === 'right') zone.style.left = `${width - twipsToPx(margin)}px`
      },
      (abs) => {
        const margin = clampMarginDrag(side, abs, dims)
        if (margin !== original)
          onMarginsChange?.({
            left: side === 'left' ? margin : dims.marginLeft,
            right: side === 'right' ? margin : dims.marginRight,
          })
      },
      () => {
        zone.style.left = left
        zone.style.width = zoneWidth
      },
    )
  }
  function tabKey(event: KeyboardEvent, id: string) {
    if (!canWrite(target)) return
    const index = paragraph.ids.indexOf(id)
    const stop = paragraph.stops[index]
    if (!stop) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 720 : 60)
      const pos = Math.min(Math.max(snapTabTwips(stop.pos + delta), 0), dims.pageWidth)
      onTabStopsChange(
        withRelative(
          paragraph.stops
            .map((item, i) => (i === index ? { ...item, pos } : item))
            .sort((a, b) => a.pos - b.pos),
        ),
        target,
      )
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onTabStopsChange(withRelative(paragraph.stops.filter((_, i) => i !== index)), target)
    }
  }
  function markerKey(event: KeyboardEvent, marker: IndentMarker | 'marginLeft' | 'marginRight') {
    if (!canWrite(target) || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    const delta = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 720 : INDENT_SNAP_TWIPS)
    if (marker === 'marginLeft' || marker === 'marginRight') {
      const side = marker === 'marginLeft' ? 'left' : 'right'
      const original = side === 'left' ? dims.marginLeft : dims.marginRight
      const abs = side === 'left' ? original : dims.pageWidth - original
      const margin = clampMarginDrag(side, snapIndentTwips(abs + delta), dims)
      if (margin !== original)
        onMarginsChange?.({
          left: side === 'left' ? margin : dims.marginLeft,
          right: side === 'right' ? margin : dims.marginRight,
        })
    } else
      onIndentsChange?.(
        applyIndentDrag(
          marker,
          indents,
          snapIndentTwips(positions[marker] + delta),
          body,
          dims.pageWidth,
        ).attrs,
        target,
      )
  }
  const stopClick = (event: MouseEvent) => event.stopPropagation()
  const clampPx = (twips: number) => Math.min(Math.max(twipsToPx(twips), 0), width)
</script>

<!-- The ruler body adds a stop with the pointer; each marker has its own keyboard controls. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div
  class="ruler"
  role="group"
  aria-label={t('appRulerLabel')}
  style:width={`${width}px`}
  bind:this={ruler}
  onmousedown={(event) => event.preventDefault()}
  onclick={rulerClick}
>
  <button
    class="ruler-tab-type"
    data-tip={t('appTabTypeTip', { type: t(TAB_TYPE_KEYS[nextTabType]) })}
    aria-label={t('appTabTypeTip', { type: t(TAB_TYPE_KEYS[nextTabType]) })}
    onmousedown={(event) => event.preventDefault()}
    onclick={(event) => {
      event.stopPropagation()
      nextTabType = TAB_TYPES[(TAB_TYPES.indexOf(nextTabType) + 1) % TAB_TYPES.length]
    }}>{TAB_GLYPHS[nextTabType]}</button
  >
  <div
    class="ruler-zone"
    data-side="left"
    style:left="0px"
    style:width={`${twipsToPx(dims.marginLeft)}px`}
  ></div>
  <div
    class="ruler-zone"
    data-side="right"
    style:left={`${width - twipsToPx(dims.marginRight)}px`}
    style:width={`${twipsToPx(dims.marginRight)}px`}
  ></div>
  {#each ticks as tick (tick.pos)}
    {#if tick.kind === 'num'}
      <span class="ruler-num" style:left={`${twipsToPx(tick.pos)}px`}>{tick.label}</span>
    {:else}
      <span
        class={tick.kind === 'mid' ? 'ruler-tick ruler-tick-mid' : 'ruler-tick'}
        style:left={`${twipsToPx(tick.pos)}px`}
      ></span>
    {/if}
  {/each}
  {#each defaultStops as pos (pos)}
    <span class="ruler-tab-default" style:left={`${twipsToPx(pos)}px`}></span>
  {/each}
  {#each paragraph.stops as stop, index (paragraph.ids[index])}
    {#if isRenderableTabStop(stop)}
      <span
        data-ruler-stop={index}
        class={`ruler-tab ruler-tab-${stop.val}`}
        style:left={`${clampPx(stop.pos)}px`}
        data-tip={stopLabel(stop)}
        role="slider"
        tabindex={0}
        aria-disabled={!writable}
        aria-label={stopLabel(stop)}
        aria-valuemin={0}
        aria-valuemax={dims.pageWidth}
        aria-valuenow={stop.pos}
        onmousedown={(event) => tabDown(event, paragraph.ids[index])}
        onkeydown={(event) => tabKey(event, paragraph.ids[index])}
        onclick={stopClick}>{TAB_GLYPHS[stop.val]}</span
      >
    {/if}
  {/each}
  {#if onMarginsChange && !body.inCell}
    {#each SIDES as side}
      <span
        class="ruler-margin-handle"
        data-side={side}
        style:left={`${twipsToPx(side === 'left' ? dims.marginLeft : dims.pageWidth - dims.marginRight)}px`}
        role="slider"
        tabindex={0}
        aria-disabled={!writable}
        aria-label={t(side === 'left' ? 'appRulerLeftMargin' : 'appRulerRightMargin')}
        aria-valuemin={0}
        aria-valuemax={dims.pageWidth}
        aria-valuenow={side === 'left' ? dims.marginLeft : dims.marginRight}
        onmousedown={(event) => marginDown(event, side)}
        onkeydown={(event) => markerKey(event, side === 'left' ? 'marginLeft' : 'marginRight')}
        onclick={stopClick}
      ></span>
    {/each}
  {/if}
  {#if onIndentsChange}
    {#each INDENTS as marker (marker)}
      <span
        class={`ruler-ind ruler-ind-${marker}`}
        style:left={`${clampPx(positions[marker])}px`}
        data-tip={t(INDENT_KEYS[marker])}
        role="slider"
        tabindex={0}
        aria-disabled={!writable}
        aria-label={t(INDENT_KEYS[marker])}
        aria-valuemin={0}
        aria-valuemax={dims.pageWidth}
        aria-valuenow={Math.round(positions[marker])}
        onmousedown={(event) => indentDown(event, marker)}
        onkeydown={(event) => markerKey(event, marker)}
        onclick={stopClick}
      ></span>
    {/each}
  {/if}
</div>
