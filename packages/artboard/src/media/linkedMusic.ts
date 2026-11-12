// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in the Music editor (docs/spec/picture-editor.md, Linked tab; editors.md, Background
 * music): the page's background music, its stored score or else its library piece, opened
 * in a linked Music tab whose Save renders the score into the clip and stores the score in
 * `music.score`, in one undo step, keeping the element's volume, loop and effect. Loaded
 * when first used.
 */
import type { EditorContext } from '@gladoffice/platform'
import type { MusicDoc } from '@gladoffice/music-core'
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement, MediaElement } from '../types'
import { decodeDataUrl } from '../export/html/assets'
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

/**
 * The score of a page's background music, the one place that reads it: the edited score
 * stored with the document, else the library piece it came from; null for an upload.
 */
export async function backgroundMusicScore(
  music: NonNullable<MediaElement['music']>,
): Promise<Uint8Array | null> {
  const stored = music.score ? decodeDataUrl(music.score) : null
  if (stored) return stored.bytes
  if (!music.piece) return null
  const { LibraryFiles } = await import('@gladoffice/music-library')
  return new TextEncoder().encode(await new LibraryFiles().piece(music.piece))
}

export async function openLinkedMusic(
  openLinked: NonNullable<EditorContext['openLinked']>,
  id: string,
): Promise<void> {
  const music = clipById(id)?.music
  const bytes = music ? await backgroundMusicScore(music) : null
  if (!music || !bytes) return
  const name = music.name
  openLinked(
    {
      id: crypto.randomUUID(),
      name: `${name}.gladmusic`,
      bytes,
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
        const score = dataUrlOf(file.bytes, MUSIC_FILE)
        if (!clipById(id)) return 'gone'
        // the clip and the score it was rendered from change together, one undo step
        editor.mapDocument((draft) => {
          for (const page of draft.pages) {
            const target = findElement(page, id)
            if (target?.type === 'media' && target.music) {
              target.src = src
              target.mimeType = MUSIC_MIME
              target.music = { ...target.music, score }
            }
          }
        })
        return 'saved'
      },
    },
  )
}
