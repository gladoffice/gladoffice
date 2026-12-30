// SPDX-License-Identifier: Apache-2.0
// The Rust graphs' licence policy for the notices (tools/web-notices/README.md, Licences the
// Rust graphs may carry, and Rust toolchain); tools/gen-web-notices.mjs re-exports it.
import { readFileSync } from 'node:fs'

/** one branch of an OR must hold only these; `/` is an old spelling of OR */
const ALLOWED = new Set(
  Array.from(
    readFileSync(new URL('../../deny.toml', import.meta.url), 'utf8').matchAll(/^ {2}"(.+)",$/gm),
    ([, id]) => id,
  ),
)

export function allowedLicence(expression) {
  if (typeof expression !== 'string' || !expression.trim()) return false
  const tokens = expression.replaceAll('/', ' OR ').match(/\(|\)|[^\s()]+/g) ?? []
  let at = 0
  const term = () => {
    if (tokens[at] === '(') {
      at++
      const inner = or()
      at++
      return inner
    }
    let id = tokens[at++]
    if (tokens[at] === 'WITH') {
      id += ` WITH ${tokens[at + 1]}`
      at += 2
    }
    return ALLOWED.has(id)
  }
  const and = () => {
    let ok = term()
    while (tokens[at] === 'AND') {
      at++
      ok = term() && ok
    }
    return ok
  }
  const or = () => {
    let ok = and()
    while (tokens[at] === 'OR') {
      at++
      ok = and() || ok
    }
    return ok
  }
  return or() && at === tokens.length
}

/**
 * Every given WASM file names the rustc that built it in its panic paths; the notices take
 * the active rustc's standard library, so another compiler fails.
 */
export function requireActiveRustc(wasms, activeCommit) {
  for (const [file, bytes] of wasms) {
    const named = new Set(
      [...bytes.toString('latin1').matchAll(/rustc\/([0-9a-f]{40})\//g)].map((m) => m[1]),
    )
    for (const commit of named)
      if (commit !== activeCommit)
        throw new Error(
          `${file} was built by rustc ${commit.slice(0, 12)}, but the active rustc is ${activeCommit.slice(0, 12)}; generate the notices with the toolchain that built it, or rebuild it.`,
        )
  }
}
