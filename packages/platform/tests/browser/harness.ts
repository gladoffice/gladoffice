// SPDX-License-Identifier: Apache-2.0
import { createPlatform, IndexedDbStorage } from '../../src/index'
import type { BrowserFileHandle, OfficeFile, Platform } from '../../src/index'

const database =
  new URL(location.href).searchParams.get('database') ?? 'gladoffice-platform-browser-test'
const storage = new IndexedDbStorage(database)
const platform = createPlatform({ storage, pickers: () => ({}) })
const status = document.getElementById('status')!
const state: { platform: Platform; file?: OfficeFile; error?: string } = { platform }
window.gladofficeTest = {
  state,
  makeNativePlatform: (handle) =>
    createPlatform({ storage, pickers: () => ({ showSaveFilePicker: async () => handle }) }),
  makePlatform: () => createPlatform({ storage, pickers: () => ({}) }),
}
document.getElementById('open')!.addEventListener('click', async () => {
  try {
    const [file] = await platform.files.open({ multiple: false })
    if (file) {
      state.file = file
      status.textContent = `Opened ${file.name}`
    } else status.textContent = 'Cancelled'
  } catch (error) {
    state.error = String(error)
    status.textContent = state.error
  }
})
document.getElementById('save')!.addEventListener('click', async () => {
  if (!state.file) return
  try {
    state.file = await platform.files.save(state.file, { saveAs: true })
    status.textContent = `Saved via ${platform.files.lastSaveResult(state.file.id)?.method}`
  } catch (error) {
    state.error = String(error)
    status.textContent = state.error
  }
})
status.textContent = 'Ready'

declare global {
  interface Window {
    gladofficeTest: {
      state: { platform: Platform; file?: OfficeFile; error?: string }
      makeNativePlatform(handle: BrowserFileHandle): Platform
      makePlatform(): Platform
    }
  }
}
