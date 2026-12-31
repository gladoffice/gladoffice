// SPDX-License-Identifier: Apache-2.0
// Uploads › Photos to pages, and in a video Photos and music to video (docs/spec/photo-film.md):
// the chosen photos read, a video's music picked where it has none, the pages made in one undo
// step. Loaded on use.
import { heardMusic, readPhotos } from '../agent/photo-host'
import { importImageFile } from '../export/images'
import { t } from '../i18n'
import { probeMedia } from '../media/probe'
import { addPhotos, heardClip, MOST_PHOTOS, musicOf, type PhotosAdded } from '../photos/film'
import type { Photo } from '../photos/layout'
import { editor } from '../store/editorStore.svelte'
import type { AudioClip } from '../types'
import { CLIP_REFUSALS } from '../video/clips'
import { isVideo } from '../video/model'
import { errorToast, toast } from './overlays.svelte'

export async function photosToPages(files: readonly File[]): Promise<void> {
  if (files.length > MOST_PHOTOS)
    return toast(t('Choose at most {count} photos at a time.', { count: MOST_PHOTOS }))
  // another document may be open once the files are read or the music is chosen
  const { opened } = editor
  const photos: Photo[] = []
  for (const file of files)
    try {
      const { src } = await importImageFile(file)
      const read = (await readPhotos([src])).get(src)
      if (!read) throw new Error('the picture could not be decoded')
      photos.push({ src, read })
    } catch (error) {
      errorToast(t('Could not import {name}', { name: file.name }), error)
    }
  if (!photos.length || editor.opened !== opened) return
  if (!isVideo(editor.doc)) return lay(photos, opened)
  const own = musicOf(editor.doc)
  if (own) return layTo(photos, opened, own)
  const { openAddClip } = await import('./video/audio/open')
  openAddClip('music', { at: 0, add: (clip) => void layTo(photos, opened, clip) })
}

async function layTo(photos: Photo[], opened: number, clip: AudioClip): Promise<void> {
  try {
    const { withTempo } = await import('./video/addClip')
    const known = await withTempo(clip)
    // the whole length: the picker cut the clip at the video's end as it was
    const duration = known.bpm && (await probeMedia(clip.src))?.duration
    lay(photos, opened, heardClip(known, duration ? { duration } : await heardMusic(clip.src)))
  } catch (error) {
    errorToast(t('The music could not be added.'), error)
  }
}

function lay(photos: Photo[], opened: number, music?: AudioClip): void {
  if (editor.opened !== opened) return
  let added: PhotosAdded | undefined
  try {
    editor.mapApart((doc) => {
      added = addPhotos(doc, photos, { music })
    })
  } catch {
    // the one refusal: no room before the 30 minutes a video may last
    return toast(t(CLIP_REFUSALS['past-end']))
  }
  editor.setPageIndex(editor.doc.pages.findIndex((page) => page.id === added!.pages[0]))
  if (music && added!.bpm === undefined)
    toast(t('No steady beat was heard in the music, so the photos change at even times.'))
}
