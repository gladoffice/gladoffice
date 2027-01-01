// SPDX-License-Identifier: Apache-2.0
// Generate a picture (docs/spec/generated-pictures.md): the user's own provider draws it, and it
// goes in as an uploaded picture does. This is the assistant's way and what it shares with the
// controls' (components/generate-picture.ts); both load on first use.
import { pictureForAgent } from '@gladoffice/ai-web/picture-agent'
import { imageTarget, locate } from '../agent/op-common'
import type { AgentProgress } from '@gladoffice/platform'
import { importImageFile } from '../export/images'
import { isGenerated } from '../site/standard'
import type { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement } from '../types'
import { GENERATED_MARK, takePicture } from '../utils/crop'
import { createImage } from '../utils/factory'
import { pageHeight } from '../utils/pages'
import { shownPicture } from './shown-picture'

/** alt text's limit in every format and op (design-element-fields.ts) */
const ALT_LENGTH = 250

interface Drawn {
  src: string
  aspect: number
  prompt: string
  /** a change of the picture that was there: the prompt is no description of it */
  changed: boolean
  by: string
  model: string
}

/** `el` shows the picture, with the mark; alt text from its description, or kept for a change. */
export function takeGenerated(el: ImageElement, picture: Drawn): void {
  const { src, aspect, prompt, changed, by, model } = picture
  const { alt } = el
  takePicture(el, src, aspect)
  if (changed && alt) el.alt = alt
  if (!changed) {
    const letters = [...prompt.replace(/\s+/g, ' ').trim()]
    while (letters.join('').length > ALT_LENGTH) letters.pop()
    el.alt = letters.join('')
  }
  el.extensions = { ...el.extensions, [GENERATED_MARK]: { by, model } }
}

/** A new picture element as wide as `width`, in the picture's shape. */
export function generatedElement(picture: Drawn, width: number): ImageElement {
  const el = createImage({
    src: picture.src,
    naturalAspect: picture.aspect,
    width: Math.round(width),
    height: Math.round(width / picture.aspect),
  })
  takeGenerated(el, picture)
  return el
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
  store: Pick<typeof editor, 'documentNow' | 'page' | 'pageIndex'>,
  input: Record<string, unknown>,
  run: { signal: AbortSignal; progress(progress: AgentProgress): void },
): Promise<{ put(draft: ArtboardDocument): void; id: string } | { error: string }> {
  const prompt = String(input.prompt ?? '').trim()
  if (!prompt) return { error: 'give prompt' }
  const id = input.id === undefined ? undefined : String(input.id)
  const frame = id === undefined ? undefined : imageTarget(store.documentNow, id)
  if (typeof frame === 'string') return { error: frame }
  if (frame?.el.equation !== undefined) return { error: `"${id}" is an equation, not a picture` }
  const changed = input.change === true
  if (changed && !frame?.el.src)
    return { error: 'change needs the id of an element with a picture' }
  const { pageIndex } = store
  // it takes no edit, and the picture would be paid for before the edit is refused
  // (`documentNow` leaves such pages out, so a frame is never on one)
  if (!frame && isGenerated(store.page))
    return { error: 'auto-generated pages cannot be edited: nothing was drawn' }
  try {
    const aspect = frame
      ? frame.el.width / frame.el.height
      : (SHAPES[String(input.shape)] ?? SHAPES.landscape!)
    const { src, cropX, cropY, cropScale, stretch } = frame?.el ?? {}
    const sent = changed && [src, cropX, cropY, cropScale, stretch]
    const asked = JSON.stringify([prompt, aspect, sent])
    if (unplaced?.asked !== asked) {
      const made = await pictureForAgent(
        async () => ({ prompt, aspect, ...(changed && { image: await shownPicture(frame!.el) }) }),
        run,
      )
      if ('error' in made) return made
      const { blob, by, model } = made
      const drawn = { ...(await importImageFile(blob)), prompt, changed, by, model }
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
  } catch {
    return { error: 'the picture could not be read' }
  }
}
