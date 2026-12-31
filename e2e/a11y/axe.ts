// SPDX-License-Identifier: Apache-2.0
// axe-core in a page or frame, for the app's scan (scan.spec.ts) and the sites' (sites.spec.ts)
// (docs/spec/accessibility.md, Automated scan).
//
// GLADOFFICE_A11Y_REPORT=<file.jsonl> also appends every result, one JSON line each, as it comes:
// a failed test restarts the worker.
import { appendFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Frame } from '@playwright/test'

const axeSource = readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8')

export interface Finding {
  where: string
  rule: string
  impact: string | null
  help: string
  targets: string[]
  html: string[]
}

interface AxeScope {
  /** axe's own run options */
  options: object
  /** what is not the interface: selectors left out */
  exclude: string[]
  /** scan only these */
  only?: string
  /** controls whose name need not hold their text (label-in-name-helpers.ts) */
  pictographs?: string[]
}

/** appends one result to the report (GLADOFFICE_A11Y_REPORT), if one is asked for */
export function report(suffix: string, value: unknown) {
  const out = process.env.GLADOFFICE_A11Y_REPORT
  if (out)
    appendFileSync(out.replace(/(\.jsonl?)?$/, `${suffix}.jsonl`), JSON.stringify(value) + '\n')
}

/** axe in one frame; violations as findings, null when `only` matches nothing there */
export async function scanFrame(
  frame: Frame,
  where: string,
  scope: AxeScope,
): Promise<Finding[] | null> {
  if (!(await frame.evaluate(() => 'axe' in window))) await frame.evaluate(axeSource)
  if (scope.only && !(await frame.locator(scope.only).count())) return null
  const violations = await frame.evaluate(async ({ options, exclude, only, pictographs }) => {
    interface Rule {
      id: string
      impact: string | null
      help: string
      nodes: { target: unknown[]; html: string }[]
    }
    const { axe } = window as unknown as {
      axe: { run: (...a: unknown[]) => Promise<{ violations: Rule[] }> }
    }
    const include = only ? [...document.querySelectorAll(only)] : [document]
    const result = await axe.run({ include, exclude: exclude.map((s) => [s]) }, options)
    // a pictograph's letters are not its label
    if (pictographs)
      for (const v of result.violations)
        if (v.id === 'label-content-name-mismatch')
          v.nodes = v.nodes.filter(
            (n) => !document.querySelector(String(n.target.at(-1)))?.matches(pictographs.join(',')),
          )
    return result.violations
  }, scope)
  return violations
    .filter((v) => v.nodes.length)
    .map((v) => ({
      where,
      rule: v.id,
      impact: v.impact,
      help: v.help,
      targets: v.nodes.slice(0, 12).map((n) => n.target.map(String).join(' >>> ')),
      html: v.nodes.slice(0, 12).map((n) => n.html.slice(0, 200)),
    }))
}

/** what a failing test prints: one line per rule and where it is */
export const summary = (found: Finding[]) =>
  found.map(
    (f) => `${f.where}: ${f.rule} (${f.impact}) ${f.help}: ${f.targets.join(', ')} | ${f.html[0]}`,
  )
