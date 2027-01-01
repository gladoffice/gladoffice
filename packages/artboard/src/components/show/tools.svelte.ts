// SPDX-License-Identifier: Apache-2.0
// Slide show tools (docs/spec/editors.md, Slide show tools): the pen, the highlighter,
// the laser pointer
// and a black or white screen, shared by Present, presenter view and the audience window.
import { htmlDir } from '@gladoffice/i18n'
import { letterKey } from '@gladoffice/ui/letter-key'
import { locale } from '../../i18n'

type ShowTool = 'arrow' | 'pen' | 'highlighter' | 'laser'
/** SVG path data in page px, M and L only */
export interface ShowStroke {
  d: string
  highlighter?: true
}

export type ShowMove = 'next' | 'previous' | 'first' | 'last' | 'end' | 'pause' | 'hidden'
/** the letter keys, only without Ctrl, ⌘ or Alt: N and P move, S and + pause, H a hidden slide */
const LETTERS: Record<string, ShowMove> = {
  n: 'next',
  p: 'previous',
  s: 'pause',
  '+': 'pause',
  h: 'hidden',
}

/** with Ctrl or ⌘ */
const TOOLS: Record<string, ShowTool> = { a: 'arrow', p: 'pen', i: 'highlighter', l: 'laser' }

/** Enter or Space on a focused button is the button's, not the show's */
export const pressesButton = (e: KeyboardEvent): boolean =>
  (e.key === 'Enter' || e.key === ' ') && !!(e.target as Element | null)?.closest?.('button')

/**
 * PowerPoint's keys that move through a show, also in presenter view; null for others.
 */
export function showMove(e: KeyboardEvent): ShowMove | null {
  const { key } = e
  if (pressesButton(e)) return null
  // where the buttons' arrows point, which follow the interface
  const rtl = htmlDir(locale.current) === 'rtl'
  if (key === 'ArrowLeft' || key === 'ArrowRight')
    return (key === 'ArrowLeft') === rtl ? 'next' : 'previous'
  if (['ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) return 'next'
  if (['ArrowUp', 'PageUp', 'Backspace'].includes(key)) return 'previous'
  const letter = !(e.ctrlKey || e.metaKey || e.altKey) && LETTERS[letterKey(e)]
  if (letter) return letter
  return key === 'Home' ? 'first' : key === 'End' ? 'last' : key === 'Escape' ? 'end' : null
}

export class ShowTools {
  tool = $state<ShowTool>('arrow')
  /** a black or white screen hides the slide (PowerPoint's B and W) */
  screen = $state<'none' | 'black' | 'white'>('none')
  /** strokes per page id; the end of the show asks whether to keep them (keep-ink.ts) */
  ink = $state<Record<string, ShowStroke[]>>({})
  /** the laser dot in page px, on the page it points at */
  laser = $state<{ page: string; x: number; y: number } | null>(null)

  toggleScreen(screen: 'black' | 'white') {
    this.screen = this.screen === screen ? 'none' : screen
  }
  use(tool: ShowTool) {
    this.tool = this.tool === tool ? 'arrow' : tool
    if (this.tool !== 'laser') this.laser = null
  }
  /** the tool in hand before the phone pointed, while it does */
  #before: ShowTool | null = null
  /** the phone's laser, and with null the tool in hand again */
  point(at: { page: string; x: number; y: number } | null) {
    if (at) {
      this.#before ??= this.tool
      this.tool = 'laser'
    } else if (this.#before === null) return
    else {
      if (this.tool === 'laser') this.tool = this.#before
      this.#before = null
    }
    this.laser = at
  }
  erase(page: string) {
    const { [page]: _gone, ...rest } = this.ink
    this.ink = rest
  }
  addStroke(page: string, stroke: ShowStroke) {
    this.ink = { ...this.ink, [page]: [...(this.ink[page] ?? []), stroke] }
  }

  /**
   * PowerPoint's slide show keys: B or . black screen, W or , white screen, Ctrl/⌘+P
   * pen, Ctrl/⌘+I highlighter, Ctrl/⌘+L laser, Ctrl/⌘+A arrow, E erase the slide's ink, Esc puts the pen
   * down. True when the key was one of these (the caller stops it).
   */
  key(e: KeyboardEvent, page: string): boolean {
    const mod = e.ctrlKey || e.metaKey
    const k = letterKey(e)
    const tool = mod && !e.altKey && !e.shiftKey && TOOLS[k]
    if (tool) {
      this.use(tool)
      return true
    }
    if (mod || e.altKey) return false
    // any key brings a blanked screen back, as in PowerPoint
    if (this.screen !== 'none' && !['b', '.', 'w', ','].includes(k)) {
      this.screen = 'none'
      return e.key !== 'Escape'
    }
    if (k === 'b' || k === '.') this.toggleScreen('black')
    else if (k === 'w' || k === ',') this.toggleScreen('white')
    else if (k === 'e') this.erase(page)
    else if (e.key === 'Escape' && this.tool !== 'arrow') this.use('arrow')
    else return false
    return true
  }
}
