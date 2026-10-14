// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { BROWSER_HELPER_SCRIPTS, EXTRACTOR_SOURCE } from '@gladoffice/html2docx'
import { html2docxExtractorModule } from '../config/html2docx-extractor'

describe('html2docx extractor as code', () => {
  it('assembles the same extractor and helpers html2docx injects', () => {
    const module = html2docxExtractorModule()
    expect(module).toContain(EXTRACTOR_SOURCE)
    expect(module).toContain(
      `export function installHelpers() {\n${BROWSER_HELPER_SCRIPTS.join('\n')}\n}`,
    )
  })
})
