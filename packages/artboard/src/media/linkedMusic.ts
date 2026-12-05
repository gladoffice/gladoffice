// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in the Music editor (docs/spec/image-editor.md, Linked tab; editors.md, Background
 * music): the page's background music, its stored score or else its library piece, opened
 * in a linked Music tab whose Save renders the score into the clip with Apply's own render
 * and the stored trim and fades, and stores the score in `music.score` (`edited`), in one undo step,
 * keeping the element's volume, loop and effect. Loaded when first used.
 */
import type { EditorContext } from '@gladoffice/platform'
import { openMusicFile } from '@gladoffice/music-core/file'
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement, MediaElement } from '../types'
import { GLADMUSIC_MIME, backgroundMusicScore, renderMusicClip } from './backgroundMusic'
import { bytesToDataUrl } from '@gladoffice/platform/base64'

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
  const music = clipById(id)?.music
  const bytes = music ? await backgroundMusicScore(music) : null
  if (!music || !bytes) return
  const name = music.name
  openLinked(
    {
      id: crypto.randomUUID(),
      name: `${name}.gladmusic`,
      bytes,
      mimeType: GLADMUSIC_MIME,
      lastModified: Date.now(),
    },
    {
      label: name,
      async save(file) {
        if (!clipById(id)) return 'gone'
        // through the strict gate: a kept sound is checked before it renders (music.md)
        const { doc } = await openMusicFile(file.bytes)
        // Apply's own render (BackgroundMusicDialog), with the trim and fades Apply baked in
        const { PreviewPlayer } = await import('@gladoffice/music-library/view')
        const player = new PreviewPlayer()
        let clip: Awaited<ReturnType<typeof renderMusicClip>>
        try {
          clip = await renderMusicClip(doc, clipById(id)?.music?.trim, player)
        } finally {
          player.dispose()
        }
        const score = bytesToDataUrl(file.bytes, GLADMUSIC_MIME)
        if (!clipById(id)) return 'gone'
        // the clip, the score it was rendered from and its trim change together, one undo step
        editor.mapDocument((draft) => {
          for (const page of draft.pages) {
            const target = findElement(page, id)
            if (target?.type === 'media' && target.music) {
              target.src = clip.src
              target.mimeType = clip.mimeType
              target.music = { ...target.music, score, edited: true, trim: clip.trim }
            }
          }
        })
        return 'saved'
      },
    },
  )
}
