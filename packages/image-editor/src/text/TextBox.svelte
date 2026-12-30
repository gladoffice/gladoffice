<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Text tool's box (docs/spec/image-editor.md, Tools › Text): a contenteditable element
     whose spans show the runs. The runs (editing.svelte.ts) are authoritative: an input is
     read back as plain text and compared with the old text, then the spans are drawn again
     and the selection put back by its offsets; a word an input method still composes is
     taken before anything is drawn again. Loaded when a box first opens. -->
<script lang="ts">
  import '../late/words'
  import { untrack } from 'svelte'
  import type { EditorState } from '../editor/state.svelte'
  import { commitText, dropText } from '../editor/text.svelte'
  import { TextEditing } from './editing.svelte'
  import { cssFont, frameMin, LINE } from './layout'
  import { diffAt, type RunStyle } from './runs'
  import { isComposing } from '@gladoffice/ui/composing'
  import { letterKey } from '@gladoffice/ui/letter-key'

  let { ed }: { ed: EditorState } = $props()

  /** the zero-width character that keeps the caret's height in an empty box or on an empty last line; never part of the text */
  const ZW = '​'
  const editing = untrack(() => new TextEditing(ed, ed.text!.runs, ed.text!.base))
  let el = $state<HTMLDivElement>()
  let composing = false

  type Which = 'e' | 's' | 'se'
  /** a paragraph frame's handles in screen px: its width edge's middle, its bottom's, their corner (none on a transformed text) */
  const handles = $derived.by(() => {
    const t = ed.text
    if (!t?.frame || t.transform) return []
    const { zoom, x, y } = ed.view
    const [w, h] = [t.frame.width * zoom, t.frame.height * zoom]
    // a vertical frame grows to the left of its place (its columns run from the right), so
    // its width handles are on its left edge
    const vertical = ed.textBox.extra.vertical === true
    const [left, top] = [x + t.x * zoom - (vertical ? w : 0), y + t.y * zoom]
    const side = vertical ? left : left + w
    return [
      {
        which: 'e' as const,
        left: side,
        top: top + h / 2,
        cursor: 'ew-resize',
        label: widthLabel,
      },
      {
        which: 's' as const,
        left: left + w / 2,
        top: top + h,
        cursor: 'ns-resize',
        label: heightLabel,
      },
      {
        which: 'se' as const,
        left: side,
        top: top + h,
        cursor: vertical ? 'nesw-resize' : 'nwse-resize',
        label: `${widthLabel}, ${heightLabel}`,
      },
    ]
  })
  const size = $derived([ed.text?.frame?.width ?? 0, ed.text?.frame?.height ?? 0].map(Math.round))
  let resizing: { which: Which; x: number; y: number; width: number; height: number } | null = null
  function grabHandle(e: PointerEvent, which: Which) {
    const frame = ed.text?.frame
    if (!frame) return
    // the box keeps the focus, so the drag does not commit the text
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    resizing = { which, x: e.clientX, y: e.clientY, ...frame }
  }
  /** which way the width handle widens the frame: right, or left for vertical text */
  const grows = () => (ed.textBox.extra.vertical === true ? -1 : 1)
  const widthLabel = $derived(ed.t('width'))
  const heightLabel = $derived(ed.t('height'))
  /** the arrow keys on a focused handle: 1 px a press, 10 with Shift, each edge its own way */
  function keyHandle(e: KeyboardEvent, which: Which) {
    if (e.key === 'Escape') return keydown(e)
    const t = ed.text
    const step = e.shiftKey ? 10 : 1
    const dx =
      grows() *
      (which === 's' ? 0 : e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0)
    const dy = which === 'e' ? 0 : e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
    if (!t?.frame || (!dx && !dy)) return
    e.preventDefault()
    const least = frameMin(editing.endStyle().size, grows() < 0)
    t.frame = {
      width: Math.max(least.width, t.frame.width + dx),
      height: Math.max(least.height, t.frame.height + dy),
    }
  }
  function moveHandle(e: PointerEvent) {
    const t = ed.text
    if (!resizing || !t?.frame) return
    const { zoom } = ed.view
    const least = frameMin(editing.endStyle().size, grows() < 0)
    t.frame = {
      width:
        resizing.which === 's'
          ? resizing.width
          : Math.max(least.width, resizing.width + (grows() * (e.clientX - resizing.x)) / zoom),
      height:
        resizing.which === 'e'
          ? resizing.height
          : Math.max(least.height, resizing.height + (e.clientY - resizing.y) / zoom),
    }
  }

  /** the box's place and the minimum size of an empty box */
  const style = $derived.by(() => {
    const t = ed.text
    if (!t) return ''
    const { zoom, x, y } = ed.view
    void [editing.runs, editing.typing]
    const size = editing.endStyle().size * zoom
    const min = t.frame
      ? `width:${t.frame.width * zoom}px;height:${t.frame.height * zoom}px;white-space:pre-wrap;overflow-wrap:anywhere`
      : ed.textBox.css.includes('vertical')
        ? `min-height:${4 * size}px`
        : `min-width:${4 * size}px`
    const m = t.transform
    if (!m) return `left:${x + t.x * zoom}px;top:${y + t.y * zoom}px;${min};${ed.textBox.css}`
    // a transformed text (Text stays editable): the box at its place through the transform,
    // turned, scaled or flipped about that corner, before the box's own transform (vertical text's)
    const [px, py] = [m[0] * t.x + m[2] * t.y + m[4], m[1] * t.x + m[3] * t.y + m[5]]
    const own = /transform:\s*([^;]+)/.exec(ed.textBox.css)?.[1] ?? ''
    return `left:${x + px * zoom}px;top:${y + py * zoom}px;${min};${ed.textBox.css};transform-origin:0 0;transform:matrix(${m.slice(0, 4).join(',')},0,0) ${own}`
  })

  const spanStyle = (s: RunStyle, zoom: number) =>
    `font:${cssFont({ ...s, size: s.size * zoom })};line-height:${LINE};color:${s.color};text-decoration:${s.underline ? 'underline' : 'none'};text-decoration-skip-ink:none`

  /** the spans of the runs and the zero-width end, drawn again; the selection put back when the box has the focus */
  function draw() {
    const box = el
    if (!box) return
    // drawn over, the word would be gone; taking it draws
    if (composing) return editing.takeComposed()
    const zoom = ed.view.zoom
    const spans = editing.runs.map((run) => {
      const span = document.createElement('span')
      span.style.cssText = spanStyle(run.style, zoom)
      span.textContent = run.text
      return span
    })
    const end = document.createElement('span')
    end.style.cssText = spanStyle(editing.endStyle(), zoom)
    end.textContent = ZW
    end.dataset.peTextEnd = ''
    box.replaceChildren(...spans, end)
    if (document.activeElement === box) place()
  }
  editing.redraw = draw

  /** the text node and offset of a plain-text offset (at a run's end: that run; past a final line break: the end) */
  function pointAt(offset: number): [Node, number] {
    const box = el!
    const nodes = [...box.children]
    const end = nodes.pop()!.firstChild!
    const value = editing.value
    if (offset >= value.length && (value.endsWith('\n') || !value)) return [end, 0]
    let pos = 0
    for (const span of nodes) {
      const text = span.firstChild as Text
      if (offset <= pos + text.data.length) return [text, offset - pos]
      pos += text.data.length
    }
    return [end, 0]
  }
  /** the model's selection on the box's text */
  function place() {
    const sel = getSelection()
    if (!sel || !el) return
    const [anchor, focus] = editing.backward
      ? [editing.to, editing.from]
      : [editing.from, editing.to]
    const [an, ao] = pointAt(anchor)
    const [fn, fo] = pointAt(focus)
    sel.setBaseAndExtent(an, ao, fn, fo)
  }
  /** the plain-text offset of a DOM position in the box */
  function offsetOf(node: Node, offset: number): number {
    const range = document.createRange()
    range.setStart(el!, 0)
    range.setEnd(node, offset)
    return range.toString().replaceAll(ZW, '').length
  }
  /** the box's selection as [anchor, focus] offsets, or null when it is not in the box */
  function readSelection(): [number, number] | null {
    const sel = getSelection()
    const box = el
    if (!sel?.rangeCount || !box || !sel.anchorNode || !sel.focusNode) return null
    if (!box.contains(sel.anchorNode) || !box.contains(sel.focusNode)) return null
    return [offsetOf(sel.anchorNode, sel.anchorOffset), offsetOf(sel.focusNode, sel.focusOffset)]
  }

  /** an input: the box's text read back and compared with the runs' */
  function input() {
    if (composing || !el) return
    const now = (el.textContent ?? '').replaceAll(ZW, '')
    const caret = readSelection()?.[1] ?? null
    const change = diffAt(editing.value, now, caret)
    if (change.from === change.to && !change.text) return draw()
    editing.replace(change.from, change.to, change.text)
  }
  editing.takeComposed = () => {
    if (!composing) return
    composing = false
    input()
  }
  /** what the model does itself: line breaks, the box's own undo, the style keys; drops do nothing */
  function beforeInput(e: InputEvent) {
    const type = e.inputType
    if (type === 'insertParagraph' || type === 'insertLineBreak') {
      e.preventDefault()
      editing.insert('\n')
    } else if (type === 'historyUndo' || type === 'historyRedo') {
      e.preventDefault()
      step(type === 'historyRedo')
    } else if (type.startsWith('format')) {
      e.preventDefault()
      const field = (
        { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline' } as const
      )[type as 'formatBold']
      if (field) toggle(field)
    } else if (type === 'insertFromDrop' || type === 'deleteByDrag') e.preventDefault()
  }
  function step(redo: boolean) {
    const pending = editing.pending()
    if (redo) {
      if (pending.canRedo) pending.redo()
    } else pending.undo()
  }
  /** Ctrl/⌘+B, I, U: as the options bar's toggles */
  function toggle(field: 'bold' | 'italic' | 'underline') {
    const on = editing.shown[field] === true
    if (editing.apply({ [field]: !on })) ed[field] = !on
  }
  function keydown(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey
    const key = letterKey(e)
    // a text on a path is one line: Enter commits it (Tools › Text: type on a path)
    if (e.key === 'Enter' && !isComposing(e) && (mod || (ed.text?.path && !composing))) {
      e.preventDefault()
      void commitText(ed)
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      if (!isComposing(e)) dropText(ed)
    } else if (mod && !e.altKey && (key === 'z' || (key === 'y' && e.ctrlKey && !e.metaKey))) {
      e.preventDefault()
      step(key === 'y' || e.shiftKey)
    } else if (mod && !e.altKey && !e.shiftKey && (key === 'b' || key === 'i' || key === 'u')) {
      e.preventDefault()
      toggle(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline')
    }
  }
  /** a paste inserts plain text only */
  function paste(e: ClipboardEvent) {
    e.preventDefault()
    const plain = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
    // one line on a path
    const text = ed.text?.path ? plain.replace(/\n/g, ' ') : plain
    if (text) editing.insert(text)
  }

  $effect(() => {
    ed.textEdit = editing
    ed.textArea = el
    const moved = () => {
      if (composing || document.activeElement !== el) return
      const sel = readSelection()
      if (sel) editing.select(sel[0], sel[1])
    }
    document.addEventListener('selectionchange', moved)
    return () => {
      document.removeEventListener('selectionchange', moved)
      if (ed.textEdit === editing) ed.textEdit = null
      if (ed.textArea === el) ed.textArea = undefined
    }
  })
  // the spans follow the zoom; the box takes the focus once it is drawn
  $effect(() => {
    void ed.view.zoom
    untrack(draw)
  })
  $effect(() => {
    requestAnimationFrame(() => {
      el?.focus({ preventScroll: true })
      untrack(place)
    })
  })
</script>

<div
  bind:this={el}
  class="pe-text"
  {style}
  contenteditable="true"
  role="textbox"
  aria-multiline="true"
  tabindex="0"
  spellcheck="false"
  data-pe-text
  data-pe-text-frame={ed.text?.frame ? '' : undefined}
  oninput={input}
  onbeforeinput={beforeInput}
  onkeydown={keydown}
  onpaste={paste}
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => e.preventDefault()}
  oncompositionstart={() => (composing = true)}
  oncompositionend={editing.takeComposed}
  onblur={(e) => void import('../editor/text-box').then((box) => box.textBlur(ed, e))}
></div>
{#each handles as h (h.which)}
  <!-- a paragraph frame's edge or corner: dragged, it resizes the frame (Tools › Text: Paragraph text) -->
  <div
    class="pe-text-handle"
    role="slider"
    tabindex="0"
    aria-label={h.label}
    aria-orientation={h.which === 's' ? 'vertical' : 'horizontal'}
    aria-valuenow={h.which === 's' ? size[1] : size[0]}
    aria-valuetext={`${h.which === 'e' ? size[0] : h.which === 's' ? size[1] : size.join(' × ')} px`}
    data-pe-text-handle={h.which}
    style="left:{h.left}px;top:{h.top}px;cursor:{h.cursor}"
    onkeydown={(e) => keyHandle(e, h.which)}
    onblur={(e) => void import('../editor/text-box').then((box) => box.optionsFocusOut(ed, e))}
    onpointerdown={(e) => grabHandle(e, h.which)}
    onpointermove={moveHandle}
    onpointerup={() => (resizing = null)}
    onpointercancel={() => (resizing = null)}
  ></div>
{/each}

<style>
  .pe-text {
    position: absolute;
    margin: 0;
    padding: 0;
    /* the frame is an outline, so the text starts where the drawn text will (Tools › Text) */
    border: 0;
    outline: 1px dashed var(--border-strong);
    background: transparent;
    /* each span carries its font and line height: no strut taller than the text (the drawing's layout) */
    font-size: 0;
    line-height: 1.25;
    white-space: pre;
    cursor: text;
  }
  .pe-text-handle {
    position: absolute;
    width: 8px;
    height: 8px;
    margin: -4px 0 0 -4px;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    touch-action: none;
  }
</style>
