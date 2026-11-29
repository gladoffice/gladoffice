// SPDX-License-Identifier: Apache-2.0
// Summarises one run.sh output folder: peak memory by phase, the timeline, the slowest plugin
// hooks, the loaded modules by package and the live heap by allocation site.
// usage: node tools/build-memory/report.mjs <folder> [heap-profile.json]
import { existsSync, readFileSync } from 'node:fs'

const dir = process.argv[2]
if (!dir) throw new Error('usage: node tools/build-memory/report.mjs <folder> [heap-profile.json]')
const gib = (n) => (n / 1024 ** 3).toFixed(2)
const lines = (file) =>
  existsSync(`${dir}/${file}`)
    ? readFileSync(`${dir}/${file}`, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : []

const time = existsSync(`${dir}/time.txt`) ? readFileSync(`${dir}/time.txt`, 'utf8') : ''
const peakKb = /Maximum resident set size \(kbytes\): (\d+)/.exec(time)?.[1]
if (peakKb)
  console.log(
    `/usr/bin/time -v peak resident: ${((peakKb * 1024) / 1e9).toFixed(2)} GB (${gib(peakKb * 1024)} GiB), ${/Elapsed.*: (.*)/.exec(time)?.[1]}`,
  )

const mem = lines('mem.jsonl')
const byPhase = new Map()
for (const m of mem) {
  const p = byPhase.get(m.phase) ?? { from: m.t, rss: 0, heapUsed: 0, external: 0, workers: 0 }
  p.rss = Math.max(p.rss, m.rss)
  p.heapUsed = Math.max(p.heapUsed, m.heapUsed)
  p.external = Math.max(p.external, m.external)
  p.workers = Math.max(p.workers, m.workers)
  byPhase.set(m.phase, p)
}
console.log('phase      from(min)  peak rss  heapUsed  external  workers (GiB)')
for (const [phase, p] of byPhase)
  console.log(
    `${phase.padEnd(10)} ${(p.from / 60000).toFixed(1).padStart(8)}  ${gib(p.rss).padStart(8)}  ${gib(p.heapUsed).padStart(8)}  ${gib(p.external).padStart(8)}  ${String(p.workers).padStart(7)}`,
  )
const tree = lines('tree.jsonl').reduce((a, b) => (b.tree > a.tree ? b : a), { tree: 0 })
if (tree.tree) console.log(`process tree peak (node and its children): ${gib(tree.tree)} GiB`)

const stats = existsSync(`${dir}/plugins.json`)
  ? JSON.parse(readFileSync(`${dir}/plugins.json`, 'utf8'))
  : {}
console.log('slowest plugin hooks (wall time summed over concurrent calls)')
for (const [key, v] of Object.entries(stats)
  .sort((a, b) => b[1].ms - a[1].ms)
  .slice(0, 12))
  console.log(`${(v.ms / 1000).toFixed(0).padStart(7)} s ${String(v.calls).padStart(7)} ${key}`)

if (existsSync(`${dir}/modules.json`)) {
  const modules = JSON.parse(readFileSync(`${dir}/modules.json`, 'utf8'))
  console.log(`loaded modules: ${modules.count}, ${(modules.chars / 1e6).toFixed(0)} M characters`)
  for (const [key, v] of modules.byGroup.slice(0, 20))
    console.log(`${String(v.n).padStart(7)} ${(v.chars / 1e6).toFixed(1).padStart(7)} M  ${key}`)
}

const profile = process.argv[3]
if (profile) {
  const head = JSON.parse(readFileSync(profile, 'utf8')).head
  const sites = new Map()
  const stack = [[head, []]]
  while (stack.length) {
    const [node, path] = stack.pop()
    const file = node.callFrame.url.replace(/^.*node_modules\//, '').replace(/^.*\//, '')
    const here = [
      ...path,
      `${node.callFrame.functionName || '(anon)'}@${file}:${node.callFrame.lineNumber}`,
    ]
    if (node.selfSize) {
      const key = here.slice(-4).reverse().join(' < ')
      sites.set(key, (sites.get(key) ?? 0) + node.selfSize)
    }
    for (const child of node.children) stack.push([child, here])
  }
  console.log('live heap by allocation site (MB, innermost frame first)')
  for (const [key, bytes] of [...sites].sort((a, b) => b[1] - a[1]).slice(0, 20))
    console.log(`${(bytes / 1048576).toFixed(0).padStart(6)} ${key}`)
}
