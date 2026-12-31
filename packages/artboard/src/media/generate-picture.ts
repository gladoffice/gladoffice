// SPDX-License-Identifier: Apache-2.0
// Generate a picture (docs/spec/generated-pictures.md): the user's own provider draws it, and it
// goes in as an uploaded picture does. Loaded on first use, by the controls and the assistant.
import { askPicture } from '@gladoffice/ai-web/picture-dialog'
import {
  makePicture,
  PictureError,
  pictureMaker,
  pictureProblemEnglish,
} from '@gladoffice/ai-web/pictures'
import { imageTarget, locate } from '../agent/op-common'
import { insertElements, pictureWidth, startedHere } from '../components/actions'
import { errorToast } from '../components/overlays.svelte'
import { importImageFile } from '../export/images'
import { t } from '../i18n'
import { locale } from '../i18n/locale.svelte'
import { editor, findElement } from '../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement } from '../types'
import { GENERATED_MARK, takePicture } from '../utils/crop'
import { createImage } from '../utils/factory'
import { pageHeight } from '../utils/pages'

/** alt text's limit in every format and op (design-element-fields.ts) */
const ALT_LENGTH = 250

interface Drawn {
  src: string
  aspect: number
  prompt: string
  by: string
  model: string
}

/** `el` shows the picture, with alt text from its description and the mark. */
export function takeGenerated(el: ImageElement, { src, aspect, prompt, by, model }: Drawn): void {
  takePicture(el, src, aspect)
  const letters = [...prompt.replace(/\s+/g, ' ').trim()]
  while (letters.join('').length > ALT_LENGTH) letters.pop()
  el.alt = letters.join('')
  el.extensions = { ...el.extensions, [GENERATED_MARK]: { by, model } }
}

/** A new picture element as wide as `width`, in the picture's shape. */
export function generatedElement(picture: Drawn, width: number): ImageElement {
  const el = createImage({
    src: picture.src,
    naturalAspect: picture.aspect,
    width,
    height: Math.round(width / picture.aspect),
  })
  takeGenerated(el, picture)
  return el
}

/** Asks for a description, then puts the picture into the image element `id`, else a new one. */
export async function generatePicture(id?: string): Promise<void> {
  const from = startedHere()
  const frame = id ? findElement(editor.page, id) : undefined
  const made = await askPicture({
    lang: locale.current,
    ...(frame ? { aspect: frame.width / frame.height } : {}),
  })
  if (!made) return
  try {
    const picture = { ...made, ...(await importImageFile(made.blob)) }
    const page = editor.doc.pages[editor.landing(from.page)]!
    // the frame can go while the provider draws (another AI's edit, a file reload)
    if (id && findElement(page, id)?.type === 'image')
      editor.apart(() =>
        editor.updateElements([id], (el) => {
          if (el.type === 'image') takeGenerated(el, picture)
        }),
      )
    else insertElements([generatedElement(picture, pictureWidth())], { from })
  } catch (error) {
    errorToast(t('Could not import {name}', { name: t('Generate a picture') }), error)
  }
}

const SHAPES: Record<string, number> = { landscape: 3 / 2, square: 1, portrait: 2 / 3 }

/**
 * The assistant's picture, once the user allowed the call: `put` places it in a draft of the
 * document (then `id` is its element), or why there is none in fixed English.
 */
export async function drawForAgent(
  store: Pick<typeof editor, 'documentNow' | 'pageIndex'>,
  input: Record<string, unknown>,
  signal: AbortSignal,
) {
  const prompt = String(input.prompt ?? '').trim()
  if (!prompt) return { error: 'give prompt' }
  const id = input.id === undefined ? undefined : String(input.id)
  const frame = id === undefined ? undefined : imageTarget(store.documentNow, id)
  if (typeof frame === 'string') return { error: frame }
  const pageId = store.documentNow.pages[store.pageIndex]?.id
  try {
    const maker = await pictureMaker()
    if (!maker) return { error: "the user's AI provider makes no pictures" }
    const { model, name } = maker
    const aspect = frame
      ? frame.el.width / frame.el.height
      : (SHAPES[String(input.shape)] ?? SHAPES.landscape!)
    const blob = await makePicture(maker, { prompt, model, aspect }, signal)
    const picture = { ...(await importImageFile(blob)), prompt, by: name, model }
    const drawn = {
      id: '',
      put(draft: ArtboardDocument) {
        const el = id === undefined ? undefined : locate(draft, id)?.el
        if (el?.type === 'image') {
          takeGenerated(el, picture)
          drawn.id = el.id
          return
        }
        // the page it was asked on, unless that went meanwhile
        const page = draft.pages.find((p) => p.id === pageId) ?? draft.pages[0]!
        const made = generatedElement(picture, Math.round(draft.width * 0.4))
        made.x = Math.round((draft.width - made.width) / 2)
        made.y = Math.round((pageHeight(draft, page) - made.height) / 2)
        page.elements.push(made)
        drawn.id = made.id
      },
    }
    return drawn
  } catch (error) {
    return {
      error:
        error instanceof PictureError
          ? pictureProblemEnglish(error.problem)
          : 'the picture could not be read',
    }
  }
}
