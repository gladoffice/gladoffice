// SPDX-License-Identifier: Apache-2.0
// The Install dialog's comparison, sizes and full offline download (docs/spec/shell.md, Install).
import { describe, expect, it } from 'vitest'
import {
  COLUMNS,
  DESKTOP_DOWNLOADS,
  desktopLinks,
  desktopOrder,
  FEATURE_ROWS,
  fullDownload,
  needsMeteredConfirm,
  planSizes,
  readOfflineMode,
  roundedMegabytes,
  shownColumns,
  writeOfflineMode,
  type OfflinePlan,
} from '../src/install-offer'

const MB = 1024 * 1024

describe('Install dialog', () => {
  it("the desktop downloads put the visitor's own system first", () => {
    expect(desktopOrder('windows')).toEqual(['windows', 'linux', 'macos'])
    expect(desktopOrder('macos')).toEqual(['macos', 'linux', 'windows'])
    expect(desktopOrder('linux')).toEqual(['linux', 'windows', 'macos'])
    // a phone, ChromeOS or an unknown system keeps the default order
    for (const system of ['android', 'ios', 'chromeos', 'other'] as const)
      expect(desktopOrder(system)).toEqual(['linux', 'windows', 'macos'])
  })

  it('the desktop downloads come from the latest GitHub release under fixed names', () => {
    expect(DESKTOP_DOWNLOADS.base).toBe(
      'https://github.com/gladoffice/gladoffice/releases/latest/download/',
    )
    expect(desktopLinks('linux')).toEqual([
      {
        format: 'AppImage',
        href: 'https://github.com/gladoffice/gladoffice/releases/latest/download/GladOffice-linux-x86_64.AppImage',
      },
      {
        format: '.deb',
        href: 'https://github.com/gladoffice/gladoffice/releases/latest/download/GladOffice-linux-amd64.deb',
      },
    ])
    expect(desktopLinks('windows').map(({ href }) => href.split('/').pop())).toEqual([
      'GladOffice-windows-x64-setup.exe',
    ])
    // macOS comes in Beta
    expect(desktopLinks('macos')).toEqual([])
    // no version in a name, so "latest" always resolves
    for (const system of ['linux', 'windows'] as const)
      for (const { href } of desktopLinks(system)) expect(href).not.toMatch(/\d+\.\d+\.\d+/)
  })

  it('the table hides the phone column until a phone app ships', () => {
    expect(COLUMNS.map(({ id }) => id)).toContain('phone')
    expect(shownColumns()).toEqual(['desktop', 'full', 'light'])
    // every row marks every column, the phone's included
    for (const row of FEATURE_ROWS)
      expect(Object.keys(row.marks).sort()).toEqual(['desktop', 'full', 'light', 'phone'])
    const marks = Object.fromEntries(FEATURE_ROWS.map((row) => [row.id, row.marks]))
    expect(marks.editors).toMatchObject({ desktop: 'offline', full: 'offline', light: 'offline' })
    for (const id of ['oldFormats', 'ocr', 'cutout'])
      expect(marks[id]).toMatchObject({ desktop: 'offline', full: 'offline', light: 'onUse' })
    expect(marks.libraries).toMatchObject({ desktop: 'onUse', full: 'onUse', light: 'onUse' })
  })

  it('rounds the install sizes', () => {
    expect(roundedMegabytes(0.2 * MB)).toBe(1)
    expect(roundedMegabytes(7.4 * MB)).toBe(7)
    expect(roundedMegabytes(48.9 * MB)).toBe(50)
    expect(roundedMegabytes(52.4 * MB)).toBe(50)
    expect(roundedMegabytes(186 * MB)).toBe(190)
    expect(roundedMegabytes(194.9 * MB)).toBe(190)
  })
})

const plan: OfflinePlan = {
  light: 50 * MB,
  files: [
    { path: 'convert/manifest.json', bytes: 1000 },
    { path: 'convert/writer.1/wasm.0.abc.gz', bytes: 100 * MB },
    { path: 'pdf/tessdata/f00/eng.traineddata.gz', bytes: 20 * MB },
    { path: 'cutout/c0ffee/u2netp_fp16.onnx', bytes: 20 * MB - 1000 },
  ],
}

describe('full offline download', () => {
  it('computes the light and full sizes from the offline plan', () => {
    expect(planSizes(plan)).toEqual({ light: 50 * MB, full: 190 * MB })
    expect(planSizes({ light: 10, files: [] })).toEqual({ light: 10, full: 10 })
  })

  it('the full download skips files already held and counts them as done', () => {
    const held = new Set(['convert/writer.1/wasm.0.abc.gz', 'convert/manifest.json'])
    const next = fullDownload(plan, (path) => held.has(path))
    expect(next.files.map(({ path }) => path)).toEqual([
      'pdf/tessdata/f00/eng.traineddata.gz',
      'cutout/c0ffee/u2netp_fp16.onnx',
    ])
    expect(next.total).toBe(140 * MB)
    expect(next.done).toBe(100 * MB + 1000)
    // everything held: nothing left
    expect(fullDownload(plan, () => true).files).toEqual([])
  })

  it('a metered connection needs a confirmation before the full download', () => {
    expect(needsMeteredConfirm({ metered: true, confirmed: false })).toBe(true)
    expect(needsMeteredConfirm({ metered: true, confirmed: true })).toBe(false)
    expect(needsMeteredConfirm({ metered: false, confirmed: false })).toBe(false)
  })

  it('the offline choice survives blocked storage', () => {
    const items = new Map<string, string>()
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
    expect(readOfflineMode(storage)).toBe('light')
    writeOfflineMode(storage, 'full')
    expect(items.get('gladoffice.shell.offlineMode')).toBe('full')
    expect(readOfflineMode(storage)).toBe('full')
    items.set('gladoffice.shell.offlineMode', 'nonsense')
    expect(readOfflineMode(storage)).toBe('light')
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('SecurityError')
      },
    }
    expect(readOfflineMode(blocked)).toBe('light')
    expect(() => writeOfflineMode(blocked, 'full')).not.toThrow()
    expect(readOfflineMode(undefined)).toBe('light')
  })
})
