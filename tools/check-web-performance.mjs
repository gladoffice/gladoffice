// SPDX-License-Identifier: Apache-2.0
// Lighthouse desktop on / against quality.md (Budgets): performance 95 or higher,
// accessibility 100, and no editor, engine, WASM or font request before first
// contentful paint. usage: node check-web-performance.mjs [lighthouse.json] [dist]
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** What a request before first contentful paint must not be; null when it may be. */
function lateOnly(url, editorFiles) {
  if (/\.wasm(?:$|\?)/.test(url)) return 'WASM'
  if (/\.(?:woff2?|ttf|otf)(?:$|\?)/.test(url)) return 'Font'
  try {
    return editorFiles.has(new URL(url).pathname.replace(/^\//, '')) ? 'Editor chunk' : null
  } catch {
    return null
  }
}

/**
 * The quality.md errors in a Lighthouse report; `build` is the web build's
 * gladoffice-build.json, whose editor bundles (and their engines) must load late.
 */
export function checkLighthouse(report, build) {
  const errors = []
  for (const [name, label, minimum] of /** @type {[string, string, number][]} */ ([
    ['performance', 'Desktop performance', 0.95],
    ['accessibility', 'Accessibility', 1],
  ])) {
    const score = report.categories?.[name]?.score
    if (typeof score !== 'number') errors.push(`No Lighthouse ${name} score.`)
    else if (score < minimum) errors.push(`${label} is below the required ${minimum * 100}.`)
  }
  const network = report.audits?.['network-requests']?.details
  const requests = network?.items
  if (!Array.isArray(requests)) {
    errors.push('Network timing records are missing; early requests cannot be verified.')
    return errors
  }
  const editorFiles = new Set(Object.values(build?.editors ?? {}).flat())
  const watched = requests
    .map((request) => ({ request, kind: lateOnly(request.url ?? '', editorFiles) }))
    .filter(({ kind }) => kind)
  // Lighthouse 13 reports network times in milliseconds from the earliest
  // renderer request, and debug/observed timestamps in microseconds. Compare
  // observed timestamps, not the simulated FCP scoring estimate.
  const networkStartTs = network.debugData?.networkStartTimeTs
  const observedFcpTs = report.audits?.metrics?.details?.items?.[0]?.observedFirstContentfulPaintTs
  if (watched.length && (!Number.isFinite(networkStartTs) || !Number.isFinite(observedFcpTs))) {
    errors.push('Observed paint/network timestamps are missing; early requests cannot be verified.')
    return errors
  }
  for (const { request, kind } of watched) {
    const start = request.networkRequestTime ?? request.rendererStartTime
    if (!Number.isFinite(start)) errors.push(`Missing request timestamp for ${request.url}`)
    else if (networkStartTs + start * 1000 < observedFcpTs)
      errors.push(`${kind} requested before first contentful paint: ${request.url}`)
  }
  return errors
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? 'lighthouse.json'
  const report = JSON.parse(readFileSync(path, 'utf8'))
  const build = JSON.parse(
    readFileSync(join(process.argv[3] ?? 'dist', 'gladoffice-build.json'), 'utf8'),
  )
  for (const name of ['performance', 'accessibility']) {
    const score = report.categories?.[name]?.score
    console.log(
      `Lighthouse desktop ${name}: ${typeof score === 'number' ? Math.round(score * 100) : '?'}/100`,
    )
  }
  for (const name of [
    'first-contentful-paint',
    'largest-contentful-paint',
    'interactive',
    'total-blocking-time',
  ])
    console.log(`${name}: ${report.audits?.[name]?.displayValue ?? 'not measured'}`)
  const errors = checkLighthouse(report, build)
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}
