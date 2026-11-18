// SPDX-License-Identifier: Apache-2.0
// The Export dialog's formats and its notice after a video export (ExportDialog.svelte).
import {
  Clapperboard,
  Code2,
  FileBox,
  FileImage,
  FileText,
  Film,
  FolderCode,
  Image,
  ImagePlay,
  PenTool,
  Presentation,
} from 'lucide'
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
  | 'html'
  | 'svg'
  | 'gladoffice'

export interface FormatTile {
  id: Format
  title: string
  caption: string
  icon: typeof Image
}

export const FORMATS: FormatTile[] = [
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
  // docs/spec/video.md, 13: a Remotion project (video documents only)
  {
    id: 'remotion',
    title: 'Remotion project (.zip)',
    caption: 'React code to render with Remotion',
    icon: FolderCode,
  },
  { id: 'html', title: 'HTML', caption: 'Web page', icon: Code2 },
  { id: 'svg', title: 'SVG', caption: 'Editable vector', icon: PenTool },
  { id: 'gladoffice', title: 'Project file', caption: 'Re-editable .glad', icon: FileBox },
]

/** the formats for developers, apart at the end of the list (docs/spec/video.md, 4) */
export const DEVELOPER: Format[] = ['hyperframes', 'remotion']

/** what the HTML export becomes, by document kind */
export const HTML_CAPTION: Record<DocKind, string> = {
  deck: 'Presentation with animations',
  site: 'Website, page by page',
  app: 'Clickable app prototype',
  design: 'Web page',
  video: 'Web page',
}

export const PPTX = {
  id: 'pptx' as const,
  title: 'PowerPoint',
  caption: 'Editable slides (.pptx)',
  icon: Presentation,
}

/** the notice after a video export: what it could not do as the show does */
export const videoNotice = (
  notes: string[],
  simplified: string[],
  skipped: string[],
  ext: string,
  container: 'mp4' | 'webm',
): string => {
  const lines: string[] = []
  for (const n of notes) {
    if (n === 'fallback')
      lines.push(
        t('This browser cannot write {format}, so the video was saved as {other}.', {
          format: container === 'mp4' ? 'MP4' : 'WebM',
          other: ext === 'mp4' ? 'MP4' : 'WebM',
        }),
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
    else if (n === 'living-still')
      lines.push(t('Living photos are shown still: this browser cannot draw them (no WebGL).'))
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
  return lines.length ? t('Exported. {notes}', { notes: lines.join(' ') }) : t('Exported')
}
