// SPDX-License-Identifier: Apache-2.0
// The sound of a page with a living picture (docs/spec/living-photo.md, 4.5): a built-in loop
// as an ordinary audio clip that starts with the page, placed as background music is, beside it.
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { soundLabelsIn } from '@gladoffice/music-library/sound/label-names'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { setPlaysWithSlide } from '../../../animation/effects'
import { isLiving } from '../../../animation/living'
import { locale } from '../../../i18n/locale.svelte'
import { isBackgroundMusic, MUSIC_ICON } from '../../../media/backgroundMusic'
import { createMedia } from '../../../media/media'
import { loopSoundOf } from '../../../sound/loop-sound'
import { editor } from '../../../store/editorStore.svelte'
import type { Page } from '../../../types'
import { forEachElement } from '../../../utils/pages'

/** the sounds the row lists, the ones that suit a water, sky, night or fire picture */
export const AMBIENCE: readonly SfxId[] = [
  'waves-loop',
  'lake-shore-loop',
  'stream-loop',
  'waterfall-loop',
  'rain-loop',
  'storm-loop',
  'wind-loop',
  'leaves-loop',
  'dawn-chorus-loop',
  'forest-loop',
  'crickets-loop',
  'campfire-loop',
]

/** the page's own loop: the one the row shows and replaces */
export const ambienceOf = (page: Page) => page.elements.find((el) => loopSoundOf(el))

let asked = 0

/**
 * Gives the page `sound` over and over, or none, as one undo step. Nothing is written when
 * another choice came meanwhile, or the picture `id` is no longer a living picture there.
 */
export async function setAmbience(id: string, sound: SfxId | undefined): Promise<void> {
  const turn = ++asked
  const pageId = editor.page.id
  const made = sound && (await clipOf(sound))
  if (turn !== asked) return
  editor.mapApart((doc) => {
    const page = doc.pages.find((p) => p.id === pageId)
    let living = false
    if (page) forEachElement(page, (el) => void (living ||= el.id === id && isLiving(el)))
    if (!page || !living) return
    const old = ambienceOf(page)
    const rest = page.elements.filter((el) => el !== old)
    if (made) {
      const below = rest.some(isBackgroundMusic) ? MUSIC_ICON + 16 : 0
      const el = createMedia({
        ...made,
        kind: 'audio',
        mimeType: 'audio/wav',
        x: old?.x ?? doc.width - MUSIC_ICON - 16,
        y: old?.y ?? 16 + below,
        width: old?.width ?? MUSIC_ICON,
        height: old?.height ?? MUSIC_ICON,
      })
      el.loop = true
      // the volume set on the sound before it stays
      if (old?.type === 'media' && old.volume !== undefined) el.volume = old.volume
      // before the page's own effects, whose delays it would else wait for
      setPlaysWithSlide(el, true, -1)
      rest.push(el)
    }
    page.elements = rest
  })
}

async function clipOf(id: SfxId) {
  const [{ loadSfx, sfxWav }, names] = await Promise.all([
    import('@gladoffice/music-core/sfx'),
    soundLabelsIn(locale.current),
  ])
  await loadSfx([id])
  return { src: bytesToDataUrl(sfxWav(id), 'audio/wav'), name: names[id] }
}
