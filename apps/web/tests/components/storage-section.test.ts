// SPDX-License-Identifier: Apache-2.0
// The Install dialog's Storage (docs/spec/shell.md, Install › Storage): the used size, the
// breakdown of the offline caches and a line under each button.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import type { StorageStore } from '../../src/components/StorageSection.svelte'

const elsewhere = vi.hoisted(() => ({ unsaved: false, fails: false }))
vi.mock('../../src/lib/workspace/file-lock', () => ({
  unsavedInOtherWindows: async () => {
    if (elsewhere.fails) throw new Error('recovery copies unreadable')
    return elsewhere.unsaved
  },
}))

// the shell's theme code reads a media query when it loads
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia

const { default: StorageSection } = await import('../../src/components/StorageSection.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const MB = 1024 * 1024
const store = (measured: Awaited<ReturnType<StorageStore['measure']>>): StorageStore => ({
  measure: async () => measured,
  clearDownloads: async () => '',
  clearAll: async () => {},
  downloadsLabel: (size) => (size ? `Clear offline downloads (about ${size})` : 'Clear'),
  downloadsNote: 'Everything downloaded for offline use goes',
  clearAllNote: 'Also clears settings',
})
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await tick()
  flushSync()
}

it('Storage shows the used size, the breakdown without empty parts and an explanation under each button', async () => {
  component = mount(StorageSection, {
    target: document.body,
    props: {
      store: store({
        used: 300 * MB,
        downloads: 250 * MB,
        parts: [
          { label: 'App & editors', bytes: 200 * MB },
          { label: 'Templates, pictures & fonts', bytes: 0 },
          { label: 'Tool files', bytes: 50 * MB },
        ],
      }),
    },
  })
  await settle()
  expect(document.querySelector('.install-storage-used')?.textContent).toBe('Used about 300 MB')
  expect(
    [...document.querySelectorAll('#install-storage-parts li')].map((li) => li.textContent),
  ).toEqual(['App & editors: about 200 MB', 'Tool files: about 50 MB'])
  const clearOffline = document.getElementById('install-clear-offline')!
  expect(clearOffline.textContent).toBe('Clear offline downloads (about 250 MB)')
  expect(clearOffline.getAttribute('aria-describedby')).toBe('install-clear-offline-note')
  expect(document.getElementById('install-clear-offline-note')?.textContent).toBe(
    'Everything downloaded for offline use goes',
  )
  const clearAll = document.getElementById('install-clear-all')!
  expect(clearAll.getAttribute('aria-describedby')).toBe('install-clear-all-note')
  expect(document.getElementById('install-clear-all-note')?.textContent).toBe(
    'Also clears settings',
  )
})

it('Clear all data says what it could not clear instead of failing silently', async () => {
  component = mount(StorageSection, {
    target: document.body,
    props: {
      store: {
        ...store({ used: 1 * MB, downloads: 0, parts: undefined }),
        clearAll: async () => {
          throw 'agent-work could not be deleted: Permission denied'
        },
      },
    },
  })
  await settle()
  document.getElementById('install-clear-all')!.click()
  await settle()
  document.getElementById('install-clear-all-confirm-button')!.click()
  // it first asks the other windows (a lazy module)
  await vi.waitFor(() => expect(document.getElementById('install-clear-all-error')).not.toBeNull())
  const error = document.getElementById('install-clear-all-error')
  expect(error?.getAttribute('role')).toBe('alert')
  expect(error?.textContent).toBe(
    'Some data could not be cleared: agent-work could not be deleted: Permission denied',
  )
})

it('Clear all data refuses while another window has unsaved work', async () => {
  // that window's recovery copy would be deleted with the databases (shell.md, Install › Storage)
  elsewhere.unsaved = true
  let cleared = false
  component = mount(StorageSection, {
    target: document.body,
    props: {
      store: {
        ...store({ used: 1 * MB, downloads: 0, parts: undefined }),
        clearAll: async () => void (cleared = true),
      },
    },
  })
  try {
    await settle()
    document.getElementById('install-clear-all')!.click()
    await vi.waitFor(() =>
      expect(document.getElementById('install-clear-all-unsaved')).not.toBeNull(),
    )
    expect(document.getElementById('install-clear-all-confirm-button')).toBeNull()
    expect(cleared).toBe(false)
  } finally {
    elsewhere.unsaved = false
  }
})

it('Clear all data refuses with unsaved changes in this window and offers no confirm button', async () => {
  const { Tab, workspace } = await import('../../src/lib/workspace.svelte')
  workspace.tabs.push(new Tab('t-dirty', 'docs', 'Report.docx', undefined, false))
  const tab = workspace.tabs[workspace.tabs.length - 1]!
  let cleared = false
  component = mount(StorageSection, {
    target: document.body,
    props: {
      store: {
        ...store({ used: 1 * MB, downloads: 0, parts: undefined }),
        clearAll: async () => void (cleared = true),
      },
    },
  })
  try {
    await settle()
    document.getElementById('install-clear-all')!.click()
    await vi.waitFor(() =>
      expect(document.getElementById('install-clear-all-confirm-button')).not.toBeNull(),
    )
    // an edit made while the confirmation is open takes the button away at once
    tab.dirty = true
    flushSync()
    expect(document.getElementById('install-clear-all-unsaved')?.textContent).toContain(
      'Save or close them first',
    )
    expect(document.getElementById('install-clear-all-confirm-button')).toBeNull()
    expect(cleared).toBe(false)
  } finally {
    workspace.tabs.splice(workspace.tabs.indexOf(tab), 1)
  }
})

it('Clear all data asks the other windows again on confirm and refuses when one has unsaved work by then', async () => {
  let cleared = false
  component = mount(StorageSection, {
    target: document.body,
    props: {
      store: {
        ...store({ used: 1 * MB, downloads: 0, parts: undefined }),
        clearAll: async () => void (cleared = true),
      },
    },
  })
  try {
    await settle()
    document.getElementById('install-clear-all')!.click()
    await vi.waitFor(() =>
      expect(document.getElementById('install-clear-all-confirm-button')).not.toBeNull(),
    )
    // another window gets an unsaved edit after the confirmation opened
    elsewhere.unsaved = true
    document.getElementById('install-clear-all-confirm-button')!.click()
    await vi.waitFor(() =>
      expect(document.getElementById('install-clear-all-unsaved')).not.toBeNull(),
    )
    expect(document.getElementById('install-clear-all-confirm-button')).toBeNull()
    expect(cleared).toBe(false)
  } finally {
    elsewhere.unsaved = false
  }
})

it('Clear all data stays refused when the other windows cannot be asked', async () => {
  elsewhere.fails = true
  component = mount(StorageSection, {
    target: document.body,
    props: { store: store({ used: 1 * MB, downloads: 0, parts: undefined }) },
  })
  try {
    await settle()
    document.getElementById('install-clear-all')!.click()
    await vi.waitFor(() =>
      expect(document.getElementById('install-clear-all-check-failed')?.textContent).toContain(
        'recovery copies unreadable',
      ),
    )
    expect(document.getElementById('install-clear-all-confirm-button')).toBeNull()
  } finally {
    elsewhere.fails = false
  }
})

it('without the Cache API Storage shows no breakdown', async () => {
  component = mount(StorageSection, {
    target: document.body,
    props: { store: store({ used: 300 * MB, downloads: 0, parts: undefined }) },
  })
  await settle()
  expect(document.getElementById('install-storage-parts')).toBeNull()
  expect(document.getElementById('install-clear-offline')).not.toBeNull()
})
