// SPDX-License-Identifier: Apache-2.0
// The page's side of the .pptx save worker (docs/spec/pptx-mapping.md, Saving onto the
// original): a long save no longer freezes the editor. Where workers are missing, or the
// worker fails, it saves on the page.
import { region } from '@gladoffice/platform/region'
import { pptx, type PptxBase } from '../host/capabilities'
import type { ArtboardDocument } from '../types'
import { copiedIds } from '../utils/resize'

export type Picture = { bytes: Uint8Array; ext: string } | null

export type ToSaver =
  | { kind: 'open'; base: PptxBase }
  | { kind: 'loaded'; snapshot: ArtboardDocument }
  | {
      kind: 'save'
      id: number
      doc: ArtboardDocument
      copied: ReadonlyMap<string, string>
      region: string
    }
  | { kind: 'picture'; id: number; picture: Picture }

/**
 * the saved file, how many objects or changes it could not hold, the elements whose
 * animations it plays as others or leaves out, and how many changed charts lost their
 * workbook (the save notice)
 */
type SavedPptx = { bytes: Uint8Array; skipped: number; effects: string[]; workbooks: number }

export type FromSaver =
  | ({ kind: 'saved'; id: number } & SavedPptx)
  | { kind: 'failed'; id: number; message: string }
  | { kind: 'picture'; id: number; src: string }

interface PptxSaver {
  /** the import's document as the editor holds it after loading */
  loaded(snapshot: ArtboardDocument): void
  save(doc: ArtboardDocument): Promise<SavedPptx>
}

/**
 * A saver that writes each save onto the previous one, in a worker when there is one
 * (`createWorker`: pptx-artboard's `createPptxSaveWorker`, from the `pptx()` capability).
 * The worker starts with the first save, so a deck only read never loads it.
 */
export function pptxSaver(
  base: PptxBase,
  loadImage: (src: string) => Promise<Picture>,
  createWorker: () => Worker | null,
): PptxSaver {
  // the page keeps the file too: should the worker fail, saves go on here
  const page = pageSaver(base, loadImage)
  let worker: Worker | null | undefined
  type Job = { doc: ArtboardDocument; resolve(saved: SavedPptx): void; reject(e: Error): void }
  const pending = new Map<number, Job>()
  let next = 0

  const fail = () => {
    worker?.terminate()
    worker = null
    for (const job of pending.values()) page.save(job.doc).then(job.resolve, job.reject)
    pending.clear()
  }
  const start = (): Worker | null => {
    const w = createWorker()
    if (!w) return null
    w.addEventListener('message', async (event: MessageEvent<FromSaver>) => {
      const m = event.data
      if (m.kind === 'picture') {
        let picture: Picture = null
        try {
          picture = await loadImage(m.src)
        } catch {
          /* a picture that cannot be read is left out, as on the page */
        }
        w.postMessage({ kind: 'picture', id: m.id, picture } satisfies ToSaver)
        return
      }
      const job = pending.get(m.id)
      pending.delete(m.id)
      if (m.kind === 'saved') job?.resolve(m)
      else job?.reject(new Error(m.message))
    })
    w.addEventListener('error', fail)
    w.postMessage({ kind: 'open', base: page.base() } satisfies ToSaver)
    return w
  }

  return {
    loaded: (snapshot) => {
      page.loaded(snapshot)
      worker?.postMessage({ kind: 'loaded', snapshot } satisfies ToSaver)
    },
    save: (doc) => {
      if (worker === undefined) worker = start()
      const w = worker
      if (!w) return page.save(doc)
      return new Promise((resolve, reject) => {
        const id = next++
        pending.set(id, { doc, resolve, reject })
        const message = { kind: 'save', id, doc, copied: copiedIds, region: region() } as const
        w.postMessage(message satisfies ToSaver)
      })
    },
  }
}

/** the same saves on the page */
function pageSaver(base: PptxBase, loadImage: (src: string) => Promise<Picture>) {
  return {
    base: () => base,
    loaded: (snapshot: ArtboardDocument) => {
      base = { ...base, snapshot }
    },
    save: async (doc: ArtboardDocument): Promise<SavedPptx> => {
      const { savePptxOnto, exportLosses } = await pptx()
      const saved = await savePptxOnto(doc, base, { loadImage, copied: copiedIds })
      base = { bytes: saved.bytes, source: saved.source, snapshot: doc }
      const { lost, ...losses } = exportLosses(saved.notice)
      return { bytes: saved.bytes, skipped: lost.length, ...losses }
    },
  }
}
