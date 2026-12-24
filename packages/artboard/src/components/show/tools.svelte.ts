// SPDX-License-Identifier: Apache-2.0
// Slide show tools (docs/spec/editors.md, Slide show tools): the pen, the laser pointer
// and a black or white screen, shared by Present, presenter view and the audience window.
import { letterKey } from '@gladoffice/ui/letter-key'

type ShowTool = 'arrow' | 'pen' | 'laser'

export type ShowMove = 'next' | 'previous' | 'first' | 'last' | 'end' | 'pause' | 'hidden'
/** the letter keys, only without Ctrl, ⌘ or Alt: N and P move, S and + pause, H a hidden slide */
const LETTERS: Record<string, ShowMove> = {
  n: 'next',
  p: 'previous',
  s: 'pause',
  '+': 'pause',
  h: 'hidden',
}

/**
 * PowerPoint's keys that move through a show, also in presenter view; null for others.
 * `plain`: no Ctrl, ⌘ or Alt is held (the letter keys need it).
 */
export function showMove(key: string, plain = true): ShowMove | null {
  if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) return 'next'
  if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) return 'previous'
  if (plain && LETTERS[key.toLowerCase()]) return LETTERS[key.toLowerCase()]!
  return key === 'Home' ? 'first' : key === 'End' ? 'last' : key === 'Escape' ? 'end' : null
}

export class ShowTools {
  tool = $state<ShowTool>('arrow')
  /** a black or white screen hides the slide (PowerPoint's B and W) */
  screen = $state<'none' | 'black' | 'white'>('none')
  /** pen strokes per page id: SVG path data in page px (kept for the show only) */
  ink = $state<Record<string, string[]>>({})
  /** the laser dot in page px, on the page it points at */
  laser = $state<{ page: string; x: number; y: number } | null>(null)

  toggleScreen(screen: 'black' | 'white') {
    this.screen = this.screen === screen ? 'none' : screen
  }
  use(tool: ShowTool) {
    this.tool = this.tool === tool ? 'arrow' : tool
    if (this.tool !== 'laser') this.laser = null
  }
  erase(page: string) {
    const { [page]: _gone, ...rest } = this.ink
    this.ink = rest
  }
  addStroke(page: string, d: string) {
    this.ink = { ...this.ink, [page]: [...(this.ink[page] ?? []), d] }
  }

  /**
   * PowerPoint's slide show keys: B or . black screen, W or , white screen, Ctrl/⌘+P
   * pen, Ctrl/⌘+L laser, Ctrl/⌘+A arrow, E erase the slide's ink, Esc puts the pen
   * down. True when the key was one of these (the caller stops it).
   */
  key(e: KeyboardEvent, page: string): boolean {
    const mod = e.ctrlKey || e.metaKey
    const k = letterKey(e)
    if (mod && !e.altKey && !e.shiftKey && (k === 'p' || k === 'l' || k === 'a')) {
      if (k === 'a') this.use('arrow')
      else this.use(k === 'p' ? 'pen' : 'laser')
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
