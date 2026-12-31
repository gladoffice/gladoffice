// SPDX-License-Identifier: Apache-2.0
/**
 * The conversion table (docs/spec/conversions.md, 10.1): which kind opens which formats and
 * what each kind saves or exports to, plus the dedicated converters. Built from the shell
 * registry, the Open with choices and each editor's and viewer's own Save As and Export
 * lists (their pure modules), so the table cannot drift from them. `bun run gen:conversions`
 * writes packages/platform/src/conversions.json; apps/web/tests/conversions-sync.test.ts
 * builds it again and compares. The editors' strings modules on the way call Vite's
 * `import.meta.glob`, which Bun lacks: the script defines it as a call that loads nothing.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { EditorKind, SaveFormat } from '../packages/platform/src/types'
import type {
  ConversionTarget,
  ConversionTable,
  KindConversions,
} from '../packages/platform/src/conversions'
import { kindRegistry, openWithChoices, type KindEntry } from '../apps/web/src/shell-registry'
import { codeSaveFormats } from '../apps/code/src/save-formats'
import { codeExportFormats } from '../apps/code/src/export-formats'
import { SVG_EXPORT_FORMATS } from '../apps/svg/src/io/export-formats'
import type { ExportOptionGroup } from '../packages/platform/src/export-settings'
import { DOCS_EXPORT_FORMATS, docsSaveFormats } from '../apps/docs/src/web/save-as'
import { docsFormatForName } from '../apps/docs/src/web/docs-formats'
import { sheetsSaveFormats } from '../apps/sheets/src/web/sheets-converter'
import { SHEETS_EXPORT_FORMATS } from '../apps/sheets/src/web/control-hooks'
import { PDF_EXPORT_FORMATS } from '../apps/pdf/src/web/export-formats'
import { ALL_EXTENSIONS as PDF_ADD_FILES } from '../apps/pdf/src/app/add-files/sources'
import {
  exportFormats,
  GLADOFFICE_MIME,
  pptxSaveFormats,
} from '../packages/artboard/src/export/formats'
import type { DocKind } from '../packages/artboard/src/types'
import {
  EXPORT_FORMATS as MUSIC_EXPORTS,
  SAVE_FORMATS as MUSIC_SAVES,
} from '../apps/music/src/formats'
import { FORMATS as PICTURE_FORMATS } from '../packages/image-editor/src/save-formats'
import { BATCH_TARGETS } from '../packages/image-editor/src/batch/batch'
import { QUALITY_START } from '../packages/image-editor/src/codec'
import { BITRATES, FORMATS as AUDIO_FORMATS } from '../apps/audio/src/formats'
import { FORMATS as SUBTITLE_FORMATS } from '../apps/subtitles/src/formats'
import { EXPORTS as SCENE_EXPORTS, FORMATS as SCENE_FORMATS } from '../apps/scene3d/src/formats'
import { bookConverters } from '../packages/ebook/src/convert/index'
import { videoFormats } from '../packages/viewer-video/src/formats'
import { ARCHIVE_FORMATS } from '../packages/viewer-archive/src/formats'
import { CALENDAR_FORMATS } from '../packages/viewer-calendar/src/formats'
import { CAD_FORMATS } from '../packages/viewer-cad/src/formats'
import { EMAIL_FORMATS } from '../packages/viewer-email/src/formats'
import { FONT_FORMATS } from '../packages/viewer-font/src/formats'
import { MODEL_FORMATS } from '../packages/viewer-model/src/formats'
import { NOTEBOOK_FORMATS } from '../packages/viewer-notebook/src/formats'
import { PAGED_FORMATS } from '../packages/viewer-paged/src/formats'

type Needs = ConversionTarget['needs']
/** one entry of a list as the editor offers it for one source file */
interface Offer {
  format: SaveFormat
  via: ConversionTarget['via']
  needs?: Needs
}
/** what a kind offers for a source extension, per document kind of a .glad where that matters */
type Lists = (ext: string) => Offer[] | { docKind: string; offers: Offer[] }[]

const save = (formats: readonly SaveFormat[], needs: Record<string, Needs> = {}): Offer[] =>
  formats.map((format) => ({
    format,
    via: 'save',
    ...(needs[format.id] ? { needs: needs[format.id] } : {}),
  }))
const exported = (formats: readonly SaveFormat[], needs: Record<string, Needs> = {}): Offer[] =>
  formats.map((format) => ({
    format,
    via: 'export',
    ...(needs[format.id] ? { needs: needs[format.id] } : {}),
  }))

/** the office converter's formats: offered while it can write them, probed at run time */
const CONVERTER = {
  doc: 'office-converter',
  odt: 'office-converter',
  rtf: 'office-converter',
  xls: 'office-converter',
  ods: 'office-converter',
  ppt: 'office-converter',
  odp: 'office-converter',
} as const
/** WebCodecs AAC and the Opus encoder's own check (audio.md, music.md) */
const SOUND = { m4a: 'aac', ogg: 'opus' } as const

/** the picture batch writes these (conversions.md, 4); the Image editor's Save As the rest */
const batchWrites = new Set<string>(BATCH_TARGETS.filter((target) => target !== 'keep'))
const pictureTargets = (formats: readonly SaveFormat[]): Offer[] => [
  ...formats.map((format): Offer => ({
    format,
    via: batchWrites.has(format.id) ? 'picture-batch' : 'save',
    ...(format.id === 'webp' ? { needs: 'webp' as const } : {}),
  })),
  // one PDF per picture: the PDF editor's Images → PDF (conversions.md, 8)
  {
    format: { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
    via: 'pictures-to-pdf',
  },
]

/**
 * a video export needs the browser's encoder, an animated WebP its WebP writer, probed when
 * the batch runs (10.7)
 */
const VIDEO = {
  mp4: 'video-encoder',
  webm: 'video-encoder',
  webp: 'webp',
  // the SVG editor's, apart from the picture batch's still `webp`
  'animated-webp': 'webp',
} as const
/**
 * the option group of each former dialog export (conversions.md 10.7), by kind; the groups'
 * choices and start values are `@gladoffice/platform/export-settings`
 */
const OPTION_GROUPS: Partial<Record<EditorKind, Record<string, ExportOptionGroup>>> = {
  docs: { epub: 'epub', pdf: 'pdf' },
  code: { epub: 'epub' },
  slides: { jpeg: 'images', mp4: 'video', webm: 'video', gif: 'gif', apng: 'gif', webp: 'gif' },
  design: { jpeg: 'images', mp4: 'video', webm: 'video', gif: 'gif', apng: 'gif', webp: 'gif' },
  pdf: { jpeg: 'images' },
  svg: { mp4: 'video', webm: 'video', gif: 'gif', apng: 'gif', 'animated-webp': 'gif' },
}
/**
 * The PDF editor's Home › Combine files (Create PDF, apps/pdf add-files): a new PDF from
 * pictures, office files, HTML and Markdown. Its sources are files it does not open as a tab,
 * so the target names them (`from`); a dialog, so the batch leaves it to its own path.
 */
const combineFiles: ConversionTarget = {
  id: 'pdf',
  ext: 'pdf',
  via: 'ui',
  from: PDF_ADD_FILES.filter((ext) => ext !== 'pdf'),
}

/** headings and lists as slides (conversions.md, 12; plain text has none), a sheet's numbers as charts (13) */
const outlineDeck: Offer = {
  format: { id: 'glad', extensions: ['glad'], mimeType: GLADOFFICE_MIME },
  via: 'outline-deck',
}

/** a deck, or the deck an outline makes, as a website or a video: a .glad too (conversions.md, 14) */
const turned = (via: 'outline-deck' | 'deck-turn', to = ['site', 'video']): Offer[] =>
  to.map((id) => ({
    format: { id, extensions: [id, 'glad'], mimeType: GLADOFFICE_MIME },
    via,
  }))

const DOC_KINDS: DocKind[] = ['deck', 'design', 'site', 'app', 'video']
const allOn = { webcodecs: true, canEncode: async () => true, recorder: () => true }
const allOff = { webcodecs: false, canEncode: async () => false }

async function kindLists(): Promise<Record<EditorKind, Lists>> {
  // the video viewer's formats with every encoder, then with none: the difference needs one
  const [withEncoder, withoutEncoder] = await Promise.all([
    videoFormats(allOn),
    videoFormats(allOff),
  ])
  const plain = new Set(withoutEncoder.map((format) => format.id))
  const video = withEncoder.map(({ route: _route, ...format }): Offer => ({
    format,
    via: 'save',
    ...(plain.has(format.id) ? {} : { needs: 'video-encoder' as const }),
  }))
  return {
    docs: (ext) => {
      const source = docsFormatForName(`a.${ext}`) ?? 'docx'
      return [
        ...save(
          docsSaveFormats(source, {
            macros: source === 'docm' || source === 'dotm',
            canExport: () => true,
          }),
          CONVERTER,
        ),
        ...exported(DOCS_EXPORT_FORMATS),
        ...(ext === 'txt' ? [] : [outlineDeck, ...turned('outline-deck')]),
      ]
    },
    sheets: (ext) => [
      // an .xlsm with macros also lists .xlsx (conversions.md, 11)
      ...save(sheetsSaveFormats(`a.${ext}`, ['xls', 'ods'], ext === 'xlsm'), CONVERTER),
      ...exported(SHEETS_EXPORT_FORMATS),
      outlineDeck,
    ],
    slides: (ext) =>
      (['deck', 'design'] as const).map((docKind) => ({
        docKind,
        offers: [
          // a macro show or template opens as a new .pptm (templates.ts)
          ...save(
            pptxSaveFormats(
              `a.${ext}`.replace(/(potm|ppsm)$/, 'pptm'),
              ['ppt', 'odp'],
              ext.endsWith('m'),
            ),
            CONVERTER,
          ),
          // opened from PowerPoint: the Export dialog's Project file (the deck as a .glad) too
          ...exported(exportFormats(docKind, true, true), VIDEO),
          ...(docKind === 'deck' ? turned('deck-turn') : []),
        ],
      })),
    pdf: () => exported(PDF_EXPORT_FORMATS),
    // a .glad saves as itself; its exports depend on its document kind
    design: () =>
      DOC_KINDS.map((docKind) => ({
        docKind,
        offers: [
          ...exported(exportFormats(docKind, true), VIDEO),
          ...(docKind === 'deck' ? turned('deck-turn') : []),
          ...(docKind === 'video' ? turned('deck-turn', ['deck']) : []),
        ],
      })),
    code: (ext) => [
      ...save(codeSaveFormats(`a.${ext}`) ?? []),
      ...exported(codeExportFormats(`a.${ext}`)),
    ],
    music: () => [...save(MUSIC_SAVES), ...exported(MUSIC_EXPORTS, SOUND)],
    image: () => pictureTargets(PICTURE_FORMATS),
    // the SVG editor has no Save As list of its own: pictures go through the picture batch
    svg: () => [
      ...pictureTargets(PICTURE_FORMATS.filter((format) => batchWrites.has(format.id))),
      ...exported(SVG_EXPORT_FORMATS, VIDEO),
    ],
    // Export offers the same list as Save As
    // a .gladsound holds no other file's sound: Save As offers it for one alone
    audio: () =>
      save(
        AUDIO_FORMATS.filter((f) => f.id !== 'gladsound'),
        SOUND,
      ),
    subtitles: () => save(SUBTITLE_FORMATS),
    ebook: (ext) => save(bookConverters(async () => ({}) as never, ext === 'cbz')),
    archive: () => save(Object.values(ARCHIVE_FORMATS)),
    // TrueType, or OpenType for CFF outlines: told by the file's name where it says
    font: (ext) =>
      save(
        Object.values(FONT_FORMATS).filter(
          (format) =>
            !(ext === 'ttf' && format.id === 'otf') && !(ext === 'otf' && format.id === 'ttf'),
        ),
      ),
    email: () => save(Object.values(EMAIL_FORMATS)),
    calendar: () => save(Object.values(CALENDAR_FORMATS)),
    notebook: () => save(Object.values(NOTEBOOK_FORMATS)),
    video: () => video,
    model: () => save(Object.values(MODEL_FORMATS)),
    paged: () => save(Object.values(PAGED_FORMATS)),
    cad: () => save(Object.values(CAD_FORMATS)),
    scene3d: () => [...save(SCENE_FORMATS), ...exported(SCENE_EXPORTS)],
    hex: () => [],
  }
}

interface Draft {
  target: Omit<ConversionTarget, 'from' | 'docKind'>
  from: Set<string>
  docKind: Set<string>
  /** a source other than the target's own format that offers it without the notice */
  plain: boolean
}

const keyOf = (offer: Offer) => `${offer.via}|${offer.format.id}|${offer.format.extensions[0]}`
const covers = (a: Set<string>, b: Set<string>) => [...b].every((value) => a.has(value))

function merge(sources: string[], lists: Lists): ConversionTarget[] {
  const drafts = new Map<string, Draft>()
  const docKinds = new Set<string>()
  for (const ext of sources) {
    const listed = lists(ext)
    const groups =
      Array.isArray(listed) && listed.length && 'docKind' in listed[0]!
        ? (listed as { docKind: string; offers: Offer[] }[])
        : [{ docKind: '', offers: listed as Offer[] }]
    for (const { docKind, offers } of groups) {
      if (docKind) docKinds.add(docKind)
      for (const offer of offers) {
        const key = keyOf(offer)
        let draft = drafts.get(key)
        if (!draft) {
          const { id, extensions, mimeType } = offer.format
          // a zip bundle named by its id (HyperFrames, Remotion) is written as a .zip, a website
          // or a video made of a deck, or a deck of a video, as a .glad
          const bundle =
            (mimeType === 'application/zip' || mimeType === GLADOFFICE_MIME) &&
            extensions[0] === id &&
            extensions[1]
          draft = {
            target: {
              id,
              ext: extensions[0]!,
              ...(bundle ? { file: extensions[1]! } : {}),
              via: offer.via,
              ...(offer.needs ? { needs: offer.needs } : {}),
            },
            from: new Set(),
            docKind: new Set(),
            plain: false,
          }
          drafts.set(key, draft)
        }
        // a notice holds when every other format's file gets it (Docs' macros notice is only
        // a macro document's)
        const own = offer.format.extensions.includes(ext)
        if (offer.format.notice && !draft.plain) draft.target.notice = offer.format.notice
        else if (!offer.format.notice && !own) {
          draft.plain = true
          delete draft.target.notice
        }
        draft.from.add(ext)
        if (docKind) draft.docKind.add(docKind)
      }
    }
  }
  // a later entry that writes the same extension for no more files adds nothing (Audio's
  // Export repeats its Save As; WAV and 24-bit WAV are one extension)
  const kept: Draft[] = []
  for (const draft of drafts.values()) {
    const earlier = kept.find(
      (other) =>
        other.target.ext === draft.target.ext &&
        !other.target.needs &&
        covers(other.from, draft.from) &&
        covers(other.docKind, draft.docKind),
    )
    if (!earlier) kept.push(draft)
  }
  // Save As (and the dedicated converters in its place) first, then Export, then the dialogs
  const exportsLast = (draft: Draft) =>
    draft.target.via === 'ui' ? 2 : draft.target.via === 'export' ? 1 : 0
  kept.sort((a, b) => exportsLast(a) - exportsLast(b))
  return kept.map(({ target, from, docKind }) => ({
    ...target,
    ...(from.size < sources.length ? { from: sources.filter((ext) => from.has(ext)) } : {}),
    ...(docKind.size && docKind.size < docKinds.size
      ? { docKind: [...docKinds].filter((value) => docKind.has(value)) }
      : {}),
  }))
}

/** every extension a kind opens: its registry extensions, then those of its Open with choices */
const sourcesOf = (kind: EditorKind): string[] => [
  ...new Set([
    ...(kindRegistry as Record<EditorKind, KindEntry>)[kind].extensions,
    ...openWithChoices
      .filter((choice) => choice.editors.includes(kind))
      .flatMap((choice) => choice.extensions),
  ]),
]

/**
 * the options a target's Save As asks for, with the editor's start values (conversions.md,
 * 10.1): the Batch convert page shows them without loading any editor
 */
function withSettings(kind: EditorKind, target: ConversionTarget): ConversionTarget {
  const mime = PICTURE_FORMATS.find((format) => format.id === target.id)?.mimeType
  const quality =
    target.via === 'picture-batch' && mime
      ? QUALITY_START[mime as keyof typeof QUALITY_START]
      : undefined
  const bitrate =
    kind === 'audio' && target.via === 'save'
      ? BITRATES[target.id as keyof typeof BITRATES]
      : undefined
  const options = target.via === 'export' ? OPTION_GROUPS[kind]?.[target.id] : undefined
  if (quality === undefined && !bitrate) return options ? { ...target, options } : target
  return {
    ...target,
    ...(options ? { options } : {}),
    settings: {
      ...(quality !== undefined ? { quality: { start: quality } } : {}),
      ...(bitrate ? { bitrate: { choices: [...bitrate.choices], start: bitrate.start } } : {}),
    },
  }
}

async function generateConversions(): Promise<ConversionTable> {
  const lists = await kindLists()
  const registry = kindRegistry as Record<EditorKind, KindEntry>
  const kinds = (Object.keys(registry) as EditorKind[]).map((kind): KindConversions => {
    const { extensions, feature } = registry[kind]
    return {
      kind,
      category: kind === 'image' || kind === 'svg' ? 'images' : kind,
      ...(feature ? { feature } : {}),
      opens: [...extensions],
      targets: [
        ...merge(sourcesOf(kind), lists[kind]).map((target) => withSettings(kind, target)),
        ...(kind === 'pdf' ? [combineFiles] : []),
      ],
    }
  })
  return {
    kinds,
    openWith: openWithChoices.map(({ extensions, editors }) => ({
      extensions: [...extensions],
      editors: [...editors],
    })),
  }
}

const TABLE = fileURLToPath(new URL('../packages/platform/src/conversions.json', import.meta.url))

/** formatted as `bun run format` would, so the formatter and the sync test agree */
export const conversionsJson = async () => {
  const prettier = await import('prettier')
  const options = (await prettier.resolveConfig(TABLE)) ?? {}
  return prettier.format(JSON.stringify(await generateConversions(), null, 2), {
    ...options,
    filepath: TABLE,
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(TABLE, await conversionsJson())
  console.log(`wrote ${TABLE}`)
}
