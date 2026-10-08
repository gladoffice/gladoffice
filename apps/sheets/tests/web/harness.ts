// SPDX-License-Identifier: Apache-2.0
import { platform, type EditorContext, type EditorHandle } from '@gladoffice/platform'

interface EditorModule {
  mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle>
}
// Keep renderer compiler options isolated: Vite resolves these lazy runtime
// entries, while Sheets' stricter TypeScript project does not ingest Slides.
const entries = import.meta.glob<EditorModule>([
  '../../src/web/index.ts',
  '../../../slides/src/web/index.ts',
])
const mode = new URL(location.href).searchParams.get('editor') ?? 'sheets'
const load =
  entries[mode === 'slides' ? '../../../slides/src/web/index.ts' : '../../src/web/index.ts']
if (!load) throw new Error('Editor entry is unavailable.')
const kind = await load()
const container = document.getElementById('root')!
const file = await platform.files.get(new URL(location.href).searchParams.get('file') ?? '')
const handle = await kind.mountEditor(container, {
  platform,
  lang: 'en',
  ...(file ? { file } : {}),
  onDirty: (dirty) => {
    document.documentElement.dataset.dirty = String(dirty)
  },
  onTitle: (title) => {
    document.title = title
  },
})
Object.assign(window, { gladofficeTestHandle: handle, gladofficeTestPlatform: platform })
document.documentElement.dataset.ready = 'true'
window.addEventListener('gladoffice-save-request', async () => {
  const result = await handle.save()
  Object.assign(window, { gladofficeTestSaved: result })
})
