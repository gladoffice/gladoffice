// SPDX-License-Identifier: Apache-2.0
// Flaky E2E tests in quarantine (docs/testing/ci.md, Quarantine; owner decision, 2026-12-20):
// the push tier's blocking shards leave them out, and web.yml's `e2e-quarantine` job runs
// exactly these, allowed to fail, so their results are still recorded. An entry lasts seven
// days and the list holds at most five (tools/tests/e2e-ci-specs.test.mjs).

export interface Quarantined {
  /** the spec file, as in ci-specs.ts */
  spec: string
  /** the test's own title, as written in the spec */
  title: string
  reason: string
  /** YYYY-MM-DD, the day it was quarantined */
  date: string
  owner: string
  /** YYYY-MM-DD, date + 7 days */
  expires: string
}

export const MAX_QUARANTINED = 5

export const QUARANTINED: Quarantined[] = []

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** the listed tests' titles as one Playwright grep, or undefined for an empty list */
export function quarantineGrep(list: Quarantined[] = QUARANTINED): RegExp | undefined {
  return list.length ? new RegExp(list.map((entry) => escape(entry.title)).join('|')) : undefined
}
