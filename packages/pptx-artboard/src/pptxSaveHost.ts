// SPDX-License-Identifier: Apache-2.0
// The worker's side of saving a deck onto its .pptx (docs/spec/pptx-mapping.md, Saving
// onto the original): it keeps the file the last save wrote, and asks the page for the
// pictures it needs (the page can draw SVG; a worker cannot).
import { setRegionMark } from '@gladoffice/platform/region'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import type { FromSaver, Picture, ToSaver } from '@gladoffice/artboard/pptx-saver'
import { slideObjects } from './carried'
import { savePptxOnto, type PptxBase } from './save'
import { exportLosses } from './export-paint'

/** the message handler of a save worker that posts its replies with `post` */
export function saveHost(post: (message: FromSaver, transfer?: Transferable[]) => void) {
  let base: PptxBase | null = null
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

  async function save(id: number, doc: ArtboardDocument, copied: ReadonlyMap<string, string>) {
    try {
      if (!base) throw new Error('No PowerPoint file to save onto.')
      const saved = await savePptxOnto(doc, base, { loadImage, copied })
      base = { bytes: saved.bytes, source: saved.source, snapshot: doc }
      // the worker keeps its own copy: the page gets the file to write
      const bytes = saved.bytes.slice()
      const { lost, ...losses } = exportLosses(saved.notice)
      post({ kind: 'saved', id, bytes, skipped: lost.length, ...losses }, [bytes.buffer])
    } catch (error) {
      post({ kind: 'failed', id, message: String((error as Error)?.message ?? error) })
    }
  }

  return (message: ToSaver) => {
    // the page's base is the one this package's import made (artboard holds it opaque)
    if (message.kind === 'open') base = message.base as PptxBase
    else if (message.kind === 'loaded') {
      if (base) base = { ...base, snapshot: message.snapshot }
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
      // one save at a time: each writes onto the one before
      const { id, doc, copied, region } = message
      queue = queue.then(() => {
        setRegionMark('region', region)
        return save(id, doc, copied)
      })
    }
  }
}
