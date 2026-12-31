// SPDX-License-Identifier: Apache-2.0
// A package folder whose drive is late, with the real `.gladdoc` format (docs/spec/gladdoc.md,
// Ownership): a listing is whole or it failed, so nothing half read is opened or saved.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { docxToGladdoc } from '@gladoffice/gladdoc'
import { createPlatform } from '@gladoffice/platform'
import {
  fsaDirectory,
  packPackage,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
} from '@gladoffice/platform/package-folder'
import { setPackageFormats } from '@gladoffice/platform/package-formats'
import { PACKAGE_FORMATS } from '../src/package-formats'
import { fsaHandle } from '../../../packages/platform/tests/fsa-memory'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'

setPackageFormats(async () => PACKAGE_FORMATS)

const source = new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)
const files = docxToGladdoc(new Uint8Array(readFileSync(source)))
const names = [...files.keys()].sort()
const text = (bytes?: Uint8Array) => new TextDecoder().decode(bytes)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** what `work` gives, the clock running until then */
async function settled<T>(work: Promise<T>): Promise<T> {
  let open = true
  const done = work.finally(() => (open = false))
  done.catch(() => {})
  while (open) await vi.advanceTimersByTimeAsync(100)
  return done
}

/** the document changed on disk since it was opened, the manifest's content 4 s late `late` times */
async function changed(late: number) {
  const folder = fsaHandle('Report.gladdoc')
  const dir = fsaDirectory(folder)
  await writePackageFolder(dir, new Map(files))
  const storage = new MemoryStorage()
  const [opened] = await createPlatform({ storage }).files.openHandles([folder])
  const theirs = text(files.get('document.json')).replace('Styles and headings', 'CHANGED')
  await dir.write('document.json', new TextEncoder().encode(theirs))
  const { getFileHandle } = folder
  const drive = { late }
  folder.getFileHandle = async (name, options) => {
    const handle = await getFileHandle(name, options)
    if (name !== 'document.json') return handle
    const getFile = async () => {
      const file = await handle.getFile()
      const stream = file.stream.bind(file)
      file.stream = () => {
        if (drive.late-- <= 0) return stream()
        return new ReadableStream({
          async start(controller) {
            await new Promise((resolve) => setTimeout(resolve, 4000))
            controller.close()
          },
        })
      }
      return file
    }
    return { ...handle, getFile }
  }
  return { id: opened!.id, dir, drive, platform: createPlatform({ storage }) }
}

it('a manifest that comes late never opens a folder half read, nor replaces its copy so', async () => {
  for (const late of [1, Infinity]) {
    const { id, platform } = await changed(late)
    const opened = await settled(platform.files.get(id, { ask: true }))
    expect([...unpackPackage(opened!.bytes).keys()].sort()).toEqual(names)
    const copy = await settled(platform.files.get(id))
    expect([...unpackPackage(copy!.bytes).keys()].sort()).toEqual(names)
  }
})

it('a Save after an open that fell back to the copy removes no file on disk', async () => {
  const { id, dir, drive, platform } = await changed(Infinity)
  const opened = (await settled(platform.files.get(id, { ask: true })))!
  expect(text(unpackPackage(opened.bytes).get('document.json'))).not.toContain('CHANGED')
  drive.late = 0
  const edited = unpackPackage(opened.bytes)
  const body = `${text(edited.get('text/document.gdt'))}\n`
  edited.set('text/document.gdt', new TextEncoder().encode(body))
  const mine = { ...opened, bytes: packPackage(edited) }
  await expect(settled(platform.files.save(mine, { base: opened.bytes }))).rejects.toMatchObject({
    code: 'changed-on-disk',
  })
  expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual(names)
  // the user's answer Replace
  await settled(platform.files.save(mine, { base: opened.bytes, replace: true }))
  expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual(names)
})
