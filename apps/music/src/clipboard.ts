// SPDX-License-Identifier: Apache-2.0
/**
 * Copy, cut and paste in the editor (docs/spec/music/format-ops.md, Clipboard;
 * docs/spec/music/editor.md, Note entry and editing): the selection becomes a clip, written to the system clipboard as the JSON
 * payload and as MusicXML; a paste is the core `paste` op at the selection.
 */
import {
  CLIP_MIME,
  MUSICXML_CLIP_MIME,
  chordNote,
  clipToMusicXml,
  copySelection,
  eventPitches,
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

/**
 * The selection as a clip and its clipboard texts; a cut adds the delete op. With
 * `pitch` (one note of a chord selected) the clip is that note alone and the cut removes
 * only that pitch.
 */
export function copyClip(doc: MusicDoc, selection: ClipSelection, pitch?: number) {
  const copied = copySelection(doc, selection)
  const one = pitch !== undefined && copied.kind === 'notes' && selection.kind === 'notes'
  const clip: MusicClip =
    pitch !== undefined && copied.kind === 'notes'
      ? {
          ...copied,
          events: copied.events.map((e) =>
            eventPitches(e).includes(pitch) ? chordNote(e, pitch) : e,
          ),
        }
      : copied
  const section = doc.sections.find((s) => s.id === selection.section)!
  const context = sectionContexts(doc, section)[selection.bar - 1]!
  return {
    clip,
    json: JSON.stringify(clip),
    // the words in the song's default version and its language (Lyric versions)
    xml: clipToMusicXml(clip, {
      key: context.key,
      timeSig: context.timeSig,
      bpm: doc.global.bpm,
      ...(doc.lyrics ? { lyrics: doc.lyrics } : {}),
    }),
    cut:
      one && selection.kind === 'notes'
        ? {
            op: 'deleteNote',
            section: selection.section,
            bar: selection.bar,
            note: selection.note,
            track: selection.track,
            ...(selection.voice ? { voice: selection.voice } : {}),
            pitch,
          }
        : deleteSelectionOp(selection),
  }
}

/** Write both clipboard types (and plain text, the JSON) to a copy or cut event. */
export function writeClip(data: DataTransfer, texts: { json: string; xml: string }): void {
  data.setData(CLIP_MIME, texts.json)
  data.setData(MUSICXML_CLIP_MIME, texts.xml)
  data.setData('text/plain', texts.json)
}

/**
 * The clip a paste event carries: our JSON, else MusicXML from another application, else `last`,
 * the editor's own last copy. The MusicXML reader loads with the first such paste, not with the
 * editor (quality.md, First-open time); a failed load rejects, never pastes `last` in its place.
 */
export function readClip(
  data: DataTransfer | null,
  last?: MusicClip,
): MusicClip | Promise<MusicClip | undefined> | undefined {
  const json = data?.getData(CLIP_MIME) || data?.getData('text/plain')
  const clip = json ? parseClip(json) : undefined
  const xml = clip ? '' : data?.getData(MUSICXML_CLIP_MIME)
  return xml ? readXmlClip(xml).then((read) => read ?? last) : (clip ?? last)
}

/**
 * The clip for the bar menu's paste, which has no paste event: the system clipboard's where the
 * browser lets the page read it, and none when that holds something else; where the browser refuses,
 * the editor's last copy, unless when asked the focus had been elsewhere or a field's text had been
 * copied since: something newer may be there.
 */
export async function menuClip(last: {
  clip?: MusicClip
  mayBeOlder?: boolean
}): Promise<MusicClip | undefined> {
  // the browser's question about reading takes the focus itself
  const { clip, mayBeOlder } = last
  try {
    return parseClip(await navigator.clipboard.readText())
  } catch {
    return mayBeOlder ? undefined : clip
  }
}

async function readXmlClip(xml: string): Promise<MusicClip | undefined> {
  const { clipFromMusicXml } = await import('./import-score')
  try {
    return clipFromMusicXml(xml)
  } catch {
    return undefined
  }
}

/** Whether a paste with `room` bars left in the section left some of the clip out. */
export const pasteWasCut = (clip: MusicClip, room: number, summary: string[]): boolean =>
  clip.kind === 'bars' ? clip.bars.length > room : /cut at the section's end/.test(summary.join())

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
