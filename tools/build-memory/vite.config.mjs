// SPDX-License-Identifier: Apache-2.0
// The web build's own config (apps/web/vite.config.ts) with every plugin timed and the build
// phases marked for preload.mjs; the output is the same. Run it with run.sh (README.md).
import base from '../../apps/web/vite.config'
import { repoRoot } from '../../apps/web/config/build-env'

const bm = () => globalThis.__bm
const HOOKS = [
  'buildStart',
  'resolveId',
  'load',
  'transform',
  'moduleParsed',
  'renderStart',
  'renderChunk',
  'generateBundle',
  'writeBundle',
  'buildEnd',
  'closeBundle',
]
const gb = (n) => (n / 1024 ** 3).toFixed(2)
const modules = []
const workerModules = []

/** a plugin's hooks timed in place (a plugin may add a filter to its hook object later) */
function timed(plugin, tag) {
  for (const hook of HOOKS) {
    const original = plugin[hook]
    if (!original) continue
    const fn = typeof original === 'function' ? original : original.handler
    const wrapped = async function (...args) {
      const start = performance.now()
      try {
        return await fn.apply(this, args)
      } finally {
        const stats = (bm().stats ??= {})
        const entry = (stats[`${tag}:${plugin.name}:${hook}`] ??= { ms: 0, calls: 0 })
        entry.ms += performance.now() - start
        entry.calls++
      }
    }
    if (typeof original === 'function') plugin[hook] = wrapped
    else original.handler = wrapped
  }
  return plugin
}

/** the loaded modules by package, and the biggest ones (BM_STOP=buildEnd writes them) */
async function writeModuleReport() {
  const { writeFileSync } = await import('node:fs')
  const dir = process.env.BUILD_MEM_DIR
  const groups = new Map()
  for (const { id, len } of modules) {
    const path = id.split('?')[0].replaceAll('\\', '/')
    const rel = path.startsWith(`${repoRoot}/`) ? path.slice(repoRoot.length + 1) : path
    const parts = rel.slice(Math.max(0, rel.lastIndexOf('node_modules/'))).split('/')
    const scoped = parts[0] === 'node_modules' && parts[1]?.startsWith('@')
    const key = parts.slice(0, scoped ? 3 : 2).join('/')
    const group = groups.get(key) ?? { n: 0, chars: 0 }
    group.n++
    group.chars += len
    groups.set(key, group)
  }
  const top = [...modules].sort((a, b) => b.len - a.len).slice(0, 150)
  const byGroup = [...groups].sort((a, b) => b[1].chars - a[1].chars).slice(0, 80)
  const chars = modules.reduce((n, m) => n + m.len, 0)
  writeFileSync(
    `${dir}/modules.json`,
    JSON.stringify({ count: modules.length, chars, byGroup, top }, null, 1),
  )
  writeFileSync(`${dir}/modules.tsv`, modules.map((m) => `${m.len}\t${m.id}`).join('\n'))
}

/** each loaded module's characters and how many of them are in the output: what is loaded for nothing */
async function writeKeptReport(bundle) {
  const { writeFileSync } = await import('node:fs')
  const kept = new Map()
  for (const chunk of Object.values(bundle))
    for (const [id, m] of Object.entries(chunk.modules ?? {}))
      kept.set(id, (kept.get(id) ?? 0) + m.renderedLength)
  writeFileSync(
    `${process.env.BUILD_MEM_DIR}/kept.tsv`,
    modules.map((m) => `${m.len}\t${kept.get(m.id) ?? 0}\t${m.id}`).join('\n'),
  )
}

/** phase marks, module counts and the worker builds (one instance per build) */
function marks(main) {
  let name = 'main'
  let count = 0
  let chars = 0
  let started = 0
  return {
    name: main ? 'bm-main' : 'bm-worker',
    buildStart(options) {
      started = performance.now()
      if (main) {
        bm().phase = 'load'
        return
      }
      bm().workers++
      bm().workerPeak = Math.max(bm().workerPeak, bm().workers)
      name = JSON.stringify(options.input).replace(/.*\/(packages|apps)\//, '$1/')
      console.log(`[bm] worker start #${bm().workers} ${name}`)
    },
    moduleParsed(info) {
      bm().modules++
      count++
      chars += info.code?.length ?? 0
      if (main) modules.push({ id: info.id, len: info.code?.length ?? 0 })
      else workerModules.push(new WeakRef(info))
    },
    async buildEnd() {
      if (!main) return
      const before = process.memoryUsage()
      globalThis.gc?.()
      const after = process.memoryUsage()
      console.log(
        `[bm] main loaded: ${count} modules, ${(chars / 1e6).toFixed(0)} M chars; heapUsed ${gb(before.heapUsed)} GiB, after a full GC ${gb(after.heapUsed)} GiB, rss ${gb(before.rss)} -> ${gb(after.rss)} GiB`,
      )
      const alive = workerModules.filter((ref) => ref.deref()).length
      console.log(`[bm] worker modules still in memory: ${alive} of ${workerModules.length}`)
      if (process.env.BM_STOP !== 'buildEnd') return
      await writeModuleReport()
      process.exit(0)
    },
    renderStart() {
      if (main) bm().phase = 'render'
    },
    async generateBundle(_options, bundle) {
      if (!main) {
        console.log(`[bm] worker files ${name}: ${Object.keys(bundle).sort().join(' ')}`)
        return
      }
      bm().phase = 'generate'
      await writeKeptReport(bundle)
      bm().dump('generateBundle')
    },
    writeBundle() {
      if (main) bm().phase = 'write'
    },
    closeBundle() {
      if (main) {
        bm().phase = 'closed'
        return
      }
      bm().workers--
      const seconds = ((performance.now() - started) / 1000).toFixed(0)
      console.log(
        `[bm] worker done ${name}: ${count} modules, ${(chars / 1e6).toFixed(1)} M chars, ${seconds} s`,
      )
    },
  }
}

export default async (env) => {
  const config = await base(env)
  const plugins = await Promise.all(config.plugins.flat(Infinity))
  config.plugins = [marks(true), ...plugins.filter(Boolean).map((p) => timed(p, 'main'))]
  const workerPlugins = config.worker.plugins
  config.worker.plugins = () => [marks(false), ...workerPlugins().map((p) => timed(p, 'worker'))]
  return config
}
