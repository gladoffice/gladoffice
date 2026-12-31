// SPDX-License-Identifier: Apache-2.0
// Settings › Back up in the dialog (docs/spec/shell.md, Settings › Back up).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, tick, unmount } from 'svelte'
import { strToU8 } from 'fflate'

const f = vi.hoisted(() => ({
  exported: [] as { name: string; mimeType: string; bytes: Uint8Array }[],
  applied: [] as string[][],
  restored: 0,
  /** ids of files the browser would have to ask for before it reads them */
  away: [] as string[],
}))
vi.mock('@gladoffice/platform', async (original) => {
  const real = await original<typeof import('@gladoffice/platform')>()
  return {
    ...real,
    platform: new Proxy(real.platform, {
      get: (target, key) =>
        key === 'app'
          ? undefined
          : key === 'files'
            ? { export: async (file: (typeof f.exported)[number]) => void f.exported.push(file) }
            : Reflect.get(target, key),
    }),
  }
})
const memory = vi.hoisted(() => ({ stored: new Map<string, unknown>(), blocked: false }))
vi.mock('../../src/settings/transfer-app', () => ({
  appHost: () => ({
    // as the app's host: storage read on use, which a browser that refuses it throws on
    get local() {
      if (memory.blocked) throw new DOMException('The operation is insecure.', 'SecurityError')
      return localStorage
    },
    settings: {
      get: async (key: string, fallback: unknown) =>
        memory.stored.has(key) ? memory.stored.get(key) : fallback,
      set: async (key: string, value: unknown) => void memory.stored.set(key, value),
    },
    recentFiles: async () => [
      { id: 'a', size: 1500 },
      ...f.away.map((id) => ({ id, size: 9000, away: true })),
    ],
    readFile: async (id: string) =>
      f.away.includes(id)
        ? undefined
        : {
            id,
            name: 'a.txt',
            mimeType: 'text/plain',
            lastModified: 1,
            bytes: new Uint8Array(1500),
          },
    recovery: async () => [],
    addFile: async () => `restored-${++f.restored}`,
    putRecovery: async () => void f.restored++,
    hasDocument: async () => false,
    newId: () => 'new',
  }),
  applyOnScreen: async (categories: string[]) => void f.applied.push([...categories]),
  showRestored: async () => {},
}))

const { default: SettingsBackup } = await import('../../src/components/SettingsBackup.svelte')
const { noticeText, notices } = await import('../../src/lib/notices.svelte')

let component: ReturnType<typeof mount> | undefined
beforeEach(() => {
  localStorage.clear()
  f.exported = []
  f.applied = []
  f.restored = 0
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
  await tick()
  flushSync()
}
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

it('exporting shows the size and importing lists the categories with the warning', async () => {
  localStorage.setItem('gladoffice.ui.theme', 'dark')
  localStorage.setItem('gladoffice.ai.configuration', 'secret')
  component = mount(SettingsBackup, { target: document.body })
  flushSync()
  expect(byId('settings-export-keys').textContent).toBe('AI provider keys are never exported.')
  // a JSON file without the documents
  fireEvent.click(byId('settings-export'))
  await vi.waitFor(() => expect(f.exported).toHaveLength(1))
  expect(f.exported[0]!.name).toMatch(/^gladoffice-settings-\d{4}-\d{2}-\d{2}\.json$/)
  const text = new TextDecoder().decode(f.exported[0]!.bytes)
  expect(JSON.parse(text).categories.appearance.local).toEqual({ 'gladoffice.ui.theme': 'dark' })
  expect(text).not.toContain('secret')
  // with the documents: their size first, then a zip
  fireEvent.click(byId('settings-export-documents'))
  await settle()
  expect(byId('settings-export-size').textContent).toBe('about 1.5 kB')
  fireEvent.click(byId('settings-export'))
  await vi.waitFor(() => expect(f.exported).toHaveLength(2))
  expect(f.exported[1]!.name).toMatch(/^gladoffice-backup-.*\.zip$/)
  expect(f.exported[1]!.bytes.slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]))

  // an invalid file is refused
  const picker = document.querySelector<HTMLInputElement>(
    '#settings-import + input[type=file], input[type=file]',
  )!
  const choose = async (bytes: Uint8Array) => {
    Object.defineProperty(picker, 'files', {
      configurable: true,
      value: [new File([bytes as Uint8Array<ArrayBuffer>], 'settings.json')],
    })
    fireEvent.change(picker)
    await new Promise((resolve) => setTimeout(resolve, 20))
    await settle()
  }
  await choose(strToU8('{"hello": 1}'))
  expect(byId('settings-import-invalid').textContent?.trim()).toBe(
    'This is not a GladOffice settings file.',
  )
  expect(byId('settings-import-panel')).toBeNull()

  // a settings file: its categories, all checked, and the warning
  await choose(f.exported[1]!.bytes)
  expect(byId('settings-import-invalid')).toBeNull()
  const panel = byId('settings-import-panel')
  const boxes = [...panel.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  expect(boxes.map((box) => box.closest('label')?.textContent)).toEqual([
    'Theme and language',
    'Documents stored in the file: 1',
  ])
  expect(boxes.every((box) => box.checked)).toBe(true)
  expect(byId('settings-import-warning').textContent).toBe(
    'This replaces your current settings for the checked categories.',
  )
  localStorage.setItem('gladoffice.ui.theme', 'light')
  fireEvent.click(byId('settings-import-apply'))
  await vi.waitFor(() => expect(f.restored).toBe(1))
  await settle()
  expect(localStorage.getItem('gladoffice.ui.theme')).toBe('dark')
  expect(f.applied).toEqual([['appearance']])
  expect(f.restored).toBe(1)
  expect(byId('settings-import-panel')).toBeNull()
})

it('a backup without some files says how many, and a whole one says nothing', async () => {
  notices.splice(0)
  component = mount(SettingsBackup, { target: document.body })
  flushSync()
  fireEvent.click(byId('settings-export-documents'))
  await settle()
  fireEvent.click(byId('settings-export'))
  await vi.waitFor(() => expect(f.exported).toHaveLength(1))
  await settle()
  expect(notices).toHaveLength(0)
  f.away = ['b', 'c']
  try {
    fireEvent.click(byId('settings-export'))
    await vi.waitFor(() => expect(notices).toHaveLength(1))
    expect(f.exported).toHaveLength(2)
    expect(notices[0]!.error).toBe(false)
    expect(noticeText(notices[0]!.message)).toMatch(/^Documents left out of the backup: 2\. /)
  } finally {
    f.away = []
    notices.splice(0)
  }
})

it('export says so when the browser refuses its storage', async () => {
  notices.splice(0)
  component = mount(SettingsBackup, { target: document.body })
  flushSync()
  memory.blocked = true
  try {
    fireEvent.click(byId('settings-export'))
    await vi.waitFor(() => expect(notices).toHaveLength(1))
    expect(f.exported).toHaveLength(0)
    expect(notices[0]!.error).toBe(true)
    expect(noticeText(notices[0]!.message)).toMatch(
      /^Browser storage is unavailable: .*The operation is insecure\.$/,
    )
  } finally {
    memory.blocked = false
    notices.splice(0)
  }
})
