// SPDX-License-Identifier: Apache-2.0
// Uploads › Photos to pages, and in a video Photos and music to video (docs/spec/photo-film.md):
// the chosen photos read, a video's music picked where it has none, the pages made in one undo
// step. Loaded on use.
import { heardMusic, readPhotos } from '../agent/photo-host'
import { importImageFile } from '../export/images'
import { t } from '../i18n'
import { addPhotos, MOST_PHOTOS, type PhotosAdded } from '../photos/film'
import type { Photo } from '../photos/layout'
import { editor } from '../store/editorStore.svelte'
import type { AudioClip } from '../types'
import { CLIP_REFUSALS } from '../video/clips'
import { isVideo } from '../video/model'
import { errorToast, toast } from './overlays.svelte'

export async function photosToPages(files: readonly File[]): Promise<void> {
  if (files.length > MOST_PHOTOS)
    return toast(t('Choose at most {count} photos at a time.', { count: MOST_PHOTOS }))
  const sources: string[] = []
  for (const file of files)
    try {
      sources.push((await importImageFile(file)).src)
    } catch (error) {
      errorToast(t('Could not import {name}', { name: file.name }), error)
    }
  const read = await readPhotos(sources)
  const photos = sources.flatMap((src) => {
    const found = read.get(src)
    return found ? [{ src, read: found }] : []
  })
  if (!photos.length) return
  if (!isVideo(editor.doc)) return lay(photos)
  const own = editor.doc.audio?.filter((clip) => clip.track === 'music').at(-1)
  if (own) return layTo(photos, own)
  const { openAddClip } = await import('./video/audio/open')
  openAddClip('music', { at: 0, add: (clip) => void layTo(photos, clip) })
}

async function layTo(photos: Photo[], clip: AudioClip): Promise<void> {
  try {
    const { withTempo } = await import('./video/addClip')
    const [known, heard] = await Promise.all([withTempo(clip), heardMusic(clip.src)])
    // the picker cut the clip at the video's end as it was
    const duration = Math.round((heard.duration - (clip.offset ?? 0)) / (clip.rate ?? 1))
    lay(photos, { ...(known.bpm === undefined ? { ...known, ...heard } : known), duration })
  } catch (error) {
    errorToast(t('The music could not be added.'), error)
  }
}

function lay(photos: Photo[], music?: AudioClip): void {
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
