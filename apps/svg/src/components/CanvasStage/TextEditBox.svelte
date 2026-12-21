<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The text editing box (docs/spec/svg-editor.md, Text: the editing box draws the text where
     the drawing shows it). Over a drawn text the canvas itself draws what is typed (scene.ts,
     TEXT_DRAFT), so the box is clear and gives only the caret, the selection and its frame; it
     spans the drawn run, measured again whenever the drawing changes, and follows the layer's
     matrix (moved, animated) live. A new text (the Text tool) shows its own letters, as wide as
     its text (the hidden copy) plus the caret's room. Its frame is an outline; font, size,
     spacing, direction and place come from the drawn text. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { CanvasInteraction } from '../../hooks/CanvasInteraction.svelte'
  import type { TextDraft } from '../../hooks/canvas-interaction-helpers'
  import { measureTextEditBox, textEditStyle, type TextEditView } from '../../hooks/text-edit-box'
  import type { Matrix } from '../../model/geometry'
  import type { TextNode } from '../../model/types'

  let {
    draft,
    matrix,
    node,
    svg,
    view,
    label,
    interaction,
  }: {
    draft: TextDraft
    /** the layer's matrix as drawn now (the draft's own for a new text) */
    matrix: Matrix
    /** the edited layer as drawn now; absent for a new text */
    node: TextNode | undefined
    svg: SVGSVGElement | undefined
    view: TextEditView
    label: string
    interaction: CanvasInteraction
  } = $props()

  let measured = $state.raw(untrack(() => draft.box))
  // the drawing changed (typed, restyled, moved): measure its run again, after it is drawn
  $effect(() => {
    void draft.value
    const shown = node
    const id = draft.nodeId
    const element = Array.from(svg?.querySelectorAll<SVGElement>('[data-node-id]') ?? [])
      .find((layer) => layer.dataset.nodeId === id)
      ?.querySelector<SVGTextElement>(':scope > text')
    if (!shown || !element) return
    untrack(() => {
      measured = measureTextEditBox(element, shown, matrix, measured)
    })
  })
  const box = $derived(textEditStyle({ ...measured, matrix }, view))

  // a text with a set length (`textLength`) is drawn stretched or squeezed to it: the box's
  // letters, laid out at their own width (the hidden copy's), are scaled to the run. That width
  // is the fractional one: offsetWidth rounds it to a whole pixel (WebKit up), and a stretch of
  // five times moved the last letter by as many pixels.
  let sizer = $state<HTMLSpanElement>()
  let fit = $state(1)
  $effect(() => {
    void draft.value
    const natural = sizer ? parseFloat(getComputedStyle(sizer).width) : 0
    fit = measured.drawn?.setLength && box.width && natural > 0 ? box.width / natural : 1
  })

  /** each font property set on its own (a family's text never becomes other declarations) */
  function setFont(element: HTMLElement) {
    const font = measured.font
    for (const [name, value] of Object.entries(font))
      if (value) element.style.setProperty(name, value)
    return () => {
      for (const name of Object.keys(font)) element.style.removeProperty(name)
    }
  }

  /** an input method's Enter or Escape picks or drops a candidate, not the edit */
  const composing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229
</script>

<div
  class={[
    'canvas-text-box',
    draft.nodeId && 'is-over-drawing',
    measured.direction === 'rtl' && 'is-rtl',
  ]}
  style:left="calc(50% + {box.left}px)"
  style:top="calc(50% + {box.top}px)"
  style:width={box.width === undefined ? undefined : `${box.width}px`}
  style:transform={box.transform}
  style:direction={measured.direction}
  style:font-size="{box.fontSize}px"
  style:line-height="{box.lineHeight}px"
  style:--text-line="{box.lineHeight}px"
  style:height="{box.lineHeight}px"
  style:letter-spacing="{box.letterSpacing}px"
  style:word-spacing="{box.wordSpacing}px"
  {@attach setFont}
>
  <span
    bind:this={sizer}
    class="canvas-text-size"
    aria-hidden="true"
    style:white-space={measured.keepsSpaces ? 'pre' : 'nowrap'}>{draft.value}</span
  >
  <input
    class="canvas-text-editor"
    style:transform={fit === 1 ? undefined : `scaleX(${fit})`}
    aria-label={label}
    value={draft.value}
    size="1"
    onfocus={(event) => event.currentTarget.select()}
    onpointerdown={(event) => event.stopPropagation()}
    oninput={(event) => interaction.setTextValue(event.currentTarget.value)}
    onkeydown={(event) => {
      if (composing(event)) return
      if (event.key === 'Enter') {
        event.preventDefault()
        event.currentTarget.blur()
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.currentTarget.dataset.cancelled = 'true'
        interaction.cancelText()
      }
    }}
    onblur={(event) => {
      if (event.currentTarget.dataset.cancelled !== 'true')
        interaction.commitText(event.currentTarget.value)
    }}
    {@attach (input) => input.focus()}
  />
</div>

<style>
  .canvas-text-box {
    position: absolute;
    z-index: 3;
    box-sizing: content-box;
    width: max-content;
    margin: 0;
    padding: 0 2px 0 0;
    border: 0;
    border-radius: 2px;
    outline: 1px solid var(--svg-accent);
    color: var(--svg-text-edit-ink);
    background: var(--svg-text-edit-bg);
    text-align: start;
    transform-origin: 0 0;
  }

  /* only the copy's own white space counts: the markup's between it and the input would widen
     the box; it collapses spaces as the drawing does unless the text keeps them. An inline
     block, so its computed width is its laid-out width (an inline box's is `auto`). */
  .canvas-text-size {
    display: inline-block;
    visibility: hidden;
  }

  /* The input clips and scrolls its text, so it reaches past the box: an em past its end
     (overhangs, the caret, a part-pixel of width), a quarter em above and below with its
     line as much taller (descenders and accents past the font's cell), its text still
     centred on the box's own line, so the baseline stays put. */
  .canvas-text-editor {
    position: absolute;
    inset: -0.25em -1em -0.25em 0;
    box-sizing: border-box;
    width: auto;
    min-width: 0;
    height: auto;
    margin: 0;
    padding: 0;
    border: 0;
    outline: none;
    color: inherit;
    background: transparent;
    font: inherit;
    line-height: calc(var(--text-line) + 0.5em);
    font-feature-settings: inherit;
    font-variation-settings: inherit;
    letter-spacing: inherit;
    word-spacing: inherit;
    direction: inherit;
    text-align: start;
    transform-origin: 0 0;
  }

  .is-rtl .canvas-text-editor {
    inset: -0.25em 0 -0.25em -1em;
    transform-origin: 100% 0;
  }

  /* over a drawn text: the drawing shows the letters, the box the caret and the selection;
     the box spans the drawn run exactly */
  .is-over-drawing {
    padding: 0;
    background: transparent;
  }

  .is-over-drawing .canvas-text-editor {
    color: transparent;
    caret-color: var(--svg-text-edit-ink);
  }

  .is-over-drawing .canvas-text-editor::selection {
    color: transparent;
    background: color-mix(in srgb, var(--svg-accent) 30%, transparent);
  }
</style>
