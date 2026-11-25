// SPDX-License-Identifier: Apache-2.0
/**
 * What the harness reads from the .docx itself (tools/docs-fidelity/README.md):
 *
 * - Word's own page count, from the `w:lastRenderedPageBreak` markers Word writes at every
 *   page turn it drew when it saved the file (the first page has none, so pages = markers + 1).
 *   A lower bound where Word writes none (a page begun inside a field, an empty page), and
 *   stale when another program changed the file after Word saved it, so it is used only for
 *   a file whose application is Word and that has at least one marker. A file with no marker
 *   may be one page long or may never have been drawn by Word: no answer.
 * - The reference's view of tracked changes. The editor opens a file that has tracked changes in
 *   Simple Markup (deleted text hidden), LibreOffice shows all markup (deleted text struck
 *   through, in the flow); both must show the same. The reference is converted from a copy whose
 *   settings.xml says `<w:revisionView w:insDel="0"/>` (Word's "do not show insertions and
 *   deletions"), which LibreOffice reads as hidden changes: deleted text leaves the flow,
 *   inserted text stays as ordinary text. The corpus file itself is never touched.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import JSZip from 'jszip'

const MARKER = /<w:lastRenderedPageBreak\s*\/?>/g
/** the markup that takes text out of the final view: deleted runs and rows, moved-from text */
const DELETION = /<w:(?:del|moveFrom)[\s/>]/
/** elements after which the schema puts `revisionView`'s successors; the new element goes before the first one found */
const BEFORE_REVISION_VIEW =
  /<w:(?:trackRevisions|doNotTrackMoves|doNotTrackFormatting|documentProtection|autoFormatOverride|styleLockTheme|styleLockQFSet|defaultTabStop)[\s/>]/

/** The markers in a document part; the fallback copy of an `mc:AlternateContent` repeats its choice. */
export function countPageMarkers(xml) {
  return (xml.replace(/<mc:Fallback[\s>][\s\S]*?<\/mc:Fallback>/g, '').match(MARKER) ?? []).length
}

/** Whether `<Application>` of docProps/app.xml names Word. */
export function isWord(appXml) {
  const application = /<Application>([^<]*)<\/Application>/.exec(appXml ?? '')?.[1] ?? ''
  return /microsoft/i.test(application) && /word/i.test(application)
}

/** Whether a part holds tracked deletions (or moved-from text). */
export const hasDeletions = (xml) => DELETION.test(xml)

/**
 * `settings.xml` with Word's "do not show insertions and deletions" set (an existing
 * `revisionView` is replaced). Null when the part is not one this can edit.
 */
export function withDeletionsHidden(settings) {
  if (!/<w:settings[\s>]/.test(settings)) return null
  const view = '<w:revisionView w:insDel="0"/>'
  const bare = settings.replace(/<w:revisionView\b[^>]*?(?:\/>|>[\s\S]*?<\/w:revisionView>)/, '')
  const at = BEFORE_REVISION_VIEW.exec(bare)
  if (at) return bare.slice(0, at.index) + view + bare.slice(at.index)
  const end = bare.lastIndexOf('</w:settings>')
  return end < 0 ? null : bare.slice(0, end) + view + bare.slice(end)
}

const text = async (zip, name) => (zip.file(name) ? zip.file(name).async('string') : null)

/**
 * Reads `file` and resolves with `{ wordPages, application, markers, copy }`: Word's page count
 * (or undefined, see above), and, when the file has tracked deletions, the path of the
 * reference copy written under `outDir` (else undefined: convert the file itself). A file this
 * cannot read as a zip gives an empty answer and is converted as it is.
 */
export async function readDocx(file, outDir) {
  let zip
  try {
    zip = await JSZip.loadAsync(readFileSync(file))
  } catch {
    return {}
  }
  const answer = {}
  const body = (await text(zip, 'word/document.xml')) ?? ''
  const word = isWord(await text(zip, 'docProps/app.xml'))
  const markers = countPageMarkers(body)
  if (word && markers > 0) Object.assign(answer, { wordPages: markers + 1, markers })

  let deletions = hasDeletions(body)
  for (const part of zip.file(/^word\/(?:header|footer|footnotes|endnotes)\d*\.xml$/))
    if (!deletions) deletions = hasDeletions(await part.async('string'))
  const settings = deletions ? await text(zip, 'word/settings.xml') : null
  const hidden = settings === null ? null : withDeletionsHidden(settings)
  if (hidden !== null) {
    zip.file('word/settings.xml', hidden)
    mkdirSync(outDir, { recursive: true })
    answer.copy = join(outDir, basename(file))
    writeFileSync(
      answer.copy,
      await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    )
  }
  return answer
}
