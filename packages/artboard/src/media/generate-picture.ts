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
import type { AgentProgress } from '@gladoffice/platform'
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
function takeGenerated(el: ImageElement, { src, aspect, prompt, by, model }: Drawn): void {
  takePicture(el, src, aspect)
  const letters = [...prompt.replace(/\s+/g, ' ').trim()]
  while (letters.join('').length > ALT_LENGTH) letters.pop()
  el.alt = letters.join('')
  el.extensions = { ...el.extensions, [GENERATED_MARK]: { by, model } }
}

/** A new picture element as wide as `width`, in the picture's shape. */
function generatedElement(picture: Drawn, width: number): ImageElement {
  const el = createImage({
    src: picture.src,
    naturalAspect: picture.aspect,
    width: Math.round(width),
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
 * A picture paid for and not placed: the user edited the document meanwhile, so the call was
 * refused as stale. The assistant's next call for the same one takes it.
 */
let unplaced: { asked: string; picture: Drawn } | undefined

/**
 * The assistant's picture, once the user allowed the call: `put` places it in a draft of the
 * document, or why there is none in fixed English.
 */
export async function drawForAgent(
  store: Pick<typeof editor, 'documentNow' | 'pageIndex'>,
  input: Record<string, unknown>,
  run: { signal: AbortSignal; progress(progress: AgentProgress): void },
): Promise<{ put(draft: ArtboardDocument): void; id: string } | { error: string }> {
  const prompt = String(input.prompt ?? '').trim()
  if (!prompt) return { error: 'give prompt' }
  const id = input.id === undefined ? undefined : String(input.id)
  const frame = id === undefined ? undefined : imageTarget(store.documentNow, id)
  if (typeof frame === 'string') return { error: frame }
  if (frame?.el.equation !== undefined) return { error: `"${id}" is an equation, not a picture` }
  const { pageIndex } = store
  // a provider takes up to minutes, and a call silent for 30 seconds is given up (agent-rpc.md)
  const alive = setInterval(() => run.progress({ done: 0, total: 1 }), 10_000)
  try {
    const maker = await pictureMaker()
    if (!maker) return { error: "the user's AI provider makes no pictures" }
    const { model, name } = maker
    const aspect = frame
      ? frame.el.width / frame.el.height
      : (SHAPES[String(input.shape)] ?? SHAPES.landscape!)
    const request = { prompt, model, aspect }
    const asked = JSON.stringify(request)
    if (unplaced?.asked !== asked) {
      const blob = await makePicture(maker, request, run.signal)
      const drawn = { ...(await importImageFile(blob)), prompt, by: name, model }
      unplaced = { asked, picture: drawn }
    }
    const { picture } = unplaced!
    const made = frame ? undefined : generatedElement(picture, store.documentNow.width * 0.4)
    return {
      id: made?.id ?? id!,
      // the document is as it was when the call began: a change since refuses the edit
      put(draft) {
        unplaced = undefined
        const el = made ?? locate(draft, id!)!.el
        if (el.type !== 'image') return
        if (!made) return takeGenerated(el, picture)
        const page = draft.pages[pageIndex]!
        made.x = Math.round((draft.width - made.width) / 2)
        made.y = Math.round((pageHeight(draft, page) - made.height) / 2)
        page.elements.push(made)
      },
    }
  } catch (error) {
    return {
      error:
        error instanceof PictureError
          ? pictureProblemEnglish(error.problem)
          : 'the picture could not be read',
    }
  } finally {
    clearInterval(alive)
  }
}
