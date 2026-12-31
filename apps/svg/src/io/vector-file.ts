// SPDX-License-Identifier: Apache-2.0
// File › Import Illustrator or PDF… (docs/spec/svg-editor.md, Import of .ai and PDF): each
// page through @gladoffice/pdf-vector, the importer the CLI and MCP use too. Loads on use.
import { drawsAsItself } from '@gladoffice/fonts/hosted'
import { PdfLoadError } from '@gladoffice/pdf2docx'
import { VectorImportError, vectorFileToSvg, type VectorPdfium } from '@gladoffice/pdf-vector'
import type { EnglishKey } from '../i18n/en'
import '../i18n/en-late'

/** a drawing per page opens at once at most; more would bury the tabs */
export const PAGES_AT_ONCE = 10

export interface ImportedVector {
  /** each page's SVG and the tab name it opens under */
  drawings: { name: string; svg: string }[]
  /** the notes to show: what was left out, and pages left unopened */
  notes: { key: EnglishKey; vars?: Record<string, string | number> }[]
}

export type VectorImport = ImportedVector | { error: EnglishKey }

/**
 * The file's pages as drawings (the first ten, or the 0-based `pages` asked for), or the
 * key of why it cannot be read.
 */
export async function vectorDrawings(
  m: VectorPdfium,
  bytes: Uint8Array,
  fileName: string,
  pages: readonly number[] = Array.from({ length: PAGES_AT_ONCE }, (_, i) => i),
): Promise<VectorImport> {
  const stem = fileName.replace(/\.(ai|pdf)$/i, '') || 'Imported'
  try {
    const { pageCount, pages: converted } = await vectorFileToSvg(m, bytes, {
      pages,
      keepsFont: drawsAsItself,
    })
    const left = [...new Set(converted.flatMap((page) => page.warnings))]
    const unopened = pageCount - converted.length
    return {
      drawings: converted.map((page) => ({
        name: pageCount > 1 ? `${stem} ${page.index + 1}.svg` : `${stem}.svg`,
        svg: page.svg,
      })),
      notes: [
        ...left.map((code) => ({ key: `io.vector.${code}` as EnglishKey })),
        ...(converted.length === PAGES_AT_ONCE && unopened > 0
          ? [
              {
                key: 'io.vector.morePages' as const,
                vars: { count: PAGES_AT_ONCE, total: pageCount },
              },
            ]
          : []),
      ],
    }
  } catch (error) {
    if (error instanceof VectorImportError && error.code !== 'not-pdf')
      return {
        error: error.code === 'ai-without-pdf' ? 'io.vector.aiWithoutPdf' : 'io.vector.postscript',
      }
    if (error instanceof PdfLoadError && error.code === 'password-required')
      return { error: 'io.vector.locked' }
    return { error: 'io.vector.importFailed' }
  }
}
