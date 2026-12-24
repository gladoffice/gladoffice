// SPDX-License-Identifier: Apache-2.0
// The Remotion project export as the Export dialog runs it (docs/spec/video.md, 13): charts
// drawn, new pictures inlined and the fonts carried as the HyperFrames export does, then
// the project (./write) zipped. Loaded on demand.
import { hasChart, loadChartRenderer } from '../../chart/render'
import { collectFonts, embeddedFontCss } from '../../fonts/embed'
import type { ArtboardDocument, Page } from '../../types'
import { captionMeasurer } from '../video/captions'
import { captionFontPage } from '../hyperframes/captions'
import { inlineBlobImages } from '../picture-metadata'
import { renderPageMarkup } from '../html/render'
import { writeRemotion, zipRemotion, type LeftOut } from './write'

interface RemotionExport {
  blob: Blob
  /** what the project leaves out (the notice names the elements) */
  leftOut: LeftOut[]
  /** font families the export does not carry */
  missingFonts: string[]
}

export async function exportRemotion(source: ArtboardDocument): Promise<RemotionExport> {
  if (source.pages.some((page) => hasChart(page.elements))) await loadChartRenderer()
  const doc = await inlineBlobImages(source)
  const captionFonts = captionFontPage(doc)
  const embedded = await collectFonts(captionFonts ? [...doc.pages, captionFonts] : doc.pages)
  const fonts = new Map<string, Uint8Array>()
  for (const f of embedded.fonts) fonts.set(`fonts/${f.path}`, f.bytes)
  for (const l of embedded.licenses) fonts.set(`fonts/${l.path}`, l.bytes)
  const project = writeRemotion(doc, {
    scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    fontCss: embeddedFontCss(embedded.fonts, (f) => `fonts/${f.path}`),
    fonts,
    missingFonts: embedded.missing,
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
  return {
    blob: new Blob([zipRemotion(project) as BlobPart], { type: 'application/zip' }),
    leftOut: project.leftOut,
    missingFonts: embedded.missing,
  }
}
