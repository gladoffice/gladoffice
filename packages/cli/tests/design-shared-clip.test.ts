// SPDX-License-Identifier: Apache-2.0
// A long recording is one file that several scenes play (docs/spec/video.md, 15).
import { createContext, runInContext } from 'node:vm'
import { expect, it } from 'vitest'
import { createMedia } from '@gladoffice/artboard/media/media'
import { createDocument, createPage } from '@gladoffice/artboard/utils/factory'
import { documentMessages } from '../src/formats/design-render'

it("the browser's page gets a clip that several scenes play once, in pieces", () => {
  const src = `data:video/webm;base64,${'Ab3/'.repeat(9 * 1024 * 1024)}`
  const doc = createDocument({ name: 'Film "one"\\n', width: 1280, height: 720 })
  doc.pages = [0, 1, 2].map((k) => ({
    ...createPage(),
    elements: [{ ...createMedia({ kind: 'video', src, mimeType: 'video/webm' }), id: `m${k}` }],
  }))
  const messages = [...documentMessages(doc)]
  expect(messages.reduce((sum, { length }) => sum + length, 0)).toBeLessThan(src.length * 1.1)
  expect(Math.max(...messages.map(({ length }) => length))).toBeLessThan(33 * 1024 * 1024)
  const page = createContext({})
  for (const message of messages) runInContext(message, page)
  const made = runInContext('JSON.stringify(gladofficeDoc)', page) as string
  expect(made === JSON.stringify(doc)).toBe(true)
  expect(runInContext('typeof gladofficeFiles', page)).toBe('undefined')
})
