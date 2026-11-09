// SPDX-License-Identifier: Apache-2.0
/**
 * The design review's fact check for `design check` and `slides audit` (docs/spec/ai.md,
 * Outside agents: CLI and MCP, Design review): `--brief` gives the user's words, the result
 * gains `detail.facts` and `detail.measures`.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { factCheck, reviewMeasures } from '../../artboard/src/agent/design-review'
import { flagString, type ParsedArgs } from './args'
import { absolutePath, assertAllowed, type PathContext } from './fs'

/** `--brief`: the path of a text file, or else the text itself. */
function briefOf(args: ParsedArgs, ctx: PathContext): string | undefined {
  const value = flagString(args, 'brief')
  if (value === undefined || value.includes('\n') || value.length > 1024) return value
  const path = absolutePath(value, ctx)
  if (!existsSync(path) || !statSync(path).isFile()) return value
  return readFileSync(assertAllowed(path, ctx.env, 'read'), 'utf8')
}

/** The facts and measures of `pages` (each page's text) against `--brief`; nothing without one. */
export function reviewDetail(
  args: ParsedArgs,
  ctx: PathContext,
  pages: readonly string[],
  errors: number,
) {
  const brief = briefOf(args, ctx)
  if (brief === undefined) return {}
  const facts = factCheck(pages, brief)
  return { facts, measures: reviewMeasures({ errors, facts }) }
}
