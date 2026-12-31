// SPDX-License-Identifier: Apache-2.0
// The page's side of the .pptx save worker (docs/spec/pptx-mapping.md, Saving onto the
// original): a long save no longer freezes the editor. Where workers are missing, or the
// worker fails, it saves on the page; where that fails too, the next save asks for a worker again.
import { region } from '@gladoffice/platform/region'
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'
import { pptx, type PptxBase } from '../host/capabilities'
import type { SlideObjects } from '../store/slideClipboard'
import type { ArtboardDocument, Page } from '../types'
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
  /** `failed`: why the picture could not be loaded; the save fails, and the next one writes it */
  | { kind: 'picture'; id: number; picture: Picture; failed?: string }
  | { kind: 'objects'; id: number; pages: Page[]; copied: ReadonlyMap<string, string> }

/**
 * the saved file, how many objects or changes it could not hold, the elements whose
 * animations it plays as others or leaves out, how many changed charts lost their
 * workbook, how many equations and embedded objects are pictures now, and the slide show
 * settings it has no place for, by their labels (the save notice)
 */
type SavedPptx = {
  bytes: Uint8Array
  skipped: number
  effects: string[]
  workbooks: number
  pictures: number
  settings?: string[]
}

export type FromSaver =
  | ({ kind: 'saved'; id: number } & SavedPptx)
  | { kind: 'failed'; id: number; message: string }
  | { kind: 'picture'; id: number; src: string }
  | { kind: 'objects'; id: number; objects: SlideObjects }

interface PptxSaver {
  /** the import's document as the editor holds it after loading */
  loaded(snapshot: ArtboardDocument): void
  save(doc: ArtboardDocument): Promise<SavedPptx>
  /** what the objects on copied slides take along; none without a worker, as reading the file
   * would hold up the page */
  objects(pages: Page[]): Promise<SlideObjects>
}

/**
 * A saver that writes each save onto the previous one, in a worker when there is one
 * (`createWorker`: pptx-artboard's `createPptxSaveWorker`, from the `pptxOpen()` capability).
 * The worker starts with the first save or copied object, so a deck only read never loads it.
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
  const asked = new Map<number, (objects: SlideObjects) => void>()
  let next = 0

  // with the connection gone neither the worker nor the page's code loads, and a browser keeps a
  // failed import() failed while the page is open: only a new worker asks the network again
  const saveOnPage = (doc: ArtboardDocument) =>
    page.save(doc).catch((error) => {
      if (worker === null) worker = undefined
      throw error
    })
  const fail = () => {
    worker?.terminate()
    worker = null
    for (const job of pending.values()) saveOnPage(job.doc).then(job.resolve, job.reject)
    pending.clear()
    for (const answer of asked.values()) answer({})
    asked.clear()
  }
  const start = (): Worker | null => {
    const w = createWorker()
    if (!w) return null
    w.addEventListener('message', async (event: MessageEvent<FromSaver>) => {
      const m = event.data
      if (m.kind === 'picture') {
        const answer = await loadImage(m.src).then(
          (picture) => ({ picture }),
          (error) => ({ picture: null, failed: String(error?.message ?? error) }),
        )
        w.postMessage({ kind: 'picture', id: m.id, ...answer } satisfies ToSaver)
        return
      }
      if (m.kind === 'objects') {
        asked.get(m.id)?.(m.objects)
        return void asked.delete(m.id)
      }
      const job = pending.get(m.id)
      pending.delete(m.id)
      if (m.kind === 'saved') return job?.resolve(m)
      if (isStaleChunkError(m.message) && !pending.size && worker === w) {
        w.terminate()
        worker = undefined
      }
      job?.reject(new Error(m.message))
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
      if (!w) return saveOnPage(doc)
      return new Promise((resolve, reject) => {
        const id = next++
        pending.set(id, { doc, resolve, reject })
        const message = { kind: 'save', id, doc, copied: copiedIds, region: region() } as const
        w.postMessage(message satisfies ToSaver)
      })
    },
    objects: async (pages) => {
      if (worker === undefined) worker = start()
      const w = worker
      if (!w) return {}
      return new Promise((resolve) => {
        const id = next++
        asked.set(id, resolve)
        w.postMessage({ kind: 'objects', id, pages, copied: copiedIds } satisfies ToSaver)
      })
    },
  }
}

/**
 * Saves `doc` onto `base` once, for a copy: the open deck's own saves go on from its own last
 * one, so the copy's words never come between two of them.
 */
export async function savePptxCopy(
  doc: ArtboardDocument,
  base: PptxBase,
  loadImage: (src: string) => Promise<Picture>,
  createWorker: () => Worker | null,
): Promise<SavedPptx> {
  let worker: Worker | null = null
  try {
    return await pptxSaver(base, loadImage, () => (worker = createWorker())).save(doc)
  } finally {
    ;(worker as Worker | null)?.terminate()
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
