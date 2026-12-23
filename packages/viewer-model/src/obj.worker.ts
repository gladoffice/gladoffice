// SPDX-License-Identifier: Apache-2.0
// The worker that reads a large OBJ (docs/spec/viewers.md, 3D model): see read.ts.
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { packObj, readObj, type PackedObj } from '@gladoffice/scene3d-core/io/obj'

serveTimedWorker<Uint8Array, PackedObj>((bytes, call) => {
  const { packed, transfer } = packObj(readObj(bytes))
  call.transfer(transfer)
  return packed
})
