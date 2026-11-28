// SPDX-License-Identifier: Apache-2.0
// Loaded with `node --import` into the build process: logs memory every 2 s and writes
// heap sampling profiles (live objects with their allocation stacks) as the heap grows.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { Session } from 'node:inspector'
import v8 from 'node:v8'

const dir = process.env.BUILD_MEM_DIR
if (dir) {
  mkdirSync(dir, { recursive: true })
  const t0 = Date.now()
  const bm = (globalThis.__bm = { phase: 'start', workers: 0, workerPeak: 0, modules: 0, dumps: 0 })
  const session = new Session()
  session.connect()
  session.post('HeapProfiler.enable')
  session.post('HeapProfiler.startSampling', { samplingInterval: 262144 })
  bm.dump = (label) => {
    session.post('HeapProfiler.getSamplingProfile', {}, (err, res) => {
      if (err) return
      const file = `${dir}/heap-${String(bm.dumps++).padStart(2, '0')}-${label}.json`
      writeFileSync(file, JSON.stringify(res.profile))
    })
  }
  const gb = 1024 ** 3
  const thresholds = [2, 4, 5.5, 6.5, 7.5, 8.5, 9.5].map((x) => x * gb)
  let next = 0
  const sample = () => {
    const m = process.memoryUsage()
    const spaces = {}
    for (const s of v8.getHeapSpaceStatistics()) spaces[s.space_name] = s.space_used_size
    appendFileSync(
      `${dir}/mem.jsonl`,
      JSON.stringify({
        t: Date.now() - t0,
        epoch: Date.now(),
        phase: bm.phase,
        workers: bm.workers,
        modules: bm.modules,
        rss: m.rss,
        heapUsed: m.heapUsed,
        heapTotal: m.heapTotal,
        external: m.external,
        arrayBuffers: m.arrayBuffers,
        spaces,
      }) + '\n',
    )
    if (next < thresholds.length && m.heapUsed > thresholds[next]) {
      bm.dump(`${bm.phase}-${(thresholds[next] / gb).toFixed(1)}GB`)
      next++
    }
  }
  sample()
  setInterval(sample, 2000).unref()
  process.on('exit', () => {
    sample()
    writeFileSync(`${dir}/plugins.json`, JSON.stringify(bm.stats ?? {}, null, 1))
  })
}
