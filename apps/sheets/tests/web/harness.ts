// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
const mode = new URL(location.href).searchParams.get('editor') ?? 'sheets'
const kind =
  mode === 'slides'
    ? await import('../../../slides/src/web/index')
    : await import('../../src/web/index')
const container = document.getElementById('root')!
const file = await platform.files.get(new URL(location.href).searchParams.get('file') ?? '')
const handle = await kind.mountEditor(container, {
  platform,
  ...(file ? { file } : {}),
  onDirty: (dirty) => (document.documentElement.dataset.dirty = String(dirty)),
  onTitle: (title) => (document.title = title),
})
Object.assign(window, { gladofficeTestHandle: handle, gladofficeTestPlatform: platform })
document.documentElement.dataset.ready = 'true'
window.addEventListener('gladoffice-save-request', async () => {
  const result = await handle.save()
  Object.assign(window, { gladofficeTestSaved: result })
})
