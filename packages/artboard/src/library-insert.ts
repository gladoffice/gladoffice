// SPDX-License-Identifier: Apache-2.0
/**
 * An item an insert-mode library chose (docs/spec/libraries.md, 5), put in as the editor's own
 * insert controls put it, one undo step each: a picture as an upload is placed, or as the
 * page's background picture as Format Background's Insert image sets it; an SVG asset as
 * native elements (a sample without the library metadata as a picture); a sound as an audio
 * element from its WAV file, in a video as a clip on the sound effects lane at the playhead,
 * or as the sound of the transition or effect whose menu asked for it; a template opens the
 * editor's own library on its preview page. Loaded on the first insert (the handle's
 * `insertLibraryItem`).
 *
 * All or nothing (libraries.md, 3, One write gate): everything slow (reading, decoding,
 * loading code or the template) comes first and changes nothing; the answer is the one
 * synchronous step the shell runs while the file is writable. False, or a step answering
 * false, when it cannot go in: the shell opens the item as a new file and says so.
 */
import type { LibraryApply, LibraryInsertItem } from '@gladoffice/platform'
import type { EditorConfig } from './components/config'
import { isSfxId, loadSfx, sfxInfo, sfxWav } from '@gladoffice/music-core/sfx'
import { giveSound } from './sound/library-target'
import { editor } from './store/editorStore.svelte'
import { importImageFile } from './export/images'
import { mediaFromFile } from './media/import'
import { isVideo } from './video/model'
import { insertElements, type Started } from './components/actions'
import { pictureStart, placePicture, placePixelPicture } from './components/canvas/placeholders'
import { isSvgFile, libraryAssetText } from './media/artwork'
import { backgroundPictureStep } from './components/picture'
import { ui } from './components/uiState.svelte'

/** a step that reports success (a step is never partial: it changes all or nothing) */
const done =
  (run: () => void): LibraryApply =>
  () => {
    run()
    return true
  }

export async function insertLibraryItem(
  item: LibraryInsertItem,
  config: Pick<EditorConfig, 'templates'> = {},
  from = pictureStart(),
): Promise<LibraryApply | false> {
  if (item.library === 'templates') return templateStep(item, config)
  if (item.library === 'sounds') {
    const { sound } = item
    if (!isSfxId(sound)) return false
    if (item.into === 'effect') return () => giveSound(sound)
    return soundStep(sound, item.name, from)
  }
  const { bytes, name, mimeType } = item.file
  const file = new File([bytes.slice()], name, { type: mimeType })
  try {
    if (item.library === 'pictures' && item.into === 'background') {
      // decoded first, and only decoded (the background keeps the file's bytes): a picture
      // that cannot be read is refused, never a broken background
      if (isSvgFile(file)) await importImageFile(file)
      else (await createImageBitmap(file)).close()
      return (await backgroundPictureStep(file, from.page)) ?? false
    }
    // a library-format SVG asset goes in natively
    const text = await libraryAssetText(file)
    if (text) {
      const { placeAssetMarkup } = await import('./media/svgAssets')
      const where = item.library === 'svg-assets' && item.pack ? { pack: item.pack } : {}
      return done(() => placeAssetMarkup(text, where, from))
    }
    const { src, aspect, width, height } = await importImageFile(file)
    // pixel art at a whole multiple of its size, its pixels sharp (design-styles.md)
    if (item.library === 'pictures' && item.pixelated && width && height)
      return done(() => placePixelPicture(src, width, height, from))
    return done(() => placePicture(src, aspect, from))
  } catch {
    return false
  }
}

/** a built-in sound: a clip at the playhead in a video, else an audio element as Insert audio */
async function soundStep(id: Parameters<typeof sfxWav>[0], name: string, from: Started) {
  try {
    await loadSfx([id])
  } catch {
    return false
  }
  if (isVideo(editor.doc)) {
    const { addSoundEffect } = await import('./components/video/addClip')
    // the document may have become a deck meanwhile: then it is no clip
    return () => isVideo(editor.doc) && addSoundEffect(sfxInfo(id))
  }
  const file = new File([sfxWav(id).slice()], `${name}.wav`, { type: 'audio/wav' })
  const el = await mediaFromFile(file, editor.doc.width).catch(() => null)
  return !!el && done(() => insertElements([el], { from }))
}

/**
 * a template of this editor's kind, chosen in the shell's template library in insert mode:
 * the editor's own library opens on its preview page, in the shell preview's language, with
 * this document's choices (docs/spec/template-semantics.md, Entry points; the user's choice
 * there is the edit). Its catalogue entry loads first: a catalogue that cannot load is
 * refused, so the shell opens the template apart.
 */
async function templateStep(
  { id, lang }: { id: string; lang: string },
  { templates }: Pick<EditorConfig, 'templates'>,
): Promise<LibraryApply | false> {
  const category = templates?.index.find((summary) => summary.id === id)?.category
  if (!templates || !category) return false
  const { loadCatalog } = await import('./gallery/catalogSearch')
  const meta = (await loadCatalog(templates, [category]).catch(() => [])).find((m) => m.id === id)
  if (!meta) return false
  return () => !editor.masterView && ((ui.templateLibrary = { id, lang, meta }), true)
}
