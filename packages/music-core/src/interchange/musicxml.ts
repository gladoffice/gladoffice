// SPDX-License-Identifier: Apache-2.0
/**
 * MusicXML import and export (docs/spec/music.md, Interchange › MusicXML), and MuseScore files,
 * read as the MusicXML they would be (Interchange › MuseScore). The music editor
 * loads this module on use, so what its opening needs (a copy's MusicXML) imports
 * `musicxml-export` itself (quality.md, First-open time).
 */
import { strToU8, unzipSync, zipSync } from 'fflate'
import { decodeText } from '@gladoffice/platform/text'
import { copySelection, type BarsClip } from '../clipboard'
import type { MusicDoc } from '../model'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { descendants, readXml } from './musicxml-xml'
import { importScore } from './musicxml-import'
import { exportScore } from './musicxml-export'

/** An XML file's text: UTF-8, or UTF-8 or UTF-16 by its byte order mark, as XML allows. */
const xmlFileText = (bytes: Uint8Array): string =>
  decodeText(bytes)?.text ?? new TextDecoder('utf-8', { fatal: true }).decode(bytes)

/** The text of a MusicXML or MuseScore file, taken out of its zip when it is compressed. */
export async function musicXmlText(input: Uint8Array | string): Promise<string> {
  if (typeof input === 'string') return input
  if (input[0] !== 0x50 || input[1] !== 0x4b) return xmlFileText(input)
  // the zip checks load with the first compressed score (.mxl, .mscz), not with the editor's
  // first open (quality.md, Budgets); a failed load rejects the open, it never skips a check
  const [
    { assertDeclaredSizesWithinLimits, assertZipInflatesWithinLimits },
    { assertXmlPartsWithinLimit },
  ] = await Promise.all([import('@gladoffice/zip-gate'), import('@gladoffice/platform/zip-parts')])
  // an XML part no parser here could hold (docs/spec/quality.md, Malformed files)
  assertXmlPartsWithinLimit(input)
  await assertZipInflatesWithinLimits(input)
  const files = unzipSync(input)
  assertDeclaredSizesWithinLimits(
    Object.entries(files).map(([name, bytes]) => ({ name, usize: bytes.length })),
  )
  const container = files['META-INF/container.xml']
  // a .mscz's score is at its root, beside its parts' under Excerpts/
  const museScore = Object.keys(files).find((name) => /^[^/]+\.mscx$/i.test(name))
  if (!container && !museScore) throw new Error('MusicXML: MXL is missing META-INF/container.xml')
  const roots = museScore
    ? []
    : descendants(readXml(new TextDecoder().decode(container)), 'rootfile')
  const path =
    museScore ??
    (
      roots.find((r) => r.attrs['media-type'] === 'application/vnd.recordare.musicxml+xml') ??
      roots[0]
    )?.attrs['full-path']
  if (!path || !files[path]) throw new Error('MusicXML: MXL container rootfile is missing')
  return xmlFileText(files[path])
}

/**
 * A score from MusicXML text (`.musicxml`, `.xml`) or compressed `.mxl` bytes, or from a
 * MuseScore file (`.mscz`, `.mscx`), known by its root element.
 */
export async function importMusicXml(
  input: Uint8Array | string,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const text = await musicXmlText(input)
  if (/^[^<]*(?:<[?!][^>]*>\s*)*<museScore[\s>]/.test(text)) {
    const { importMscx } = await import('./mscx')
    return importMscx(text, options)
  }
  return importScore(readXml(text), options)
}

/**
 * MusicXML from another application's clipboard as a bars clip: every part and staff a
 * clip track, every measure a bar, chord symbols kept.
 */
export function clipFromMusicXml(text: string): BarsClip {
  const { doc } = importScore(readXml(text), { defaultMix: false })
  const copied = copySelection(doc, {
    kind: 'bars',
    section: doc.sections[0]!.id,
    bar: 1,
    toBar: doc.sections[0]!.bars.length,
  })
  return copied as BarsClip
}

/** A score as MusicXML 4.0 partwise text, auto tracks written out as notes. */
export function exportMusicXml(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  return exportScore(doc)
}

const MXL_ROOT = 'score.musicxml'
const MXL_CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="${MXL_ROOT}" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>
`

/** MusicXML text as a compressed `.mxl`; a fixed time keeps the same text the same bytes. */
export function mxlFile(
  text: string,
  { mtime = new Date('2026-12-11T00:00:00Z'), level = 9 }: { mtime?: Date; level?: 9 | 6 } = {},
): Uint8Array {
  return zipSync(
    { 'META-INF/container.xml': strToU8(MXL_CONTAINER), [MXL_ROOT]: strToU8(text) },
    { mtime, level },
  )
}
