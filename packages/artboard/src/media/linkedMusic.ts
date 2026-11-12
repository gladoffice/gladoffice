// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in the Music editor (docs/spec/picture-editor.md, Linked tab; editors.md, Background
 * music): the page's background music, a library piece, opened in a linked Music tab whose
 * Save renders the piece and replaces the clip in one undo step, keeping the element's
 * `music` record, volume, loop and effect. Loaded when first used.
 */
import type { EditorContext } from '@gladoffice/platform'
import type { MusicDoc } from '@gladoffice/music-core'
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement, MediaElement } from '../types'
import { MUSIC_MIME, stereo } from './backgroundMusic'
import { dataUrlOf } from './linked'

const MUSIC_FILE = 'application/vnd.gladoffice.music+json'

/** the background music `id` on whichever page holds it now */
function clipById(id: string): MediaElement | undefined {
  for (const page of editor.doc.pages) {
    const found: CanvasElement | undefined = findElement(page, id)
    if (found?.type === 'media' && found.music) return found
  }
  return undefined
}

export async function openLinkedMusic(
  openLinked: NonNullable<EditorContext['openLinked']>,
  id: string,
): Promise<void> {
  const clip = clipById(id)
  const piece = clip?.music?.piece
  if (!clip || !piece) return
  const { LibraryFiles } = await import('@gladoffice/music-library')
  const text = await new LibraryFiles().piece(piece)
  const name = clip.music!.name
  openLinked(
    {
      id: crypto.randomUUID(),
      name: `${name}.gladmusic`,
      bytes: new TextEncoder().encode(text),
      mimeType: MUSIC_FILE,
      lastModified: Date.now(),
    },
    {
      label: name,
      async save(file) {
        if (!clipById(id)) return 'gone'
        const doc = JSON.parse(new TextDecoder().decode(file.bytes)) as MusicDoc
        // rendered by the preview's synthesizer and encoded as Apply does (BackgroundMusicDialog)
        const [{ PreviewPlayer }, { encodeAudio }] = await Promise.all([
          import('@gladoffice/music-library/view'),
          import('@gladoffice/music/audio-encode'),
        ])
        const player = new PreviewPlayer()
        let bytes: Uint8Array
        try {
          const { left, right, sampleRate } = await player.render(doc)
          bytes = await encodeAudio(stereo([left, right], sampleRate), 'mp3')
        } finally {
          player.dispose()
        }
        const src = dataUrlOf(bytes, MUSIC_MIME)
        if (!clipById(id)) return 'gone'
        editor.mapDocument((draft) => {
          for (const page of draft.pages) {
            const target = findElement(page, id)
            if (target?.type === 'media') {
              target.src = src
              target.mimeType = MUSIC_MIME
            }
          }
        })
        return 'saved'
      },
    },
  )
}
