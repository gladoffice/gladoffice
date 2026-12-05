<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The text editing box (docs/spec/svg-editor.md, Text: the editing box draws the text where
     the drawing shows it). Over a drawn text the canvas itself draws what is typed (scene.ts,
     TEXT_DRAFT), so the box is clear and gives only the caret, the selection and its frame; a
     new text (the Text tool) shows its own. Either way the box lays out the text as the drawing
     does: one line exactly as tall as its line height, as wide as its text (the hidden copy)
     plus the caret's room (CARET_ROOM in hooks/text-edit-box.ts), its frame an outline; font,
     size, spacing and place come from the drawn text. -->
<script lang="ts">
  import type { CanvasInteraction } from '../../hooks/CanvasInteraction.svelte'
  import type { TextDraft } from '../../hooks/canvas-interaction-helpers'
  import { textEditStyle, type TextEditView } from '../../hooks/text-edit-box'

  let {
    draft,
    view,
    label,
    interaction,
  }: {
    draft: TextDraft
    view: TextEditView
    label: string
    interaction: CanvasInteraction
  } = $props()

  const box = $derived(textEditStyle(draft.box, view))
  const font = $derived(
    Object.entries(draft.box.font)
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}: ${value}`)
      .join('; '),
  )
</script>

<div
  class={['canvas-text-box', draft.nodeId && 'is-over-drawing']}
  style={font}
  style:left="calc(50% + {box.left}px)"
  style:top="calc(50% + {box.top}px)"
  style:transform={box.transform}
  style:font-size="{box.fontSize}px"
  style:line-height="{box.lineHeight}px"
  style:--text-line="{box.lineHeight}px"
  style:height="{box.lineHeight}px"
  style:letter-spacing="{box.letterSpacing}px"
  style:word-spacing="{box.wordSpacing}px"
>
  <span class="canvas-text-size" aria-hidden="true">{draft.value}</span>
  <input
    class="canvas-text-editor"
    aria-label={label}
    value={draft.value}
    size="1"
    onfocus={(event) => event.currentTarget.select()}
    onpointerdown={(event) => event.stopPropagation()}
    oninput={(event) => interaction.setTextValue(event.currentTarget.value)}
    onkeydown={(event) => {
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
    text-align: left;
    transform-origin: 0 0;
  }

  /* only the copy keeps its spaces: the markup's own between it and the input would widen the box */
  .canvas-text-size {
    visibility: hidden;
    white-space: pre;
  }

  /* The input clips and scrolls its text, so it reaches past the box: an em to the right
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
    text-align: left;
  }

  /* over a drawn text: the drawing shows the letters, the box the caret and the selection */
  .is-over-drawing {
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
