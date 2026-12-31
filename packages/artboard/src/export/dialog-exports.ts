// SPDX-License-Identifier: Apache-2.0
/**
 * The Export dialog's exports as plain functions (docs/spec/conversions.md, 10.7): the dialog
 * (components/dialogs/ExportDialog.svelte) and the workspace control's `exportAs` (mount.ts)
 * both call these, so a batch export writes what the dialog writes. The heavy writers load
 * on use.
 */
import type { Framework } from '@gladoffice/platform/github-place'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { pageShot } from '../fly-through/shot'
import {
  EXPORT_OPTIONS,
  exportSettingsFor,
  type ExportSettings,
} from '@gladoffice/platform/export-settings'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import type { ArtboardDocument, ColorScheme, DocKind, Page } from '../types'
import { pageHeight } from '../utils/pages'
import { fontsSettled } from '../fonts/loader'
import { htmlOutputFor } from './formats'
import { exportPages, shownPages } from './print'
import { pictureFonts, rasterizePage } from './rasterize'
import type { VideoPlan } from './video/plan'

/** a written export: the file and its name */
interface Written {
  blob: Blob
  file: string
}

interface PictureOptions {
  format: 'png' | 'jpeg'
  /** device-pixel multiplier (the dialog's Quality 1×, 2×, 3×) */
  scale?: number
  /** JPEG quality 0–1 (default 0.92) */
  quality?: number
  /** without the page's background (a PNG's Transparent background) */
  clear?: boolean
  /** an export's shared picture fonts (`pictureFonts()`) */
  fonts?: ReturnType<typeof pictureFonts>
}

const MOTION = ['mp4', 'webm', 'gif', 'apng', 'webp']
/** the formats whose dialog offers Current page or All pages */
const PAGED = ['pdf', 'png', 'zip', 'jpeg', 'svg', 'docx', ...MOTION]

/** the page indexes of an agent's `pages` for `format` (print.ts, exportPages) */
export function exportedPages(doc: ArtboardDocument, range: string, format: string) {
  const pages = PAGED.includes(format)
    ? exportPages(doc, range, MOTION.includes(format))
    : `${format} is always the whole document`
  if (typeof pages === 'string') throw new AgentSurfaceError('invalid', `pages: ${pages}`)
  return pages
}

/** page `index` of `doc` as a picture; `clear` leaves out the fill, picture and fly-through */
export const pagePicture = (doc: ArtboardDocument, index: number, opts: PictureOptions) => {
  const page: Page = doc.pages[index]!
  return rasterizePage(
    opts.clear ? { ...page, background: 'transparent', backgroundImage: undefined } : page,
    doc.width,
    pageHeight(doc, page),
    {
      format: opts.format,
      number: index + 1,
      flyThrough: opts.clear ? undefined : pageShot(doc, page, 'still'),
      ...(opts.scale ? { scale: opts.scale } : {}),
      ...(opts.quality !== undefined ? { quality: opts.quality } : {}),
      ...(opts.fonts ? { fonts: opts.fonts } : {}),
    },
  )
}

/**
 * the pages as pictures, all in one ZIP named `<name>-<ext>.zip` (docs/spec/conversions.md,
 * All pages as one ZIP); `before` runs before page `n` of `total` is drawn, `after` once it is
 */
export async function pagesZip(
  doc: ArtboardDocument,
  name: string,
  opts: Omit<PictureOptions, 'fonts'>,
  hooks: {
    before?: (n: number, total: number) => unknown
    after?: (n: number, total: number) => void
  } = {},
  pages = shownPages(doc),
): Promise<Written> {
  // one set of picture fonts for every page: each font file is fetched once
  const fonts = pictureFonts()
  const total = pages.length
  const pictures: Blob[] = []
  for (const [n, i] of pages.entries()) {
    await hooks.before?.(n + 1, total)
    pictures.push(await pagePicture(doc, i, { ...opts, fonts }))
    hooks.after?.(n + 1, total)
  }
  const ext = opts.format === 'jpeg' ? 'jpg' : 'png'
  const { zipPictures } = await import('./images')
  return { blob: await zipPictures(name, ext, pictures), file: `${name}-${ext}.zip` }
}

/**
 * an agent's or Batch convert's page pictures (`exportAs`), as the dialog writes them: the PNG
 * of `page`, or every page (or `pages`) in a ZIP of PNGs or JPEGs, at the settings' scale
 */
export async function exportedPictures(
  doc: ArtboardDocument,
  name: string,
  format: 'png' | 'zip' | 'jpeg',
  settings: ExportSettings | undefined,
  page: number,
  pages: number[] | undefined,
  after?: (n: number, total: number) => void,
): Promise<Written> {
  const { scale, quality } = exportSettingsFor('images', settings)
  const clear = settings?.transparent === true
  if (format === 'png')
    return { blob: await pagePicture(doc, page, { format, clear, scale }), file: `${name}.png` }
  const picture: PictureOptions =
    format === 'zip'
      ? { format: 'png', clear, scale }
      : { format: 'jpeg', scale, quality: quality! / 100 }
  return pagesZip(doc, name, picture, { after }, pages)
}

/** pages of `doc` as SVG: one file, or a ZIP of several (or of one, with `zip`) */
export async function svgExport(
  doc: ArtboardDocument,
  name: string,
  pages = shownPages(doc),
  opts: {
    onMissingFonts?: (families: string[]) => void
    zip?: boolean
    fontScope?: FontEmbedScope
  } = {},
): Promise<Written> {
  const [{ exportSvg }, { measureTextLines }] = await Promise.all([
    import('./svg'),
    import('./measureText'),
  ])
  await fontsSettled()
  const zip = opts.zip || pages.length > 1
  const blob = await exportSvg(doc, pages, {
    measure: measureTextLines,
    zip,
    ...(opts.onMissingFonts ? { onMissingFonts: opts.onMissingFonts } : {}),
    ...(opts.fontScope ? { fontScope: opts.fontScope } : {}),
  })
  return { blob, file: zip ? `${name}-svg.zip` : `${name}.svg` }
}

/**
 * `doc` as HTML: one file, or its folder as a ZIP (by default a website's or app's);
 * `loadScheme` gives the document's colour scheme (the editor's `loadScheme`)
 */
export async function htmlExport(
  doc: ArtboardDocument,
  name: string,
  kind: DocKind,
  opts: {
    format?: 'folder' | 'single'
    exact?: boolean
    uiLang: string
    onMissingFonts?: (families: string[]) => void
    loadScheme?: () => Promise<ColorScheme | null>
    fontScope?: FontEmbedScope
  },
): Promise<Written> {
  const output = opts.format ?? htmlOutputFor(kind)
  const { exportHtml } = await import('./html/bundle')
  // a website or app carries both colour schemes (docs/spec/editors.md, Light and dark colours)
  const scheme =
    (kind === 'site' || kind === 'app') && opts.loadScheme
      ? await opts.loadScheme().catch(() => null)
      : null
  const blob = await exportHtml(doc, kind, {
    format: output,
    uiLang: opts.uiLang,
    exact: !!opts.exact,
    ...(opts.onMissingFonts ? { onMissingFonts: opts.onMissingFonts } : {}),
    ...(scheme ? { scheme } : {}),
    ...(opts.fontScope ? { fontScope: opts.fontScope } : {}),
  })
  return { blob, file: output === 'folder' ? `${name}-html.zip` : `${name}.html` }
}

/** the frameworks a website or app is exported as a project of */
export type { Framework }

/**
 * a website or app as an Astro or Hugo project (editors/website-app.md, Export): the HTML
 * export's folder re-packaged as `<name>-<framework>.zip`; the packer loads on use
 */
export async function projectExport(
  framework: Framework,
  doc: ArtboardDocument,
  name: string,
  kind: DocKind,
  opts: {
    exact?: boolean
    uiLang: string
    onMissingFonts?: (families: string[]) => void
    loadScheme?: () => Promise<ColorScheme | null>
  },
): Promise<Written> {
  const [{ htmlFolder, htmlPageFiles, zipFiles }, { stableAssets }, project] = await Promise.all([
    import('./html/bundle'),
    import('./html/site-project'),
    framework === 'hugo'
      ? import('./html/hugo').then((m) => m.hugoProject)
      : import('./html/astro').then((m) => m.astroProject),
  ])
  // a website's posts and standard pages are the project's own (Markdown and routes): the
  // folder has the designed pages, the editor's generated previews and drafts left out
  if (kind === 'site') {
    const { publishedSite } = await import('../site/standard')
    doc = publishedSite((await import('../site/post-names')).namedPosts(doc))
    // the generated pages show the home page's header and footer, exported as pages of
    // their own (site-bands.ts)
    const on = doc.site?.standardPages
    if (on?.article || on?.lists || (await import('../site/posts')).postsOf(doc).length)
      doc = (await import('./html/site-bands')).withBands(doc)
  }
  const scheme = opts.loadScheme ? await opts.loadScheme().catch(() => null) : null
  const folder = await stableAssets(
    await htmlFolder(
      doc,
      kind,
      {
        uiLang: opts.uiLang,
        exact: !!opts.exact,
        ...(opts.onMissingFonts ? { onMissingFonts: opts.onMissingFonts } : {}),
        ...(scheme ? { scheme } : {}),
      },
      false,
    ),
    doc.site?.url,
  )
  let blog
  if (kind === 'site') {
    const [{ siteBlog }, { standardStrings }] = await Promise.all([
      import('./html/site-blog'),
      import('../site/standard-strings'),
    ])
    const lang = /<html lang="([^"]+)"/.exec(String(folder.get('index.html')))?.[1] ?? 'en'
    blog = siteBlog(doc, folder, htmlPageFiles(doc, kind), await standardStrings(lang), lang)
  }
  const title = doc.site?.title || doc.name || name
  return {
    blob: await zipFiles(project(folder, name, blog, title)),
    file: `${name}-${framework}.zip`,
  }
}

/** the Export dialog's Seconds per page at its start (5 s) */
export const PER_PAGE_MS = EXPORT_OPTIONS.video.perPage.start * 1000

/** whether a video document has captions to burn in */
export const hasCaptionCues = (doc: ArtboardDocument) =>
  doc.kind === 'video' && !!doc.captions?.cues.some((c) => c.text.trim())

/**
 * the dialog's Sound and Captions when the user has not switched them (docs/spec/video.md,
 * 4 and 10): Sound on when the document has any sound over the planned pages, Captions on
 * when it has any; `planAudio` is the audio planner's (export/video/audio-plan.ts)
 */
export const motionDefaults = (
  doc: ArtboardDocument,
  plan: VideoPlan | null,
  planAudio: ((doc: ArtboardDocument, plan: VideoPlan) => unknown[]) | null,
) => ({
  sound: !!plan && !!planAudio && planAudio(doc, plan).length > 0,
  captions: hasCaptionCues(doc),
})

/** the browser cannot write video: it has no WebCodecs `VideoEncoder` */
const NO_VIDEO_ENCODER = 'This browser cannot write video'

/**
 * the whole document as a video or an animated GIF, APNG or WebP without the dialog
 * (conversions.md 10.7): `video` and `gif` settings (`exportSettingsFor`, seconds per page
 * among them), the dialog's own start values for sound and captions; a video's resolution is
 * its height, an animated picture's its width, the document's aspect kept. The file is named by what was written (the other container when
 * the browser writes only that one).
 */
export async function motionExport(
  doc: ArtboardDocument,
  name: string,
  format: 'mp4' | 'webm' | 'gif' | 'apng' | 'webp',
  settings: ExportSettings,
  onProgress: (done: number, total: number) => void,
  pages = shownPages(doc),
  signal?: AbortSignal,
): Promise<
  Written & { told: { notes: string[]; simplified: string[]; skipped: string[]; ext: string } }
> {
  // an animated picture (GIF, APNG, WebP) is the dialog's Animated GIF: its size, no sound
  const picture = format === 'gif' || format === 'apng' || format === 'webp'
  if (!picture && typeof VideoEncoder === 'undefined') throw new Error(NO_VIDEO_ENCODER)
  // WebP frames this browser writes as PNG (WebKitGTK's OffscreenCanvas): not offered, as
  // the dialog does not offer it, instead of failing on the first frame
  if (format === 'webp' && !(await (await import('./video/webp-probe')).canEncodeWebpFrames()))
    throw new AgentSurfaceError('unsupported', 'This browser cannot write animated WebP.')
  const [{ exportVideo }, { planAudio }, { planVideo }, { trustedCode }] = await Promise.all([
    import('./video'),
    import('./video/audio-plan'),
    import('./video/plan'),
    import('../code/trust.svelte'),
  ])
  const perPage = settings.perPage! * 1000
  const plan = planVideo(doc, { pages, perPage, holds: true })
  const defaults = motionDefaults(doc, plan, planAudio)
  // the export's size is set by the page's short side (plan.ts, outputSize)
  const short = Math.min(doc.width, doc.height)
  const resolution = picture
    ? Math.round((settings.width! * short) / doc.width)
    : Math.round((settings.resolution! * short) / doc.height)
  const out = await exportVideo(
    doc,
    {
      format,
      resolution,
      fps: settings.fps!,
      perPage,
      pages,
      sound: !picture && defaults.sound,
      captions: defaults.captions,
      ...(!picture && settings.videoQuality ? { quality: settings.videoQuality } : {}),
      runCode: trustedCode,
    },
    { onProgress: (done, total) => onProgress(done, total), ...(signal ? { signal } : {}) },
  )
  // what the dialog's notice tells (`videoNotice`), for the caller that shows none of its own
  const { notes, simplified, skipped, ext } = out
  return { blob: out.blob, file: `${name}.${ext}`, told: { notes, simplified, skipped, ext } }
}
