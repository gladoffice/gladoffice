// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { firstLineWidth, fitFormats } from '../../src/format-fit'

describe('format bubble fit', () => {
  it('format bubble fit ends at the last extension on the first line', () => {
    const items = [
      { top: 10, right: 140 },
      { top: 10, right: 172.5 },
      { top: 10.4, right: 201.25 },
      { top: 24, right: 130 },
      { top: 24, right: 190 },
    ]
    expect(firstLineWidth(100, items)).toBe(101.25)
    expect(firstLineWidth(100, items.slice(0, 1))).toBe(40)
    expect(firstLineWidth(100, [])).toBe(0)
  })

  it('format bubbles share one observer that reads every list before writing any width', () => {
    const observe = vi.fn()
    const unobserve = vi.fn()
    let callback: ResizeObserverCallback | undefined
    let instances = 0
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(fn: ResizeObserverCallback) {
          callback = fn
          instances++
        }
        observe = observe
        unobserve = unobserve
        disconnect() {}
      },
    )
    const log: string[] = []
    const bubble = (name: string, rights: number[]) => {
      const lines = document.createElement('span')
      const list = document.createElement('span')
      lines.append(list)
      const rect = (box: Partial<DOMRect>) => () => {
        log.push(`read ${name}`)
        return box as DOMRect
      }
      list.getBoundingClientRect = rect({ left: 0 })
      Object.defineProperty(list, 'clientWidth', { value: 200 })
      rights.forEach((right, index) => {
        const item = document.createElement('span')
        item.getBoundingClientRect = rect({ top: index < 2 ? 0 : 14, right })
        list.append(item)
      })
      const set = lines.style.setProperty.bind(lines.style)
      lines.style.setProperty = (key: string, value: string | null) => {
        log.push(`write ${name}`)
        set(key, value)
      }
      return { lines, list, action: fitFormats(list)! }
    }
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    const a = bubble('a', [40, 90, 30])
    const b = bubble('b', [50, 110, 60])
    expect(instances).toBe(1)
    expect(observe).toHaveBeenCalledTimes(2)
    callback!(
      [a.list, b.list].map((target) => ({ target }) as unknown as ResizeObserverEntry),
      {} as ResizeObserver,
    )
    for (const frame of frames.splice(0)) frame(0)
    expect(log.indexOf('write a')).toBeGreaterThan(log.lastIndexOf('read b'))
    expect(a.lines.style.getPropertyValue('--format-line-width')).toBe('90px')
    expect(b.lines.style.getPropertyValue('--format-line-width')).toBe('110px')
    a.action.destroy()
    expect(unobserve).toHaveBeenCalledWith(a.list)
    vi.unstubAllGlobals()
  })

  it('format bubbles measure in the frame after their observer reports', async () => {
    // a fresh module: its one observer is made by the stand-in below
    vi.resetModules()
    const fresh = await import('../../src/format-fit')
    let callback: ResizeObserverCallback | undefined
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(fn: ResizeObserverCallback) {
          callback = fn
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    const lines = document.createElement('span')
    const list = document.createElement('span')
    lines.append(list)
    let reads = 0
    list.getBoundingClientRect = () => (reads++, { left: 0 }) as DOMRect
    Object.defineProperty(list, 'clientWidth', { get: () => (reads++, 200) })
    const action = fresh.fitFormats(list)!
    callback!([{ target: list } as unknown as ResizeObserverEntry], {} as ResizeObserver)
    expect(reads).toBe(0)
    for (const frame of frames.splice(0)) frame(0)
    expect(reads).toBeGreaterThan(0)
    action.destroy()
    vi.unstubAllGlobals()
  })

  it('format bubbles fit again when a web font finishes loading', async () => {
    // a fresh module: it listens to the font set once, the stand-in below
    vi.resetModules()
    const fresh = await import('../../src/format-fit')
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const fonts = new EventTarget()
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
    const lines = document.createElement('span')
    const list = document.createElement('span')
    lines.append(list)
    list.getBoundingClientRect = () => ({ left: 0 }) as DOMRect
    Object.defineProperty(list, 'clientWidth', { value: 200 })
    let right = 60
    const item = document.createElement('span')
    item.getBoundingClientRect = () => ({ top: 0, right }) as DOMRect
    list.append(item)
    const action = fresh.fitFormats(list)!
    right = 72
    fonts.dispatchEvent(new Event('loadingdone'))
    expect(lines.style.getPropertyValue('--format-line-width')).toBe('72px')
    action.destroy()
    lines.style.removeProperty('--format-line-width')
    fonts.dispatchEvent(new Event('loadingdone'))
    expect(lines.style.getPropertyValue('--format-line-width')).toBe('')
    Reflect.deleteProperty(document, 'fonts')
    vi.unstubAllGlobals()
  })
})
