// SPDX-License-Identifier: Apache-2.0
// The worker's side of saving a deck onto its .pptx (docs/spec/pptx-mapping.md, Saving
// onto the original): it keeps the file as it was opened, and asks the page for the
// pictures it needs (the page can draw SVG; a worker cannot).
import { setRegionMark } from '@gladoffice/platform/region'
import { unpackStrings } from '@gladoffice/platform/shared-strings'
import type { FromSaver, Picture, ToSaver } from '@gladoffice/artboard/pptx-saver'
import { slideObjects } from './carried'
import { saverOnto } from './deck-saver'
import type { PptxBase } from './save'

/** the message handler of a save worker that posts its replies with `post` */
export function saveHost(post: (message: FromSaver, transfer?: Transferable[]) => void) {
  let base: PptxBase | null = null
  let saveDeck: ReturnType<typeof saverOnto> | undefined
  let next = 0
  let queue: Promise<void> = Promise.resolve()
  const pictures = new Map<number, (answer: { picture: Picture; failed?: string }) => void>()

  const loadImage = (src: string) =>
    new Promise<Picture>((resolve, reject) => {
      const id = next++
      pictures.set(id, ({ picture, failed }) =>
        failed === undefined ? resolve(picture) : reject(new Error(failed)),
      )
      post({ kind: 'picture', id, src })
    })

  const open = (opened: PptxBase) => {
    base = opened
    saveDeck = saverOnto(opened)
  }

  async function save({ id, doc, copied }: Extract<ToSaver, { kind: 'save' }>) {
    try {
      if (!saveDeck) throw new Error('No PowerPoint file to save onto.')
      const saved = await saveDeck(doc, { loadImage, copied })
      // the worker keeps its own copy: the page gets the file to write
      const bytes = saved.bytes.slice()
      post({ kind: 'saved', id, ...saved, bytes }, [bytes.buffer])
    } catch (error) {
      post({ kind: 'failed', id, message: String((error as Error)?.message ?? error) })
    }
  }

  return (received: ToSaver) => {
    const message = unpackStrings(received)
    // the page's base is the one this package's import made (artboard holds it opaque)
    if (message.kind === 'open') open(message.base as PptxBase)
    else if (message.kind === 'loaded') {
      if (base) open({ ...base, snapshot: message.snapshot })
    } else if (message.kind === 'picture') {
      pictures.get(message.id)?.(message)
      pictures.delete(message.id)
    } else if (message.kind === 'objects') {
      const { id, pages, copied } = message
      queue = queue.then(async () => {
        const objects = base ? await slideObjects(pages, base, copied).catch(() => ({})) : {}
        post({ kind: 'objects', id, objects })
      })
    } else if (message.kind === 'save') {
      // one save at a time, each in the Region its page had
      queue = queue.then(() => {
        setRegionMark('region', message.region)
        return save(message)
      })
    }
  }
}
