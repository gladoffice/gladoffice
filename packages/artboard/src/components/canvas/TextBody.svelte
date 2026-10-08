<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { TextElement } from '../../types'
  import { ensureFont } from '../../fonts/loader'
  import { getRenderBridge, hasRenderBridge, LIST_INDENT, textCss } from './bridge'

  let { el }: { el: TextElement } = $props()

  const bridge = hasRenderBridge() ? getRenderBridge() : undefined
  const editing = $derived(bridge?.editingTextId === el.id)
  const list = $derived(el.listStyle && el.listStyle !== 'none' ? el.listStyle : null)
  /** list rows: blank lines separate items without consuming a number */
  const rows = $derived.by(() => {
    let n = 0
    return el.text.split('\n').map((line) => {
      const blank = !line.trim()
      if (!blank) n++
      return { line, marker: blank ? '' : list === 'bullet' ? '•' : `${n}.` }
    })
  })

  let node = $state<HTMLElement>()

  $effect(() => void ensureFont(el.fontFamily))

  // live canvas: keep the model height in sync with the rendered content (auto-height boxes).
  // Content changes resize the node (observed); moving the box must not re-measure it.
  const height = $derived(el.height)
  const autoHeight = $derived(el.autoHeight !== false)
  $effect(() => {
    if (!bridge || editing || !node || !autoHeight) return
    const [box, id, h0] = [node, untrack(() => el.id), height]
    const sync = () => {
      const h = box.getBoundingClientRect().height / zoomCompensation(box)
      if (Math.abs(h - h0) > 0.5) bridge.onTextHeight(id, h)
    }
    sync()
    // re-measure when the webfont arrives
    document.fonts?.ready.then(sync).catch(() => undefined)
    const ro = new ResizeObserver(sync)
    ro.observe(box)
    return () => ro.disconnect()
  })

  /** measured rect is in screen px; divide out the page zoom (CSS transform scale) */
  function zoomCompensation(n: HTMLElement): number {
    const page = n.closest<HTMLElement>('[data-oab-page]')
    if (!page) return 1
    return page.getBoundingClientRect().width / page.offsetWidth || 1
  }

  /** enter like Canva: the text set once (the DOM owns it while editing), all selected */
  function startEditing(n: HTMLElement) {
    n.innerText = untrack(() => el.text)
    requestAnimationFrame(() => {
      n.focus()
      const range = document.createRange()
      range.selectNodeContents(n)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    })
  }
</script>

{#if editing}
  <div
    {@attach startEditing}
    contenteditable="true"
    role="textbox"
    tabindex="0"
    spellcheck="false"
    style={textCss(el)}
    style:outline="none"
    style:cursor="text"
    style:min-height="1em"
    style:padding-left={list ? LIST_INDENT : undefined}
    oninput={(e) => bridge?.onTextInput(el.id, e.currentTarget.innerText)}
    onpointerdown={(e) => e.stopPropagation()}
    onkeydown={(e) => {
      // keep canvas shortcuts (delete, ctrl+d…) out of the edit session —
      // except Escape, which must reach the editor to end the session
      if (e.key !== 'Escape') e.stopPropagation()
    }}
  ></div>
{:else if list}
  <div bind:this={node} style={textCss(el)}>
    {#each rows as row, i (i)}<div style:display="flex">
        <span style:width={LIST_INDENT} style:flex-shrink="0" style:text-align="left"
          >{row.marker}</span
        ><span style:flex="1" style:min-width="0">{row.line || ' '}</span>
      </div>{/each}
  </div>
{:else}
  <div bind:this={node} style={textCss(el)}>{el.text || ' '}</div>
{/if}
