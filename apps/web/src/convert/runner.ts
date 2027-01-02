// SPDX-License-Identifier: Apache-2.0
/**
 * Batch convert's runner (docs/spec/conversions.md 10.3): pictures several at once, the other
 * files one at a time (docs/spec/native-compute.md, Multi-core batch), each through
 * the same code as a manual open and Save As or Export. Pictures go to the picture batch,
 * pictures → PDF to the PDF editor's Images → PDF, everything else opens in its own editor
 * in a hidden host. Loaded with the Batch convert page.
 */
import type { EditorCapture, OfficeFile } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { batchLimit, mapLimited } from '@gladoffice/platform/map-limited'
import type { BatchFile, BatchTarget, Resize } from '@gladoffice/image-editor/batch'
import { HiddenEditorError, openHidden, type HiddenEditor } from '../hidden-editor'
import { currentLang, t } from '../i18n/runtime.svelte'
import '../i18n/en-late'
import { pageEditors } from '../page-editors'
import { fromTemplate } from '../templates'
import { PDF_PICTURE_START } from '../convert-plan'
import { targetsFor } from '@gladoffice/platform/conversions'
import { recipeTarget, type RecipeStep } from '@gladoffice/platform/recipes'
import {
  exportSettingsFor,
  type ExportOptionGroup,
  type ExportSettings,
} from '@gladoffice/platform/export-settings'

/** one kind and target `targetsFor` gives for a file */
type ConversionChoice = ReturnType<typeof targetsFor>[number]

interface ConvertJob {
  file: File
  /** the chosen kind and target (`targetsFor`); none when no kind opens the file */
  choice?: ConversionChoice
  /** a recipe's steps (conversions.md 10.9), run before the choice or in its place */
  recipe?: readonly RecipeStep[]
}

/** the options the page asked for; everything else takes the editors' defaults */
interface ConvertSettings {
  /** 1–100: the picture batch's JPEG, WebP and AVIF, and an editor's Save As quality */
  quality?: number
  /** pictures through the picture batch; none by default */
  resize?: Resize
  /** pictures → PDF: the PDF editor's Add files values (margin in mm) */
  pdf?: { pageSize: 'fit' | 'a4' | 'letter'; margin: number }
  /** sound → MP3 or Ogg, kbit/s */
  bitrate?: number
  /** a former dialog export's options, per option group (conversions.md 10.7) */
  export?: Partial<Record<ExportOptionGroup, ExportSettings>>
}

interface ConvertedFile extends BatchFile {
  /** what the editor said about it: a lossy format, fallback fonts, an alert */
  notes?: string[]
}

/** a note the files' editors gave, once, with how many times it was given */
interface ConvertNote {
  text: string
  count: number
}

interface ConvertResult {
  files: ConvertedFile[]
  skipped: { name: string; reason: string }[]
  /** the converted files' notes, each text once (`noteList`) */
  notes: ConvertNote[]
  /** Cancel was pressed: nothing is to be exported */
  canceled: boolean
}

interface ConvertOptions {
  /** Cancel: no file starts after it, a running hidden editor is disposed at once */
  signal?: AbortSignal
  /** the files started (from 1) of how many and the last one's name, painted before it is read */
  progress?: (current: number, total: number, name: string) => void
  /** how many pictures at once; `batchLimit()` by default */
  concurrency?: number
  /** the running file's export progress (pages or frames), when the export reports it */
  fileProgress?: (done: number, total?: number) => void
  settings?: ConvertSettings
  /** the hidden host's limits (default 3 minutes to open, 2 without progress) */
  mountTimeoutMs?: number
  idleMs?: number
}

/** A target the editor does not offer for this file. */
class NotOffered extends Error {}

const stemOf = (name: string) => name.replace(/\.[^./\\]+$/, '') || name

export async function convertFiles(
  jobs: readonly ConvertJob[],
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  const { signal, settings = {} } = options
  const batch = await import('@gladoffice/image-editor/batch')
  let started = 0
  // the document converting in the page lane: the line keeps its name while pictures start
  // beside it, as its export's percent goes on under that name
  let onPage: string | undefined
  const one = async (job: ConvertJob): Promise<Outcome | undefined> => {
    if (needsPage(job)) onPage = job.file.name
    try {
      return await convert(job)
    } finally {
      if (onPage === job.file.name && needsPage(job)) onPage = undefined
    }
  }
  const convert = async (job: ConvertJob): Promise<Outcome | undefined> => {
    // the file's progress paints before it is read (shell.md, Long actions)
    if (options.progress) {
      options.progress(++started, jobs.length, onPage ?? job.file.name)
      await nextPaint()
    }
    let { file, choice } = job
    try {
      let notes: string[] = []
      if (job.recipe) {
        const { recipeFit, runSteps } = await import('./recipe')
        const fit = recipeFit(job.recipe, file.name)
        if ('reason' in fit) return fit
        // an export alone has no step to run first
        if (job.recipe[0]!.step !== 'export') {
          const out = await runSteps(file, job.recipe, fit.ext, signal)
          if (!fit.convertTo) return { out, ext: fit.ext }
          notes = out.notes ?? []
          file = new File([out.bytes as BlobPart], `${stemOf(file.name)}.${fit.ext}`, {
            type: out.mimeType,
          })
          choice = targetsFor(file.name).find(({ target }) => target.ext === fit.convertTo)
        }
        if (!choice)
          return { reason: t('convertReasonNotOffered', { format: fit.convertTo!.toUpperCase() }) }
      }
      const refused = refusal(choice)
      if (refused || !choice) return { reason: refused ?? t('convertReasonCannot') }
      const out = await convertOne(file, choice, settings, options, batch)
      notes = [...notes, ...(out.notes ?? [])]
      return { out: { ...out, notes }, ext: choice.target.ext }
    } catch (error) {
      // Cancel aborted the running file: nothing to report, nothing is exported
      return signal?.aborted ? undefined : { reason: reasonFor(error, choice, file.name) }
    }
  }
  // pictures leave the page's thread and run several at once; a hidden editor (DOM, one host
  // at a time) and pictures → PDF (PDFium's one instance on the page) run one at a time in a
  // lane beside them (docs/spec/native-compute.md, Multi-core batch)
  const outcomes: (Outcome | undefined)[] = []
  const lane = async (onPage: boolean, limit: number) => {
    const picked = [...jobs.keys()].filter((i) => onPage === needsPage(jobs[i]!))
    // pictures within the batch's bytes in flight: a large one runs alone
    const done = await mapLimited(picked, limit, (i) => one(jobs[i]!), {
      signal,
      weigh: (i) => jobs[i]!.file.size,
    })
    picked.forEach((i, k) => (outcomes[i] = done[k]))
  }
  // both lanes end (a hidden editor is disposed) before a failure of either is thrown
  const lanes = await Promise.allSettled([
    lane(true, 1),
    lane(false, options.concurrency ?? batchLimit()),
  ])
  for (const settled of lanes) if (settled.status === 'rejected') throw settled.reason

  const result: ConvertResult = { files: [], skipped: [], notes: [], canceled: false }
  // names in the files' order, so a parallel run names them as a serial one would
  const taken = new Set<string>()
  jobs.forEach((job, i) => {
    const outcome = outcomes[i]
    if (!outcome) return
    if (!('out' in outcome)) {
      result.skipped.push({ name: job.file.name, reason: outcome.reason })
      return
    }
    const { out } = outcome
    // a video is named by what was written: an MP4 the browser wrote as WebM is a .webm
    const ext = VIDEO_EXTS[out.mimeType.split(';')[0]!] ?? outcome.ext
    // several pages as pictures, or a folder, come as a zip: `deck-jpg.zip`;
    // a target whose own file is a zip (a dotLottie) keeps its name
    const zipped = out.mimeType === 'application/zip' && !ZIP_TARGETS.has(ext)
    // a website or a video made of a deck: `deck-site.glad`
    const file = zipped ? 'zip' : job.choice?.target.file
    result.files.push({
      name: file
        ? batch.uniqueName(`${stemOf(job.file.name)}-${ext}`, file, taken)
        : batch.uniqueName(stemOf(job.file.name), ext, taken),
      bytes: out.bytes,
      mimeType: out.mimeType,
      ...(out.notes?.length ? { notes: out.notes } : {}),
    })
  })
  // a Cancel during the last file exports nothing either
  result.canceled = !!signal?.aborted
  result.notes = noteList(result.files)
  return result
}

type Outcome =
  | { out: { bytes: Uint8Array; mimeType: string; notes?: string[] }; ext: string }
  | { reason: string }

/** why a target is refused before its file is opened */
function refusal(choice: ConversionChoice | undefined): string | undefined {
  if (choice?.target.via === 'ui')
    return t('convertReasonNotOffered', { format: choice.target.ext.toUpperCase() })
  // a video in a browser without WebCodecs' encoder
  if (choice?.target.needs === 'video-encoder' && typeof VideoEncoder === 'undefined')
    return t('convertReasonNoVideo')
  return undefined
}

/** whether a file's conversion needs the page: all but pictures and files skipped at once */
const needsPage = ({ file, choice, recipe }: ConvertJob): boolean => {
  if (recipe && recipe[0]!.step !== 'export') {
    const made = recipeTarget(recipe, file.name)
    // PDF steps share the page's one PDFium
    return 'ext' in made && (made.ext === 'pdf' || !!made.convertTo)
  }
  return !!choice && choice.target.via !== 'ui' && choice.target.via !== 'picture-batch'
}

/** The files' notes in the order first given, each text once with its count (conversions.md 10.3). */
export function noteList(files: readonly ConvertedFile[]): ConvertNote[] {
  const counts = new Map<string, number>()
  for (const text of files.flatMap((file) => file.notes ?? []))
    counts.set(text, (counts.get(text) ?? 0) + 1)
  return [...counts].map(([text, count]) => ({ text, count }))
}

/** What is exported: one `converted.zip` (compressed outputs stored), one file as itself, or nothing. */
export async function convertedOutput(files: readonly ConvertedFile[]): Promise<OfficeFile | null> {
  const { batchOutput } = await import('@gladoffice/image-editor/batch')
  const out = await batchOutput(files, {
    name: 'converted.zip',
    stored: (file) => COMPRESSED.has(file.name.split('.').pop()!.toLowerCase()),
  })
  return out && { id: crypto.randomUUID(), lastModified: Date.now(), ...out }
}

/** a video's extension by the type of what was written (`motionExport` falls back to the other) */
const VIDEO_EXTS: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' }

/** targets whose own file is a zip, named as themselves */
const ZIP_TARGETS = new Set(['zip', 'lottie'])

/** formats whose bytes are compressed already: deflating them again only costs time */
const COMPRESSED = new Set(
  'docx xlsx pptx xlsm pptm odt ods odp epub zip azw3 pdf png jpg jpeg webp avif gif ico mp3 m4a ogg opus flac mp4 webm woff2 glb lottie'.split(
    ' ',
  ),
)

/**
 * What the file engines, which the CLI shares, say in English of a file they cannot read. Only the
 * text of an editor's failure crosses its frame, no code; `convert-runner.test.ts` has each.
 */
const DAMAGED =
  /^(zip: (?!.*not supported)|pptx: missing|invalid Zip archive|specified file not found in archive|Unable to read the workbook|This file is not a workbook container|Not a valid \.glad design file)/
const NEWER = /^This .+ was made with a newer GladOffice \(/

function reasonFor(error: unknown, choice: ConversionChoice | undefined, name: string): string {
  const said = error instanceof Error ? error.message : ''
  if (DAMAGED.test(said))
    return t('convertReasonDamaged', { format: name.split('.').pop()!.toUpperCase() })
  if (NEWER.test(said)) return t('newerFile')
  if (
    choice &&
    (error instanceof NotOffered ||
      (error instanceof HiddenEditorError && error.reason === 'unsupported'))
  )
    return t('convertReasonNotOffered', { format: choice.target.ext.toUpperCase() })
  if (error instanceof HiddenEditorError)
    return error.reason === 'timeout'
      ? t('convertReasonTooLong')
      : error.message || t('convertReasonOpenFailed')
  return (error instanceof Error && error.message) || t('convertReasonOpenFailed')
}

type BatchModule = typeof import('@gladoffice/image-editor/batch')

async function convertOne(
  file: File,
  { kind, target }: ConversionChoice,
  settings: ConvertSettings,
  options: ConvertOptions,
  batch: BatchModule,
): Promise<{ bytes: Uint8Array; mimeType: string; notes?: string[] }> {
  if (target.via === 'picture-batch') {
    const done = await batch.convertPictures(
      [file],
      {
        target: target.id as BatchTarget,
        quality: settings.quality,
        resize: settings.resize ?? { mode: 'none' },
        reason: await batch.pictureReasons(currentLang()),
      },
      batch.pictureCodec,
    )
    const [made] = done.files
    if (!made) throw new Error(done.skipped[0]?.reason)
    if (!made.animated) return made
    const { lossText } = await import('@gladoffice/image-editor/loss-text')
    return { ...made, notes: [await lossText(['frames'], [], currentLang(), false)] }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (target.via === 'pictures-to-pdf') {
    const paper = settings.pdf ?? PDF_PICTURE_START
    const drawing = /\.svg$/i.test(file.name)
    if (drawing) {
      const { svgToPdf } = await import('@gladoffice/svg/io/batch-pdf')
      // a drawing the SVG editor cannot read may still show as a picture
      const pdf = await svgToPdf(await file.text(), file.name, paper).catch(() => null)
      if (pdf) return { bytes: pdf, mimeType: 'application/pdf' }
    }
    const { pictureToPdf } = await import('@gladoffice/pdf/picture-pdf')
    const pdf = await pictureToPdf({ name: file.name, bytes }, paper).catch(() => {
      throw new Error(t('convertReasonOpenFailed'))
    })
    return {
      bytes: pdf,
      mimeType: 'application/pdf',
      ...(drawing ? { notes: [t('convertSvgAsPicture')] } : {}),
    }
  }
  if (target.via === 'outline-deck') {
    const { csvToDeck, markdownToDeck } = await import('./outline')
    const id = kind === 'sheets' ? 'csv' : 'md'
    // a Markdown or CSV file as it is, any other as its editor saves it
    const source = /\.(md|markdown|csv)$/i.test(file.name)
      ? { bytes, notes: [] }
      : await convertOne(
          file,
          { kind, target: { id, ext: id, via: 'save' } },
          settings,
          options,
          batch,
        )
    const deck = await (id === 'csv' ? csvToDeck : markdownToDeck)(
      source.bytes,
      stemOf(file.name),
      target.id,
    )
    return { ...deck, notes: [...(source.notes ?? []), ...(deck.notes ?? [])] }
  }
  if (target.via === 'deck-turn') {
    const { deckTurned } = await import('./outline')
    // a .glad as it is, a PowerPoint file as Slides' project file
    const source = /\.glad$/i.test(file.name)
      ? { bytes, notes: [] }
      : await convertOne(
          file,
          { kind, target: { id: 'glad', ext: 'glad', via: 'export' } },
          settings,
          options,
          batch,
        )
    return { ...source, ...(await deckTurned(source.bytes, target.id)) }
  }
  const pageEditor = pageEditors[kind]
  // an Office template opens as the new document File › Open makes of it
  const editor: HiddenEditor = await openHidden(
    await fromTemplate({
      id: crypto.randomUUID(),
      name: file.name,
      bytes,
      mimeType: file.type,
      lastModified: file.lastModified,
    }),
    kind,
    {
      lang: currentLang(),
      // Cancel disposes the host at once, even in the middle of a long export
      ...(options.signal ? { signal: options.signal } : {}),
      ...(pageEditor ? { pageEditor } : {}),
      ...(options.mountTimeoutMs !== undefined ? { mountTimeoutMs: options.mountTimeoutMs } : {}),
      ...(options.idleMs !== undefined ? { idleMs: options.idleMs } : {}),
    },
  )
  try {
    let out: EditorCapture
    if (target.via === 'save') {
      // the list an island sends once mounted; asked anyway while it has not come
      const formats = editor.saveFormats()
      if (formats.length && !formats.some((format) => format.id === target.id))
        throw new NotOffered()
      const { quality, bitrate } = settings
      const given = {
        ...(quality !== undefined ? { quality } : {}),
        ...(bitrate !== undefined ? { bitrate } : {}),
      }
      out = await editor.save(target.id, Object.keys(given).length ? given : undefined)
    } else {
      // asked straight away: the host waits while the editor is not ready or busy, and an
      // export it does not offer comes back `unsupported`
      // a former dialog export takes its group's chosen values (10.7), the rest their starts
      const { fileProgress } = options
      const given =
        target.options && exportSettingsFor(target.options, settings.export?.[target.options])
      out = await (given
        ? editor.exportAs(target.id, fileProgress, given)
        : fileProgress
          ? editor.exportAs(target.id, fileProgress)
          : editor.exportAs(target.id))
    }
    const notes = [...editor.notes, ...(out.notices ?? [])]
    return { bytes: out.bytes, mimeType: out.mimeType, ...(notes.length ? { notes } : {}) }
  } finally {
    // removed before the next file opens: one host at a time
    await editor.dispose()
  }
}
