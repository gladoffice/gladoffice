// SPDX-License-Identifier: Apache-2.0
/**
 * An item an insert-mode library chose (docs/spec/libraries.md, 5), put in as the editor's own
 * insert controls put it, one undo step each: a picture as an upload is placed, or as the
 * page's background picture as Format Background's Insert image sets it; an SVG asset as
 * native elements (a sample without the library metadata as a picture); a sound as an audio
 * element from its WAV file, or in a video as a clip on the sound effects lane at the
 * playhead; a template as the Templates panel's tiles use one (its Use this template
 * dialog). Loaded on the first insert (the handle's `insertLibraryItem`).
 */
import type { LibraryInsertItem } from '@gladoffice/platform'
import type { EditorConfig } from './components/config'
import { isSfxId, sfxWav, type SfxId } from '@gladoffice/music-core/sfx'
import { t } from './i18n'
import { editor } from './store/editorStore.svelte'
import { importImageFile } from './export/images'
import { mediaFromFile } from './media/import'
import { isVideo } from './video/model'
import { insertElements } from './components/actions'
import { placeAssetFile, placePicture, placePixelPicture } from './components/canvas/placeholders'
import { setBackgroundPicture } from './components/picture'
import { errorToast, toast } from './components/overlays.svelte'

export async function insertLibraryItem(
  item: LibraryInsertItem,
  config: Pick<EditorConfig, 'templates' | 'onCreateDocument'> = {},
): Promise<void> {
  if (item.library === 'templates') return useTemplate(item, config)
  if (item.library === 'sounds') {
    if (isSfxId(item.sound)) await insertSound(item.sound, item.name)
    return
  }
  const { bytes, name, mimeType } = item.file
  const file = new File([bytes.slice()], name, { type: mimeType })
  if (item.library === 'pictures' && item.into === 'background') return setBackgroundPicture(file)
  try {
    // a library-format SVG asset goes in natively (it tells its own failure)
    if (
      await placeAssetFile(
        file,
        item.library === 'svg-assets' && item.pack ? { pack: item.pack } : {},
      )
    )
      return
    const { src, aspect, width, height } = await importImageFile(file)
    // pixel art at a whole multiple of its size, its pixels sharp (design-styles.md)
    if (item.library === 'pictures' && item.pixelated && width && height)
      placePixelPicture(src, width, height)
    else placePicture(src, aspect)
  } catch (error) {
    errorToast(t('Could not import {name}', { name }), error)
  }
}

/** a built-in sound: a clip at the playhead in a video, else an audio element as Insert audio */
async function insertSound(id: SfxId, name: string): Promise<void> {
  if (isVideo(editor.doc)) {
    const { addSoundEffect } = await import('./components/video/addClip')
    return addSoundEffect(id)
  }
  const file = new File([sfxWav(id).slice()], `${name}.wav`, { type: 'audio/wav' })
  const el = await mediaFromFile(file, editor.doc.width).catch(() => null)
  if (el) insertElements([el])
  else toast(t('Could not import {name}', { name: file.name }))
}

/**
 * a template of this editor's kind, chosen in the template library the Templates panel
 * opened: the panel's own path (docs/spec/libraries.md, 5), in the preview's language
 */
async function useTemplate(
  { id, lang }: { id: string; lang: string },
  { templates, onCreateDocument }: Pick<EditorConfig, 'templates' | 'onCreateDocument'>,
): Promise<void> {
  const category = templates?.index.find((summary) => summary.id === id)?.category
  const metas = category ? await templates!.loadCategory(category).catch(() => []) : []
  const meta = metas.find((m) => m.id === id)
  if (!meta) return errorToast(t('Could not load template'))
  const { useLibraryTemplate } = await import('./components/panels/templates')
  await useLibraryTemplate(meta, templates!.load, onCreateDocument, lang)
}
