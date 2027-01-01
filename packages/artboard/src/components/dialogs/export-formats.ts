// SPDX-License-Identifier: Apache-2.0
// The Export dialog's formats and its notice after a video export (ExportDialog.svelte).
import {
  Clapperboard,
  Code2,
  FileBox,
  FileImage,
  FileText,
  FileType,
  Film,
  FolderCode,
  Image,
  ImagePlay,
  NotebookText,
  PenTool,
  Presentation,
} from 'lucide'
import type { LossyItem } from '../../export/hyperframes/write'
import type { Framework } from '../../export/dialog-exports'
import { exportsToRemotion, playsAsVideo } from '../../export/formats'
import { t } from '../../i18n'
import type { DocKind } from '../../types'

export type Format =
  | 'pptx'
  | 'handouts'
  | 'docx'
  | 'png'
  | 'jpeg'
  | 'pdf'
  | 'video'
  | 'gif'
  | 'hyperframes'
  | 'remotion'
  | Framework
  | 'html'
  | 'svg'
  | 'gladoffice'

export interface FormatTile {
  id: Format
  title: string
  caption: string
  icon: typeof Image
}

const FORMATS: FormatTile[] = [
  { id: 'png', title: 'PNG', caption: 'Best for sharing', icon: Image },
  { id: 'jpeg', title: 'JPG', caption: 'Smaller file', icon: FileImage },
  { id: 'pdf', title: 'PDF', caption: 'Print & multi-page', icon: FileText },
  { id: 'video', title: 'Video', caption: 'MP4 or WebM, with motion', icon: Film },
  { id: 'gif', title: 'Animated GIF', caption: 'Loops anywhere, no sound', icon: ImagePlay },
  // docs/spec/video.md, 5: an HTML composition HyperFrames renders to video
  {
    id: 'hyperframes',
    title: 'HyperFrames (HTML)',
    caption: 'A composition to render as video',
    icon: Clapperboard,
  },
  // docs/spec/video.md, 13: a Remotion project (video documents and decks)
  {
    id: 'remotion',
    title: 'Remotion project (.zip)',
    caption: 'React code to render with Remotion',
    icon: FolderCode,
  },
  // docs/spec/editors/website-app.md, Export: an Astro or Hugo project for a website or app
  {
    id: 'astro',
    title: 'Astro project (.zip)',
    caption: 'Website code to build with Astro',
    icon: FolderCode,
  },
  {
    id: 'hugo',
    title: 'Hugo project (.zip)',
    caption: 'Website code to build with Hugo',
    icon: FolderCode,
  },
  { id: 'html', title: 'HTML', caption: 'Web page', icon: Code2 },
  { id: 'svg', title: 'SVG', caption: 'Editable vector', icon: PenTool },
  { id: 'gladoffice', title: 'Project file', caption: 'Re-editable .glad', icon: FileBox },
]

/** the formats in For developers at the end of the list */
export const DEVELOPER: Format[] = ['hyperframes', 'remotion', 'astro', 'hugo']

export const isProject = (format: Format): format is Framework =>
  format === 'astro' || format === 'hugo'

/** what the HTML export becomes, by document kind */
export const HTML_CAPTION: Record<DocKind, string> = {
  deck: 'Presentation with animations',
  site: 'Website, page by page',
  app: 'Clickable app prototype',
  design: 'Web page',
  video: 'Web page',
}

const PPTX: FormatTile = {
  id: 'pptx',
  title: 'PowerPoint',
  caption: 'Editable slides (.pptx)',
  icon: Presentation,
}

const HANDOUTS: FormatTile = {
  id: 'handouts',
  title: 'Handouts (Word)',
  caption: 'Slides with their notes',
  icon: NotebookText,
}

const WORD: FormatTile = {
  id: 'docx',
  title: 'Word',
  caption: 'Editable document (.docx)',
  icon: FileType,
}

/**
 * The tiles the Export dialog shows for a document (`kind`, `video`: a video document), in
 * order: video, GIF and HyperFrames only where it plays as video, Remotion for a video
 * document or a deck, and Astro and Hugo for a website or app. A deck exports to PowerPoint first (when the host
 * writes it, `toPptx`) and has handouts, a design exports to PowerPoint and Word last.
 * The dialog and the command search (its "Export as <format>" entries) both read this list.
 */
export function exportTiles(kind: DocKind, video: boolean, toPptx: boolean): FormatTile[] {
  const websiteOrApp = kind === 'site' || kind === 'app'
  const shown = (
    playsAsVideo(kind)
      ? FORMATS
      : FORMATS.filter((f) => !['video', 'gif', 'hyperframes'].includes(f.id))
  ).filter(
    (f) =>
      (f.id !== 'remotion' || video || exportsToRemotion(kind)) &&
      (!isProject(f.id) || websiteOrApp),
  )
  if (kind === 'deck') return [...(toPptx ? [PPTX] : []), HANDOUTS, ...shown]
  if (kind === 'design') return [...shown, ...(toPptx ? [PPTX] : []), WORD]
  return shown
}

/** the notice of what a HyperFrames export could not carry; '' when nothing */
export const hyperFramesNotice = (lossy: LossyItem[]): string => {
  const names = (sound: boolean) =>
    [...new Set(lossy.filter((l) => (l.what === 'duck') === sound).map((l) => l.name))].join(', ')
  const [elements, music] = [names(false), names(true)]
  const motion =
    elements && t('Exported. Some motion stays at its end state: {elements}', { elements })
  if (!music) return motion
  const sound = t('The music does not get quieter under the voice: {names}', { names: music })
  return motion ? `${motion}\n${sound}` : t('Exported. {notes}', { notes: sound })
}

/**
 * The notice after a video export, for the Export dialog and the AI's export alike: what it
 * could not do as the show does.
 */
export const videoNotice = (
  notes: string[],
  simplified: string[],
  skipped: string[],
  ext: string,
  container: 'mp4' | 'webm',
): string => {
  const lines: string[] = []
  for (const n of notes) {
    if (n === 'fallback') {
      const formats = {
        format: container === 'mp4' ? 'MP4' : 'WebM',
        other: ext === 'mp4' ? 'MP4' : 'WebM',
      }
      lines.push(
        notes.includes('mp4-size')
          ? t(
              'This browser cannot write {format} at this size and frame rate, so the video was saved as {other}; a lower resolution or frame rate may give {format}.',
              formats,
            )
          : t('This browser cannot write {format}, so the video was saved as {other}.', formats),
      )
    } else if (n === 'opus-sound')
      lines.push(
        t(
          'The sound is Opus because this browser cannot encode AAC; some players and apps may not play it.',
        ),
      )
    else if (n === 'morph') lines.push(t('Morph plays as a fade.'))
    else if (n === 'poster') lines.push(t('Videos in the pages show their poster frame.'))
    else if (n === 'no-sound')
      lines.push(t('This browser cannot write sound into a video, so this one has none.'))
    else if (n === 'gif-no-sound') lines.push(t('An animated GIF has no sound.'))
    else if (n === 'image-no-sound')
      lines.push(
        t('An animated {format} has no sound.', { format: ext === 'webp' ? 'WebP' : 'APNG' }),
      )
    else if (n === 'artwork-still')
      lines.push(t('An animated picture from another app is shown still in the video.'))
    else if (n === 'code-not-run') lines.push(t('Some code did not run, so its poster is shown.'))
    else if (n === 'living-still')
      lines.push(t('Living photos are shown still: this browser cannot draw them (no WebGL).'))
    else if (n === 'no-filters')
      lines.push(
        t(
          'This browser cannot draw some of the blurs, shadows and color changes in a video, so they are missing. Chrome, Edge and Firefox can.',
        ),
      )
    else if (n === 'lightfield-still') lines.push(t('Light fields are shown still in the video.'))
    else if (n === 'sound-skipped')
      lines.push(
        t('Some sounds could not be read and are left out: {names}', {
          names: skipped.join(', '),
        }),
      )
    else if (n === 'simplified')
      lines.push(
        t('Some motion is simplified in video: {effects}', { effects: simplified.join(', ') }),
      )
  }
  // a line each: some notes end in names, with no full stop of their own
  return lines.length ? t('Exported. {notes}', { notes: lines.join('\n') }) : t('Exported')
}
