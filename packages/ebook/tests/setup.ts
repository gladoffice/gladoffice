// SPDX-License-Identifier: Apache-2.0
// What browsers have and jsdom lacks, for the vendored reader.
if (!globalThis.CSS?.escape) {
  const escape = (value: string) => value.replace(/[^\w-]/g, (c) => `\\${c}`)
  Object.assign(globalThis, { CSS: { ...globalThis.CSS, escape } })
}

// jsdom's Blob is not one Node's URL.createObjectURL and fetch can read back: use Node's,
// as a browser's are one and the same
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
Object.assign(globalThis, { Blob: NodeBlob, File: NodeFile })
