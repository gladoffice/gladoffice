// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import { expect, it } from 'vitest'
import { PPTX_ZIP_LIMITS } from '../../src/zip'

it('the pptx engine keeps the same zip limits as zip-gate (256 MiB a part, 512 MiB in all)', () => {
  expect(PPTX_ZIP_LIMITS).toEqual(DEFAULT_ZIP_LIMITS)
  expect(PPTX_ZIP_LIMITS.maxPartBytes).toBe(256 * 1024 * 1024)
  expect(PPTX_ZIP_LIMITS.maxTotalBytes).toBe(512 * 1024 * 1024)
})
