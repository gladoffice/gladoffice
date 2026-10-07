// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { commitSaved, savePptx, type OpenedPptx } from '@gladoffice/pptx-engine'

/** Serialization revisions are distinct from the renderer's dirty flags: an undo
 * may restore a clean historical model that still differs from the latest bytes. */
export class PresentationSerializer {
  private modelRevision = 0
  private bytesRevision = 0
  private tail: Promise<unknown> = Promise.resolve()
  constructor(private file: OfficeFile) {}
  markChanged(): void {
    this.modelRevision += 1
  }
  updateIdentity(file: Pick<OfficeFile, 'id' | 'name'>): void {
    this.file = { ...this.file, id: file.id, name: file.name }
  }
  serialize(opened: OpenedPptx, engineDirty = false): Promise<OfficeFile> {
    const result = this.tail
      .catch(() => undefined)
      .then(async () => {
        const revisionAtStart = this.modelRevision
        const edited = this.modelRevision !== this.bytesRevision || engineDirty
        const bytes = edited ? await savePptx(opened) : this.file.bytes.slice()
        this.file = {
          ...this.file,
          bytes,
          lastModified: edited ? Date.now() : this.file.lastModified,
        }
        this.bytesRevision = revisionAtStart
        if (edited) commitSaved(opened)
        return { ...this.file, bytes: this.file.bytes.slice() }
      })
    this.tail = result
    return result
  }
}
