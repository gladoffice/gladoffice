// SPDX-License-Identifier: Apache-2.0
// A .glad package for a test (docs/spec/editors/design.md, The .glad file): fields over a
// one-page document, saved by the editor's own writer.
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import type { ArtboardDocument } from '@gladoffice/artboard/types'

export const page = { id: 'p1', background: '#ffffff', elements: [] as object[] }

export const gladFile = (fields: object = {}): Promise<Uint8Array> =>
  writeGlad({
    schema: 4,
    id: 'test',
    name: 'Test',
    width: 1080,
    height: 1080,
    pages: [page],
    createdAt: 0,
    updatedAt: 0,
    ...fields,
  } as ArtboardDocument)
