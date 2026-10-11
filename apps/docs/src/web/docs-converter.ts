// SPDX-License-Identifier: Apache-2.0
// Docs' side of the office converter: doc, odt and rtf open as DOCX and save back
// through it (docs/spec/docs-format-entry.md).
import * as officeConvert from '@gladoffice/office-convert'
import {
  DocsConverterUnavailableError,
  DocsFormatError,
  type DocsLegacyConverter,
  type DocsLegacyFormat,
} from './docs-formats'

export type OfficeConvertApi = Pick<
  typeof officeConvert,
  'canConvert' | 'convert' | 'ConverterUnavailableError'
> & {
  /** Whether the pair can convert on this page now (module deployed, page isolated). */
  available?(from: officeConvert.ConvertFormat, to: officeConvert.ConvertFormat): Promise<boolean>
}

const legacyFormats: DocsLegacyFormat[] = ['doc', 'odt', 'rtf']
/** How long the editor waits for the converter's answers before mounting without them. */
const PROBE_MS = 5_000

export function createDocsConverter(api: OfficeConvertApi = officeConvert): DocsLegacyConverter {
  // Save as type lists a converter format only once the converter is known to write it
  // here (module deployed, page cross-origin isolated); an injected converter without a
  // probe counts as available for every supported pair.
  const probe = api.available ?? (async (from, to) => api.canConvert(from, to))
  const writable = new Set<DocsLegacyFormat>()
  // the editor mounts after the answers (a manifest read), never more than PROBE_MS late
  const ready = Promise.race([
    Promise.all(
      legacyFormats.map((format) =>
        probe('docx', format).then(
          (yes) => void (yes && writable.add(format)),
          () => {},
        ),
      ),
    ).then(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, PROBE_MS)),
  ])
  return {
    ready,
    canExport: (format: DocsLegacyFormat) => api.canConvert('docx', format) && writable.has(format),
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
      if (result.format !== to)
        throw new DocsFormatError(
          `The converter returned another format than ${to}.`,
          'appDocsConverterBadOutput',
          { format: to },
        )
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
