// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/music/editor.md, Selection: MusicXML from another application's clipboard is read by a
// module that loads with the first such paste.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import {
  CLIP_MIME,
  MUSICXML_CLIP_MIME,
  clipToMusicXml,
  copySelection,
} from '@gladoffice/music-core'
import { en } from '../src/strings'
import { open, score, setupEditor } from './editor-open'

const reader = vi.hoisted(() => ({ ready: Promise.resolve() as Promise<void>, loads: 0 }))
vi.mock('../src/import-score', async (original) => {
  const real = await original<typeof import('../src/import-score')>()
  return {
    ...real,
    clipFromMusicXml: (text: string) => {
      reader.loads++
      return real.clipFromMusicXml(text)
    },
  }
})
vi.mock('../src/clipboard', async (original) => {
  const real = await original<typeof import('../src/clipboard')>()
  return {
    ...real,
    // the reader arrives when the test says so
    readClip: (...args: Parameters<typeof real.readClip>) => {
      const clip = real.readClip(...args)
      return clip instanceof Promise ? reader.ready.then(() => clip) : clip
    },
  }
})
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()
beforeEach(() => {
  reader.ready = Promise.resolve()
  reader.loads = 0
})

/** Bar 1 of the test score (60 to 63) as another application's clipboard holds it. */
function musicXml(): string {
  const doc = score()
  const section = doc.sections[0]!.id
  return clipToMusicXml(copySelection(doc, { kind: 'bars', section, bar: 1, toBar: 1 }))
}

async function editor() {
  const { controller, host, surface } = await open()
  const section = controller.doc.sections[0]!.id
  const paste = (types: Record<string, string>) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const clipboardData = { getData: (type: string) => types[type] ?? '' }
    Object.defineProperty(event, 'clipboardData', { value: clipboardData })
    surface.dispatchEvent(event)
    flushSync()
    return event
  }
  const copy = () => {
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { setData: () => {} } })
    surface.dispatchEvent(event)
    flushSync()
  }
  const pitches = (bar: number) =>
    controller.doc.sections[0]!.bars[bar - 1]!.notes.melody!.map((note) => note.pitch)
  const at = (bar: number) => {
    controller.select({ section, bar, note: 1 })
    flushSync()
  }
  return { controller, host, paste, copy, pitches, at }
}

describe("the bar menu's Paste as new bars where the clipboard is refused", () => {
  const refused = () => Promise.reject(new DOMException('refused', 'NotAllowedError'))
  afterEach(() => void Reflect.deleteProperty(navigator, 'clipboard'))

  it('pastes the last copy, but never one that may be older than the clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: refused },
    })
    const { controller, host, at, copy } = await editor()
    const bars = () => controller.doc.sections[0]!.bars.length
    const fromMenu = () => {
      host
        .querySelector<HTMLElement>('.music-bar-number')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      flushSync()
      const items = [...host.querySelectorAll<HTMLElement>('.music-menu [role="menuitem"]')]
      items.find((item) => item.textContent === en.pasteAsNewBars)!.click()
    }
    const before = bars()
    at(1)
    copy()
    fromMenu()
    await vi.waitFor(() => expect(bars()).toBe(before + 1))
    // the focus was elsewhere, where something else may have been copied
    window.dispatchEvent(new Event('blur'))
    fromMenu()
    await vi.waitFor(() => expect(host.textContent).toContain(en.pasteNothing))
    expect(bars()).toBe(before + 1)
    at(1)
    copy()
    fromMenu()
    await vi.waitFor(() => expect(bars()).toBe(before + 2))
  })

  it('pastes no older copy where the clipboard is read and holds something else', async () => {
    const { menuClip } = await import('../src/clipboard')
    const doc = score()
    const section = doc.sections[0]!.id
    const clip = copySelection(doc, { kind: 'bars', section, bar: 1, toBar: 1 })
    const holds = (readText: () => Promise<string>) =>
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } })
    // MusicXML alone reads as no text
    for (const text of ['', 'a sentence']) {
      holds(async () => text)
      expect(await menuClip({ clip })).toBeUndefined()
    }
    holds(async () => JSON.stringify(clip))
    expect(await menuClip({})).toEqual(clip)
    // the browser's question took the focus, then the answer was no
    const last: Parameters<typeof menuClip>[0] = { clip }
    holds(() => {
      last.mayBeOlder = true
      return refused()
    })
    expect(await menuClip(last)).toBe(clip)
  })
})

describe('a paste of MusicXML from another application', () => {
  it('lands where the paste was made, though the selection moved while its reader loaded', async () => {
    let arrive = () => {}
    reader.ready = new Promise((resolve) => (arrive = resolve))
    const { paste, pitches, at } = await editor()
    at(2)
    expect(paste({ [MUSICXML_CLIP_MIME]: musicXml() }).defaultPrevented).toBe(true)
    expect(pitches(2)).toEqual([64, 65, 66, 67])
    at(3)
    arrive()
    await vi.waitFor(() => expect(pitches(2)).toEqual([60, 61, 62, 63]))
    expect(pitches(3)).toEqual([67, 68, 69, 70])
  })

  it('says so and changes nothing when its reader does not load', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { controller, host, paste, at } = await editor()
    const before = controller.revision
    reader.ready = Promise.reject(new Error('offline'))
    at(2)
    paste({ [MUSICXML_CLIP_MIME]: musicXml() })
    await vi.waitFor(() => expect(host.textContent).toContain('That change could not be made.'))
    expect(controller.revision).toBe(before)
  })

  it("leaves the reader alone for the editor's own clip, which pastes at once", async () => {
    const { paste, pitches, at } = await editor()
    const doc = score()
    const section = doc.sections[0]!.id
    const clip = copySelection(doc, { kind: 'bars', section, bar: 1, toBar: 1 })
    at(3)
    paste({ [CLIP_MIME]: JSON.stringify(clip), [MUSICXML_CLIP_MIME]: musicXml() })
    expect(pitches(3)).toEqual([60, 61, 62, 63])
    expect(reader.loads).toBe(0)
  })
})
