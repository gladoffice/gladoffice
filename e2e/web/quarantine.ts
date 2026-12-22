// SPDX-License-Identifier: Apache-2.0
// Flaky E2E tests in quarantine (docs/testing/ci.md, Quarantine; owner decision, 2026-12-20):
// the push tier's blocking shards leave them out, and web.yml's `e2e-quarantine` job runs
// exactly these, allowed to fail, so their results are still recorded. An entry lasts seven
// days and the list holds at most five (tools/tests/e2e-ci-specs.test.mjs).

interface Quarantined {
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

/**
 * The listed tests as one Playwright grep, or undefined for an empty list. Playwright matches it
 * against the project, the file, the describe titles, the test's title and its tags, joined by
 * spaces: the file is part of the match, as another spec may have a test of the same title.
 */
export function quarantineGrep(list: Quarantined[] = QUARANTINED): RegExp | undefined {
  return list.length
    ? new RegExp(
        list
          .map(
            ({ spec, title }) => `(?:^|[ /\\\\])${escape(spec)} (?:.* )?${escape(title)}(?: @|$)`,
          )
          .join('|'),
      )
    : undefined
}
