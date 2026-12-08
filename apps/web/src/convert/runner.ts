// SPDX-License-Identifier: Apache-2.0
/**
 * Batch convert's runner (docs/spec/conversions.md 10.3): files one at a time, each through
 * the same code as a manual open and Save As or Export. Pictures go to the picture batch,
 * pictures → PDF to the PDF editor's Images → PDF, everything else opens in its own editor
 * in a hidden host. Loaded with the Batch convert page.
 */
import type { EditorCapture, OfficeFile } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { openH264On } from '@gladoffice/platform/desktop-openh264'
import type { BatchFile, BatchTarget, Resize } from '@gladoffice/image-editor/batch'
import { HiddenEditorError, openHidden, type HiddenEditor } from '../hidden-editor'
import { currentLang, t } from '../i18n/runtime.svelte'
import { pageEditors } from '../page-editors'
import { fromTemplate } from '../templates'
import { PDF_PICTURE_START } from '../convert-plan'
import type { targetsFor } from '@gladoffice/platform/conversions'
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
  /** Cancel: the runner stops after the current file */
  signal?: AbortSignal
  /** the file being converted (from 1) of how many, painted before it is read */
  progress?: (current: number, total: number, name: string) => void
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
  const result: ConvertResult = { files: [], skipped: [], notes: [], canceled: false }
  const batch = await import('@gladoffice/image-editor/batch')
  const taken = new Set<string>()
  for (const [i, job] of jobs.entries()) {
    if (signal?.aborted) break
    // the file's progress paints before it is read (shell.md, Long actions)
    if (options.progress) {
      options.progress(i + 1, jobs.length, job.file.name)
      await nextPaint()
    }
    const { choice } = job
    if (!choice || choice.target.via === 'ui') {
      result.skipped.push({
        name: job.file.name,
        reason: choice
          ? t('convertReasonNotOffered', { format: choice.target.ext.toUpperCase() })
          : t('convertReasonCannot'),
      })
      continue
    }
    // a video in a browser without WebCodecs' encoder: skipped before its editor opens,
    // unless it is an MP4 the desktop app's OpenH264 writes: an editor's export (slides,
    // design, SVG), never a video file's Save As, whose viewer uses the browser's encoders
    // (docs/spec/desktop.md)
    if (
      choice.target.needs === 'video-encoder' &&
      typeof VideoEncoder === 'undefined' &&
      !(choice.target.ext === 'mp4' && choice.target.via === 'export' && (await openH264On()))
    ) {
      result.skipped.push({ name: job.file.name, reason: t('convertReasonNoVideo') })
      continue
    }
    try {
      const out = await convertOne(job.file, choice, settings, options, batch)
      // a video is named by what was written: an MP4 the browser wrote as WebM is a .webm
      const ext = VIDEO_EXTS[out.mimeType.split(';')[0]!] ?? choice.target.ext
      // several pages as pictures, or a folder, come as a zip: `deck-jpg.zip`;
      // a target whose own file is a zip (a dotLottie) keeps its name
      const zipped = out.mimeType === 'application/zip' && !ZIP_TARGETS.has(ext)
      result.files.push({
        name: zipped
          ? batch.uniqueName(`${stemOf(job.file.name)}-${ext}`, 'zip', taken)
          : batch.uniqueName(stemOf(job.file.name), ext, taken),
        bytes: out.bytes,
        mimeType: out.mimeType,
        ...(out.notes?.length ? { notes: out.notes } : {}),
      })
    } catch (error) {
      // Cancel aborted the running file: nothing to report, nothing is exported
      if (signal?.aborted) break
      result.skipped.push({ name: job.file.name, reason: reasonFor(error, choice) })
    }
  }
  // a Cancel during the last file exports nothing either
  result.canceled = !!signal?.aborted
  result.notes = noteList(result.files)
  return result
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

function reasonFor(error: unknown, choice: ConversionChoice): string {
  if (
    error instanceof NotOffered ||
    (error instanceof HiddenEditorError && error.reason === 'unsupported')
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
    if (!done.files[0]) throw new Error(done.skipped[0]?.reason)
    return done.files[0]
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (target.via === 'pictures-to-pdf') {
    const { pictureToPdf } = await import('@gladoffice/pdf/picture-pdf')
    const pdf = await pictureToPdf(
      { name: file.name, bytes },
      settings.pdf ?? PDF_PICTURE_START,
    ).catch(() => {
      throw new Error(t('convertReasonOpenFailed'))
    })
    return { bytes: pdf, mimeType: 'application/pdf' }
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
