// SPDX-License-Identifier: Apache-2.0
import { platform, type EditorHandle, type OfficeFile } from '@gladoffice/platform'
const modules = {
  docs: () => import('../../src/web/index'),
  markdown: () => import('../../../markdown/src/web/index'),
  html: () => import('../../../html/src/web/index'),
}
let handle: EditorHandle | undefined
const dirty: boolean[] = []
const calls = { save: 0, open: 0 }
const harness = {
  dirty,
  calls,
  async open(kind: keyof typeof modules, text?: string, bytes?: number[], name?: string) {
    handle?.dispose()
    const file: OfficeFile | undefined =
      text === undefined && bytes === undefined
        ? undefined
        : {
            id: 'browser-contract-file',
            name:
              name ?? `Fixture.${kind === 'docs' ? 'docx' : kind === 'markdown' ? 'md' : 'html'}`,
            bytes: bytes ? new Uint8Array(bytes) : new TextEncoder().encode(text),
            mimeType: name?.endsWith('.txt')
              ? 'text/plain'
              : kind === 'docs'
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : `text/${kind}`,
            lastModified: 12345,
          }
    const module = await modules[kind]()
    handle = await module.mountEditor(document.getElementById('root')!, {
      file,
      platform: {
        ...platform,
        files: {
          ...platform.files,
          async save() {
            calls.save++
            throw new Error('Serialization opened a save picker')
          },
          async open() {
            calls.open++
            throw new Error('Serialization opened a file picker')
          },
        },
      },
      onDirty(value) {
        dirty.push(value)
      },
      onTitle(title) {
        document.title = title
      },
    })
  },
  async save() {
    const file = await handle!.save()
    return {
      ...file,
      bytes: [...file.bytes],
      text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.bytes),
    }
  },
  async fixtureDocx() {
    const { buildKitchenSinkDocx } =
      await import('../../../../packages/docx-engine/tests/helpers/build-docx')
    return [...(await buildKitchenSinkDocx())]
  },
  async zipEntries(bytes: number[]) {
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(new Uint8Array(bytes))
    const entries: Record<string, number[]> = {}
    for (const [name, entry] of Object.entries(zip.files)) {
      if (!entry.dir) entries[name] = [...(await entry.async('uint8array'))]
    }
    return entries
  },
  async blankDocx() {
    const { buildBlankDocx } = await import('@gladoffice/docx-engine')
    return [...(await buildBlankDocx())]
  },
  async readDocx(bytes: number[]) {
    const { parseDocx } = await import('@gladoffice/docx-engine')
    return JSON.stringify((await parseDocx(new Uint8Array(bytes))).blocks)
  },
}
Object.assign(window, { harness })
