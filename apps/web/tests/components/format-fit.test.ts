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
    const a = bubble('a', [40, 90, 30])
    const b = bubble('b', [50, 110, 60])
    expect(instances).toBe(1)
    expect(observe).toHaveBeenCalledTimes(2)
    callback!(
      [a.list, b.list].map((target) => ({ target }) as unknown as ResizeObserverEntry),
      {} as ResizeObserver,
    )
    expect(log.indexOf('write a')).toBeGreaterThan(log.lastIndexOf('read b'))
    expect(a.lines.style.getPropertyValue('--format-line-width')).toBe('90px')
    expect(b.lines.style.getPropertyValue('--format-line-width')).toBe('110px')
    a.action.destroy()
    expect(unobserve).toHaveBeenCalledWith(a.list)
    vi.unstubAllGlobals()
  })
})
