// SPDX-License-Identifier: Apache-2.0
// Office templates open as new documents, as Office does (docs/spec/architecture.md,
// File formats): the package's main part becomes a document, under a new id and name.
import type { OfficeFile } from '@gladoffice/platform'
import { isProtectedPackage } from '@gladoffice/platform/compound-file'
import { openErrorText } from '@gladoffice/ui/open-errors'
import { currentLang } from './i18n/runtime.svelte'

const OOXML = 'application/vnd.openxmlformats-officedocument'
type Template = { ext: string; from: string; to: string; mimeType: string; plain?: string }
const TEMPLATES: Record<string, Template> = {
  potx: {
    ext: 'pptx',
    from: `${OOXML}.presentationml.template.main+xml`,
    to: `${OOXML}.presentationml.presentation.main+xml`,
    mimeType: `${OOXML}.presentationml.presentation`,
  },
  // a macro show or template opens as a new .pptm, its macros kept (conversions.md, 11); one
  // without a VBA project opens as its `plain` kin
  potm: {
    ext: 'pptm',
    from: 'application/vnd.ms-powerpoint.template.macroEnabled.main+xml',
    to: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
    mimeType: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
    plain: 'potx',
  },
  ppsm: {
    ext: 'pptm',
    from: 'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml',
    to: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
    mimeType: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
    plain: 'potx',
  },
  xltx: {
    ext: 'xlsx',
    from: `${OOXML}.spreadsheetml.template.main+xml`,
    to: `${OOXML}.spreadsheetml.sheet.main+xml`,
    mimeType: `${OOXML}.spreadsheetml.sheet`,
  },
  xltm: {
    ext: 'xlsm',
    from: 'application/vnd.ms-excel.template.macroEnabled.main+xml',
    to: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
    mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    plain: 'xltx',
  },
}

const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''
export const isTemplate = (name: string) => extension(name) in TEMPLATES

/** A new document from a template: same content, a document's content type and name. */
export async function fromTemplate(file: OfficeFile): Promise<OfficeFile> {
  const template = TEMPLATES[extension(file.name)]
  if (!template) return file
  if (isProtectedPackage(file)) {
    const { openUnasked } = await import('@gladoffice/docs-core/docx-crypto')
    const opened = await openUnasked(file)
    if (!opened) throw new Error(await openErrorText(currentLang(), 'needsPassword'))
    file = opened
  }
  const [{ unzipSync, zipSync, strFromU8, strToU8 }, { assertZipInflatesWithinLimits }] =
    await Promise.all([import('fflate'), import('@gladoffice/zip-gate')])
  // the engines' zip bomb limits, before anything is inflated in memory
  await assertZipInflatesWithinLimits(file.bytes)
  const parts = unzipSync(file.bytes)
  const vba = Object.keys(parts).some((path) => path.endsWith('vbaProject.bin'))
  const made = template.plain && !vba ? TEMPLATES[template.plain]! : template
  const types = parts['[Content_Types].xml']
  if (types)
    parts['[Content_Types].xml'] = strToU8(strFromU8(types).split(template.from).join(made.to))
  return {
    id: crypto.randomUUID(),
    name: `${file.name.replace(/\.[^.]+$/, '')}.${made.ext}`,
    bytes: zipSync(parts),
    mimeType: made.mimeType,
    lastModified: Date.now(),
  }
}
