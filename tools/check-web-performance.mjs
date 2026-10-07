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
const requests = report.audits?.['network-requests']?.details?.items ?? []
const fcp = report.audits?.['first-contentful-paint']?.numericValue
const wasm = requests.filter((request) => /\.wasm(?:$|\?)/.test(request.url ?? ''))
if (typeof fcp === 'number') {
  // Lighthouse network records use seconds relative to navigation start.
  const eager = wasm.filter((request) => Number(request.startTime) * 1000 < fcp)
  if (eager.length) {
    console.error(
      `WASM requested before first contentful paint: ${eager.map((entry) => entry.url).join(', ')}`,
    )
    process.exitCode = 1
  }
}
if (performance < 0.95) {
  console.error('Desktop performance is below the required 95.')
  process.exitCode = 1
}
