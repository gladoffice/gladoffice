// SPDX-License-Identifier: Apache-2.0
// svg_apply's importVector (docs/spec/svg-editor.md, Import of .ai and PDF; AI).
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { describe, expect, it } from 'vitest'
import { vectorDrawings } from '../io/vector-file'
import { testPdf, testPdfium } from '../io/vector-testing'
import { createBlankProject } from '../model/factories'
import { applySvgOps } from './svg-ops'
import type { VectorReader } from './vector-op'

const dataUrl = (bytes: Uint8Array) => bytesToDataUrl(bytes, 'application/octet-stream')
const read: VectorReader = async (bytes, name, pages) =>
  vectorDrawings(await testPdfium(), bytes, name, pages)

describe('importVector', () => {
  it('replaces the drawing with the page asked for, keeping its name; later ops edit it', async () => {
    const file = dataUrl(await testPdf('0 0 10 10 re f', '1 0 0 rg 0 0 50 50 re f'))
    const before = { ...createBlankProject(), name: 'Mine' }
    const result = await applySvgOps(
      before,
      [
        { op: 'importVector', file, page: 2 },
        { op: 'setArtboard', background: '#ffffff' },
      ],
      undefined,
      read,
    )
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.project.name).toBe('Mine')
    expect(result.project.width).toBe(200)
    const paths = Object.values(result.project.nodes).filter((n) => n.type === 'path')
    expect(JSON.stringify(paths)).toContain('#ff0000')
  })

  it('a file it cannot read, a missing page or no reader is a message, and nothing changes', async () => {
    const project = createBlankProject()
    const noPdf = dataUrl(
      await testPdf(
        'BT /F1 8 Tf 10 50 Td (This is an Adobe Illustrator File that was saved without PDF Content.) Tj ET',
      ),
    )
    const failure = async (op: Record<string, unknown>, reader?: VectorReader) => {
      const result = await applySvgOps(project, [op], undefined, reader)
      if (!('failure' in result)) throw new Error('applied')
      return result.failure
    }
    expect((await failure({ op: 'importVector', file: noPdf }, read)).error).toMatch(
      /without PDF content/i,
    )
    const one = dataUrl(await testPdf('0 0 10 10 re f'))
    expect((await failure({ op: 'importVector', file: one, page: 3 }, read)).error).toBe(
      'the file has no page 3',
    )
    expect((await failure({ op: 'importVector', file: one })).error).toMatch(/cannot read/)
    expect((await failure({ op: 'importVector', file: 'art.ai' }, read)).error).toMatch(
      /attachment:<index>/,
    )
  })
})
