// SPDX-License-Identifier: Apache-2.0
// The Export dialog's file exports on the CLI's design page (docs/spec/conversions.md,
// Headless exports): PDF, page pictures, PowerPoint, HTML, SVG, Word, Slides' handouts, the
// Astro and Hugo projects and the Remotion project, each the app's own
// function (packages/artboard/src/export/), run by exports/design.ts through the headless
// export (design-page-export.ts, formats/headless-export.ts).
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { exportPdf } from '@gladoffice/artboard/export/pdf'
import { exportDocx } from '@gladoffice/artboard/export/docx'
import { exportHandouts } from '@gladoffice/artboard/export/handouts'
import { exportRemotion } from '@gladoffice/artboard/export/remotion/index'
import { shownPages } from '@gladoffice/artboard/export/print'
import {
  htmlExport,
  pagesZip,
  projectExport,
  svgExport,
  type Framework,
} from '@gladoffice/artboard/export/dialog-exports'
import { pptxDocument } from '@gladoffice/artboard/export/pptx-pages'
import { toPptx } from '@gladoffice/artboard/export/pptx-file'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import { useArtboardCss } from './design-page-css'
import { exportProgress, keepExport, startExport } from './design-page-export'

/** Starts an export on the page: the editor's stylesheets, no file, no progress. */
function begin(): void {
  startExport()
  useArtboardCss()
}

/** `--pages`: the page indexes asked (headless-export.ts), else every page not hidden */
interface Paged {
  pages?: number[]
}
const count = (doc: ArtboardDocument, o: Paged) => (o.pages ?? shownPages(doc)).length

/** Keeps `blob` for the CLI; its size in bytes. */
const keep = async (blob: Blob) => keepExport(new Uint8Array(await blob.arrayBuffer()))

/** The dialog's PDF; the families whose text stays in the page picture. */
async function exportPdfFile(doc: ArtboardDocument, o: { scale: number; marks?: boolean } & Paged) {
  begin()
  let missing: string[] = []
  let textLayer = false
  const pictureTexts: string[] = []
  const blob = await exportPdf(doc, {
    scale: o.scale,
    marks: o.marks,
    pageIndexes: o.pages,
    onProgress: exportProgress,
    onMissingFonts: (families) => (missing = families),
    onTextLayer: (selectable) => (textLayer = selectable),
    onPictureTexts: (texts) => pictureTexts.push(...texts),
  })
  const bytes = await keep(blob)
  return { bytes, pages: count(doc, o), missingFonts: missing, textLayer, pictureTexts }
}

/** Every page as a PNG or JPEG, in the dialog's ZIP (`pagesZip`). */
async function exportPictures(
  doc: ArtboardDocument,
  o: { format: 'png' | 'jpeg'; scale: number; quality: number; clear?: boolean } & Paged,
) {
  begin()
  const out = await pagesZip(
    doc,
    'page',
    { format: o.format, scale: o.scale, quality: o.quality / 100, clear: o.clear === true },
    { after: exportProgress },
    o.pages,
  )
  return { bytes: await keep(out.blob), pages: count(doc, o) }
}

/** The dialog's PowerPoint: one slide size; what the file leaves out and plays otherwise. */
async function exportPptxFile(doc: ArtboardDocument, o: { exact?: boolean } = {}) {
  begin()
  exportProgress(0, 1)
  const { clipSlides, withSlideClips } = await import('@gladoffice/artboard/export/pptx-clips')
  const beyond = clipSlides(doc)
  const clips = o.exact ? beyond : []
  const deck = await withSlideClips(pptxDocument(doc), clips, { onProgress: exportProgress })
  const made = await toPptx(deck)
  const { bytes, ...losses } = doc.recording
    ? await (await import('@gladoffice/artboard/talk/narration')).withNarration(made, deck)
    : made
  exportProgress(1, 1)
  return {
    bytes: keepExport(bytes),
    slides: doc.pages.length,
    /** the numbers of the slides written as video clips, and of those only `exact` carries whole */
    clips: clips.map((i) => i + 1),
    beyondClicks: o.exact ? [] : beyond.map((i) => i + 1),
    ...losses,
  }
}

/** The dialog's HTML: a website folder as a ZIP, or one file; the fonts it does not carry. */
async function exportHtmlFile(
  doc: ArtboardDocument,
  o: { format: 'folder' | 'single'; exact: boolean },
) {
  begin()
  exportProgress(0, 1)
  let missing: string[] = []
  const out = await htmlExport(doc, 'page', resolveKind(doc), {
    format: o.format,
    exact: o.exact,
    uiLang: 'en',
    onMissingFonts: (families) => (missing = families),
  })
  exportProgress(1, 1)
  return { bytes: await keep(out.blob), missingFonts: missing }
}

/** The dialog's SVG: one page as one file, several as a ZIP of a file per page; the fonts it does not carry. */
async function exportSvgFile(doc: ArtboardDocument, o: Paged) {
  begin()
  exportProgress(0, 1)
  let missing: string[] = []
  const out = await svgExport(doc, 'page', o.pages, { onMissingFonts: (f) => (missing = f) })
  exportProgress(1, 1)
  return { bytes: await keep(out.blob), pages: count(doc, o), missingFonts: missing }
}

/** The dialog's Word export (docs/spec/design-docx-export.md); what the conversion noticed. */
async function exportDocxFile(doc: ArtboardDocument, o: Paged) {
  begin()
  let warnings: string[] = []
  const blob = await exportDocx(doc, {
    pageIndexes: o.pages,
    onProgress: exportProgress,
    onReport: (report) => (warnings = report.warnings),
  })
  return { bytes: await keep(blob), pages: count(doc, o), warnings }
}

/** Slides' Handouts (Word): a row per slide, its thumbnail and its notes. */
async function exportHandoutsFile(doc: ArtboardDocument) {
  begin()
  const blob = await exportHandouts(doc, {
    label: (n) => `Slide ${n}`,
    onProgress: exportProgress,
  })
  return { bytes: await keep(blob), pages: count(doc, {}) }
}

/** A website or app as an Astro or Hugo project (a ZIP); the fonts it does not carry. */
async function exportProjectFile(doc: ArtboardDocument, o: { name: string; framework: Framework }) {
  begin()
  exportProgress(0, 1)
  let missing: string[] = []
  const kind = resolveKind(doc)
  const out = await projectExport(o.framework, doc, o.name, kind, {
    uiLang: 'en',
    onMissingFonts: (families) => (missing = families),
  })
  exportProgress(1, 1)
  return { bytes: await keep(out.blob), missingFonts: missing }
}

/** A video or deck as a Remotion project (a ZIP); what it leaves out and the fonts it does not carry. */
async function exportRemotionFile(doc: ArtboardDocument) {
  begin()
  exportProgress(0, 1)
  const out = await exportRemotion(doc)
  exportProgress(1, 1)
  return {
    bytes: await keep(out.blob),
    leftOut: out.leftOut.map((l) => ({ name: l.name, what: l.what })),
    missingFonts: out.missingFonts,
  }
}

Object.assign(globalThis, {
  gladofficeExportHandouts: exportHandoutsFile,
  gladofficeExportProject: exportProjectFile,
  gladofficeExportRemotion: exportRemotionFile,
  gladofficeExportPdf: exportPdfFile,
  gladofficeExportPictures: exportPictures,
  gladofficeExportPptx: exportPptxFile,
  gladofficeExportHtml: exportHtmlFile,
  gladofficeExportSvg: exportSvgFile,
  gladofficeExportDocx: exportDocxFile,
})
