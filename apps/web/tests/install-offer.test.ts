// SPDX-License-Identifier: Apache-2.0
// The Install dialog's comparison, sizes and full offline download (docs/spec/shell.md, Install).
import { describe, expect, it } from 'vitest'
import {
  COLUMNS,
  DESKTOP_DOWNLOADS,
  DESKTOP_RELEASES,
  desktopLinks,
  desktopOrder,
  desktopSystems,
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

  it('the desktop downloads come from the release that shipped each system, under fixed names', () => {
    const shipped = { linux: 'v1.0.0-alpha.2', windows: 'v1.0.0-alpha.3', macos: null }
    expect(DESKTOP_DOWNLOADS.base).toBe(
      'https://github.com/gladoffice/gladoffice/releases/download/',
    )
    expect(desktopLinks('linux', shipped)).toEqual([
      {
        format: '.deb',
        href: 'https://github.com/gladoffice/gladoffice/releases/download/v1.0.0-alpha.2/GladOffice-linux-amd64.deb',
      },
      {
        format: 'AppImage',
        href: 'https://github.com/gladoffice/gladoffice/releases/download/v1.0.0-alpha.2/GladOffice-linux-x86_64.AppImage',
      },
    ])
    expect(desktopLinks('windows', shipped)).toEqual([
      {
        format: '.exe',
        href: 'https://github.com/gladoffice/gladoffice/releases/download/v1.0.0-alpha.3/GladOffice-windows-x64-setup.exe',
      },
    ])
    // the names carry no version: only the tag differs between releases
    for (const system of ['linux', 'windows', 'macos'] as const)
      for (const { asset } of DESKTOP_DOWNLOADS[system]) expect(asset).not.toMatch(/\d+\.\d+\.\d+/)
    // macOS only once a release carries it
    expect(desktopLinks('macos', shipped)).toEqual([])
    expect(desktopLinks('macos', { ...shipped, macos: 'v1.0.0-alpha.3' })).toEqual([
      {
        format: '.dmg',
        href: 'https://github.com/gladoffice/gladoffice/releases/download/v1.0.0-alpha.3/GladOffice-macos-arm64.dmg',
      },
    ])
  })

  it('the dialog offers only the desktop systems that have shipped, and no Desktop column before any', () => {
    const none = { linux: null, windows: null, macos: null }
    // the web app goes live before any desktop release (owner's release order, 2026-12-14)
    for (const system of ['linux', 'windows', 'macos'] as const)
      expect(desktopLinks(system, none)).toEqual([])
    expect(desktopSystems('windows', none)).toEqual([])
    expect(shownColumns(none)).toEqual(['full', 'light'])
    // Linux first, then Windows: a visitor on Windows sees only Linux until Windows ships
    const linux = { ...none, linux: 'v1.0.0-alpha.2' }
    expect(desktopSystems('windows', linux)).toEqual(['linux'])
    expect(shownColumns(linux)).toEqual(['desktop', 'full', 'light'])
    const both = { ...linux, windows: 'v1.0.0-alpha.3' }
    expect(desktopSystems('windows', both)).toEqual(['windows', 'linux'])
  })

  it('desktop-releases.json names a release tag or null for each desktop system', () => {
    expect(Object.keys(DESKTOP_RELEASES).sort()).toEqual(['linux', 'macos', 'windows'])
    for (const tag of Object.values(DESKTOP_RELEASES))
      if (tag !== null) expect(tag).toMatch(/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/)
  })

  it('the table hides the phone column until a phone app ships', () => {
    expect(COLUMNS.map(({ id }) => id)).toContain('phone')
    expect(shownColumns({ linux: 'v1.0.0-alpha.2', windows: null, macos: null })).toEqual([
      'desktop',
      'full',
      'light',
    ])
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
