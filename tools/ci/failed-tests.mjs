// SPDX-License-Identifier: Apache-2.0
// The failed and flaky tests of a Playwright JSON report as Markdown, for a run's summary and
// its issue (docs/testing/ci.md, Release suite (full)):
//   node tools/ci/failed-tests.mjs <report.json> <system>
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function failedTests(report, system) {
  const lines = { unexpected: [], flaky: [] }
  const walk = (suite, path) => {
    for (const child of suite.suites ?? []) walk(child, [...path, child.title])
    for (const spec of suite.specs ?? [])
      for (const test of spec.tests) {
        if (!(test.status in lines)) continue
        const failed = test.results.find((r) => !['passed', 'skipped'].includes(r.status))
        const error = (failed?.error?.message ?? failed?.status ?? '')
          // eslint-disable-next-line no-control-regex -- Playwright colours its messages
          .replace(/\u001b\[[0-9;]*m/g, '')
          .split('\n')[0]
        const at = failed?.error?.location?.line
        lines[test.status].push(
          `- ${spec.file}:${spec.line} › ${[...path, spec.title].join(' › ')} (${test.projectName}${at ? `, line ${at}` : ''}): ${error}`,
        )
      }
  }
  for (const file of report.suites) walk(file, [])
  return [
    `\n### ${system}: ${lines.unexpected.length} failed, ${lines.flaky.length} passed on retry\n`,
    ...lines.unexpected,
    ...(lines.flaky.length ? ['\nPassed on retry:\n', ...lines.flaky] : []),
  ].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [report, system] = process.argv.slice(2)
  console.log(failedTests(JSON.parse(readFileSync(report, 'utf8')), system))
}
