// SPDX-License-Identifier: Apache-2.0
/**
 * What the Batch convert page offers (docs/spec/conversions.md, 10.2), from the shared
 * conversion table: each listed file's category and real targets, the target menus of
 * "One format for all" and "A format per type", the target each file is written as, and the
 * options the chosen targets take. Pure: the page holds the state, the runner converts.
 */
import type { EditorKind } from '@gladoffice/platform'
import {
  categoryOf,
  conversions,
  targetsFor,
  type ConversionCategory,
  type ConversionTarget,
} from '@gladoffice/platform/conversions'
import { EXPORT_OPTIONS, type ExportOptionGroup } from '@gladoffice/platform/export-settings'

/** a file's way to one target: through this kind's Save As, Export or a dedicated converter */
export interface Choice {
  kind: EditorKind
  target: ConversionTarget
}

/** a file on the page's list */
export interface Listed {
  file: File
  /** none: no kind opens it ("Cannot be converted") */
  category?: ConversionCategory
  choices: Choice[]
  /** a .glad file's document kind (deck, design, site, video), read when it was added */
  docKind?: string
}

export type Mode = 'all' | 'per-type'

/** a file name's extension, lower-case, without the dot */
export const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

export function listFile(file: File, docKind?: string): Listed {
  const category = categoryOf(file.name)
  // a PowerPoint file opens as a deck (its deck-only exports: Remotion)
  if (!docKind && category === 'slides') docKind = 'deck'
  const choices = category ? targetsFor(file.name) : []
  return { file, ...(category && { category }), choices, ...(docKind && { docKind }) }
}

/** the file's way to `extension`, the one for its document kind first; none when it cannot be written so */
export function choiceFor(listed: Listed, extension: string): Choice | undefined {
  const matching = listed.choices.filter(({ target }) => target.ext === extension)
  return (
    matching.find(({ target }) => !target.docKind) ??
    matching.find(({ target }) => !!listed.docKind && target.docKind!.includes(listed.docKind))
  )
}

/**
 * a target's name as Save as type says it (`label`: saveFormatLabel): through the first listed
 * file that reaches it, else through the first kind that writes it
 */
export function targetName(
  ext: string,
  listed: readonly Listed[],
  label: (kind: EditorKind | undefined, id: string, ext: string) => string,
): string {
  for (const entry of listed) {
    const choice = choiceFor(entry, ext)
    if (choice) return label(choice.kind, choice.target.id, ext)
  }
  const kind = conversions.find((entry) => entry.targets.some((target) => target.ext === ext))
  const target = kind?.targets.find((entry) => entry.ext === ext)
  return label(kind?.kind, target?.id ?? ext, ext)
}

/** the categories present, in the order their first file was listed */
export const categoriesOf = (files: readonly Listed[]): ConversionCategory[] => [
  ...new Set(files.flatMap((listed) => (listed.category ? [listed.category] : []))),
]

/** the target extensions these files reach, each once, in the order the table gives them */
export function targetsOf(files: readonly Listed[]): string[] {
  return [
    ...new Set(
      files.flatMap((listed) =>
        listed.choices
          .filter((choice) => choiceFor(listed, choice.target.ext) === choice)
          .map(({ target }) => target.ext),
      ),
    ),
  ]
}

/** a category's menu: what its listed files reach */
export const categoryTargets = (files: readonly Listed[], category: ConversionCategory) =>
  targetsOf(files.filter((listed) => listed.category === category))

/** a menu's start: the first target that is not one of the files' own formats */
export function firstTarget(files: readonly Listed[], targets: readonly string[]): string {
  const own = new Set(files.map((listed) => extensionOf(listed.file.name)))
  return targets.find((ext) => !own.has(ext)) ?? targets[0] ?? ''
}

/**
 * "A format per type": each category's most useful common targets, best first (conversions.md,
 * 10.2). A category not listed, or whose preferences all fall away, starts at its first real target.
 */
const START_ORDER: Partial<Record<ConversionCategory, readonly string[]>> = {
  docs: ['pdf', 'docx'],
  sheets: ['xlsx', 'pdf'],
  slides: ['pdf', 'pptx'],
  design: ['pdf', 'png'],
  pdf: ['docx', 'png'],
  code: ['pdf'],
  images: ['png', 'jpg'],
  audio: ['mp3', 'wav'],
  music: ['mp3', 'pdf'],
  ebook: ['epub', 'pdf'],
  font: ['woff2', 'ttf'],
  email: ['pdf'],
  calendar: ['xlsx', 'csv'],
  notebook: ['pdf', 'html'],
  video: ['mp4', 'webm'],
  paged: ['pdf'],
  cad: ['pdf', 'svg'],
}

/**
 * a category menu's start: its first preference (START_ORDER) that some listed file really
 * writes (not only through an editor's dialog) and that not every file already is, else the
 * menu's first such target
 */
export function startTarget(files: readonly Listed[], menu: readonly string[]): string {
  const real = (ext: string) =>
    files.some((listed) => {
      const via = choiceFor(listed, ext)?.target.via
      return !!via && via !== 'ui'
    })
  const allOwn = (ext: string) => files.every((listed) => extensionOf(listed.file.name) === ext)
  const usable = (ext: string) => menu.includes(ext) && real(ext) && !allOwn(ext)
  const preferred = START_ORDER[files[0]?.category as ConversionCategory] ?? []
  return preferred.find(usable) ?? menu.find(usable) ?? menu.find(real) ?? menu[0] ?? ''
}

/** the mode a list starts in: per type once two categories are listed, unless the route chose a target */
export const startMode = (files: readonly Listed[], routeTarget?: string): Mode =>
  routeTarget || categoriesOf(files).length < 2 ? 'all' : 'per-type'

/** the extension each file is written as: the one target for all, or its category's */
export function chosenExtension(
  listed: Listed,
  mode: Mode,
  all: string,
  perType: Partial<Record<ConversionCategory, string>>,
): string | undefined {
  if (!listed.category) return undefined
  return mode === 'all' ? all : perType[listed.category]
}

/** the jobs a run converts; files that cannot be written in their target are left out */
export function jobsOf(
  files: readonly Listed[],
  mode: Mode,
  all: string,
  perType: Partial<Record<ConversionCategory, string>>,
): { file: File; choice: Choice }[] {
  return files.flatMap((listed) => {
    const extension = chosenExtension(listed, mode, all, perType)
    const choice = extension ? choiceFor(listed, extension) : undefined
    return choice ? [{ file: listed.file, choice }] : []
  })
}

/** the options the chosen targets take (conversions.md, 10.2), with the start values the table gives */
interface Options {
  /** a picture target with a quality (JPEG, WebP, AVIF) */
  quality?: { ext: string; start: number }
  /** a picture target: Resize */
  resize: boolean
  /** pictures to PDF: Page size and Margin */
  pdfPage: boolean
  /** Audio's MP3 or Ogg: its Bitrate */
  bitrate?: { ext: string; choices: number[]; start: number }
  /** a former dialog export's option groups (Settings, 10.7), in `EXPORT_OPTIONS` order */
  groups: ExportOptionGroup[]
}

export function optionsOf(jobs: readonly Choice[]): Options {
  const options: Options = { resize: false, pdfPage: false, groups: [] }
  const groups = new Set<ExportOptionGroup>()
  for (const { target } of jobs) {
    if (target.via === 'export' && target.options) groups.add(target.options)
    if (target.via === 'picture-batch') options.resize = true
    if (target.via === 'pictures-to-pdf') options.pdfPage = true
    const { quality, bitrate } = target.settings ?? {}
    if (quality) options.quality = { ext: target.ext, ...quality }
    if (bitrate) options.bitrate = { ext: target.ext, ...bitrate }
  }
  options.groups = (Object.keys(EXPORT_OPTIONS) as ExportOptionGroup[]).filter((group) =>
    groups.has(group),
  )
  return options
}

/** the extensions Add files accepts: every one the table opens, or only the route's */
export function acceptOf(from: readonly string[]): string {
  const known = from.filter((ext) => opened().includes(ext))
  return (known.length ? known : opened()).map((ext) => `.${ext}`).join(',')
}

/** every extension a kind of this build opens */
const opened = (): string[] =>
  [...new Set(conversions.flatMap((entry) => entry.opens))].filter((ext) =>
    categoryOf(`file.${ext}`),
  )

/**
 * pictures to PDF: the PDF editor's Add files start values (`DEFAULT_OPTIONS` in
 * apps/pdf/src/app/add-files/model.ts, which a test keeps equal; that module needs the PDF
 * editor's own path aliases, so the shell cannot import it)
 */
export const PDF_PICTURE_START = { pageSize: 'fit', margin: 10 } as const
