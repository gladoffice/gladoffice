// SPDX-License-Identifier: Apache-2.0
// Version history's Compare with current in Docs (docs/spec/version-history.md, The dialog):
// Review › Compare reads the version the shell handed over, in place of a picked file.
import { expect, it, vi } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { compareWithFile, type ReviewContext } from '../src/renderer/review-actions'
import { COMPARE_EXTENSIONS, comparisonSource } from '../src/web/compare-version'

vi.mock('../src/renderer/parse-off-thread', async () => {
  const engine = await import('@gladoffice/docx-engine')
  return { parseDocxOffThread: vi.fn((bytes: Uint8Array) => engine.parseDocx(bytes)) }
})

it('Docs compares a version the shell hands it without a picker', async () => {
  const current = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Now</w:t></w:r></w:p>' })
  const version = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Then</w:t></w:r></w:p>' })
  const picked = vi.fn(async () => ({ name: 'picked.docx', bytes: current }))
  const source = comparisonSource(picked)
  const ctx = {
    pickComparisonFile: source.pick,
    doc: { parsed: await parseDocx(current) },
    editor: null,
    setCompareResult: vi.fn(),
    setStatus: vi.fn(),
  } as unknown as ReviewContext
  source.queue({ name: 'Report.docx', bytes: version })
  await compareWithFile(ctx)
  expect(picked).not.toHaveBeenCalled()
  expect(ctx.setCompareResult).toHaveBeenCalledWith({
    otherName: 'Report.docx',
    entries: expect.arrayContaining([expect.objectContaining({ kind: 'changed', left: 'Now' })]),
  })
  // the version is read once: the next Compare asks for a file again
  await compareWithFile(ctx)
  expect(picked).toHaveBeenCalledOnce()
  expect(COMPARE_EXTENSIONS).toEqual(['docx', 'docm', 'dotx', 'dotm'])
})
