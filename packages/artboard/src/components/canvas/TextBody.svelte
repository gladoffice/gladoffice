<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { fontStack } from '@gladoffice/fonts/fallback'
  import type { TextAlign, TextElement } from '../../types'
  import { ensureFont, textFallbacks } from '../../fonts/loader'
  import { laidParagraphs, runLinkAttrs, textFamilies, textParagraphs } from '../../text/runs'
  import { axesCss } from '../../text/axes'
  import {
    readEditorDom,
    runCss,
    runData,
    selectionOffsets,
    selectOffsets,
    spaceEditorDom,
    writeEditorDom,
    paragraphCss,
    paragraphData,
  } from '../../text/dom'
  import { keepsWords } from '../../text/korean'
  import { linesOf, turnTyped } from '../../text/typed-direction'
  import { getRenderBridge, glowLayers, hasRenderBridge, textCss, type TextToggle } from './bridge'
  import { isList, LIST_INDENT, listMarker, markerCss, paragraphMarkers } from '../../text/list'
  import { fitted, nextShrinkStep } from '../../text/autofit'
  import { cased, glyphRuns, warpGlyphs, warpLength, warpPath } from '../../text/warp'
  import { effectsOf } from '../../animation/effects'
  import { SHEEN_COPY, textMark } from '../../animation/parts'
  import { navRunCss } from '../../text/nav-state'
  import { nextFrame } from './frameBatch'
  import { boxHeight } from './boxHeight'
  import { diagramNode } from '../../smartart/find'
  import { isComposing } from '@gladoffice/ui/composing'
  import { letterKey } from '@gladoffice/ui/letter-key'

  /**
   * `sheen`: this is the sheen's copy of the text (MotionParts, docs/spec/motion.md, 9.20),
   * each run carrying this CSS: inert, its glyphs transparent, without links, paragraph
   * indices, shadows, strokes or marks, and never editing or measuring for the editor
   */
  let { el, sheen }: { el: TextElement; sheen?: string } = $props()

  const bridge = hasRenderBridge() ? getRenderBridge() : undefined
  const editing = $derived(!sheen && bridge?.editingTextId === el.id)
  /** the box as it draws: a shrinking box at its scale (the editor shows nominal sizes) */
  const view = $derived(editing ? el : fitted(el))
  const list = $derived(isList(el))
  /** WordArt warp: the text along its path (docs/spec/editors.md, WordArt) */
  const warp = $derived(!editing && el.warp ? warpPath(view) : null)
  /** an envelope warp: each glyph stretched between the preset's lines */
  const glyphs = $derived(!editing && el.warp && !warp ? warpGlyphs(view) : null)
  const uid = $props.id()
  const warpId = `artboard-warp-${uid}`
  /** a highlight or an underline the runs carry (docs/spec/motion.md, 9.7) */
  const mark = $derived(editing || sheen ? null : textMark(el))
  /** a nav link's hover and active-page device (docs/spec/motion.md, 9.30) */
  const nav = $derived(editing || sheen ? null : navRunCss(el))
  const navStyle = $derived(nav ? el.navState?.style : undefined)
  const navOn = $derived(nav && el.navState?.active ? '' : undefined)
  /** styled paragraphs (null for plain text, which renders as one string) */
  const paragraphs = $derived(view.paragraphs || mark || nav || sheen ? textParagraphs(view) : null)
  /** a run's style, with the mark or the sheen, and the nav state */
  const styleOf = (run: Parameters<typeof runCss>[1]) =>
    [runCss(view, run), sheen ?? mark, nav].filter(Boolean).join(';') || undefined
  /** what the player moves on each run */
  const part = $derived(sheen ? 'sheen-text' : mark ? 'mark' : undefined)
  /** the box's own style; the sheen's copy draws no glyphs, shadows, strokes or fills */
  const boxCss = $derived(textCss(view) + (sheen ? `;${SHEEN_COPY}` : ''))
  /** a warped or glyph-placed text's shadow and glow (design-styles.md, Text glow) */
  const svgFilter = $derived(
    [
      view.shadow &&
        `drop-shadow(${view.shadow.x}px ${view.shadow.y}px ${view.shadow.blur}px ${view.shadow.color})`,
      ...glowLayers(view, (blur, color) => `drop-shadow(0 0 ${blur}px ${color})`),
    ]
      .filter(Boolean)
      .join(' ') || undefined,
  )
  /** a run's links and data, a block's paragraph data: none on the sheen's copy */
  function own<T>(v: T): T | undefined {
    return sheen ? undefined : v
  }
  /** a By Paragraph build: one block per paragraph, so the show can play each */
  const builds = $derived(effectsOf(el).some((a) => a.byParagraph))
  const blocks = $derived(builds ? textParagraphs(view) : paragraphs)
  const laid = $derived(laidParagraphs(view))
  /** list rows: blank lines separate items without consuming a number */
  const rows = $derived.by(() => {
    let n = 0
    const all = textParagraphs(view)
    const own = paragraphMarkers(all)
    return all.map((p, i) => {
      const line = p.runs.map((r) => r.text).join('')
      const blank = !line.trim()
      if (!blank) n++
      return {
        line,
        runs: p.runs,
        para: paragraphCss(laid[i]!) || undefined,
        marker: blank ? '' : (own[i] ?? listMarker(view, n)),
        ownMarker: p.marker,
      }
    })
  })

  /** paragraph break and empty-box filler of styled text (white-space: pre-wrap) */
  const LINE_BREAK = '\n'
  const BLANK = ' '

  let node = $state<HTMLElement>()

  $effect(() => {
    for (const family of [...textFamilies(el), ...textFallbacks(el)]) void ensureFont(family)
  })

  // live canvas: keep the model height in sync with the rendered content (auto-height boxes).
  // Content changes resize the node (observed); moving the box must not re-measure it.
  const height = $derived(el.height)
  const autoHeight = $derived(el.autoHeight !== false)
  $effect(() => {
    if (!bridge || editing || sheen || !node || !autoHeight) return
    const [box, id, h0] = [node, untrack(() => el.id), height]
    const sync = () => {
      const h = boxHeight(box)
      if (Math.abs(h - h0) > 0.5) bridge.onTextHeight(id, h)
    }
    sync()
    // re-measure when the webfont arrives
    document.fonts?.ready.then(sync).catch(() => undefined)
    // Writing the model can resize this box again. Leave the observer delivery first; every
    // box measures in the same frame callback, so the heights land as one change
    let cancel = () => {}
    const ro = new ResizeObserver(() => {
      cancel()
      cancel = nextFrame(sync)
    })
    ro.observe(box)
    return () => {
      ro.disconnect()
      cancel()
    }
  })

  // Shrink text on overflow (docs/spec/editors.md, Text box options): once the text, size
  // or style changed since the box opened, step through PowerPoint's shrink steps until it
  // fits. An untouched box keeps the scale PowerPoint cached, unless it was just filled
  // from another page (template-semantics.md, Keeping content): that scale is checked once. So is
  // a Korean box that overflows: its scale can be from before its words were kept whole.
  const fitKey = $derived(
    JSON.stringify([
      el.autofit,
      el.text,
      el.paragraphs,
      el.width,
      el.height,
      el.fontSize,
      el.fontFamily,
      el.fontStretch,
      el.fontVariation,
      el.lineHeight,
      el.letterSpacing,
      el.listStyle,
    ]),
  )
  let openedWith: string | undefined
  let fitFor = ''
  let fitSteps = 0
  $effect(() => {
    const key = fitKey
    const scale = el.fontScale
    if (!bridge?.onTextFit || editing || sheen || !node) return
    openedWith ??= key
    const check =
      key === openedWith &&
      untrack(
        () =>
          !!bridge.takeTextFitCheck?.(el.id) ||
          (keepsWords(el.text) && boxHeight(node!) > el.height + 0.5),
      )
    if (
      (key === openedWith && !check) ||
      el.autofit !== 'shrink' ||
      el.vertical ||
      (el.columns ?? 1) > 1
    )
      return
    openedWith = ''
    if (fitFor !== key) [fitFor, fitSteps] = [key, 0]
    // a guard against steps that never settle
    if (++fitSteps > 24) return
    const box = node
    const id = untrack(() => el.id)
    const current = untrack(() => ({ ...el, fontScale: scale }))
    const content = boxHeight(box)
    const next = nextShrinkStep(current, content, current.height)
    if (next) bridge.onTextFit(id, next)
  })

  // ───────────────────────── in-place editing (docs/spec/editors.md, Rich text)

  /** the editing box; while it exists the DOM owns the text and typing flows into the model */
  let editBox: HTMLElement | null = null
  /** an IME composition is open: the DOM must not be touched */
  let composing = false
  /** the style revision the editing box shows */
  let shownRevision = -1

  /** the box's text before the typing in hand: a composition is one typing */
  let settled = ''

  function show(box: HTMLElement) {
    writeEditorDom(box, el)
    settled = linesOf(textParagraphs(el))
  }

  function push(box: HTMLElement) {
    const paragraphs = readEditorDom(box)
    const turned =
      !composing && !bridge?.directedByHand?.(el.id) && turnTyped(settled, paragraphs, el)
    if (!composing) settled = linesOf(paragraphs)
    if (turned) {
      const at = selectionOffsets(box, document.getSelection())
      writeEditorDom(box, { ...el, paragraphs })
      if (at) selectOffsets(box, at.start, at.end)
    }
    if (!composing) spaceEditorDom(box)
    bridge?.onTextInput(el.id, paragraphs)
  }

  /** enter like Canva: the runs written once (the DOM owns them while editing), all selected */
  function startEditing(box: HTMLElement) {
    editBox = box
    box.lang = untrack(() => bridge?.textLang?.() ?? '')
    shownRevision = untrack(() => bridge?.textRevision ?? 0)
    untrack(() => show(box))
    const id = untrack(() => el.id)
    const selectAll = () => {
      box.focus()
      const range = document.createRange()
      range.selectNodeContents(box)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }
    // focus at once, so keys typed right after Tab into the next table cell land there;
    // again after the frame, once the double-click that started the edit is over
    selectAll()
    const before = box.textContent
    const frame = requestAnimationFrame(() => {
      if (box.textContent === before) selectAll()
    })
    // the toolbar styles what is selected here, so keep the selection in the store
    const onSelection = () => {
      const range = selectionOffsets(box, document.getSelection())
      if (range) bridge?.onTextSelection(id, range)
    }
    document.addEventListener('selectionchange', onSelection)
    // a press beside the lines would give the canvas the focus, and with it the keys
    const element = box.closest<HTMLElement>('[data-el-id]')
    const keepFocus = (e: MouseEvent) => {
      if (e.button !== 0 || box.contains(e.target as Node)) return
      e.preventDefault()
      if (document.activeElement !== box) box.focus()
    }
    element?.addEventListener('mousedown', keepFocus)
    // a text laid out by auto layout: its height flows on as you type, so the layout frame
    // hugging it grows and shrinks with it (docs/spec/editors.md, Layout frames)
    let measured = () => {}
    const live =
      // read untracked: the box is set up once per edit, never again as the page changes
      untrack(() => el.autoHeight !== false && !!bridge?.measuresWhileEditing?.(id))
        ? new ResizeObserver(() => {
            measured()
            measured = nextFrame(() => {
              const h = boxHeight(box)
              if (Math.abs(h - untrack(() => el.height)) > 0.5) bridge?.onTextHeight(id, h)
            })
          })
        : null
    live?.observe(box)
    return () => {
      live?.disconnect()
      measured()
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', onSelection)
      element?.removeEventListener('mousedown', keepFocus)
      editBox = null
      composing = false
    }
  }

  // a style command restyled the text from outside: show the new runs, keep the selection
  $effect(() => {
    const revision = bridge?.textRevision ?? 0
    untrack(() => {
      const box = editBox
      if (!box || revision === shownRevision || composing) return
      shownRevision = revision
      show(box)
      const sel = bridge?.textSelection
      const active = document.activeElement
      // never pull focus out of a field the user is typing in (a hex colour, a font size)
      const typing = !!active && active !== box && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)
      if (sel && !typing) selectOffsets(box, sel.start, sel.end)
    })
  })

  const TOGGLES: Record<string, TextToggle> = { b: 'bold', i: 'italic', u: 'underline' }
  const PARAGRAPH_ALIGN: Record<string, TextAlign> = {
    l: 'left',
    e: 'center',
    r: 'right',
    j: 'justify',
  }

  /** report the selection as it is now: selectionchange may not have told a quick move yet */
  function syncSelection() {
    const range = editBox && selectionOffsets(editBox, document.getSelection())
    if (range) bridge?.onTextSelection(el.id, range)
  }

  function onKeyDown(e: KeyboardEvent) {
    const letter = letterKey(e)
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
    // PowerPoint: Ctrl+Shift+= superscript, Ctrl+= subscript
    const script =
      e.code === 'Equal' || e.key === '=' || e.key === '+'
        ? e.shiftKey
          ? 'superscript'
          : 'subscript'
        : undefined
    const toggle = (e.ctrlKey || e.metaKey) && !e.altKey ? (TOGGLES[letter] ?? script) : undefined
    // PowerPoint's paragraph keys: align (Ctrl/⌘+L/E/R/J), list level (Alt+Shift+arrows)
    const align = mod ? PARAGRAPH_ALIGN[letter] : undefined
    const indent =
      e.altKey && e.shiftKey && !(e.ctrlKey || e.metaKey)
        ? e.key === 'ArrowRight'
          ? 1
          : e.key === 'ArrowLeft'
            ? -1
            : undefined
        : undefined
    if ((align || indent) && !composing && bridge?.onTextParagraph) {
      e.preventDefault()
      e.stopPropagation()
      syncSelection()
      bridge.onTextParagraph(el.id, align ? { align } : { indent: indent! })
      return
    }
    // PowerPoint's Grow and Shrink Font: Ctrl/⌘+Shift+> and <, or brackets for 1 pt
    const fine = mod && (e.key === ']' || e.key === '[')
    const step =
      (e.ctrlKey || e.metaKey) && !e.altKey
        ? (fine && e.key === ']') || e.key === '>' || (e.shiftKey && e.code === 'Period')
          ? 1
          : (fine && e.key === '[') || e.key === '<' || (e.shiftKey && e.code === 'Comma')
            ? -1
            : undefined
        : undefined
    if (step && !composing && bridge?.onTextFontStep) {
      e.preventDefault()
      e.stopPropagation()
      syncSelection()
      bridge.onTextFontStep(el.id, step, fine)
      return
    }
    // undo and redo step through the edit session, style commands included: the browser's
    // own history knows only the typing (docs/spec/editors.md, Rich text)
    const history =
      (e.ctrlKey || e.metaKey) && !e.altKey && !composing
        ? letter === 'z'
          ? e.shiftKey
            ? 'redo'
            : 'undo'
          : letter === 'y' && !e.shiftKey
            ? 'redo'
            : undefined
        : undefined
    if (history && bridge?.onTextHistory) {
      e.preventDefault()
      e.stopPropagation()
      syncSelection()
      bridge.onTextHistory(history === 'redo')
      return
    }
    if (toggle && !composing) {
      // styled through the model, so the browser never inserts <b>/<i>/<u>
      e.preventDefault()
      syncSelection()
      bridge?.onTextToggle(el.id, toggle)
    }
    if (bridge && !composing && diagramNode.key?.(el.id, e, true)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (
      e.key === 'Enter' &&
      (e.ctrlKey || e.metaKey) &&
      !composing &&
      bridge?.onTextNext?.(el.id)
    ) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    // Tab: a list level at a list paragraph's start, else a table's next cell
    if (e.key === 'Tab' && !composing) {
      syncSelection()
      if (bridge?.onTextTab?.(el.id, e.shiftKey)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
    }
    // Ctrl/⌘+K: Link, as the text's context menu says
    if (mod && letter === 'k' && !composing && bridge?.onTextLink) {
      e.preventDefault()
      e.stopPropagation()
      syncSelection()
      bridge.onTextLink()
      return
    }
    // keep canvas shortcuts (delete, ctrl+d…) out of the edit session — except Escape,
    // which must reach the editor to end the session (an input method's only cancels its
    // conversion), and Ctrl/⌘+P, the editor's Print
    if (isComposing(e) || (e.key !== 'Escape' && !(mod && letter === 'p'))) e.stopPropagation()
  }

  /** paste plain text, in the style at the caret */
  function onPaste(e: ClipboardEvent) {
    e.preventDefault()
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
    if (!text || document.execCommand('insertText', false, text)) return
    const sel = document.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    range.deleteContents()
    const node = document.createTextNode(text)
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    push(e.currentTarget as HTMLElement)
  }
</script>

{#if editing}
  <div
    {@attach startEditing}
    contenteditable="true"
    role="textbox"
    tabindex="0"
    spellcheck="true"
    class="text-editing"
    style={textCss(el)}
    style:outline="none"
    style:cursor="text"
    style:min-height="1em"
    onbeforeinput={(e) => {
      // Edit › Undo and Redo of the browser or the system: the session's history too
      const redo = e.inputType === 'historyRedo'
      if ((redo || e.inputType === 'historyUndo') && bridge?.onTextHistory) {
        e.preventDefault()
        bridge.onTextHistory(redo)
      }
    }}
    oninput={(e) => push(e.currentTarget)}
    oncompositionstart={() => (composing = true)}
    oncompositionend={(e) => {
      composing = false
      push(e.currentTarget)
    }}
    onpaste={onPaste}
    onpointerdown={(e) => e.stopPropagation()}
    onkeydown={onKeyDown}
  ></div>
{:else if warp}
  <svg
    data-warp={el.warp?.preset}
    viewBox="0 0 {el.width} {el.height}"
    style:width="100%"
    style:height="100%"
    style:display="block"
    style:overflow="visible"
    style:filter={svgFilter}
  >
    <defs><path id={warpId} d={warp} /></defs>
    <text
      font-family={fontStack(view.fontFamily)}
      font-size={view.fontSize}
      font-weight={view.fontWeight}
      font-style={view.italic ? 'italic' : 'normal'}
      style={axesCss(view).join(';') || undefined}
      fill={view.color}
      stroke={view.strokeWidth && view.strokeColor ? view.strokeColor : undefined}
      stroke-width={view.strokeWidth && view.strokeColor ? view.strokeWidth : undefined}
      paint-order="stroke"
      ><textPath
        href="#{warpId}"
        textLength={warpLength(view) * 0.98}
        lengthAdjust="spacingAndGlyphs"
        >{#each textParagraphs(view) as p, i (i)}{#each p.runs as run, j (j)}{#if run.text}<tspan
                data-link-page={own(runLinkAttrs(view, run).page)}
                data-link-url={own(runLinkAttrs(view, run).url)}
                data-link-show={own(runLinkAttrs(view, run).show)}
                fill={run.color}
                font-weight={run.fontWeight}
                font-stretch={run.fontStretch === undefined ? undefined : `${run.fontStretch}%`}
                font-style={run.italic === undefined ? undefined : run.italic ? 'italic' : 'normal'}
                >{(i > 0 && j === 0 ? ' ' : '') +
                  cased(view, run, run.text, p.runs.slice(0, j))}</tspan
              >{/if}{/each}{/each}</textPath
      ></text
    >
  </svg>
{:else if glyphs}
  <svg
    data-warp={el.warp?.preset}
    viewBox="0 0 {el.width} {el.height}"
    style:width="100%"
    style:height="100%"
    style:display="block"
    style:overflow="visible"
    style:filter={svgFilter}
  >
    {#each glyphRuns(glyphs) as run, i (i)}
      {@const link = runLinkAttrs(view, run[0]!.style)}
      <g
        data-link-page={own(link.page)}
        data-link-url={own(link.url)}
        data-link-show={own(link.show)}
      >
        {#each run as g, j (j)}
          <text
            transform="matrix({g.matrix.join(' ')})"
            font-family={fontStack(g.style.fontFamily)}
            font-size={g.style.fontSize}
            font-weight={g.style.fontWeight}
            font-style={g.style.italic ? 'italic' : 'normal'}
            style={axesCss({
              fontStretch: g.style.fontStretch,
              fontVariation: view.fontVariation,
            }).join(';') || undefined}
            fill={g.style.color}
            stroke={view.strokeWidth && view.strokeColor ? view.strokeColor : undefined}
            stroke-width={view.strokeWidth && view.strokeColor ? view.strokeWidth : undefined}
            paint-order="stroke">{g.char}</text
          >
        {/each}
      </g>
    {/each}
  </svg>
{:else if list}
  <div bind:this={node} style={boxCss}>
    {#each rows as row, i (i)}<div
        data-para-index={own(i)}
        style={row.para}
        style:display="flex"
        style:align-items={row.ownMarker ? 'baseline' : undefined}
      >
        <span
          data-list-marker
          style:width={row.ownMarker
            ? `${row.ownMarker.indent - row.ownMarker.x}px`
            : `${LIST_INDENT}em`}
          style:flex-shrink="0"
          style:text-align="start"
          style:line-height={row.ownMarker ? '0' : undefined}
          data-run={row.ownMarker ? own(runData(row.ownMarker)) : undefined}
          style={row.ownMarker ? runCss(view, row.ownMarker) : markerCss(view) || undefined}
          >{#if row.ownMarker?.image}<img
              src={row.ownMarker.image}
              alt=""
              width={row.ownMarker.width}
              height={row.ownMarker.height}
            />{:else}{row.marker}{/if}</span
        ><span style:flex="1" style:min-width="0"
          >{#if paragraphs && row.line}{#each row.runs as run, j (j)}{#if run.text}<span
                  data-run={own(runData(run))}
                  data-link-page={own(runLinkAttrs(view, run).page)}
                  data-link-url={own(runLinkAttrs(view, run).url)}
                  data-link-show={own(runLinkAttrs(view, run).show)}
                  data-motion-part={part}
                  data-nav={navStyle}
                  data-nav-on={navOn}
                  style={styleOf(run)}>{run.text}</span
                >{/if}{/each}{:else}{row.line || ' '}{/if}</span
        >
      </div>{/each}
  </div>
{:else if blocks && (builds || blocks.some((p) => paragraphData(p)))}
  <!-- paragraphs with their own alignment, spacing or level are blocks -->
  <div bind:this={node} style={boxCss}>
    {#each blocks as p, i (i)}<div
        data-para={own(paragraphData(p))}
        data-para-index={own(i)}
        style={paragraphCss(laid[i]!) || undefined}
      >
        {#each p.runs as run, j (j)}{#if run.text}<span
              data-run={own(runData(run))}
              data-link-page={own(runLinkAttrs(view, run).page)}
              data-link-url={own(runLinkAttrs(view, run).url)}
              data-link-show={own(runLinkAttrs(view, run).show)}
              data-motion-part={part}
              data-nav={navStyle}
              data-nav-on={navOn}
              style={styleOf(run)}>{run.text}</span
            >{/if}{/each}{#if !p.runs.some((r) => r.text)}{BLANK}{/if}
      </div>{/each}
  </div>
{:else if paragraphs}
  <div bind:this={node} style={boxCss}>
    {#each paragraphs as p, i (i)}{#if i > 0}{LINE_BREAK}{/if}{#each p.runs as run, j (j)}{#if run.text}<span
            data-run={own(runData(run))}
            data-link-page={own(runLinkAttrs(view, run).page)}
            data-link-url={own(runLinkAttrs(view, run).url)}
            data-link-show={own(runLinkAttrs(view, run).show)}
            data-motion-part={part}
            data-nav={navStyle}
            data-nav-on={navOn}
            style={styleOf(run)}>{run.text}</span
          >{/if}{/each}{/each}{#if !el.text}{BLANK}{/if}
  </div>
{:else}
  <div bind:this={node} style={textCss(view)}>{el.text || ' '}</div>
{/if}
