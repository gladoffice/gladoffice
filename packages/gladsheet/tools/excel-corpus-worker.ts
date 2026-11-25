// SPDX-License-Identifier: Apache-2.0
// The worker of tools/excel-corpus.ts: round-trips the files it is sent, one at a time.
import { parentPort } from 'node:worker_threads'
import { roundTrip } from '../tests/corpus'

parentPort!.on('message', (m: { path: string; flags: string[] }) => {
  let res
  try {
    res = roundTrip(m.path, m.flags)
  } catch (e) {
    res = {
      path: m.path,
      flags: m.flags,
      ok: false,
      stage: 'crash',
      detail: String(e),
      raw: 0,
      ms: 0,
    }
  }
  parentPort!.postMessage(res)
})
