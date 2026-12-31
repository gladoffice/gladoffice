// SPDX-License-Identifier: Apache-2.0
// Opens the one dialog of Generate a picture and Generative fill, loaded on first use
// (docs/spec/generated-pictures.md, What the user does).
import { mount, unmount } from 'svelte'
import { normalizeLang } from '@gladoffice/i18n'
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en, type PictureStrings } from './picture-locales/en'
import PictureDialog from './PictureDialog.svelte'
import { makePictures, pictureMaker, type PictureRequest } from './pictures'

export interface PictureAsk {
  lang?: string
  /** width over height of the frame; absent: the user chooses the shape */
  aspect?: number
  /** the picture there now (PNG data URL): the user may have it changed; made as `fill` is */
  image?: () => Promise<string>
  /** the picture and masks of a fill, made only once the user presses Generate */
  fill?: () => Promise<NonNullable<PictureRequest['fill']>>
  /** aborts when the editor closes */
  signal?: AbortSignal
}
export interface MadePicture {
  blob: Blob
  prompt: string
  /** made from `image`: the prompt says what to change, not what the picture shows */
  changed: boolean
  /** the provider's name and the model, for the document's mark */
  by: string
  model: string
}

const strings = lazyStrings<PictureStrings>(
  en,
  import.meta.glob<{ default: PictureStrings }>([
    './picture-locales/*.ts',
    '!./picture-locales/en.ts',
  ]),
)

/** The picture the user had made, or null: cancelled, or no provider that makes pictures. */
export async function askPicture(ask: PictureAsk = {}): Promise<MadePicture | null> {
  const lang = normalizeLang(ask.lang ?? document.documentElement.lang)
  const [maker, words] = await Promise.all([pictureMaker(), strings.stringsFor(lang)])
  if (!maker || ask.signal?.aborted) return null
  return new Promise((resolve) => {
    let ended = false
    const done = (made: MadePicture | null) => {
      if (ended) return
      ended = true
      ask.signal?.removeEventListener('abort', cancelled)
      void unmount(dialog)
      resolve(made)
    }
    const cancelled = () => done(null)
    const dialog = mount(PictureDialog, {
      target: document.body,
      props: { ask, maker, lang, words, text: strings.text, make: makePictures, done },
    })
    ask.signal?.addEventListener('abort', cancelled, { once: true })
  })
}
