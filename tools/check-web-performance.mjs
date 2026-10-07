// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
const path = process.argv[2] ?? 'lighthouse.json'
const report = JSON.parse(readFileSync(path, 'utf8'))
const performance = report.categories?.performance?.score
if (typeof performance !== 'number') throw new Error(`No Lighthouse performance score in ${path}`)
console.log(`Lighthouse desktop performance: ${Math.round(performance * 100)}/100`)
for (const name of [
  'first-contentful-paint',
  'largest-contentful-paint',
  'interactive',
  'total-blocking-time',
]) {
  const audit = report.audits?.[name]
  console.log(`${name}: ${audit?.displayValue ?? 'not measured'}`)
}
const network = report.audits?.['network-requests']?.details
const metrics = report.audits?.metrics?.details?.items?.[0]
const requests = network?.items
if (!Array.isArray(requests)) {
  console.error('Network timing records are missing; early WASM requests cannot be verified.')
  process.exitCode = 1
} else {
  const wasm = requests.filter((request) => /\.wasm(?:$|\?)/.test(request.url ?? ''))
  // Lighthouse 13 reports network times in milliseconds from the earliest
  // renderer request, and debug/observed timestamps in microseconds. Compare
  // observed timestamps, not the simulated FCP scoring estimate.
  const networkStartTs = network.debugData?.networkStartTimeTs
  const observedFcpTs = metrics?.observedFirstContentfulPaintTs
  if (wasm.length && (!Number.isFinite(networkStartTs) || !Number.isFinite(observedFcpTs))) {
    console.error(
      'Observed paint/network timestamps are missing; early WASM requests cannot be verified.',
    )
    process.exitCode = 1
  } else {
    for (const request of wasm) {
      const start = request.networkRequestTime ?? request.rendererStartTime
      if (!Number.isFinite(start)) {
        console.error(`Missing request timestamp for ${request.url}`)
        process.exitCode = 1
      } else if (networkStartTs + start * 1000 < observedFcpTs) {
        console.error(`WASM requested before first contentful paint: ${request.url}`)
        process.exitCode = 1
      }
    }
  }
}

if (performance < 0.95) {
  console.error('Desktop performance is below the required 95.')
  process.exitCode = 1
}
