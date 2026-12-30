// SPDX-License-Identifier: Apache-2.0
// Spelling in the desktop app's documents editor (docs/spec/desktop-electron.md, Spelling in
// the documents editor): the page's own red lines and the context menu's suggestions, through
// Electron's spellchecker. The web keeps the browser's own spelling.
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { replaceText } from '@gladoffice/docs-core/editor/caret-marks'
import { appIpc } from '@gladoffice/platform/desktop-window'

interface SpellingApp {
  spelling(word: string): string[] | null
  invoke(command: string, args?: unknown): Promise<unknown>
  on?(event: string, listener: () => void): () => void
}

interface SpellLanguages {
  active: string[]
  available: string[]
  /** the user's own words, which the checker's answers leave out */
  words?: string[]
}

/** A misspelled word an open editor holds, as a right-click found it. */
export interface SpellTarget {
  word: string
  suggestions: string[]
  editor: Editor
  from: number
  to: number
}

export const SPELL_HIGHLIGHT = 'docs-spelling'
const MOST = 2000
const REDRAW_MS = 120
// a text box's own editor turns the browser's spelling off (protected-editing.ts), not ours
const SKIP = '[spellcheck="false"]:not(.ProseMirror), [aria-hidden="true"]'

function app(): SpellingApp | undefined {
  const ipc = appIpc()
  const desktop = ipc?.window.gladofficeDesktop as SpellingApp | undefined
  return typeof desktop?.spelling === 'function' ? desktop : undefined
}

/**
 * Windows checks some languages itself, and the preload does not hear that checker (electron
 * issue 28684): it accepts every word, or with a second language refuses the first one's correct
 * words. Only Chromium's own line is right there.
 */
export const systemChecksSpelling = (): boolean => /Windows/.test(navigator.userAgent)

const verdicts = new Map<string, string[] | null>()
/** the pages whose lines are drawn, redrawn when the dictionary or the languages change */
const redraws = new Set<() => void>()
let stopHearing: (() => void) | undefined
let languages: SpellLanguages | null = null
let added = new Set<string>()

function verdict(word: string): string[] | null {
  if (added.has(word)) return null
  if (systemChecksSpelling() && (languages?.active.length ?? 0) > 1) return null
  if (!verdicts.has(word)) verdicts.set(word, app()?.spelling(word) ?? null)
  return verdicts.get(word)!
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function* words(text: string) {
  for (const part of segmenter.segment(text))
    if (part.isWordLike && part.segment.length > 1 && !/\d/.test(part.segment))
      yield { word: part.segment, start: part.index, end: part.index + part.segment.length }
}

// a word split by formatting (`rec<b>ieve</b>`, common in Word files) is checked whole: the
// text of a block's inline elements is read as one run
const INLINE = new Set(
  'A ABBR B BDI BDO CITE CODE DFN EM FONT I KBD MARK Q S SAMP SMALL SPAN STRONG SUB SUP U VAR'.split(
    ' ',
  ),
)

function blockOf(node: Node): Element | null {
  let element = node.parentElement
  while (element && INLINE.has(element.tagName)) element = element.parentElement
  return element
}

interface Run {
  nodes: Text[]
  starts: number[]
  text: string
}

function extend(run: Run, node: Text): void {
  run.nodes.push(node)
  run.starts.push(run.text.length)
  run.text += node.data
}

/** The text node and offset of a run's offset; an end prefers the node before a boundary. */
function locate(run: Run, offset: number, end = false): [Text, number] {
  let at = run.nodes.length - 1
  while (at > 0 && (end ? run.starts[at]! >= offset : run.starts[at]! > offset)) at--
  return [run.nodes[at]!, offset - run.starts[at]!]
}

/** The runs of text under `element`, outside UI labels; a text box's own editor is read. */
function runsUnder(element: Element): Run[] {
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) =>
        node.nodeType === Node.TEXT_NODE
          ? NodeFilter.FILTER_ACCEPT
          : (node as Element).matches(SKIP)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP,
    },
  )
  const runs: Run[] = []
  let block: Element | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const own = blockOf(node)
    if (own !== block || !runs.length) runs.push({ nodes: [], starts: [], text: '' })
    block = own
    extend(runs.at(-1)!, node as Text)
  }
  return runs
}

/**
 * The children of a page or a table body near the window, found by halving (they are in
 * reading order), so a redraw measures a few dozen blocks, not every one; a table taller than
 * that reach is entered row by row.
 */
function nearBlocks(container: Element, top: number, bottom: number, out: Element[]): void {
  const kids = container.children
  let low = 0
  let high = kids.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (kids[mid]!.getBoundingClientRect().bottom < top) low = mid + 1
    else high = mid
  }
  for (let at = low; at < kids.length; at++) {
    const box = kids[at]!.getBoundingClientRect()
    if (box.top > bottom) break
    const body = box.height > bottom - top ? kids[at]!.querySelector('tbody') : null
    if (body) nearBlocks(body, top, bottom, out)
    else out.push(kids[at]!)
  }
}

/** The misspelled words of `root`'s text near the window, but not the one at the caret. */
export function misspelledRanges(root: HTMLElement): Range[] {
  const doc = root.ownerDocument
  const reach = doc.defaultView?.innerHeight ?? 0
  const caret = doc.getSelection()
  const typing = caret?.isCollapsed ? caret.focusNode : null
  const blocks: Element[] = []
  // the body is read near the window; what lies beside it (the first header, the last
  // footer, the notes) is read whole
  const collect = (element: Element) => {
    for (const child of element.children)
      if (child.classList.contains('doc-page')) nearBlocks(child, -reach, 2 * reach, blocks)
      else if (child.querySelector('.doc-page')) collect(child)
      else blocks.push(child)
  }
  collect(root)
  const ranges: Range[] = []
  for (const run of blocks.flatMap(runsUnder)) {
    const caretAt = typing ? run.nodes.indexOf(typing as Text) : -1
    const caretOffset = caretAt < 0 ? -1 : run.starts[caretAt]! + caret!.focusOffset
    for (const { word, start, end } of words(run.text)) {
      if (caretOffset >= start && caretOffset <= end) continue
      if (!verdict(word)) continue
      const range = doc.createRange()
      range.setStart(...locate(run, start))
      range.setEnd(...locate(run, end, true))
      ranges.push(range)
      if (ranges.length >= MOST) return ranges
    }
  }
  return ranges
}

/** Draws the red lines under `root` until the returned stop; none without the desktop checker. */
export function startSpellMarks(root: HTMLElement): () => void {
  const view = root.ownerDocument.defaultView
  if (!app() || !view || typeof Highlight !== 'function' || !CSS.highlights) return () => {}
  const highlights = CSS.highlights
  let timer: ReturnType<typeof setTimeout> | undefined
  const ours = !systemChecksSpelling()
  const draw = () => {
    if (ours) highlights.set(SPELL_HIGHLIGHT, new Highlight(...misspelledRanges(root)))
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(draw, REDRAW_MS)
  }
  const observer = new MutationObserver(later)
  observer.observe(root, { subtree: true, childList: true, characterData: true })
  view.addEventListener('scroll', later, { capture: true, passive: true })
  view.addEventListener('resize', later)
  root.ownerDocument.addEventListener('selectionchange', later)
  redraws.add(later)
  // a word added or a language set in another tab: this tab's answers are stale too
  if (redraws.size === 1) stopHearing = app()?.on?.('spelling-changed', respell)
  // Chromium marks an editor's words itself once it has the focus: desktop-spelling.css hides that line
  if (ours) root.dataset.ownSpelling = ''
  void respell()
  return () => {
    delete root.dataset.ownSpelling
    clearTimeout(timer)
    observer.disconnect()
    view.removeEventListener('scroll', later, { capture: true })
    view.removeEventListener('resize', later)
    root.ownerDocument.removeEventListener('selectionchange', later)
    redraws.delete(later)
    if (!redraws.size) {
      stopHearing?.()
      stopHearing = undefined
      languages = null
    }
    highlights.delete(SPELL_HIGHLIGHT)
  }
}

async function respell(): Promise<void> {
  languages = ((await app()
    ?.invoke('spell_languages')
    .catch(() => null)) ?? null) as SpellLanguages | null
  added = new Set(languages?.words)
  verdicts.clear()
  for (const redraw of redraws) redraw()
}

/** The misspelled word at a text position, when an open, editable editor holds it. */
export function spellTargetAt(node: Node | null, offset: number): SpellTarget | null {
  const block = node?.nodeType === Node.TEXT_NODE && app() ? blockOf(node) : null
  if (!block) return null
  const run = runsUnder(block).find((each) => each.nodes.includes(node as Text))
  if (!run) return null
  const at = run.starts[run.nodes.indexOf(node as Text)]! + offset
  const hit = [...words(run.text)].find((w) => at >= w.start && at <= w.end)
  const suggestions = hit && verdict(hit.word)
  const holder = block.closest('.ProseMirror') as { editor?: Editor } | null
  const editor = holder?.editor
  if (!hit || !suggestions || !editor || editor.isDestroyed || !editor.isEditable) return null
  // text an editor draws but does not hold (a header shown in the body) maps to no word there
  try {
    const from = editor.view.posAtDOM(...locate(run, hit.start))
    const to = editor.view.posAtDOM(...locate(run, hit.end, true))
    if (editor.state.doc.textBetween(from, to) !== hit.word) return null
    return { word: hit.word, suggestions: suggestions.slice(0, 5), editor, from, to }
  } catch {
    return null
  }
}

/** The misspelled word under a point, or at the caret for the menu key. */
export function spellTargetFrom(point: { x: number; y: number } | null): SpellTarget | null {
  if (!app()) return null
  if (!point) {
    const caret = document.getSelection()
    return caret?.isCollapsed ? spellTargetAt(caret.focusNode, caret.focusOffset) : null
  }
  const at = document.caretPositionFromPoint?.(point.x, point.y)
  return at ? spellTargetAt(at.offsetNode, at.offset) : null
}

/** Replaces the word with a suggestion as one undoable edit, only while it is still there. */
export function replaceSpelling(target: SpellTarget, suggestion: string): void {
  const { editor, from, to, word } = target
  if (editor.isDestroyed || !editor.isEditable) return
  if (to > editor.state.doc.content.size || editor.state.doc.textBetween(from, to) !== word) return
  // its own undo step: typing just before or after it never joins it
  editor.view.dispatch(closeHistory(replaceText(editor.state.tr, from, to, suggestion)))
  editor.view.dispatch(closeHistory(editor.state.tr))
}

export async function addToDictionary(word: string): Promise<void> {
  await app()?.invoke('spell_add_word', { word })
  await respell()
}

/** The checker's languages while spelling is on, as last heard. */
export const spellLanguages = (): SpellLanguages | null => languages

export async function toggleSpellLanguage(code: string): Promise<void> {
  const active = languages?.active ?? []
  const wanted = active.includes(code) ? active.filter((c) => c !== code) : [...active, code]
  await app()?.invoke('spell_set_languages', { languages: wanted })
  await respell()
}
