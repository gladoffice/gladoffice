// SPDX-License-Identifier: Apache-2.0
// The HyperFrames export as the Export dialog runs it (docs/spec/video.md, 5): charts
// drawn, new pictures inlined and the fonts carried as the HTML export does, then the
// composition (./write) zipped. Loaded on demand.
import { loadPresetPlayer } from '../../animation/preset-player'
import { hasChart, loadChartRenderer } from '../../chart/render'
import { collectFonts, embeddedFontCss } from '../../fonts/embed'
import { documentText } from '../../layout/direction'
import { readySounds } from '../../sound/sounds'
import type { ArtboardDocument, Page } from '../../types'
import { captionMeasurer } from '../video/captions'
import { captionFontPage } from './captions'
import { documentLanguage } from '../../template-rules/detect-lang.mjs'
import { inlineBlobImages } from '../picture-metadata'
import { renderPageMarkup } from '../html/render'
import { writeComposition, zipComposition, type LossyItem } from './write'
import { strToU8 } from 'fflate'
import { forEachElement } from '../../utils/pages'

interface HyperFramesExport {
  blob: Blob
  /** what CSS keyframes could not carry (the notice names the elements) */
  lossy: LossyItem[]
  /** font families the export does not carry */
  missingFonts: string[]
}

export async function exportHyperFrames(
  source: ArtboardDocument,
  { uiLang = 'en', perPage }: { uiLang?: string; perPage?: number } = {},
): Promise<HyperFramesExport> {
  if (source.pages.some((page) => hasChart(page.elements))) await loadChartRenderer()
  await loadPresetPlayer(source.pages)
  await readySounds(source)
  const doc = await inlineBlobImages(source)
  // the caption font, with the glyphs the captions draw (docs/spec/video.md, 10)
  const captionFonts = captionFontPage(doc)
  const embedded = await collectFonts(captionFonts ? [...doc.pages, captionFonts] : doc.pages)
  const fonts = new Map<string, Uint8Array>()
  for (const f of embedded.fonts) fonts.set(`fonts/${f.path}`, f.bytes)
  for (const l of embedded.licenses) fonts.set(`fonts/${l.path}`, l.bytes)
  const c = writeComposition(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    fontCss: embeddedFontCss(embedded.fonts, (f) => `fonts/${f.path}`),
    lang: documentLanguage(documentText(doc), uiLang).lang,
    ...(perPage ? { perPage } : {}),
    ...(captionFonts
      ? {
          caption: {
            markup: (page: Page) =>
              renderPageMarkup(
                { ...doc, pages: [page] },
                0,
                () => null,
                (u) => u,
              ),
            measurer: await captionMeasurer(doc),
          },
        }
      : {}),
  })
  await withLiveModelClips(doc, c)
  const zip = zipComposition(c, fonts)
  return {
    blob: new Blob([zip as BlobPart], { type: 'application/zip' }),
    lossy: c.lossy,
    missingFonts: embedded.missing,
  }
}

/**
 * A video's moving 3D models play live in the composition (docs/spec/video.md, 12): the
 * exported website viewer (`js/model-viewer.js`) and each GLB (`media/model-n.glb`) join
 * the zip only then. Inside a clip HyperFrames' times are the clip's own, so each model's
 * clock starts with its clip (delay 0).
 */
export async function withLiveModelClips(
  doc: ArtboardDocument,
  c: { html: string; media: Map<string, Uint8Array> },
) {
  if (doc.kind !== 'video') return
  let any = false
  for (const page of doc.pages) forEachElement(page, (el) => void (any ||= el.type === 'model3d'))
  if (!any) return
  const clips = await import('../../model3d/site/clips')
  const moving = clips.movingClips(doc).flat()
  if (!moving.length) return
  const glbs = clips.glbFiles(moving, 'media')
  const html = clips.withModelClips(c.html, moving, {
    src: glbs.src,
    delay: () => 0,
    script: { src: 'js/model-viewer.js' },
  })
  if (!html) return
  const { viewerScript } = await import('../../model3d/site/asset')
  c.html = html
  for (const [path, bytes] of glbs.files) c.media.set(path, bytes)
  c.media.set('js/model-viewer.js', strToU8(await viewerScript()))
}
