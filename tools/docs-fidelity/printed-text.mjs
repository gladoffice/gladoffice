// SPDX-License-Identifier: Apache-2.0
/**
 * In the Docs editor's frame with the print preview open: the words of the document that no
 * sheet shows, shows cut, or that several sheets show. The preview is what Print and Export PDF
 * write. Self-contained, as `frame.evaluate(readPrintedText)` sends its source.
 *
 * Every sheet holds a clone of the document behind a window, so a word is known by its block
 * and its place in it, and is on a sheet when most of its box lies inside the window.
 */
export function readPrintedText() {
  /** drawn by the editor or again on each page: no part of the document's text */
  const CHROME =
    '.page-gap, .page-gap-inline, .page-float-host, .page-repeat-header, .page-float-carry, ' +
    '.page-hf, .page-margin-annotations, .doc-protected-label, .doc-sectbreak-label, ' +
    '.doc-field-pagebreak, .doc-move-handle, .img-resize-handle, .doc-formula-edit, ' +
    '.ProseMirror-widget, .katex-mathml, script, style'
  const styles = new Map()
  const styleOf = (el) => {
    let style = styles.get(el)
    if (!style) {
      const cs = getComputedStyle(el)
      style = {
        absolute: cs.position === 'absolute' || cs.position === 'fixed',
        holds: cs.position !== 'static' || cs.transform !== 'none',
        clips: cs.overflowY !== 'visible' || cs.overflowX !== 'visible',
        // a row split over sheets shows its part of each cell this way (rowSplitCss)
        inset: /^inset\((.+)\)$/.exec(cs.clipPath)?.[1].split(' '),
        upright: cs.writingMode !== 'horizontal-tb',
        hidden: cs.visibility !== 'visible' || cs.opacity === '0' || cs.display === 'none',
      }
      styles.set(el, style)
    }
    return style
  }
  const cross = (a, b) => ({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  })
  const EVERYWHERE = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }
  /** what the overflow of the elements from `el` up to `root` leaves to see */
  const windowOf = (el, root) => {
    let box = EVERYWHERE
    let escaped = false
    for (let e = el; e && e !== root; e = e.parentElement) {
      const style = styleOf(e)
      if (escaped && style.holds) escaped = false
      if (style.clips && !escaped) box = cross(box, e.getBoundingClientRect())
      if (style.inset) {
        const { left, top, right, bottom } = e.getBoundingClientRect()
        const px = (side, of) => (parseFloat(side) * (side.endsWith('%') ? of : 100)) / 100
        const [a, b = a, c = a, d = b] = style.inset
        const [t, r] = [px(a, bottom - top), px(b, right - left)]
        const [u, l] = [px(c, bottom - top), px(d, right - left)]
        box = cross(box, { left: left + l, top: top + t, right: right - r, bottom: bottom - u })
      }
      if (style.absolute) escaped = true
    }
    return box
  }
  /** a stop that hangs at a line's end has a box without length: its ink stands behind the end */
  const inked = ({ left, top, right, bottom, width, height }, el) => {
    const { writingMode, letterSpacing, fontSize } = getComputedStyle(el)
    const upright = writingMode !== 'horizontal-tb'
    const em = (upright ? height : width) < 0.5 && parseFloat(letterSpacing) < 0
    const ink = em ? parseFloat(fontSize) : 0
    if (!upright) right += ink
    else if (writingMode === 'sideways-lr') top -= ink
    else bottom += ink
    return { left, top, right, bottom, width: right - left, height: bottom - top }
  }
  /** the classes of a run's span, none for bare text; and the page end its tail begins at */
  const runOf = (node) =>
    [...(node.classList ?? [])]
      .filter((name) => name !== 'page-gap-tail')
      .sort()
      .join(' ')
  const tailOf = (node) =>
    ['--tail-dx', '--tail-dy'].map((name) => node.style?.getPropertyValue(name)).join()
  // East Asian text has no spaces: each of its characters is a word here
  const ALONE = '\\u2e80-\\u2fff\\u3001-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef\\u{20000}-\\u{3ffff}'
  const WORD = new RegExp(`[${ALONE}]|[^\\s${ALONE}]+`, 'gu')
  const LAST = new RegExp(`[^\\s${ALONE}]+$`, 'u')
  /**
   * Calls `each(n, word, lines, share)` for the words of `block`: how much of the word's length
   * stands on lines to see, and how much of its lines' boxes is to see.
   */
  const eachWord = (block, root, near, each) => {
    const range = document.createRange()
    const walker = document.createTreeWalker(
      block,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (node) =>
        node.nodeType === 1 && node.matches(CHROME)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    )
    const windows = new Map()
    let n = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType !== 3) continue
      const parent = node.parentElement
      // the canvas may end a page inside a word, a sheet's text is whole: the halves are one word
      const before = parent.matches('.page-gap-tail') && parent.previousSibling
      const split = before && runOf(before) === runOf(parent) && tailOf(before) !== tailOf(parent)
      const half = split ? LAST.exec(before.textContent)?.[0] : ''
      for (const match of node.nodeValue.matchAll(WORD)) {
        const start = match.index === 0 && half && LAST.test(match[0]) ? half : ''
        const at = start ? n - 1 : n++
        const { hidden, upright } = styleOf(parent)
        if (hidden) continue
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        let [length, lines, share] = [0, 0, 0]
        for (const box of range.getClientRects()) {
          const rect = inked(box, parent)
          if (rect.width < 0.5 || rect.height < 0.5) continue
          const long = upright ? rect.height : rect.width
          length += long
          if (near && (rect.bottom < near.top || rect.top > near.bottom)) continue
          if (!windows.has(parent)) windows.set(parent, windowOf(parent, root))
          const seen = cross(rect, windows.get(parent))
          const high = Math.max(0, (seen.bottom - seen.top) / rect.height)
          const wide = Math.max(0, (seen.right - seen.left) / rect.width)
          // a line's neighbours may show an edge: across a vertical line that is its width
          const part = upright ? high * wide : wide && high
          if (part < 0.5) continue
          lines += long
          share += part * long
        }
        if (lines) each(at, start + match[0], lines / length, share / length)
      }
    }
  }
  const blocksOf = (content) => {
    const seen = new Map()
    return [...content.children].flatMap((block) => {
      if (block.matches(CHROME) || block.matches('.pv-prune-spacer')) return []
      const idx = block.getAttribute('data-idx')
      const name = `${block.localName}:${idx ?? block.textContent}`
      const nth = seen.get(name) ?? 0
      seen.set(name, nth + 1)
      return [{ block, key: `${name}:${nth}` }]
    })
  }

  // the Print dialog keeps the preview hidden behind it: only text hidden on its sheet is gone
  const preview = document.querySelector('.pagination-preview')
  const { visibility } = preview.style
  preview.style.visibility = 'visible'

  const editor = document.querySelector('.editor-scroll .tiptap')
  /** block and place → the word, and what each sheet shows of it: [lines, share] of `eachWord` */
  const words = new Map()
  for (const { block, key } of blocksOf(editor))
    eachWord(block, editor, null, (n, text) => {
      words.set(`${key}#${n}`, { text, block: key, sheets: new Map() })
    })

  const sheets = [...preview.querySelectorAll('.pv-page')]
  /** by sheet, the words of its footnotes that are to see */
  const noteText = []
  sheets.forEach((sheet, page) => {
    const paper = sheet.getBoundingClientRect()
    const shown = []
    for (const area of sheet.querySelectorAll('.pv-footnotes, .pv-endnotes'))
      eachWord(area, sheet, paper, (_, text, lines, share) => {
        if (share > 0.75) shown.push(text)
      })
    noteText.push(shown.join(' '))
    for (const content of sheet.querySelectorAll('.pv-content')) {
      const clip = content.closest('.pv-clip')
      // the header repeated above the rows has a window of its own before theirs; those of a
      // floating table that stands apart follow the text's
      const next = clip.nextElementSibling?.matches('.pv-clip')
        ? clip.nextElementSibling.querySelector('.pv-content')
        : null
      const repeated = content.matches('.pv-repeat') || next?.className === content.className
      for (const { block, key } of blocksOf(content)) {
        const box = block.getBoundingClientRect()
        const outside = box.bottom < paper.top || box.top > paper.bottom
        if (outside && !block.querySelector('.doc-textbox, .doc-img-wrap')) continue
        eachWord(block, sheet, paper, (n, text, ...parts) => {
          const word = words.get(`${key}#${n}`)
          if (!word || word.text !== text || repeated) return
          // two windows of one sheet may show the word's lines, or the same line
          const before = word.sheets.get(page + 1) ?? [0, 0]
          word.sheets.set(
            page + 1,
            before.map((part, i) => Math.min(1, part + parts[i])),
          )
        })
      }
    }
  })
  preview.style.visibility = visibility

  /** the words in a row, as one text with its block */
  const joined = (list) => {
    const out = []
    for (const { block, text, on, place, share } of list) {
      const last = out.at(-1)
      if (last?.block === block && last.place === place - 1 && String(last.on) === String(on))
        Object.assign(last, { text: `${last.text} ${text}`, place, words: last.words + 1 })
      else out.push({ block, text, on, place, words: 1, share: Math.round(share * 100) / 100 })
    }
    return out
  }
  const list = [...words.values()].map(({ text, block, sheets: shown }, place) => {
    const [lines, share] = [0, 1].map((i) => [...shown.values()].reduce((sum, p) => sum + p[i], 0))
    return { text, block, place, on: [...shown.keys()], lines, share }
  })
  // the lines just before a word that is on no sheet say where it is missing
  const pageBefore = (place) => list.slice(0, place).findLast((w) => w.on.length)?.on[0] ?? 0
  const notes = editor.querySelectorAll('sup.doc-note-ref[data-note-kind="footnote"]').length
  return {
    pages: sheets.length,
    words: list.length,
    missing: joined(list.filter((w) => !w.on.length)).map((m) => ({
      ...m,
      after: pageBefore(m.place),
    })),
    // a word's lines may stand on two sheets: together they are the whole word, once
    // A font's box can be taller than its lines stand apart, and is then not shown whole:
    // Pacifico's at 14 pt is 34 px in Firefox on a Mac, for lines 25.17 px apart (0.74)
    cut: joined(list.filter((w) => w.on.length && (w.share < 0.73 || w.lines < 0.99))),
    doubled: joined(list.filter((w) => w.lines > 1.01)),
    notes,
    notesPrinted: preview.querySelectorAll('.pv-footnotes .pv-footnote').length,
    noteText,
  }
}
