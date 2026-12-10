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
import { playsAsVideo } from '../../export/formats'
import type { MediaHelp } from '@gladoffice/platform/desktop-media'
import { OPENH264_CREDIT } from '@gladoffice/platform/desktop-openh264'
import { t } from '../../i18n'
import { codecHelpText } from '../../media/codec-help'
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
  | 'astro'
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
  // docs/spec/video.md, 13: a Remotion project (video documents only)
  {
    id: 'remotion',
    title: 'Remotion project (.zip)',
    caption: 'React code to render with Remotion',
    icon: FolderCode,
  },
  // docs/spec/editors/website-app.md, Export: an Astro project for a website or app
  {
    id: 'astro',
    title: 'Astro project (.zip)',
    caption: 'Website code to build with Astro',
    icon: FolderCode,
  },
  { id: 'html', title: 'HTML', caption: 'Web page', icon: Code2 },
  { id: 'svg', title: 'SVG', caption: 'Editable vector', icon: PenTool },
  { id: 'gladoffice', title: 'Project file', caption: 'Re-editable .glad', icon: FileBox },
]

/** the formats in For developers at the end of the list */
export const DEVELOPER: Format[] = ['hyperframes', 'remotion', 'astro']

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
 * document, and Astro for a website or app. A deck exports to PowerPoint first (when the host
 * writes it, `toPptx`) and has handouts, a design exports to PowerPoint and Word last.
 * The dialog and the command search (its "Export as <format>" entries) both read this list.
 */
export function exportTiles(kind: DocKind, video: boolean, toPptx: boolean): FormatTile[] {
  const websiteOrApp = kind === 'site' || kind === 'app'
  const shown = (
    playsAsVideo(kind)
      ? FORMATS
      : FORMATS.filter((f) => !['video', 'gif', 'hyperframes'].includes(f.id))
  ).filter((f) => (f.id !== 'remotion' || video) && (f.id !== 'astro' || websiteOrApp))
  if (kind === 'deck') return [...(toPptx ? [PPTX] : []), HANDOUTS, ...shown]
  if (kind === 'design') return [...shown, ...(toPptx ? [PPTX] : []), WORD]
  return shown
}

/**
 * whether a video export's notes come from an encoder that the Linux desktop app's install
 * advice brings (docs/spec/desktop.md, Linux media): no H.264 encoder (an MP4 written as
 * WebM, `no-h264`) or no AAC encoder (Opus sound in an MP4), the latter only where the
 * advice brings AAC (`help.aac`: not Fedora). Sounds and clips that could not be decoded,
 * and a video without sound, can have other causes: no advice. Without `help`, whether
 * asking for it could matter.
 */
export const needsCodecHelp = (notes: string[], help?: MediaHelp | null) =>
  notes.includes('no-h264') || (notes.includes('opus-sound') && (help?.aac ?? true))

/**
 * whether to ask for the Linux desktop help: for the install advice, or for an AppImage's
 * pointer to OpenH264, which MediaRecorder's WebM offers without `no-h264`
 */
export const asksMediaHelp = (notes: string[]) =>
  needsCodecHelp(notes) || notes.includes('openh264-offer')

/** the help `videoNotice` gets: where it advises, and always in an AppImage */
export const noticeHelp = (notes: string[], asked: MediaHelp | null) =>
  asked && (needsCodecHelp(notes, asked) || asked.appimage) ? asked : null

/**
 * the notice after a video export: what it could not do as the show does; `help`, in the
 * Linux desktop app, names what to install where the system's codecs fell short
 */
export const videoNotice = (
  notes: string[],
  simplified: string[],
  skipped: string[],
  ext: string,
  container: 'mp4' | 'webm',
  help: MediaHelp | null = null,
): string => {
  const lines: string[] = []
  const advise = !!help && needsCodecHelp(notes, help)
  for (const n of notes) {
    if (n === 'fallback') {
      const formats = {
        format: container === 'mp4' ? 'MP4' : 'WebM',
        other: ext === 'mp4' ? 'MP4' : 'WebM',
      }
      // the app's own wording where it says what would give MP4: install advice or, in an
      // AppImage, OpenH264 (also after MediaRecorder's WebM, which has no `no-h264`)
      lines.push(
        (advise && notes.includes('no-h264')) ||
          (help?.appimage && notes.includes('openh264-offer'))
          ? t(
              'GladOffice cannot write {format} on this computer yet, so the video was saved as {other}.',
              formats,
            )
          : notes.includes('mp4-size')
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
    // OpenH264 from Cisco in the Linux desktop app (docs/spec/desktop.md)
    // the credit ends in "Inc.", so the sentence adds no full stop
    else if (n === 'openh264') lines.push(t('Encoded with {credit}', { credit: OPENH264_CREDIT }))
    else if (n === 'openh264-unavailable')
      lines.push(
        t(
          'OpenH264 from Cisco could not be downloaded or loaded, so it was not used; see Settings › Video export.',
        ),
      )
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
  // an AppImage loads only its own plugins: no install helps it, OpenH264 does
  const appimage = !!help?.appimage
  if (advise && !appimage) lines.push(codecHelpText(help!))
  // the alternative to the install advice, so it comes after it
  if (notes.includes('openh264-offer'))
    lines.push(
      appimage
        ? t('Turn on “{credit}” in Settings › Video export to write MP4.', {
            credit: OPENH264_CREDIT,
          })
        : t('Or turn on “{credit}” in Settings › Video export to write MP4.', {
            credit: OPENH264_CREDIT,
          }),
    )
  // a line each: some notes end in names or in Cisco's credit, with no full stop of their own
  return lines.length ? t('Exported. {notes}', { notes: lines.join('\n') }) : t('Exported')
}

/**
 * The notice after a video export and the help it names, for the Export dialog and Batch
 * convert alike (docs/spec/desktop.md, Linux media); the desktop app is asked only when the
 * notes could get advice. `ask` is the tests'.
 */
export async function exportNotice(
  out: { notes: string[]; simplified: string[]; skipped: string[]; ext: string },
  container: 'mp4' | 'webm',
  // the video is already encoded: a help chunk that fails to load (offline after a deploy)
  // only drops the help
  ask: () => Promise<MediaHelp | null> = () =>
    import('@gladoffice/platform/desktop-media')
      .then((media) => media.linuxMediaHelp())
      .catch(() => null),
): Promise<{ text: string; help: MediaHelp | null }> {
  const help = noticeHelp(out.notes, asksMediaHelp(out.notes) ? await ask() : null)
  return {
    text: videoNotice(out.notes, out.simplified, out.skipped, out.ext, container, help),
    help,
  }
}
