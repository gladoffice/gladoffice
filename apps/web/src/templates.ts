// SPDX-License-Identifier: Apache-2.0
// Office templates open as new documents, as Office does (docs/spec/architecture.md,
// File formats): the package's main part becomes a document, under a new id and name.
import type { OfficeFile } from '@gladoffice/platform'
import { isProtectedPackage } from '@gladoffice/platform/compound-file'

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

const TYPES = '[Content_Types].xml'
const unzip = async (bytes: Uint8Array) => {
  const [zip, { assertZipInflatesWithinLimits }] = await Promise.all([
    import('fflate'),
    import('@gladoffice/zip-gate'),
  ])
  // the engines' zip bomb limits, before anything is inflated in memory
  await assertZipInflatesWithinLimits(bytes)
  return { ...zip, parts: zip.unzipSync(bytes) }
}

/**
 * A template's package as a document's, by its content type: what a protected template holds,
 * seen only once its password is given. Any other package comes back as it is.
 */
export async function asDocument(bytes: Uint8Array): Promise<Uint8Array> {
  const { parts, zipSync, strFromU8, strToU8 } = await unzip(bytes)
  const types = parts[TYPES] ? strFromU8(parts[TYPES]) : ''
  const template = Object.values(TEMPLATES).find(({ from }) => types.includes(from))
  if (!template) return bytes
  return zipSync({ ...parts, [TYPES]: strToU8(types.replaceAll(template.from, template.to)) })
}

/** A new document from a template: same content, a document's content type and name. */
export async function fromTemplate(file: OfficeFile): Promise<OfficeFile> {
  const template = TEMPLATES[extension(file.name)]
  if (!template) return file
  const named = ({ ext, mimeType }: Template, bytes: Uint8Array): OfficeFile => ({
    id: crypto.randomUUID(),
    name: `${file.name.replace(/\.[^.]+$/, '')}.${ext}`,
    bytes,
    mimeType,
    lastModified: Date.now(),
  })
  let { bytes } = file
  if (isProtectedPackage(file)) {
    const { openUnasked } = await import('@gladoffice/docs-core/docx-crypto')
    const opened = await openUnasked(file)
    // its editor asks for the password, then takes the package inside through `asDocument`
    if (!opened) return named(template, bytes)
    bytes = opened.bytes
  }
  const { parts, zipSync, strFromU8, strToU8 } = await unzip(bytes)
  const vba = Object.keys(parts).some((path) => path.endsWith('vbaProject.bin'))
  const made = template.plain && !vba ? TEMPLATES[template.plain]! : template
  const types = parts[TYPES]
  if (types) parts[TYPES] = strToU8(strFromU8(types).replaceAll(template.from, made.to))
  return named(made, zipSync(parts))
}
