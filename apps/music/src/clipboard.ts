// SPDX-License-Identifier: Apache-2.0
/**
 * Copy, cut and paste in the editor (docs/spec/music.md, Clipboard and Note entry and
 * editing): the selection becomes a clip, written to the system clipboard as the JSON
 * payload and as MusicXML; a paste is the core `paste` op at the selection.
 */
import {
  CLIP_MIME,
  MUSICXML_CLIP_MIME,
  clipFromMusicXml,
  clipToMusicXml,
  copySelection,
  deleteSelectionOp,
  parseClip,
  sectionContexts,
  type ClipSelection,
  type MusicClip,
  type MusicDoc,
} from '@gladoffice/music-core'
import type { Address } from './controller.svelte'

/** What a copy takes: the selected notes (one voice, the first one's section), else bars. */
export function clipSelection(
  track: string,
  notes: Address[],
  bars: { section: string; bar: number; toBar: number } | null,
): ClipSelection | null {
  const first = notes[0]
  if (first) {
    const inSection = notes.filter((a) => a.section === first.section)
    const last = inSection.at(-1)!
    return {
      kind: 'notes',
      section: first.section,
      bar: first.bar,
      note: first.note,
      toBar: last.bar,
      toNote: last.note,
      track,
      ...(first.voice && first.voice !== 1 ? { voice: first.voice } : {}),
    }
  }
  return bars ? { kind: 'bars', ...bars } : null
}

/** The selection as a clip and its clipboard texts; a cut adds the delete op. */
export function copyClip(doc: MusicDoc, selection: ClipSelection) {
  const clip = copySelection(doc, selection)
  const section = doc.sections.find((s) => s.id === selection.section)!
  const context = sectionContexts(doc, section)[selection.bar - 1]!
  return {
    clip,
    json: JSON.stringify(clip),
    xml: clipToMusicXml(clip, { key: context.key, timeSig: context.timeSig, bpm: doc.global.bpm }),
    cut: deleteSelectionOp(selection),
  }
}

/** Write both clipboard types (and plain text, the JSON) to a copy or cut event. */
export function writeClip(data: DataTransfer, texts: { json: string; xml: string }): void {
  data.setData(CLIP_MIME, texts.json)
  data.setData(MUSICXML_CLIP_MIME, texts.xml)
  data.setData('text/plain', texts.json)
}

/** A clip from a paste event: our JSON first, then MusicXML from another application. */
export function readClip(data: DataTransfer | null): MusicClip | undefined {
  if (!data) return undefined
  const json = data.getData(CLIP_MIME) || data.getData('text/plain')
  const clip = json ? parseClip(json) : undefined
  if (clip) return clip
  const xml = data.getData(MUSICXML_CLIP_MIME)
  if (!xml) return undefined
  try {
    return clipFromMusicXml(xml)
  } catch {
    return undefined
  }
}

/** The paste op at the selection: a notes clip at the selected event, a bars clip at its bar. */
export function pasteOp(clip: MusicClip, track: string, at: Address): Record<string, unknown> {
  return clip.kind === 'notes'
    ? {
        op: 'paste',
        section: at.section,
        bar: at.bar,
        note: at.note,
        track,
        ...(at.voice && at.voice !== 1 ? { voice: at.voice } : {}),
        clip,
      }
    : { op: 'paste', section: at.section, bar: at.bar, track, clip }
}
