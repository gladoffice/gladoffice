// SPDX-License-Identifier: Apache-2.0
// Docs' side of the office converter: doc, odt and rtf open as DOCX and save back
// through it (docs/spec/docs-format-entry.md). Swapping in the real package is this
// one import: `import * as officeConvert from '@gladoffice/office-convert'`.
import * as officeConvert from './office-convert'
import {
  DocsConverterUnavailableError,
  type DocsLegacyConverter,
  type DocsLegacyFormat,
} from './docs-formats'

export type OfficeConvertApi = Pick<
  typeof officeConvert,
  'canConvert' | 'convert' | 'ConverterUnavailableError'
>

export function createDocsConverter(api: OfficeConvertApi = officeConvert): DocsLegacyConverter {
  return {
    canExport: (format: DocsLegacyFormat) => api.canConvert('docx', format),
    async convert({ direction, format, bytes, signal, onProgress }) {
      const from = direction === 'import' ? format : 'docx'
      const to = direction === 'import' ? 'docx' : format
      if (!api.canConvert(from, to)) throw new DocsConverterUnavailableError()
      let result: officeConvert.ConvertResult
      try {
        result = await api.convert(bytes.slice(), from, to, {
          ...(signal ? { signal } : {}),
          ...(onProgress ? { onProgress } : {}),
        })
      } catch (error) {
        if (error instanceof api.ConverterUnavailableError)
          throw new DocsConverterUnavailableError({ cause: error })
        throw error
      }
      if (result.format !== to) throw new Error(`The converter returned another format than ${to}.`)
      return {
        bytes: result.bytes,
        diagnostics: result.warnings.map((code) => ({
          code,
          path: 'doc',
          severity: 'warning' as const,
        })),
      }
    },
  }
}
