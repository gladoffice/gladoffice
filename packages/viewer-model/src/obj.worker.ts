// SPDX-License-Identifier: Apache-2.0
// The worker that reads a large OBJ or STL (docs/spec/viewers.md, 3D model): see read.ts.
import { serveTimedWorker } from '@gladoffice/platform/timed-worker'
import { packModel, type PackedModel } from '@gladoffice/scene3d-core/io/obj'

serveTimedWorker<[Uint8Array, string], PackedModel>((file, call) => {
  const { packed, transfer } = packModel(...file)
  call.transfer(transfer)
  return packed
})
