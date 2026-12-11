// SPDX-License-Identifier: Apache-2.0
// Spelling in the desktop app's documents editor (docs/spec/desktop-electron.md, Spelling in
// the documents editor): the page's own red lines and the context menu's suggestions, through
// Electron's spellchecker. The web keeps the browser's own spelling.
import type { Editor } from '@tiptap/core'
import { appIpc } from '@gladoffice/platform/desktop-window'

interface SpellingApp {
  spelling(word: string): string[] | null
  invoke(command: string, args?: unknown): Promise<unknown>
}

interface SpellLanguages {
  active: string[]
  available: string[]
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
const SKIP = '[spellcheck="false"], [aria-hidden="true"]'

function app(): SpellingApp | undefined {
  const ipc = appIpc()
  const desktop = ipc?.shell === 'electron' ? (ipc.window.gladofficeDesktop as SpellingApp) : null
  return typeof desktop?.spelling === 'function' ? desktop : undefined
}

const verdicts = new Map<string, string[] | null>()
/** the pages whose lines are drawn, redrawn when the dictionary or the languages change */
const redraws = new Set<() => void>()
let languages: SpellLanguages | null = null

function verdict(word: string): string[] | null {
  if (!verdicts.has(word)) verdicts.set(word, app()?.spelling(word) ?? null)
  return verdicts.get(word)!
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function* words(text: string) {
  for (const part of segmenter.segment(text))
    if (part.isWordLike && part.segment.length > 1 && !/\d/.test(part.segment))
      yield { word: part.segment, start: part.index, end: part.index + part.segment.length }
}

/** The misspelled words of `root`'s text near the window, but not the one at the caret. */
export function misspelledRanges(root: HTMLElement): Range[] {
  const doc = root.ownerDocument
  const reach = doc.defaultView?.innerHeight ?? 0
  const caret = doc.getSelection()
  const typing = caret?.isCollapsed ? caret.focusNode : null
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      const element = node as Element
      if (element.matches(SKIP)) return NodeFilter.FILTER_REJECT
      // only the page's blocks are measured: one rectangle each, not one per run of text
      if (element.parentElement?.classList.contains('doc-page')) {
        const box = element.getBoundingClientRect()
        if (box.bottom < -reach || box.top > 2 * reach) return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_SKIP
    },
  })
  const ranges: Range[] = []
  for (let node = walker.nextNode(); node && ranges.length < MOST; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    for (const { word, start, end } of words(text)) {
      if (node === typing && caret!.focusOffset >= start && caret!.focusOffset <= end) continue
      if (!verdict(word)) continue
      const range = doc.createRange()
      range.setStart(node, start)
      range.setEnd(node, end)
      ranges.push(range)
      if (ranges.length >= MOST) break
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
  const draw = () => highlights.set(SPELL_HIGHLIGHT, new Highlight(...misspelledRanges(root)))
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
  void hearLanguages()
  draw()
  return () => {
    clearTimeout(timer)
    observer.disconnect()
    view.removeEventListener('scroll', later, { capture: true })
    view.removeEventListener('resize', later)
    root.ownerDocument.removeEventListener('selectionchange', later)
    redraws.delete(later)
    highlights.delete(SPELL_HIGHLIGHT)
  }
}

function respell(): void {
  verdicts.clear()
  for (const redraw of redraws) redraw()
}

/** The misspelled word at a text position, when an open, editable editor holds it. */
export function spellTargetAt(node: Node | null, offset: number): SpellTarget | null {
  if (!app() || node?.nodeType !== Node.TEXT_NODE) return null
  const hit = [...words(node.nodeValue ?? '')].find((w) => offset >= w.start && offset <= w.end)
  const suggestions = hit && verdict(hit.word)
  const holder = node.parentElement?.closest('.ProseMirror') as { editor?: Editor } | null
  const editor = holder?.editor
  if (!hit || !suggestions || !editor || editor.isDestroyed || !editor.isEditable) return null
  // text an editor draws but does not hold (a header shown in the body) maps to no word there
  try {
    const from = editor.view.posAtDOM(node, hit.start)
    const to = editor.view.posAtDOM(node, hit.end)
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
  editor.view.dispatch(editor.state.tr.insertText(suggestion, from, to))
}

export async function addToDictionary(word: string): Promise<void> {
  await app()?.invoke('spell_add_word', { word })
  respell()
}

async function hearLanguages(): Promise<void> {
  languages = ((await app()
    ?.invoke('spell_languages')
    .catch(() => null)) ?? null) as SpellLanguages | null
}

/** The checker's languages, as heard when the lines started or a language changed. */
export const spellLanguages = (): SpellLanguages | null => languages

export async function toggleSpellLanguage(code: string): Promise<void> {
  const active = languages?.active ?? []
  const wanted = active.includes(code) ? active.filter((c) => c !== code) : [...active, code]
  languages = (await app()?.invoke('spell_set_languages', { languages: wanted })) as SpellLanguages
  respell()
}
