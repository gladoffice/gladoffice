// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Render. Node lays the print HTML out for real; the frame,
// the DOM capture and the picture encoder are stubbed (no browser here).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbookExportPdfRequest } from '../src/shared/desktop-api'
import { value, workbookFixture } from './shared-agent-fixture'

const printed = vi.hoisted(() => ({
  requests: [] as WorkbookExportPdfRequest[],
  removed: 0,
  pages: 0,
}))
vi.mock('../src/web/print-pages', () => ({
  // the render's own frame; the shared print frame is never asked for or removed
  preparePictureFrame: async (request: WorkbookExportPdfRequest) => {
    printed.requests.push(request)
    const pages = Array.from({ length: printed.pages }, () => ({
      getBoundingClientRect: () => ({ width: 816, height: 1056 }),
    }))
    return {
      contentDocument: { body: {}, querySelectorAll: () => pages },
      remove: () => {
        printed.removed++
      },
    }
  },
  preparePrintFrame: () => {
    throw new Error('the render used the print frame')
  },
  removePrintFrame: () => {
    throw new Error('the render removed the print frame')
  },
}))
vi.mock('@gladoffice/pdf-text/page-svg', () => ({
  ownOriginDataUrl: async () => '',
  pagePictures: () => ({ svg: async () => '<svg/>' }),
}))
vi.mock('@gladoffice/fonts/picture', () => ({ pictureFonts: () => async () => false }))
vi.mock('@gladoffice/pdf-text', () => ({
  pagePicture: async (_page: unknown, _svg: unknown, scale: number) =>
    new TextEncoder().encode(`jpeg@${scale.toFixed(3)}`),
}))

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((fixture) => fixture.dispose())
  printed.requests.length = 0
  printed.removed = 0
  vi.unstubAllGlobals()
})
async function render(input: Record<string, unknown>, pages = 1) {
  printed.pages = pages
  // the print layout snapshots the (here absent) floating visuals of this document
  vi.stubGlobal('document', {})
  const fixture = workbookFixture()
  fixtures.push(fixture)
  const context = await fixture.begin()
  expect(context.manifest.tools.map((tool) => tool.name)).toContain('render')
  return fixture.surface.execute({ runId: 'run', call: { id: 'r', name: 'render', input } })
}

describe('Sheets render', () => {
  it('Sheets render lays a range out as it prints and returns its pages', async () => {
    const result = value(await render({ range: 'A1:C5' }))
    expect(printed.requests).toHaveLength(1)
    expect(printed.requests[0]!.html).toContain('<table')
    expect(printed.removed).toBe(1)
    expect(result.images).toEqual([
      { base64: btoa(`jpeg@${(1568 / 1056).toFixed(3)}`), mime: 'image/jpeg' },
    ])
    expect(result.output).toBe('Rendered 1 printed page(s) of A1:C5 on sheet "Data".')
    expect(result.mutated).toBeFalsy()
  })

  it('Sheets render returns the first four printed pages and says how many there are', async () => {
    const result = value(await render({ print: true, scale: 0.5 }, 6))
    expect(result.images).toHaveLength(4)
    expect(result.output).toContain('the first 4 of 6 printed pages')
  })

  it('Sheets render refuses a malformed range and a grid that is not on screen', async () => {
    expect(await render({ range: 'Data!A1' })).toMatchObject({ ok: false, code: 'invalid' })
    expect(await render({ print: 'yes' })).toMatchObject({ ok: false, code: 'invalid' })
    // the fixture has no Univer renderer: no grid to draw
    expect(await render({})).toMatchObject({
      ok: false,
      code: 'unsupported',
      message: 'The grid is not on screen.',
    })
    expect(printed.requests).toHaveLength(0)
  })
})
