// SPDX-License-Identifier: Apache-2.0
// The page's side of the .pptx save worker (docs/spec/pptx-mapping.md, Saving onto the
// original): a long save no longer freezes the editor. Where workers are missing, or the
// worker fails, it saves on the page.
import type { PptxBase } from '@gladoffice/pptx-artboard'
import type { ArtboardDocument } from '../types'

export type Picture = { bytes: Uint8Array; ext: string } | null

export type ToSaver =
  | { kind: 'open'; base: PptxBase }
  | { kind: 'loaded'; snapshot: ArtboardDocument }
  | { kind: 'save'; id: number; doc: ArtboardDocument }
  | { kind: 'picture'; id: number; picture: Picture }

/** the saved file, and how many objects or changes it could not hold (the save notice) */
export type SavedPptx = { bytes: Uint8Array; skipped: number }

export type FromSaver =
  | { kind: 'saved'; id: number; bytes: Uint8Array; skipped: number }
  | { kind: 'failed'; id: number; message: string }
  | { kind: 'picture'; id: number; src: string }

export interface PptxSaver {
  /** the import's document as the editor holds it after loading */
  loaded(snapshot: ArtboardDocument): void
  save(doc: ArtboardDocument): Promise<SavedPptx>
}

/**
 * A saver that writes each save onto the previous one, in a worker when there is one.
 * The worker starts with the first save, so a deck only read never loads it.
 */
export function pptxSaver(
  base: PptxBase,
  loadImage: (src: string) => Promise<Picture>,
  createWorker: () => Worker | null = defaultWorker,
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
      if (m.kind === 'saved') job?.resolve({ bytes: m.bytes, skipped: m.skipped })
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
        w.postMessage({ kind: 'save', id, doc } satisfies ToSaver)
      })
    },
  }
}

function defaultWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./pptxSave.worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-pptx-save',
    })
  } catch {
    return null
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
      const { savePptxOnto } = await import('@gladoffice/pptx-artboard')
      const saved = await savePptxOnto(doc, base, { loadImage })
      base = { bytes: saved.bytes, source: saved.source, snapshot: doc }
      return { bytes: saved.bytes, skipped: saved.notice.length }
    },
  }
}
